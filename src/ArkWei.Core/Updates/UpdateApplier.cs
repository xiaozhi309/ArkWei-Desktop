using System.Diagnostics;
using System.IO.Compression;
using System.Text;

namespace ArkWei.Core.Updates;

public interface IUpdateApplier
{
    Task ApplyAsync(string packagePath, string expectedSha256, InstallMode mode,
        CancellationToken cancellationToken = default);
}

public sealed class UpdateApplier : IUpdateApplier
{
    private readonly string installDirectory;
    private readonly string userDataDirectory;
    private const string Launcher = "ArkWeiDesktop.exe";

    public UpdateApplier(string? installDirectory = null)
    {
        this.installDirectory = PackageLayout.ResolveRoot(installDirectory);
        userDataDirectory = new Storage.AppDataPaths().RootDirectory;
    }

    public async Task ApplyAsync(string packagePath, string expectedSha256, InstallMode mode,
        CancellationToken cancellationToken = default)
    {
        if (!await Sha256Verifier.VerifyAsync(packagePath, expectedSha256, cancellationToken))
            throw new InvalidDataException("更新包 SHA-256 校验失败。");

        if (!OperatingSystem.IsWindows())
            throw new PlatformNotSupportedException("更新安装仅支持 Windows。");

        packagePath = Path.GetFullPath(packagePath);
        if (ContainsPath(installDirectory, userDataDirectory) || ContainsPath(userDataDirectory, installDirectory)
            || ContainsPath(userDataDirectory, packagePath))
            throw new InvalidOperationException("程序目录与用户数据目录必须相互独立。");

        EnsureRegularDirectory(installDirectory);
        EnsureRegularDirectory(Path.GetDirectoryName(packagePath)!);
        if ((File.GetAttributes(packagePath) & FileAttributes.ReparsePoint) != 0)
            throw new InvalidOperationException("无法安全使用链接指向的更新包。");

        cancellationToken.ThrowIfCancellationRequested();
        if (mode == InstallMode.Installed)
        {
            var installer = new ProcessStartInfo(packagePath)
            {
                UseShellExecute = true,
                WorkingDirectory = Path.GetDirectoryName(packagePath)!
            };
            installer.ArgumentList.Add("/SILENT");
            installer.ArgumentList.Add("/CLOSEAPPLICATIONS");
            Launch(installer);
            return;
        }

        PreparePortableSwap(packagePath, cancellationToken);
    }

    private void PreparePortableSwap(string packagePath, CancellationToken cancellationToken)
    {
        if (!File.Exists(Path.Combine(installDirectory, Launcher)))
            throw new InvalidOperationException("当前目录缺少 ArkWeiDesktop.exe，无法安全替换。");

        var parent = Directory.GetParent(installDirectory)
            ?? throw new InvalidOperationException("无法替换磁盘根目录。");
        var staging = Path.Combine(parent.FullName, $".ArkWeiDesktop-update-{Guid.NewGuid():N}");
        var backup = Path.Combine(parent.FullName, $".ArkWeiDesktop-backup-{Guid.NewGuid():N}");
        var scriptPath = Path.Combine(Path.GetDirectoryName(packagePath)!, $"apply-{Guid.NewGuid():N}.ps1");
        try
        {
            ZipFile.ExtractToDirectory(packagePath, staging);
            var payload = staging;
            if (!File.Exists(Path.Combine(payload, Launcher)))
            {
                var directories = Directory.GetDirectories(staging);
                if (directories.Length == 1 && Directory.GetFiles(staging).Length == 0)
                    payload = directories[0];
            }
            if (!File.Exists(Path.Combine(payload, Launcher)))
                throw new InvalidDataException("绿色版更新包缺少 ArkWeiDesktop.exe。");

            cancellationToken.ThrowIfCancellationRequested();
            File.WriteAllText(scriptPath, CreateSwapScript(installDirectory, payload, backup, staging,
                packagePath, Environment.ProcessId));
            var powershell = new ProcessStartInfo(Path.Combine(Environment.SystemDirectory,
                "WindowsPowerShell", "v1.0", "powershell.exe"))
            {
                UseShellExecute = false,
                CreateNoWindow = true,
                WorkingDirectory = parent.FullName
            };
            foreach (var argument in new[] { "-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-File", scriptPath })
                powershell.ArgumentList.Add(argument);
            Launch(powershell);
        }
        catch
        {
            if (Directory.Exists(staging))
                Directory.Delete(staging, recursive: true);
            File.Delete(scriptPath);
            throw;
        }
    }

    internal static string CreateSwapScript(string target, string payload, string backup, string staging,
        string package, int processId)
    {
        static string Encoded(string path) => Convert.ToBase64String(Encoding.UTF8.GetBytes(path));

        return $$"""
            $ErrorActionPreference = 'Stop'
            function Decode-Path([string]$value) {
                return [Text.Encoding]::UTF8.GetString([Convert]::FromBase64String($value))
            }
            $target = Decode-Path '{{Encoded(target)}}'
            $payload = Decode-Path '{{Encoded(payload)}}'
            $backup = Decode-Path '{{Encoded(backup)}}'
            $staging = Decode-Path '{{Encoded(staging)}}'
            $package = Decode-Path '{{Encoded(package)}}'
            $original = Get-Process -Id {{processId}} -ErrorAction SilentlyContinue
            if ($null -ne $original -and -not $original.WaitForExit(120000)) {
                throw 'ArkWeiDesktop must exit before the update can be applied.'
            }
            [IO.Directory]::Move($target, $backup)
            $placed = $false
            try {
                [IO.Directory]::Move($payload, $target)
                $placed = $true
                Start-Process -FilePath ([IO.Path]::Combine($target, '{{Launcher}}')) -WorkingDirectory $target
            } catch {
                if ($placed) {
                    [IO.Directory]::Move($target, $payload)
                }
                [IO.Directory]::Move($backup, $target)
                throw
            }
            [IO.Directory]::Delete($backup, $true)
            if ([IO.Directory]::Exists($staging)) {
                [IO.Directory]::Delete($staging, $true)
            }
            [IO.File]::Delete($package)
            [IO.File]::Delete($PSCommandPath)
            """;
    }

    private static void EnsureRegularDirectory(string path)
    {
        for (var directory = new DirectoryInfo(path); directory is not null; directory = directory.Parent)
        {
            if ((directory.Attributes & FileAttributes.ReparsePoint) != 0)
                throw new InvalidOperationException("无法通过目录链接安全应用更新。");
        }
    }

    internal static bool ContainsPath(string root, string path)
    {
        var relative = Path.GetRelativePath(root, path);
        return !Path.IsPathRooted(relative) && relative != ".."
            && !relative.StartsWith(".." + Path.DirectorySeparatorChar, StringComparison.Ordinal);
    }

    private static void Launch(ProcessStartInfo info)
    {
        using var process = Process.Start(info) ?? throw new InvalidOperationException("无法启动更新程序。");
    }
}
