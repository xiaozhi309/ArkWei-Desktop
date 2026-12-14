import { isEasyToCapOperator } from "./skillCycles.mjs";
import { GAME_DATA } from "./vendor/arkwei-core/data.mjs";
import {
  BOND_GRANT_EQUIPS,
  DIRECTIONS,
  getBond,
  getEquipment,
  getOperator,
  isAtFacingOffset,
  isInSurrounding8,
  simulateRound,
  toggleUnitIsomorphismBond,
} from "./vendor/arkwei-core/engine.mjs";
import { optimizeBoardLayout } from "./vendor/arkwei-core/optimizer.mjs";
import { calculateRoundRewards } from "./vendor/arkwei-core/rewards.mjs";

export const ARROWS = { up: "↑", down: "↓", left: "←", right: "→" };
export const CLOCKWISE_NEXT = { up: "right", right: "down", down: "left", left: "up" };
export const STACKABLE_BONDS = GAME_DATA.bonds.filter(bond => bond.stackable);
export const QUICK_EQUIPMENT = GAME_DATA.equipment.filter(item =>
  !item.consumable && (/卫戍推荐信|多功能补剂/.test(item.name)
    || (item.effects ?? []).some(effect => /layer|stack/.test(effect.key) && !item.grantsBond)));
export const escapeHtml = value => String(value ?? "").replace(/[&<>"']/g,
  char => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[char]);

export function operatorAvatar(opOrId) {
  const id = typeof opOrId === "string" ? opOrId : opOrId?.id;
  if (id) return `./assets/operators/${encodeURIComponent(id)}.webp`;
  return typeof opOrId === "object" ? opOrId?.avatar ?? "" : "";
}

export function toBoardState(live) {
  return {
    ...structuredClone(live),
    boardCols: live.boardCols ?? 7,
    boardRows: live.boardRows ?? 4,
    maxPopulation: live.maxPopulation ?? 9,
    units: live.units.map(unit => ({
      ...structuredClone(unit),
      x: unit.zone === "board" ? unit.x : null,
      y: unit.zone === "board" ? unit.y : null,
    })),
  };
}

export function elitePatch(unit) {
  return { quality: unit.quality === "elite" ? "initial" : "elite", eliteLocked: true };
}

export function identityPatch(opId) {
  const op = getOperator(opId);
  if (!op) throw new Error("未知干员");
  return { opId, opName: op.name, tier: op.tier, locked: true, identityStatus: "locked", identityConfidence: 1 };
}

export function toggleEquipment(unit, id) {
  const equipped = unit.equipment ?? [];
  if (equipped.includes(id)) return equipped.filter(item => item !== id);
  const item = getEquipment(id);
  const slots = getOperator(unit.opId)?.states[unit.quality]?.slots ?? 2;
  if (!item || item.consumable || equipped.length >= slots) return equipped;
  return [...equipped, id];
}

export function buildUnitOptions(unit, activeIds) {
  const native = getOperator(unit.opId)?.states[unit.quality]?.bonds ?? [];
  const converts = [...BOND_GRANT_EQUIPS.keys()].filter(id => !native.includes(id)).map(id => ({
    id, name: getBond(id).name, active: activeIds.includes(id),
    selected: (unit.equipment ?? []).some(item => getEquipment(item)?.grantsBond === id)
      && (unit.equipment ?? []).some(item => getEquipment(item)?.copiesEquipmentBonds),
    equipment: toggleUnitIsomorphismBond(unit, id),
  })).sort((a, b) => Number(b.active) - Number(a.active));
  return { converts, equipment: QUICK_EQUIPMENT };
}

export function rankTargets(sim) {
  const summaries = STACKABLE_BONDS.map(({ id }) => sim.summaryByBond[id]);
  return summaries.filter(item => item.active || item.totalGain > 0)
    .sort((a, b) => Number(b.active) - Number(a.active) || b.totalGain - a.totalGain);
}

export function computeCellHighlights(sim, selectedUid) {
  const targets = new Set();
  const sources = new Set();
  if (!sim || !selectedUid) return { targets, sources };
  const sel = sim.fieldUnits?.find(u => u.uid === selectedUid);
  if (!sel || !sel.hasPos) return { targets, sources };

  const checkAffects = (giver, rec) => {
    if (giver.traitDisabled || !giver.hasPos || !rec.hasPos || giver.uid === rec.uid) return false;
    const allTraits = [...(giver.prepTraits ?? []), ...(giver.battleTraits ?? [])];
    for (const t of allTraits) {
      const p = t.params || {};
      const eff = t.effectType || "";
      if (t.recipientTrait && !p.check_bond_id && isAtFacingOffset(giver, rec, 1)) return true;
      if (p.key?.endsWith("bondstackmax")) {
        if (p.range_id === "1-1" && isAtFacingOffset(giver, rec, 1)) return true;
        if (p.range_id === "x-4" && isInSurrounding8(giver, rec)) return true;
      }
      if (p.bond_type === "bond_allinrange" && isAtFacingOffset(giver, rec, -1)) return true;
      if (eff === "SERVER_ADD_BOND_POSITION" || eff === "SERVER_ADD_BOND_POSITION_COUNT_SELL_PRICE") {
        const off = p.dir === "behind" ? -1 : 1;
        if (isAtFacingOffset(giver, rec, off)) return true;
      }
      if (eff === "SERVER_TRIGGER_ANOTHER" || eff === "SERVER_TRIGGER_FRONT_COUNT" || eff === "SERVER_FRONT_SAME_EFFECT_PREP_FIN") {
        if (isAtFacingOffset(giver, rec, 1) || (p.count === 2 && isAtFacingOffset(giver, rec, 2))) return true;
      }
    }
    return false;
  };

  if (!sel.traitDisabled) {
    const allTraits = [...(sel.prepTraits ?? []), ...(sel.battleTraits ?? [])];
    const dir = DIRECTIONS[sel.facing] || DIRECTIONS.right;
    for (const t of allTraits) {
      const p = t.params || {};
      const eff = t.effectType || "";
      if ((t.recipientTrait && !p.check_bond_id) || p.range_id === "1-1" || eff === "SERVER_FRONT_SAME_EFFECT_PREP_FIN") {
        targets.add(`${sel.x + dir.dx},${sel.y + dir.dy}`);
      }
      if (eff === "SERVER_TRIGGER_FRONT_COUNT" || eff === "SERVER_TRIGGER_ANOTHER") {
        targets.add(`${sel.x + dir.dx},${sel.y + dir.dy}`);
        if (p.count === 2) targets.add(`${sel.x + dir.dx * 2},${sel.y + dir.dy * 2}`);
      }
      if (p.bond_type === "bond_allinrange") {
        targets.add(`${sel.x - dir.dx},${sel.y - dir.dy}`);
      }
      if (eff === "SERVER_ADD_BOND_POSITION" || eff === "SERVER_ADD_BOND_POSITION_COUNT_SELL_PRICE") {
        const off = p.dir === "behind" ? -1 : 1;
        targets.add(`${sel.x + dir.dx * off},${sel.y + dir.dy * off}`);
      }
      if (p.range_id === "x-4" && p.key?.endsWith("bondstackmax")) {
        for (let dy = -1; dy <= 1; dy++) {
          for (let dx = -1; dx <= 1; dx++) {
            if (dx !== 0 || dy !== 0) targets.add(`${sel.x + dx},${sel.y + dy}`);
          }
        }
      }
    }
  }

  for (const other of sim.fieldUnits) {
    if (other.uid === sel.uid || !other.hasPos) continue;
    if (checkAffects(other, sel)) sources.add(`${other.x},${other.y}`);
  }
  return { targets, sources };
}

export function placementChanges(before, after) {
  const originals = new Map(before.units.filter(unit => unit.zone === "board").map(unit => [unit.uid, unit]));
  const units = after.units.flatMap(unit => {
    const original = originals.get(unit.uid);
    if (!original || unit.zone !== "board") return [];
    const moved = unit.x !== original.x || unit.y !== original.y;
    const rotated = unit.facing !== original.facing;
    return moved || rotated ? [{
      uid: unit.uid, name: getOperator(unit.opId)?.name ?? original.opName ?? unit.opId,
      from: original, to: unit, moved, rotated,
    }] : [];
  });
  return { units, strategyChanged: (before.strategyTargetUid ?? "") !== (after.strategyTargetUid ?? "") };
}

function rewardChanges(before, after) {
  const flatten = reward => Object.values(reward.cards).flat();
  const key = card => JSON.stringify([card.bondId, card.label, card.threshold]);
  const prior = new Map(flatten(before).map(card => [key(card), card]));
  return flatten(after).flatMap(card => {
    const original = prior.get(key(card));
    if (original?.endText === card.endText) return [];
    const delta = original?.endValue != null && card.endValue != null && /\d/.test(card.endText)
      ? card.endValue - original.endValue : null;
    const percent = card.endText.endsWith("%");
    const magnitude = delta == null ? null : Number((delta * (percent ? 100 : 1)).toFixed(6));
    const deltaLabel = magnitude
      ? `${magnitude > 0 ? "+" : "−"}${Math.abs(magnitude)}${percent ? " 个百分点" : ""}` : null;
    return [{ ...card, beforeText: original?.endText ?? "—", deltaLabel }];
  });
}

const easyRecipients = new Set(GAME_DATA.operators.filter(op => isEasyToCapOperator(op.id)).map(op => op.id));

export function poorGrants(sim) {
  const donors = new Set();
  for (const unit of sim.fieldUnits) {
    const grants = sim.unitBuffs.get(unit.uid)?.grants;
    if (grants?.length && !easyRecipients.has(unit.opId)) {
      for (const { donor } of grants) if (donor.opId === "char_171_bldsk") donors.add(donor.uid);
    }
  }
  return donors;
}

export function optimizeLivePlacement(live, targetBond) {
  const before = toBoardState(live);
  before.units = before.units.filter(unit => unit.zone === "board");
  if (before.units.some(unit => !getOperator(unit.opId))) throw new Error("请先纠正上阵干员身份，再比较站位");
  before.targetBond = targetBond;
  const originalSim = simulateRound(before);
  // Do not reward unreliable grants during search. Restore real events for the report.
  const search = structuredClone(before);
  if (search.units.some(u => u.opId === "char_171_bldsk")) {
    for (const u of search.units) {
      if (!easyRecipients.has(u.opId)) u.customEvents = {...u.customEvents, casts: 0};
    }
  }
  const { state } = optimizeBoardLayout(search);
  for (const u of state.units) {
    const original = before.units.find(v => v.uid === u.uid);
    if ("customEvents" in original) u.customEvents = original.customEvents;
    else delete u.customEvents;
  }
  // Break ties against pointing at a hard recipient, even if no easy one is adjacent.
  for (const uid of poorGrants(simulateRound(state))) {
    const donor = state.units.find(u => u.uid === uid);
    if (donor.pinFacing || donor.facingLocked) continue;
    const initial = donor.facing;
    let best = -1, facing = initial;
    for (const dir of Object.keys(DIRECTIONS)) {
      donor.facing = dir;
      const trial = simulateRound(state);
      if (poorGrants(trial).has(uid)) continue;
      const score = (trial.summaryByBond[targetBond]?.totalGain ?? 0) * 100000 +
        Object.values(trial.summaryByBond).reduce((sum,b) => sum + b.totalGain, 0);
      if (score > best) { best = score; facing = dir; }
    }
    donor.facing = facing;
  }
  const sim = simulateRound(state);
  const rewards = { round: before.round, visionCapRemainder: before.visionCapRemainder };
  return {
    state,
    sim,
    ...placementChanges(before, state),
    current: originalSim.summaryByBond[targetBond],
    optimal: sim.summaryByBond[targetBond],
    rewards: rewardChanges(calculateRoundRewards(originalSim, rewards), calculateRoundRewards(sim, rewards)),
  };
}
