#ifndef StageDir
  #error StageDir is required
#endif
#ifndef OutputDir
  #error OutputDir is required
#endif
[Setup]
AppId={{952313F3-3E23-4D95-BD23-65BE3DB2A1EF}
AppName=Pi Studio
AppVersion=1.0.0
AppPublisher=Pi Studio
DefaultDirName={localappdata}\Programs\Pi Studio
DefaultGroupName=Pi Studio
PrivilegesRequired=lowest
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
OutputDir={#OutputDir}
OutputBaseFilename=Pi-Studio-Setup-1.0.0-x64
Compression=lzma2/fast
SolidCompression=yes
WizardStyle=modern
UninstallDisplayIcon={app}\desktop-app\Pi Studio.exe
CloseApplications=yes

[Languages]
Name: "brazilianportuguese"; MessagesFile: "compiler:Languages\BrazilianPortuguese.isl"

[Tasks]
Name: "desktopicon"; Description: "Criar atalho na área de trabalho"; GroupDescription: "Atalhos:"; Flags: unchecked

[Files]
Source: "{#StageDir}\*"; DestDir: "{app}"; Flags: ignoreversion recursesubdirs createallsubdirs

[Icons]
Name: "{group}\Pi Studio"; Filename: "{app}\desktop-app\Pi Studio.exe"; WorkingDir: "{app}"
Name: "{group}\Conectar conta OAuth"; Filename: "{app}\login-oauth.cmd"; WorkingDir: "{app}"
Name: "{autodesktop}\Pi Studio"; Filename: "{app}\desktop-app\Pi Studio.exe"; WorkingDir: "{app}"; Tasks: desktopicon

[Run]
Filename: "{app}\desktop-app\Pi Studio.exe"; Description: "Abrir o Pi Studio"; Flags: nowait postinstall skipifsilent
