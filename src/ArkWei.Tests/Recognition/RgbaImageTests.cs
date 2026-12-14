using ArkWei.Recognition.Imaging;
using Xunit;

namespace ArkWei.Tests.Recognition;

public sealed class RgbaImageTests
{
    [Fact]
    public void CropsAndResizesAnOwnedPixelBuffer()
    {
        byte[] bgra = [0, 0, 255, 255, 0, 255, 0, 255, 213, 213, 213, 213,
            255, 0, 0, 255, 255, 255, 255, 255, 213, 213, 213, 213];
        using var image = RgbaImage.FromBgra(2, 2, bgra, 12);
        bgra[2] = 0;
        Assert.Equal(255, image.GetPixel(0, 0).Red);
        Assert.Equal(16, image.Pixels.Length);
        using var rgba = RgbaImage.FromRgba(1, 1, [255, 0, 0, 255]);
        Assert.Equal(image.GetPixel(0, 0), rgba.GetPixel(0, 0));
        Assert.Equal(76, image.Gray(0, 0));
        Assert.Equal(0, image.Hsv(0, 0).Hue);
        using var crop = image.Crop(1, 0, 1, 2);
        Assert.Equal(255, crop.GetPixel(0, 0).Green);
        using var expanded = crop.Resize(2, 4, nearest: true);
        Assert.Equal(255, expanded.GetPixel(1, 3).Red);
        Assert.Equal(0, expanded.GetPixel(1, 0).Red);
        var center = image.SampleBilinear(.5, .5);
        Assert.Equal(128, center.Red);
        Assert.Equal(128, center.Green);
        Assert.Equal(128, center.Blue);
        using var warp = image.Warp(2, 2, (x, y) => (1 - x, y));
        Assert.Equal(image.GetPixel(1, 0), warp.GetPixel(0, 0));
    }
}
