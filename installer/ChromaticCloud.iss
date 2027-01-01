; Chromatic Cloud installer (Inno Setup 6)
; Build: ISCC.exe /DMyAppVersion=0.5.1 installer\ChromaticCloud.iss
; Or run: python scripts\package-release.py 0.5.1

#ifndef MyAppVersion
  #define MyAppVersion "0.5.1"
#endif

#define MyAppName "Chromatic Cloud"
#define MyAppPublisher "Chromatic Cloud"
#define MyAppURL "https://github.com/Twe1vE-VCTCN/chromatic-cloud"
#define MyAppExeName "Chromatic Cloud.exe"

[Setup]
AppId={{7B2D8E4E-3D1C-4E1A-9D2F-6A1B5C8E9F01}
AppName={#MyAppName}
AppVersion={#MyAppVersion}
AppVerName={#MyAppName} {#MyAppVersion}
AppPublisher={#MyAppPublisher}
AppPublisherURL={#MyAppURL}
AppSupportURL={#MyAppURL}/issues
AppUpdatesURL={#MyAppURL}/releases
VersionInfoVersion={#MyAppVersion}.0
VersionInfoCompany={#MyAppPublisher}
VersionInfoDescription={#MyAppName} Setup
DefaultDirName={autopf}\{#MyAppName}
DefaultGroupName={#MyAppName}
DisableProgramGroupPage=yes
PrivilegesRequired=lowest
PrivilegesRequiredOverridesAllowed=dialog
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
OutputDir=..\build\release
OutputBaseFilename=ChromaticCloud-v{#MyAppVersion}-Setup
SetupIconFile=..\assets\icon.ico
UninstallDisplayIcon={app}\{#MyAppExeName}
Compression=lzma2/max
SolidCompression=yes
WizardStyle=modern
CloseApplications=yes
RestartApplications=no

[Languages]
Name: "english"; MessagesFile: "compiler:Default.isl"

[Tasks]
Name: "desktopicon"; Description: "{cm:CreateDesktopIcon}"; GroupDescription: "{cm:AdditionalIcons}"

[Files]
Source: "..\dist\ChromaticCloud\*"; DestDir: "{app}"; Flags: ignoreversion recursesubdirs createallsubdirs; Excludes: "config.ini"
Source: "..\dist\ChromaticCloud\compat-patches\*"; DestDir: "{userappdata}\..\..\.chromatic\cloudmusic.exe\compat-patches"; Flags: ignoreversion recursesubdirs createallsubdirs
Source: "..\README.md"; DestDir: "{app}"; Flags: ignoreversion
Source: "..\DESIGN.md"; DestDir: "{app}"; Flags: ignoreversion
Source: "..\LICENSE"; DestDir: "{app}"; Flags: ignoreversion

[Icons]
Name: "{userprograms}\{#MyAppName}"; Filename: "{app}\{#MyAppExeName}"; WorkingDir: "{app}"
Name: "{userprograms}\Uninstall {#MyAppName}"; Filename: "{uninstallexe}"
Name: "{autodesktop}\{#MyAppName}"; Filename: "{app}\{#MyAppExeName}"; WorkingDir: "{app}"; Tasks: desktopicon

[Run]
Filename: "{app}\{#MyAppExeName}"; Description: "{cm:LaunchProgram,{#MyAppName}}"; Flags: nowait postinstall skipifsilent

[UninstallDelete]
Type: files; Name: "{app}\config.ini"
Type: files; Name: "{autodesktop}\Chromatic Cloud.lnk"
Type: files; Name: "{userprograms}\Chromatic Cloud.lnk"

[Code]
function CleanPath(v: string): string;
var
  s: string;
  p: Integer;
begin
  s := Trim(v);
  if (Length(s) > 0) and (s[1] = '"') then
  begin
    s := Copy(s, 2, Length(s));
    p := Pos('"', s);
    if p > 0 then
      s := Copy(s, 1, p - 1);
  end
  else
  begin
    p := Pos(',', s);
    if p > 0 then
      s := Trim(Copy(s, 1, p - 1));
  end;
  Result := s;
end;

function ExeFromUninstall(v: string): string;
var
  s: string;
  i: Integer;
begin
  Result := '';
  s := CleanPath(v);
  if s = '' then
    Exit;
  for i := Length(s) downto 1 do
  begin
    if s[i] = '\' then
    begin
      Result := Copy(s, 1, i) + 'cloudmusic.exe';
      Exit;
    end;
  end;
end;

function ProbeReg(const Root: Integer; const Key: string): string;
var
  v: string;
  p: string;
begin
  Result := '';

  v := '';
  if RegQueryStringValue(Root, Key, 'DisplayIcon', v) then
  begin
    p := CleanPath(v);
    if (p <> '') and FileExists(p) then
    begin
      Result := p;
      Exit;
    end;
  end;

  v := '';
  if RegQueryStringValue(Root, Key, 'InstallLocation', v) then
  begin
    p := Trim(v);
    if p <> '' then
    begin
      if Copy(p, Length(p), 1) <> '\' then
        p := p + '\';
      p := p + 'cloudmusic.exe';
      if FileExists(p) then
      begin
        Result := p;
        Exit;
      end;
    end;
  end;

  v := '';
  if RegQueryStringValue(Root, Key, 'UninstallString', v) then
  begin
    p := ExeFromUninstall(v);
    if (p <> '') and FileExists(p) then
    begin
      Result := p;
      Exit;
    end;
  end;
end;

function FindCloudMusic(): string;
var
  Key: string;
  p: string;
  candidates: array[0..4] of string;
  i: Integer;
begin
  Result := '';
  Key := 'SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall\网易云音乐';

  p := ProbeReg(HKLM32, Key);
  if p <> '' then
  begin
    Result := p;
    Exit;
  end;
  p := ProbeReg(HKLM64, Key);
  if p <> '' then
  begin
    Result := p;
    Exit;
  end;
  p := ProbeReg(HKCU32, Key);
  if p <> '' then
  begin
    Result := p;
    Exit;
  end;
  p := ProbeReg(HKCU64, Key);
  if p <> '' then
  begin
    Result := p;
    Exit;
  end;

  candidates[0] := ExpandConstant('{pf}\NetEase\CloudMusic\cloudmusic.exe');
  candidates[1] := ExpandConstant('{pf32}\NetEase\CloudMusic\cloudmusic.exe');
  candidates[2] := 'C:\Program Files\NetEase\CloudMusic\cloudmusic.exe';
  candidates[3] := 'C:\Program Files (x86)\NetEase\CloudMusic\cloudmusic.exe';
  candidates[4] := 'D:\Program Files\NetEase\CloudMusic\cloudmusic.exe';
  for i := 0 to 4 do
  begin
    if FileExists(candidates[i]) then
    begin
      Result := candidates[i];
      Exit;
    end;
  end;
end;

procedure CurStepChanged(CurStep: TSetupStep);
var
  Target: string;
  Lines: TArrayOfString;
begin
  if CurStep = ssPostInstall then
  begin
    Target := FindCloudMusic();
    SetArrayLength(Lines, 8);
    Lines[0] := '# Chromatic Cloud 启动器配置（UTF-8）';
    Lines[1] := '# 由安装程序自动生成；如路径有误，可在启动器中重新选择并保存';
    Lines[2] := '';
    Lines[3] := 'target=' + Target;
    Lines[4] := 'args=';
    Lines[5] := 'dll=ChromaticCloud.dll';
    Lines[6] := 'watch_children=1';
    Lines[7] := 'poll_ms=15';
    SaveStringsToUTF8File(ExpandConstant('{app}\config.ini'), Lines, False);

    if (Target = '') and (not WizardSilent) then
      MsgBox('未自动检测到网易云音乐客户端。' + #13#10 +
        '启动 Chromatic Cloud 后会弹窗让你选择 cloudmusic.exe，选择一次后自动记住。',
        mbInformation, MB_OK);
  end;
end;
