// SPDX-License-Identifier: Apache-2.0
// Screenshot expectations adapted from LBEILC/StrongholdAssistant and bingyunhe/asp-assistant-arknights.
// Modified for ArkWei identifiers and native cross-platform inference.
using ArkWei.Recognition.Imaging;
using ArkWei.Recognition.Ocr;
using ArkWei.Recognition.Pipeline;
using Xunit;
using Xunit.Abstractions;

namespace ArkWei.Tests.Recognition;

public sealed class ReplayTests(ITestOutputHelper output)
{
    private (string Data, string Samples)? FindFixtures()
    {
        for (var directory = new DirectoryInfo(AppContext.BaseDirectory); directory is not null; directory = directory.Parent)
        {
            string data = Path.Combine(directory.FullName, "assets", "runtime");
            string samples = Path.Combine(directory.FullName, ".local-refs", "StrongholdAssistant", "src", "StrongholdAssistant.Tests", "TestData");
            if (Directory.Exists(data) && Directory.Exists(samples)) return (data, samples);
        }
        output.WriteLine("Local runtime assets or upstream screenshot fixtures are absent.");
        return null;
    }

    [Theory]
    [InlineData("board-bright-palace.jpg", "m10", "10", BoardCamera.Expanded)]
    [InlineData("board-city-r13-expanded.jpg", "m05", "07", BoardCamera.Expanded)]
    [InlineData("board-desert_camo_expanded.bmp", "m06", "08", BoardCamera.Expanded)]
    [InlineData("shop-closure-round1-1600x1024.png", "m01", "03", BoardCamera.Expanded)]
    [InlineData("board-snow_collapsed.bmp", "m09", "09", BoardCamera.Collapsed)]
    public void RecognizesRegularBoard(string file, string rawCode, string mapId, BoardCamera camera)
    {
        if (FindFixtures() is not { } fixture) return;
        using var image = RgbaImage.Load(Path.Combine(fixture.Samples, file));
        var reader = new BoardRecognizer(fixture.Data);
        var result = reader.RecognizeDetailed(image);
        Assert.NotNull(result.Match);
        Assert.Equal(rawCode, result.Match.RawMapCode);
        Assert.Equal(mapId, result.Match.MapId);
        Assert.Equal(camera, result.Match.Camera);
        Assert.InRange(result.Match.Projection.Project(0, 0).X, .32, .38);
        Assert.Null(reader.RecognizeDetailed(image, bossRound: true).Match);
    }

    [Theory]
    [InlineData("board-map_intro.bmp")]
    [InlineData("board-411-m10-boss-right.png")]
    [InlineData("board-boss-right-collapsed-r14.jpg")]
    [InlineData("board-boss-right-expanded-r14.jpg")]
    public void NonRegularFramesDoNotPublishAProjection(string file)
    {
        if (FindFixtures() is not { } fixture) return;
        using var image = RgbaImage.Load(Path.Combine(fixture.Samples, file));
        Assert.Null(new BoardRecognizer(fixture.Data).Recognize(image));
    }

    [Theory]
    [InlineData(140, "docShip:2,raidShip:0,emptyShip:-")]
    [InlineData(500, "miraShip:3,preciShip:0,skillfulShip:0,docShip:2,visiShip:0,raidShip:0,emptyShip:-")]
    [InlineData(1222, "miraShip:48,skillfulShip:45,preciShip:41,docShip:18,visiShip:12,emptyShip:-,suntShip:-")]
    [InlineData(1200, "skillfulShip:8,preciShip:2,yanShip:8,steadShip:1,indomShip:1,miraShip:0,emptyShip:-")]
    public void ReadsExactCovenantStacks(int second, string expected)
    {
        if (FindFixtures() is not { } fixture) return;
        using var ocr = new OnnxPaddleOcrEngine(Path.Combine(fixture.Data, "model", "ocr"));
        using var image = RgbaImage.Load(Path.Combine(fixture.Samples, $"covenant-bar-{second}.png"));
        var result = new CovenantBarReader(ocr, fixture.Data).ReadBar(image, d => output.WriteLine(d.ToString()));
        Assert.False(result.Skipped);
        Assert.Equal(expected, string.Join(",", result.Items.Select(i => $"{i.Id}:{i.Layers?.ToString() ?? "-"}")));
    }

    [Fact]
    public void FindsMechOnBoardAndSelection()
    {
        if (FindFixtures() is not { } fixture) return;
        using var ocr = new OnnxPaddleOcrEngine(Path.Combine(fixture.Data, "model", "ocr"));
        var reader = new MatchStrategyReader(ocr, fixture.Data);
        using var board = RgbaImage.Load(Path.Combine(fixture.Samples, "strategy-board.jpg"));
        using var selection = RgbaImage.Load(Path.Combine(fixture.Samples, "strategy-selection.jpg"));
        Assert.Equal("band_mech", reader.ReadPortrait(board).Id);
        Assert.Equal("band_mech", reader.ReadSelection(selection));
    }

    [Fact]
    public void ModelsInferOnRealCrops()
    {
        if (FindFixtures() is not { } fixture) return;
        using var ocr = new OnnxPaddleOcrEngine(Path.Combine(fixture.Data, "model", "ocr"));
        using var image = RgbaImage.Load(Path.Combine(fixture.Samples, "equipment-panel-263.png"));
        var lines = ocr.Recognize(image);
        output.WriteLine(string.Join(" | ", lines.Select(l => l.Text)));
        Assert.NotEmpty(lines);
        Assert.All(lines, l => Assert.InRange(l.Confidence, 0, 1));

        using var model = new SpriteModelMatcher(fixture.Data);
        using var sprite = RgbaImage.Load(Path.Combine(fixture.Samples, "sprite-N24.png"));
        var candidates = model.Match(sprite, 5);
        Assert.Equal(5, candidates.Count);
        Assert.Equal("灰喉", candidates[0].Name);
        Assert.All(candidates, item => Assert.InRange(item.Score, 0, 1));
        Assert.True(candidates[0].Score > candidates[^1].Score);
        output.WriteLine(string.Join(" | ", candidates));
    }

    [Fact]
    public void ReadsAdvancedEquipmentFromRealPanel()
    {
        if (FindFixtures() is not { } fixture) return;
        using var ocr = new OnnxPaddleOcrEngine(Path.Combine(fixture.Data, "model", "ocr"));
        using var panel = RgbaImage.Load(Path.Combine(fixture.Samples, "equipment-panel-2298.png"));
        var bgra = new byte[1920 * 1080 * 4];
        for (int y = 0; y < panel.Height; y++)
            panel.Pixels.Slice(y * panel.Width * 4, panel.Width * 4).CopyTo(bgra.AsSpan((y + 180) * 1920 * 4));
        using var frame = RgbaImage.FromBgra(1920, 1080, bgra);
        var item = Assert.Single(new FieldEquipmentReader(fixture.Data, ocr).Read(frame, "云迹")!);
        Assert.Equal("莱塔尼亚小鼓", item.Name);
        Assert.Equal("advanced", item.Quality);
        Assert.NotNull(item.Id);
    }

    [Fact]
    public void ScreenshotImportIsIndependentAndRejectsAnEmptyBoard()
    {
        if (FindFixtures() is not { } fixture) return;
        using var pipeline = new RecognitionPipeline(fixture.Data);
        using var frame = RgbaImage.Load(Path.Combine(fixture.Samples, "field-411-m06-duplicates.png"));
        var tracker = pipeline.FieldTracker;
        tracker.ApplyMetaEdit(new() { InitialStacks = new() { ["iberiaShip"] = 900 } });
        var state = tracker.ImportScreenshot(pipeline.RecognizeFrame(frame, independent: true));
        Assert.Equal(0, state.InitialStacks["iberiaShip"]);
        Assert.Equal(2, state.Units.Count(unit => unit.OpName == "蓝毒"));
        Assert.Throws<ArgumentException>(() => tracker.ImportScreenshot(new() { Connected = true, MapId = "08" }));
        Assert.Equal(state.Units.Select(u => u.Uid), tracker.GetCurrentState().Units.Select(u => u.Uid));
    }

    [Fact]
    public void ReadsEconomyFromRealHud()
    {
        if (FindFixtures() is not { } fixture) return;
        using var ocr = new OnnxPaddleOcrEngine(Path.Combine(fixture.Data, "model", "ocr"));
        using var frame = RgbaImage.Load(Path.Combine(fixture.Samples, "shop-terminal-ui100-2000x1125.png"));
        Assert.Equal(new EconomyReading(1, 4, true), new EconomyReader(ocr).Read(frame));
    }

    [Theory]
    [InlineData(960, 0, 0)]
    [InlineData(1280, 160, 0)]
    [InlineData(1920, 0, 60)]
    [InlineData(3840, 0, 0)]
    public void ResizedAndPaddedGameFrames(int width, int x, int y)
    {
        if (FindFixtures() is not { } fixture) return;
        using var pipeline = new RecognitionPipeline(fixture.Data);
        using var original = RgbaImage.Load(Path.Combine(fixture.Samples, "field-411-m06-duplicates.png"));
        int height = (int)Math.Round(width * (double)original.Height / original.Width);
        using var resized = original.Resize(width, height);
        int stride = (width + x * 2) * 4;
        var buffer = new byte[stride * (height + 2*y)];
        for (int row = 0; row < height; row++)
            resized.Pixels.Slice(row * width * 4, width * 4).CopyTo(buffer.AsSpan((row+y)*stride + x*4));
        using var frame = RgbaImage.FromBgra(width + 2*x, height + 2*y, buffer);
        var state = pipeline.ProcessFrame(frame);
        Assert.Equal("m06", state.RawMapCode);
        Assert.Equal(7, state.Round);
        Assert.Contains(state.Units, u => u is { X: 5, Y: 3, OpName: "摆渡人" });
    }

    [Theory]
    [InlineData("field-368-63.png", "m12")]
    [InlineData("field-411-m06-duplicates.png", "m06")]
    public void ProcessesFullField(string file, string expectedMap)
    {
        if (FindFixtures() is not { } fixture) return;
        using var pipeline = new RecognitionPipeline(fixture.Data);
        Assert.True(pipeline.IsReady, pipeline.LoadedAssetsSummary);
        using var image = RgbaImage.Load(Path.Combine(fixture.Samples, file));
        var state = pipeline.ProcessFrame(image);
        output.WriteLine($"{state.MapId} {state.RawMapCode} r{state.Round}: {string.Join(", ", state.Units.Select(u => $"{u.OpName}[{u.X},{u.Y}]"))}");
        Assert.True(state.Connected);
        Assert.Equal(expectedMap, state.RawMapCode);
        var units = state.Units.Where(u => u.X.HasValue).ToList();
        Assert.NotEmpty(units);
        Assert.Contains(units, u => !string.IsNullOrEmpty(u.OpId));
        if (expectedMap == "m06")
        {
            Assert.Equal(7, state.Round);
            Assert.Contains(units, u => u is { X: 5, Y: 3, Tier: 1, OpName: "摆渡人", IdentityConfidence: >= .65 });
            Assert.Equal(new[] { (3, 1), (3, 2) }, units.Where(u => u.OpName == "蓝毒").Select(u => (u.X!.Value, u.Y!.Value)));
            Assert.All(units.Where(u => u.OpName == "蓝毒"), u => Assert.True(u.IdentityConfidence >= .75));
            Assert.Equal(6, state.ObservedBonds.Count);
            Assert.Contains("suntShip", state.ObservedBonds);
            Assert.Equal(0, state.InitialStacks["iberiaShip"]);
            using var detail = RgbaImage.Load(Path.Combine(fixture.Samples, "field-411-equipment-panel.png"));
            var panel = pipeline.RecognizeFrame(detail);
            Assert.NotNull(panel.DetailPanel);
            Assert.Empty(panel.Cells);
        }
        else if (expectedMap == "m12")
        {
            Assert.Equal(7, units.Count);
            Assert.All(units, u => Assert.True(u.IdentityConfidence >= .68, $"{u.OpName} confidence too low: {u.IdentityConfidence}"));
        }
        Assert.All(units, u =>
        {
            Assert.InRange(u.X!.Value, 1, 7);
            Assert.InRange(u.Y!.Value, 0, 3);
        });
    }

    [Theory]
    [InlineData("user-ban-1-1920x1080.png",8,10,"boss_2",0)]
    [InlineData("user-ban-4-1920x1080.png",2,0,"boss_11",18)]
    [InlineData("info-1610-bans-1600x1024.png",3,0,"boss_3",26)]
    [InlineData("info-ingame-1920x1080.png",10,16,"boss_4",0)]
    [InlineData("info-ui100-2000x1125.png",8,10,"boss_6",0)]
    [InlineData("mumu-solo-detail-bans-1763x992.png",2,0,"boss_7",18)]
    [InlineData("user-ban-3-xianjing-1936x1119.png",10,16,"boss_6",0)]
    public void InformationPages(string file, int core, int extra, string boss, int slots)
    {
        if (FindFixtures() is not { } fixture) return;
        using var pipeline = new RecognitionPipeline(fixture.Data);
        using var image = RgbaImage.Load(Path.Combine(fixture.Samples,file));
        var match = pipeline.RecognizeFrame(image).MatchPage;
        Assert.NotNull(match);
        Assert.Equal(core,match.CoreBonds.Count);
        Assert.Equal(extra,match.ExtraBonds.Count);
        Assert.Equal(boss,match.BossId);
        Assert.Equal(slots,match.Slots.Count);
        if (file.StartsWith("user-ban-4"))
            Assert.Equal("char_4204_mantra char_4058_pepe char_4055_bgsnow char_416_zumama char_472_pasngr char_4054_malist char_381_bubble char_4139_papyrs char_127_estell char_4116_blkkgt char_1046_sbell2 char_1045_svash2 char_206_gnosis char_422_aurora char_4013_kjera char_174_slbell char_4211_snhunt char_199_yak".Split(' '),match.ConfirmedIds);
    }

    [Theory]
    [InlineData("board-boss-right-collapsed-r14.jpg")]
    [InlineData("board-boss-right-expanded-r14.jpg")]
    public void BossRoundEvidence(string file)
    {
        if (FindFixtures() is not { } fixture) return;
        using var pipeline = new RecognitionPipeline(fixture.Data);
        using var image = RgbaImage.Load(Path.Combine(fixture.Samples,file));
        var result=pipeline.RecognizeFrame(image);
        Assert.Null(result.MatchPage);
        Assert.Equal(14,result.Round);
    }
}
