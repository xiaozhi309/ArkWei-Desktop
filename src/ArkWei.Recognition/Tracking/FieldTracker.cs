// SPDX-License-Identifier: Apache-2.0
// Adapted from LBEILC/StrongholdAssistant and bingyunhe/asp-assistant-arknights.
// Modified to consume recognition observations and enforce ArkWei's manual ownership rules.
using ArkWei.Recognition.Pipeline;
using ArkWei.Core.Mapping;
using ArkWei.Core.Models;
using ArkWei.Core.Storage;

namespace ArkWei.Recognition.Tracking;

public sealed record UnitEdit
{
    public string Uid { get; set; } = "";
    public string? OpId { get; set; }
    public UnitQuality? Quality { get; set; }
    public bool? FacingLocked { get; set; }
    public FacingDirection? Facing { get; set; }
    public List<string>? Equipment { get; set; }
    public string? ConvertBondId { get; set; }
    public string? ToggleEquipId { get; set; }
    public bool? TraitDisabled { get; set; }
    public bool? Locked { get; set; }
    public UnitZone? Zone { get; set; }
    public int? X { get; set; }
    public int? Y { get; set; }
    public int? BenchIndex { get; set; }
}

public sealed record MetaEdit
{
    public Guid? MatchId { get; set; }
    public BanSlot? BanEdit { get; set; }
    public bool RemoveBan { get; set; }
    public bool? BanComplete { get; set; }
    public string? MapId { get; set; }
    public int? Round { get; set; }
    public int? Funds { get; set; }
    public string? StrategyId { get; set; }
    public string? StrategyTargetUid { get; set; }
    public bool? StrategyLocked { get; set; }
    public Dictionary<string, int>? InitialStacks { get; set; }
    public int? VisionCapRemainder { get; set; }
    public bool ClearVisionCapRemainder { get; set; }
}

public sealed class FieldTracker
{
    private readonly object gate = new();
    private readonly OperatorCatalog? catalog;
    private readonly WorkspaceStore? store;
    private readonly OperatorMemoryStoreData memory;
    private LiveBoardState state = new();

    private readonly record struct Position(UnitZone Zone, int X, int Y)
    {
        public static Position From(LiveUnitState u) => u.Zone == UnitZone.Board
            ? new(u.Zone, u.X ?? -1, u.Y ?? -1) : new(u.Zone, u.BenchIndex ?? -1, 0);
    }

    public FieldTracker(OperatorCatalog? catalog = null, WorkspaceStore? store = null)
    {
        this.catalog = catalog;
        this.store = store;
        memory = store?.LoadOperatorMemory() ?? new();
        ResetQuality();
    }

    private void ResetQuality()
    {
        foreach (var entry in memory.Operators.Values)
        {
            entry.Quality = UnitQuality.Initial;
            entry.EliteLocked = false;
        }
    }

    public LiveBoardState GetCurrentState()
    {
        lock (gate) return Copy();
    }

    // A pasted screenshot may belong to another match. Validate it before replacing any edits.
    public LiveBoardState ImportScreenshot(RecognitionSnapshot snapshot)
    {
        if (!snapshot.Connected || (snapshot.MapId is null && snapshot.MatchPage is null))
            throw new ArgumentException(snapshot.Warnings.FirstOrDefault() ?? "未识别到常规战场，请使用完整的游戏截图。");
        var next = new FieldTracker(catalog).Update(snapshot, force: true);
        if (next.Units.Count == 0 && snapshot.MatchPage is null)
            throw new ArgumentException("截图中没有识别到干员，已保留原阵容。");
        lock (gate)
        {
            ResetQuality();
            state = next;
            return Copy();
        }
    }

    public LiveBoardState NewMatch()
    {
        lock (gate)
        {
            ResetQuality();
            state = new();
            return Copy();
        }
    }

    public LiveBoardState Update(RecognitionSnapshot snapshot, bool force = false)
    {
        ArgumentNullException.ThrowIfNull(snapshot);
        lock (gate)
        {
            if (!force && state.LastRecognizedAt > snapshot.CapturedAt) return Copy();
            if (snapshot.Connected && snapshot.MatchPage is { } page)
            {
                state.Match = state.Match.Merge(page);
                if (snapshot.MapId is not null)
                {
                    state.MapId = snapshot.MapId;
                    state.RawMapCode = snapshot.RawMapCode;
                }
                state.Connected = true;
                state.LastRecognizedAt = snapshot.CapturedAt;
                state.Warnings = [.. snapshot.Warnings];
                return Copy();
            }
            state.Connected = snapshot.Connected;
            state.InPrepPhase = snapshot.InPrepPhase;
            state.LastRecognizedAt = snapshot.CapturedAt;
            state.Warnings = [.. snapshot.Warnings];
            if (!snapshot.Connected) return Copy();

            state.BattlefieldRecognized |= snapshot.Cells.Count > 0;
            string? map = snapshot.MapId ?? MapIdMapper.ToArkWeiMapId(snapshot.RawMapCode);
            bool newMatch = snapshot.Round == 1 && state.Round >= 3 && map is not null;
            if (newMatch)
            {
                state = state with { MatchId = Guid.NewGuid(), Match = new(), BattlefieldRecognized = snapshot.Cells.Count > 0, MapId = null, RawMapCode = null };
                ResetQuality();
                state.Units.Clear();
                state.InitialStacks.Clear();
                state.ObservedBonds.Clear();
                state.ObservedLevels.Clear();
                state.StrategyId = null;
                state.StrategyTargetUid = null;
                state.StrategyLocked = false;
                state.VisionCapRemainder = null;
                state.Round = 1;
                state.Funds = null;
            }
            if (map is not null)
            {
                state.MapId = map;
                state.RawMapCode = snapshot.RawMapCode ?? MapIdMapper.ToStrongholdMapCode(map);
            }
            if (snapshot.Round is >= 1 and <= 15)
            {
                state.Round = snapshot.Round.Value;
                state.RoundSource = RoundSource.Recognized;
            }
            else if ((map != null || state.MapId != null) && snapshot.TerminalRoundConfirmed)
            {
                state.Round = 15;
                state.RoundSource = RoundSource.Inferred;
            }
            else if (map != null && state.RoundSource is RoundSource.Recognized or RoundSource.Inferred)
                state.RoundSource = RoundSource.Previous;
            if (snapshot.Funds is >= 0) state.Funds = snapshot.Funds;
            if (!state.StrategyLocked && snapshot.StrategyId is not null && state.StrategyId != snapshot.StrategyId)
            {
                state.StrategyId = snapshot.StrategyId;
                state.StrategyTargetUid = null;
            }
            if (snapshot.Covenants.Count > 0)
            {
                state.ObservedLevels.Clear();
                var observed = new List<string>(snapshot.Covenants.Count);
                foreach (var covenant in snapshot.Covenants)
                {
                    if (!observed.Contains(covenant.BondId, StringComparer.Ordinal))
                        observed.Add(covenant.BondId);
                    if (covenant.Level is int level) state.ObservedLevels[covenant.BondId] = level;
                    if (covenant.HasLayers)
                        state.InitialStacks[covenant.BondId] = covenant.Stacks;
                }
                state.ObservedBonds = observed;
            }

            UpdateSlots(snapshot, force);
            ApplyDetail(snapshot.DetailPanel);
            return Copy();
        }
    }

    private void UpdateSlots(RecognitionSnapshot snapshot, bool force)
    {
        var observations = new Dictionary<Position, RecognizedSlot>();
        foreach (var cell in snapshot.Cells)
            if (cell.X is >= 1 and <= 7 && cell.Y is >= 0 and <= 3)
                observations[new(UnitZone.Board, cell.X, cell.Y)] = cell;
        foreach (var slot in snapshot.BenchSlots)
            if (slot.BenchIndex >= 0) observations[new(UnitZone.Bench, slot.BenchIndex, 0)] = slot;

        var prior = state.Units.ToDictionary(Position.From);
        var departed = prior.Where(p => observations.TryGetValue(p.Key, out var obs) && !obs.Occupied)
            .Select(p => p.Value).ToList();
        var additions = observations.Where(p => p.Value.Occupied && !prior.ContainsKey(p.Key)).ToArray();
        var next = prior.Where(p => !observations.ContainsKey(p.Key)).ToDictionary();
        foreach (var (position, slot) in observations)
        {
            if (!slot.Occupied) continue;
            var unit = prior.GetValueOrDefault(position);
            string? id = slot.OpId ?? (slot.OpName is { } name ? catalog?.FindByName(name)?.Id : null);
            if (unit is null)
            {
                var moved = string.IsNullOrEmpty(id) ? [] : departed.Where(u => u.OpId == id).ToArray();
                if (moved.Length == 1 && additions.Count(p => p.Value.OpId == id) == 1)
                {
                    unit = moved[0];
                    departed.Remove(unit);
                    if (unit.IdentityStatus == IdentityStatus.Locked) unit.IdentityStatus = IdentityStatus.Guess;
                }
                else
                {
                    // 单对同阶移动即使暂未确定同一身份，也尽量保留已配置的朝向/精锐状态。
                    var sameTierDeparted = slot.Tier is >= 1 and <= 6
                        ? departed.Where(u => u.Tier == slot.Tier).ToArray() : [];
                    var sameTierAdded = slot.Tier is >= 1 and <= 6
                        ? additions.Where(p => p.Value.Tier == slot.Tier).ToArray() : [];
                    if (sameTierDeparted.Length == 1 && sameTierAdded.Length == 1)
                    {
                        unit = sameTierDeparted[0];
                        unit.FacingLocked = false;
                        departed.Remove(unit);
                        if (unit.IdentityStatus == IdentityStatus.Locked) unit.IdentityStatus = IdentityStatus.Guess;
                    }
                    else
                    {
                        unit = new() { Uid = Guid.NewGuid().ToString("N") };
                    }
                }
            }

            SetPosition(unit, position);
            bool tierChanged = slot.Tier is >= 1 and <= 6 && unit.Tier != 0 && unit.Tier != slot.Tier.Value;
            if (slot.Tier is >= 1 and <= 6) unit.Tier = slot.Tier.Value;
            if (tierChanged && unit.IdentityStatus != IdentityStatus.Locked)
            {
                unit.IdentityStatus = IdentityStatus.Guess;
                unit.IdentityConfidence = 0;
            }

            bool canReplace = unit.IdentityStatus != IdentityStatus.Locked && id is not null && (
                force
                || tierChanged
                || unit.OpId.Length == 0
                || unit.OpId == id
                || (unit.IdentityStatus == IdentityStatus.Guess && (slot.Confidence >= unit.IdentityConfidence - .05 || slot.SourceTag == "sprite-auto")));

            if (canReplace && id is not null)
            {
                if (unit.OpId != id) ChangeIdentity(unit, id, slot.OpName);
                unit.IdentityConfidence = slot.Confidence;
                unit.SourceTag = slot.SourceTag ?? "visual";
                if (unit.IdentityStatus != IdentityStatus.Sure)
                    unit.IdentityStatus = IdentityStatus.Guess;
            }

            if (unit.SourceTag.Length == 0) unit.SourceTag = slot.SourceTag ?? "visual";
            next.Add(position, unit);
        }
        state.Units = next.OrderBy(p => p.Key.Zone).ThenBy(p => p.Key.Y).ThenBy(p => p.Key.X).Select(p => p.Value).ToList();
    }

    private void ApplyDetail(RecognizedDetailPanel? detail)
    {
        if (detail is null || (detail.OpId is null && detail.OpName is null)) return;
        string? id = detail.OpId ?? catalog?.FindByName(detail.OpName!)?.Id;
        var matches = state.Units.Where(u => (id is not null && u.OpId == id) ||
            (detail.OpName is not null && u.OpName == detail.OpName)).ToArray();
        if (matches.Length > 1)
        {
            var board = matches.Where(u => u.Zone == UnitZone.Board).ToArray();
            if (board.Length > 1 && detail.BoardRow is int row)
                board = board.Where(u => u.Y == row).ToArray();
            if (board.Length != 1) return;
            matches = board;
        }
        var unit = matches.SingleOrDefault();
        if (unit is null)
        {
            var candidates = state.Units.Where(u => u.IdentityStatus == IdentityStatus.Guess).Take(2).ToArray();
            if (candidates.Length != 1) return;
            unit = candidates[0];
        }
        if (unit.IdentityStatus != IdentityStatus.Locked)
        {
            if (id is not null && unit.OpId != id) ChangeIdentity(unit, id, detail.OpName);
            else if (detail.OpName is not null) unit.OpName = detail.OpName;
            unit.IdentityStatus = IdentityStatus.Sure;
            unit.IdentityConfidence = detail.Confidence;
            unit.SourceTag = "detail-panel";
        }
        if (!unit.EquipmentLocked)
        {
            var counts = new Dictionary<string, int>(StringComparer.Ordinal);
            foreach (var item in detail.Equipment)
            {
                int count = counts.GetValueOrDefault(item) + 1;
                counts[item] = count;
                if (unit.Equipment.Count < GameCatalog.Slots(unit) && unit.Equipment.Count(e => e == item) < count)
                    unit.Equipment.Add(item);
            }
        }
    }

    public LiveBoardState ApplyUnitEdit(UnitEdit edit)
    {
        ArgumentNullException.ThrowIfNull(edit);
        lock (gate)
        {
            var unit = state.Units.FirstOrDefault(u => u.Uid == edit.Uid);
            if (unit is null) return Copy();
            var zone = edit.Zone ?? unit.Zone;
            var destination = zone == UnitZone.Board
                ? new Position(zone, edit.X ?? unit.X ?? -1, edit.Y ?? unit.Y ?? -1)
                : new Position(zone, edit.BenchIndex ?? unit.BenchIndex ?? -1, 0);
            if ((zone == UnitZone.Board && destination is { X: >= 1 and <= 7, Y: >= 0 and <= 3 } ||
                zone == UnitZone.Bench && destination.X >= 0) &&
                state.Units.All(other => other == unit || Position.From(other) != destination))
            {
                if (Position.From(unit) != destination && unit.IdentityStatus == IdentityStatus.Locked)
                    unit.IdentityStatus = IdentityStatus.Guess;
                SetPosition(unit, destination);
            }

            if (!string.IsNullOrWhiteSpace(edit.OpId))
            {
                if (unit.OpId != edit.OpId)
                {
                    var known = catalog?.FindById(edit.OpId);
                    ChangeIdentity(unit, edit.OpId, known?.Name, preserveManual: true);
                    unit.Tier = known?.Tier ?? unit.Tier;
                }
                unit.IdentityStatus = IdentityStatus.Locked;
                unit.IdentityConfidence = 1;
                unit.SourceTag = "manual";
            }
            if (edit.Locked is { } locked)
            {
                unit.IdentityStatus = locked ? IdentityStatus.Locked : IdentityStatus.Guess;
                if (!locked) unit.IdentityConfidence = 0;
            }
            if (edit.Quality is { } quality)
            {
                unit.Quality = quality;
                unit.EliteLocked = true;
            }
            if (edit.Facing is { } facing)
            {
                unit.Facing = facing;
                unit.FacingLocked = true;
            }
            if (edit.FacingLocked is { } lockedFacing) unit.FacingLocked = lockedFacing;
            if (edit.TraitDisabled is { } disabled) unit.TraitDisabled = disabled;
            if (edit.Equipment is not null) unit.Equipment = [.. edit.Equipment];
            if (edit.ConvertBondId is not null) GameCatalog.ToggleConversion(unit, edit.ConvertBondId);
            if (edit.ToggleEquipId is not null) GameCatalog.ToggleEquipment(unit, edit.ToggleEquipId);
            if (edit.Equipment is not null || edit.ConvertBondId is not null || edit.ToggleEquipId is not null)
                unit.EquipmentLocked = true;

            if (unit.OpId.Length > 0 && (edit.Quality is not null || edit.Facing is not null ||
                edit.TraitDisabled is not null || edit.Equipment is not null ||
                edit.ConvertBondId is not null || edit.ToggleEquipId is not null || edit.OpId is not null))
            {
                memory.Operators[unit.OpId] = new()
                {
                    Facing = unit.Facing, Quality = unit.Quality, EliteLocked = unit.EliteLocked,
                    Equipment = [.. unit.Equipment], EquipmentLocked = unit.EquipmentLocked,
                    TraitDisabled = unit.TraitDisabled
                };
                store?.SaveOperatorMemory(memory);
            }
            return Copy();
        }
    }

    public LiveBoardState ApplyMetaEdit(MetaEdit edit)
    {
        ArgumentNullException.ThrowIfNull(edit);
        lock (gate)
        {
            if (edit.BanEdit != null || edit.BanComplete != null)
            {
                if (edit.MatchId != state.MatchId) throw new ArgumentException("对局已变更，请重新打开本局信息。");
                if (edit.BanEdit is { } slot)
                {
                    var next = state.Match.Merge(new() { Slots = [slot with { Manual = true, Suggested = false,
                        OpId = edit.RemoveBan ? null : slot.OpId }] });
                    if (edit.RemoveBan) next.Slots.RemoveAll(s => s.Group == slot.Group && s.Slot == slot.Slot);
                    state.Match = next;
                }
                if (edit.BanComplete is { } complete)
                {
                    if (complete && state.Match.Slots.Any(s => s.Suggested || string.IsNullOrWhiteSpace(s.OpId)))
                        throw new ArgumentException("还有待确认的禁用位。");
                    state.Match = state.Match with { Status = complete ? BanReadStatus.Complete : BanReadStatus.Partial };
                }
            }
            if (MapIdMapper.ToStrongholdMapCode(edit.MapId) is { } raw)
            {
                state.MapId = edit.MapId;
                state.RawMapCode = raw;
            }
            if (edit.Round is >= 1 and <= 15)
            {
                state.Round = edit.Round.Value;
                state.RoundSource = RoundSource.Manual;
            }
            if (edit.Funds is >= 0) state.Funds = edit.Funds;
            if (edit.StrategyId is not null)
            {
                if (state.StrategyId != edit.StrategyId) state.StrategyTargetUid = null;
                state.StrategyId = edit.StrategyId.Length == 0 ? null : edit.StrategyId;
                state.StrategyLocked = true;
            }
            if (edit.StrategyTargetUid is { } target)
                state.StrategyTargetUid = state.Units.Any(u => u.Uid == target) ? target : null;
            if (edit.StrategyLocked is { } locked) state.StrategyLocked = locked;
            if (edit.InitialStacks is not null) state.InitialStacks = new(edit.InitialStacks);
            if (edit.ClearVisionCapRemainder) state.VisionCapRemainder = null;
            else if (edit.VisionCapRemainder is >= 0 and <= 9) state.VisionCapRemainder = edit.VisionCapRemainder;
            return Copy();
        }
    }

    public LiveBoardState ResetLocks()
    {
        lock (gate)
        {
            state.StrategyLocked = false;
            foreach (var unit in state.Units)
            {
                if (unit.IdentityStatus == IdentityStatus.Locked)
                {
                    unit.IdentityStatus = IdentityStatus.Guess;
                    unit.IdentityConfidence = 0;
                }
                unit.FacingLocked = false;
                unit.EliteLocked = false;
                unit.EquipmentLocked = false;
            }
            foreach (var entry in memory.Operators.Values)
            {
                entry.EliteLocked = false;
                entry.EquipmentLocked = false;
            }
            store?.SaveOperatorMemory(memory);
            return Copy();
        }
    }

    private void ChangeIdentity(LiveUnitState unit, string id, string? name, bool preserveManual = false)
    {
        unit.FacingLocked = false;
        unit.OpId = id;
        unit.OpName = name ?? catalog?.FindById(id)?.Name ?? id;
        if (preserveManual) return;
        var previous = memory.Operators.GetValueOrDefault(id);
        unit.Facing = previous?.Facing ?? FacingDirection.Right;
        unit.Quality = previous?.Quality ?? UnitQuality.Initial;
        unit.EliteLocked = previous?.EliteLocked ?? false;
        unit.Equipment = previous?.Equipment.ToList() ?? [];
        unit.EquipmentLocked = previous?.EquipmentLocked ?? false;
        unit.TraitDisabled = previous?.TraitDisabled ?? false;
        unit.ExtensionData = null;
    }

    private static void SetPosition(LiveUnitState unit, Position position)
    {
        unit.Zone = position.Zone;
        unit.X = unit.Zone == UnitZone.Board ? position.X : null;
        unit.Y = unit.Zone == UnitZone.Board ? position.Y : null;
        unit.BenchIndex = unit.Zone == UnitZone.Bench ? position.X : null;
    }

    private LiveBoardState Copy() => state with
    {
        Match = state.Match with
        {
            CoreBonds = [.. state.Match.CoreBonds], ExtraBonds = [.. state.Match.ExtraBonds],
            FullBonds = [.. state.Match.FullBonds], IncompleteBonds = [.. state.Match.IncompleteBonds],
            RejectedIds = [.. state.Match.RejectedIds], Slots = [.. state.Match.Slots]
        },
        InitialStacks = new(state.InitialStacks),
        ObservedLevels = new(state.ObservedLevels),
        ObservedBonds = [.. state.ObservedBonds],
        Warnings = [.. state.Warnings],
        Units = state.Units.Select(unit => unit with
        {
            Equipment = [.. unit.Equipment],
            ExtensionData = unit.ExtensionData is null ? null : new(unit.ExtensionData)
        }).ToList()
    };
}
