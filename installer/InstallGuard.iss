// SPDX-License-Identifier: Apache-2.0
// Adapted from LBEILC/StrongholdAssistant (https://github.com/LBEILC/StrongholdAssistant).
// Modified for ArkWei Desktop files and protection of the separate profile directory.
const
  ReparsePointAttribute = $400;

function UpdateFileAttributes(FileName: String): Cardinal;
  external 'GetFileAttributesW@kernel32.dll stdcall';

function IsUpdateReparsePoint(const FileName: String): Boolean;
var
  Attributes: Cardinal;
begin
  Attributes := UpdateFileAttributes(FileName);
  Result := (Attributes <> $FFFFFFFF) and ((Attributes and ReparsePointAttribute) <> 0);
end;

// 在 InstallDelete 和文件复制之前检查，不能依赖 Restart Manager 关闭管理员进程。
function OpenUpdateFile(FileName: String; Access, Share: Cardinal;
  Security: Integer; Creation, Flags: Cardinal; Template: Integer): THandle;
  external 'CreateFileW@kernel32.dll stdcall';
function CloseUpdateFile(Handle: THandle): Boolean;
  external 'CloseHandle@kernel32.dll stdcall';

function CheckUpdateFile(const FileName: String): String;
var
  Handle: THandle;
begin
  Result := '';
  // OPEN_EXISTING：只申请写入/删除权限，不写、不截断、不删除文件。
  // 同时检查 DLL 映射和普通文件句柄，子进程即使在应用目录外也不能漏掉。
  Handle := OpenUpdateFile(FileName, $40010000, 7, 0, 3, 0, 0);
  if Handle = THandle(-1) then
    Result := FileName
  else
    CloseUpdateFile(Handle);
end;

function CheckUpdateFiles(const Directory, Mask: String; Recursive: Boolean): String;
var
  FindRec: TFindRec;
  FileName: String;
begin
  Result := '';
  if FindFirst(AddBackslash(Directory) + Mask, FindRec) then
  begin
    try
      repeat
        if (FindRec.Name <> '.') and (FindRec.Name <> '..') then
        begin
          FileName := AddBackslash(Directory) + FindRec.Name;
          if (FindRec.Attributes and ReparsePointAttribute) <> 0 then
            Result := FileName
          else if (FindRec.Attributes and FILE_ATTRIBUTE_DIRECTORY) <> 0 then
          begin
            if Recursive then Result := CheckUpdateFiles(FileName, '*', True);
          end
          else
            Result := CheckUpdateFile(FileName);
        end;
        if Result <> '' then Break;
      until not FindNext(FindRec);
    finally
      FindClose(FindRec);
    end;
  end;
end;

// FindFirst returns the long name even when the path uses a short-name alias.
function ExpandUpdatePath(const Directory: String): String;
var
  Parent, Leaf: String;
  FindRec: TFindRec;
begin
  Parent := ExtractFileDir(Directory);
  if (Parent = '') or (Parent = Directory) then
  begin
    Result := Directory;
    Exit;
  end;

  Leaf := ExtractFileName(Directory);
  if FindFirst(Directory, FindRec) then
  begin
    try
      Leaf := FindRec.Name;
    finally
      FindClose(FindRec);
    end;
  end;
  Result := AddBackslash(ExpandUpdatePath(Parent)) + Leaf;
end;

function CheckArkWeiFiles(const Directory, UserDataDir: String): String;
var
  AppPath, ProfilePath, Parent, Blocked, Subdirectory: String;
  FileMasks, Subdirectories: TArrayOfString;
  I: Integer;
begin
  AppPath := Uppercase(AddBackslash(ExpandUpdatePath(RemoveBackslashUnlessRoot(ExpandFileName(Directory)))));
  ProfilePath := Uppercase(AddBackslash(ExpandUpdatePath(RemoveBackslashUnlessRoot(ExpandFileName(UserDataDir)))));
  if (Pos(AppPath, ProfilePath) = 1) or (Pos(ProfilePath, AppPath) = 1) then
  begin
    Result := '安装目录不能与用户配置目录重叠。请选择其他目录。';
    Exit;
  end;

  // Reject junctions that could redirect writes into user data.
  Parent := RemoveBackslashUnlessRoot(ExpandFileName(Directory));
  while ExtractFileDir(Parent) <> Parent do
  begin
    if IsUpdateReparsePoint(Parent) then
    begin
      Result := '安装路径包含重解析点。请选择其他目录。' + #13#10 + Parent;
      Exit;
    end;
    Parent := ExtractFileDir(Parent);
  end;

  if CheckForMutexes('{#AppMutexName}') then
  begin
    Result := 'ArkWei Desktop 正在运行，请退出程序后重试。';
    Exit;
  end;

  Blocked := '';
  FileMasks := ['{#AppExe}', '*.dll', 'ArkWeiDesktop.*.json',
    'LICENSE', 'LICENSE.upstream', 'NOTICE', 'ASSETS.md', 'installed.json'];
  for I := 0 to GetArrayLength(FileMasks) - 1 do
  begin
    Blocked := CheckUpdateFiles(Directory, FileMasks[I], False);
    if Blocked <> '' then Break;
  end;

  Subdirectories := ['ui', 'data', 'runtimes'];
  for I := 0 to GetArrayLength(Subdirectories) - 1 do
  begin
    if Blocked <> '' then Break;
    Subdirectory := AddBackslash(Directory) + Subdirectories[I];
    if IsUpdateReparsePoint(Subdirectory) or FileExists(Subdirectory) then
      Blocked := Subdirectory
    else
      Blocked := CheckUpdateFiles(Subdirectory, '*', True);
  end;

  Result := '';
  if Blocked <> '' then
    Result := '程序文件被占用、无法修改或包含重解析点。请关闭相关程序并检查路径后重试。' + #13#10 + Blocked;
end;
