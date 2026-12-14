using System.Reflection;
using ArkWei.Core.Models;

namespace ArkWei.Core.Updates;

public sealed class UpdateService
{
    private readonly string currentVersion;
    private readonly InstallMode installMode;
    private readonly HttpClient? httpClient;
    private readonly IUpdateApplier applier;
    private int updateStarted;

    public UpdateService(string? currentVersion = null, InstallMode? installMode = null,
        HttpClient? httpClient = null, IUpdateApplier? applier = null)
    {
        this.currentVersion = currentVersion ?? typeof(UpdateService).Assembly
            .GetCustomAttribute<AssemblyInformationalVersionAttribute>()!.InformationalVersion.Split('+', 2)[0];
        this.installMode = installMode ?? InstallModeDetector.Detect();
        this.httpClient = httpClient;
        this.applier = applier ?? new UpdateApplier();
    }

    public Task<UpdateCheckResult> CheckAsync(UpdateSettings settings, string? channel = null,
        CancellationToken cancellationToken = default) => (channel ?? settings.Channel) switch
    {
        "github" => new GitHubReleaseClient(httpClient).CheckAsync(currentVersion, installMode, settings, cancellationToken),
        "mirrorchyan" => new MirrorChyanClient(httpClient).CheckAsync(currentVersion, installMode, settings, cancellationToken),
        var unsupported => Task.FromResult(new UpdateCheckResult(false, currentVersion, null, "", [], unsupported,
            "invalidChannel", "不支持的更新渠道。"))
    };

    public async Task<(bool Started, string Message)> DownloadAndApplyAsync(UpdateSettings settings,
        string? channel = null, IProgress<UpdateProgressInfo>? progress = null, CancellationToken cancellationToken = default)
    {
        if (Interlocked.CompareExchange(ref updateStarted, 1, 0) != 0)
            return (false, "更新已在进行。");

        string? directory = null;
        var started = false;
        try
        {
            progress?.Report(new("checking", 0, "正在检查更新。"));
            var result = await CheckAsync(settings, channel, cancellationToken);
            if (!result.Available)
                return (false, result.ErrorMessage ?? "当前已是最新版本。");

            using var ownedClient = httpClient is null
                ? GitHubReleaseClient.CreateHttpClient(result.Channel == "github" ? settings.GitHubProxyUrl : null)
                : null;
            var client = httpClient ?? ownedClient!;
            var package = result.Assets.Single(asset => InstallModeDetector.IsPackage(asset.Name, installMode));
            var expectedHash = package.Sha256;
            if (result.Channel == "github")
            {
                var checksum = result.Assets.Single(asset => asset.Name.Equals(GitHubReleaseClient.ChecksumAssetName,
                    StringComparison.OrdinalIgnoreCase));
                var contents = await client.GetStringAsync(checksum.DownloadUrl, cancellationToken);
                expectedHash = Sha256Verifier.Parse(contents).GetValueOrDefault(package.Name);
            }
            if (!Sha256Verifier.IsValidHash(expectedHash))
                return (false, "未找到更新包的有效 SHA-256。");

            if (UpdateApplier.ContainsPath(new Storage.AppDataPaths().RootDirectory, Path.GetTempPath()))
                return (false, "系统临时目录必须位于用户数据目录之外。");

            directory = Directory.CreateTempSubdirectory("ArkWeiDesktop-update-").FullName;
            var packagePath = Path.Combine(directory, InstallModeDetector.PackageSuffix(installMode));
            await DownloadAsync(client, package, packagePath, progress, cancellationToken);

            progress?.Report(new("verifying", 100, "正在校验 SHA-256。"));
            if (!await Sha256Verifier.VerifyAsync(packagePath, expectedHash, cancellationToken))
                return (false, "更新包 SHA-256 校验失败。");

            progress?.Report(new("applying", 100, "正在启动更新程序。"));
            await applier.ApplyAsync(packagePath, expectedHash!, installMode, cancellationToken);
            started = true;
            return (true, installMode == InstallMode.Portable ? "更新已就绪，退出应用后将自动替换。" : "安装程序已启动。");
        }
        catch (Exception ex) when (ex is HttpRequestException or IOException or InvalidOperationException or ArgumentException
            or InvalidDataException or UnauthorizedAccessException or System.ComponentModel.Win32Exception or PlatformNotSupportedException
            || ex is OperationCanceledException && !cancellationToken.IsCancellationRequested)
        {
            return (false, "更新失败，请检查网络、更新包和安装目录权限。");
        }
        finally
        {
            if (!started)
            {
                Interlocked.Exchange(ref updateStarted, 0);
                if (directory is not null)
                {
                    try { Directory.Delete(directory, recursive: true); }
                    catch (IOException) { }
                    catch (UnauthorizedAccessException) { }
                }
            }
        }
    }

    private static async Task DownloadAsync(HttpClient client, UpdateAssetInfo package, string path,
        IProgress<UpdateProgressInfo>? progress, CancellationToken cancellationToken)
    {
        progress?.Report(new("downloading", 0, "正在下载更新包。"));
        using var response = await client.GetAsync(package.DownloadUrl, HttpCompletionOption.ResponseHeadersRead, cancellationToken);
        response.EnsureSuccessStatusCode();

        var size = response.Content.Headers.ContentLength ?? package.Size;
        await using var source = await response.Content.ReadAsStreamAsync(cancellationToken);
        await using var destination = new FileStream(path, FileMode.CreateNew, FileAccess.Write, FileShare.None,
            bufferSize: 81920, useAsync: true);
        var buffer = new byte[81920];
        long downloaded = 0;
        var reported = 0;
        while (true)
        {
            var count = await source.ReadAsync(buffer, cancellationToken);
            if (count == 0)
                break;

            await destination.WriteAsync(buffer.AsMemory(0, count), cancellationToken);
            downloaded += count;
            if (size is > 0)
            {
                var percent = (int)Math.Min(100, 100.0 * downloaded / size.Value);
                if (percent != reported)
                    progress?.Report(new("downloading", percent, "正在下载更新包。"));
                reported = percent;
            }
        }
        if (reported != 100)
            progress?.Report(new("downloading", 100, "更新包下载完成。"));
    }
}
