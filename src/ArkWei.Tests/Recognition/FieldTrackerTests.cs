using ArkWei.Core.Models;
using ArkWei.Recognition.Tracking;
using Xunit;

namespace ArkWei.Tests.Recognition;

public sealed class FieldTrackerTests
{
    private static RecognizedCell Cell(int x, string? id = "alpha", UnitQuality quality = UnitQuality.Initial) =>
        new() { X = x, Y = 0, Occupied = id is not null, OpId = id, Tier = 2, Confidence = .6, Quality = quality };

    private static RecognitionSnapshot Frame(params RecognizedCell[] cells) =>
        new() { Connected = true, RawMapCode = "m01", Round = 2, InPrepPhase = true, Funds = 28, Cells = [.. cells] };

    [Fact]
    public void StrategyTargetSurvivesRefreshAndClearsOnStrategyChange()
    {
        var tracker = new FieldTracker();
        var uid = Assert.Single(tracker.Update(Frame(Cell(1))).Units).Uid;
        tracker.ApplyMetaEdit(new() { StrategyId = "band_limit", StrategyTargetUid = uid });
        Assert.Equal(uid, tracker.Update(Frame(Cell(1))).StrategyTargetUid);
        Assert.Null(tracker.ApplyMetaEdit(new() { StrategyId = "band_evolve" }).StrategyTargetUid);
        Assert.Null(tracker.ApplyMetaEdit(new() { StrategyTargetUid = "missing" }).StrategyTargetUid);
    }

    [Fact]
    public void VisualOwnsEconomyMapStacksAndOccupancy()
    {
        var tracker = new FieldTracker();
        var f = Frame(Cell(1));
        f.Covenants.Add(new("yanShip", 12));
        var state = tracker.Update(f);
        Assert.Equal("03", state.MapId);
        Assert.Equal("m01", state.RawMapCode);
        Assert.Equal(2, state.Round);
        Assert.Equal(28, state.Funds);
        Assert.True(state.InPrepPhase);
        Assert.Equal(12, state.InitialStacks["yanShip"]);
        Assert.Equal(FacingDirection.Right, Assert.Single(state.Units).Facing);

        state = tracker.Update(Frame(Cell(1, null)) with
        {
            RawMapCode = "m09", Round = 3, Funds = 42, InPrepPhase = false, Covenants = [new("yanShip", 4)]
        });
        Assert.Empty(state.Units);
        Assert.Equal("09", state.MapId);
        Assert.Equal(3, state.Round);
        Assert.Equal(42, state.Funds);
        Assert.False(state.InPrepPhase);
        Assert.Equal(4, state.InitialStacks["yanShip"]);
    }

    [Fact]
    public void DetailConfirmsGuessAndOnlyFillsUnlockedEquipment()
    {
        var tracker = new FieldTracker();
        var unit = Assert.Single(tracker.Update(Frame(Cell(2))).Units);
        Assert.Equal(IdentityStatus.Guess, unit.IdentityStatus);
        var detail = Frame() with
        {
            DetailPanel = new() { OpId = "beta", OpName = "Beta", Equipment = ["e1"], Confidence = .98 }
        };
        unit = Assert.Single(tracker.Update(detail).Units);
        Assert.Equal(IdentityStatus.Sure, unit.IdentityStatus);
        Assert.Equal("beta", unit.OpId);
        Assert.Equal(new[] { "e1" }, unit.Equipment);
        tracker.ApplyUnitEdit(new() { Uid = unit.Uid, Equipment = ["manual"] });
        detail.DetailPanel!.Equipment.Add("e2");
        unit = Assert.Single(tracker.Update(detail).Units);
        Assert.True(unit.EquipmentLocked);
        Assert.Equal(new[] { "manual" }, unit.Equipment);
    }

    [Fact]
    public void IdentityLockSurvivesFramesAndClearsWhenCellEmpties()
    {
        var tracker = new FieldTracker();
        var unit = Assert.Single(tracker.Update(Frame(Cell(1))).Units);
        tracker.ApplyUnitEdit(new() { Uid = unit.Uid, OpId = "manual" });
        unit = Assert.Single(tracker.Update(Frame(Cell(1, "other"))).Units);
        Assert.Equal("manual", unit.OpId);
        Assert.Equal(IdentityStatus.Locked, unit.IdentityStatus);
        Assert.Empty(tracker.Update(Frame(Cell(1, null))).Units);
        unit = Assert.Single(tracker.Update(Frame(Cell(1, "other"))).Units);
        Assert.Equal("other", unit.OpId);
        Assert.Equal(IdentityStatus.Guess, unit.IdentityStatus);
    }

    [Fact]
    public void ManualStateFollowsMovesAndRounds()
    {
        var tracker = new FieldTracker();
        var unit = Assert.Single(tracker.Update(Frame(Cell(1))).Units);
        tracker.ApplyUnitEdit(new()
        {
            Uid = unit.Uid, OpId = "alpha", Facing = FacingDirection.Up, Quality = UnitQuality.Elite,
            Equipment = ["manual"], TraitDisabled = true
        });
        tracker.ApplyMetaEdit(new() { StrategyId = "manual-strategy" });
        var moved = tracker.Update(Frame(Cell(1, null), Cell(3)) with { Round = 3, StrategyId = "visual" });
        Assert.True(moved.StrategyLocked);
        Assert.Equal("manual-strategy", moved.StrategyId);
        var result = Assert.Single(moved.Units);
        Assert.Equal(unit.Uid, result.Uid);
        Assert.Equal(3, result.X);
        Assert.Equal(IdentityStatus.Guess, result.IdentityStatus);
        CheckMemory(result);

        tracker.Update(Frame(Cell(3, null)) with { Round = 3 });
        var nextRound = Assert.Single(tracker.Update(Frame(Cell(5)) with { Round = 4 }).Units);
        Assert.NotEqual(unit.Uid, nextRound.Uid);
        CheckMemory(nextRound);
        var reset = tracker.ResetLocks();
        Assert.False(reset.StrategyLocked);
        Assert.False(reset.Units[0].EliteLocked);
        Assert.False(reset.Units[0].EquipmentLocked);
    }

    [Fact]
    public void QuickEquipmentPersistsAcrossRoundsAndTrackerInstances()
    {
        var root = Path.Combine(Path.GetTempPath(), Guid.NewGuid().ToString("N"));
        var store = new ArkWei.Core.Storage.WorkspaceStore(new ArkWei.Core.Storage.AppDataPaths(root));
        try
        {
            var tracker = new FieldTracker(store: store);
            var unit = Assert.Single(tracker.Update(Frame(Cell(1, "char_499_kaitou"))).Units);
            unit = Assert.Single(tracker.ApplyUnitEdit(new() { Uid = unit.Uid, ConvertBondId = "victoriaShip" }).Units);
            Assert.Equal(new[] { "chess_item_6_03_e_a", "chess_item_1_01_e_a" }, unit.Equipment);
            tracker = new FieldTracker(store: store);
            unit = Assert.Single(tracker.Update(Frame(Cell(2, "char_499_kaitou")) with { Round = 5 }).Units);
            Assert.True(unit.EquipmentLocked);
            Assert.Equal(2, unit.Equipment.Count);
            unit = Assert.Single(tracker.ApplyUnitEdit(new() { Uid = unit.Uid, ConvertBondId = "victoriaShip" }).Units);
            Assert.Empty(unit.Equipment);
            unit = Assert.Single(tracker.ApplyUnitEdit(new() { Uid = unit.Uid, ToggleEquipId = "chess_item_1_01_e_a" }).Units);
            Assert.Equal(new[] { "chess_item_1_01_e_a" }, unit.Equipment);
        }
        finally
        {
            if (Directory.Exists(root)) Directory.Delete(root, recursive: true);
        }
    }

    [Fact]
    public void ForceRescanReplacesUnlockedGuessAndKeepsObservedBonds()
    {
        var tracker = new FieldTracker();
        var initial = Frame(new RecognizedCell { X = 2, Y = 1, Occupied = true, OpId = "wrong", Tier = 1, Confidence = .75 });
        initial.Covenants.Add(new("skillfulShip", 8, 1, HasLayers: true));
        initial.Covenants.Add(new("ursusShip", 0, 1, HasLayers: true));
        initial.Covenants.Add(new("suntShip", 0, 1, HasLayers: false));
        var state = tracker.Update(initial);
        Assert.Equal("wrong", Assert.Single(state.Units).OpId);
        Assert.Equal(8, state.InitialStacks["skillfulShip"]);
        Assert.Equal(0, state.InitialStacks["ursusShip"]);
        Assert.False(state.InitialStacks.ContainsKey("suntShip"));
        Assert.Equal(["skillfulShip", "ursusShip", "suntShip"], state.ObservedBonds);

        var rescanned = Frame(new RecognizedCell { X = 2, Y = 1, Occupied = true, OpId = "right", Tier = 1, Confidence = .65 });
        var updated = tracker.Update(rescanned, force: true);
        Assert.Equal("right", Assert.Single(updated.Units).OpId);
        Assert.Equal(.65, updated.Units[0].IdentityConfidence, 3);
    }

    private static void CheckMemory(LiveUnitState unit)
    {
        Assert.Equal(FacingDirection.Up, unit.Facing);
        Assert.Equal(UnitQuality.Elite, unit.Quality);
        Assert.True(unit.EliteLocked);
        Assert.True(unit.EquipmentLocked);
        Assert.True(unit.TraitDisabled);
        Assert.Equal(new[] { "manual" }, unit.Equipment);
    }

    private static RecognitionSnapshot Page(params BanSlot[] slots) => new()
    {
        Connected = true,
        MatchPage = new() { CoreBonds = ["core"], BossId = "boss", Slots = [.. slots] }
    };

    [Fact]
    public void ScrollPreservesBoardManualCorrectionsAndSnapshotIsolation()
    {
        var tracker = new FieldTracker();
        var board = tracker.Update(Frame(Cell(1)));
        var first = tracker.Update(Page(new("a", 0, "one"), new("a", 1, "guess", true)));
        Assert.Equal(["one"], first.Match.ConfirmedIds);
        first.Match.Slots.Clear();
        tracker.ApplyMetaEdit(new() { MatchId = board.MatchId, BanEdit = new("a", 0, "two") });
        var merged = tracker.Update(Page(new("a", 0, "one"), new("b", 0, "two")));
        Assert.Equal(3, merged.Match.Slots.Count);
        Assert.Equal(["two"], merged.Match.ConfirmedIds);
        Assert.Equal(BanReadStatus.Partial, merged.Match.Status);
        Assert.Equal(board.Units.Single().Uid, merged.Units.Single().Uid);
        Assert.Throws<ArgumentException>(() => tracker.ApplyMetaEdit(new() { MatchId = board.MatchId, BanComplete = true }));
        Assert.Equal("boss", tracker.Update(Frame(Cell(1))).Match.BossId);
    }

    [Fact]
    public void IndependentInfoAndResetSeparateSessions()
    {
        var tracker = new FieldTracker();
        var old = tracker.Update(Frame(Cell(1)));
        var info = tracker.ImportScreenshot(Page(new BanSlot("a", 0, "one")));
        Assert.Empty(info.Units);
        Assert.NotEqual(old.MatchId, info.MatchId);
        Assert.Equal(["one"], info.Match.ConfirmedIds);
        var clean = tracker.NewMatch();
        Assert.Null(clean.Match.BossId);
        Assert.Equal(BanReadStatus.Unread, clean.Match.Status);
        Assert.Throws<ArgumentException>(() => tracker.ApplyMetaEdit(new() { MatchId = info.MatchId, BanComplete = true }));
    }

    [Fact]
    public void EmptyRoundRequiresTerminalEvidence()
    {
        var tracker = new FieldTracker();
        tracker.Update(Frame() with { Round = 14 });
        var obscured = tracker.Update(Frame() with { Round = null });
        Assert.Equal(14, obscured.Round);
        Assert.Equal(RoundSource.Previous, obscured.RoundSource);
        var terminal = tracker.Update(Frame() with { Round = null, TerminalRoundConfirmed = true });
        Assert.Equal(15, terminal.Round);
        Assert.Equal(RoundSource.Inferred, terminal.RoundSource);
        tracker.Update(Page());
        Assert.Null(tracker.Update(Frame() with { Round = 1 }).Match.BossId);
    }

    [Fact]
    public void ScrolledAnchorAndManualRemovalSurviveRescan()
    {
        var tracker = new FieldTracker();
        var start = tracker.Update(Page(new BanSlot("a",7,"alpha")));
        var later = tracker.Update(Page(new("unknown",0,"alpha"),new("unknown",1,"beta")));
        Assert.Equal(8,later.Match.Slots.Single(s=>s.OpId=="beta").Slot);
        tracker.ApplyMetaEdit(new() { MatchId=start.MatchId, BanEdit=new("a",7), RemoveBan=true });
        var replay = tracker.Update(Page(new("a",7,"alpha"),new("other",1,"alpha")));
        Assert.Equal(["beta"],replay.Match.ConfirmedIds);
    }

    [Fact]
    public void FacingLockIsScopedToOneCopyAndOneMatch()
    {
        var tracker = new FieldTracker();
        var board = tracker.Update(Frame(Cell(1),Cell(2)));
        var uid = board.Units[0].Uid;
        var edited = tracker.ApplyUnitEdit(new() { Uid=uid, Facing=FacingDirection.Down });
        Assert.True(edited.Units[0].FacingLocked);
        Assert.False(edited.Units[1].FacingLocked);
        Assert.False(tracker.ApplyUnitEdit(new() { Uid=uid, FacingLocked=false }).Units[0].FacingLocked);
        tracker.ApplyUnitEdit(new() { Uid=uid, Facing=FacingDirection.Down });
        tracker.NewMatch();
        Assert.False(tracker.Update(Frame(Cell(1))).Units[0].FacingLocked);
    }
}
