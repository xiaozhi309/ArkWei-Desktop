namespace ArkWei.Core.Models;

public enum BanReadStatus { Unread, Partial, Complete }
public enum RoundSource { Unknown, Recognized, Previous, Manual, Inferred }

// Slot is the absolute list position within Group, never the viewport index.
public sealed record BanSlot(string Group, int Slot, string? OpId = null,
    bool Suggested = false, bool Manual = false);

public sealed record MatchInfo
{
    public List<string> CoreBonds { get; init; } = [];
    public List<string> ExtraBonds { get; init; } = [];
    public List<string> IncompleteBonds { get; init; } = [];
    public List<string> FullBonds { get; init; } = [];
    public string? BossId { get; init; }
    public BanReadStatus Status { get; init; }
    public List<string> RejectedIds { get; init; } = [];
    public List<BanSlot> Slots { get; init; } = [];
    public IEnumerable<string> ConfirmedIds => Slots
        .Where(s => !s.Suggested && !string.IsNullOrWhiteSpace(s.OpId))
        .Select(s => s.OpId!).Distinct();

    public MatchInfo Merge(MatchInfo page)
    {
        var slots = Slots.ToDictionary(s => (s.Group, s.Slot));
        var rejected = RejectedIds.ToHashSet();
        // For a scrolled group whose title is off screen, only trust a unique offset
        // supported by an already confirmed portrait in the same column.
        var anchors = (from next in page.Slots
                       where next.Group == "unknown" && !next.Suggested && next.OpId != null
                       from prior in Slots
                       where prior.OpId == next.OpId && !prior.Suggested && prior.Group != "manual"
                           && (prior.Slot-next.Slot)%7 == 0
                       select (prior.Group, Offset:prior.Slot-next.Slot)).Distinct().ToArray();
        foreach (var observation in page.Slots)
        {
            var item = observation;
            if (!item.Manual && item.Group == "unknown" && anchors.Length == 1)
                item = item with { Group = anchors[0].Group, Slot = item.Slot + anchors[0].Offset };
            if (!item.Manual && item.OpId is { } recognized && rejected.Contains(recognized)) continue;
            if (item.OpId != null && !item.Suggested && item.Group != "unknown")
            {
                foreach (var duplicate in slots.Values.Where(s=>s.Group=="unknown" && !s.Manual && s.OpId==item.OpId).ToList())
                    slots.Remove((duplicate.Group,duplicate.Slot));
            }
            var key = (item.Group, item.Slot);
            if (slots.TryGetValue(key, out var old) && !item.Manual &&
                (old.Manual || item.OpId is null || (!old.Suggested && old.OpId != null && item.Suggested)))
                continue;
            if (item.Manual)
            {
                if (old?.OpId is { } previous && previous != item.OpId && !old.Suggested)
                {
                    rejected.Add(previous);
                    foreach (var duplicate in slots.Values.Where(s=>s.OpId==previous).ToList())
                        slots.Remove((duplicate.Group,duplicate.Slot));
                }
                if (item.OpId != null) rejected.Remove(item.OpId);
            }
            slots[key] = item;
        }
        var status = (BanReadStatus)Math.Max((int)Status, (int)page.Status);
        if (slots.Count > 0 && (status == BanReadStatus.Unread ||
            slots.Values.Any(s => s.Suggested || string.IsNullOrWhiteSpace(s.OpId))))
            status = BanReadStatus.Partial;
        return new()
        {
            CoreBonds = CoreBonds.Union(page.CoreBonds).ToList(),
            ExtraBonds = ExtraBonds.Union(page.ExtraBonds).ToList(),
            IncompleteBonds = IncompleteBonds.Except(page.FullBonds).Union(page.IncompleteBonds).ToList(),
            FullBonds = FullBonds.Except(page.IncompleteBonds).Union(page.FullBonds).ToList(),
            BossId = page.BossId ?? BossId,
            Status = status,
            RejectedIds = rejected.ToList(),
            Slots = slots.Values.ToList()
        };
    }
}
