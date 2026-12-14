using ArkWei.Core.Models;
using ArkWei.Recognition.Imaging;
using ArkWei.Recognition.Pipeline;
using Xunit;

namespace ArkWei.Tests.Recognition;

public class GameShots
{
    [Fact]
    public void PreviewAndBothShopViews()
    {
        var root = Path.GetFullPath("../../../../../", AppContext.BaseDirectory);
        using var pipeline = new RecognitionPipeline(Path.Combine(root, "assets/runtime"));
        LiveBoardState Import(string time)
        {
            using var frame = RgbaImage.Load(Path.Combine(root, "tests/fixtures", $"QQ图片20261214{time}.png"));
            var snapshot = pipeline.RecognizeFrame(frame, independent: true);
            Assert.Equal("06", snapshot.MapId);
            return pipeline.FieldTracker.ImportScreenshot(snapshot);
        }

        var preview = Import("134936");
        Assert.Equal("06", preview.MapId);
        Assert.Equal("boss_17", preview.Match.BossId);
        Assert.Equal(16, preview.Match.FullBonds.Count);
        Assert.Equal("deputShip egirShip indomShip kazimierzShip kjeragShip siracusaShip skillfulShip swiftShip visiShip yanShip",
            string.Join(" ", preview.Match.IncompleteBonds.Order(StringComparer.Ordinal)));
        Assert.Empty(preview.Match.ConfirmedIds);

        foreach (var time in new[] { "141754", "141905" })
        {
            var board = Import(time);
            Assert.Equal(6, board.Round);
            Assert.Equal("band_limit", board.StrategyId);
            Assert.All(board.Units, unit => Assert.Equal(UnitQuality.Initial, unit.Quality));
            Assert.Equal("skillfulShip soloShip docShip preciShip emptyShip sargonShip ursusShip",
                string.Join(" ", board.ObservedBonds));
            Assert.Equal([1,1,1,0,0,0,0], board.ObservedBonds.Select(id => board.ObservedLevels[id]));
            Assert.Equal(5, board.InitialStacks.Count);
            Assert.All(board.InitialStacks.Values, value => Assert.Equal(0, value));
        }
    }

    [Fact]
    public void LiveBoardThenOperatorDetail()
    {
        var root = Path.GetFullPath("../../../../../", AppContext.BaseDirectory);
        using var pipeline = new RecognitionPipeline(Path.Combine(root, "assets/runtime"));
        using var board = RgbaImage.Load(Path.Combine(root, "tests/fixtures/QQ图片20261214144223.png"));
        using var detail = RgbaImage.Load(Path.Combine(root, "tests/fixtures/QQ图片20261214144219.png"));
        var live = pipeline.ProcessFrame(board);
        Assert.Equal("06", live.MapId);
        Assert.Equal("band_limit", live.StrategyId);
        var leto = Assert.Single(live.Units, u => u.OpId == "char_194_leto");
        var snapshot = pipeline.RecognizeFrame(detail);
        Assert.Equal("band_limit", snapshot.StrategyId);
        Assert.Equal("烈夏", snapshot.DetailPanel?.OpName);
        var updated = pipeline.FieldTracker.Update(snapshot);
        Assert.Equal(["chess_item_1_01_e_a"], updated.Units.Single(u => u.Uid == leto.Uid).Equipment);
        Assert.Equal(live.Units.Count, updated.Units.Count);
    }
}
