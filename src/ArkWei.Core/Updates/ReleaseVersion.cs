using System.Text.RegularExpressions;

namespace ArkWei.Core.Updates;

internal static partial class ReleaseVersion
{
    [GeneratedRegex(@"\Av?(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)(?:-([0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*))?(?:\+[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?\z",
        RegexOptions.CultureInvariant)]
    private static partial Regex Pattern();

    public static int Compare(string latest, string current)
    {
        var (newCore, newPre) = Parse(latest);
        var (oldCore, oldPre) = Parse(current);
        for (var i = 0; i < newCore.Length; i++)
        {
            var order = CompareNumber(newCore[i], oldCore[i]);
            if (order != 0)
                return order;
        }

        if (newPre.Length == 0 || oldPre.Length == 0)
            return (newPre.Length == 0).CompareTo(oldPre.Length == 0);

        for (var i = 0; i < Math.Min(newPre.Length, oldPre.Length); i++)
        {
            var left = newPre[i];
            var right = oldPre[i];
            var leftNumber = left.All(char.IsAsciiDigit);
            var rightNumber = right.All(char.IsAsciiDigit);
            var order = leftNumber == rightNumber
                ? leftNumber ? CompareNumber(left, right) : string.CompareOrdinal(left, right)
                : rightNumber.CompareTo(leftNumber);
            if (order != 0)
                return order;
        }

        return newPre.Length.CompareTo(oldPre.Length);
    }

    private static (string[] Core, string[] Pre) Parse(string version)
    {
        var match = Pattern().Match(version);
        var pre = match.Groups[4].Success ? match.Groups[4].Value.Split('.') : [];
        if (!match.Success || pre.Any(part => part.Length > 1 && part[0] == '0' && part.All(char.IsAsciiDigit)))
            throw new FormatException("版本号不符合 SemVer 格式。");
        return ([match.Groups[1].Value, match.Groups[2].Value, match.Groups[3].Value], pre);
    }

    private static int CompareNumber(string left, string right) =>
        left.Length == right.Length ? string.CompareOrdinal(left, right) : left.Length.CompareTo(right.Length);
}
