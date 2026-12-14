namespace ArkWei.Core.Mapping;

public static class MapIdMapper
{
    private static readonly string[] ArkWeiIds =
        ["03", "04", "05", "06", "07", "08", "01", "02", "09", "10", "11", "12"];

    private static readonly Dictionary<string, string> Forward = ArkWeiIds
        .Select((id, i) => (id, code: FormattableString.Invariant($"m{i + 1:D2}")))
        .ToDictionary(entry => entry.code, entry => entry.id, StringComparer.Ordinal);
    private static readonly Dictionary<string, string> Reverse = Forward
        .ToDictionary(entry => entry.Value, entry => entry.Key, StringComparer.Ordinal);

    public static string? ToArkWeiMapId(string? code) => code is null ? null : Forward.GetValueOrDefault(code);
    public static string? ToStrongholdMapCode(string? id) => id is null ? null : Reverse.GetValueOrDefault(id);

    public static (int X, int Y) ToArkWeiCoords(int col, int row)
    {
        ArgumentOutOfRangeException.ThrowIfNegative(col);
        ArgumentOutOfRangeException.ThrowIfGreaterThan(col, 6);
        ValidateRow(row);
        return (col + 1, row);
    }

    public static (int Col, int Row) ToStrongholdCoords(int x, int y)
    {
        ArgumentOutOfRangeException.ThrowIfLessThan(x, 1);
        ArgumentOutOfRangeException.ThrowIfGreaterThan(x, 7);
        ValidateRow(y);
        return (x - 1, y);
    }

    private static void ValidateRow(int row)
    {
        ArgumentOutOfRangeException.ThrowIfNegative(row);
        ArgumentOutOfRangeException.ThrowIfGreaterThan(row, 3);
    }
}
