// SPDX-License-Identifier: Apache-2.0
// Adapted from LBEILC/StrongholdAssistant and bingyunhe/asp-assistant-arknights.
// Modified for ArkWei IDs and cross-platform image processing.
using ArkWei.Recognition.Imaging;
using ArkWei.Recognition.Ocr;
using System.Text.Json;


namespace ArkWei.Recognition.Pipeline;

/// <summary>读取详情下方实际显示的装备条目；截断或名称不明确时整条弃用。</summary>
public sealed class FieldEquipmentReader
{
    private readonly IOcrEngine _ocr;
    private sealed record Description(string EffectDescription);
    private sealed record Equipment(string Name, Description Normal, Description Elite);
    private readonly Dictionary<string, Equipment> _equipment;

    public FieldEquipmentReader(string directory, IOcrEngine ocr)
    {
        _ocr = ocr;
        using var json = JsonDocument.Parse(File.ReadAllText(Path.Combine(directory, "equipment.json")));
        _equipment = json.RootElement.GetProperty("equipment").Deserialize<Equipment[]>(global::ArkWei.Core.Models.ArkWeiJson.Options)!
            .ToDictionary(e => e.Name);
    }

    public FieldEquipment[]? Read(RgbaImage bitmap, string operatorName)
    {
        double scale = Math.Min(bitmap.Width / 1920d, bitmap.Height / 1080d);
        if (bitmap.Height < 1080 * scale - 2) return null;
        var standard = ReadAtScale(bitmap, operatorName, scale);
        if (standard is { Length: > 0 }) return standard;
        var large = ReadAtScale(bitmap, operatorName, scale * 100 / 90);
        return large is { Length: > 0 } ? large : standard;
    }

    private FieldEquipment[]? ReadAtScale(RgbaImage bitmap, string operatorName, double scale)
    {
        int limit = Math.Min(1078, (int)(bitmap.Height/scale)-1);
        var rows = new List<int>();
        bool White(int x, int y)
        {
            var c = bitmap.GetPixel((int)(x * scale), (int)(y * scale));
            return c.Red > 165 && c.Green > 165 && c.Blue > 165;
        }
        // 图标白边宽约90像素。位置随条目描述高度排列，不假定六个固定槽位。
        for (int y = 700; y < limit; y++)
        {
            bool edge = Enumerable.Range(30, 14).Any(x => White(x, y));
            if (!edge) continue;
            int start = y;
            while (y < limit && Enumerable.Range(30, 14).Any(x => White(x, y))) y++;
            if (y - start < 55) continue;
            if (y >= limit-3 || y - start > 100) return null;
            if (!Enumerable.Range(117, 18).Any(x => White(x, start + 40))) return null;
            rows.Add(start);
        }
        if (rows.Count > (operatorName.Contains("暴躁铁皮") ? 6 : 2)) return null;
        // TODO(design): 录屏中的铁皮装备列表会超出屏幕，需补充完整六栏的实际入口样本。
        // 未能证明列表完整之前，不把可见的前两件写成全部装备。
        if (operatorName.Contains("暴躁铁皮") && rows.Count > 0) return null;
        var equipment = new List<FieldEquipment>();
        for (int i = 0; i < rows.Count; i++)
        {
            int y = rows[i];
            int left = (int)(140 * scale), labelTop = (int)((y - 4) * scale), labelWidth = (int)(450 * scale);
            int labelHeight = (int)(31 * scale);
            var labels = _ocr.Read(bitmap, left, labelTop, labelWidth, labelHeight)
                .Select(line => Normalize(line.Text)).ToArray();
            if (labels.Length == 0)
                labels = [Normalize(_ocr.Line(bitmap, left, labelTop, labelWidth, labelHeight).Text)];
            var ranked = _equipment.Keys.Select(name => (Name: name, Score: labels.Max(label => Similarity(label, Normalize(name)))))
                .OrderByDescending(m => m.Score).Take(2).ToArray();
            if (ranked[0].Score < .72 || ranked[0].Score - ranked[1].Score < .12) continue;
            int bottom = Math.Min(y + 140, i + 1 < rows.Count ? rows[i + 1] - 4 : limit-3);
            var description = _ocr.Read(bitmap, (int)(140 * scale), (int)((y + 25) * scale),
                (int)(450 * scale), (int)((bottom - y - 25) * scale));
            string text = string.Concat(description.OrderBy(t => t.Box.Y).ThenBy(t => t.Box.X).Select(t => t.Text));
            var item = _equipment[ranked[0].Name];
            bool? advanced = CompareQuality(text, item.Normal.EffectDescription, item.Elite.EffectDescription);
            equipment.Add(new(item.Name, advanced is true ? "advanced" : advanced is false ? "base" : null,
                advanced is { } known ? GameCatalog.EquipmentId(item.Name, known) : null));
        }
        return equipment.ToArray();
    }

    public static bool? CompareQuality(string text, string normal, string elite)
    {
        // 仅保留文字和数字，忽略空白、标点；同分或相似度不足时不猜品质。
        text = Normalize(text);
        if (text.Length == 0) return null;
        double normalScore = Similarity(text, Normalize(normal)), eliteScore = Similarity(text, Normalize(elite));
        if (Math.Max(normalScore, eliteScore) < .8 || normalScore == eliteScore) return null;
        return eliteScore > normalScore;
    }
    private static string Normalize(string value) => string.Concat(value.Where(char.IsLetterOrDigit));

    private static double Similarity(string a, string b)
    {
        var row = Enumerable.Range(0, b.Length + 1).ToArray();
        for (int i = 1; i <= a.Length; i++)
        {
            int diagonal = row[0]; row[0] = i;
            for (int j = 1; j <= b.Length; j++)
            {
                int previous = row[j];
                row[j] = Math.Min(Math.Min(row[j] + 1, row[j - 1] + 1), diagonal + (a[i - 1] == b[j - 1] ? 0 : 1));
                diagonal = previous;
            }
        }
        return 1d - (double)row[b.Length] / Math.Max(a.Length, b.Length);
    }
}

public sealed record FieldEquipment(string Name, string? Quality, string? Id);
