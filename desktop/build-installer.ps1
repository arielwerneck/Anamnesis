param(
    [Parameter(Mandatory=$true)][string]$StageDir,
    [Parameter(Mandatory=$true)][string]$OutputDir,
    [Parameter(Mandatory=$true)][string]$InnoCompiler,
    [string]$NodeExe = (Get-Command node.exe).Source
)
$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $PSScriptRoot
$StageDir = [IO.Path]::GetFullPath($StageDir)
$OutputDir = [IO.Path]::GetFullPath($OutputDir)
if (Test-Path $StageDir) { throw "A pasta temporária já existe. Use uma pasta vazia e inexistente: $StageDir" }
if (-not (Test-Path $InnoCompiler)) { throw "Compilador Inno Setup não encontrado: $InnoCompiler" }
$version = & $NodeExe --version
if ($version -notmatch '^v\d+\.\d+\.\d+$' -or [version]$version.TrimStart('v') -lt [version]'22.19.0') { throw "Node.js 22.19+ é necessário: $version" }
New-Item -ItemType Directory -Force -Path $StageDir,$OutputDir,(Join-Path $StageDir 'runtime') | Out-Null
& powershell.exe -NoProfile -ExecutionPolicy Bypass -File (Join-Path $PSScriptRoot 'build-desktop.ps1') -SkipShortcuts -OutputDir (Join-Path $StageDir 'desktop-app')
if ($LASTEXITCODE -ne 0) { throw "Falha ao compilar o aplicativo" }
foreach ($folder in @('dist','server','shared','node_modules')) {
    $source = Join-Path $root $folder
    if (-not (Test-Path $source)) { throw "Pasta ausente: $source" }
    & robocopy $source (Join-Path $StageDir $folder) /E /XD .cache /NFL /NDL /NJH /NJS /NP | Out-Null
    if ($LASTEXITCODE -ge 8) { throw "Falha ao copiar $folder (robocopy $LASTEXITCODE)" }
}
Copy-Item (Join-Path $root 'package.json') $StageDir
Copy-Item (Join-Path $PSScriptRoot 'login-oauth.cmd') $StageDir
Copy-Item $NodeExe (Join-Path $StageDir 'runtime\node.exe')
Copy-Item (Join-Path $PSScriptRoot 'node-LICENSE') (Join-Path $StageDir 'runtime\LICENSE')
$longPath = Get-ChildItem -LiteralPath $StageDir -Recurse -File | Where-Object { $_.FullName.Length -ge 260 } | Select-Object -First 1
if ($longPath) { throw "O caminho temporário é longo demais para o compilador. Use um StageDir mais curto, próximo à raiz do disco." }
& $InnoCompiler /Qp "/DStageDir=$StageDir" "/DOutputDir=$OutputDir" (Join-Path $PSScriptRoot 'installer.iss')
if ($LASTEXITCODE -ne 0) { throw "Falha ao compilar o instalador" }
