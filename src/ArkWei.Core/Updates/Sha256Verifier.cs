using System.Security.Cryptography;
using System.Text.RegularExpressions;

namespace ArkWei.Core.Updates;

public static partial class Sha256Verifier
{
    [GeneratedRegex(@"\A([0-9a-fA-F]{64}) [ *](.+)\z", RegexOptions.CultureInvariant)]
    private static partial Regex ChecksumLine();

    public static Dictionary<string, string> Parse(string contents)
    {
        var hashes = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
        using var reader = new StringReader(contents.TrimStart('\uFEFF'));
        while (reader.ReadLine() is { } line)
        {
            var match = ChecksumLine().Match(line);
            if (match.Success && !hashes.TryAdd(match.Groups[2].Value, match.Groups[1].Value))
                throw new InvalidDataException($"Duplicate checksum entry: {match.Groups[2].Value}");
        }
        return hashes;
    }

    public static bool IsValidHash(string? hash) => hash is { Length: 64 } && hash.All(Uri.IsHexDigit);

    public static async Task<bool> VerifyAsync(string path, string? expectedHash, CancellationToken cancellationToken = default)
    {
        if (!IsValidHash(expectedHash))
            return false;

        try
        {
            await using var stream = File.OpenRead(path);
            var actual = await SHA256.HashDataAsync(stream, cancellationToken);
            return CryptographicOperations.FixedTimeEquals(actual, Convert.FromHexString(expectedHash!));
        }
        catch (FileNotFoundException) { return false; }
        catch (DirectoryNotFoundException) { return false; }
    }
}
