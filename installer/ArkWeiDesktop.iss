; SPDX-License-Identifier: Apache-2.0
; Adapted from LBEILC/StrongholdAssistant (https://github.com/LBEILC/StrongholdAssistant).
; Modified for ArkWei Desktop packaging, file ownership and user data protection.
#define AppExe "ArkWeiDesktop.exe"
#define AppMutexName "Local\ArkWeiDesktop"
#ifndef AppVersion
  #define AppVersion "0.1.0"
#endif

[Setup]
AppId={{DBECD32A-576B-44E8-BAAF-A9BD83105B21}
AppName=ArkWei Desktop · 卫戍协议桌面助手
AppVersion={#AppVersion}
AppPublisher=ArkWei-Desktop Contributors
DefaultDirName={localappdata}\Programs\ArkWeiDesktop
DefaultGroupName=ArkWei Desktop
DisableProgramGroupPage=yes
PrivilegesRequired=lowest
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
AppMutex={#AppMutexName}
CloseApplications=yes
RestartApplications=no
OutputDir={#ReleaseDir}
OutputBaseFilename=ArkWeiDesktop-v{#AppVersion}-setup
Compression=lzma2
SolidCompression=yes
#if FileExists(SourcePath + "..\branding\icon.ico")
SetupIconFile=..\branding\icon.ico
#endif
UninstallDisplayIcon={app}\{#AppExe}

[Languages]
Name: "chinesesimplified"; MessagesFile: "ChineseSimplified.isl"

[Messages]
SetupAppRunningError=ArkWei Desktop 正在运行，请退出程序后重试。

[Tasks]
Name: "desktopicon"; Description: "{cm:CreateDesktopIcon}"; GroupDescription: "{cm:AdditionalIcons}"; Flags: unchecked

[InstallDelete]
Type: files; Name: "{app}\{#AppExe}"
Type: files; Name: "{app}\*.dll"
Type: files; Name: "{app}\ArkWeiDesktop.*.json"
Type: filesandordirs; Name: "{app}\app"
Type: filesandordirs; Name: "{app}\ui"
Type: filesandordirs; Name: "{app}\data"
Type: filesandordirs; Name: "{app}\runtimes"

[Files]
Source: "..\branding\icon.ico"; DestDir: "{app}"; DestName: "ArkWei-Isomorphism.ico"; Flags: ignoreversion
Source: "{#PublishDir}\app\*"; DestDir: "{app}\app"; Flags: ignoreversion recursesubdirs createallsubdirs
Source: "{#PublishDir}\ui\*"; DestDir: "{app}\ui"; Flags: ignoreversion recursesubdirs createallsubdirs
Source: "{#PublishDir}\data\*"; DestDir: "{app}\data"; Flags: ignoreversion recursesubdirs createallsubdirs skipifsourcedoesntexist
Source: "{#PublishDir}\LICENSE"; DestDir: "{app}"; Flags: ignoreversion
Source: "{#PublishDir}\LICENSE.upstream"; DestDir: "{app}"; Flags: ignoreversion
Source: "{#PublishDir}\NOTICE"; DestDir: "{app}"; Flags: ignoreversion
Source: "{#PublishDir}\ASSETS.md"; DestDir: "{app}"; Flags: ignoreversion
Source: "installed.json"; DestDir: "{app}"; Flags: ignoreversion
Source: "{#PublishDir}\{#AppExe}"; DestDir: "{app}"; Flags: ignoreversion

[Icons]
Name: "{group}\ArkWei Desktop"; Filename: "{app}\{#AppExe}"; IconFilename: "{app}\ArkWei-Isomorphism.ico"
Name: "{autodesktop}\ArkWei Desktop"; Filename: "{app}\{#AppExe}"; IconFilename: "{app}\ArkWei-Isomorphism.ico"; Tasks: desktopicon

[Run]
Filename: "{app}\{#AppExe}"; Description: "运行 ArkWei Desktop"; Flags: nowait postinstall skipifsilent

[Code]
#include "InstallGuard.iss"

function PrepareToInstall(var NeedsRestart: Boolean): String;
begin
  Result := CheckArkWeiFiles(ExpandConstant('{app}'),
    ExpandConstant('{userappdata}\ArkWeiDesktop'));
end;

procedure CurUninstallStepChanged(CurUninstallStep: TUninstallStep);
var
  UserDataDir: String;
begin
  if (CurUninstallStep = usPostUninstall) and not UninstallSilent then
  begin
    UserDataDir := ExpandConstant('{userappdata}\ArkWeiDesktop');
    if DirExists(UserDataDir) then
      if SuppressibleMsgBox('是否同时删除用户配置与复盘数据（%AppData%\ArkWeiDesktop）？',
        mbConfirmation, MB_YESNO or MB_DEFBUTTON2, IDNO) = IDYES then
        if not DelTree(UserDataDir, True, True, True) then
          MsgBox('部分用户数据无法删除，请检查目录：' + UserDataDir, mbError, MB_OK);
  end;
end;
