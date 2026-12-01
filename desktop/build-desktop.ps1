param(
    [switch]$SkipWebBuild,
    [switch]$SkipShortcuts,
    [string]$OutputDir
)

$ErrorActionPreference = "Stop"

$ProjectRoot = Split-Path -Parent $PSScriptRoot
$DesktopDir = $PSScriptRoot
$VendorDir = Join-Path $DesktopDir "vendor\webview2"
$OutDir = if ($OutputDir) { [IO.Path]::GetFullPath($OutputDir) } else { Join-Path $ProjectRoot "desktop-app" }
$IconPath = Join-Path $DesktopDir "anamnesis.ico"
$ExePath = Join-Path $OutDir "Anamnesis.exe"
$CscPath = "C:\Windows\Microsoft.NET\Framework64\v4.0.30319\csc.exe"

if (-not (Test-Path $CscPath)) {
    throw "Compilador C# (.NET Framework 4.x) não encontrado em $CscPath"
}

if (-not $SkipWebBuild) {
    Write-Host "1/5) Gerando build de produção da interface web..."
    Push-Location $ProjectRoot
    try {
        & npm.cmd run build
        if ($LASTEXITCODE -ne 0) { throw "Falha no npm.cmd run build." }
    } finally {
        Pop-Location
    }
}

Write-Host "2/5) Gerando ícone nativo do Windows (anamnesis.ico)..."
& powershell.exe -NoProfile -ExecutionPolicy Bypass -File (Join-Path $DesktopDir "generate-icon.ps1") -OutputPath $IconPath
if ($LASTEXITCODE -ne 0) { throw "Falha ao gerar ícone." }

$CoreDll = Join-Path $VendorDir "lib\net462\Microsoft.Web.WebView2.Core.dll"
$WinFormsDll = Join-Path $VendorDir "lib\net462\Microsoft.Web.WebView2.WinForms.dll"
$LoaderDll = Join-Path $VendorDir "runtimes\win-x64\native\WebView2Loader.dll"

if (-not (Test-Path $CoreDll) -or -not (Test-Path $WinFormsDll) -or -not (Test-Path $LoaderDll)) {
    Write-Host "3/5) Baixando assemblies Microsoft.Web.WebView2..."
    $zipPath = Join-Path $DesktopDir "vendor\webview2.zip"
    New-Item -ItemType Directory -Force -Path (Split-Path -Parent $zipPath) | Out-Null
    Invoke-WebRequest -Uri "https://www.nuget.org/api/v2/package/Microsoft.Web.WebView2/1.0.2903.40" -OutFile $zipPath -UseBasicParsing
    Expand-Archive -Path $zipPath -DestinationPath $VendorDir -Force
    Remove-Item -Force $zipPath -ErrorAction SilentlyContinue
} else {
    Write-Host "3/5) Assemblies WebView2 prontos."
}

Write-Host "4/5) Compilando executável nativo Windows: $ExePath ..."
New-Item -ItemType Directory -Force -Path $OutDir | Out-Null
Copy-Item -Force $CoreDll $OutDir
Copy-Item -Force $WinFormsDll $OutDir
Copy-Item -Force $LoaderDll $OutDir
Copy-Item -Force $IconPath (Join-Path $OutDir "anamnesis.ico")

$cscArgs = @(
    "/nologo",
    "/target:winexe",
    "/platform:x64",
    "/optimize+",
    "/out:$ExePath",
    "/win32icon:$IconPath",
    "/win32manifest:$(Join-Path $DesktopDir 'app.manifest')",
    "/r:System.dll",
    "/r:System.Core.dll",
    "/r:System.Drawing.dll",
    "/r:System.Windows.Forms.dll",
    "/r:$CoreDll",
    "/r:$WinFormsDll",
    (Join-Path $DesktopDir "AnamnesisApp.cs")
)

& $CscPath @cscArgs
if ($LASTEXITCODE -ne 0) {
    throw "Falha na compilação C# de Anamnesis.exe"
}

if (-not $SkipShortcuts) {
    Write-Host "5/5) Criando atalhos na Área de Trabalho e no Menu Iniciar..."
    $shell = New-Object -ComObject WScript.Shell

    $desktopLnk = Join-Path ([Environment]::GetFolderPath("Desktop")) "Anamnesis.lnk"
    $sc1 = $shell.CreateShortcut($desktopLnk)
    $sc1.TargetPath = $ExePath
    $sc1.WorkingDirectory = $OutDir
    $sc1.IconLocation = "$ExePath,0"
    $sc1.Description = "Anamnesis — Autonomous Agent Harness"
    $sc1.Save()

    $startMenuLnk = Join-Path ([Environment]::GetFolderPath("Programs")) "Anamnesis.lnk"
    $sc2 = $shell.CreateShortcut($startMenuLnk)
    $sc2.TargetPath = $ExePath
    $sc2.WorkingDirectory = $OutDir
    $sc2.IconLocation = "$ExePath,0"
    $sc2.Description = "Anamnesis — Autonomous Agent Harness"
    $sc2.Save()

    Write-Host "   Atalho Desktop:     $desktopLnk"
    Write-Host "   Atalho Menu Iniciar: $startMenuLnk"
}

Write-Host ""
Write-Host "[PASS] Programa Windows compilado com sucesso: $ExePath"
