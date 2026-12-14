using ArkWei.Core.Mapping;

namespace ArkWei.Tests;

public sealed class MappingTests
{
    [Theory]
    [InlineData("m01", "03")]
    [InlineData("m02", "04")]
    [InlineData("m03", "05")]
    [InlineData("m04", "06")]
    [InlineData("m05", "07")]
    [InlineData("m06", "08")]
    [InlineData("m07", "01")]
    [InlineData("m08", "02")]
    [InlineData("m09", "09")]
    [InlineData("m10", "10")]
    [InlineData("m11", "11")]
    [InlineData("m12", "12")]
    public void MapIdsRoundTrip(string code, string id)
    {
        Assert.Equal(id, MapIdMapper.ToArkWeiMapId(code));
        Assert.Equal(code, MapIdMapper.ToStrongholdMapCode(id));
    }

    [Fact]
    public void EveryGridCoordinateRoundTrips()
    {
        for (var col = 0; col < 7; col++)
        for (var row = 0; row < 4; row++)
        {
            var result = MapIdMapper.ToArkWeiCoords(col, row);
            Assert.Equal((col + 1, row), result);
            Assert.Equal((col, row), MapIdMapper.ToStrongholdCoords(result.X, result.Y));
        }
    }

    [Theory]
    [InlineData(-1, 0)]
    [InlineData(7, 0)]
    [InlineData(0, -1)]
    [InlineData(0, 4)]
    public void StrongholdBoundsAreChecked(int col, int row) =>
        Assert.Throws<ArgumentOutOfRangeException>(() => MapIdMapper.ToArkWeiCoords(col, row));

    [Theory]
    [InlineData(0, 0)]
    [InlineData(8, 0)]
    [InlineData(1, -1)]
    [InlineData(1, 4)]
    public void ArkWeiBoundsAreChecked(int x, int y) =>
        Assert.Throws<ArgumentOutOfRangeException>(() => MapIdMapper.ToStrongholdCoords(x, y));

    [Theory]
    [InlineData(" 暴躁铁皮 ", "“暴躁铁皮”")]
    [InlineData("\"暴躁铁皮\"", "“暴躁铁皮”")]
    [InlineData("＂暴躁铁皮＂", "“暴躁铁皮”")]
    [InlineData("阿米娅", "阿米娅（医疗）")]
    [InlineData("阿米娅(医疗)", "阿米娅（医疗）")]
    [InlineData("Pith（优等生）", "盟约·辅助干员")]
    [InlineData("Pith(优等生)", "盟约·辅助干员")]
    [InlineData("char_616_pithst", "盟约·辅助干员")]
    [InlineData("莫菲丝", "莫菲丝")]
    public void OperatorNamesNormalize(string input, string expected) =>
        Assert.Equal(expected, OperatorAliasMapper.NormalizeName(input));

    [Fact]
    public void CatalogLoadsArrayAndMapping()
    {
        var array = OperatorCatalog.FromJson("""
            [{"id":"a","name":"阿米娅（医疗）","tier":3,"bonds":["miraShip"]}]
            """);
        var amiya = Assert.IsType<OperatorMetadata>(array.FindByName("阿米娅"));
        Assert.Same(amiya, array.FindById("a"));
        Assert.Equal(3, amiya.Tier);
        Assert.Equal("miraShip", Assert.Single(amiya.Bonds));

        var mapping = OperatorCatalog.FromJson("""
            {"pith":{"name":"盟约·辅助干员","tier":1,"bonds":[]}}
            """);
        Assert.Equal("pith", mapping.FindByName("Pith(优等生)")?.Id);
    }

    [Theory]
    [InlineData("乌萨斯", "ursusShip")]
    [InlineData("伊比利亚", "iberiaShip")]
    [InlineData("卡西米尔", "kazimierzShip")]
    [InlineData("叙拉古", "siracusaShip")]
    [InlineData("炎", "yanShip")]
    [InlineData("维多利亚", "victoriaShip")]
    [InlineData("莱塔尼亚", "lethaniaShip")]
    [InlineData("萨尔贡", "sargonShip")]
    [InlineData("谢拉格", "kjeragShip")]
    [InlineData("阿戈尔", "egirShip")]
    [InlineData("不屈", "indomShip")]
    [InlineData("助力", "deputShip")]
    [InlineData("协防干员", "emptyShip")]
    [InlineData("坚守", "steadShip")]
    [InlineData("奇迹", "miraShip")]
    [InlineData("奥术", "arcaneShip")]
    [InlineData("投资人", "investShip")]
    [InlineData("灵巧", "skillfulShip")]
    [InlineData("独行", "soloShip")]
    [InlineData("突袭", "raidShip")]
    [InlineData("精准", "preciShip")]
    [InlineData("绝技", "suntShip")]
    [InlineData("聚合", "docShip")]
    [InlineData("调和", "maniShip")]
    [InlineData("迅捷", "swiftShip")]
    [InlineData("远见", "visiShip")]
    public void CovenantIdsRoundTrip(string name, string bondId)
    {
        Assert.Equal(bondId, CovenantIdMapper.ToBondId(name));
        Assert.Equal(name, CovenantIdMapper.ToChineseName(bondId));
    }
}
