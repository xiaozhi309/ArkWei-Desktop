// SPDX-License-Identifier: Apache-2.0
// Adapted from LBEILC/StrongholdAssistant and bingyunhe/asp-assistant-arknights.
// Modified for ArkWei IDs and cross-platform image processing.
using System.Text.Json;
using ArkWei.Core.Mapping;
using ArkWei.Core.Models;
using ArkWei.Recognition.Imaging;
using ArkWei.Recognition.Ocr;

namespace ArkWei.Recognition.Pipeline;

public sealed record FieldBadge(double X, double Y, int Tier, double Score, double Size = 40);

public sealed class FieldReader
{
    private static readonly int[] BadgeSizes = [34, 37, 40, 44];
    private static readonly double[] SummonTriangle = TriangleDescriptor();

    private readonly IOcrEngine ocr;
    private readonly FieldEquipmentReader equipment;
    private readonly OperatorCatalog catalog;
    private readonly SpriteMatcher sprites;
    private readonly SpriteModelMatcher model;
    private readonly (string Label, OperatorMetadata Operator)[] operatorNames;
    private readonly Dictionary<int, string[]> operatorsByTier;
    private readonly Dictionary<string, string[]> maps;
    private readonly int firstColumn;
    private readonly BoardRecognizer boardRecognizer;
    private readonly List<(int Tier, int Size, double[] Values, double[] Fine, double[] Lower, double[] LowerFine, double[] Rim)> _templates = [];

    private readonly record struct FieldCell(string Zone, int Col, int Row);

    public FieldReader(string directory, IOcrEngine ocr, OperatorCatalog catalog, BoardRecognizer boardRecognizer,
        SpriteMatcher sprites, SpriteModelMatcher model)
    {
        this.ocr = ocr;
        this.catalog = catalog;
        this.boardRecognizer = boardRecognizer;
        this.sprites = sprites;
        this.model = model;
        equipment = new(directory, ocr);
        using var operators = JsonDocument.Parse(File.ReadAllText(Path.Combine(directory, "operators.json")));
        var rawOps = operators.RootElement.GetProperty("operators").EnumerateArray()
            .Select(o => (Name: o.GetProperty("name").GetString()!, Tier: o.GetProperty("tier").GetInt32()))
            .ToArray();
        operatorNames = rawOps
            .Select(o => (Label: o.Name.Replace("“", "").Replace("”", ""), Operator: catalog.FindByName(o.Name)))
            .Where(p => p.Operator is not null).Select(p => (p.Label, p.Operator!))
            .OrderByDescending(p => p.Label.Length).ToArray();
        operatorsByTier = rawOps
            .Select(o => (Name: OperatorAliasMapper.NormalizeName(o.Name), o.Tier))
            .GroupBy(o => o.Tier)
            .ToDictionary(g => g.Key, g => g.Select(o => o.Name).Distinct(StringComparer.Ordinal).ToArray());

        using var doc = JsonDocument.Parse(File.ReadAllText(Path.Combine(directory, "garrison_maps.json")));
        firstColumn = doc.RootElement.GetProperty("columns")[0].GetInt32();
        maps = doc.RootElement.GetProperty("maps").EnumerateArray().ToDictionary(
            m => m.GetProperty("id").GetString()!, m => m.GetProperty("cells").Deserialize<string[]>()!);
        using var border = RgbaImage.Load(Path.Combine(directory, "field", "tier-3.png"));
        for (int tier = 1; tier <= 6; tier++)
        {
            using var source = RgbaImage.Load(Path.Combine(directory, "field", $"tier-{tier}.png"));
            using var combined = tier is 4 or 6 ? CompositeBadge(border, source) : null;
            foreach (int size in BadgeSizes)
            {
                using var scaled = (combined ?? source).Resize(size, size);
                var px = new Pixels(scaled);
                var values = Sample(px, 0, 0, size);
                Normalize(values);
                var fine = Sample(px, 0, 0, size, 20); Normalize(fine);
                var lower = Sample(px, 0, 0, size, 10, 5); Normalize(lower);
                var lowerFine = Sample(px, 0, 0, size, 20, 10); Normalize(lowerFine);
                var rim = lowerFine[100..]; Normalize(rim);
                _templates.Add((tier, size, values, fine, lower, lowerFine, rim));
            }
        }
    }

    private static RgbaImage CompositeBadge(RgbaImage border, RgbaImage glyph)
    {
        using var center = glyph.Crop(8, 8, 24, 24);
        using var resized = center.Resize(30, 30);
        byte[] data = border.Pixels.ToArray();
        for (int y = 0; y < 30; y++)
            resized.Pixels.Slice(y * 120, 120).CopyTo(data.AsSpan(((y + 5) * border.Width + 5) * 4, 120));
        return RgbaImage.FromBgra(border.Width, border.Height, data);
    }

    // The detail camera centers the selected unit. Two adjacent bench badges
    // establish the row baseline even when the field behind the portrait is dim.
    private int? DetailRow(RgbaImage image)
    {
        using var view = image.Resize(1920, 1080);
        var badges = ReadBadges(view, new Pixels(view), detail: true);
        var center = badges.SingleOrDefault(b => Math.Abs(b.X-914) < 12 && Math.Abs(b.Y-540) < 12);
        if (center == null) return null;
        var rows = (from a in badges
                    from b in badges
                    where a.Y > center.Y + 90 && Math.Abs(a.Y-b.Y) < 5
                        && Math.Abs(b.X-a.X-150) < 6 && Math.Min(a.Score,b.Score) > .8
                    let distance = (a.Y-center.Y)/123
                    where Math.Abs(distance-Math.Round(distance)) < .15
                    select 4-(int)Math.Round(distance)).Distinct().ToArray();
        return rows.Length == 1 && rows[0] is >= 0 and <= 3 ? rows[0] : null;
    }

    public RecognizedDetailPanel? ReadDetailPanel(RgbaImage image)
    {
        double scale = Math.Min(image.Width / 1920d, image.Height / 1080d);
        if (!HasDetailPanel(image, scale)) return null;
        var result = ocr.Line(image, 0, (int)(285 * scale), (int)(230 * scale), (int)(65 * scale));
        string text = result.Text.Replace(" ", "");
        var match = operatorNames.FirstOrDefault(p => text.Contains(p.Label, StringComparison.Ordinal));
        if (match.Operator is null)
        {
            var lines = ocr.Read(image, 0, (int)(285 * scale), (int)(230 * scale), (int)(65 * scale));
            text = string.Concat(lines.Select(l => l.Text.Replace(" ", "")));
            match = operatorNames.FirstOrDefault(p => text.Contains(p.Label, StringComparison.Ordinal));
        }
        if (match.Operator is null) return new();

        bool selected = HasDragPreview(image, scale) || ocr.Read(image, (int)(650 * scale), (int)(280 * scale),
            (int)(1080 * scale), (int)(500 * scale)).Any(line => line.Text.Replace(" ", "") == "出售");
        return new()
        {
            BoardRow = selected ? DetailRow(image) : null,
            OpId = match.Operator.Id,
            OpName = match.Operator.Name,
            Confidence = Math.Max(.8, result.Confidence),
            Equipment = selected ? equipment.Read(image, match.Operator.Name)?
                .Select(item => item.Id).OfType<string>().ToList() ?? [] : []
        };
    }

    /// <summary>当单帧地板颜色受干扰时，用已知地图和基线镜头回退读取场上干员。</summary>
    public bool TryReadWithFallback(RgbaImage image, string knownRawMapCode, BoardCamera preferredCamera, RecognitionSnapshot snapshot)
    {
        var viewport = BoardViewport.Centered(image);
        using var cropped = viewport.Crop(image);
        var view = cropped ?? image;
        using var normalized = view.Width == 1920 && view.Height == 1080 ? null : view.Resize(1920, 1080);
        var frame = normalized ?? view;
        var pixels = new Pixels(frame);
        var landmarks = ReadBadges(frame, pixels);
        if (landmarks.Count == 0) return false;

        BoardCamera chosen = preferredCamera;
        double bestScore = -1;
        foreach (var cam in new[] { preferredCamera, preferredCamera == BoardCamera.Collapsed ? BoardCamera.Expanded : BoardCamera.Collapsed })
        {
            var baseline = boardRecognizer.Baseline(cam);
            var anchors = BuildAnchors(baseline, cam, knownRawMapCode, out _);
            double score = ScoreLandmarks(frame, landmarks, anchors);
            if (score > bestScore)
            {
                bestScore = score;
                chosen = cam;
            }
        }
        string? mapId = MapIdMapper.ToArkWeiMapId(knownRawMapCode);
        if (mapId is null) return false;
        var fallback = new BoardMatch(knownRawMapCode, mapId, chosen,
            viewport.ProjectToFrame(boardRecognizer.Baseline(chosen), image), 99);
        Read(image, fallback, snapshot);
        return true;
    }

    public void Read(RgbaImage image, BoardMatch board, RecognitionSnapshot snapshot)
    {
        var viewport = BoardViewport.Centered(image);
        using var cropped = viewport.Crop(image);
        var view = cropped ?? image;
        using var normalized = view.Width == 1920 && view.Height == 1080 ? null : view.Resize(1920, 1080);
        var frame = normalized ?? view;
        var pixels = new Pixels(frame);
        var projection = viewport.ProjectToViewport(board.Projection, image);
        bool expanded = board.Camera == BoardCamera.Expanded;
        var terrain = maps.GetValueOrDefault(board.RawMapCode);

        var anchors = BuildAnchors(projection, board.Camera, board.RawMapCode, out var cellGeometries, snapshot);
        var origin = projection.Project(0, 0);
        var endpoint = projection.Project(6, 0);
        var baseline = boardRecognizer.Baseline(board.Camera);
        var start = baseline.Project(0, 0);
        var end = baseline.Project(6, 0);
        double zoom = Math.Abs((endpoint.X - origin.X) / (end.X - start.X));

        var landmarks = ReadBadges(frame, pixels);
        double badgeScale = BadgeScale(frame, landmarks, zoom);
        var topVisible = anchors.Where(a => a.Key.Zone == "board" && a.Key.Row == 0 && a.Value.Y >= 150)
            .Select(a => a.Key).ToHashSet();

        foreach (var (cell, p) in anchors)
            anchors[cell] = (p.X - 35 * (badgeScale - 1), p.Y - (cell.Zone == "bench" ? 132 : 112) * (badgeScale - 1));

        var fit = FitFieldCamera(frame, landmarks, anchors);
        if (fit != (1d, 0d, 0d))
        {
            (double X, double Y) Transform(double nx, double ny) =>
                ((nx - .5) * fit.Scale + .5 + fit.X, (ny - .5) * fit.Scale + .5 + fit.Y);
            foreach (var (cell, anchor) in anchors.ToArray())
            {
                var p = Transform(anchor.X / 1920d, anchor.Y / 1080d);
                anchors[cell] = (p.X * 1920d, p.Y * 1080d);
                var geom = cellGeometries[cell];
                var foot = Transform(geom.FootX / 1920d, geom.FootY / 1080d);
                cellGeometries[cell] = geom with
                {
                    FootX = foot.X * 1920d,
                    FootY = foot.Y * 1080d,
                    CellWidth = geom.CellWidth * fit.Scale
                };
            }
        }

        // 1. 先按格扫描角标与人体证据，生成待识别的裁块列表。
        var used = new List<FieldBadge>();
        var slots = new Dictionary<FieldCell, RecognizedSlot>();
        var occupied = new List<(FieldCell Cell, FieldBadge Badge, SpritePatch Patch)>();
        try
        {
            foreach (var (cell, point) in anchors)
            {
                bool bench = cell.Zone == "bench";
                double x = point.X, y = point.Y;
                double minY = expanded && cell is { Zone: "board", Row: 0 } ? 140 : 150;
                if (x < 20 || x > 1865 || (y < minY && !topVisible.Contains(cell)) || y + 55 > 1080 * (expanded ? .72 : .94))
                    continue;

                RecognizedSlot slot = bench
                    ? new RecognizedBenchSlot { BenchIndex = cell.Col }
                    : new RecognizedCell { X = cell.Col + 1, Y = cell.Row };
                slots[cell] = slot;

                var badge = ReadBadge(pixels, 1920, 1080, x, y, !bench);
                // 首排被盟约栏遮住时，先用身体模型缩小阶数候选，再复核角标下半部。
                if (badge is null && !bench && cell.Row == 0 && y < 180)
                    badge = ReadCovenantBadge(pixels, frame, x, y, badgeScale);
                if (badge is null || used.Any(b => Math.Abs(b.X - badge.X) < 20 && Math.Abs(b.Y - badge.Y) < 20))
                    continue;

                // 排除整备区召唤物数量标签和棋盘四阶召唤物倒三角。
                if (badge.X + 90 < 1920 && badge.Y + 150 < 1080 && (bench ? HasSummonCount(pixels, badge, 1)
                    : HasSummonTriangle(pixels, badge, 1)))
                    continue;

                double footX = badge.X + 35 * badgeScale;
                double footY = badge.Y + 112 * badgeScale + (bench ? 20 : 0);
                var bodyOrigin = badge with { X = badge.X + 35 * (badgeScale - 1), Y = badge.Y + 112 * (badgeScale - 1) };
                bool hasBody = HasUnitEvidence(pixels, bodyOrigin, 1920, 1080, !bench);

                var geom = cellGeometries[cell] with { BadgeFootX = footX, BadgeFootY = footY };
                var patch = CreatePatch(frame, geom, bench);
                if (!hasBody && patch is not null)
                    hasBody = HasModelBodyEvidence(patch, badge.Tier, bench);

                if (!hasBody)
                {
                    patch?.Dispose();
                    continue;
                }

                slot.Occupied = true;
                slot.Tier = badge.Tier;
                slot.Quality = UnitQuality.Initial;
                slot.SourceTag = "tier-badge";
                used.Add(badge);
                if (patch is not null)
                    occupied.Add((cell, badge, patch));
            }

            // 2. 与 StrongholdAssistant 一致：按脚点 Y 从前排到后排依次识别，后排自动排除前排遮挡轮廓。
            var ordered = occupied.OrderByDescending(item => item.Patch.Geometry.BadgeFootY).ToArray();
            var identified = new Dictionary<FieldCell, string?>();
            foreach (var (cell, badge, patch) in ordered)
            {
                var slot = slots[cell];
                var foreground = ordered
                    .Where(other => other.Cell != cell)
                    .Select(other => (identified.GetValueOrDefault(other.Cell), other.Badge.Tier, other.Patch));
                var occlusion = sprites.BuildOcclusion(patch, foreground);
                var tierCandidates = operatorsByTier.GetValueOrDefault(badge.Tier) ?? [];
                var ranked = sprites.Identify(patch, badge.Tier, tierCandidates, model, occlusion, out bool autoConfirmed);

                foreach (var item in ranked)
                {
                    var op = catalog.FindByName(item.Name);
                    if (op is null || op.Tier != badge.Tier || item.Score < .25) continue;
                    slot.OpName = op.Name;
                    slot.OpId = op.Id;
                    slot.Confidence = Math.Clamp(item.Score, 0, 1);
                    slot.SourceTag = autoConfirmed ? "sprite-auto" : "sprite";
                    identified[cell] = op.Name;
                    break;
                }
            }
        }
        finally
        {
            foreach (var item in occupied) item.Patch.Dispose();
        }

        foreach (var slot in slots.Values)
        {
            if (slot is RecognizedCell boardCell) snapshot.Cells.Add(boardCell);
            else if (slot is RecognizedBenchSlot benchSlot) snapshot.BenchSlots.Add(benchSlot);
        }
    }

    private Dictionary<FieldCell, (double X, double Y)> BuildAnchors(BoardProjection projection, BoardCamera camera,
        string rawMapCode, out Dictionary<FieldCell, SpriteCellGeometry> geometries, RecognitionSnapshot? snapshot = null)
    {
        bool expanded = camera == BoardCamera.Expanded;
        var terrain = maps.GetValueOrDefault(rawMapCode);
        var anchors = new Dictionary<FieldCell, (double X, double Y)>();
        geometries = new Dictionary<FieldCell, SpriteCellGeometry>();

        for (int row = 0; row < 4; row++)
            for (int col = 0; col < 7; col++)
            {
                var cell = new FieldCell("board", col, row);
                if (terrain is not null && terrain[row][col - firstColumn] is not ('G' or 'T' or 'H'))
                {
                    snapshot?.Cells.Add(new() { X = col + 1, Y = row });
                    continue;
                }
                var p = projection.Project(col + .5, row + .5);
                var p2 = projection.Project(col + 1.5, row + .5);
                var left = projection.Project(col, row + .5);
                var right = projection.Project(col + 1, row + .5);
                double tile = Math.Abs(p2.X - p.X) * 1920;
                geometries[cell] = new(Math.Abs(right.X - left.X) * 1920, p.X * 1920, p.Y * 1080, 0, 0);
                anchors[cell] = (p.X * 1920 - tile * (expanded ? .4 : .35), p.Y * 1080 - (expanded ? 110 : 116 - row * 2));
            }

        var origin = projection.Project(0, 0);
        var endpoint = projection.Project(6, 0);
        var baseline = boardRecognizer.Baseline(camera);
        var start = baseline.Project(0, 0);
        var end = baseline.Project(6, 0);
        double zoom = Math.Abs((endpoint.X - origin.X) / (end.X - start.X));
        for (int slot = 1; slot <= 10; slot++)
        {
            var cell = new FieldCell("bench", slot, 0);
            double spacing = expanded ? 121.2 : 149.5;
            double x = (expanded ? 254 : 170) + (slot - 1) * spacing;
            double y = expanded ? 609 : 798;
            double ax = origin.X * 1920 + (x - start.X * 1920) * zoom;
            double ay = origin.Y * 1080 + (y - start.Y * 1080) * zoom;
            anchors[cell] = (ax, ay);
            geometries[cell] = new(spacing * zoom, ax + 35, ay + 132, 0, 0);
        }
        return anchors;
    }

    private static SpritePatch? CreatePatch(RgbaImage frame, SpriteCellGeometry g, bool bench)
    {
        int mx = (int)Math.Round(g.BadgeFootX) - 90;
        int my = (int)Math.Round(g.BadgeFootY) + (bench ? 0 : 24) - 180;
        if (mx < 0 || my < 0 || mx + 180 > frame.Width || my + 204 > frame.Height)
            return null;
        var modelCrop = frame.Crop(mx, my, 180, 204);

        // 与 StrongholdAssistant FieldReader.Sprites.cs 完全一致的扩展模板裁块（偶数扩边+黑边填充）。
        int padLeft = 2 * (int)Math.Ceiling(Math.Max(0, 2 * g.CellWidth - 90) / 2);
        int padTop = 2 * (int)Math.Ceiling(Math.Max(0, 2.25 * g.CellWidth - 180) / 2);
        int padBottom = 2 * (int)Math.Ceiling(Math.Max(0, g.CellWidth - 24) / 2);
        int rx = mx - padLeft;
        int ry = my - padTop;
        int rw = 180 + padLeft * 2;
        int rh = 204 + padTop + padBottom;
        var templateCrop = CropWithZeroPadding(frame, rx, ry, rw, rh);
        return new SpritePatch(modelCrop, templateCrop, padLeft, padTop, bench, g);
    }

    private static RgbaImage CropWithZeroPadding(RgbaImage frame, int x, int y, int width, int height)
    {
        if (x >= 0 && y >= 0 && x + width <= frame.Width && y + height <= frame.Height)
            return frame.Crop(x, y, width, height);

        var buffer = new byte[width * height * 4];
        int vx0 = Math.Max(0, x), vy0 = Math.Max(0, y);
        int vx1 = Math.Min(frame.Width, x + width), vy1 = Math.Min(frame.Height, y + height);
        if (vx1 > vx0 && vy1 > vy0)
        {
            var src = frame.Pixels;
            int copyBytes = (vx1 - vx0) * 4;
            int dstX = (vx0 - x) * 4;
            for (int row = vy0; row < vy1; row++)
            {
                int srcOffset = (row * frame.Width + vx0) * 4;
                int dstOffset = ((row - y) * width) * 4 + dstX;
                src.Slice(srcOffset, copyBytes).CopyTo(buffer.AsSpan(dstOffset, copyBytes));
            }
        }
        return RgbaImage.FromBgra(width, height, buffer);
    }

    private FieldBadge? ReadCovenantBadge(Pixels pixels, RgbaImage frame, double cx, double cy, double badgeScale)
    {
        int left = (int)Math.Round(cx + 35 * badgeScale) - 90;
        int top = (int)Math.Round(cy + 112 * badgeScale) + 24 - 180;
        if (left < 0 || top < 0 || left + 180 > frame.Width || top + 204 > frame.Height) return null;
        using var crop = frame.Crop(left, top, 180, 204);
        FieldBadge? best = null;
        foreach (var candidate in model.LikelyOperators(crop))
        {
            var op = catalog.FindByName(candidate.Name);
            if (op is null || op.Tier <= 0) continue;
            var badge = ReadBadge(pixels, 1920, 1080, cx, cy, true, op.Tier, candidate.Score >= .8 ? .49 : .66);
            if (badge is not null && (best is null || badge.Score > best.Score)) best = badge;
        }
        return best;
    }

    private bool HasModelBodyEvidence(SpritePatch patch, int tier, bool bench)
    {
        if (tier != 2 && !(tier == 1 && !bench)) return false;
        var candidate = model.LikelyOperators(patch.ModelCrop).FirstOrDefault();
        if (tier == 1) return candidate is { Name: "摆渡人", Score: >= .95 };
        if (candidate is { Name: "Miss.Christine", Score: >= .9 }) return true;
        var tierOps = operatorsByTier.GetValueOrDefault(tier) ?? [];
        var match = sprites.MatchAtFoot(patch, tier, tierOps);
        return match.Candidates.FirstOrDefault() is { Name: "Miss.Christine", Score: >= .45 } && match.Gap >= .02;
    }

    private static bool HasDetailPanel(RgbaImage bitmap, double scale)
    {
        int step = Math.Max(1, (int)(4 * scale));
        for (int y = (int)(440 * scale); y < 640 * scale; y += step)
        {
            int blue = 0;
            for (int x = 0; x < 632 * scale; x += step)
            {
                var c = bitmap.GetPixel(x, y);
                if (c.Blue > 120 && c.Green > 65 && c.Red < 90) blue++;
            }
            // 生命条横贯面板；城区的蓝色装饰仅占局部，不能累加整片区域当生命条。
            if (blue * step > 360 * scale) return true;
        }
        return false;
    }

    private static bool HasDragPreview(RgbaImage bitmap, double scale)
    {
        int green = 0, step = Math.Max(1, (int)(8 * scale));
        for (int y = (int)(240 * scale); y < 840 * scale; y += step)
            for (int x = (int)(600 * scale); x < 1760 * scale; x += step)
            {
                var c = bitmap.GetPixel(x, y);
                if (c.Green > 150 && c.Green > c.Red * 1.35 && c.Green > c.Blue * 1.3) green++;
            }
        return green > 112;
    }

    // 角标属于界面，格宽属于场景。用亮框两侧的内边距量出界面缩放，
    // 防止把角标相对人物的位移也算进镜头。基准画幅的内框宽为 34 像素。
    private static double BadgeScale(RgbaImage frame, IReadOnlyList<FieldBadge> badges, double zoom)
    {
        var widths = new List<int>();
        foreach (var badge in badges)
        {
            int x = (int)badge.X, y = (int)badge.Y;
            int Edge(int side)
            {
                int strongest = 0, edge = 0;
                for (int d = 13; d < 24; d++)
                {
                    int contrast = 0;
                    for (int row = -4; row <= 4; row += 4)
                    {
                        var outer = frame.GetPixel(x + side * (d + 1), y + row);
                        var inner = frame.GetPixel(x + side * (d - 2), y + row);
                        contrast += outer.Red + outer.Green + outer.Blue - inner.Red - inner.Green - inner.Blue;
                    }
                    if (contrast <= strongest) continue;
                    strongest = contrast;
                    edge = d;
                }
                return edge;
            }
            int left = Edge(-1), right = Edge(1);
            if (left > 0 && right > 0) widths.Add(left + right);
        }
        if (widths.Count == 0) return 1;
        widths.Sort();
        double width = widths[widths.Count / 2];
        double expected = 34 * zoom;
        return width > expected + 2 ? width / expected : 1;
    }

    private static double ScoreLandmarks(RgbaImage bitmap, IReadOnlyList<FieldBadge> badges,
        Dictionary<FieldCell, (double X, double Y)> anchors)
    {
        double total = 0;
        foreach (var badge in badges)
        {
            double best = 0;
            foreach (var (cell, anchor) in anchors)
            {
                double x = anchor.X * 1920 / bitmap.Width, y = anchor.Y * 1080 / bitmap.Height;
                double dx = Math.Abs(badge.X - x);
                if (dx > 40) continue;
                for (int lift = 0; lift <= (cell.Zone == "board" ? 26 : 0); lift += 26)
                {
                    double dy = Math.Abs(badge.Y - y + lift);
                    if (dy <= 35) best = Math.Max(best, 1 - Math.Max(dx, dy) / 40d);
                }
            }
            total += best;
        }
        return total;
    }

    private static (double Scale, double X, double Y) FitFieldCamera(RgbaImage bitmap, IReadOnlyList<FieldBadge> badges,
        Dictionary<FieldCell, (double X, double Y)> anchors)
    {
        var pairs = new List<(int Badge, double X, double Y, double Dx, double Dy)>();
        for (int i = 0; i < badges.Count; i++)
        {
            var badge = badges[i];
            foreach (var (cell, anchor) in anchors)
            {
                double x = anchor.X * 1920 / bitmap.Width, y = anchor.Y * 1080 / bitmap.Height;
                double dx = badge.X - x;
                if (Math.Abs(dx) > 58) continue;
                for (int lift = 0; lift <= (cell.Zone == "board" ? 26 : 0); lift += 26)
                {
                    double dy = badge.Y - y + lift;
                    if (Math.Abs(dy) <= 45) pairs.Add((i, x - 960, y - 540, dx, dy));
                }
            }
        }
        var weights = new double[badges.Count];
        double Score(double scale, double dx, double dy)
        {
            Array.Clear(weights);
            foreach (var p in pairs)
            {
                double ex = p.Dx - p.X * scale - dx, ey = p.Dy - p.Y * scale - dy;
                double error = Math.Max(Math.Abs(ex), Math.Abs(ey));
                weights[p.Badge] = Math.Max(weights[p.Badge], 1 - error * error / 225);
            }
            return weights.Sum();
        }
        double initial = Score(0, 0, 0), best = initial;
        (double Scale, double X, double Y) fit = (1, 0, 0);
        for (int s = -20; s <= 30; s++)
        {
            double scale = s * .005;
            foreach (var p in pairs)
            {
                double dx = p.Dx - p.X * scale, dy = p.Dy - p.Y * scale;
                if (Math.Abs(dx) > 34 || Math.Abs(dy) > 34) continue;
                double score = Score(scale, dx, dy);
                if (score <= best) continue;
                best = score;
                fit = (1 + scale, dx / 1920, dy / 1080);
            }
        }
        return best >= 2.7 && best - initial > .65 ? fit : (1, 0, 0);
    }

    private FieldBadge? ReadBadge(Pixels px, int width, int height, double cx, double cy, bool board, int? supportedTier = null, double minimum = .73)
    {
        double scale = width / 1920d;
        bool lower = board && cy < 180 * scale;
        FieldBadge? best = null;
        foreach (int size in BadgeSizes)
        {
            var templates = _templates.Where(t => t.Size == size && (supportedTier is null || t.Tier == supportedTier)).ToArray();
            int actualSize = Math.Max(10, (int)Math.Round(size * scale));
            int radius = (int)Math.Ceiling((board ? 9 : 12) * scale);
            int horizontal = (int)Math.Ceiling(12 * scale);
            horizontal += (horizontal - radius) % 2;
            foreach (int lift in board ? new[] { 0, 26 } : new[] { 0 })
            {
                int left = (int)Math.Round(cx) - actualSize / 2;
                int top = (int)Math.Round(cy - lift * scale) - actualSize / 2;
                for (int y = Math.Max(0, top - radius); y <= Math.Min(height - actualSize - 1, top + radius); y += 2)
                    for (int x = Math.Max(0, left - horizontal); x <= Math.Min(width - actualSize - 1, left + horizontal); x += 2)
                    {
                        int mid = actualSize / 2;
                        int outer = Math.Max(1, (int)Math.Round(2 * scale));
                        int inner = Math.Max(outer + 1, (int)Math.Round(7 * scale));
                        if (px.Gray(x + outer, y + mid) < px.Gray(x + inner, y + mid) + 6
                            && px.Gray(x + actualSize - outer - 1, y + mid) < px.Gray(x + actualSize - inner - 1, y + mid) + 6) continue;
                        var values = Sample(px, x, y, actualSize, 10, lower ? 5 : 0); Normalize(values);
                        if (templates.Max(t => Dot(lower ? t.Lower : t.Values, values)) < (supportedTier is null ? .60 : .40)) continue;
                        for (int yy = y; yy <= Math.Min(y + 1, height - actualSize - 1); yy++)
                            for (int xx = x; xx <= Math.Min(x + 1, width - actualSize - 1); xx++)
                            {
                                var fine = Sample(px, xx, yy, actualSize, 20, lower ? 10 : 0); Normalize(fine);
                                foreach (var t in templates)
                                {
                                    double score = Dot(lower ? t.LowerFine : t.Fine, fine);
                                    if (best is not null && score <= best.Score) continue;
                                    if (supportedTier is not null)
                                    {
                                        if (score < minimum) continue;
                                        var rim = fine[100..]; Normalize(rim);
                                        if (Dot(t.Rim, rim) < .72) continue;
                                    }
                                    else if (score < .73)
                                    {
                                        if (score < .71 || !board || lower || t.Tier != 1
                                            || px.Gray(xx + outer, yy + mid) - px.Gray(xx + inner, yy + mid) < 30
                                            || px.Gray(xx + actualSize - outer - 1, yy + mid) - px.Gray(xx + actualSize - inner - 1, yy + mid) < 30) continue;
                                    }
                                    best = new FieldBadge(xx + actualSize / 2, yy + actualSize / 2, t.Tier, score, actualSize);
                                }
                            }
                    }
            }
        }
        return best;
    }

    private static bool HasSummonCount(Pixels px, FieldBadge badge, double scale)
    {
        int Gray(double x, double y) => px.Gray((int)(badge.X + x * scale), (int)(badge.Y + y * scale));
        int border = 0, ink = 0;
        for (int x = 30; x <= 74; x += 2)
        {
            if (Gray(x, -17) > Gray(x, -9) + 18 && Gray(x, 17) > Gray(x, 9) + 18) border++;
            for (int y = -7; y <= 7; y += 2) if (Gray(x, y) > 150) ink++;
        }
        return border >= 19 && ink >= 12;
    }

    private static double[] TriangleDescriptor()
    {
        var values = Convert.FromBase64String("gIaHjpKRjZFgMkmMiYaFhpqen6CkM3iDkJSQf3FumZx8ZGlpdyiAR3l6dWtGWXWfo2BjZGpuSXh2eXl5V4R7nJweZl5gZmJxdWNyeGJ1mJecnBVfQGAvZGwqc3FgVZ2dl5qYrFyDaGBBV0JKYJiYmJWVlZhnUIJeXWQ7Q2WWlZSRkJGUUpZdUURFU1yQkZCQkJCPj5BNblhKWVhdjo6PkISEhoeGh5tdWVwSf4uIiYiVkY6Ki4uQp1pae42LjY6OiYuJiouKimtdVjuKiYmKiomIiYmJiIiKOVCIiYeIh4aGh4eHhIODgH1kgoKCg4SGgnl0ZlxXVE9PT1BPUVdZYA==")
            .Select(v => (double)v).ToArray();
        Normalize(values);
        return values;
    }

    private static bool HasSummonTriangle(Pixels px, FieldBadge badge, double scale)
    {
        if (badge.Tier != 4) return false;
        int edges = 0;
        for (int y = 55; y < 95; y += 2)
            for (int x = 18; x < 65; x += 2)
                if (Math.Abs(px.Gray((int)(badge.X + x * scale), (int)(badge.Y + y * scale))
                    - px.Gray((int)(badge.X + (x + 2) * scale), (int)(badge.Y + y * scale))) > 32) edges++;
        if (edges >= 130) return false;
        int blue = 0;
        for (int y = 42; y < 90; y += 2)
            for (int x = 15; x < 70; x += 2)
                if (px.IsBlue((int)(badge.X + x * scale), (int)(badge.Y + y * scale))) blue++;
        double threshold = blue >= 30 ? .25 : .40;
        foreach (int size in new[] { 46, 50, 54, 58, 62 })
            for (int y = 68; y <= 86; y += 2)
                for (int x = 5; x <= 24; x += 2)
                {
                    var values = Sample(px, (int)(badge.X + x * scale), (int)(badge.Y + y * scale),
                        (int)(size * scale), 16);
                    Normalize(values);
                    if (Dot(values, SummonTriangle) >= threshold) return true;
                }
        return false;
    }

    private static bool HasUnitEvidence(Pixels px, FieldBadge badge, double width, double height, bool board)
    {
        double scale = width / 1920;
        int Edges(int top)
        {
            int edges = 0;
            for (int row = top; row < top + 20; row += 2)
                for (int col = 18; col < 65; col += 2)
                {
                    int x = (int)(badge.X + col * scale), y = (int)(badge.Y + row * scale);
                    int x2 = x + Math.Max(1, (int)Math.Round(2 * scale));
                    if (x2 < width && y < height && Math.Abs(px.Gray(x, y) - px.Gray(x2, y)) > 32) edges++;
                }
            return edges;
        }
        int body = Edges(55);
        if (body < 22)
        {
            return board && badge.Tier <= 3 && body >= 8 && Edges(15) >= 40 && Edges(75) >= 22 && Edges(95) >= 45;
        }
        if (badge.Tier is not (4 or 6)) return true;
        if (Edges(15) < (board ? 12 : 22)) return false;
        int bottom = Edges(75);
        int upper = Edges(35);
        if (!board) return body + Math.Max(upper, bottom) >= 130;
        return body + Math.Max(upper, bottom) >= 130
            || Math.Min(upper, bottom) >= 40 && body + upper + bottom >= 180;
    }

    public IReadOnlyList<FieldBadge> ReadBadges(RgbaImage bitmap)
    {
        var px = new Pixels(bitmap);
        return ReadBadges(bitmap, px);
    }

    private IReadOnlyList<FieldBadge> ReadBadges(RgbaImage bitmap, Pixels px, bool detail = false)
    {
        var found = new List<FieldBadge>();
        foreach (int size in BadgeSizes)
        {
            var templates = _templates.Where(t => t.Size == size).ToArray();
            int step = size == 40 ? 2 : 3;
            for (int y = 70; y < bitmap.Height * .82 - size; y += step)
                for (int x = bitmap.Width / 10; x < bitmap.Width * .90 - size; x += step)
                {
                    int mid = size / 2;
                    if (px.Gray(x + 2, y + mid) < px.Gray(x + 7, y + mid) + 18
                        || px.Gray(x + size - 3, y + mid) < px.Gray(x + size - 8, y + mid) + 18) continue;
                    var values = Sample(px, x, y, size);
                    Normalize(values);
                    double coarse = -1;
                    foreach (var t in templates) coarse = Math.Max(coarse, Dot(t.Values, values));
                    if (coarse < .60) continue;
                    for (int yy = y - 1; yy <= y + 1; yy++)
                        for (int xx = x - 1; xx <= x + 1; xx++)
                        {
                            var fine = Sample(px, xx, yy, size, 20); Normalize(fine);
                            double score = -1; int tier = 0;
                            foreach (var t in templates)
                            {
                                double value = Dot(t.Fine, fine);
                                if (value > score) { score = value; tier = t.Tier; }
                            }
                            if (score >= (detail ? .68 : .75)) found.Add(new(xx + mid, yy + mid, tier, score, size));
                        }
                }
        }
        var result = new List<FieldBadge>();
        foreach (var b in found.OrderByDescending(b => b.Score))
        {
            if (result.Any(p => Math.Abs(p.X - b.X) < 25 && Math.Abs(p.Y - b.Y) < 25)) continue;
            int edges = 0;
            for (int y = (int)b.Y + 55; y < Math.Min(bitmap.Height - 2, b.Y + 75); y += 2)
                for (int x = (int)b.X + 18; x < Math.Min(bitmap.Width - 2, b.X + 65); x += 2)
                    if (Math.Abs(px.Gray(x, y) - px.Gray(x + 2, y)) > 32) edges++;
            if (detail || edges >= 22) result.Add(b);
        }
        return result;
    }

    private static double[] Sample(Pixels p, int x, int y, int size, int count = 10, int firstRow = 0)
    {
        var values = new double[(count - firstRow) * count];
        for (int r = firstRow; r < count; r++) for (int c = 0; c < count; c++)
            values[(r - firstRow) * count + c] = p.Gray(x + (int)((c + .5) * size / count), y + (int)((r + .5) * size / count));
        return values;
    }
    private static void Normalize(double[] a)
    {
        double mean = 0, sum = 0;
        for (int i = 0; i < a.Length; i++) mean += a[i];
        mean /= a.Length;
        for (int i = 0; i < a.Length; i++) { a[i] -= mean; sum += a[i] * a[i]; }
        double norm = Math.Sqrt(sum);
        if (norm > 0) for (int i = 0; i < a.Length; i++) a[i] /= norm;
    }
    private static double Dot(double[] a, double[] b)
    { double s = 0; for (int i = 0; i < a.Length; i++) s += a[i] * b[i]; return s; }

    private sealed class Pixels
    {
        private readonly int width;
        private readonly int height;
        private readonly byte[] gray;
        private readonly byte[] bgr;

        public Pixels(RgbaImage image)
        {
            width = image.Width;
            height = image.Height;
            gray = new byte[width * height];
            bgr = new byte[width * height * 3];
            var colors = image.Pixels;
            for (int i = 0; i < gray.Length; i++)
            {
                int j = i * 4, k = i * 3;
                byte b = colors[j], g = colors[j + 1], r = colors[j + 2];
                bgr[k] = b; bgr[k + 1] = g; bgr[k + 2] = r;
                gray[i] = (byte)((29 * b + 150 * g + 77 * r) >> 8);
            }
        }

        public int Gray(int x, int y) => (uint)x < width && (uint)y < height ? gray[y * width + x] : 0;

        public bool IsBlue(int x, int y)
        {
            if ((uint)x >= width || (uint)y >= height) return false;
            int i = (y * width + x) * 3;
            return bgr[i] > 90 && bgr[i] > bgr[i + 2] * 1.4 && bgr[i + 1] > bgr[i + 2] * 1.2;
        }
    }
}
