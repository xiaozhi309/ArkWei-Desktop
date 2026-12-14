// SPDX-License-Identifier: Apache-2.0
// Adapted from LBEILC/StrongholdAssistant Launcher.cs for ArkWei Desktop.
using System;
using System.ComponentModel;
using System.Diagnostics;
using System.IO;
using System.Security;
using System.Windows.Forms;
using Microsoft.Win32;

internal static class Launcher
{
    private static int Main(string[] args)
    {
        // Windows 首个参数是映像路径，保留其后原始命令行的引号、空参数和空白。
        string line = Environment.CommandLine;
        bool quoted = false;
        int end = 0;
        for (; end < line.Length; end++)
        {
            if (line[end] == '"') quoted = !quoted;
            if (!quoted && (line[end] == ' ' || line[end] == '\t')) break;
        }

        string host = Path.Combine(AppDomain.CurrentDomain.BaseDirectory, "app", "ArkWeiDesktop.exe");
        var start = new ProcessStartInfo(host, line.Substring(end))
        {
            UseShellExecute = false,
            WorkingDirectory = AppDomain.CurrentDomain.BaseDirectory
        };

        Process process;
        try { process = Process.Start(start); }
        catch (Win32Exception ex)
        {
            ShowFailure(host, IsHostMissing(host), ex.NativeErrorCode + " " + ex.Message);
            return 1;
        }

        using (process)
        {
            // 宿主主动退出用 0 或 1；Windows 异常或 apphost 错误码的高位为 1（负数）。
            if (process.WaitForExit(10000) && process.ExitCode < 0)
            {
                ShowFailure(host, false, "0x" + process.ExitCode.ToString("X8"));
                return 1;
            }
            return 0;
        }
    }

    private static bool IsHostMissing(string host)
    {
        try { File.GetAttributes(host); }
        catch (FileNotFoundException) { return true; }
        catch (DirectoryNotFoundException) { return true; }
        catch (Exception ex) when (ex is UnauthorizedAccessException || ex is SecurityException || ex is IOException) { }
        return false;
    }

    private static int? ReadPolicyState()
    {
        try
        {
            return Registry.GetValue(@"HKEY_LOCAL_MACHINE\SYSTEM\CurrentControlSet\Control\CI\Policy",
                "VerifiedAndReputablePolicyState", null) as int?;
        }
        catch (Exception ex) when (ex is SecurityException || ex is UnauthorizedAccessException || ex is IOException)
        {
            return null;
        }
    }

    private static void ShowFailure(string host, bool missing, string detail)
    {
        int? state = ReadPolicyState();
        bool smartControl = state == 1 || state == 2;
        string scenario = missing ? "主程序缺失" : smartControl ? "智能应用控制拦截" : "启动被拦截";
        string version = "未知";
        try
        {
            version = FileVersionInfo.GetVersionInfo(Path.ChangeExtension(host, ".dll")).ProductVersion ?? version;
        }
        catch (Exception ex) when (ex is IOException || ex is UnauthorizedAccessException || ex is Win32Exception) { }

        try
        {
            string logs = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ApplicationData),
                "ArkWeiDesktop", "logs");
            Directory.CreateDirectory(logs);
            File.AppendAllText(Path.Combine(logs, "launcher.log"), string.Format(
                "{0:yyyy-MM-dd HH:mm:ss} 版本={1} 情况={2} 原因={3} 智能应用控制状态={4}{5}",
                DateTime.Now, version, scenario, detail.Replace('\r', ' ').Replace('\n', ' '),
                state.HasValue ? state.Value.ToString() : "未知", Environment.NewLine));
        }
        catch (Exception ex) when (ex is IOException || ex is UnauthorizedAccessException) { }

        string message = missing
            ? "ArkWei Desktop 未能启动：找不到主程序 app\\ArkWeiDesktop.exe，可能被安全软件隔离或解压不完整。\r\n\r\n" +
              "请检查 Windows 安全中心或其他杀毒软件隔离区并恢复，将程序目录加入信任，或重新解压完整压缩包。"
            : smartControl
            ? "ArkWei Desktop 未能启动：Windows「智能应用控制」拦截了未签名程序文件。\r\n\r\n" +
              "请打开「设置 → 隐私和安全性 → Windows 安全中心 → 应用和浏览器控制 → 智能应用控制」关闭后再启动。"
            : "ArkWei Desktop 未能启动：主程序 app\\ArkWeiDesktop.exe 无法正常运行，常见原因为安全软件拦截或文件缺失。\r\n\r\n" +
              "请检查安全软件隔离区、确认目录完整后重试；详细日志已写入 %APPDATA%\\ArkWeiDesktop\\logs\\launcher.log。";

        MessageBox.Show(message, "ArkWei Desktop", MessageBoxButtons.OK, MessageBoxIcon.Warning);
    }
}
