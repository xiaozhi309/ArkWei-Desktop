using ArkWei.Core.Models;

namespace ArkWei.Core.Storage;

public sealed class WorkspaceStore
{
    private static readonly object Sync = new();
    private readonly AtomicJsonStore json = new();
    public AppDataPaths Paths { get; }

    public WorkspaceStore(AppDataPaths? paths = null) => Paths = paths ?? new AppDataPaths();

    public AppSettings LoadSettings() => json.Read<AppSettings>(Paths.SettingsPath, () => new());
    public void SaveSettings(AppSettings settings) => json.Write(Paths.SettingsPath, settings);

    public StaticBoardState LoadStaticState() => json.Read<StaticBoardState>(Paths.StaticBoardPath, () => new());
    public void SaveStaticState(StaticBoardState state)
    {
        lock (Sync)
            json.Write(Paths.StaticBoardPath, state);
    }

    public List<PresetRecord> LoadPresets() => json.Read<List<PresetRecord>>(Paths.PresetsPath, () => []);
    public List<PresetRecord> SavePreset(PresetRecord preset) =>
        ChangeRecords(Paths.PresetsPath, LoadPresets, item => item.Id == preset.Id, preset);
    public List<PresetRecord> DeletePreset(string id) =>
        ChangeRecords(Paths.PresetsPath, LoadPresets, item => item.Id == id, null);

    public List<ReplayRecord> LoadReplays() => json.Read<List<ReplayRecord>>(Paths.ReplaysPath, () => []);
    public List<ReplayRecord> SaveReplay(ReplayRecord replay) =>
        ChangeRecords(Paths.ReplaysPath, LoadReplays, item => item.Id == replay.Id, replay);
    public List<ReplayRecord> DeleteReplay(string id) =>
        ChangeRecords(Paths.ReplaysPath, LoadReplays, item => item.Id == id, null);

    public OperatorMemoryStoreData LoadOperatorMemory() => json.Read<OperatorMemoryStoreData>(Paths.OperatorMemoryPath, () => new());
    public void SaveOperatorMemory(OperatorMemoryStoreData memory) => json.Write(Paths.OperatorMemoryPath, memory);

    public (StaticBoardState StaticState, ReplayRecord? Replay) SaveLiveToStatic(
        LiveBoardState liveState, string? name = null, bool alsoSaveReplay = false)
    {
        var state = new StaticBoardState
        {
            Name = name,
            MapId = liveState.MapId,
            Round = liveState.Round,
            Funds = liveState.Funds,
            StrategyId = liveState.StrategyId,
            StrategyTargetUid = liveState.StrategyTargetUid,
            InitialStacks = new(liveState.InitialStacks),
            VisionCapRemainder = liveState.VisionCapRemainder,
            Units = liveState.Units.Select(unit => unit with { Equipment = [.. unit.Equipment] }).ToList()
        };

        lock (Sync)
        {
            SaveStaticState(state);
            if (!alsoSaveReplay)
                return (state, null);

            var replay = new ReplayRecord
            {
                Name = name,
                State = state with
                {
                    InitialStacks = new(state.InitialStacks),
                    Units = state.Units.Select(unit => unit with { Equipment = [.. unit.Equipment] }).ToList()
                }
            };
            SaveReplay(replay);
            return (state, replay);
        }
    }

    private List<T> ChangeRecords<T>(string path, Func<List<T>> load, Predicate<T> match, T? replacement) where T : class
    {
        lock (Sync)
        {
            var items = load();
            var index = items.FindIndex(match);
            if (replacement is null)
            {
                if (index < 0)
                    return items;
                items.RemoveAt(index);
            }
            else if (index >= 0)
                items[index] = replacement;
            else
                items.Add(replacement);

            json.Write(path, items);
            return items;
        }
    }
}
