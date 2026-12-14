using System.Net;
using System.Security.Cryptography;
using ArkWei.Core.Models;
using ArkWei.Core.Updates;

namespace ArkWei.Tests;

public sealed class UpdateTests : IDisposable
{
    private readonly DirectoryInfo root = Directory.CreateTempSubdirectory("arkwei-update-test-");
    private static readonly byte[] Package = "test update package"u8.ToArray();
    private static readonly string Hash = Convert.ToHexString(SHA256.HashData(Package));

    [Fact]
    public async Task Sha256ReadsBothSeparatorsAndRejectsMismatchOrMissingFiles()
    {
        var path = Path.Combine(root.FullName, "setup.exe");
        await File.WriteAllBytesAsync(path, Package);
        var checksums = Sha256Verifier.Parse($"{Hash.ToLowerInvariant()}  setup.exe\r\n{Hash} *win-x64.zip\ninvalid line");
        Assert.Equal(2, checksums.Count);
        Assert.True(await Sha256Verifier.VerifyAsync(path, checksums["setup.exe"]));
        Assert.True(await Sha256Verifier.VerifyAsync(path, checksums["win-x64.zip"]));
        Assert.False(await Sha256Verifier.VerifyAsync(path, new string('0', 64)));
        Assert.False(await Sha256Verifier.VerifyAsync(Path.Combine(root.FullName, "no-file"), Hash));
        Assert.False(await Sha256Verifier.VerifyAsync(path, "not a hash"));
        Assert.Throws<InvalidDataException>(() => Sha256Verifier.Parse($"{Hash}  setup.exe\n{Hash} *SETUP.exe"));
    }

    [Fact]
    public void InstallModeUsesTheMarker()
    {
        var appDir = Directory.CreateDirectory(Path.Combine(root.FullName, "app"));
        Assert.Equal(root.FullName, ArkWei.Core.PackageLayout.ResolveRoot(appDir.FullName));
        Assert.Equal(InstallMode.Portable, InstallModeDetector.Detect(root.FullName));
        Assert.Equal(InstallMode.Portable, InstallModeDetector.Detect(appDir.FullName));
        File.WriteAllText(Path.Combine(root.FullName, "installed.json"), "{}");
        Assert.Equal(InstallMode.Installed, InstallModeDetector.Detect(root.FullName));
        Assert.Equal(InstallMode.Installed, InstallModeDetector.Detect(appDir.FullName));
    }

    [Theory]
    [InlineData(InstallMode.Installed, "ArkWei-v0.10.0-setup.exe")]
    [InlineData(InstallMode.Portable, "ArkWei-v0.10.0-win-x64.zip")]
    public async Task GitHubChoosesModeSpecificAssetAndChecksum(InstallMode mode, string asset)
    {
        using var http = new HttpClient(new Handler(request =>
        {
            Assert.Equal("https://api.github.com/repos/xiaozhi309/ArkWei-Desktop/releases/latest", request.RequestUri?.AbsoluteUri);
            Assert.Equal("Bearer test-token", request.Headers.Authorization?.ToString());
            Assert.Equal("ArkWei-Desktop", request.Headers.UserAgent.ToString());
            return GitHubResponse("v0.10.0");
        }));
        var result = await new GitHubReleaseClient(http).CheckAsync("0.9.0", mode, new() { GitHubToken = "test-token" });
        Assert.True(result.Available);
        Assert.Equal("v0.10.0", result.LatestVersion);
        Assert.Equal("Release notes", result.ReleaseNotes);
        Assert.Equal([asset, "SHA256SUMS.txt"], result.Assets.Select(item => item.Name));
    }

    [Theory]
    [InlineData("v1.0.0+next", "1.0.0+current", false)]
    [InlineData("v1.0.0", "1.0.0-rc.1", true)]
    [InlineData("v1.0.0-rc.10", "1.0.0-rc.2", true)]
    [InlineData("v1.0.0-rc.2", "1.0.0", false)]
    [InlineData("v0.9.0", "0.10.0", false)]
    public async Task GitHubComparesSemanticVersions(string latest, string current, bool available)
    {
        using var http = new HttpClient(new Handler(_ => GitHubResponse(latest)));
        var result = await new GitHubReleaseClient(http).CheckAsync(current, InstallMode.Portable, new());
        Assert.Equal(available, result.Available);
        Assert.Null(result.ErrorCode);
    }

    [Fact]
    public async Task GitHubRequiresAChecksumAsset()
    {
        using var http = new HttpClient(new Handler(_ => Reply("""
            {"tag_name":"v2.0.0","assets":[{"name":"win-x64.zip","browser_download_url":"https://github.com/package"}]}
            """)));
        var result = await new GitHubReleaseClient(http).CheckAsync("1.0.0", InstallMode.Portable, new());
        Assert.False(result.Available);
        Assert.Equal("missingAssets", result.ErrorCode);
    }

    [Theory]
    [InlineData("")]
    [InlineData("  ")]
    [InlineData("YOUR_RID")]
    public async Task MirrorChyanSkipsNetworkWithoutResourceId(string rid)
    {
        using var http = new HttpClient(new Handler(_ => throw new InvalidOperationException("Unexpected network request")));
        var result = await new MirrorChyanClient(http).CheckAsync("1.0.0", InstallMode.Portable, new() { MirrorChyanRid = rid });
        Assert.False(result.Available);
        Assert.Equal(MirrorChyanClient.UnconfiguredMessage, result.ErrorMessage);
    }

    [Theory]
    [InlineData(7001, "已过期")]
    [InlineData(7002, "无效")]
    [InlineData(7003, "已用完")]
    [InlineData(7004, "不匹配")]
    [InlineData(7005, "封禁")]
    [InlineData(8001, "未找到")]
    [InlineData(8009, "流程测试")]
    [InlineData(9999, "9999")]
    public async Task MirrorChyanReadsBusinessErrorsFromNonSuccessResponses(int code, string message)
    {
        using var http = new HttpClient(new Handler(_ => Reply($$"""{"code":{{code}}}""", HttpStatusCode.Forbidden)));
        var result = await new MirrorChyanClient(http).CheckAsync("1.0.0", InstallMode.Portable, new() { MirrorChyanRid = "ArkWei" });
        Assert.False(result.Available);
        Assert.Equal(code.ToString(), result.ErrorCode);
        Assert.Contains(message, result.ErrorMessage);
    }

    [Theory]
    [InlineData(InstallMode.Portable, "stable", "win-x64.zip")]
    [InlineData(InstallMode.Installed, "installer", "setup.exe")]
    public async Task MirrorChyanReturnsDownloadAndExpectedHash(InstallMode mode, string channel, string name)
    {
        using var http = new HttpClient(new Handler(request =>
        {
            Assert.Equal("/api/resources/ArkWei/latest", request.RequestUri?.AbsolutePath);
            Assert.Contains($"channel={channel}", request.RequestUri?.Query);
            Assert.Contains("cdk=a%2Bb", request.RequestUri?.Query);
            Assert.DoesNotContain("current_version", request.RequestUri?.Query);
            return MirrorResponse(Hash);
        }));
        var client = new MirrorChyanClient(http);
        var settings = new UpdateSettings { MirrorChyanRid = "ArkWei", MirrorChyanCdk = "a+b" };
        var result = await client.CheckAsync("1.0.0", mode, settings);
        var asset = Assert.Single(result.Assets);
        Assert.True(result.Available);
        Assert.Equal(name, asset.Name);
        Assert.Equal("https://mirror.example/package", asset.DownloadUrl);
        Assert.Equal(Hash, asset.Sha256);
        Assert.False((await client.CheckAsync("2.0.0", mode, settings)).Available);
    }

    [Theory]
    [InlineData("github", true)]
    [InlineData("github", false)]
    [InlineData("mirrorchyan", true)]
    [InlineData("mirrorchyan", false)]
    public async Task OnlyVerifiedPackagesReachTheApplier(string channel, bool valid)
    {
        var expectedHash = valid ? Hash : new string('F', 64);
        using var http = new HttpClient(new Handler(request => request.RequestUri!.Host switch
        {
            "api.github.com" => GitHubResponse("v2.0.0"),
            "mirrorchyan.com" => MirrorResponse(expectedHash),
            _ when request.RequestUri.AbsolutePath.EndsWith("/checksums") =>
                Reply($"{expectedHash} *ArkWei-v0.10.0-win-x64.zip"),
            _ => new(HttpStatusCode.OK) { Content = new ByteArrayContent(Package) }
        }));
        var applier = new RecordingApplier();
        var service = new UpdateService("1.0.0", InstallMode.Portable, http, applier);
        var report = new ProgressRecorder();
        var outcome = await service.DownloadAndApplyAsync(new() { Channel = channel, MirrorChyanRid = "ArkWei" }, progress: report);
        Assert.Equal(valid, outcome.Started);
        Assert.Equal(valid, applier.Applied);
        Assert.Contains(report.Updates, item => item is { Stage: "downloading", Percent: 100 });
        Assert.Contains(report.Updates, item => item.Stage == "verifying");
        if (!valid)
            Assert.Contains("SHA-256", outcome.Message);
        else
            Assert.Contains(report.Updates, item => item.Stage == "applying");
    }

    [Theory]
    [InlineData(InstallMode.Portable)]
    [InlineData(InstallMode.Installed)]
    public async Task ConcreteApplierRejectsBadHashBeforePlatformOrExecution(InstallMode mode)
    {
        var path = Path.Combine(root.FullName, "package");
        await File.WriteAllBytesAsync(path, Package);
        var applier = new UpdateApplier(root.FullName);
        await Assert.ThrowsAsync<InvalidDataException>(() => applier.ApplyAsync(path, new string('0', 64), mode));
    }

    private static HttpResponseMessage GitHubResponse(string version) => Reply($$"""
        {"tag_name":"{{version}}","body":"Release notes","assets":[
          {"name":"ArkWei-v0.10.0-setup.exe","browser_download_url":"https://github.com/installer","size":100},
          {"name":"ArkWei-v0.10.0-win-x64.zip","browser_download_url":"https://github.com/portable","size":50},
          {"name":"SHA256SUMS.txt","browser_download_url":"https://github.com/checksums","size":20}
        ]}
        """);

    private static HttpResponseMessage MirrorResponse(string hash) => Reply($$"""
        {"code":0,"data":{"version_name":"v2.0.0","url":"https://mirror.example/package",
         "update_type":"full","sha256":"{{hash}}"}
        }
        """);

    private static HttpResponseMessage Reply(string json, HttpStatusCode code = HttpStatusCode.OK) =>
        new(code) { Content = new StringContent(json) };

    private sealed class Handler(Func<HttpRequestMessage, HttpResponseMessage> send) : HttpMessageHandler
    {
        protected override Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken cancellationToken) =>
            Task.FromResult(send(request));
    }

    private sealed class RecordingApplier : IUpdateApplier
    {
        public bool Applied { get; private set; }

        public async Task ApplyAsync(string packagePath, string expectedSha256, InstallMode mode, CancellationToken cancellationToken)
        {
            Assert.Equal(InstallMode.Portable, mode);
            Assert.True(await Sha256Verifier.VerifyAsync(packagePath, expectedSha256, cancellationToken));
            Applied = true;
            Directory.Delete(Path.GetDirectoryName(packagePath)!, recursive: true);
        }
    }

    private sealed class ProgressRecorder : IProgress<UpdateProgressInfo>
    {
        public List<UpdateProgressInfo> Updates { get; } = [];
        public void Report(UpdateProgressInfo value) => Updates.Add(value);
    }

    public void Dispose() => root.Delete(recursive: true);
}
