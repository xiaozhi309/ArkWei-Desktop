using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Text.Json;
using System.Text.Json.Serialization;
using ArkWei.Core.Models;

namespace ArkWei.Core.Updates;

public sealed class GitHubReleaseClient(HttpClient? httpClient = null)
{
    private const string Channel = "github";
    private const string ReleaseUrl = "https://api.github.com/repos/xiaozhi309/ArkWei-Desktop/releases/latest";
    public const string ChecksumAssetName = "SHA256SUMS.txt";

    public async Task<UpdateCheckResult> CheckAsync(string currentVersion, InstallMode mode,
        UpdateSettings settings, CancellationToken cancellationToken = default)
    {
        try
        {
            using var ownedClient = httpClient is null ? CreateHttpClient(settings.GitHubProxyUrl) : null;
            using var request = new HttpRequestMessage(HttpMethod.Get, ReleaseUrl);
            request.Headers.UserAgent.ParseAdd("ArkWei-Desktop");
            request.Headers.Accept.ParseAdd("application/vnd.github+json");
            if (!string.IsNullOrWhiteSpace(settings.GitHubToken))
                request.Headers.Authorization = new AuthenticationHeaderValue("Bearer", settings.GitHubToken.Trim());

            using var response = await (httpClient ?? ownedClient!).SendAsync(request, cancellationToken);
            if (response.StatusCode == HttpStatusCode.NotFound)
                return new(false, currentVersion, null, "", [], Channel, "releaseNotFound", "GitHub 未找到发行版本。");
            response.EnsureSuccessStatusCode();

            var release = await response.Content.ReadFromJsonAsync<Release>(ArkWeiJson.Options, cancellationToken);
            if (string.IsNullOrEmpty(release?.TagName))
                throw new JsonException("Missing release version.");

            if (ReleaseVersion.Compare(release.TagName, currentVersion) <= 0)
                return new(false, currentVersion, release.TagName, release.Body ?? "", [], Channel);

            var package = release.Assets?.FirstOrDefault(asset => asset.Name is not null && InstallModeDetector.IsPackage(asset.Name, mode));
            var checksum = release.Assets?.FirstOrDefault(asset => string.Equals(asset.Name, ChecksumAssetName, StringComparison.OrdinalIgnoreCase));
            if (package is null || checksum is null || !IsHttps(package.Url) || !IsHttps(checksum.Url))
                return new(false, currentVersion, release.TagName, release.Body ?? "", [], Channel,
                    "missingAssets", "发行版本缺少匹配的更新包或 SHA256SUMS.txt。");

            return new(true, currentVersion, release.TagName, release.Body ?? "",
                [new(package.Name, package.Url, package.Size), new(checksum.Name, checksum.Url, checksum.Size)], Channel);
        }
        catch (Exception ex) when (ex is HttpRequestException or JsonException or FormatException or ArgumentException
            || ex is OperationCanceledException && !cancellationToken.IsCancellationRequested)
        {
            return new(false, currentVersion, null, "", [], Channel, "releaseCheckFailed", "无法读取 GitHub 发行版本，请检查网络、代理及令牌设置。");
        }
    }

    internal static HttpClient CreateHttpClient(string? proxyUrl)
    {
        if (string.IsNullOrWhiteSpace(proxyUrl))
            return new HttpClient();
        return new HttpClient(new HttpClientHandler { Proxy = new WebProxy(new Uri(proxyUrl.Trim(), UriKind.Absolute)) });
    }

    internal static bool IsHttps(string? url) =>
        Uri.TryCreate(url, UriKind.Absolute, out var uri) && uri.Scheme == Uri.UriSchemeHttps;

    private sealed record Release(
        [property: JsonPropertyName("tag_name")] string? TagName, string? Body, Asset[]? Assets);
    private sealed record Asset(string Name, [property: JsonPropertyName("browser_download_url")] string Url, long Size);
}
