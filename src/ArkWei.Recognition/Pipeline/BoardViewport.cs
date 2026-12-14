// SPDX-License-Identifier: Apache-2.0
// Adapted from LBEILC/StrongholdAssistant and bingyunhe/asp-assistant-arknights.
// Modified to use the SkiaSharp pixel buffer and preserve original frame coordinates.
using ArkWei.Recognition.Imaging;

namespace ArkWei.Recognition.Pipeline;

internal readonly record struct BoardViewport(int X, int Y, int Width, int Height)
{
    private static readonly (double, double)[] Corners = [(0, 0), (7, 0), (7, 5), (0, 5)];

    // Strip paired black bars before reading any HUD region. A native 3:2 or
    // 16:10 frame retains its full height, including the economy and bench.
    public static BoardViewport GameContent(RgbaImage image)
    {
        // Window screenshots can include a flat light title bar above the client.
        if (image.Width >= 640 && image.Height >= 360)
        {
            bool Title(int row) => Enumerable.Range(1, 39).Count(i => {
                var c = image.GetPixel(i * image.Width / 40, row);
                return c.Red >= 220 && c.Red == c.Green && c.Green == c.Blue;
            }) >= 35;
            int top = 0;
            while (top < image.Height / 12 && Title(top)) top++;
            if (top >= 10 && top < image.Height / 12 && Math.Abs(image.Width * 9d / 16 - (image.Height - top)) < image.Height * .015)
                return new(0, top, image.Width, image.Height - top);
        }
        if (image.Width * 9 == image.Height * 16) return new(0, 0, image.Width, image.Height);
        bool BlackLine(int offset, bool vertical)
        {
            var pixels = image.Pixels;
            int length = vertical ? image.Height : image.Width;
            for (int i = 1; i < 96; i++)
            {
                int t = length * i / 96;
                int index = 4 * (vertical ? t * image.Width + offset : offset * image.Width + t);
                if (pixels[index] > 12 || pixels[index+1] > 12 || pixels[index+2] > 12) return false;
            }
            return true;
        }

        int Margin(int size, bool vertical)
        {
            int n = 0;
            while (n < size / 4 && BlackLine(n, vertical) && BlackLine(size - 1 - n, vertical)) n++;
            return n >= 3 && n < size / 4 ? n : 0;
        }

        int x = Margin(image.Width, true), y = Margin(image.Height, false);
        int w = image.Width - 2*x, h = image.Height - 2*y;
        return w >= h * 1.5 - 3 && w <= h * 16d / 9 + 4
            ? new(x, y, w, h) : new(0, 0, image.Width, image.Height);
    }

    public static BoardViewport Centered(RgbaImage image)
    {
        int width = Math.Min(image.Width, Math.Max(1, (int)Math.Round(image.Height * 16d / 9)));
        int height = Math.Min(image.Height, Math.Max(1, (int)Math.Round(image.Width * 9d / 16)));
        return new((image.Width - width) / 2, (image.Height - height) / 2, width, height);
    }

    public RgbaImage? Crop(RgbaImage image) =>
        Width == image.Width && Height == image.Height ? null : image.Crop(X, Y, Width, Height);

    public BoardProjection ProjectToFrame(BoardProjection projection, RgbaImage image)
    {
        if (Width == image.Width && Height == image.Height) return projection;
        var viewport = this;
        return new(Corners.Select(grid =>
        {
            var p = projection.Project(grid.Item1, grid.Item2);
            return (grid, ((viewport.X + p.X * viewport.Width) / image.Width,
                (viewport.Y + p.Y * viewport.Height) / image.Height));
        }).ToArray());
    }

    public BoardProjection ProjectToViewport(BoardProjection projection, RgbaImage image)
    {
        if (Width == image.Width && Height == image.Height) return projection;
        var viewport = this;
        return new(Corners.Select(grid =>
        {
            var p = projection.Project(grid.Item1, grid.Item2);
            return (grid, ((p.X * image.Width - viewport.X) / viewport.Width,
                (p.Y * image.Height - viewport.Y) / viewport.Height));
        }).ToArray());
    }
}
