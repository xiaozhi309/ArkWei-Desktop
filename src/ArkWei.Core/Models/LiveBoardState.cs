using System.Text.Json;
using System.Text.Json.Serialization;

namespace ArkWei.Core.Models;

public enum IdentityStatus { Guess, Sure, Locked }
public enum UnitZone { Board, Bench }
public enum FacingDirection { Up, Down, Left, Right }
public enum UnitQuality { Initial, Elite }

public sealed record LiveBoardState
{
    public Guid MatchId { get; init; } = Guid.NewGuid();
    public MatchInfo Match { get; set; } = new();
    public RoundSource RoundSource { get; set; }
    public bool Connected { get; set; }
    public bool InPrepPhase { get; set; }
    public bool BattlefieldRecognized { get; set; }
    public string? MapId { get; set; }
    public string? RawMapCode { get; set; }
    public int Round { get; set; } = 1;
    public int? Funds { get; set; }
    public string? StrategyId { get; set; }
    public string? StrategyTargetUid { get; set; }
    public bool StrategyLocked { get; set; }
    public Dictionary<string, int> InitialStacks { get; set; } = [];
    public Dictionary<string,int> ObservedLevels { get; set; } = [];
    public List<string> ObservedBonds { get; set; } = [];
    public int? VisionCapRemainder { get; set; }
    public List<LiveUnitState> Units { get; set; } = [];
    public DateTimeOffset? LastRecognizedAt { get; set; }
    public List<string> Warnings { get; set; } = [];
}

public sealed record LiveUnitState
{
    public string Uid { get; set; } = "";
    public string OpId { get; set; } = "";
    public string OpName { get; set; } = "";
    public int Tier { get; set; }
    public UnitZone Zone { get; set; }
    public int? X { get; set; }
    public int? Y { get; set; }
    public int? BenchIndex { get; set; }
    public bool FacingLocked { get; set; }
    public FacingDirection Facing { get; set; } = FacingDirection.Right;
    public UnitQuality Quality { get; set; }
    public bool EliteLocked { get; set; }
    public List<string> Equipment { get; set; } = [];
    public bool EquipmentLocked { get; set; }
    public bool TraitDisabled { get; set; }
    public double IdentityConfidence { get; set; }
    public IdentityStatus IdentityStatus { get; set; }
    public string SourceTag { get; set; } = "";

    [JsonExtensionData]
    public Dictionary<string, JsonElement>? ExtensionData { get; set; }
}
