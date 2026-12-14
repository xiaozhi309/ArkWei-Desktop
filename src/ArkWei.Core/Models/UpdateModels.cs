using System.Text.Json.Serialization;

namespace ArkWei.Core.Models;

public sealed record UpdateCheckResult(
    bool Available,
    string CurrentVersion,
    string? LatestVersion,
    string ReleaseNotes,
    IReadOnlyList<UpdateAssetInfo> Assets,
    string Channel,
    [property: JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)] string? ErrorCode = null,
    [property: JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)] string? ErrorMessage = null);

public sealed record UpdateAssetInfo(string Name, string DownloadUrl, long? Size = null, string? Sha256 = null);
public sealed record UpdateProgressInfo(string Stage, int Percent, string Message);
