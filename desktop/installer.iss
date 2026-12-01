#ifndef StageDir
  #error StageDir is required
#endif
#ifndef OutputDir
  #error OutputDir is required
#endif
[Setup]
AppId={{952313F3-3E23-4D95-BD23-65BE3DB2A1EF}
AppName=Anamnesis
AppVersion=1.1.0
AppPublisher=Anamnesis
DefaultDirName={localappdata}\Programs\Anamnesis
DefaultGroupName=Anamnesis
UsePreviousGroup=no
PrivilegesRequired=lowest
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
OutputDir={#OutputDir}
OutputBaseFilename=Anamnesis-Setup-1.1.0-x64
Compression=lzma2/fast
SolidCompression=yes
WizardStyle=modern
UninstallDisplayIcon={app}\desktop-app\Anamnesis.exe
CloseApplications=yes

[Languages]
Name: "brazilianportuguese"; MessagesFile: "compiler:Languages\BrazilianPortuguese.isl"

[Tasks]
Name: "desktopicon"; Description: "Criar atalho na área de trabalho"; GroupDescription: "Atalhos:"; Flags: unchecked

[Files]
Source: "{#StageDir}\*"; DestDir: "{app}"; Flags: ignoreversion recursesubdirs createallsubdirs

[Icons]
Name: "{group}\Anamnesis"; Filename: "{app}\desktop-app\Anamnesis.exe"; WorkingDir: "{app}"
Name: "{group}\Conectar conta OAuth"; Filename: "{app}\login-oauth.cmd"; WorkingDir: "{app}"
Name: "{autodesktop}\Anamnesis"; Filename: "{app}\desktop-app\Anamnesis.exe"; WorkingDir: "{app}"; Tasks: desktopicon

[Run]
Filename: "{app}\desktop-app\Anamnesis.exe"; Description: "Abrir o Anamnesis"; Flags: nowait postinstall skipifsilent
