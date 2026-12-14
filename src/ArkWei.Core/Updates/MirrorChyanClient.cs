// SPDX-License-Identifier: Apache-2.0
// API integration adapted from UpdateService.MirrorChyan.cs in LBEILC/StrongholdAssistant (Apache-2.0).
// ArkWei-Desktop uses a configurable resource ID and requires full packages with SHA-256 hashes.

using System.Globalization;
using System.Net.Http.Json;
using System.Text.Json;
using System.Text.Json.Serialization;
using ArkWei.Core.Models;

namespace ArkWei.Core.Updates;

public sealed partial class MirrorChyanClient(HttpClient? httpClient = null)
{
    private const string Channel = "mirrorchyan";
    public const string UnconfiguredMessage = "Mirror酱资源 ID (rid) 尚未配置，请先在设置中填写或切换 GitHub 渠道";

    public async Task<UpdateCheckResult> CheckAsync(string currentVersion, InstallMode mode,
        UpdateSettings settings, CancellationToken cancellationToken = default)
    {
        var rid = settings.MirrorChyanRid?.Trim();
        if (string.IsNullOrEmpty(rid) || rid is "YOUR_RID" or "REPLACE_ME" || rid.StartsWith('<'))
            return Failure(currentVersion, "ridNotConfigured", UnconfiguredMessage);
        if (!rid.All(c => char.IsAsciiLetterOrDigit(c) || c is '-' or '_' or '.')
            || rid is "." or "..")
            return Failure(currentVersion, "invalidRid", "Mirror酱资源 ID 格式无效。");

        try
        {
            using var ownedClient = httpClient is null ? new HttpClient() : null;
            var cdk = settings.MirrorChyanCdk?.Trim();
            var channel = mode == InstallMode.Installed ? "installer" : "stable";
            var url = $"https://mirrorchyan.com/api/resources/{Uri.EscapeDataString(rid)}/latest?os=win&arch=x64&channel={channel}&user_agent=ArkWeiDesktop";
            if (!string.IsNullOrEmpty(cdk))
                url += "&cdk=" + Uri.EscapeDataString(cdk);

            using var response = await (httpClient ?? ownedClient!).GetAsync(url, cancellationToken);
            var release = await response.Content.ReadFromJsonAsync<MirrorResponse>(ArkWeiJson.Options, cancellationToken);
            if (release?.Code is null)
                throw new JsonException("Missing MirrorChyan response code.");
            if (release.Code != 0)
                return Failure(currentVersion, release.Code.Value.ToString(CultureInfo.InvariantCulture), DescribeError(release.Code.Value));
            response.EnsureSuccessStatusCode();

            var data = release.Data;
            if (string.IsNullOrEmpty(data?.VersionName))
                throw new JsonException("Missing release version.");
            if (ReleaseVersion.Compare(data.VersionName, currentVersion) <= 0)
                return new(false, currentVersion, data.VersionName, data.ReleaseNote ?? "", [], Channel);
            if (data.UpdateType is not (null or "full") || !GitHubReleaseClient.IsHttps(data.Url) || !Sha256Verifier.IsValidHash(data.Sha256))
                return new(false, currentVersion, data.VersionName, data.ReleaseNote ?? "", [], Channel, "missingAssets",
                    "Mirror酱未返回全量更新包的下载地址及有效 SHA-256，请检查 CDK 或切换 GitHub 渠道。");

            var packageName = InstallModeDetector.PackageSuffix(mode);
            return new(true, currentVersion, data.VersionName, data.ReleaseNote ?? "",
                [new(packageName, data.Url!, data.Filesize, data.Sha256)], Channel);
        }
        catch (Exception ex) when (ex is HttpRequestException or JsonException or FormatException
            || ex is OperationCanceledException && !cancellationToken.IsCancellationRequested)
        {
            return Failure(currentVersion, "releaseCheckFailed", "无法读取 Mirror酱发行版本，请检查网络及更新设置。");
        }
    }

    private static UpdateCheckResult Failure(string currentVersion, string code, string message) =>
        new(false, currentVersion, null, "", [], Channel, code, message);

    private static string DescribeError(int code) => code switch
    {
        7001 => "Mirror酱 CDK 已过期。",
        7002 => "Mirror酱 CDK 无效，请检查输入。",
        7003 => "Mirror酱 CDK 今日下载次数已用完。",
        7004 => "Mirror酱 CDK 与当前资源不匹配。",
        7005 => "Mirror酱 CDK 已被封禁。",
        8001 => "Mirror酱未找到对应资源。",
        8009 => "Mirror酱资源仅支持流程测试。",
        _ => $"Mirror酱返回错误（{code}）。"
    };

    private sealed record MirrorResponse(int? Code, MirrorData? Data);
    private sealed record MirrorData(
        [property: JsonPropertyName("version_name")] string? VersionName,
        [property: JsonPropertyName("release_note")] string? ReleaseNote,
        [property: JsonPropertyName("update_type")] string? UpdateType,
        string? Url, string? Sha256, long? Filesize);
}
