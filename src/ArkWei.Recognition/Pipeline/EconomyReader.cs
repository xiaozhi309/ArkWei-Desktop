// SPDX-License-Identifier: Apache-2.0
// Adapted from LBEILC/StrongholdAssistant and bingyunhe/asp-assistant-arknights.
// Modified to read only live round, funds, and preparation cues.
using System.Text.RegularExpressions;
using ArkWei.Recognition.Imaging;
using ArkWei.Recognition.Ocr;

namespace ArkWei.Recognition.Pipeline;

public sealed record EconomyReading(int? Round, int? Funds, bool InPrepPhase, bool Terminal = false);

public sealed partial class EconomyReader(IOcrEngine ocr)
{
    public EconomyReading Read(RgbaImage frame)
    {
        int width = frame.Width, height = frame.Height;
        double scale = Math.Min(width / 1920d, height / 1080d);
        var top = ocr.Read(frame, (int)(width * .32), 0, (int)(width * .25), (int)(height * .09));
        string heading = string.Concat(top.OrderBy(t => t.Box.X).Select(t => t.Text.Replace(" ", "")));
        var roundMatch = RoundText().Match(heading);
        int? round = roundMatch.Success && int.TryParse(roundMatch.Groups[1].Value, out int value) && value is >= 1 and <= 15
            ? value : null;
        if (round is null && top.FirstOrDefault(t => t.Text.Trim() == "回合") is { } label)
        {
            var b = label.Box;
            var roundLine = ocr.Line(frame, b.X + b.Width, b.Y, (int)(55 * scale), b.Height);
            if (int.TryParse(roundLine.Text, out value) && value is >= 1 and <= 15) round = value;
        }

        bool prep = heading.Contains("休整") || heading.Contains("休息");
        if (!prep)
            prep = ocr.Read(frame, width - (int)(300 * scale), (int)(100 * scale),
                (int)(300 * scale), (int)(160 * scale)).Any(t => t.Text.Replace(" ", "").Contains("就绪"));

        var fundsMatch = FundsText().Match(heading);
        int? funds = fundsMatch.Success && int.TryParse(fundsMatch.Groups[1].Value, out int gold) ? gold : null;
        if (funds is null)
        {
            foreach (double zoom in new[] { 1d, 100d / 90 })
            {
                double s = scale * zoom;
                var line = ocr.Line(frame, width - (int)(130 * s), height - (int)(273 * s), (int)(65 * s), (int)(38 * s));
                if (line.Confidence >= .6 && int.TryParse(line.Text, out gold) && gold >= 0)
                {
                    funds = gold;
                    break;
                }
            }
        }
        // A blank/occluded label is not a terminal token. Require positive UI evidence.
        bool terminal = round is null && prep && top.Any(t => t.Confidence >= .75 &&
            Regex.IsMatch(t.Text.Replace(" ", ""), @"回合[：:]?(?:[？?]{2,}|隐秘|终局)"));
        return new(round, funds, prep, terminal);
    }

    [GeneratedRegex(@"回合[：:]?(\d{1,2})")]
    private static partial Regex RoundText();

    [GeneratedRegex(@"(?:资金|金币)[：:]?(\d+)")]
    private static partial Regex FundsText();
}
