// SPDX-License-Identifier: Apache-2.0
// Adapted from LBEILC/StrongholdAssistant and bingyunhe/asp-assistant-arknights.
// Modified for ArkWei IDs and cross-platform image processing.
using System.Text.Json;
using ArkWei.Recognition.Imaging;
using ArkWei.Core.Mapping;

namespace ArkWei.Recognition.Pipeline;

public sealed record BoardMatch(string RawMapCode, string MapId, BoardCamera Camera, BoardProjection Projection, double Score);
public sealed record BoardRecognition(BoardMatch? Match, double Score, double? Gap, string? Rejection);

public sealed class BoardRecognizer
{
    private readonly Dictionary<BoardCamera, ((double, double) Grid, (double, double) Screen)[]> _corners;
    private readonly Dictionary<string, Dictionary<BoardCamera, byte[][]>> _references;

    public BoardRecognizer(string directory)
    {
        using var doc = JsonDocument.Parse(File.ReadAllText(Path.Combine(directory, "garrison_board_refs.json")));
        static BoardCamera Camera(string s) => s == "expanded" ? BoardCamera.Expanded : BoardCamera.Collapsed;
        _corners = doc.RootElement.GetProperty("cameras").EnumerateObject().ToDictionary(p => Camera(p.Name),
            p => p.Value.EnumerateArray().Select(v =>
                ((v[0][0].GetDouble(), v[0][1].GetDouble()), (v[1][0].GetDouble(), v[1][1].GetDouble()))).ToArray());
        _references = doc.RootElement.GetProperty("maps").EnumerateObject().ToDictionary(p => p.Name,
            p => p.Value.EnumerateObject().ToDictionary(c => Camera(c.Name), c => c.Value.EnumerateArray()
                .Select(v => v.EnumerateArray().Select(n => n.GetByte()).ToArray()).ToArray()));
    }

    public BoardMatch? Recognize(RgbaImage image, string? knownRawMapCode = null, BoardCamera? targetCamera = null)
        => RecognizeDetailed(image, bossRound: false, knownRawMapCode: knownRawMapCode, targetCamera: targetCamera).Match;

    public BoardRecognition RecognizeDetailed(RgbaImage image, bool bossRound = false,
        string? knownRawMapCode = null, BoardCamera? targetCamera = null)
    {
        if (bossRound) return new(null, 0, null, "首领回合镜头");
        if (knownRawMapCode is not null && !_references.ContainsKey(knownRawMapCode))
            knownRawMapCode = null;
        var viewport = BoardViewport.Centered(image);
        using var cropped = viewport.Crop(image);
        using var bitmap = (cropped ?? image).Resize(400, 225);
        var pixels = new Pixels(bitmap);
        var candidates = FindFits(pixels, knownRawMapCode, targetCamera);
        double Rank(Fit fit) => knownRawMapCode is null ? fit.Full : fit.Trimmed;
        var winner = candidates.MinBy(Rank)!;
        double? gap = knownRawMapCode is null
            ? candidates.Where(f => f.Map != winner.Map).Min(f => f.Full) - winner.Full
            : null;
        bool colorMatch = winner.Trimmed <= 11;
        if (!colorMatch)
        {
            var references = _references[winner.Map];
            var reference = references.GetValueOrDefault(winner.Camera) ?? references.Values.First();
            var samples = Sample(pixels, winner.Projection);
            var offset = MedianOffset(samples, reference);
            if (!(gap < 5) && offset.Sum(value => value * value) <= 20 * 20)
                colorMatch = Distance(samples, reference, offset).Trimmed <= 11;
            // 地板整体变亮会同时拉低地图区分度、拉偏镜头。用同一个实测偏移复核所有地图。
            if (!colorMatch && offset.All(value => value is >= 0 and <= 30) && offset.Max() >= 12)
            {
                var corrected = FindFits(pixels, null, targetCamera, offset);
                var best = corrected.MinBy(fit => fit.Full)!;
                double margin = corrected.Where(fit => fit.Map != best.Map).Min(fit => fit.Full) - best.Full;
                // 开场巡览也能看清同图地板，但镜头有整档平移。额外校色只采信居中休整镜头的细调范围。
                bool centered = Math.Abs(best.X) < .025 / 2 && Math.Abs(best.Y) < .03 / 2;
                if (centered && best.Map == winner.Map && best.Camera == winner.Camera && best.Trimmed <= 11 && margin >= 5)
                {
                    var bestSamples = Sample(pixels, best.Projection);
                    winner = best with { Trimmed = Distance(bestSamples, reference).Trimmed };
                    gap = knownRawMapCode is null ? margin : null;
                    colorMatch = true;
                }
            }
        }
        string? rejection = !colorMatch ? "战场画面偏差过大" : gap < 5 ? "地图区分度不足" : null;
        string? mapId = MapIdMapper.ToArkWeiMapId(winner.Map);
        BoardMatch? match = rejection is null && mapId is not null
            ? new(winner.Map, mapId, winner.Camera, viewport.ProjectToFrame(winner.Projection, image), winner.Trimmed) : null;
        return new(match, winner.Trimmed, gap, rejection);
    }

    internal BoardProjection Baseline(BoardCamera camera) => new(_corners[camera]);

    private List<Fit> FindFits(Pixels pixels, string? mapId, BoardCamera? targetCamera, int[]? offset = null)
    {
        var candidates = new List<Fit>();
        double Rank(Fit fit) => mapId is null ? fit.Full : fit.Trimmed;
        foreach (var (camera, corners) in _corners)
        {
            if (targetCamera is not null && camera != targetCamera) continue;
            Fit? best = null;
            for (int s = -1; s <= 2; s++)
                for (int x = -1; x <= 1; x++)
                    for (int y = -1; y <= 1; y++)
                        Evaluate(1 + s * .08, x * .025, y * .03);
            foreach (var step in new[] { .02, .005 })
            {
                var center = best!;
                for (int s = -1; s <= 1; s++)
                    for (int x = -1; x <= 1; x++)
                        for (int y = -1; y <= 1; y++)
                            Evaluate(center.Scale + s * step, center.X + x * step / 3, center.Y + y * step / 3);
            }
            void Evaluate(double scale, double dx, double dy)
            {
                var projection = new BoardProjection(corners.Select(p => (p.Grid,
                    ((p.Screen.Item1 - .5) * scale + .5 + dx,
                     (p.Screen.Item2 - .5) * scale * 225 / pixels.Height + .5 + dy))).ToArray());
                var samples = Sample(pixels, projection);
                foreach (var (map, refs) in _references)
                {
                    if (mapId is not null && map != mapId) continue;
                    var reference = refs.GetValueOrDefault(camera) ?? refs.Values.First();
                    var (full, trimmed) = Distance(samples, reference, offset);
                    var fit = new Fit(map, camera, projection, full, trimmed, scale, dx, dy);
                    candidates.Add(fit);
                    if (best is null || Rank(fit) < Rank(best)) best = fit;
                }
            }
        }
        return candidates;
    }

    private sealed record Fit(string Map, BoardCamera Camera, BoardProjection Projection,
        double Full, double Trimmed, double Scale, double X, double Y);

    private static byte[][] Sample(Pixels px, BoardProjection projection)
    {
        var samples = new List<byte[]>();
        for (int r = 0; r <= 4; r++)
            for (int c = -1; c <= 7; c++)
                foreach (var (sx, sy) in new[] { (.32, .72), (.72, .32) })
                {
                    var (x, y) = projection.Project(c + sx, r + sy);
                    var (x2, _) = projection.Project(c + sx + .1, r + sy);
                    samples.Add(px.Mean((int)(x * px.Width), (int)(y * px.Height), Math.Max(2, (int)(Math.Abs(x2 - x) * px.Width))));
                }
        return samples.ToArray();
    }

    private static (double Full, double Trimmed) Distance(byte[][] a, byte[][] b, int[]? offset = null)
    {
        int red = offset?[0] ?? 0, green = offset?[1] ?? 0, blue = offset?[2] ?? 0;
        var distances = a.Select((p, i) => (p, i))
            .Select(v => { var (p, i) = v; return Math.Min(45, Math.Sqrt(
            Math.Pow(p[0] - b[i][0] - red, 2) + Math.Pow(p[1] - b[i][1] - green, 2) + Math.Pow(p[2] - b[i][2] - blue, 2))); }).ToArray();
        double full = distances.Average();
        Array.Sort(distances);
        return (full, distances.Take((int)(distances.Length * .7)).Average());
    }

    private static int[] MedianOffset(byte[][] samples, byte[][] reference)
        => Enumerable.Range(0, 3).Select(channel => samples
            .Select((sample, i) => sample[channel] - reference[i][channel])
            .Order().ElementAt(samples.Length / 2)).ToArray();

    private sealed class Pixels(RgbaImage image)
    {
        public int Width => image.Width;
        public int Height => image.Height;
        public byte[] Mean(int x, int y, int radius)
        {
            var bytes = image.Pixels;
            int r = 0, g = 0, b = 0, n = 0;
            for (int yy = Math.Max(0, y - radius); yy <= Math.Min(Height - 1, y + radius); yy++)
                for (int xx = Math.Max(0, x - radius); xx <= Math.Min(Width - 1, x + radius); xx++)
                {
                    int i = (yy * Width + xx) * 4;
                    b += bytes[i]; g += bytes[i + 1]; r += bytes[i + 2]; n++;
                }
            return n == 0 ? [0, 0, 0] : [(byte)(r / n), (byte)(g / n), (byte)(b / n)];
        }
    }
}
