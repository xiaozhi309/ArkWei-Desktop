// SPDX-License-Identifier: Apache-2.0
// Avatar geometry and scale adapted from LBEILC/StrongholdAssistant.
// Modified for ArkWei BGRA buffers, offline descriptors and partial observations.
using System.Drawing;
using System.Text.Json;
using ArkWei.Core.Mapping;
using ArkWei.Core.Models;
using ArkWei.Recognition.Imaging;
using ArkWei.Recognition.Ocr;

namespace ArkWei.Recognition.Pipeline;

internal sealed class MatchPageReader(IOcrEngine ocr, string dataDir, OperatorCatalog catalog)
{
    private readonly Dictionary<string,string> bonds = JsonSerializer.Deserialize<Dictionary<string,string>>(
        File.ReadAllText(Path.Combine(dataDir,"covenant_ids.json")))!;
    private readonly Dictionary<string,List<double[]>> templates = [];
    private static readonly HashSet<string> Core = ["yanShip","sargonShip","victoriaShip","kjeragShip",
        "egirShip","siracusaShip","kazimierzShip","ursusShip","iberiaShip","lethaniaShip"];
    private static readonly Dictionary<string,string> Bosses = new()
    {
        ["假想敌胄"]="boss_1", ["假想敌铳"]="boss_2", ["假想敌管"]="boss_3", ["盐风主教"]="boss_4",
        ["阿利斯泰尔"]="boss_6", ["萨米的意志"]="boss_7", ["假想敌械"]="boss_11",
        ["假想敌茧"]="boss_12", ["假想敌鳍"]="boss_13", ["矩兽"]="boss_17"
    };

    public MatchInfo? Read(RgbaImage frame)
    {
        if (frame.Width < 400 || frame.Height < 240) return null;
        var rows = ocr.Recognize(frame);
        var text = string.Concat(rows.Select(t=>t.Text)).Replace(" ","").Replace("：","").Replace(":","");
        if (!(text.Contains("确认本局信息") || text.Contains("本局禁用干员") ||
            (text.Contains("敌方领袖") && (text.Contains("盟约") || text.Contains("特训敌人"))))) return null;
        var labels = rows.Where(t=>t.Box.X < frame.Width*.69).SelectMany(t =>
        {
            var line = t.Text.Replace("伊利亚","伊比利亚").Replace(" ", "");
            return bonds.Where(b => line.Contains(b.Key)).OrderBy(b => line.IndexOf(b.Key, StringComparison.Ordinal))
                .Select(b => (Id:b.Value+"Ship", t.Box));
        }).ToArray();
        var ids = labels.Select(t=>t.Id).Distinct().ToList();
        var full = new List<string>();
        var incomplete = new List<string>();
        if (text.Contains("核心盟约") && text.Contains("附加盟约"))
        {
            // The grey icon means a partial roster, not a ban on every member.
            foreach (var (id, box) in labels.OrderBy(l => l.Box.Y).ThenBy(l => l.Box.X))
            {
                // OCR can group adjacent labels in one wide text box.
                var group = labels.Where(l => l.Box == box).ToArray();
                int index = Array.FindIndex(group, l => l.Id == id);
                double unit = frame.Width / 1920d;
                int green = 0, silver = 0;
                for (int y = -110; y <= -50; y += 3)
                for (int x = -30; x <= 30; x += 3)
                {
                    var p = frame.GetPixel(box.X + box.Width/2 + (int)((x + (index-(group.Length-1)/2d)*129)*unit),
                        box.Y + box.Height/2 + (int)(y*unit));
                    if (p.Green > 135 && p.Green - p.Red > 80 && p.Blue > 80) green++;
                    if (p.Red > 135 && Math.Abs(p.Red-p.Green)<18 && Math.Abs(p.Red-p.Blue)<18) silver++;
                }
                if (green > 80) full.Add(id);
                else if (silver > 25) incomplete.Add(id);
            }
        }
        var slots = new List<BanSlot>();
        double k = Information(frame), scale = Math.Min(frame.Width/1920d,frame.Height/1080d)*k;
        double offset = frame.Width*.5*(1-k);
        var boxes = Locate(frame,scale,offset);
        if (boxes.Count>0 && templates.Count==0) LoadTemplates();
        foreach (var box in boxes)
        {
            var group = labels.Where(t=> t.Box.X < offset+290*scale && t.Box.Y <= box.Y+135*scale)
                .OrderByDescending(t=>t.Box.Y).FirstOrDefault();
            int col = (int)Math.Round((box.X-offset-332*scale)/(136.5*scale));
            int row = (int)Math.Round((box.Y-(group.Id==null ? boxes[0].Y : group.Box.Y-120*scale))/(172*scale));
            if (col is < 0 or >= 7 || row < 0) continue;
            using var crop=frame.Crop(box.X,box.Y,box.Width,box.Height);
            using var small=crop.Resize(32,32);
            var values=new List<byte>();
            for(int y=2;y<31;y++)
            for(int x=2;x<31;x++)
            {
                if ((x>=22 && y<12)||(x<12 && y>=22)) continue;
                var c=small.GetPixel(x,y);
                values.Add(c.Red); values.Add(c.Green); values.Add(c.Blue);
            }
            var vector=Normalize(values.ToArray());
            int tier=ReadTier(frame,box,scale);
            var scores=templates.Where(t=>catalog.FindById(t.Key)?.Tier==tier &&
                    (group.Id == null || GameCatalog.BelongsTo(t.Key,group.Id)))
                .Select(t=>(Id:t.Key, Score:t.Value.Max(v=>Dot(vector,v)))).OrderByDescending(t=>t.Score).Take(2).ToArray();
            var best=scores.FirstOrDefault();
            bool clear=best.Score>=.58 && best.Score-scores.ElementAtOrDefault(1).Score>=.08;
            slots.Add(new(group.Id ?? "unknown",row*7+col,best.Score>=.48 || scores.Length==1 ? best.Id : null,!clear && best.Id!=null && (best.Score>=.48 || scores.Length==1)));
        }
        return new() { FullBonds=full.Distinct().ToList(), IncompleteBonds=incomplete.Distinct().ToList(), CoreBonds=ids.Where(Core.Contains).ToList(), ExtraBonds=ids.Where(id=>!Core.Contains(id)).ToList(),
            Slots=slots.GroupBy(s=>(s.Group,s.Slot)).Select(g=>g.OrderBy(s=>s.Suggested).First()).ToList(), BossId=Bosses.FirstOrDefault(p=>text.Contains(p.Key)).Value,
            Status=slots.Count>0 || text.Contains("本局禁用") ? BanReadStatus.Partial : BanReadStatus.Unread };
    }

    private readonly Dictionary<string,byte[]> previews = [];

    public string? ReadPreviewMap(RgbaImage frame)
    {
        // The right-hand thumbnail is anchored to the right edge. Preview file
        // numbers correspond to raw level codes, not the displayed board IDs.
        static byte[] Signature(RgbaImage image)
        {
            using var small = image.Resize(32,18);
            return small.Pixels.ToArray();
        }
        if (previews.Count == 0)
        {
            var folder = Path.Combine(dataDir,"..","ui","assets","battlefields");
            if (!Directory.Exists(folder))
                folder = Path.Combine(dataDir,"..","..","src","ui","assets","battlefields");
            if (!Directory.Exists(folder)) return null;
            foreach (var file in Directory.EnumerateFiles(folder,"*.webp"))
            {
                using var image = RgbaImage.Load(file);
                previews["m"+Path.GetFileNameWithoutExtension(file)] = Signature(image);
            }
        }
        double unit = Math.Min(frame.Width/1920d,frame.Height/1080d);
        foreach (double scale in new[] { unit, unit*.9, unit/ .9 })
        {
            using var crop = frame.Crop(frame.Width-(int)(531*scale),(int)(180*scale),
                (int)(498*scale),(int)(282*scale));
            var sample = Signature(crop);
            var scores = previews.Select(pair => (pair.Key, Error: pair.Value
                .Select((v,i) => Math.Abs(v-sample[i])).Average())).OrderBy(p=>p.Error).Take(2).ToArray();
            if (scores.Length == 2 && scores[0].Error < 14 && scores[1].Error-scores[0].Error > 2)
                return scores[0].Key;
        }
        return null;
    }

    private void LoadTemplates()
    {
        var path=Path.Combine(dataDir,"ban-avatars.bin");
        if (!File.Exists(path)) return;
        using var stream=File.OpenRead(path);
        using var reader=new BinaryReader(stream);
        while(stream.Position<stream.Length)
        {
            var name=reader.ReadString();
            var values=reader.ReadBytes((29*29-180)*3);
            var id=catalog.FindByName(name)?.Id;
            if (id==null || values.Length!=(29*29-180)*3) continue;
            if (!templates.TryGetValue(id,out var list)) templates[id]=list=[];
            list.Add(Normalize(values));
        }
    }
    private static double[] Normalize(byte[] values)
    {
        double mean=values.Average(v=>(double)v);
        double norm=Math.Max(1,Math.Sqrt(values.Sum(v=>(v-mean)*(v-mean))));
        return values.Select(v=>(v-mean)/norm).ToArray();
    }
    private static double Dot(double[] a,double[] b)
    {
        double sum=0;
        for(int i=0;i<a.Length;i++) sum+=a[i]*b[i];
        return sum;
    }
    private static double Information(RgbaImage pixels)
    {
        double scale = Math.Min(pixels.Width/1920d,pixels.Height/1080d);
        bool Gray(int x, int y)
        {
            var pixel = pixels.GetPixel(x,y);
            int r=pixel.Red,g=pixel.Green,b=pixel.Blue;
            return r is >= 50 and <= 80 && Math.Abs(r - g) < 5 && Math.Abs(r - b) < 5;
        }
        // 标题条中段没有文字。先找其灰底所在行，再取左边缘的中位数，避开纹理和字形。
        // 滚动后的“本局禁用干员”标题条具有相同左边缘。
        var lefts = new List<int>();
        for (int y = (int)(145 * scale); y < (int)(260 * scale); y++)
        {
            int gray = 0;
            for (int x = (int)(pixels.Width * .4); x < (int)(pixels.Width * .5); x += 3)
                if (Gray(x, y)) gray++;
            if (gray <= pixels.Width * .1 / 3 * .85) continue;
            int run = 0;
            for (int x = 0; x < (int)(pixels.Width * .15); x++)
            {
                run = Gray(x, y) ? run + 1 : 0;
                if (run < 20 * scale) continue;
                lefts.Add(x - run + 1);
                break;
            }
        }
        if (lefts.Count == 0) return 1;
        lefts.Sort();
        return Math.Clamp((pixels.Width / 2.0 - lefts[lefts.Count / 2]) / (852 * scale), 1, 100.0 / 90);
    }

    private static List<Rectangle> Locate(RgbaImage bitmap, double scale, double offsetX)
    {
        // 角标红色连通块的外框约 40×40，头像约 117×117；按信息页缩放换算。
        int left = Math.Max(0, (int)(offsetX + 320 * scale));
        int right = Math.Min(bitmap.Width, (int)(offsetX + 1295 * scale));
        // 列表内容随 UI 放大，但底部可视窗口仍在原处裁切；不能把露出上沿的头像当完整格。
        int top = (int)(155 * scale);
        int bottom = (int)(bitmap.Height - 95 * Math.Min(bitmap.Width/1920d,bitmap.Height/1080d));
        if (right<=left || bottom<=top) return [];
        bool IsRed(int x, int y)
        {
            int i = y * bitmap.Width * 4 + x * 4;
            var bytes = bitmap.Pixels;
            return bytes[i + 2] > 70 && bytes[i + 2] > bytes[i + 1] * 1.45 && bytes[i + 2] > bytes[i] * 1.25;
        }
        var red = new bool[bitmap.Width * bitmap.Height];
        for (int y = top; y < bottom; y++)
        for (int x = left; x < right; x++)
        {
            red[y * bitmap.Width + x] = IsRed(x, y);
        }
        var boxes = new List<Rectangle>();
        var queue = new Queue<int>();
        for (int y = top; y < bottom; y++)
        for (int x = left; x < right; x++)
        {
            int index = y * bitmap.Width + x;
            if (!red[index]) continue;
            red[index] = false;
            queue.Enqueue(index);
            int minX = x, maxX = x, minY = y, maxY = y, count = 0;
            while (queue.TryDequeue(out int p))
            {
                int px = p % bitmap.Width, py = p / bitmap.Width;
                minX = Math.Min(minX, px); maxX = Math.Max(maxX, px);
                minY = Math.Min(minY, py); maxY = Math.Max(maxY, py); count++;
                foreach (int next in new[] { p - 1, p + 1, p - bitmap.Width, p + bitmap.Width })
                    if (next >= 0 && next < red.Length && red[next]) { red[next] = false; queue.Enqueue(next); }
            }
            if (count < 180 * scale * scale || maxX - minX < 25 * scale || maxX - minX > 48 * scale
                || maxY - minY < 25 * scale || maxY - minY > 48 * scale) continue;
            int edgeWidth = Math.Max(1, (int)(6 * scale));
            int topEdge = Enumerable.Range(minY, edgeWidth).Max(yy => Enumerable.Range(minX, maxX - minX + 1).Count(xx => IsRed(xx, yy)));
            int rightEdge = Enumerable.Range(maxX - edgeWidth + 1, edgeWidth).Max(xx => Enumerable.Range(minY, maxY - minY + 1).Count(yy => IsRed(xx, yy)));
            if (topEdge < (maxX - minX) * .65 || rightEdge < (maxY - minY) * .65) continue;
            int size = (int)Math.Round(117 * scale);
            var box = new Rectangle(maxX + 1 - size, minY, size, size);
            if (box.Left >= left && box.Top > top && box.Bottom <= bottom) boxes.Add(box);
        }
        if (boxes.Count == 0) return boxes;
        int firstRow = boxes.Min(b => b.Y);
        // 同一行的红色角标可能相差一个像素，先归到几何行，再按列排序。
        return boxes.OrderBy(b => Math.Round((b.Y - firstRow) / (172 * scale))).ThenBy(b => b.X).ToList();
    }

    private static int ReadTier(RgbaImage bitmap, Rectangle box, double scale)
    {
        // 独立读取等阶角标以约束候选；头像相似度仍遮掉角标，避免拿角标本身当头像。
        var counts = new int[7];
        for (int y = box.Bottom - (int)(34 * scale); y < box.Bottom; y++)
        for (int x = box.Left; x < box.Left + (int)(32 * scale); x++)
        {
            var pixel = bitmap.GetPixel(x,y);
            var c = Color.FromArgb(pixel.Red,pixel.Green,pixel.Blue);
            if (c.GetSaturation() < .45 || c.GetBrightness() < .3) continue;
            float hue = c.GetHue();
            int tier = hue is >= 15 and < 40 ? 6 : hue is >= 40 and < 65 ? 5 : hue is >= 175 and < 200 ? 4 : hue is >= 125 and < 175 ? 3 : 0;
            counts[tier]++;
        }
        int best = Enumerable.Range(3, 4).MaxBy(t => counts[t]);
        if (counts[best] > 40 * scale * scale) return best;
        int white = 0;
        for (int y = box.Bottom - (int)(24 * scale); y < box.Bottom - (int)(5 * scale); y++)
        for (int x = box.Left + (int)(5 * scale); x < box.Left + (int)(25 * scale); x++)
        {
            var pixel = bitmap.GetPixel(x,y);
            var c = Color.FromArgb(pixel.Red,pixel.Green,pixel.Blue);
            if (Math.Min(c.R, Math.Min(c.G, c.B)) > 200) white++;
        }
        return white > 35 * scale * scale ? 2 : 1;
    }

}
