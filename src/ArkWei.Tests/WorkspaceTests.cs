using System.Text.Json;
using ArkWei.Core.Models;
using ArkWei.Core.Storage;

namespace ArkWei.Tests;

public sealed class WorkspaceTests : IDisposable
{
    private readonly AppDataPaths paths = new(Directory.CreateTempSubdirectory("arkwei-workspace-test-").FullName);

    [Fact]
    public void AtomicStoreReplacesDataAndRecoversCorruptJson()
    {
        var json = new AtomicJsonStore();
        var path = paths.SettingsPath;
        Assert.Equal("sidebar", json.Read<AppSettings>(path, () => new()).WindowMode);
        json.Write(path, new AppSettings { WindowMode = "workbench" });
        json.Write(path, new AppSettings { Theme = "day" });
        Assert.Equal("day", json.Read<AppSettings>(path, () => new()).Theme);
        Assert.Empty(Directory.GetFiles(paths.RootDirectory, "*.tmp"));

        File.WriteAllText(path, "{incomplete");
        Assert.Equal("night", json.Read<AppSettings>(path, () => new()).Theme);
        Assert.False(File.Exists(path));
        var backup = Assert.Single(Directory.GetFiles(paths.RootDirectory, "settings.json.corrupt.*.bak"));
        Assert.Equal("{incomplete", File.ReadAllText(backup));
        json.Write(path, new AppSettings());
        Assert.True(File.Exists(path));
    }

    [Fact]
    public void StaticStateOnlyChangesOnExplicitSaveAndSnapshotsAreIndependent()
    {
        var store = new WorkspaceStore(paths);
        var live = new LiveBoardState
        {
            Connected = true,
            MapId = "03",
            Round = 9,
            StrategyId = "strategy",
            InitialStacks = new() { ["visiShip"] = 20 },
            Units =
            [
                new() { Facing = FacingDirection.Down, Quality = UnitQuality.Elite, Equipment = ["equip"], X = 3, Y = 1 }
            ]
        };
        store.SaveStaticState(new StaticBoardState { MapId = "01" });
        live.Round = 10;
        store.SaveOperatorMemory(new OperatorMemoryStoreData { Operators = new() { ["op"] = new() { Facing = FacingDirection.Up } } });
        Assert.Equal("01", store.LoadStaticState().MapId);
        Assert.Empty(store.LoadReplays());

        var (state, replay) = store.SaveLiveToStatic(live, "第十回合", alsoSaveReplay: true);
        live.InitialStacks.Clear();
        live.Units[0].Equipment.Clear();
        live.Units[0].X = 5;
        state.InitialStacks["visiShip"] = 77;
        state.Units[0].Equipment.Add("second");
        Assert.Equal(20, replay?.State.InitialStacks["visiShip"]);
        Assert.Equal("equip", Assert.Single(replay!.State.Units[0].Equipment));

        var saved = store.LoadStaticState();
        Assert.Equal("03", saved.MapId);
        Assert.Equal(10, saved.Round);
        Assert.Equal("strategy", saved.StrategyId);
        Assert.Equal(20, saved.InitialStacks["visiShip"]);
        var unit = Assert.Single(saved.Units);
        Assert.Equal(3, unit.X);
        Assert.Equal(UnitQuality.Elite, unit.Quality);
        Assert.Equal(FacingDirection.Down, unit.Facing);
        Assert.Equal("equip", Assert.Single(unit.Equipment));

        Assert.Equal(replay.Id, Assert.Single(store.LoadReplays()).Id);
        Assert.DoesNotContain("connected", File.ReadAllText(paths.StaticBoardPath));
        Assert.Null(store.SaveLiveToStatic(live).Replay);
        Assert.Single(store.LoadReplays());
        Assert.Equal(FacingDirection.Up, store.LoadOperatorMemory().Operators["op"].Facing);
    }

    [Fact]
    public void PresetsAndReplaysCanBeCreatedUpdatedAndDeleted()
    {
        var store = new WorkspaceStore(paths);
        var preset = new PresetRecord { Name = "first" };
        Assert.Equal(preset.Id, Assert.Single(store.SavePreset(preset)).Id);
        Assert.Equal("second", Assert.Single(store.SavePreset(preset with { Name = "second" })).Name);
        Assert.Equal("second", Assert.Single(store.LoadPresets()).Name);
        Assert.Empty(store.DeletePreset(preset.Id));
        Assert.Empty(store.LoadPresets());

        var replay = new ReplayRecord { Name = "first" };
        Assert.Equal(replay.Id, Assert.Single(store.SaveReplay(replay)).Id);
        Assert.Equal("second", Assert.Single(store.SaveReplay(replay with { Name = "second" })).Name);
        Assert.Equal("second", Assert.Single(store.LoadReplays()).Name);
        Assert.Empty(store.DeleteReplay(replay.Id));
        Assert.Empty(store.LoadReplays());
    }

    [Fact]
    public async Task ConcurrentWorkspaceInstancesDoNotLosePresets()
    {
        var tasks = Enumerable.Range(0, 20).Select(i => Task.Run(() =>
            new WorkspaceStore(paths).SavePreset(new PresetRecord { Id = i.ToString() })));
        await Task.WhenAll(tasks);
        Assert.Equal(20, new WorkspaceStore(paths).LoadPresets().Count);
    }

    [Fact]
    public void BridgeUsesCamelCaseAndRetainsNullLiveFields()
    {
        var board = new LiveBoardState
        {
            Units = [new() { Zone = UnitZone.Bench, Quality = UnitQuality.Elite, IdentityStatus = IdentityStatus.Locked }]
        };
        using var document = JsonDocument.Parse(JsonSerializer.Serialize(board, ArkWeiJson.Options));
        var state = document.RootElement;
        Assert.Equal(JsonValueKind.Null, state.GetProperty("mapId").ValueKind);
        var unit = Assert.Single(state.GetProperty("units").EnumerateArray());
        Assert.Equal("bench", unit.GetProperty("zone").GetString());
        Assert.Equal("elite", unit.GetProperty("quality").GetString());
        Assert.Equal("right", unit.GetProperty("facing").GetString());
        Assert.Equal("locked", unit.GetProperty("identityStatus").GetString());

        Assert.Equal("""{"id":"1","method":"getInitialState"}""",
            JsonSerializer.Serialize(new BridgeRequest("1", "getInitialState"), ArkWeiJson.Options));
        Assert.Equal("""{"id":"1","ok":false,"error":{"code":"bad","message":"invalid"}}""",
            JsonSerializer.Serialize(new BridgeResponse("1", false, Error: new("bad", "invalid")), ArkWeiJson.Options));
    }

    public void Dispose() => Directory.Delete(paths.RootDirectory, recursive: true);
}
