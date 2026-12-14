using System.Text.Json;
using ArkWei.Core.Models;

namespace ArkWei.Core.Mapping;

public static class OperatorAliasMapper
{
    public static string NormalizeName(string value)
    {
        ArgumentNullException.ThrowIfNull(value);
        var name = value.Trim().Replace('(', '（').Replace(')', '）');
        if (name.Length >= 2 && (name[0], name[^1]) is ('“', '”') or ('"', '"') or ('＂', '＂'))
            name = "“" + name[1..^1].Trim() + "”";

        return name switch
        {
            "暴躁铁皮" => "“暴躁铁皮”",
            "阿米娅" => "阿米娅（医疗）",
            "Pith（优等生）" or "char_616_pithst" => "盟约·辅助干员",
            _ => name
        };
    }
}

public sealed record OperatorMetadata(string Name, string Id, int Tier, IReadOnlyList<string> Bonds);

public sealed class OperatorCatalog
{
    private readonly Dictionary<string, OperatorMetadata> byName = new(StringComparer.Ordinal);
    private readonly Dictionary<string, OperatorMetadata> byId = new(StringComparer.Ordinal);

    public OperatorCatalog(IEnumerable<OperatorMetadata> operators)
    {
        foreach (var entry in operators)
        {
            byName.Add(OperatorAliasMapper.NormalizeName(entry.Name), entry);
            byId.Add(entry.Id, entry);
        }
    }

    public OperatorMetadata? FindByName(string name) => byName.GetValueOrDefault(OperatorAliasMapper.NormalizeName(name));
    public OperatorMetadata? FindById(string id) => byId.GetValueOrDefault(id);

    public static OperatorCatalog Load(string path) => FromJson(File.ReadAllText(path));

    public static OperatorCatalog FromJson(string json)
    {
        using var document = JsonDocument.Parse(json);
        var root = document.RootElement;
        if (root.ValueKind == JsonValueKind.Object && root.TryGetProperty("operators", out var entries))
            root = entries;

        return root.ValueKind switch
        {
            JsonValueKind.Array => new OperatorCatalog(root.EnumerateArray().Select(entry => ReadEntry(entry, null))),
            JsonValueKind.Object => new OperatorCatalog(root.EnumerateObject().Select(entry => ReadEntry(entry.Value, entry.Name))),
            _ => throw new JsonException("Expected an operator array or mapping.")
        };
    }

    private static OperatorMetadata ReadEntry(JsonElement element, string? key)
    {
        var entry = element.Deserialize<OperatorMetadata>(ArkWeiJson.Options)
            ?? throw new JsonException("Missing operator metadata.");
        var name = entry.Name ?? key;
        var id = entry.Id ?? key;
        if (string.IsNullOrWhiteSpace(name) || string.IsNullOrWhiteSpace(id))
            throw new JsonException("Operator metadata requires a name and ID.");
        return entry with { Name = name, Id = id, Bonds = entry.Bonds ?? [] };
    }
}
