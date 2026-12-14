// SPDX-License-Identifier: Apache-2.0
// Adapted from LBEILC/StrongholdAssistant and bingyunhe/asp-assistant-arknights.
// Modified for ArkWei IDs and cross-platform image processing.
using ArkWei.Recognition.Imaging;
using ArkWei.Recognition.Ocr;
using SkiaSharp;
using System.Text.Json;

namespace ArkWei.Recognition.Pipeline;

/// <summary>圆内头像相关性匹配，以及选定策略页的名称读取。</summary>
public sealed class MatchStrategyReader(IOcrEngine ocr, string dataDirectory)
{
    private readonly Dictionary<string, string> names = LoadNames(dataDirectory);
    private static Dictionary<string, string> LoadNames(string directory)
    {
        using var document = JsonDocument.Parse(File.ReadAllText(Path.Combine(directory, "strategies.json")));
        return document.RootElement.GetProperty("strategies").EnumerateArray().ToDictionary(
            item => item.GetProperty("id").GetString()!, item => item.GetProperty("name").GetString()!);
    }

    private readonly Dictionary<string, double[]> _portraits = JsonSerializer.Deserialize<Dictionary<string, double[]>>(
        File.ReadAllText(Path.Combine(dataDirectory, "strategy_portraits.json")))!
        .ToDictionary(p => p.Key, p => Normalize(p.Value));

    private static double[] Normalize(double[] values)
    {
        double mean = values.Average();
        var result = values.Select(v => v - mean).ToArray();
        double length = Math.Sqrt(result.Sum(v => v * v));
        return length == 0 ? result : result.Select(v => v / length).ToArray();
    }

    public (string? Id, double Score, double Margin) ReadPortrait(RgbaImage image, double uiScale = 1)
    {
        double baseScale = Math.Min(image.Width / 1920d, image.Height / 1080d);
        // 收店或部分卡位已空时，卡距估出的缩放会漂移；头像始终锚在右上。
        var candidates = new List<(string? Id, double Score, double Margin)>();
        foreach (double k in new[] { uiScale, 1d, 100d / 90 }.Distinct())
        {
            double scale = baseScale * k;
            for (int dy = -6; dy <= 6; dy += 2)
            for (int dx = -6; dx <= 6; dx += 2)
            {
                double x = image.Width - (124-dx)*scale, y = (259+dy)*scale;
                candidates.Add(Portrait(image, new SKRect((float)x, (float)y,
                    (float)(x+112*scale), (float)(y+112*scale))));
            }
        }
        return candidates.OrderByDescending(m => m.Id != null).ThenByDescending(m => m.Score).First();
    }

    private (string? Id, double Score, double Margin) Portrait(RgbaImage image, SKRect bounds)
    {
        var pixels = new List<double>();
        for (int y = 0; y < 32; y++) for (int x = 0; x < 32; x++)
        {
            if ((x - 15.5) * (x - 15.5) + (y - 15.5) * (y - 15.5) >= 144) continue;
            var c = image.SampleBilinear(bounds.Left + (x + .5) * bounds.Width / 32 - .5,
                bounds.Top + (y + .5) * bounds.Height / 32 - .5);
            pixels.Add(.299 * c.Red + .587 * c.Green + .114 * c.Blue);
        }
        var sample = Normalize(pixels.ToArray());
        double Correlation(double[] reference)
        {
            double score = 0;
            for (int i = 0; i < Math.Min(reference.Length, sample.Length); i++) score += reference[i]*sample[i];
            return score;
        }
        var scores = _portraits.Select(p => (Id: p.Key, Score: Correlation(p.Value)))
            .OrderByDescending(p => p.Score).Take(2).ToArray();
        double margin = scores[0].Score - scores[1].Score;
        bool matched = scores[0].Score >= .65 && margin >= .15;
        return (matched ? scores[0].Id : null, scores[0].Score, margin);
    }

    public string? ReadSelection(RgbaImage frame)
    {
        int width = frame.Width, height = frame.Height;
        double s = Math.Min(width / 1920d, height / 1080d);
        var lines = ocr.Read(frame, (int)(1100 * s), (int)(420 * s), (int)(720 * s), (int)(400 * s));
        string text = string.Concat(lines.Select(l => l.Text.Replace(" ", "")));
        if (!text.Contains("已选定策略")) return null;
        var detail = ocr.Read(frame, (int)(width * .75), (int)(height * .36),
            width - (int)(width * .75), (int)(height * .45));
        text += string.Concat(detail.Select(l => l.Text.Replace(" ", "")));
        var matches = names.Where(p => text.Contains(p.Value, StringComparison.Ordinal)).Select(p => p.Key).ToArray();
        return matches.Length == 1 ? matches[0] : null;
    }
}
