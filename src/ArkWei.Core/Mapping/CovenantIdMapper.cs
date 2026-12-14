// SPDX-License-Identifier: Apache-2.0
// Mapping adapted from data/covenant_ids.json in LBEILC/StrongholdAssistant (Apache-2.0).
// ArkWei-Desktop adds the ArkWei bond ID suffix and reverse lookup.

namespace ArkWei.Core.Mapping;

public static class CovenantIdMapper
{
    private static readonly Dictionary<string, string> Forward = new(StringComparer.Ordinal)
    {
        ["乌萨斯"] = "ursusShip",
        ["伊比利亚"] = "iberiaShip",
        ["卡西米尔"] = "kazimierzShip",
        ["叙拉古"] = "siracusaShip",
        ["炎"] = "yanShip",
        ["维多利亚"] = "victoriaShip",
        ["莱塔尼亚"] = "lethaniaShip",
        ["萨尔贡"] = "sargonShip",
        ["谢拉格"] = "kjeragShip",
        ["阿戈尔"] = "egirShip",
        ["不屈"] = "indomShip",
        ["助力"] = "deputShip",
        ["协防干员"] = "emptyShip",
        ["坚守"] = "steadShip",
        ["奇迹"] = "miraShip",
        ["奥术"] = "arcaneShip",
        ["投资人"] = "investShip",
        ["灵巧"] = "skillfulShip",
        ["独行"] = "soloShip",
        ["突袭"] = "raidShip",
        ["精准"] = "preciShip",
        ["绝技"] = "suntShip",
        ["聚合"] = "docShip",
        ["调和"] = "maniShip",
        ["迅捷"] = "swiftShip",
        ["远见"] = "visiShip",
    };

    private static readonly Dictionary<string, string> Reverse = Forward
        .ToDictionary(entry => entry.Value, entry => entry.Key, StringComparer.Ordinal);

    public static string? ToBondId(string? name) => name is null ? null : Forward.GetValueOrDefault(name.Trim());
    public static string? ToChineseName(string? bondId) => bondId is null ? null : Reverse.GetValueOrDefault(bondId);
}
