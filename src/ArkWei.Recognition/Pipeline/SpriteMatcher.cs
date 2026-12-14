// SPDX-License-Identifier: Apache-2.0
// Adapted from LBEILC/StrongholdAssistant and bingyunhe/asp-assistant-arknights.
// Implements StrongholdAssistant's physical-scale masked CCoeffNormed + color-diff matching,
// foreground occlusion masking, and model-region masking using portable BGRA images.
using System.IO.Compression;
using System.Text;
using ArkWei.Core.Mapping;
using ArkWei.Recognition.Imaging;

namespace ArkWei.Recognition.Pipeline;

public sealed record SpriteCellGeometry(double CellWidth, double FootX, double FootY, double BadgeFootX, double BadgeFootY);

public sealed record SpritePatch(
    RgbaImage ModelCrop,
    RgbaImage TemplateCrop,
    int OffsetX,
    int OffsetY,
    bool Bench,
    SpriteCellGeometry Geometry) : IDisposable
{
    public void Dispose()
    {
        ModelCrop.Dispose();
        TemplateCrop.Dispose();
    }
}

public sealed record OcclusionResult(byte[]? Mask, int Width, int Height, double Ratio);

public sealed class SpriteMatcher
{
    public const double AutoFillGap = 0.04592923876191826;
    private static readonly int[] PhysicalSizes = [97, 100, 103];
    private static readonly int[] LegacySizes = [104, 120, 136, 152, 168];

    private sealed class Template(string name, string skinId, int tier, int size, int width, int height,
        byte[] colorBgr, byte[] mask, double? originX, double? originY)
    {
        public string Name { get; } = name;
        public string SkinId { get; } = skinId;
        public int Tier { get; } = tier;
        public int Size { get; } = size;
        public int Width { get; } = width;
        public int Height { get; } = height;
        public byte[] ColorBgr { get; } = colorBgr;
        public byte[] Mask { get; } = mask;
        public double? OriginX { get; } = originX;
        public double? OriginY { get; } = originY;
        public SearchTemplate? Search { get; set; }
    }

    private sealed class TemplateGroup(Template[] originals)
    {
        public Template[] Originals { get; } = originals;
        public List<Template> Scaled { get; } = [];
        public double? Unit { get; set; }
    }

    private readonly double resolution;
    private readonly bool hasOrigins;
    private readonly double pixelsPerUnit;
    private readonly List<Template> source = [];
    private readonly Dictionary<string, TemplateGroup> byName;

    public bool UsesPhysicalScale => pixelsPerUnit > 0;

    public SpriteMatcher(string packagePath)
    {
        using var file = File.OpenRead(packagePath);
        using var gzip = new GZipStream(file, CompressionMode.Decompress);
        using var reader = new BinaryReader(gzip, Encoding.UTF8);
        string version = Encoding.ASCII.GetString(reader.ReadBytes(8));
        if (version is not ("SPRT0001" or "SPRT0002" or "SPRT0003" or "SPRT0004"))
            throw new InvalidDataException("不支持的小人模板包格式。");
        hasOrigins = version is "SPRT0003" or "SPRT0004";
        resolution = version == "SPRT0001" ? .5 : reader.ReadUInt16() / 120d;
        if (resolution is not (.5 or 1))
            throw new InvalidDataException("小人模板分辨率无效。");
        if (version == "SPRT0004")
        {
            pixelsPerUnit = reader.ReadSingle();
            if (!double.IsFinite(pixelsPerUnit) || pixelsPerUnit <= 0)
                throw new InvalidDataException("小人模板骨骼单位比例无效。");
        }

        int count = reader.ReadInt32();
        if (count is < 1 or > 100_000) throw new InvalidDataException("小人模板数量无效。");

        for (int i = 0; i < count; i++)
        {
            string name = OperatorAliasMapper.NormalizeName(Encoding.UTF8.GetString(reader.ReadBytes(reader.ReadUInt16())));
            string skinId = version != "SPRT0001" ? Encoding.UTF8.GetString(reader.ReadBytes(reader.ReadUInt16())) : "default";
            int tier = reader.ReadUInt16(), width = reader.ReadUInt16(), height = reader.ReadUInt16();
            if (width is < 1 or > 1024 || height is < 1 or > 1024)
                throw new InvalidDataException("小人模板尺寸无效。");
            double? originX = null, originY = null;
            if (hasOrigins)
            {
                originX = reader.ReadSingle();
                originY = reader.ReadSingle();
                if (!double.IsFinite(originX.Value) || !double.IsFinite(originY.Value))
                    throw new InvalidDataException("小人模板原点无效。");
            }

            var bgr = new byte[width * height * 3];
            var mask = new byte[width * height];
            gzip.ReadExactly(bgr);
            gzip.ReadExactly(mask);
            source.Add(new(name, skinId, tier, 0, width, height, bgr, mask, originX, originY));
        }

        byName = source.GroupBy(t => t.Name, StringComparer.Ordinal)
            .ToDictionary(g => g.Key, g => new TemplateGroup(g.ToArray()), StringComparer.Ordinal);
    }

    /// <summary>按 StrongholdAssistant 逻辑构建前景遮挡掩码。</summary>
    public OcclusionResult BuildOcclusion(SpritePatch target,
        IEnumerable<(string? OperatorName, int Tier, SpritePatch Patch)> foreground)
    {
        int width = target.TemplateCrop.Width, height = target.TemplateCrop.Height;
        if (!UsesPhysicalScale || target.Bench)
            return new(null, width, height, 0);

        var g = target.Geometry;
        var blocked = new byte[width * height];
        double left = Math.Round(g.BadgeFootX) - 90 - target.OffsetX;
        double top = Math.Round(g.BadgeFootY) - 156 - target.OffsetY;
        bool any = false;

        foreach (var (operatorName, tier, patch) in foreground)
        {
            var f = patch.Geometry;
            if (patch.Bench || f.BadgeFootY <= g.BadgeFootY + .25 * g.CellWidth) continue;
            double footX = f.BadgeFootX + f.CellWidth * .061382994597481755 - left;
            double footY = f.BadgeFootY + f.CellWidth * .1774000064377288 - top;
            if (Math.Abs(f.BadgeFootX - g.BadgeFootX) > 2 * (g.CellWidth + f.CellWidth)
                || footY - 2 * f.CellWidth > height) continue;

            if (string.IsNullOrEmpty(operatorName))
            {
                FillEllipse(blocked, width, height, footX, footY - .65 * f.CellWidth, .3 * f.CellWidth, .65 * f.CellWidth);
                any = true;
                continue;
            }

            string normalized = OperatorAliasMapper.NormalizeName(operatorName);
            if (!byName.TryGetValue(normalized, out var group)) continue;
            lock (group)
            {
                foreach (var template in GetScaledTemplates(group, f.CellWidth * .00271))
                {
                    if (template.Size != 100 || template.Tier != tier || template.OriginX is not { } ox || template.OriginY is not { } oy)
                        continue;
                    int dstW = Math.Max(1, (int)Math.Round(template.Width / resolution));
                    int dstH = Math.Max(1, (int)Math.Round(template.Height / resolution));
                    int rx = (int)Math.Round(footX - ox / resolution);
                    int ry = (int)Math.Round(footY - oy / resolution);
                    int x0 = Math.Max(0, rx), y0 = Math.Max(0, ry);
                    int x1 = Math.Min(width, rx + dstW), y1 = Math.Min(height, ry + dstH);
                    if (x1 <= x0 || y1 <= y0) continue;
                    for (int y = y0; y < y1; y++)
                    {
                        int sy = Math.Min(template.Height - 1, (int)((y - ry + .5) * template.Height / dstH));
                        int rowOffset = y * width;
                        int srcRow = sy * template.Width;
                        for (int x = x0; x < x1; x++)
                        {
                            int sx = Math.Min(template.Width - 1, (int)((x - rx + .5) * template.Width / dstW));
                            if (template.Mask[srcRow + sx] != 0)
                            {
                                blocked[rowOffset + x] = 255;
                                any = true;
                            }
                        }
                    }
                }
            }
        }

        if (!any) return new(null, width, height, 0);
        int cx0 = Math.Clamp(50 + target.OffsetX, 0, width);
        int cy0 = Math.Clamp(40 + target.OffsetY, 0, height);
        int cx1 = Math.Clamp(cx0 + 80, 0, width);
        int cy1 = Math.Clamp(cy0 + 136, 0, height);
        int blockedCenter = 0;
        for (int y = cy0; y < cy1; y++)
            for (int x = cx0; x < cx1; x++)
                if (blocked[y * width + x] != 0) blockedCenter++;
        return new(blocked, width, height, blockedCenter / (80d * 136));
    }

    /// <summary>按 StrongholdAssistant ModelRegion 逻辑生成带背景/前景均值遮罩的 180×204 模型输入图。</summary>
    public RgbaImage PrepareModelCrop(SpritePatch target, int tier, IReadOnlyCollection<string> candidates, OcclusionResult? occlusion = null)
    {
        var crop = target.ModelCrop;
        int w = crop.Width, h = crop.Height;
        if (!UsesPhysicalScale) return crop.Crop(0, 0, w, h);

        var candidateSet = candidates.Select(OperatorAliasMapper.NormalizeName).ToHashSet(StringComparer.Ordinal);
        double maxOriginY = 0, maxBelowOrigin = 0;
        foreach (var t in source)
        {
            if (t.Tier != tier || !candidateSet.Contains(t.Name) || t.OriginY is not { } oy) continue;
            if (oy > maxOriginY) maxOriginY = oy;
            double below = t.Height - oy;
            if (below > maxBelowOrigin) maxBelowOrigin = below;
        }
        if (maxOriginY <= 0 && maxBelowOrigin <= 0) return crop.Crop(0, 0, w, h);

        var g = target.Geometry;
        double scale = g.CellWidth * .00271 / pixelsPerUnit;
        double x = 90 + g.CellWidth * (target.Bench ? .05017159418908035 : .061382994597481755);
        double y = (target.Bench ? 180 : 156) + g.CellWidth * (target.Bench ? .03892515182781064 : .1774000064377288);
        double margin = .08 * g.CellWidth + 3;
        int rx0 = Math.Clamp((int)Math.Floor(x - .58 * g.CellWidth), 0, w);
        int ry0 = Math.Clamp((int)Math.Floor(y - maxOriginY * scale - margin), 0, h);
        int rx1 = Math.Clamp((int)Math.Ceiling(x + .58 * g.CellWidth), 0, w);
        int ry1 = Math.Clamp((int)Math.Ceiling(y + maxBelowOrigin * scale + margin), 0, h);

        var blocked = new bool[w * h];
        Array.Fill(blocked, true);
        for (int py = ry0; py < ry1; py++)
            for (int px = rx0; px < rx1; px++)
                blocked[py * w + px] = false;

        if (occlusion?.Mask is { } occMask)
        {
            int ox = target.OffsetX, oy = target.OffsetY, occW = occlusion.Width, occH = occlusion.Height;
            for (int py = 0; py < h; py++)
            {
                int sy = py + oy;
                if ((uint)sy >= occH) continue;
                for (int px = 0; px < w; px++)
                {
                    int sx = px + ox;
                    if ((uint)sx < occW && occMask[sy * occW + sx] != 0)
                        blocked[py * w + px] = true;
                }
            }
        }

        var srcPixels = crop.Pixels;
        long sumB = 0, sumG = 0, sumR = 0, visibleCount = 0;
        for (int i = 0; i < blocked.Length; i++)
        {
            if (blocked[i]) continue;
            int p = i * 4;
            sumB += srcPixels[p];
            sumG += srcPixels[p + 1];
            sumR += srcPixels[p + 2];
            visibleCount++;
        }
        if (visibleCount == 0) return crop.Crop(0, 0, w, h);

        byte meanB = (byte)Math.Round((double)sumB / visibleCount);
        byte meanG = (byte)Math.Round((double)sumG / visibleCount);
        byte meanR = (byte)Math.Round((double)sumR / visibleCount);
        var output = srcPixels.ToArray();
        for (int i = 0; i < blocked.Length; i++)
        {
            if (!blocked[i]) continue;
            int p = i * 4;
            output[p] = meanB;
            output[p + 1] = meanG;
            output[p + 2] = meanR;
            output[p + 3] = 255;
        }
        return RgbaImage.FromBgra(w, h, output);
    }

    /// <summary>按 StrongholdAssistant 脚点与格宽进行精确模板匹配（CCoeffNormed + 颜色差）。</summary>
    public SpriteMatch MatchAtFoot(SpritePatch patch, int tier, IReadOnlyCollection<string> candidates,
        OcclusionResult? occlusion = null, int searchRadius = 3)
    {
        var g = patch.Geometry;
        double dx = g.CellWidth * (patch.Bench ? .05017159418908035 : .061382994597481755);
        double dy = g.CellWidth * (patch.Bench ? .03892515182781064 : .1774000064377288);
        int anchorX = (int)Math.Round(90 + g.BadgeFootX + dx - Math.Round(g.BadgeFootX)) + patch.OffsetX;
        int anchorY = (int)Math.Round((patch.Bench ? 180 : 156) + g.BadgeFootY + dy - Math.Round(g.BadgeFootY)) + patch.OffsetY;
        return MatchCropCore(patch.TemplateCrop, patch.Bench, tier, candidates, anchorX, anchorY,
            g.CellWidth * .00271, occlusion, searchRadius);
    }

    /// <summary>完整融合识别（模型短名单 + 模板精排 + 0.90/0.10 融合），与 StrongholdAssistant 一致。</summary>
    public SpriteCandidate[] Identify(SpritePatch patch, int tier, string[] tierCandidates,
        SpriteModelMatcher model, OcclusionResult? occlusion, out bool autoConfirmed)
    {
        autoConfirmed = false;
        if (tierCandidates.Length == 0) return [];
        using var modelInput = PrepareModelCrop(patch, tier, tierCandidates, occlusion);
        var logits = model.Predict(modelInput);
        double occRatio = occlusion?.Ratio ?? 0;

        if (tierCandidates.Length > 1 && occRatio < .2)
        {
            var quick = model.TemplateCandidates(logits, tierCandidates, 1);
            if (quick.Length > 0 && model.Confident(logits, tierCandidates, quick[0]))
            {
                var verified = MatchAtFoot(patch, tier, quick, occlusion).Candidates;
                if (verified.Count > 0 && verified[0].Name == quick[0] && verified[0].Score >= .4
                    && (verified.Count == 1 || verified[0].Score - verified[1].Score >= AutoFillGap))
                {
                    autoConfirmed = true;
                    return model.Fuse(logits, verified);
                }
            }
        }

        string[] shortlist = occRatio < .2 ? model.TemplateCandidates(logits, tierCandidates, 4) : tierCandidates;
        var templateMatch = MatchAtFoot(patch, tier, shortlist, occlusion);
        if (templateMatch.Candidates.Count == 0) return [];
        var fused = model.Fuse(logits, templateMatch.Candidates);
        if (fused.Length == 1)
        {
            autoConfirmed = fused[0].Score >= .55;
        }
        else if (fused.Length > 1)
        {
            double gap = model.StronglySupports(logits, templateMatch.Candidates, fused[0].Name)
                ? AutoFillGap : SpriteModelMatcher.AutoFillGap;
            autoConfirmed = fused[0].Score - fused[1].Score >= gap;
        }
        return fused;
    }

    /// <summary>兼容简化入口：在无外部几何信息时使用默认 180×204 裁块匹配。</summary>
    public IReadOnlyList<SpriteCandidate> Match(RgbaImage crop, int tier, bool bench, double cellWidth,
        SpriteModelMatcher model)
    {
        var geometry = new SpriteCellGeometry(cellWidth, 90, bench ? 180 : 156, 90, bench ? 180 : 156);
        using var copy1 = crop.Crop(0, 0, crop.Width, crop.Height);
        using var copy2 = crop.Crop(0, 0, crop.Width, crop.Height);
        using var patch = new SpritePatch(copy1, copy2, 0, 0, bench, geometry);
        var eligible = byName.Where(p => p.Value.Originals.Any(t => t.Tier == tier)).Select(p => p.Key).ToArray();
        return Identify(patch, tier, eligible, model, null, out _);
    }

    private SpriteMatch MatchCropCore(RgbaImage crop, bool bench, int tier, IReadOnlyCollection<string> candidates,
        int anchorX, int anchorY, double screenPixelsPerUnit, OcclusionResult? occlusion, int searchRadius)
    {
        int halfW = Math.Max(1, (int)(crop.Width * resolution));
        int halfH = Math.Max(1, (int)(crop.Height * resolution));
        using var half = crop.Width == halfW && crop.Height == halfH ? null : crop.Resize(halfW, halfH);
        var searchBitmap = half ?? crop;
        int bottom = (int)(anchorY * resolution);
        int radius = (int)((UsesPhysicalScale ? searchRadius : 16) * resolution);

        byte[]? dilatedBlocked = null;
        if (occlusion?.Mask is { } occMask)
        {
            var resizedMask = ResizeMaskNearest(occMask, occlusion.Width, occlusion.Height, halfW, halfH);
            dilatedBlocked = DilateMask(resizedMask, halfW, halfH, radius * 2);
        }

        var searchImage = new SearchImage(searchBitmap);
        var work = candidates.Select(OperatorAliasMapper.NormalizeName).Distinct(StringComparer.Ordinal).ToArray();
        var ranked = new SpriteCandidate?[work.Length];

        Parallel.For(0, work.Length, new ParallelOptions { MaxDegreeOfParallelism = 4 }, index =>
        {
            string name = work[index];
            if (!byName.TryGetValue(name, out var group)) return;
            lock (group)
            {
                var templates = GetScaledTemplates(group, screenPixelsPerUnit);
                double best = -2;
                foreach (var template in templates)
                {
                    if (template.Tier != tier || (!UsesPhysicalScale && (bench ? template.Size == 104 : template.Size == 168)))
                        continue;
                    int w = template.Width, h = template.Height;
                    int center = (int)Math.Round(anchorX * resolution - (template.OriginX ?? w / 2d));
                    int top = template.OriginY is { } oy ? (int)Math.Round(anchorY * resolution - oy) : bottom - h;
                    int x0 = Math.Max(0, center - radius), x1 = Math.Min(halfW, center + radius + w);
                    int y0 = Math.Max(0, top - radius), y1 = Math.Min(halfH, top + radius + h);
                    if (x1 - x0 < w || y1 - y0 < h) continue;

                    SearchTemplate? shape;
                    if (dilatedBlocked is null)
                    {
                        shape = template.Search ??= new SearchTemplate(template.ColorBgr, template.Mask, w, h);
                        if (shape.Count < 16) continue;
                    }
                    else
                    {
                        var visible = new byte[w * h];
                        int visibleCount = 0;
                        for (int py = 0; py < h; py++)
                        {
                            int occRow = (y0 + py) * halfW + x0;
                            int srcRow = py * w;
                            for (int px = 0; px < w; px++)
                            {
                                if (template.Mask[srcRow + px] != 0 && dilatedBlocked[occRow + px] == 0)
                                {
                                    visible[srcRow + px] = 255;
                                    visibleCount++;
                                }
                            }
                        }
                        if (visibleCount < 16) continue;
                        var baseShape = template.Search ??= new SearchTemplate(template.ColorBgr, template.Mask, w, h);
                        shape = visibleCount == baseShape.Count ? baseShape : new SearchTemplate(template.ColorBgr, visible, w, h);
                    }

                    var (bestX, bestY, corr) = shape.Best(searchImage, x0, y0, x1 - x0 - w + 1, y1 - y0 - h + 1);
                    double absDiff = shape.MeanAbsDiff(searchImage, x0 + bestX, y0 + bestY);
                    double score = .75 * corr + .25 * (1 - absDiff / 255d);
                    if (score > best) best = score;
                }
                if (best > -2) ranked[index] = new(name, best);
            }
        });

        var sorted = ranked.OfType<SpriteCandidate>()
            .OrderByDescending(r => r.Score).ThenBy(r => r.Name, StringComparer.Ordinal).ToArray();
        return new(sorted, sorted.Length > 1 ? sorted[0].Score - sorted[1].Score : null);
    }

    private List<Template> GetScaledTemplates(TemplateGroup group, double screenPixelsPerUnit)
    {
        var result = group.Scaled;
        if (result.Count != 0 && group.Unit == screenPixelsPerUnit) return result;
        int index = 0;
        foreach (var orig in group.Originals)
        {
            int w = orig.Width, h = orig.Height;
            for (int flip = 0; flip <= 1; flip++)
            {
                foreach (int size in UsesPhysicalScale ? PhysicalSizes : LegacySizes)
                {
                    double scale = UsesPhysicalScale
                        ? screenPixelsPerUnit * resolution / pixelsPerUnit * size / 100d
                        : size * resolution / Math.Max(w, h);
                    int targetW = Math.Max(1, (int)Math.Round(w * scale));
                    int targetH = Math.Max(1, (int)Math.Round(h * scale));
                    int slot = index++;
                    if (slot < result.Count && result[slot].Width == targetW && result[slot].Height == targetH)
                        continue;

                    var scaledBgr = ResizeBgrBilinear(orig.ColorBgr, w, h, targetW, targetH, flip == 1);
                    var scaledMask = ResizeMaskNearest(orig.Mask, w, h, targetW, targetH, flip == 1);
                    double? ox = orig.OriginX is { } px ? (flip == 1 ? w - px : px) * targetW / w : null;
                    double? oy = orig.OriginY is { } py ? py * targetH / h : null;
                    var scaled = new Template(orig.Name, orig.SkinId, orig.Tier, size, targetW, targetH, scaledBgr, scaledMask, ox, oy);
                    if (slot == result.Count) result.Add(scaled);
                    else result[slot] = scaled;
                }
            }
        }
        group.Unit = screenPixelsPerUnit;
        return result;
    }

    private static byte[] ResizeBgrBilinear(byte[] src, int sw, int sh, int dw, int dh, bool flipX)
    {
        var dst = new byte[dw * dh * 3];
        double scaleX = (double)sw / dw;
        double scaleY = (double)sh / dh;
        for (int y = 0; y < dh; y++)
        {
            double fy = (y + .5) * scaleY - .5;
            int y0 = Math.Clamp((int)Math.Floor(fy), 0, sh - 1);
            int y1 = Math.Min(y0 + 1, sh - 1);
            double wy = Math.Clamp(fy - y0, 0, 1);
            int row0 = y0 * sw, row1 = y1 * sw;
            int dstRow = y * dw * 3;
            for (int x = 0; x < dw; x++)
            {
                double sx = (x + .5) * scaleX - .5;
                if (flipX) sx = sw - 1 - sx;
                int x0 = Math.Clamp((int)Math.Floor(sx), 0, sw - 1);
                int x1 = Math.Min(x0 + 1, sw - 1);
                double wx = Math.Clamp(sx - x0, 0, 1);

                int p00 = (row0 + x0) * 3, p10 = (row0 + x1) * 3;
                int p01 = (row1 + x0) * 3, p11 = (row1 + x1) * 3;
                int o = dstRow + x * 3;
                for (int c = 0; c < 3; c++)
                {
                    double top = src[p00 + c] + (src[p10 + c] - src[p00 + c]) * wx;
                    double bot = src[p01 + c] + (src[p11 + c] - src[p01 + c]) * wx;
                    dst[o + c] = (byte)Math.Clamp((int)Math.Round(top + (bot - top) * wy), 0, 255);
                }
            }
        }
        return dst;
    }

    private static byte[] ResizeMaskNearest(byte[] src, int sw, int sh, int dw, int dh, bool flipX = false)
    {
        var dst = new byte[dw * dh];
        for (int y = 0; y < dh; y++)
        {
            int sy = Math.Min(sh - 1, (int)((y + .5) * sh / dh));
            int srcRow = sy * sw, dstRow = y * dw;
            for (int x = 0; x < dw; x++)
            {
                int sx = Math.Min(sw - 1, (int)((x + .5) * sw / dw));
                if (flipX) sx = sw - 1 - sx;
                dst[dstRow + x] = src[srcRow + sx];
            }
        }
        return dst;
    }

    private static byte[] DilateMask(byte[] mask, int w, int h, int radius)
    {
        if (radius <= 0) return mask;
        var horiz = new byte[w * h];
        for (int y = 0; y < h; y++)
        {
            int row = y * w;
            int count = 0;
            for (int x = 0; x <= Math.Min(radius, w - 1); x++) if (mask[row + x] != 0) count++;
            for (int x = 0; x < w; x++)
            {
                if (count > 0) horiz[row + x] = 255;
                int remove = x - radius;
                if (remove >= 0 && mask[row + remove] != 0) count--;
                int add = x + radius + 1;
                if (add < w && mask[row + add] != 0) count++;
            }
        }
        var output = new byte[w * h];
        for (int x = 0; x < w; x++)
        {
            int count = 0;
            for (int y = 0; y <= Math.Min(radius, h - 1); y++) if (horiz[y * w + x] != 0) count++;
            for (int y = 0; y < h; y++)
            {
                if (count > 0) output[y * w + x] = 255;
                int remove = y - radius;
                if (remove >= 0 && horiz[remove * w + x] != 0) count--;
                int add = y + radius + 1;
                if (add < h && horiz[add * w + x] != 0) count++;
            }
        }
        return output;
    }

    private static void FillEllipse(byte[] mask, int width, int height, double cx, double cy, double rx, double ry)
    {
        if (rx <= 0 || ry <= 0) return;
        int x0 = Math.Max(0, (int)Math.Floor(cx - rx));
        int x1 = Math.Min(width - 1, (int)Math.Ceiling(cx + rx));
        int y0 = Math.Max(0, (int)Math.Floor(cy - ry));
        int y1 = Math.Min(height - 1, (int)Math.Ceiling(cy + ry));
        double invRx2 = 1 / (rx * rx), invRy2 = 1 / (ry * ry);
        for (int y = y0; y <= y1; y++)
        {
            double dy = y - cy;
            double dy2 = dy * dy * invRy2;
            int row = y * width;
            for (int x = x0; x <= x1; x++)
            {
                double dx = x - cx;
                if (dx * dx * invRx2 + dy2 <= 1) mask[row + x] = 255;
            }
        }
    }

    private sealed class SearchImage
    {
        public readonly int Width;
        public readonly byte[] RawBgr;
        public readonly short[] Centered;
        public readonly int[] PrefixB;
        public readonly int[] PrefixG;
        public readonly int[] PrefixR;
        public readonly long[] PrefixSq;

        public SearchImage(RgbaImage image)
        {
            Width = image.Width;
            int height = image.Height;
            var pixels = image.Pixels;
            RawBgr = new byte[Width * height * 3];
            Centered = new short[Width * height * 3];
            int stride = Width + 1;
            PrefixB = new int[stride * height];
            PrefixG = new int[stride * height];
            PrefixR = new int[stride * height];
            PrefixSq = new long[stride * height];
            for (int y = 0; y < height; y++)
            {
                int sb = 0, sg = 0, sr = 0;
                long ssq = 0;
                int pRow = y * stride;
                for (int x = 0; x < Width; x++)
                {
                    int src = (y * Width + x) * 4;
                    int dst = (y * Width + x) * 3;
                    byte b0 = pixels[src], g0 = pixels[src + 1], r0 = pixels[src + 2];
                    RawBgr[dst] = b0; RawBgr[dst + 1] = g0; RawBgr[dst + 2] = r0;
                    int b = Centered[dst] = (short)(b0 - 128);
                    int g = Centered[dst + 1] = (short)(g0 - 128);
                    int r = Centered[dst + 2] = (short)(r0 - 128);
                    sb += b; sg += g; sr += r;
                    ssq += b * b + g * g + r * r;
                    PrefixB[pRow + x + 1] = sb;
                    PrefixG[pRow + x + 1] = sg;
                    PrefixR[pRow + x + 1] = sr;
                    PrefixSq[pRow + x + 1] = ssq;
                }
            }
        }
    }

    private sealed class SearchTemplate
    {
        private readonly record struct Run(int X, int Y, int Width, int Offset);
        private readonly Run[] runs;
        private readonly short[] centered;
        private readonly byte[] rawBgr;
        private readonly double meanB, meanG, meanR, variance;
        public int Count { get; }

        public SearchTemplate(byte[] colorBgr, byte[] mask, int w, int h)
        {
            var runList = new List<Run>();
            var centeredList = new List<short>();
            var rawList = new List<byte>();
            long b = 0, g = 0, r = 0;
            double squares = 0;
            for (int y = 0; y < h; y++)
            {
                int x = 0;
                while (x < w)
                {
                    if (mask[y * w + x] == 0) { x++; continue; }
                    int start = x, offset = centeredList.Count;
                    while (x < w && mask[y * w + x] != 0)
                    {
                        int i = (y * w + x++) * 3;
                        byte rb = colorBgr[i], rg = colorBgr[i + 1], rr = colorBgr[i + 2];
                        rawList.Add(rb); rawList.Add(rg); rawList.Add(rr);
                        int cb = rb - 128, cg = rg - 128, cr = rr - 128;
                        centeredList.Add((short)cb); centeredList.Add((short)cg); centeredList.Add((short)cr);
                        b += cb; g += cg; r += cr;
                        squares += cb * cb + cg * cg + cr * cr;
                    }
                    runList.Add(new(start, y, x - start, offset));
                    Count += x - start;
                }
            }
            runs = runList.ToArray();
            centered = centeredList.ToArray();
            rawBgr = rawList.ToArray();
            if (Count > 0)
            {
                meanB = (double)b / Count;
                meanG = (double)g / Count;
                meanR = (double)r / Count;
                variance = squares - b * meanB - g * meanG - r * meanR;
            }
        }

        public (int X, int Y, double Corr) Best(SearchImage image, int left, int top, int cols, int rows)
        {
            double best = double.NegativeInfinity;
            int bestX = 0, bestY = 0;
            int stride = image.Width + 1;
            var imgPixels = image.Centered;
            var pB = image.PrefixB;
            var pG = image.PrefixG;
            var pR = image.PrefixR;
            var pSq = image.PrefixSq;
            var tmpl = centered;
            double invCount = 1d / Count;

            for (int y = 0; y < rows; y++)
            {
                for (int x = 0; x < cols; x++)
                {
                    int bsum = 0, gsum = 0, rsum = 0;
                    long sqsum = 0, dot = 0;
                    for (int rIdx = 0; rIdx < runs.Length; rIdx++)
                    {
                        var run = runs[rIdx];
                        int row = top + y + run.Y;
                        int col = left + x + run.X;
                        int p0 = row * stride + col;
                        int p1 = p0 + run.Width;
                        bsum += pB[p1] - pB[p0];
                        gsum += pG[p1] - pG[p0];
                        rsum += pR[p1] - pR[p0];
                        sqsum += pSq[p1] - pSq[p0];

                        int pos = (row * image.Width + col) * 3;
                        int tPos = run.Offset;
                        int len = run.Width * 3;
                        for (int k = 0; k < len; k++)
                            dot += tmpl[tPos + k] * imgPixels[pos + k];
                    }
                    double imgVar = sqsum - ((double)bsum * bsum + (double)gsum * gsum + (double)rsum * rsum) * invCount;
                    double denom = Math.Sqrt(imgVar * variance);
                    double corr = denom > 0 ? (dot - bsum * meanB - gsum * meanG - rsum * meanR) / denom : -1;
                    if (!double.IsFinite(corr)) corr = -1;
                    if (corr > best) { best = corr; bestX = x; bestY = y; }
                }
            }
            return (bestX, bestY, best);
        }

        public double MeanAbsDiff(SearchImage image, int left, int top)
        {
            long sum = 0;
            var imgRaw = image.RawBgr;
            var tmplRaw = rawBgr;
            for (int rIdx = 0; rIdx < runs.Length; rIdx++)
            {
                var run = runs[rIdx];
                int pos = ((top + run.Y) * image.Width + left + run.X) * 3;
                int tPos = run.Offset;
                int len = run.Width * 3;
                for (int k = 0; k < len; k++)
                    sum += Math.Abs(imgRaw[pos + k] - tmplRaw[tPos + k]);
            }
            return (double)sum / (Count * 3);
        }
    }
}
