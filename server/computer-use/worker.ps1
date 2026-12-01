$ErrorActionPreference = "Stop"

# Forcar UTF-8 sem BOM em stdin/stdout para suportar acentos pt-BR via JSONL
$utf8NoBom = New-Object System.Text.UTF8Encoding($false)
[Console]::InputEncoding = $utf8NoBom
[Console]::OutputEncoding = $utf8NoBom
$OutputEncoding = $utf8NoBom

Add-Type -AssemblyName System.Drawing
Add-Type -AssemblyName System.Windows.Forms
Add-Type -AssemblyName WindowsBase
Add-Type -AssemblyName UIAutomationClient
Add-Type -AssemblyName UIAutomationTypes
Add-Type -AssemblyName System.Web.Extensions

$csharpCode = @'
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Drawing.Imaging;
using System.IO;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;
using System.Windows;
using System.Windows.Automation;
using System.Windows.Forms;

namespace AnamnesisCua {
    [StructLayout(LayoutKind.Sequential)]
    public struct RECT {
        public int Left;
        public int Top;
        public int Right;
        public int Bottom;
    }

    [StructLayout(LayoutKind.Sequential)]
    public struct INPUT {
        public uint type;
        public InputUnion U;
    }

    [StructLayout(LayoutKind.Explicit)]
    public struct InputUnion {
        [FieldOffset(0)] public MOUSEINPUT mi;
        [FieldOffset(0)] public KEYBDINPUT ki;
        [FieldOffset(0)] public HARDWAREINPUT hi;
    }

    [StructLayout(LayoutKind.Sequential)]
    public struct MOUSEINPUT {
        public int dx;
        public int dy;
        public uint mouseData;
        public uint dwFlags;
        public uint time;
        public IntPtr dwExtraInfo;
    }

    [StructLayout(LayoutKind.Sequential)]
    public struct KEYBDINPUT {
        public ushort wVk;
        public ushort wScan;
        public uint dwFlags;
        public uint time;
        public IntPtr dwExtraInfo;
    }

    [StructLayout(LayoutKind.Sequential)]
    public struct HARDWAREINPUT {
        public uint uMsg;
        public ushort wParamL;
        public ushort wParamH;
    }

    public delegate bool EnumWindowsProc(IntPtr hWnd, IntPtr lParam);

    public class WindowItem {
        public string handle;
        public string title;
        public string processName;
        public int pid;
        public Dictionary<string, int> bounds;
        public bool isForeground;
        public bool isMinimized;
    }

    public class UiElementItem {
        public int id;
        public string tag;
        public string name;
        public string controlType;
        public string automationId;
        public Dictionary<string, int> bounds;
        public Dictionary<string, int> center;
        public bool isEnabled;
        public string value;
        public string windowTitle;
    }

    public class SnapshotResult {
        public long timestamp;
        public int width;
        public int height;
        public int screenWidth;
        public int screenHeight;
        public double scaleX;
        public double scaleY;
        public string imageBase64;
        public string annotatedBase64;
        public string activeWindow;
        public List<UiElementItem> elements;
        public bool desktopUnavailable;
        public string desktopName;
        public string warning;
    }

    public static class NativeHost {
        private const uint INPUT_MOUSE = 0;
        private const uint INPUT_KEYBOARD = 1;

        private const uint MOUSEEVENTF_LEFTDOWN = 0x0002;
        private const uint MOUSEEVENTF_LEFTUP = 0x0004;
        private const uint MOUSEEVENTF_RIGHTDOWN = 0x0008;
        private const uint MOUSEEVENTF_RIGHTUP = 0x0010;
        private const uint MOUSEEVENTF_MIDDLEDOWN = 0x0020;
        private const uint MOUSEEVENTF_MIDDLEUP = 0x0040;
        private const uint MOUSEEVENTF_WHEEL = 0x0800;

        private const uint KEYEVENTF_EXTENDEDKEY = 0x0001;
        private const uint KEYEVENTF_KEYUP = 0x0002;
        private const uint KEYEVENTF_UNICODE = 0x0004;

        private const int SW_RESTORE = 9;
        private const int SW_MAXIMIZE = 3;

        [DllImport("user32.dll")]
        private static extern bool SetProcessDPIAware();

        [DllImport("user32.dll")]
        private static extern bool SetProcessDpiAwarenessContext(IntPtr dpiContext);

        [DllImport("user32.dll")]
        private static extern bool SetCursorPos(int X, int Y);

        [DllImport("user32.dll", SetLastError = true)]
        private static extern uint SendInput(uint nInputs, INPUT[] pInputs, int cbSize);

        [DllImport("user32.dll")]
        private static extern bool EnumWindows(EnumWindowsProc enumProc, IntPtr lParam);

        [DllImport("user32.dll", CharSet = CharSet.Unicode)]
        private static extern int GetWindowText(IntPtr hWnd, StringBuilder strText, int maxCount);

        [DllImport("user32.dll")]
        private static extern int GetWindowTextLength(IntPtr hWnd);

        [DllImport("user32.dll")]
        private static extern bool IsWindowVisible(IntPtr hWnd);

        [DllImport("user32.dll")]
        private static extern bool IsIconic(IntPtr hWnd);

        [DllImport("user32.dll")]
        private static extern bool GetWindowRect(IntPtr hWnd, out RECT lpRect);

        [DllImport("user32.dll")]
        private static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint lpdwProcessId);

        [DllImport("user32.dll")]
        private static extern IntPtr GetForegroundWindow();

        [DllImport("user32.dll")]
        private static extern bool SetForegroundWindow(IntPtr hWnd);

        [DllImport("user32.dll")]
        private static extern bool ShowWindow(IntPtr hWnd, int nCmdShow);

        [DllImport("user32.dll")]
        private static extern bool BringWindowToTop(IntPtr hWnd);

        [DllImport("user32.dll")]
        private static extern IntPtr GetThreadDesktop(int dwThreadId);

        [DllImport("kernel32.dll")]
        private static extern int GetCurrentThreadId();

        [DllImport("user32.dll", CharSet = CharSet.Unicode)]
        private static extern bool GetUserObjectInformation(IntPtr hObj, int nIndex, StringBuilder pvInfo, int nLength, out int lpnLengthNeeded);

        private static bool _dpiInitialized = false;

        public static string GetCurrentDesktopName() {
            try {
                IntPtr hDesk = GetThreadDesktop(GetCurrentThreadId());
                if (hDesk == IntPtr.Zero) return "unknown";
                var sb = new StringBuilder(256);
                int needed = 0;
                if (GetUserObjectInformation(hDesk, 2, sb, sb.Capacity * 2, out needed)) {
                    return sb.ToString();
                }
            } catch { }
            return "unknown";
        }

        public static Dictionary<string, object> GetDesktopInfo() {
            EnsureDpiAware();
            Rectangle bounds = Screen.PrimaryScreen.Bounds;
            var info = new Dictionary<string, object>();
            info["desktopName"] = GetCurrentDesktopName();
            info["screenWidth"] = bounds.Width;
            info["screenHeight"] = bounds.Height;
            return info;
        }

        public static void EnsureDpiAware() {
            if (_dpiInitialized) return;
            _dpiInitialized = true;
            try {
                // DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2 = (IntPtr)(-4)
                if (!SetProcessDpiAwarenessContext(new IntPtr(-4))) {
                    SetProcessDPIAware();
                }
            } catch {
                try { SetProcessDPIAware(); } catch { }
            }
        }

        private static Dictionary<string, int> MakeBounds(int x, int y, int w, int h) {
            var d = new Dictionary<string, int>();
            d["x"] = x;
            d["y"] = y;
            d["width"] = w;
            d["height"] = h;
            return d;
        }

        public static List<WindowItem> ListWindows() {
            EnsureDpiAware();
            IntPtr fg = GetForegroundWindow();
            var list = new List<WindowItem>();

            EnumWindows((hWnd, lParam) => {
                if (!IsWindowVisible(hWnd)) return true;
                int len = GetWindowTextLength(hWnd);
                if (len <= 0) return true;

                StringBuilder sb = new StringBuilder(len + 1);
                GetWindowText(hWnd, sb, sb.Capacity);
                string title = sb.ToString().Trim();
                if (string.IsNullOrEmpty(title)) return true;

                RECT rect;
                if (!GetWindowRect(hWnd, out rect)) return true;
                int width = rect.Right - rect.Left;
                int height = rect.Bottom - rect.Top;
                if (width <= 10 && height <= 10 && !IsIconic(hWnd)) return true;

                uint pid = 0;
                GetWindowThreadProcessId(hWnd, out pid);
                string procName = "";
                try {
                    procName = Process.GetProcessById((int)pid).ProcessName;
                } catch { }

                var item = new WindowItem();
                item.handle = "0x" + hWnd.ToInt64().ToString("X");
                item.title = title;
                item.processName = procName;
                item.pid = (int)pid;
                item.bounds = MakeBounds(rect.Left, rect.Top, Math.Max(0, width), Math.Max(0, height));
                item.isForeground = (hWnd == fg);
                item.isMinimized = IsIconic(hWnd);
                list.Add(item);
                return true;
            }, IntPtr.Zero);

            return list;
        }

        public static Dictionary<string, object> FocusWindow(string handleHex, string titleContains, bool maximize) {
            EnsureDpiAware();
            var windows = ListWindows();
            WindowItem target = null;

            if (!string.IsNullOrEmpty(handleHex)) {
                foreach (var w in windows) {
                    if (string.Equals(w.handle, handleHex, StringComparison.OrdinalIgnoreCase)) {
                        target = w;
                        break;
                    }
                }
            }

            if (target == null && !string.IsNullOrEmpty(titleContains)) {
                foreach (var w in windows) {
                    if (w.title.IndexOf(titleContains, StringComparison.OrdinalIgnoreCase) >= 0 ||
                        w.processName.IndexOf(titleContains, StringComparison.OrdinalIgnoreCase) >= 0) {
                        target = w;
                        break;
                    }
                }
            }

            if (target == null) {
                throw new Exception("Janela nao encontrada.");
            }

            long raw = Convert.ToInt64(target.handle.Replace("0x", ""), 16);
            IntPtr hWnd = new IntPtr(raw);

            if (IsIconic(hWnd)) {
                ShowWindow(hWnd, SW_RESTORE);
                Thread.Sleep(120);
            }
            if (maximize) {
                ShowWindow(hWnd, SW_MAXIMIZE);
                Thread.Sleep(100);
            }
            BringWindowToTop(hWnd);
            SetForegroundWindow(hWnd);
            Thread.Sleep(120);

            var res = new Dictionary<string, object>();
            res["focused"] = true;
            res["handle"] = target.handle;
            res["title"] = target.title;
            res["processName"] = target.processName;
            return res;
        }

        private static bool IsInteractiveControlType(ControlType ct) {
            if (ct == null) return false;
            return ct == ControlType.Button ||
                   ct == ControlType.Edit ||
                   ct == ControlType.Hyperlink ||
                   ct == ControlType.MenuItem ||
                   ct == ControlType.TabItem ||
                   ct == ControlType.CheckBox ||
                   ct == ControlType.RadioButton ||
                   ct == ControlType.ComboBox ||
                   ct == ControlType.ListItem ||
                   ct == ControlType.TreeItem ||
                   ct == ControlType.Document ||
                   ct == ControlType.Slider ||
                   ct == ControlType.Spinner ||
                   ct == ControlType.SplitButton ||
                   ct == ControlType.DataItem;
        }

        private static string ShortControlType(ControlType ct) {
            if (ct == null) return "Control";
            string p = ct.ProgrammaticName ?? "Control";
            int idx = p.LastIndexOf('.');
            return idx >= 0 ? p.Substring(idx + 1) : p;
        }

        private static string TryGetValue(AutomationElement el) {
            try {
                object pat;
                if (el.TryGetCurrentPattern(ValuePattern.Pattern, out pat)) {
                    var vp = pat as ValuePattern;
                    if (vp != null) {
                        string v = vp.Current.Value;
                        if (!string.IsNullOrEmpty(v)) {
                            return v.Length > 120 ? v.Substring(0, 120) + "..." : v;
                        }
                    }
                }
            } catch { }
            return null;
        }

        private static List<UiElementItem> CollectUiElements(IntPtr targetHwnd, string activeTitle, Rectangle screenBounds, int maxElements) {
            var results = new List<UiElementItem>();
            AutomationElement root = null;

            try {
                if (targetHwnd != IntPtr.Zero) {
                    root = AutomationElement.FromHandle(targetHwnd);
                }
            } catch {
                root = null;
            }
            if (root == null) {
                try {
                    root = AutomationElement.RootElement;
                } catch {
                    return results;
                }
            }

            var walker = TreeWalker.ControlViewWalker;
            var queue = new Queue<KeyValuePair<AutomationElement, int>>();
            queue.Enqueue(new KeyValuePair<AutomationElement, int>(root, 0));

            var sw = Stopwatch.StartNew();
            int visited = 0;
            var seenRects = new HashSet<string>();

            while (queue.Count > 0 && results.Count < maxElements && visited < 550 && sw.ElapsedMilliseconds < 1400) {
                var current = queue.Dequeue();
                AutomationElement el = current.Key;
                int depth = current.Value;
                visited++;

                if (depth > 0) {
                    try {
                        bool offscreen = el.Current.IsOffscreen;
                        if (!offscreen) {
                            ControlType ct = el.Current.ControlType;
                            Rect r = el.Current.BoundingRectangle;

                            if (!r.IsEmpty && !double.IsInfinity(r.Width) && !double.IsInfinity(r.Height)) {
                                int x = (int)Math.Round(r.X);
                                int y = (int)Math.Round(r.Y);
                                int w = (int)Math.Round(r.Width);
                                int h = (int)Math.Round(r.Height);

                                bool insideScreen =
                                    x + w > screenBounds.Left &&
                                    y + h > screenBounds.Top &&
                                    x < screenBounds.Right &&
                                    y < screenBounds.Bottom;

                                if (insideScreen && w >= 8 && h >= 8 && w < screenBounds.Width && h < screenBounds.Height) {
                                    if (IsInteractiveControlType(ct)) {
                                        string name = (el.Current.Name ?? "").Trim();
                                        string autoId = (el.Current.AutomationId ?? "").Trim();
                                        string shortType = ShortControlType(ct);
                                        bool isInputLike = ct == ControlType.Edit || ct == ControlType.Document || ct == ControlType.ComboBox || ct == ControlType.Slider;

                                        if (!string.IsNullOrEmpty(name) || !string.IsNullOrEmpty(autoId) || isInputLike) {
                                            int cx = Math.Max(screenBounds.Left, Math.Min(screenBounds.Right - 1, x + w / 2));
                                            int cy = Math.Max(screenBounds.Top, Math.Min(screenBounds.Bottom - 1, y + h / 2));
                                            string dedupKey = shortType + ":" + (cx / 4) + ":" + (cy / 4) + ":" + name;
                                            if (!seenRects.Contains(dedupKey)) {
                                                seenRects.Add(dedupKey);
                                                int nextId = results.Count + 1;
                                                var item = new UiElementItem();
                                                item.id = nextId;
                                                item.tag = "#" + nextId;
                                                item.name = name.Length > 90 ? name.Substring(0, 90) + "..." : name;
                                                item.controlType = shortType;
                                                item.automationId = autoId;
                                                item.bounds = MakeBounds(x, y, w, h);
                                                var center = new Dictionary<string, int>();
                                                center["x"] = cx;
                                                center["y"] = cy;
                                                item.center = center;
                                                item.isEnabled = el.Current.IsEnabled;
                                                item.value = TryGetValue(el);
                                                item.windowTitle = activeTitle;
                                                results.Add(item);
                                            }
                                        }
                                    }
                                }
                            }
                        }
                    } catch { }
                }

                if (depth < 12 && results.Count < maxElements) {
                    try {
                        AutomationElement child = walker.GetFirstChild(el);
                        int childCount = 0;
                        while (child != null && childCount < 60 && visited + queue.Count < 700) {
                            queue.Enqueue(new KeyValuePair<AutomationElement, int>(child, depth + 1));
                            child = walker.GetNextSibling(child);
                            childCount++;
                        }
                    } catch { }
                }
            }

            return results;
        }

        private static string EncodeJpegBase64(Bitmap bmp, long quality) {
            ImageCodecInfo jpegCodec = null;
            foreach (var codec in ImageCodecInfo.GetImageEncoders()) {
                if (codec.MimeType == "image/jpeg") {
                    jpegCodec = codec;
                    break;
                }
            }
            using (var ms = new MemoryStream()) {
                if (jpegCodec != null) {
                    using (var encParams = new EncoderParameters(1)) {
                        encParams.Param[0] = new EncoderParameter(System.Drawing.Imaging.Encoder.Quality, quality);
                        bmp.Save(ms, jpegCodec, encParams);
                    }
                } else {
                    bmp.Save(ms, ImageFormat.Png);
                }
                return Convert.ToBase64String(ms.ToArray());
            }
        }

        public static SnapshotResult CaptureScreenshot(bool includeUiTree, int maxElements, int maxWidth, string windowTitle) {
            EnsureDpiAware();

            if (!string.IsNullOrEmpty(windowTitle)) {
                try {
                    FocusWindow(null, windowTitle, false);
                } catch { }
            }

            Rectangle bounds = Screen.PrimaryScreen.Bounds;
            IntPtr fg = GetForegroundWindow();
            string activeTitle = "Desktop";
            if (fg != IntPtr.Zero) {
                int len = GetWindowTextLength(fg);
                if (len > 0) {
                    var sb = new StringBuilder(len + 1);
                    GetWindowText(fg, sb, sb.Capacity);
                    activeTitle = sb.ToString().Trim();
                }
            }

            List<UiElementItem> elements = includeUiTree
                ? CollectUiElements(fg, activeTitle, bounds, maxElements)
                : new List<UiElementItem>();

            int targetWidth = bounds.Width;
            int targetHeight = bounds.Height;
            if (maxWidth > 0 && bounds.Width > maxWidth) {
                double ratio = (double)maxWidth / bounds.Width;
                targetWidth = maxWidth;
                targetHeight = Math.Max(1, (int)Math.Round(bounds.Height * ratio));
            }
            double scaleX = (double)targetWidth / bounds.Width;
            double scaleY = (double)targetHeight / bounds.Height;

            string cleanB64;
            string annotatedB64;
            string desktopName = GetCurrentDesktopName();
            bool desktopUnavailable = false;
            string warning = null;

            using (Bitmap rawBmp = new Bitmap(bounds.Width, bounds.Height, PixelFormat.Format24bppRgb)) {
                using (Graphics g = Graphics.FromImage(rawBmp)) {
                    try {
                        g.CopyFromScreen(bounds.Left, bounds.Top, 0, 0, bounds.Size, CopyPixelOperation.SourceCopy);
                    } catch (Exception ex) {
                        desktopUnavailable = true;
                        warning = "Superficie grafica do desktop indisponivel nesta sessao (" + desktopName + ": " + ex.Message + "). Execute o Anamnesis diretamente na sua sessao interativa do Windows (start-anamnesis.bat).";
                        g.Clear(Color.FromArgb(11, 14, 20));
                        using (Pen borderPen = new Pen(Color.FromArgb(56, 189, 248), 2f))
                        using (Font titleFont = new Font("Segoe UI", 20f, FontStyle.Bold))
                        using (Font bodyFont = new Font("Segoe UI", 12f, FontStyle.Regular))
                        using (Font monoFont = new Font("Consolas", 11f, FontStyle.Regular))
                        using (Brush titleBrush = new SolidBrush(Color.FromArgb(230, 237, 243)))
                        using (Brush mutedBrush = new SolidBrush(Color.FromArgb(148, 163, 184)))
                        using (Brush accentBrush = new SolidBrush(Color.FromArgb(56, 189, 248))) {
                            int pad = 64;
                            g.DrawRectangle(borderPen, pad, pad, bounds.Width - pad * 2, bounds.Height - pad * 2);
                            g.DrawString("Anamnesis — Desktop grafico indisponivel nesta sessao", titleFont, titleBrush, pad + 32, pad + 36);
                            g.DrawString("Desktop atual: " + desktopName + " | Resolucao: " + bounds.Width + "x" + bounds.Height, monoFont, accentBrush, pad + 32, pad + 92);
                            g.DrawString("Motivo: " + ex.Message + "\nPara capturar janelas reais e operar o Windows UI Automation, inicie via start-anamnesis.bat na sessao interativa.", bodyFont, mutedBrush, new RectangleF(pad + 32, pad + 136, bounds.Width - pad * 2 - 64, 160));
                        }
                    }
                }

                using (Bitmap cleanScaled = new Bitmap(targetWidth, targetHeight)) {
                    using (Graphics gs = Graphics.FromImage(cleanScaled)) {
                        gs.InterpolationMode = InterpolationMode.HighQualityBicubic;
                        gs.CompositingQuality = CompositingQuality.HighQuality;
                        gs.DrawImage(rawBmp, 0, 0, targetWidth, targetHeight);
                    }
                    cleanB64 = EncodeJpegBase64(cleanScaled, 80L);

                    if (elements.Count == 0 || desktopUnavailable) {
                        annotatedB64 = cleanB64;
                    } else {
                        using (Bitmap annotated = new Bitmap(cleanScaled)) {
                            using (Graphics ga = Graphics.FromImage(annotated))
                            using (Font tagFont = new Font("Consolas", 9f, FontStyle.Bold))
                            using (Pen boxPen = new Pen(Color.FromArgb(230, 56, 189, 248), 1.6f))
                            using (Brush pillBg = new SolidBrush(Color.FromArgb(235, 11, 14, 20)))
                            using (Brush pillText = new SolidBrush(Color.FromArgb(255, 56, 189, 248))) {
                                ga.SmoothingMode = SmoothingMode.AntiAlias;
                                foreach (var el in elements) {
                                    float sx = (float)((el.bounds["x"] - bounds.Left) * scaleX);
                                    float sy = (float)((el.bounds["y"] - bounds.Top) * scaleY);
                                    float sw = Math.Max(6f, (float)(el.bounds["width"] * scaleX));
                                    float sh = Math.Max(6f, (float)(el.bounds["height"] * scaleY));

                                    ga.DrawRectangle(boxPen, sx, sy, sw, sh);

                                    SizeF textSize = ga.MeasureString(el.tag, tagFont);
                                    float labelW = textSize.Width + 4f;
                                    float labelH = textSize.Height;
                                    float lx = Math.Max(0f, Math.Min(targetWidth - labelW, sx));
                                    float ly = sy >= labelH ? sy - labelH : sy;

                                    ga.FillRectangle(pillBg, lx, ly, labelW, labelH);
                                    ga.DrawRectangle(boxPen, lx, ly, labelW, labelH);
                                    ga.DrawString(el.tag, tagFont, pillText, lx + 2f, ly);
                                }
                            }
                            annotatedB64 = EncodeJpegBase64(annotated, 80L);
                        }
                    }
                }
            }

            var res = new SnapshotResult();
            res.timestamp = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();
            res.width = targetWidth;
            res.height = targetHeight;
            res.screenWidth = bounds.Width;
            res.screenHeight = bounds.Height;
            res.scaleX = scaleX;
            res.scaleY = scaleY;
            res.imageBase64 = cleanB64;
            res.annotatedBase64 = annotatedB64;
            res.activeWindow = activeTitle;
            res.elements = elements;
            res.desktopUnavailable = desktopUnavailable;
            res.desktopName = desktopName;
            res.warning = warning;
            return res;
        }

        public static void Click(int x, int y, string button) {
            EnsureDpiAware();
            SetCursorPos(x, y);
            Thread.Sleep(30);

            string btn = (button ?? "left").ToLowerInvariant();
            if (btn == "right") {
                SendMouseFlags(MOUSEEVENTF_RIGHTDOWN, MOUSEEVENTF_RIGHTUP, 0);
            } else if (btn == "middle") {
                SendMouseFlags(MOUSEEVENTF_MIDDLEDOWN, MOUSEEVENTF_MIDDLEUP, 0);
            } else if (btn == "double") {
                SendMouseFlags(MOUSEEVENTF_LEFTDOWN, MOUSEEVENTF_LEFTUP, 0);
                Thread.Sleep(55);
                SendMouseFlags(MOUSEEVENTF_LEFTDOWN, MOUSEEVENTF_LEFTUP, 0);
            } else {
                SendMouseFlags(MOUSEEVENTF_LEFTDOWN, MOUSEEVENTF_LEFTUP, 0);
            }
        }

        private static void SendMouseFlags(uint downFlag, uint upFlag, uint mouseData) {
            INPUT[] inputs = new INPUT[2];
            inputs[0].type = INPUT_MOUSE;
            inputs[0].U.mi.dwFlags = downFlag;
            inputs[0].U.mi.mouseData = mouseData;

            inputs[1].type = INPUT_MOUSE;
            inputs[1].U.mi.dwFlags = upFlag;
            inputs[1].U.mi.mouseData = mouseData;

            SendInput(2, inputs, Marshal.SizeOf(typeof(INPUT)));
        }

        public static void Scroll(int? x, int? y, int delta) {
            EnsureDpiAware();
            if (x.HasValue && y.HasValue) {
                SetCursorPos(x.Value, y.Value);
                Thread.Sleep(25);
            }
            INPUT[] inputs = new INPUT[1];
            inputs[0].type = INPUT_MOUSE;
            inputs[0].U.mi.dwFlags = MOUSEEVENTF_WHEEL;
            inputs[0].U.mi.mouseData = unchecked((uint)delta);
            SendInput(1, inputs, Marshal.SizeOf(typeof(INPUT)));
        }

        public static void Drag(int fromX, int fromY, int toX, int toY, int steps) {
            EnsureDpiAware();
            int safeSteps = Math.Max(4, Math.Min(60, steps));
            SetCursorPos(fromX, fromY);
            Thread.Sleep(40);

            INPUT[] down = new INPUT[1];
            down[0].type = INPUT_MOUSE;
            down[0].U.mi.dwFlags = MOUSEEVENTF_LEFTDOWN;
            SendInput(1, down, Marshal.SizeOf(typeof(INPUT)));
            Thread.Sleep(40);

            for (int i = 1; i <= safeSteps; i++) {
                double t = (double)i / safeSteps;
                int cx = (int)Math.Round(fromX + (toX - fromX) * t);
                int cy = (int)Math.Round(fromY + (toY - fromY) * t);
                SetCursorPos(cx, cy);
                Thread.Sleep(12);
            }

            Thread.Sleep(30);
            INPUT[] up = new INPUT[1];
            up[0].type = INPUT_MOUSE;
            up[0].U.mi.dwFlags = MOUSEEVENTF_LEFTUP;
            SendInput(1, up, Marshal.SizeOf(typeof(INPUT)));
        }

        private static void SendVirtualKey(ushort vk, bool keyUp) {
            INPUT[] inputs = new INPUT[1];
            inputs[0].type = INPUT_KEYBOARD;
            inputs[0].U.ki.wVk = vk;
            inputs[0].U.ki.dwFlags = keyUp ? KEYEVENTF_KEYUP : 0u;
            if (vk == 0x2D || vk == 0x2E || vk == 0x21 || vk == 0x22 ||
                vk == 0x23 || vk == 0x24 || vk == 0x25 || vk == 0x26 ||
                vk == 0x27 || vk == 0x28 || vk == 0x5B || vk == 0x5C) {
                inputs[0].U.ki.dwFlags |= KEYEVENTF_EXTENDEDKEY;
            }
            SendInput(1, inputs, Marshal.SizeOf(typeof(INPUT)));
        }

        public static void TypeText(string text, bool pressEnter) {
            EnsureDpiAware();
            if (!string.IsNullOrEmpty(text)) {
                string normalized = text.Replace("\r\n", "\n").Replace("\r", "\n");
                foreach (char ch in normalized) {
                    if (ch == '\n') {
                        SendVirtualKey(0x0D, false);
                        SendVirtualKey(0x0D, true);
                        Thread.Sleep(8);
                        continue;
                    }
                    if (ch == '\t') {
                        SendVirtualKey(0x09, false);
                        SendVirtualKey(0x09, true);
                        Thread.Sleep(8);
                        continue;
                    }
                    INPUT[] inputs = new INPUT[2];
                    inputs[0].type = INPUT_KEYBOARD;
                    inputs[0].U.ki.wScan = (ushort)ch;
                    inputs[0].U.ki.dwFlags = KEYEVENTF_UNICODE;

                    inputs[1].type = INPUT_KEYBOARD;
                    inputs[1].U.ki.wScan = (ushort)ch;
                    inputs[1].U.ki.dwFlags = KEYEVENTF_UNICODE | KEYEVENTF_KEYUP;

                    SendInput(2, inputs, Marshal.SizeOf(typeof(INPUT)));
                    Thread.Sleep(4);
                }
            }
            if (pressEnter) {
                Thread.Sleep(20);
                SendVirtualKey(0x0D, false);
                SendVirtualKey(0x0D, true);
            }
        }

        private static ushort ResolveKey(string keyName) {
            string k = (keyName ?? "").Trim().ToLowerInvariant();
            switch (k) {
                case "ctrl": case "control": return 0x11;
                case "lctrl": return 0xA2;
                case "alt": case "menu": return 0x12;
                case "shift": return 0x10;
                case "win": case "lwin": case "meta": case "super": return 0x5B;
                case "enter": case "return": return 0x0D;
                case "tab": return 0x09;
                case "esc": case "escape": return 0x1B;
                case "space": return 0x20;
                case "backspace": case "back": return 0x08;
                case "delete": case "del": return 0x2E;
                case "insert": case "ins": return 0x2D;
                case "home": return 0x24;
                case "end": return 0x23;
                case "pgup": case "pageup": return 0x21;
                case "pgdn": case "pagedown": return 0x22;
                case "left": return 0x25;
                case "up": return 0x26;
                case "right": return 0x27;
                case "down": return 0x28;
                case "capslock": return 0x14;
                case "printscreen": case "prtsc": return 0x2C;
                case "plus": return 0xBB;
                case "minus": return 0xBD;
                case "slash": return 0xBF;
                case "period": return 0xBE;
                case "comma": return 0xBC;
            }
            if (k.StartsWith("f") && k.Length >= 2 && k.Length <= 3) {
                int fnum;
                if (int.TryParse(k.Substring(1), out fnum) && fnum >= 1 && fnum <= 12) {
                    return (ushort)(0x70 + fnum - 1);
                }
            }
            if (k.Length == 1) {
                char c = char.ToUpperInvariant(k[0]);
                if ((c >= 'A' && c <= 'Z') || (c >= '0' && c <= '9')) {
                    return (ushort)c;
                }
            }
            throw new Exception("Tecla desconhecida: " + keyName);
        }

        public static void Hotkey(string[] keys) {
            EnsureDpiAware();
            if (keys == null || keys.Length == 0) {
                throw new Exception("Nenhuma tecla informada.");
            }
            var vks = new List<ushort>();
            foreach (var k in keys) {
                vks.Add(ResolveKey(k));
            }
            foreach (var vk in vks) {
                SendVirtualKey(vk, false);
                Thread.Sleep(15);
            }
            Thread.Sleep(35);
            for (int i = vks.Count - 1; i >= 0; i--) {
                SendVirtualKey(vks[i], true);
                Thread.Sleep(12);
            }
        }
    }
}
'@

Add-Type -TypeDefinition $csharpCode -ReferencedAssemblies @(
    "System.Drawing",
    "System.Windows.Forms",
    "WindowsBase",
    "UIAutomationClient",
    "UIAutomationTypes"
)

[AnamnesisCua.NativeHost]::EnsureDpiAware()

$serializer = New-Object System.Web.Script.Serialization.JavaScriptSerializer
$serializer.MaxJsonLength = 67108864

function Write-JsonResponse($obj) {
    $json = $serializer.Serialize($obj)
    [Console]::Out.WriteLine($json)
    [Console]::Out.Flush()
}

while ($true) {
    $line = [Console]::In.ReadLine()
    if ($null -eq $line) { break }
    $trimmed = $line.Trim()
    if ([string]::IsNullOrEmpty($trimmed)) { continue }

    $reqId = ""
    try {
        $req = $serializer.DeserializeObject($trimmed)
        if ($req.ContainsKey("id")) { $reqId = [string]$req["id"] }
        $cmd = [string]$req["cmd"]

        switch ($cmd) {
            "ping" {
                Write-JsonResponse @{ id = $reqId; ok = $true; data = @{ status = "ready" } }
            }
            "desktop_info" {
                $info = [AnamnesisCua.NativeHost]::GetDesktopInfo()
                Write-JsonResponse @{ id = $reqId; ok = $true; data = $info }
            }
            "list_windows" {
                $wins = [AnamnesisCua.NativeHost]::ListWindows()
                Write-JsonResponse @{ id = $reqId; ok = $true; data = $wins }
            }
            "focus_window" {
                $handle = if ($req.ContainsKey("handle")) { [string]$req["handle"] } else { $null }
                $titleContains = if ($req.ContainsKey("titleContains")) { [string]$req["titleContains"] } else { $null }
                $maximize = if ($req.ContainsKey("maximize")) { [bool]$req["maximize"] } else { $false }
                $data = [AnamnesisCua.NativeHost]::FocusWindow($handle, $titleContains, $maximize)
                Write-JsonResponse @{ id = $reqId; ok = $true; data = $data }
            }
            "screenshot" {
                $includeUiTree = if ($req.ContainsKey("includeUiTree")) { [bool]$req["includeUiTree"] } else { $true }
                $maxElements = if ($req.ContainsKey("maxElements")) { [int]$req["maxElements"] } else { 45 }
                $maxWidth = if ($req.ContainsKey("maxWidth")) { [int]$req["maxWidth"] } else { 1280 }
                $windowTitle = if ($req.ContainsKey("windowTitle")) { [string]$req["windowTitle"] } else { $null }
                $snap = [AnamnesisCua.NativeHost]::CaptureScreenshot($includeUiTree, $maxElements, $maxWidth, $windowTitle)
                Write-JsonResponse @{ id = $reqId; ok = $true; data = $snap }
            }
            "click" {
                $x = [int]$req["x"]
                $y = [int]$req["y"]
                $button = if ($req.ContainsKey("button")) { [string]$req["button"] } else { "left" }
                [AnamnesisCua.NativeHost]::Click($x, $y, $button)
                Write-JsonResponse @{ id = $reqId; ok = $true; data = @{ clicked = $true; x = $x; y = $y; button = $button } }
            }
            "type" {
                $text = if ($req.ContainsKey("text")) { [string]$req["text"] } else { "" }
                $pressEnter = if ($req.ContainsKey("pressEnter")) { [bool]$req["pressEnter"] } else { $false }
                [AnamnesisCua.NativeHost]::TypeText($text, $pressEnter)
                Write-JsonResponse @{ id = $reqId; ok = $true; data = @{ typed = $true; length = $text.Length } }
            }
            "hotkey" {
                $rawKeys = $req["keys"]
                $keys = New-Object System.Collections.Generic.List[string]
                foreach ($k in $rawKeys) { $keys.Add([string]$k) }
                [AnamnesisCua.NativeHost]::Hotkey($keys.ToArray())
                Write-JsonResponse @{ id = $reqId; ok = $true; data = @{ sent = $true; keys = $keys.ToArray() } }
            }
            "scroll" {
                $xVal = $null
                $yVal = $null
                if ($req.ContainsKey("x") -and $null -ne $req["x"]) { $xVal = [int]$req["x"] }
                if ($req.ContainsKey("y") -and $null -ne $req["y"]) { $yVal = [int]$req["y"] }
                $delta = if ($req.ContainsKey("delta")) { [int]$req["delta"] } else { -360 }
                [AnamnesisCua.NativeHost]::Scroll($xVal, $yVal, $delta)
                Write-JsonResponse @{ id = $reqId; ok = $true; data = @{ scrolled = $true; delta = $delta } }
            }
            "drag" {
                $fromX = [int]$req["fromX"]
                $fromY = [int]$req["fromY"]
                $toX = [int]$req["toX"]
                $toY = [int]$req["toY"]
                $steps = if ($req.ContainsKey("steps")) { [int]$req["steps"] } else { 18 }
                [AnamnesisCua.NativeHost]::Drag($fromX, $fromY, $toX, $toY, $steps)
                Write-JsonResponse @{ id = $reqId; ok = $true; data = @{ dragged = $true } }
            }
            "launch_app" {
                $target = [string]$req["target"]
                $args = if ($req.ContainsKey("args") -and $null -ne $req["args"]) { [string]$req["args"] } else { "" }
                if ([string]::IsNullOrWhiteSpace($args)) {
                    $proc = Start-Process -FilePath $target -PassThru
                } else {
                    $proc = Start-Process -FilePath $target -ArgumentList $args -PassThru
                }
                $pidOut = if ($null -ne $proc) { $proc.Id } else { 0 }
                Write-JsonResponse @{ id = $reqId; ok = $true; data = @{ launched = $true; target = $target; pid = $pidOut } }
            }
            default {
                Write-JsonResponse @{ id = $reqId; ok = $false; error = "Comando desconhecido: $cmd" }
            }
        }
    } catch {
        $errMsg = $_.Exception.Message
        if ($_.Exception.InnerException) {
            $errMsg = "$errMsg | $($_.Exception.InnerException.Message)"
        }
        Write-JsonResponse @{ id = $reqId; ok = $false; error = $errMsg }
    }
}
