; Inno Setup 6. Сборка: iscc installer.iss  (после dotnet publish -o publish)
#define AppName "VEXORA"
#define AppVersion "1.1.0"

[Setup]
AppId={{B6F3C0B8-5D0E-4C7B-9C55-7A1E2F6D9A11}
AppName={#AppName}
AppVersion={#AppVersion}
DefaultDirName={autopf}\VEXORA
DefaultGroupName=VEXORA
PrivilegesRequired=lowest
PrivilegesRequiredOverridesAllowed=dialog
OutputDir=dist
OutputBaseFilename=VEXORA-Setup-{#AppVersion}
SetupIconFile=icon.ico
UninstallDisplayIcon={app}\VEXORA.exe
Compression=lzma2
SolidCompression=yes
ArchitecturesInstallIn64BitMode=x64
WizardStyle=modern

[Languages]
Name: "russian"; MessagesFile: "compiler:Languages\Russian.isl"

[Tasks]
Name: "desktopicon"; Description: "Создать ярлык на рабочем столе"; GroupDescription: "Ярлыки:"

[Files]
Source: "publish\VEXORA.exe"; DestDir: "{app}"; Flags: ignoreversion

[Icons]
Name: "{group}\VEXORA"; Filename: "{app}\VEXORA.exe"
Name: "{autodesktop}\VEXORA"; Filename: "{app}\VEXORA.exe"; Tasks: desktopicon

[Run]
Filename: "{app}\VEXORA.exe"; Description: "Запустить VEXORA"; Flags: nowait postinstall skipifsilent
