using System.Text.Json;
using System.Text.Json.Serialization;

namespace ArkWei.Core.Models;

public sealed record StaticBoardState
{
    public string? Name { get; set; }
    public string? MapId { get; set; }
    public int Round { get; set; } = 1;
    public int? Funds { get; set; }
    public string? StrategyId { get; set; }
    public string? StrategyTargetUid { get; set; }
    public Dictionary<string, int> InitialStacks { get; set; } = [];
    public int? VisionCapRemainder { get; set; }
    public List<LiveUnitState> Units { get; set; } = [];

    [JsonExtensionData]
    public Dictionary<string, JsonElement>? ExtensionData { get; set; }
}

public sealed record PresetRecord
{
    public string Id { get; set; } = Guid.NewGuid().ToString("N");
    public string? Name { get; set; }
    public DateTimeOffset CreatedAt { get; set; } = DateTimeOffset.UtcNow;
    public StaticBoardState State { get; set; } = new();
}

public sealed record ReplayRecord
{
    public string Id { get; set; } = Guid.NewGuid().ToString("N");
    public string? Name { get; set; }
    public DateTimeOffset CreatedAt { get; set; } = DateTimeOffset.UtcNow;
    public StaticBoardState State { get; set; } = new();
}

public sealed record OperatorMemoryEntry
{
    public FacingDirection Facing { get; set; } = FacingDirection.Right;
    public UnitQuality Quality { get; set; }
    public bool EliteLocked { get; set; }
    public List<string> Equipment { get; set; } = [];
    public bool EquipmentLocked { get; set; }
    public bool TraitDisabled { get; set; }
}

public sealed record OperatorMemoryStoreData
{
    public Dictionary<string, OperatorMemoryEntry> Operators { get; set; } = [];
}
