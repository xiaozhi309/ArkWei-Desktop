using ArkWei.Core.Mapping;
using ArkWei.Core.Models;
using ArkWei.Core.Storage;
using ArkWei.Recognition.Imaging;
using ArkWei.Recognition.Ocr;
using ArkWei.Recognition.Tracking;

namespace ArkWei.Recognition.Pipeline;

public sealed class RecognitionPipeline : IDisposable
{
    private static readonly string[] RequiredAssets =
    [
        "model/ocr/det.onnx", "model/ocr/rec.onnx", "model/ocr/keys.txt",
        "garrison_board_refs.json", "garrison_maps.json", "covenant_bar_digits.json", "covenant_ids.json",
        "field/tier-1.png", "field/tier-2.png", "field/tier-3.png", "field/tier-4.png", "field/tier-5.png", "field/tier-6.png",
        "strategy_portraits.json", "sprite-model.onnx", "sprite-model-classes.json", "sprite-templates.bin.gz",
        "equipment.json", "operators.json", "strategies.json"
    ];

    private readonly object gate = new();
    private readonly MatchPageReader? information;
    private readonly BoardRecognizer? board;
    private readonly EconomyReader? economy;
    private readonly CovenantBarReader? covenants;
    private readonly MatchStrategyReader? strategies;
    private readonly FieldReader? field;
    private readonly SpriteModelMatcher? model;
    private readonly OnnxPaddleOcrEngine? ocr;
    private string? knownRawMapCode;
    private BoardCamera lastCamera = BoardCamera.Collapsed;
    private int? lastRound;
    private bool disposed;

    public FieldTracker FieldTracker { get; }
    public bool IsReady => field is not null && !disposed;
    public string LoadedAssetsSummary { get; }

    public RecognitionPipeline(string dataDir, WorkspaceStore? store = null) : this(dataDir, GameCatalog.Operators, store) { }

    public RecognitionPipeline(string dataDir, OperatorCatalog catalog, WorkspaceStore? store)
    {
        FieldTracker = new(catalog, store);
        var missing = RequiredAssets.Where(path => !File.Exists(Path.Combine(dataDir, path))).ToArray();
        if (missing.Length > 0)
        {
            LoadedAssetsSummary = "缺少识别资源文件：" + string.Join("、", missing);
            return;
        }

        try
        {
            board = new(dataDir);
            ocr = new(Path.Combine(dataDir, "model", "ocr"));
            information = new(ocr,dataDir,catalog);
            economy = new(ocr);
            covenants = new(ocr, dataDir);
            strategies = new(ocr, dataDir);
            model = new(dataDir);
            var templates = new SpriteMatcher(Path.Combine(dataDir, "sprite-templates.bin.gz"));
            field = new(dataDir, ocr, catalog, board, templates, model);
            LoadedAssetsSummary = $"已加载 {RequiredAssets.Length} 项识别资源。";
        }
        catch
        {
            ocr?.Dispose();
            model?.Dispose();
            throw;
        }
    }

    public LiveBoardState NewMatch()
    {
        lock (gate)
        {
            knownRawMapCode = null;
            lastCamera = BoardCamera.Collapsed;
            lastRound = null;
            return FieldTracker.NewMatch();
        }
    }

    public RecognitionSnapshot RecognizeFrame(RgbaImage frame, bool independent = false)
    {
        ArgumentNullException.ThrowIfNull(frame);
        lock (gate)
        {
            ObjectDisposedException.ThrowIf(disposed, this);
            var snapshot = new RecognitionSnapshot { Connected = true };
            if (!IsReady)
            {
                snapshot.Warnings.Add(LoadedAssetsSummary);
                return snapshot;
            }

            using var content = BoardViewport.GameContent(frame).Crop(frame);
            frame = content ?? frame;
            // Bound inference cost for 4K captures and enlarge small emulator HUDs.
            int width = Math.Clamp(frame.Width, 1600, 2560);
            using var scaled = frame.Width != width && frame.Width >= frame.Height && frame.Width >= 640
                ? frame.Resize(width, (int)Math.Round(frame.Height * (double)width / frame.Width)) : null;
            frame = scaled ?? frame;
            var reading = economy!.Read(frame);
            if (reading.Round == null && !reading.Terminal && information!.Read(frame) is { } page)
            {
                var raw = information.ReadPreviewMap(frame);
                return snapshot with { MatchPage = page, RawMapCode = raw, MapId = MapIdMapper.ToArkWeiMapId(raw) };
            }
            if (reading.Terminal) snapshot = snapshot with { TerminalRoundConfirmed = true };
            snapshot.Round = reading.Round;
            snapshot.Funds = reading.Funds;
            snapshot.InPrepPhase = reading.InPrepPhase;
            if (!independent)
            {
                if (reading.Round == 1 && lastRound >= 3) knownRawMapCode = null;
                if (reading.Round is >= 1 and <= 15) lastRound = reading.Round;
            }

            snapshot.StrategyId = strategies!.ReadPortrait(frame).Id;
            var bar = covenants!.Read(frame);
            if (!bar.Skipped)
            {
                snapshot.Covenants = bar.Items
                    .Select(item => new RecognizedCovenant(item.Id, item.Layers ?? 0, 1, item.Layers.HasValue, item.Level))
                    .ToList();
            }

            snapshot.DetailPanel = field!.ReadDetailPanel(frame);
            if (snapshot.DetailPanel is not null) return snapshot;

            string? activeKnownMap = independent ? null : FieldTracker.GetCurrentState().RawMapCode ?? knownRawMapCode;

            var match = board!.Recognize(frame);
            // Subpixel window borders can shift the downsampled floor fingerprints.
            if (match is null && reading.InPrepPhase && snapshot.StrategyId != null &&
                Math.Abs(frame.Width * 9d / 16 - frame.Height) < frame.Height * .015)
            {
                int edge = Math.Max(1, frame.Width / 960);
                foreach (int left in new[] { edge, 0 })
                {
                    var region = new BoardViewport(left, 0, frame.Width-edge, frame.Height);
                    using var inner = region.Crop(frame)!;
                    using var normalized = inner.Resize(1920,1080);
                    if (board.Recognize(normalized) is not { } adjusted) continue;
                    match = adjusted with { Projection = region.ProjectToFrame(adjusted.Projection, frame) };
                    break;
                }
            }
            if (match is null && activeKnownMap is not null)
                match = board.Recognize(frame, activeKnownMap);

            if (match is null)
            {
                snapshot.StrategyId ??= strategies.ReadSelection(frame);
                // 休整期已知地图但受特效/人物遮挡导致地板拟合失败时，按基线镜头回退继续读取干员。
                if (reading.InPrepPhase && activeKnownMap is not null
                    && field.TryReadWithFallback(frame, activeKnownMap, lastCamera, snapshot))
                {
                    snapshot.RawMapCode = activeKnownMap;
                    snapshot.MapId = MapIdMapper.ToArkWeiMapId(activeKnownMap);
                    return snapshot;
                }
                snapshot.Warnings.Add(reading.InPrepPhase
                    ? "暂未定位到常规战场镜头，请确认游戏画面无遮挡后重试。"
                    : "当前非休整期或未检测到常规战场画面。");
                return snapshot;
            }

            if (!independent)
            {
                knownRawMapCode = match.RawMapCode;
                lastCamera = match.Camera;
            }
            snapshot.RawMapCode = match.RawMapCode;
            snapshot.MapId = match.MapId;
            field.Read(frame, match, snapshot);
            return snapshot;
        }
    }

    public LiveBoardState ProcessFrame(RgbaImage frame, bool force = false)
    {
        lock (gate) return FieldTracker.Update(RecognizeFrame(frame), force);
    }

    public void Dispose()
    {
        lock (gate)
        {
            if (disposed) return;
            disposed = true;
            model?.Dispose();
            ocr?.Dispose();
        }
    }
}
