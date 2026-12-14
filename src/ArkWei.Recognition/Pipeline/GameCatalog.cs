using System.Text.Json;
using ArkWei.Core.Mapping;
using ArkWei.Core.Models;

namespace ArkWei.Recognition.Pipeline;

internal static class GameCatalog
{
    private sealed record EquipmentItem(string Name, string Id, string Quality, string? GrantsBond,
        bool CopiesEquipmentBonds, bool Consumable);
    private sealed record OperatorState(int? Slots, string[] Bonds);
    private sealed record OperatorStates(string Id, Dictionary<string, OperatorState> States);
    private sealed record CatalogData(OperatorCatalog Operators, Dictionary<string, EquipmentItem> Equipment,
        Dictionary<string, OperatorStates> States);

    private const string IsomorphismItemId = "chess_item_6_03_e_a";
    private static readonly Lazy<CatalogData> Data = new(Load);

    public static OperatorCatalog Operators => Data.Value.Operators;
    public static string? EquipmentId(string name, bool advanced) => Data.Value.Equipment.Values.FirstOrDefault(
        item => item.Name == name && item.Quality == (advanced ? "advanced" : "base"))?.Id;
    public static bool BelongsTo(string opId, string bondId) =>
        bondId == "suntShip" || Data.Value.States.GetValueOrDefault(opId)?.States.Values
            .Any(s => s.Bonds.Contains(bondId)) == true;

    public static int Slots(LiveUnitState unit) => GetState(unit)?.Slots ?? 2;

    private static OperatorState? GetState(LiveUnitState unit) =>
        Data.Value.States.GetValueOrDefault(unit.OpId)?.States.GetValueOrDefault(
            unit.Quality == UnitQuality.Elite ? "elite" : "initial");

    public static void ToggleEquipment(LiveUnitState unit, string id)
    {
        if (unit.Equipment.RemoveAll(equipped => equipped == id) > 0) return;
        if (Data.Value.Equipment.TryGetValue(id, out var item) && !item.Consumable && unit.Equipment.Count < Slots(unit))
            unit.Equipment.Add(id);
    }

    public static void ToggleConversion(LiveUnitState unit, string bondId)
    {
        var catalog = Data.Value.Equipment;
        var state = GetState(unit);
        int slots = state?.Slots ?? 2;
        if (slots < 2 || state?.Bonds.Contains(bondId) == true) return;
        var grant = catalog.Values.Where(item => item.GrantsBond == bondId)
            .OrderBy(item => item.Quality == "base" ? 0 : 1).FirstOrDefault();
        if (grant is null) return;

        var ids = unit.Equipment.Where(catalog.ContainsKey).ToList();
        bool hasIsomorphism = ids.Any(id => catalog[id].CopiesEquipmentBonds);
        int existing = ids.FindIndex(id => catalog[id].GrantsBond == bondId);
        if (hasIsomorphism && existing >= 0)
        {
            ids.RemoveAt(existing);
            if (!ids.Any(id => catalog[id].GrantsBond is not null))
                ids.RemoveAll(id => catalog[id].CopiesEquipmentBonds);
        }
        else
        {
            if (!hasIsomorphism) ids.Insert(0, IsomorphismItemId);
            if (existing < 0)
            {
                if (ids.Count < slots) ids.Add(grant.Id);
                else
                {
                    int replacement = ids.FindLastIndex(id => !catalog[id].CopiesEquipmentBonds);
                    if (replacement >= 0) ids[replacement] = grant.Id;
                }
            }
        }
        unit.Equipment = ids.Take(slots).ToList();
    }

    private static CatalogData Load()
    {
        using var stream = typeof(GameCatalog).Assembly.GetManifestResourceStream("ArkWei.GameData")!;
        using var reader = new StreamReader(stream);
        const string export = "export const GAME_DATA = ";
        string line;
        do { line = reader.ReadLine() ?? throw new InvalidDataException("Missing GAME_DATA export."); }
        while (!line.StartsWith(export, StringComparison.Ordinal));

        using var document = JsonDocument.Parse(line[export.Length..].TrimEnd(';'));
        var data = document.RootElement;
        var operators = data.GetProperty("operators");
        return new(
            OperatorCatalog.FromJson(operators.GetRawText()),
            data.GetProperty("equipment").Deserialize<EquipmentItem[]>(ArkWeiJson.Options)!.ToDictionary(e => e.Id),
            operators.Deserialize<OperatorStates[]>(ArkWeiJson.Options)!.ToDictionary(op => op.Id));
    }
}
