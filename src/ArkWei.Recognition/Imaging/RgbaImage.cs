using SkiaSharp;

namespace ArkWei.Recognition.Imaging;

/// <summary>Owns an immutable bitmap with tightly packed, unpremultiplied BGRA pixels.</summary>
public sealed class RgbaImage : IDisposable
{
    private SKBitmap? bitmap;
    private SKBitmap Bitmap => bitmap ?? throw new ObjectDisposedException(nameof(RgbaImage));
    public int Width => Bitmap.Width;
    public int Height => Bitmap.Height;
    public ReadOnlySpan<byte> Pixels => Bitmap.GetPixelSpan();

    private RgbaImage(SKBitmap owned)
    {
        owned.SetImmutable();
        bitmap = owned;
    }

    private static SKImageInfo Info(int width, int height) => new(width, height, SKColorType.Bgra8888, SKAlphaType.Unpremul);

    public static RgbaImage Load(string path) => Decode(File.ReadAllBytes(path));
    public static RgbaImage Decode(ReadOnlySpan<byte> encoded)
    {
        using var data = SKData.CreateCopy(encoded);
        using var codec = SKCodec.Create(data) ?? throw new InvalidDataException("Unsupported image.");
        if ((long)codec.Info.Width * codec.Info.Height > 33_554_432)
            throw new InvalidDataException("Image exceeds 32 megapixels.");
        return new(SKBitmap.Decode(codec, Info(codec.Info.Width, codec.Info.Height))
            ?? throw new InvalidDataException("Unable to decode image."));
    }

    public static RgbaImage FromBgra(int width, int height, ReadOnlySpan<byte> pixels, int stride = 0) =>
        FromPixels(width, height, pixels, stride, rgba: false);

    public static RgbaImage FromRgba(int width, int height, ReadOnlySpan<byte> pixels, int stride = 0) =>
        FromPixels(width, height, pixels, stride, rgba: true);

    private static RgbaImage FromPixels(int width, int height, ReadOnlySpan<byte> pixels, int stride, bool rgba)
    {
        ArgumentOutOfRangeException.ThrowIfNegativeOrZero(width);
        ArgumentOutOfRangeException.ThrowIfNegativeOrZero(height);
        int rowBytes = checked(width * 4);
        if (stride == 0) stride = rowBytes;
        if (stride < rowBytes || pixels.Length < (long)(height - 1) * stride + rowBytes)
            throw new ArgumentException("Pixel data does not cover the image.", nameof(pixels));
        var result = new SKBitmap(Info(width, height));
        using var destination = result.PeekPixels();
        var output = destination.GetPixelSpan();
        for (int y = 0; y < height; y++)
        {
            var row = output.Slice(y * result.RowBytes, rowBytes);
            pixels.Slice(y * stride, rowBytes).CopyTo(row);
            if (rgba)
                for (int x = 0; x < row.Length; x += 4)
                    (row[x], row[x + 2]) = (row[x + 2], row[x]);
        }
        return new(result);
    }

    public RgbaImage Crop(int x, int y, int width, int height)
    {
        if (x < 0 || y < 0 || width <= 0 || height <= 0 || width > Width - x || height > Height - y)
            throw new ArgumentOutOfRangeException(nameof(width), "Crop must be within the image.");
        return FromBgra(width, height, Pixels[(y * Width * 4 + x * 4)..], Width * 4);
    }

    public RgbaImage Resize(int width, int height, bool nearest = false) =>
        new(Bitmap.Resize(Info(width, height), new SKSamplingOptions(nearest ? SKFilterMode.Nearest : SKFilterMode.Linear))
            ?? throw new ArgumentException("Invalid image size."));

    public SKColor GetPixel(int x, int y)
    {
        if ((uint)x >= Width || (uint)y >= Height) return SKColors.Transparent;
        var data = Pixels;
        int i = (y * Width + x) * 4;
        return new(data[i + 2], data[i + 1], data[i], data[i + 3]);
    }

    public int Gray(int x, int y)
    {
        var color = GetPixel(x, y);
        return (77 * color.Red + 150 * color.Green + 29 * color.Blue) >> 8;
    }

    public (float Hue, float Saturation, float Value) Hsv(int x, int y)
    {
        GetPixel(x, y).ToHsv(out float h, out float s, out float v);
        return (h, s / 100, v / 100);
    }

    public SKColor SampleBilinear(double x, double y)
    {
        if (!double.IsFinite(x) || !double.IsFinite(y)) return SKColors.Transparent;
        x = Math.Clamp(x, 0, Width - 1);
        y = Math.Clamp(y, 0, Height - 1);
        int left = (int)x, top = (int)y;
        int right = Math.Min(left + 1, Width - 1), bottom = Math.Min(top + 1, Height - 1);
        double fx = x - left, fy = y - top;
        var a = GetPixel(left, top);
        var b = GetPixel(right, top);
        var c = GetPixel(left, bottom);
        var d = GetPixel(right, bottom);
        byte Blend(byte p, byte q, byte r, byte s) =>
            (byte)Math.Round((p + (q - p) * fx) * (1 - fy) + (r + (s - r) * fx) * fy);
        return new(Blend(a.Red, b.Red, c.Red, d.Red), Blend(a.Green, b.Green, c.Green, d.Green),
            Blend(a.Blue, b.Blue, c.Blue, d.Blue), Blend(a.Alpha, b.Alpha, c.Alpha, d.Alpha));
    }

    public RgbaImage Warp(int width, int height, Func<double, double, (double X, double Y)> destinationToSource)
    {
        ArgumentOutOfRangeException.ThrowIfNegativeOrZero(width);
        ArgumentOutOfRangeException.ThrowIfNegativeOrZero(height);
        var pixels = new byte[checked(width * height * 4)];
        for (int y = 0; y < height; y++)
            for (int x = 0; x < width; x++)
            {
                var (sx, sy) = destinationToSource(x, y);
                var p = SampleBilinear(sx, sy);
                int i = (y * width + x) * 4;
                pixels[i] = p.Blue;
                pixels[i + 1] = p.Green;
                pixels[i + 2] = p.Red;
                pixels[i + 3] = p.Alpha;
            }
        return FromBgra(width, height, pixels);
    }

    public void Save(string path)
    {
        using var stream = File.Create(path);
        using var data = Bitmap.Encode(SKEncodedImageFormat.Png, 100);
        data.SaveTo(stream);
    }

    public void Dispose() => Interlocked.Exchange(ref bitmap, null)?.Dispose();
}
