using ArkWei.Recognition.Imaging;

namespace ArkWei.Recognition.Ocr;

public readonly record struct TextBox(int X, int Y, int Width, int Height);
public sealed record OcrResult(string Text, double Confidence, TextBox Box);

public interface IOcrEngine
{
    OcrResult RecognizeLine(RgbaImage crop);
    IReadOnlyList<OcrResult> Recognize(RgbaImage image);
}

internal static class OcrRegion
{
    public static IReadOnlyList<OcrResult> Read(this IOcrEngine ocr, RgbaImage image, int x, int y, int width, int height)
    {
        int left = Math.Max(0, x), top = Math.Max(0, y);
        width = Math.Min(image.Width, x + width) - left;
        height = Math.Min(image.Height, y + height) - top;
        if (width <= 0 || height <= 0) return [];
        using var crop = image.Crop(left, top, width, height);
        return ocr.Recognize(crop).Select(line => line with
        {
            Box = line.Box with { X = line.Box.X + left, Y = line.Box.Y + top }
        }).ToArray();
    }

    public static OcrResult Line(this IOcrEngine ocr, RgbaImage image, int x, int y, int width, int height)
    {
        int left = Math.Max(0, x), top = Math.Max(0, y);
        width = Math.Min(image.Width, x + width) - left;
        height = Math.Min(image.Height, y + height) - top;
        if (width <= 0 || height <= 0) return new("", 0, default);
        using var crop = image.Crop(left, top, width, height);
        return ocr.RecognizeLine(crop);
    }
}
