namespace ArkWei.Core.Models;

public sealed record RecognitionSnapshot
{
    public MatchInfo? MatchPage { get; init; }
    public bool TerminalRoundConfirmed { get; init; }
    public bool Connected { get; set; }
    public bool InPrepPhase { get; set; }
    public string? MapId { get; set; }
    public string? RawMapCode { get; set; }
    public int? Round { get; set; }
    public int? Funds { get; set; }
    public string? StrategyId { get; set; }
    public List<RecognizedCell> Cells { get; set; } = [];
    public List<RecognizedBenchSlot> BenchSlots { get; set; } = [];
    public List<RecognizedCovenant> Covenants { get; set; } = [];
    public RecognizedDetailPanel? DetailPanel { get; set; }
    public DateTimeOffset CapturedAt { get; set; } = DateTimeOffset.UtcNow;
    public List<string> Warnings { get; set; } = [];
}

public abstract record RecognizedSlot
{
    public bool Occupied { get; set; }
    public string? OpId { get; set; }
    public string? OpName { get; set; }
    public int? Tier { get; set; }
    public UnitQuality? Quality { get; set; }
    public double Confidence { get; set; }
    public string? SourceTag { get; set; }
}

public sealed record RecognizedCell : RecognizedSlot
{
    public int X { get; set; }
    public int Y { get; set; }
}

public sealed record RecognizedBenchSlot : RecognizedSlot
{
    public int BenchIndex { get; set; }
}

public sealed record RecognizedCovenant(string BondId, int Stacks, double Confidence = 0, bool HasLayers = true, int? Level = null);

public sealed record RecognizedDetailPanel
{
    public int? BoardRow { get; init; }
    public string? OpId { get; set; }
    public string? OpName { get; set; }
    public List<string> Equipment { get; set; } = [];
    public double Confidence { get; set; }
}

public sealed record CaptureStatus
{
    public bool Connected { get; set; }
    public string Mode { get; set; } = "auto";
    public string? Hwnd { get; set; }
    public string? WindowTitle { get; set; }
    public bool AutoDetected { get; set; } = true;
    public string? Message { get; set; }
    public DateTimeOffset? LastCapturedAt { get; set; }
}

public sealed record CandidateWindowInfo(string Hwnd, string Title, string ProcessName, int Width, int Height, bool IsSelected);
