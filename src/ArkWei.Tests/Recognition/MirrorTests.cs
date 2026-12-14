using ArkWei.Recognition.Imaging;
using ArkWei.Recognition.Pipeline;
using Xunit;
namespace ArkWei.Tests.Recognition;
public class MirrorTests
{
    [Fact]
    public void HammerGoesToSelectedCopyOnly()
    {
        var root = Path.GetFullPath("../../../../../", AppContext.BaseDirectory);
        using var pipeline = new RecognitionPipeline(Path.Combine(root,"assets/runtime"));
        using var frame = RgbaImage.Load(Path.Combine(root,"tests/fixtures/QQ图片20261214150418.png"));
        using var board = RgbaImage.Load(Path.Combine(root,"tests/fixtures/QQ图片20261214144223.png"));
        var previous = pipeline.ProcessFrame(board);
        var snapshot = pipeline.RecognizeFrame(frame);
        Assert.NotNull(snapshot.DetailPanel);
        Assert.Equal("镜匠",snapshot.DetailPanel.OpName);
        Assert.Equal(2,snapshot.DetailPanel.BoardRow);
        var id = snapshot.DetailPanel.OpId;
        Assert.Equal(2, previous.Units.Count(u => u.OpId == id));
        var next = pipeline.FieldTracker.Update(snapshot);
        Assert.Empty(next.Units.Single(u => u.OpId == id && u.Y == 1).Equipment);
        Assert.Equal(["chess_item_2_03_e_a"],next.Units.Single(u => u.OpId == id && u.Y == 2).Equipment);
        Assert.Equal("chess_item_2_03_e_a",Assert.Single(snapshot.DetailPanel.Equipment));
    }

    [Fact]
    public void ClientSizes()
    {
        var root = Path.GetFullPath("../../../../../", AppContext.BaseDirectory);
        using var pipeline = new RecognitionPipeline(Path.Combine(root,"assets/runtime"));
        var errors = new List<string>();
        foreach (var (time,top,gear) in new[]{("150418",23,"chess_item_2_03_e_a"),("144219",28,"chess_item_1_01_e_a")})
        {
            using var image = RgbaImage.Load(Path.Combine(root,$"tests/fixtures/QQ图片20261214{time}.png"));
            using var client = image.Crop(0,top,image.Width,image.Height-top);
            foreach (int w in new[]{960,1280,1600,1920,2560,3840})
            {
                using var resized = client.Resize(w,w*9/16);
                var s = pipeline.RecognizeFrame(resized);
                if (s.StrategyId != "band_limit" || s.DetailPanel?.Equipment.SingleOrDefault() != gear ||
                    (time=="150418" && s.DetailPanel?.BoardRow!=2))
                    errors.Add($"{time}/{w}: {s.StrategyId} {s.DetailPanel?.OpName} {s.DetailPanel?.BoardRow} {s.DetailPanel?.Equipment.FirstOrDefault()}");
            }
        }
        using var game = RgbaImage.Load(Path.Combine(root,"tests/fixtures/QQ图片20261214144223.png"));
        using var content = game.Crop(0,27,game.Width,game.Height-27);
        foreach (int width in new[]{960,1280,1366,1600,1920,2560,3840})
        {
            using var frame = content.Resize(width,(int)Math.Round(width*9d/16));
            var result = pipeline.RecognizeFrame(frame,independent:true);
            if (result.MapId != "06" || result.StrategyId != "band_limit" || result.Round != 6 ||
                result.Cells.Count(cell=>cell.Occupied)!=8)
                errors.Add($"board/{width}: {result.MapId} {result.StrategyId} {result.Round} {result.Cells.Count(c=>c.Occupied)}");
        }
        // Simulate a letterboxed 16:10 client and a pillarboxed ultrawide client.
        using var gameArea = content.Resize(1280,720);
        foreach (var (width,height) in new[]{(1280,800),(1680,720)})
        {
            var pixels = new byte[width*height*4];
            for (int y=0; y<720; y++)
            {
                int offset = ((y+(height-720)/2)*width+(width-1280)/2)*4;
                gameArea.Pixels.Slice(y*1280*4,1280*4).CopyTo(pixels.AsSpan(offset));
            }
            using var padded = RgbaImage.FromBgra(width,height,pixels);
            var result = pipeline.RecognizeFrame(padded, independent:true);
            Assert.Equal("06",result.MapId);
            Assert.Equal("band_limit",result.StrategyId);
        }
        Assert.True(errors.Count == 0,string.Join("\n",errors));
    }
}
