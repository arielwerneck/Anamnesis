using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.Net;
using System.Net.Sockets;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;
using System.Threading.Tasks;
using System.Windows.Forms;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;

namespace PiStudioDesktop
{
    internal static class NativeWin32
    {
        public const int DWMWA_USE_IMMERSIVE_DARK_MODE_BEFORE_20H1 = 19;
        public const int DWMWA_USE_IMMERSIVE_DARK_MODE = 20;
        public const int SW_RESTORE = 9;

        [DllImport("dwmapi.dll")]
        public static extern int DwmSetWindowAttribute(IntPtr hwnd, int attr, ref int attrValue, int attrSize);

        [DllImport("user32.dll", CharSet = CharSet.Unicode)]
        public static extern IntPtr FindWindow(string lpClassName, string lpWindowName);

        [DllImport("user32.dll")]
        public static extern bool ShowWindow(IntPtr hWnd, int nCmdShow);

        [DllImport("user32.dll")]
        public static extern bool SetForegroundWindow(IntPtr hWnd);

        public static void EnableDarkTitleBar(IntPtr hwnd)
        {
            try
            {
                int useDark = 1;
                if (DwmSetWindowAttribute(hwnd, DWMWA_USE_IMMERSIVE_DARK_MODE, ref useDark, sizeof(int)) != 0)
                {
                    DwmSetWindowAttribute(hwnd, DWMWA_USE_IMMERSIVE_DARK_MODE_BEFORE_20H1, ref useDark, sizeof(int));
                }
            }
            catch { }
        }
    }

    internal sealed class ProcessJob : IDisposable
    {
        [DllImport("kernel32.dll", CharSet = CharSet.Unicode)]
        private static extern IntPtr CreateJobObject(IntPtr lpJobAttributes, string lpName);

        [DllImport("kernel32.dll")]
        private static extern bool SetInformationJobObject(IntPtr hJob, int infoType, IntPtr lpJobObjectInfo, uint cbJobObjectInfoLength);

        [DllImport("kernel32.dll", SetLastError = true)]
        private static extern bool AssignProcessToJobObject(IntPtr job, IntPtr process);

        [DllImport("kernel32.dll", SetLastError = true)]
        private static extern bool CloseHandle(IntPtr hObject);

        [StructLayout(LayoutKind.Sequential)]
        private struct JOBOBJECT_BASIC_LIMIT_INFORMATION
        {
            public long PerProcessUserTimeLimit;
            public long PerJobUserTimeLimit;
            public uint LimitFlags;
            public UIntPtr MinimumWorkingSetSize;
            public UIntPtr MaximumWorkingSetSize;
            public uint ActiveProcessLimit;
            public UIntPtr Affinity;
            public uint PriorityClass;
            public uint SchedulingClass;
        }

        [StructLayout(LayoutKind.Sequential)]
        private struct IO_COUNTERS
        {
            public ulong ReadOperationCount;
            public ulong WriteOperationCount;
            public ulong OtherOperationCount;
            public ulong ReadTransferCount;
            public ulong WriteTransferCount;
            public ulong OtherTransferCount;
        }

        [StructLayout(LayoutKind.Sequential)]
        private struct JOBOBJECT_EXTENDED_LIMIT_INFORMATION
        {
            public JOBOBJECT_BASIC_LIMIT_INFORMATION BasicLimitInformation;
            public IO_COUNTERS IoInfo;
            public UIntPtr ProcessMemoryLimit;
            public UIntPtr JobMemoryLimit;
            public UIntPtr PeakProcessMemoryUsed;
            public UIntPtr PeakJobMemoryUsed;
        }

        private const int JobObjectExtendedLimitInformation = 9;
        private const uint JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE = 0x2000;

        private IntPtr _handle;

        public ProcessJob()
        {
            _handle = CreateJobObject(IntPtr.Zero, null);
            if (_handle == IntPtr.Zero) return;

            JOBOBJECT_EXTENDED_LIMIT_INFORMATION info = new JOBOBJECT_EXTENDED_LIMIT_INFORMATION();
            info.BasicLimitInformation.LimitFlags = JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE;

            int length = Marshal.SizeOf(typeof(JOBOBJECT_EXTENDED_LIMIT_INFORMATION));
            IntPtr ptr = Marshal.AllocHGlobal(length);
            try
            {
                Marshal.StructureToPtr(info, ptr, false);
                SetInformationJobObject(_handle, JobObjectExtendedLimitInformation, ptr, (uint)length);
            }
            finally
            {
                Marshal.FreeHGlobal(ptr);
            }
        }

        public void AddProcess(Process process)
        {
            if (_handle != IntPtr.Zero && process != null && !process.HasExited)
            {
                AssignProcessToJobObject(_handle, process.Handle);
            }
        }

        public void Dispose()
        {
            if (_handle != IntPtr.Zero)
            {
                CloseHandle(_handle);
                _handle = IntPtr.Zero;
            }
        }
    }

    internal sealed class MainForm : Form
    {
        private readonly string _projectRoot;
        private readonly string _dataDir;
        private readonly string _logPath;
        private readonly int _port;
        private readonly WebView2 _webView;
        private readonly NotifyIcon _trayIcon;
        private readonly ProcessJob _job;
        private Process _backendProc;
        private StreamWriter _logWriter;
        private readonly object _logLock = new object();
        private bool _closing = false;

        public MainForm(string projectRoot, int port)
        {
            _projectRoot = projectRoot;
            _dataDir = Path.Combine(projectRoot, "data");
            Directory.CreateDirectory(_dataDir);
            _logPath = Path.Combine(_dataDir, "desktop-backend.log");
            _port = port;
            _job = new ProcessJob();

            this.Text = "Pi Studio";
            this.BackColor = Color.FromArgb(11, 14, 20);
            this.ForeColor = Color.FromArgb(230, 237, 243);
            this.StartPosition = FormStartPosition.CenterScreen;
            this.MinimumSize = new Size(900, 600);

            Rectangle workArea = Screen.PrimaryScreen.WorkingArea;
            int w = Math.Min(1440, Math.Max(1080, (int)(workArea.Width * 0.92)));
            int h = Math.Min(920, Math.Max(680, (int)(workArea.Height * 0.90)));
            this.Size = new Size(w, h);

            try
            {
                this.Icon = Icon.ExtractAssociatedIcon(Application.ExecutablePath);
            }
            catch { }

            _webView = new WebView2();
            _webView.Dock = DockStyle.Fill;
            _webView.DefaultBackgroundColor = Color.FromArgb(11, 14, 20);
            this.Controls.Add(_webView);

            ContextMenuStrip trayMenu = new ContextMenuStrip();
            trayMenu.Items.Add("Abrir Pi Studio", null, delegate { RestoreWindow(); });
            trayMenu.Items.Add("Recarregar Interface", null, delegate
            {
                if (_webView != null && _webView.CoreWebView2 != null) _webView.CoreWebView2.Reload();
            });
            trayMenu.Items.Add("Abrir Pasta de Logs", null, delegate
            {
                try { Process.Start("explorer.exe", _dataDir); } catch { }
            });
            trayMenu.Items.Add(new ToolStripSeparator());
            trayMenu.Items.Add("Sair", null, delegate { this.Close(); });

            _trayIcon = new NotifyIcon();
            _trayIcon.Text = "Pi Studio — Autonomous Agent Harness";
            _trayIcon.Icon = this.Icon != null ? this.Icon : SystemIcons.Application;
            _trayIcon.ContextMenuStrip = trayMenu;
            _trayIcon.Visible = true;
            _trayIcon.DoubleClick += delegate { RestoreWindow(); };

            this.HandleCreated += delegate { NativeWin32.EnableDarkTitleBar(this.Handle); };
            this.Shown += OnFormShown;
            this.FormClosing += OnFormClosing;
        }

        private void RestoreWindow()
        {
            if (this.WindowState == FormWindowState.Minimized)
            {
                this.WindowState = FormWindowState.Normal;
            }
            this.Show();
            this.Activate();
        }

        private void AppendLog(string line)
        {
            if (string.IsNullOrEmpty(line)) return;
            lock (_logLock)
            {
                try
                {
                    if (_logWriter != null)
                    {
                        _logWriter.WriteLine(DateTime.Now.ToString("HH:mm:ss") + " " + line);
                        _logWriter.Flush();
                    }
                }
                catch { }
            }
        }

        private async void OnFormShown(object sender, EventArgs e)
        {
            try
            {
                string userDataDir = Path.Combine(_dataDir, "webview2");
                Directory.CreateDirectory(userDataDir);
                CoreWebView2Environment env = await CoreWebView2Environment.CreateAsync(null, userDataDir);
                await _webView.EnsureCoreWebView2Async(env);

                _webView.CoreWebView2.Settings.IsStatusBarEnabled = false;
                _webView.CoreWebView2.Settings.AreDefaultContextMenusEnabled = true;
                _webView.CoreWebView2.Settings.AreDevToolsEnabled = true;
                _webView.CoreWebView2.NewWindowRequested += OnNewWindowRequested;

                _webView.NavigateToString(BuildSplashHtml("Iniciando motor Pi Studio...", "Carregando extensões, provedores e ponte Windows UI Automation."));

                StartBackendProcess();

                bool healthy = await WaitForBackendAsync(28000);
                if (_closing) return;

                if (!healthy)
                {
                    string tail = ReadLogTail(30);
                    _webView.NavigateToString(BuildErrorHtml(
                        "Não foi possível iniciar o servidor local do Pi Studio.",
                        "Verifique o log em " + _logPath + "\n\n" + tail));
                    return;
                }

                string appUrl = "http://127.0.0.1:" + _port + "/#token=" + _sessionToken;
                _webView.CoreWebView2.Navigate(appUrl);
            }
            catch (Exception ex)
            {
                MessageBox.Show(
                    "Falha ao inicializar o Pi Studio Desktop:\n\n" + ex.Message,
                    "Pi Studio — Erro",
                    MessageBoxButtons.OK,
                    MessageBoxIcon.Error);
            }
        }

        private void OnNewWindowRequested(object sender, CoreWebView2NewWindowRequestedEventArgs e)
        {
            string uri = e.Uri;
            if (!string.IsNullOrEmpty(uri) &&
                (uri.StartsWith("http://", StringComparison.OrdinalIgnoreCase) ||
                 uri.StartsWith("https://", StringComparison.OrdinalIgnoreCase)))
            {
                string localOrigin = "http://127.0.0.1:" + _port;
                if (!uri.StartsWith(localOrigin, StringComparison.OrdinalIgnoreCase))
                {
                    e.Handled = true;
                    try { Process.Start(new ProcessStartInfo(uri) { UseShellExecute = true }); } catch { }
                }
            }
        }

        private string FindNodeExecutable()
        {
            List<string> candidates = new List<string>();
            string pathEnv = Environment.GetEnvironmentVariable("PATH") ?? "";
            foreach (string dir in pathEnv.Split(';'))
            {
                string trimmed = dir.Trim().Trim('"');
                if (string.IsNullOrEmpty(trimmed)) continue;
                candidates.Add(Path.Combine(trimmed, "node.exe"));
            }

            candidates.Add(@"C:\Program Files\nodejs\node.exe");
            candidates.Add(@"C:\Program Files (x86)\nodejs\node.exe");

            string localAppData = Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData);
            string wingetPackages = Path.Combine(localAppData, "Microsoft", "WinGet", "Packages");
            if (Directory.Exists(wingetPackages))
            {
                try
                {
                    foreach (string pkgDir in Directory.GetDirectories(wingetPackages, "OpenJS.NodeJS*"))
                    {
                        foreach (string found in Directory.GetFiles(pkgDir, "node.exe", SearchOption.AllDirectories))
                        {
                            candidates.Add(found);
                        }
                    }
                }
                catch { }
            }

            foreach (string candidate in candidates)
            {
                if (File.Exists(candidate)) return candidate;
            }

            throw new FileNotFoundException("Node.js (node.exe) não encontrado no sistema. Instale o Node.js 22+.");
        }

        private readonly string _sessionToken = Guid.NewGuid().ToString("N") + Guid.NewGuid().ToString("N");

        private void StartBackendProcess()
        {
            string nodeExe = FindNodeExecutable();
            string tsxCli = Path.Combine(_projectRoot, "node_modules", "tsx", "dist", "cli.mjs");
            string serverEntry = Path.Combine(_projectRoot, "server", "index.ts");

            if (!File.Exists(tsxCli))
            {
                throw new FileNotFoundException("Dependências do projeto não encontradas em node_modules. Execute npm.cmd install.");
            }

            _logWriter = new StreamWriter(_logPath, false, new UTF8Encoding(false));
            AppendLog("Starting Pi Studio backend on port " + _port + " using " + nodeExe);

            ProcessStartInfo psi = new ProcessStartInfo();
            psi.FileName = nodeExe;
            psi.Arguments = "\"" + tsxCli + "\" \"" + serverEntry + "\"";
            psi.WorkingDirectory = _projectRoot;
            psi.UseShellExecute = false;
            psi.CreateNoWindow = true;
            psi.RedirectStandardOutput = true;
            psi.RedirectStandardError = true;
            psi.StandardOutputEncoding = Encoding.UTF8;
            psi.StandardErrorEncoding = Encoding.UTF8;
            psi.EnvironmentVariables["PI_STUDIO_TOKEN"] = _sessionToken;
            psi.EnvironmentVariables["PORT"] = _port.ToString();
            psi.EnvironmentVariables["NODE_ENV"] = "production";

            _backendProc = new Process();
            _backendProc.StartInfo = psi;
            _backendProc.EnableRaisingEvents = true;
            _backendProc.OutputDataReceived += delegate(object s, DataReceivedEventArgs ev) { AppendLog("[OUT] " + ev.Data); };
            _backendProc.ErrorDataReceived += delegate(object s, DataReceivedEventArgs ev) { AppendLog("[ERR] " + ev.Data); };
            _backendProc.Start();

            _job.AddProcess(_backendProc);
            _backendProc.BeginOutputReadLine();
            _backendProc.BeginErrorReadLine();
        }

        private Task<bool> WaitForBackendAsync(int timeoutMs)
        {
            return Task.Run(delegate
            {
                Stopwatch sw = Stopwatch.StartNew();
                string url = "http://127.0.0.1:" + _port + "/api/health";
                while (sw.ElapsedMilliseconds < timeoutMs && !_closing)
                {
                    if (_backendProc != null && _backendProc.HasExited)
                    {
                        return false;
                    }
                    try
                    {
                        HttpWebRequest req = (HttpWebRequest)WebRequest.Create(url);
                        req.AllowAutoRedirect = false;
                        req.Headers["Authorization"] = "Bearer " + _sessionToken;
                        req.Method = "GET";
                        req.Timeout = 1200;
                        using (HttpWebResponse resp = (HttpWebResponse)req.GetResponse())
                        {
                            if ((int)resp.StatusCode == 200)
                            {
                                return true;
                            }
                        }
                    }
                    catch { }
                    Thread.Sleep(220);
                }
                return false;
            });
        }

        private string ReadLogTail(int maxLines)
        {
            try
            {
                lock (_logLock)
                {
                    if (_logWriter != null) _logWriter.Flush();
                }
                using (FileStream fs = new FileStream(_logPath, FileMode.Open, FileAccess.Read, FileShare.ReadWrite))
                using (StreamReader sr = new StreamReader(fs, Encoding.UTF8))
                {
                    List<string> lines = new List<string>();
                    string line;
                    while ((line = sr.ReadLine()) != null)
                    {
                        lines.Add(line);
                        if (lines.Count > maxLines) lines.RemoveAt(0);
                    }
                    return string.Join("\n", lines.ToArray());
                }
            }
            catch
            {
                return "";
            }
        }

        private void OnFormClosing(object sender, FormClosingEventArgs e)
        {
            _closing = true;
            try
            {
                if (_trayIcon != null)
                {
                    _trayIcon.Visible = false;
                    _trayIcon.Dispose();
                }
            }
            catch { }

            try
            {
                if (_backendProc != null && !_backendProc.HasExited)
                {
                    _backendProc.Kill();
                }
            }
            catch { }

            try { _job.Dispose(); } catch { }

            lock (_logLock)
            {
                try
                {
                    if (_logWriter != null)
                    {
                        _logWriter.Dispose();
                        _logWriter = null;
                    }
                }
                catch { }
            }
        }

        private static string EscapeHtml(string s)
        {
            if (string.IsNullOrEmpty(s)) return "";
            return s.Replace("&", "&amp;").Replace("<", "&lt;").Replace(">", "&gt;");
        }

        private static string BuildSplashHtml(string title, string subtitle)
        {
            return "<!doctype html><html><head><meta charset='utf-8'><style>" +
                   "body{margin:0;height:100vh;display:flex;align-items:center;justify-content:center;background:#0B0E14;color:#E6EDF3;font-family:'Segoe UI',sans-serif;}" +
                   ".box{text-align:center;max-width:420px;padding:32px;border:1px solid #222B3A;border-radius:10px;background:#10151F;}" +
                   ".spin{width:34px;height:34px;border:3px solid #222B3A;border-top-color:#38BDF8;border-radius:50%;margin:0 auto 18px;animation:s .8s linear infinite;}" +
                   "@keyframes s{to{transform:rotate(360deg);}} h1{font-size:16px;margin:0 0 8px;font-weight:600;} p{font-size:13px;color:#9FB0C7;margin:0;line-height:1.5;}" +
                   "</style></head><body><div class='box'><div class='spin'></div><h1>" +
                   EscapeHtml(title) + "</h1><p>" + EscapeHtml(subtitle) + "</p></div></body></html>";
        }

        private static string BuildErrorHtml(string title, string detail)
        {
            return "<!doctype html><html><head><meta charset='utf-8'><style>" +
                   "body{margin:0;height:100vh;display:flex;align-items:center;justify-content:center;background:#0B0E14;color:#E6EDF3;font-family:'Segoe UI',sans-serif;padding:24px;box-sizing:border-box;}" +
                   ".box{max-width:680px;width:100%;padding:24px;border:1px solid #7F1D1D;border-radius:10px;background:#16121A;}" +
                   "h1{font-size:16px;margin:0 0 12px;color:#FDA4AF;} pre{background:#0B0E14;border:1px solid #2A2230;padding:12px;border-radius:6px;overflow:auto;max-height:360px;font-size:12px;color:#D6E0EC;white-space:pre-wrap;}" +
                   "</style></head><body><div class='box'><h1>" + EscapeHtml(title) +
                   "</h1><pre>" + EscapeHtml(detail) + "</pre></div></body></html>";
        }
    }

    internal static class Program
    {
        private static string ResolveProjectRoot()
        {
            string exeDir = AppDomain.CurrentDomain.BaseDirectory;
            string[] candidates = new string[]
            {
                exeDir,
                Path.GetFullPath(Path.Combine(exeDir, "..")),
                Path.GetFullPath(Path.Combine(exeDir, "..", ".."))
            };
            foreach (string dir in candidates)
            {
                if (File.Exists(Path.Combine(dir, "package.json")) &&
                    File.Exists(Path.Combine(dir, "server", "index.ts")))
                {
                    return dir;
                }
            }
            throw new DirectoryNotFoundException("Diretório do projeto Pi Studio não encontrado a partir de: " + exeDir);
        }

        private static int FindAvailablePort(int preferredPort)
        {
            try
            {
                TcpListener preferred = new TcpListener(IPAddress.Loopback, preferredPort);
                preferred.Start();
                preferred.Stop();
                return preferredPort;
            }
            catch { }

            TcpListener fallback = new TcpListener(IPAddress.Loopback, 0);
            fallback.Start();
            int port = ((IPEndPoint)fallback.LocalEndpoint).Port;
            fallback.Stop();
            return port;
        }

        [STAThread]
        private static void Main()
        {
            bool createdNew;
            using (Mutex mutex = new Mutex(true, "Local\\PiStudioDesktopApp_SingleInstance", out createdNew))
            {
                if (!createdNew)
                {
                    IntPtr existing = NativeWin32.FindWindow(null, "Pi Studio");
                    if (existing != IntPtr.Zero)
                    {
                        NativeWin32.ShowWindow(existing, NativeWin32.SW_RESTORE);
                        NativeWin32.SetForegroundWindow(existing);
                    }
                    return;
                }

                Application.EnableVisualStyles();
                Application.SetCompatibleTextRenderingDefault(false);

                try
                {
                    string root = ResolveProjectRoot();
                    int port = FindAvailablePort(3847);
                    Application.Run(new MainForm(root, port));
                }
                catch (Exception ex)
                {
                    MessageBox.Show(
                        "Erro ao iniciar Pi Studio:\n\n" + ex.Message,
                        "Pi Studio",
                        MessageBoxButtons.OK,
                        MessageBoxIcon.Error);
                }
            }
        }
    }
}
