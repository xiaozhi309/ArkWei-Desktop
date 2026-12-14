import { GAME_DATA } from "./data.mjs";
import { getBattlefieldMap } from "./maps.mjs";

export const DIRECTIONS = {
  up: { dx: 0, dy: -1, label: "上", arrow: "↑" },
  down: { dx: 0, dy: 1, label: "下", arrow: "↓" },
  left: { dx: -1, dy: 0, label: "左", arrow: "←" },
  right: { dx: 1, dy: 0, label: "右", arrow: "→" },
};

export const EVENT_LABELS = {
  casts: "开启技能",
  sleepStun: "沉睡/眩晕",
  deploy: "干员部署",
  kills: "本人击倒",
  nearKills: "范围内敌倒",
  element: "元素爆发",
  freeze: "范围内冻结",
  fear: "范围内恐惧",
  nearDeploy: "范围内友方部署",
  falls: "本人倒地/替换",
  switches: "倒地召援",
  gearHits: "补剂造成伤害",
  gain: "获得干员触发",
};

const BATTLE_EVENT_MAP = {
  gar_event_battlestart: "start",
  gar_event_onstart: "deploy",
  gar_event_useskill: "casts",
  gar_event_selfkillenemy: "kills",
  gar_event_enemykilled_inrange: "nearKills",
  gar_event_allyenemy_sleepstun_inrange: "sleepStun",
  gar_event_enemy_epbreak_inrange: "element",
  gar_event_onstart_inrange: "nearDeploy",
  gar_event_selfdead: "falls",
};

const SERVER_STACK_TYPES = new Set([
  "SERVER_ADD_BOND",
  "SERVER_ADD_BOND_CHESS_ALL",
  "SERVER_ADD_BOND_UPGRADE_LAYER",
  "SERVER_ADD_BOND_METHOD",
  "SERVER_ADD_BOND_ACTIVATED_MOST_LAYER",
  "SERVER_ADD_BOND_POSITION",
  "SERVER_ADD_BOND_POSITION_COUNT_SELL_PRICE",
  "SERVER_ADD_ACTIVATED_BOND_BY_ALIVE_CHAR",
  "SERVER_ADD_BOND_BOARD_EQUIP_CHAR",
  "SERVER_ADD_BOND_IN_HAND",
  "SERVER_ADD_BOND_BOARD_SELL_PRICE",
  "SERVER_SELF_SELL_PRICE_DELTA",
  "SERVER_ADD_BOND_ROUND_COIN_COST",
  "SERVER_ADD_REFRESH_CNT_MULTIPLIER_BOND_LAYER",
  "SERVER_GAIN_BOND_LAYER_BY_REFRESH_CNT",
  "SERVER_CONVERT_TEMP_BOND",
  "SERVER_CONVERT_TEMP_BOND_BY_BOND_CHAR",
  "SERVER_TRIGGER_ANOTHER",
  "SERVER_TRIGGER_FRONT_COUNT",
  "SERVER_FRONT_SAME_EFFECT_PREP_FIN",
]);

// Quick lookup maps
const OP_MAP = new Map(GAME_DATA.operators.map((op) => [op.id, op]));
const BOND_MAP = new Map(GAME_DATA.bonds.map((b) => [b.id, b]));
const EQUIP_MAP = new Map(GAME_DATA.equipment.map((eq) => [eq.id, eq]));
const STRATEGY_MAP = new Map(GAME_DATA.strategies.map((s) => [s.id, s]));

// Map each convertible bondId -> default base & advanced equipment id
export const ISOMORPHISM_ITEM_ID = "chess_item_6_03_e_a";
export const BOND_GRANT_EQUIPS = (() => {
  const map = new Map();
  for (const eq of GAME_DATA.equipment) {
    if (!eq.grantsBond) continue;
    const cur = map.get(eq.grantsBond) || { base: null, advanced: null, all: [] };
    cur.all.push(eq);
    if (eq.quality === "base" && !cur.base) cur.base = eq;
    if (eq.quality === "advanced" && !cur.advanced) cur.advanced = eq;
    map.set(eq.grantsBond, cur);
  }
  return map;
})();

export function getOperator(opId) {
  return OP_MAP.get(opId) || null;
}

export function getBond(bondId) {
  return BOND_MAP.get(bondId) || null;
}

export function getEquipment(eqId) {
  return EQUIP_MAP.get(eqId) || null;
}

export function getStrategy(strategyId) {
  return STRATEGY_MAP.get(strategyId) || null;
}

export function splitIds(str) {
  return typeof str === "string" ? str.split(",").map((s) => s.trim()).filter(Boolean) : [];
}

export function applyRounding(value, mode = "ceil") {
  // Precision guard against IEEE-754 drift (e.g. 10 * 1.7000000000000002 -> 17)
  const clean = Number(value.toFixed(9));
  if (mode === "floor") return Math.floor(clean);
  if (mode === "round") return Math.round(clean);
  return Math.ceil(clean);
}

export function classifyTrait(trait) {
  const p = trait.params || {};
  if (trait.recipientTrait?.params?.extra_cnt) return "extra";
  if (trait.recipientTrait?.params?.bond_add_type === "by_count") return "grant";
  if (p.key?.endsWith("bondstackmax") && (p.max_factor || p.max_add)) return "cap";
  if (p.ex_bond_cnt && p.key?.endsWith("ursusexbondcnt")) return "ursus";
  if (p.bond_add_type === "by_count") return "battle";
  if (SERVER_STACK_TYPES.has(trait.effectType)) return "server";
  return null;
}

export function getBattleEventKey(params = {}) {
  if (params.switch_bond_id) return "switches";
  if (params.garrison_event_key === "gar_event_enemy_abflag_inrange") {
    return params.check_ab_flag === 33 ? "fear" : "freeze";
  }
  if (BATTLE_EVENT_MAP[params.garrison_event_key]) {
    return BATTLE_EVENT_MAP[params.garrison_event_key];
  }
  if (params.temp_stack_count_add) return "gearHits";
  return "";
}

/**
 * Helper to toggle Isomorphism (变形同构体 + 盟约信物) on a unit copy
 */
export function toggleUnitIsomorphismBond(unit, bondId) {
  const op = getOperator(unit.opId);
  if (!op) return unit.equipment || [];
  const state = op.states[unit.quality || "elite"];
  const maxSlots = state.slots ?? 2;
  if (state.bonds.includes(bondId)) return unit.equipment || [];

  const grantEntry = BOND_GRANT_EQUIPS.get(bondId);
  const grantItem = grantEntry?.base || grantEntry?.advanced;
  if (!grantItem || maxSlots < 2) return unit.equipment || [];

  let eqIds = [...(unit.equipment || [])].filter((id) => EQUIP_MAP.has(id));
  const hasIso = eqIds.some((id) => EQUIP_MAP.get(id)?.copiesEquipmentBonds);
  const existingIdx = eqIds.findIndex((id) => EQUIP_MAP.get(id)?.grantsBond === bondId);

  if (hasIso && existingIdx >= 0) {
    // Remove this converted bond
    eqIds.splice(existingIdx, 1);
    const stillHasGrant = eqIds.some((id) => EQUIP_MAP.get(id)?.grantsBond);
    if (!stillHasGrant) {
      eqIds = eqIds.filter((id) => !EQUIP_MAP.get(id)?.copiesEquipmentBonds);
    }
    return eqIds;
  }

  // Ensure变形同构体 is equipped
  if (!hasIso) {
    eqIds.unshift(ISOMORPHISM_ITEM_ID);
  }
  if (existingIdx < 0) {
    if (eqIds.length < maxSlots) {
      eqIds.push(grantItem.id);
    } else {
      // Replace the last bond-granting or non-iso slot
      let replaceIdx = -1;
      for (let i = eqIds.length - 1; i >= 0; i--) {
        if (!EQUIP_MAP.get(eqIds[i])?.copiesEquipmentBonds) {
          replaceIdx = i;
          break;
        }
      }
      if (replaceIdx >= 0) eqIds[replaceIdx] = grantItem.id;
    }
  }
  return eqIds.slice(0, maxSlots);
}

/**
 * Spatial check: is `receiver` at `offset` steps in `source`'s facing direction?
 * offset = 1 -> 身前一格; offset = 2 -> 身前两格; offset = -1 -> 身后一格
 */
export function isAtFacingOffset(source, receiver, offset = 1) {
  if (!source.hasPos || !receiver.hasPos || source.uid === receiver.uid) return false;
  const dir = DIRECTIONS[source.facing] || DIRECTIONS.right;
  return source.x + dir.dx * offset === receiver.x && source.y + dir.dy * offset === receiver.y;
}

/**
 * Spatial check: is `receiver` in `source`'s 8-surrounding tiles (Chebyshev distance === 1)?
 */
export function isInSurrounding8(source, receiver) {
  if (!source.hasPos || !receiver.hasPos || source.uid === receiver.uid) return false;
  return Math.max(Math.abs(source.x - receiver.x), Math.abs(source.y - receiver.y)) === 1;
}

export const MAX_ROUND = 15;
export const MAX_POPULATION = 9;
export const MAX_COVENANT_STACKS = 999;
export const BASE_SALE_PRICE = 1;

export function getUnitSalePriceMeta(op, quality = "elite", traitDisabled = false) {
  const prepQuality = quality === "initial" ? "initial" : "elite";
  const traits = traitDisabled ? [] : (op?.states?.[prepQuality]?.traits || []);
  const fixedTrait = traits.find(
    (t) => t.effectType === "SERVER_SELF_SELL_PRICE_FIXED" && Number.isFinite(t.params?.price)
  );
  const deltaTrait = traits.find(
    (t) => t.effectType === "SERVER_SELF_SELL_PRICE_DELTA" && Number.isFinite(t.params?.count)
  );
  const defaultSalePrice = fixedTrait ? fixedTrait.params.price : BASE_SALE_PRICE;
  const growthDelta = deltaTrait ? deltaTrait.params.count : 0;
  const maxSalePrice = deltaTrait ? BASE_SALE_PRICE + (deltaTrait.params?.max || 0) : null;
  return {
    defaultSalePrice,
    isFixedTrait: Boolean(fixedTrait),
    isGrowthTrait: Boolean(deltaTrait),
    growthDelta,
    maxSalePrice,
  };
}

export function clampInteger(value, min, max, fallback) {
  const number = typeof value === "number" || (typeof value === "string" && value.trim())
    ? Number(value)
    : NaN;
  return Number.isNaN(number) ? fallback : Math.max(min, Math.min(max, Math.trunc(number)));
}

/**
 * Main stack simulation function for a single round
 */
export function simulateRound(rawState) {
  const round = clampInteger(rawState.round, 1, MAX_ROUND, 14);
  const maxPopulation = clampInteger(rawState.maxPopulation, 1, MAX_POPULATION, MAX_POPULATION);
  const map = getBattlefieldMap(rawState.mapId);
  const boardCols = map?.cols ?? clampInteger(rawState.boardCols, 2, 8, 3);
  const boardRows = map?.rows ?? clampInteger(rawState.boardRows, 2, 8, 3);
  const disabledSet = new Set(map?.disabledCells ?? rawState.disabledCells ?? []);
  const strategy = getStrategy(rawState.strategyId) || null;
  const strategyTargetUid = rawState.strategyTargetUid || "";
  const capJumpMode = Boolean(rawState.capJumpMode ?? true);

  const rules = {
    rounding: rawState.rules?.rounding || "ceil",
    capOrder: rawState.rules?.capOrder || "mult_first",
    warfarinLastProc: rawState.rules?.warfarinLastProc || "always",
    duplicateGrantRule: rawState.rules?.duplicateGrantRule || "by_tier", // "by_tier" | "per_copy" | "highest_only"
    stackCapBoosts: rawState.rules?.stackCapBoosts !== false, // multiple M3 / VVAN / SilverAsh stack
    amiyaAfterCap: Boolean(rawState.rules?.amiyaAfterCap),
  };

  const globalEvents = {
    casts: 100,
    sleepStun: 0,
    deploy: 1,
    kills: 0,
    nearKills: 0,
    element: 0,
    freeze: 0,
    fear: 0,
    nearDeploy: 0,
    falls: 0,
    switches: 0,
    gearHits: 0,
    gain: 0,
    priorGains: 0,
    includePrep: true,
    includeNextPrepConvert: false,
    shopLevel: 0,
    refreshes: 0,
    obtained: 0,
    spent: 0,
    survivors: 0,
    ...(rawState.globalEvents || {}),
  };

  // 1. Instantiate copy records & copy labels ("华法琳 1", "华法琳 2")
  const opCounts = new Map();
  for (const u of rawState.units || []) {
    opCounts.set(u.opId, (opCounts.get(u.opId) || 0) + 1);
  }
  const opSeq = new Map();

  const units = [];
  for (const u of rawState.units || []) {
    const op = getOperator(u.opId);
    if (!op) continue;
    const seq = (opSeq.get(u.opId) || 0) + 1;
    opSeq.set(u.opId, seq);
    const hasMultiple = (opCounts.get(u.opId) || 0) > 1;
    const copyName = hasMultiple ? `${op.name} ${seq}` : op.name;

    const prepQuality = u.quality === "initial" ? "initial" : "elite";
    const tempEliteByStrategy = strategy?.id === "band_evolve" && strategyTargetUid === u.uid;
    const battleQuality = tempEliteByStrategy ? "elite" : prepQuality;

    const prepState = op.states[prepQuality];
    const battleState = op.states[battleQuality];
    const maxSlots = battleState.slots ?? 2;
    const equipObjs = (u.equipment || [])
      .map((id) => getEquipment(id))
      .filter((eq) => eq && !eq.consumable)
      .slice(0, maxSlots);

    const nativeBonds = new Set(battleState.bonds);
    const isoBonds = new Set();
    if (equipObjs.some((eq) => eq.copiesEquipmentBonds)) {
      for (const eq of equipObjs) {
        if (eq.grantsBond && !nativeBonds.has(eq.grantsBond)) {
          isoBonds.add(eq.grantsBond);
        }
      }
    }
    const allBonds = new Set([...nativeBonds, ...isoBonds]);

    const zone = u.zone === "bench" ? "bench" : "board";
    const hasPos =
      zone === "board" &&
      Number.isInteger(u.x) &&
      Number.isInteger(u.y) &&
      u.x >= 0 &&
      u.x < boardCols &&
      u.y >= 0 &&
      u.y < boardRows &&
      !disabledSet.has(`${u.x},${u.y}`);

    const saleMeta = getUnitSalePriceMeta(op, prepQuality, Boolean(u.traitDisabled));
    const salePrice = clampInteger(u.salePrice, 0, 999, saleMeta.defaultSalePrice);

    units.push({
      uid: u.uid,
      opId: op.id,
      charId: op.charId,
      opName: op.name,
      displayName: copyName,
      avatar: op.avatar,
      tier: op.tier,
      prepQuality,
      battleQuality,
      tempEliteByStrategy,
      qualityLabel: battleQuality === "elite" ? "精锐" : "普通",
      traitDisabled: Boolean(u.traitDisabled),
      zone,
      x: hasPos ? u.x : null,
      y: hasPos ? u.y : null,
      hasPos,
      facing: DIRECTIONS[u.facing] ? u.facing : "right",
      equipment: equipObjs,
      nativeBonds,
      isoBonds,
      bonds: allBonds,
      prepTraits: u.traitDisabled ? [] : prepState.traits.filter(classifyTrait),
      battleTraits: u.traitDisabled ? [] : battleState.traits.filter(classifyTrait),
      customEvents: u.customEvents || {},
      defaultSalePrice: saleMeta.defaultSalePrice,
      salePrice,
      nextSalePrice: salePrice,
      salePriceMeta: saleMeta,
    });
  }

  const fieldUnits = units.filter((u) => u.hasPos);
  const benchUnits = units.filter((u) => u.zone === "bench");
  const roster = units.filter((u) => u.hasPos || u.zone === "bench");

  // Warnings check
  const warnings = [];
  if (fieldUnits.length > maxPopulation) {
    warnings.push(`当前在场 ${fieldUnits.length} 人，已超出设定人口上限 ${maxPopulation} 人`);
  }
  const posMap = new Map();
  for (const u of fieldUnits) {
    if (u.hasPos) {
      const k = `${u.x},${u.y}`;
      if (posMap.has(k)) {
        warnings.push(`${posMap.get(k).displayName} 与 ${u.displayName} 坐标重叠 (${u.x + 1}, ${u.y + 1})`);
      }
      posMap.set(k, u);
    }
  }

  // 2. Resolve Covenant (Bond) Activation
  const bondMode = rawState.bondActivationMode || "auto"; // "auto" | "force_active" | "manual"
  const manualActiveSet = new Set(rawState.manualActiveBonds || []);
  const initialStacks = rawState.initialStacks || {};

  const harmonyActive =
    bondMode === "force_active" ||
    (bondMode === "manual" && manualActiveSet.has("maniShip")) ||
    fieldUnits.some((u) => u.bonds.has("maniShip"));

  const eliteBoardCount = fieldUnits.filter((u) => u.battleQuality === "elite").length;

  const bondViews = {};
  const totals = {};
  for (const b of GAME_DATA.bonds) {
    const pool = b.condition === "BOARD_AND_DECK" ? roster : fieldUnits;
    const matchingUnits = pool.filter((u) => u.bonds.has(b.id));
    const distinctCount =
      b.id === "suntShip"
        ? eliteBoardCount
        : new Set(matchingUnits.map((u) => u.charId)).size;
    const fieldDistinctCount =
      b.id === "suntShip"
        ? eliteBoardCount
        : new Set(fieldUnits.filter((u) => u.bonds.has(b.id)).map((u) => u.charId)).size;

    const harmonyBonus = b.category === "core" && harmonyActive && distinctCount > 0 ? 1 : 0;
    const countOffset = clampInteger(rawState.bondCountOffsets?.[b.id], 0, Number.MAX_SAFE_INTEGER, 0);
    const activationCount = distinctCount + countOffset + harmonyBonus;
    const phaseCount = b.id === "deputShip"
      ? new Set(matchingUnits.map((u) => `${u.charId}/${u.prepQuality}`)).size
      : fieldDistinctCount + harmonyBonus;

    let active = false;
    if (bondMode === "force_active") {
      active = b.id === "soloShip" ? activationCount <= 1 : true;
    } else if (bondMode === "manual") {
      active =
        manualActiveSet.has(b.id) ||
        (b.id === "soloShip" ? activationCount === 1 : activationCount >= b.minimum);
    } else {
      active = b.id === "soloShip" ? activationCount === 1 : activationCount >= b.minimum;
    }

    const hasIsoContributor = matchingUnits.some((u) => u.isoBonds.has(b.id));
    const initPerm = b.stackable ? clampInteger(initialStacks[b.id], 0, MAX_COVENANT_STACKS, 0) : 0;

    bondViews[b.id] = {
      ...b,
      distinctCount,
      countOffset,
      harmonyBonus,
      activationCount,
      phaseCount,
      active,
      hasIsoContributor,
      initialPermanent: initPerm,
    };
    totals[b.id] = {
      initial: initPerm,
      battlePerm: 0,
      battleTemp: 0,
      prepPerm: 0,
      converted: 0,
    };
  }

  // Ledger entries
  const ledger = [];
  const pushLedger = (entry) => {
    const targetBonds = [...new Set(entry.bonds || [])].filter((id) => BOND_MAP.has(id));
    if (!targetBonds.length) {
      ledger.push({ ...entry, bonds: [], appliedBonds: [], effectiveGain: 0 });
      return;
    }
    const appliedBonds = [];
    let cappedGains;
    for (const bid of targetBonds) {
      const bv = bondViews[bid];
      if (!bv.stackable) continue;
      if (entry.requiresActive !== false && !bv.active) continue;
      appliedBonds.push(bid);
      const total = totals[bid];
      const permanent = entry.permanent || 0;
      const temporary = entry.temporary || 0;
      const remaining = MAX_COVENANT_STACKS - total.initial - total.prepPerm - total.battlePerm - total.battleTemp;
      // A conversion moves stacks between the temporary and permanent totals.
      const appliedPerm = entry.phase === "convert" ? permanent : Math.min(permanent, remaining);
      const appliedTemp = entry.phase === "convert" ? temporary : Math.min(temporary, remaining - appliedPerm);
      if (appliedPerm !== permanent || appliedTemp !== temporary) {
        (cappedGains ??= {})[bid] = { permanent: appliedPerm, temporary: appliedTemp };
      }
      if (entry.phase === "prep") {
        total.prepPerm += appliedPerm;
      } else {
        total.battlePerm += appliedPerm;
        total.battleTemp += appliedTemp;
        if (entry.phase === "convert") total.converted += appliedPerm;
      }
    }
    ledger.push({
      ...entry,
      bonds: targetBonds,
      appliedBonds,
      ...(cappedGains ? { cappedGains } : {}),
      inactiveBlocked:
        entry.requiresActive !== false &&
        targetBonds.some((id) => bondViews[id]?.stackable) &&
        appliedBonds.length === 0,
    });
  };

  function getUnitEventCount(unit, eventKey, minRequired = null) {
    if (eventKey === "start") return 1;
    let custom = unit.customEvents?.[eventKey];
    if (eventKey === "casts") {
      custom = clampInteger(custom, 0, 999, null);
      if (custom !== null) return custom;
    }
    const base = custom != null && custom !== "" ? Number(custom) : Number(globalEvents[eventKey] ?? 0);
    if (capJumpMode && minRequired != null) {
      return Math.max(base, minRequired);
    }
    return Math.max(0, base);
  }

  function resolveTraitTargetBonds(trait, ownBonds, kind) {
    const p = trait.params || {};
    if (kind === "ursus") return ["ursusShip"];
    if (kind === "cap") return splitIds(p.filter_bond_ids);
    const fixed = splitIds(p.bond_id ?? p.bond ?? trait.recipientTrait?.params?.bond_id);
    if (fixed.length && fixed[0] !== "SELF") return fixed;
    if (
      ["bond_self", "bond_allinrange"].includes(p.bond_type) ||
      p.bond === "SELF" ||
      trait.effectType === "SERVER_ADD_BOND_CHESS_ALL"
    ) {
      return [...ownBonds];
    }
    return [];
  }

  // =========================================================================
  // 3. PREP & ACQUISITION PHASE SETTLEMENT (休整叠层)
  // =========================================================================
  const gainHistory = new Map();

  function runAcquisition(unit, trait, donor = unit, overrideCount = null, tagOverride = null) {
    const p = trait.params || {};
    const count = overrideCount != null ? overrideCount : getUnitEventCount(unit, "gain");
    if (count <= 0) return;

    const investView = bondViews.investShip;
    const currentInvestLayers =
      totals.investShip.initial + totals.investShip.prepPerm + totals.investShip.battlePerm;
    const investBoosts =
      investView?.active
        ? investView.effects.filter((e) => e.params?.event === "SERVER_GAIN")
        : [];

    const ids = resolveTraitTargetBonds(trait, unit.bonds, "server");
    const histKey = `${unit.uid}/${trait.id}`;
    const seen = gainHistory.get(histKey) || 0;
    const per = p.add_method === "shoplv" ? globalEvents.shopLevel * (p.multi || 1) : (p.count || 0);
    const isUpgrading = trait.effectType === "SERVER_ADD_BOND_UPGRADE_LAYER";

    let uses = 0;
    let permanent = 0;
    for (let i = 0; i < count; i++) {
      const layersNow = currentInvestLayers + (ids.includes("investShip") ? permanent : 0);
      let multTimes = 1;
      for (const b of investBoosts) {
        if ((b.params?.layer ?? 0) <= layersNow) multTimes = b.params?.count ?? 1;
      }
      for (let j = 0; j < multTimes; j++) {
        if (isUpgrading) {
          const step = Math.min(p.max_count || 7, (globalEvents.priorGains || 0) + seen + uses);
          permanent += per + (p.delta_count || 1) * step;
        } else {
          permanent += per;
        }
        uses++;
      }
    }
    if (isUpgrading) gainHistory.set(histKey, seen + uses);

    // Note: <获得时> traits specifying "无需激活盟约" (SERVER_ADD_BOND_CHESS_ALL or SERVER_ADD_BOND on SERVER_GAIN) work even before activation!
    pushLedger({
      phase: "prep",
      stageLabel: tagOverride || "获得叠层",
      actorUid: donor.uid,
      actorName: donor.displayName,
      actorQuality: donor.prepQuality === "elite" ? "精锐" : "普通",
      receiverUid: unit.uid,
      receiverName: unit.displayName,
      bonds: ids,
      requiresActive: false,
      uses,
      per,
      permanent,
      temporary: 0,
      formulaText:
        uses > count
          ? `触发 ${count} 次（投资人扩倍为 ${uses} 次）× +${per}`
          : `获得触发 ${uses} 次 × +${per}`,
    });
  }

  function runPrepTrait(unit, trait, stageLabel, donor = unit) {
    const p = trait.params || {};
    const eff = trait.effectType;
    if (unit.zone === "bench" && p.conditionkey === "character_target_inboard") {
      return;
    }

    // Growth sell price traits (宴 / 海沫): advance next-round sell price up to cap.
    if (eff === "SERVER_SELF_SELL_PRICE_DELTA") {
      const delta = p.count || 0;
      const maxSale = BASE_SALE_PRICE + (p.max || 0);
      if (delta > 0 && unit.nextSalePrice < maxSale) {
        unit.nextSalePrice = Math.min(maxSale, unit.nextSalePrice + delta);
      }
      return;
    }

    // Positional trigger / copy traits (铃兰 / 塞雷娅) - NO recursive chaining!
    if (
      eff === "SERVER_TRIGGER_ANOTHER" ||
      eff === "SERVER_TRIGGER_FRONT_COUNT" ||
      eff === "SERVER_FRONT_SAME_EFFECT_PREP_FIN"
    ) {
      const matched = fieldUnits.filter(
        (other) => isAtFacingOffset(unit, other, 1) || (p.count === 2 && isAtFacingOffset(unit, other, 2))
      );
      for (const other of matched) {
        // Notice: even if `other` has traitDisabled, check `other`'s raw state traits? No, if disabled, skip.
        for (const copied of other.prepTraits) {
          if (eff === "SERVER_FRONT_SAME_EFFECT_PREP_FIN") {
            if (copied.trigger === "SERVER_PREP_FIN" && copied.effectType !== eff) {
              runPrepTrait(unit, copied, `${stageLabel}·复制(${other.displayName})`, donor);
            }
          } else if (copied.trigger === "SERVER_GAIN") {
            runAcquisition(other, copied, donor, 1, `${stageLabel}·触发获得(${other.displayName})`);
          }
        }
      }
      return;
    }

    // Positional direct bond add (空弦 / 帕拉斯 / 渡桥 / 青枳 / 旅骨)
    if (eff === "SERVER_ADD_BOND_POSITION" || eff === "SERVER_ADD_BOND_POSITION_COUNT_SELL_PRICE") {
      const offset = p.dir === "behind" ? -1 : 1;
      const adjacent = fieldUnits.find((other) => isAtFacingOffset(unit, other, offset));
      const targets = [unit, adjacent].filter(Boolean);
      const isSale = eff.endsWith("SELL_PRICE");
      for (const rec of targets) {
        const amount = isSale ? (rec.salePrice || 0) * (p.multi || 1) : (p.count || 0);
        if (amount <= 0) continue;
        const targetLabel = rec.uid === unit.uid ? "自身" : `对位 → ${rec.displayName}`;
        pushLedger({
          phase: "prep",
          stageLabel,
          actorUid: donor.uid,
          actorName: donor.displayName,
          actorQuality: donor.prepQuality === "elite" ? "精锐" : "普通",
          receiverUid: rec.uid,
          receiverName: rec.displayName,
          bonds: [...rec.bonds],
          requiresActive: true,
          uses: 1,
          per: amount,
          permanent: amount,
          temporary: 0,
          formulaText: isSale
            ? `${targetLabel}（售价 ${rec.salePrice} × ${p.multi || 1}）`
            : `${targetLabel} +${amount}`,
        });
      }
      return;
    }

    // Reserve / bench target (淬羽赫默)
    if (eff === "SERVER_ADD_BOND_IN_HAND") {
      const per = p.count ?? p.multi ?? p.layer ?? 0;
      for (const rec of benchUnits) {
        pushLedger({
          phase: "prep",
          stageLabel,
          actorUid: donor.uid,
          actorName: donor.displayName,
          actorQuality: donor.prepQuality === "elite" ? "精锐" : "普通",
          receiverUid: rec.uid,
          receiverName: rec.displayName,
          bonds: [...rec.bonds],
          requiresActive: true,
          uses: 1,
          per,
          permanent: per,
          temporary: 0,
          formulaText: `整备区 ${rec.displayName} +${per}`,
        });
      }
      return;
    }

    let ids = resolveTraitTargetBonds(trait, unit.bonds, "server");
    let per = p.count ?? p.multi ?? p.layer ?? p.multiplier ?? 0;
    let uses = 1;
    let cap = p.max ?? p.max_layer ?? null;

    if (eff === "SERVER_ADD_BOND_ACTIVATED_MOST_LAYER") {
      const ranked = GAME_DATA.bonds
        .filter((b) => bondViews[b.id]?.active && b.stackable)
        .sort((a, b) => {
          const sa = totals[a.id].initial + totals[a.id].prepPerm + totals[a.id].battlePerm;
          const sb = totals[b.id].initial + totals[b.id].prepPerm + totals[b.id].battlePerm;
          return sb - sa;
        });
      ids = ranked.length ? [ranked[0].id] : [];
    } else if (eff === "SERVER_ADD_BOND_BOARD_EQUIP_CHAR") {
      uses = fieldUnits.filter((u) => u.equipment.length > 0).length;
    } else if (eff === "SERVER_ADD_BOND_BOARD_SELL_PRICE") {
      uses = fieldUnits.reduce((sum, u) => sum + (u.salePrice || 0), 0);
    } else if (eff === "SERVER_ADD_REFRESH_CNT_MULTIPLIER_BOND_LAYER") {
      uses = globalEvents.refreshes || 0;
    } else if (eff === "SERVER_GAIN_BOND_LAYER_BY_REFRESH_CNT") {
      uses = (globalEvents.refreshes || 0) >= (p.refresh_cnt || 1) ? 1 : 0;
    } else if (eff === "SERVER_ADD_BOND_ROUND_COIN_COST") {
      uses = Math.floor((globalEvents.spent || 0) / (p.count || 1));
      per = p.layer || 0;
    } else if (eff === "SERVER_ADD_ACTIVATED_BOND_BY_ALIVE_CHAR") {
      uses = globalEvents.survivors;
      cap = p.max_count ?? null;
    } else if (p.add_method === "round_gain_char") {
      uses = globalEvents.obtained || 0;
    } else if (p.add_method === "hand_count") {
      uses = benchUnits.length;
    } else if (p.add_method === "same_bond_diff_lv") {
      uses = new Set(fieldUnits.filter((u) => u.bonds.has(ids[0])).map((u) => u.tier)).size;
    } else if (p.add_method === "same_row") {
      uses = unit.hasPos ? fieldUnits.filter((u) => u.hasPos && u.y === unit.y).length : 1;
    }

    const permanent = Math.min(cap ?? Infinity, uses * per);
    if (permanent <= 0) return;

    pushLedger({
      phase: "prep",
      stageLabel,
      actorUid: donor.uid,
      actorName: donor.displayName,
      actorQuality: donor.prepQuality === "elite" ? "精锐" : "普通",
      receiverUid: unit.uid,
      receiverName: unit.displayName,
      bonds: ids,
      requiresActive: true,
      uses,
      per,
      baseCap: cap,
      finalCap: cap,
      permanent,
      temporary: 0,
      formulaText:
        cap != null
          ? `${uses} × +${per}（上限 ${cap}）`
          : uses > 1
          ? `${uses} × +${per}`
          : `固定 +${permanent}`,
    });
  }

  if (globalEvents.includePrep) {
    // 3.1 Enter Prep (SERVER_PREP_START: 空弦, 铃兰, 青枳, 寒檀)
    for (const u of roster) {
      for (const t of u.prepTraits) {
        if (t.trigger === "SERVER_PREP_START") runPrepTrait(u, t, "进入休整");
      }
    }
    // 3.2 Acquisition (SERVER_GAIN)
    for (const u of roster) {
      for (const t of u.prepTraits) {
        if (t.trigger === "SERVER_GAIN") runAcquisition(u, t);
      }
    }
    // Strategy: 铃兰【御守之力】(band_gain) -> trigger target's SERVER_GAIN once
    if (strategy?.id === "band_gain" && strategyTargetUid) {
      const target = roster.find((u) => u.uid === strategyTargetUid);
      if (target) {
        for (const t of target.prepTraits) {
          if (t.trigger === "SERVER_GAIN") {
            runAcquisition(target, t, { uid: "strategy", displayName: "策略·御守之力", prepQuality: "elite" }, 1, "策略触发获得");
          }
        }
      }
    }
    // 3.3 Shop Refresh (SERVER_REFRESH_SHOP)
    for (const u of roster) {
      for (const t of u.prepTraits) {
        if (t.trigger === "SERVER_REFRESH_SHOP") runPrepTrait(u, t, "刷新商店");
      }
    }
    // 3.4 Prep End (SERVER_PREP_FIN: 帕拉斯, 慕斯, 夕, 塞雷娅, 夏栎, etc.)
    for (const u of roster) {
      for (const t of u.prepTraits) {
        if (t.trigger === "SERVER_PREP_FIN") runPrepTrait(u, t, "休整结束");
      }
      // Equipment: 卫戍推荐信 (prep_end_act_bond)
      if (u.zone === "board") {
        for (const eq of u.equipment) {
          for (const fx of eq.effects || []) {
            if (fx.key === "prep_end_act_bond" && fx.params?.count) {
              const cnt = fx.params.count;
              pushLedger({
                phase: "prep",
                stageLabel: "装备·休整结束",
                actorUid: u.uid,
                actorName: `${u.displayName}（${eq.name}）`,
                actorQuality: eq.quality === "advanced" ? "进阶" : "普通",
                receiverUid: u.uid,
                receiverName: u.displayName,
                bonds: [...u.bonds],
                requiresActive: true,
                uses: 1,
                per: cnt,
                permanent: cnt,
                temporary: 0,
                formulaText: `${eq.name} +${cnt}`,
              });
            }
          }
        }
      }
    }
    // Strategy: 苏苏洛【强制休整】(band_prepfin) -> target's SERVER_PREP_FIN triggers 1 extra time
    if (strategy?.id === "band_prepfin" && strategyTargetUid) {
      const target = roster.find((u) => u.uid === strategyTargetUid);
      if (target) {
        for (const t of target.prepTraits) {
          if (t.trigger === "SERVER_PREP_FIN") {
            runPrepTrait(target, t, "策略·强制休整");
          }
        }
      }
    }
    // Strategy: 但书【条文修正】(band_jenga) -> target's active bonds +9 (unlocked round >= 4)
    if (strategy?.id === "band_jenga" && strategyTargetUid && round >= 4) {
      const target = roster.find((u) => u.uid === strategyTargetUid);
      if (target) {
        pushLedger({
          phase: "prep",
          stageLabel: "策略·条文修正",
          actorUid: "strategy_jenga",
          actorName: "但书策略（条文修正）",
          actorQuality: "策略",
          receiverUid: target.uid,
          receiverName: target.displayName,
          bonds: [...target.bonds],
          requiresActive: true,
          uses: 1,
          per: 9,
          permanent: 9,
          temporary: 0,
          formulaText: `指定 ${target.displayName} 所属已激活盟约 +9`,
        });
      }
    }
    // Strategy: 三船光平【东之极道】(band_sell) -> sell target to add target.tier to ALL active bonds
    if (strategy?.id === "band_sell" && strategyTargetUid) {
      const target = roster.find((u) => u.uid === strategyTargetUid);
      if (target) {
        const allActiveBondIds = GAME_DATA.bonds.filter((b) => bondViews[b.id]?.active && b.stackable).map((b) => b.id);
        pushLedger({
          phase: "prep",
          stageLabel: "策略·东之极道",
          actorUid: "strategy_sell",
          actorName: "三船光平策略",
          actorQuality: "策略",
          receiverUid: target.uid,
          receiverName: target.displayName,
          bonds: allActiveBondIds,
          requiresActive: true,
          uses: 1,
          per: target.tier,
          permanent: target.tier,
          temporary: 0,
          formulaText: `出售 ${target.tier} 阶 ${target.displayName}，全已激活盟约 +${target.tier}`,
        });
      }
    }

    const support = bondViews.deputShip;
    const supportEffect = support.effects.find((effect) => effect.key === "bond_activated_add_layer").params;
    if (support.active && support.distinctCount >= support.minimum) {
      const gain = support.phaseCount >= supportEffect.count ? supportEffect.more_layer : supportEffect.layer;
      pushLedger({
        phase: "prep",
        stageLabel: "盟约·休整结束",
        actorUid: support.id,
        actorName: support.name,
        actorQuality: "盟约",
        bonds: GAME_DATA.bonds.filter((bond) => bondViews[bond.id].active && bond.stackable).map((bond) => bond.id),
        uses: 1,
        per: gain,
        permanent: gain,
        temporary: 0,
        formulaText: `助力 ${support.phaseCount} 人，所有已激活盟约 +${gain}`,
      });
    }
  }

  // =========================================================================
  // 4. Battle phase settlement
  // =========================================================================
  // 4.1 Collect Cap Modifiers (* and +), Warfarin Grants, and Amiya Extra Boosters for each field unit
  const unitBuffs = new Map(
    fieldUnits.map((u) => [
      u.uid,
      {
        multMods: [], // { sourceUid, sourceName, qualityLabel, factor, family }
        addMods: [], // { sourceUid, sourceName, qualityLabel, add, family }
        grants: [], // { donor, effectTrait }
        extras: [], // { donor, effectTrait, extraCnt }
      },
    ])
  );

  for (const giver of fieldUnits) {
    for (const trait of giver.battleTraits) {
      const kind = classifyTrait(trait);
      if (!["cap", "grant", "extra"].includes(kind)) continue;
      if (trait.params?.check_bond_id) continue; // Global conditional grant like 荒芜拉普兰德 handled below

      const p = trait.params || {};
      let recipients = [];
      if (kind === "cap") {
        const filterBonds = splitIds(p.filter_bond_ids);
        const sharesRequiredBond = (rec) =>
          [...rec.bonds].some((bid) => (p.filter_bond_by_self ? giver.bonds.has(bid) : filterBonds.includes(bid)));

        if (p.use_global_range) {
          // 薇薇安娜: 场上其他与自身拥有相同盟约的干员 (includes isomorphism bonds!)
          recipients = fieldUnits.filter((rec) => rec.uid !== giver.uid && sharesRequiredBond(rec));
        } else if (p.range_id === "1-1") {
          // 凛御银灰: 自身及身前一格【谢拉格】【灵巧】干员
          recipients = fieldUnits.filter(
            (rec) => (rec.uid === giver.uid || isAtFacingOffset(giver, rec, 1)) && sharesRequiredBond(rec)
          );
        } else if (p.range_id === "x-4") {
          // Mon3tr: 周围八格，包含斜邻，不含自身
          recipients = fieldUnits.filter((rec) => isInSurrounding8(giver, rec));
        }
      } else {
        // 华法琳 (grant) & 阿米娅 (extra): 身前一格干员
        recipients = fieldUnits.filter((rec) => isAtFacingOffset(giver, rec, 1));
      }

      for (const rec of recipients) {
        const bucket = unitBuffs.get(rec.uid);
        const effTrait = trait.recipientTrait || trait;
        if (kind === "cap") {
          const family = p.filter_bond_ids || p.range_id || "shared_bond";
          if (p.max_factor) {
            if (!rules.stackCapBoosts) {
              const idx = bucket.multMods.findIndex((m) => m.family === family);
              if (idx >= 0) {
                if (p.max_factor > bucket.multMods[idx].factor) {
                  bucket.multMods[idx] = {
                    sourceUid: giver.uid,
                    sourceName: giver.displayName,
                    qualityLabel: giver.qualityLabel,
                    factor: p.max_factor,
                    family,
                  };
                }
              } else {
                bucket.multMods.push({
                  sourceUid: giver.uid,
                  sourceName: giver.displayName,
                  qualityLabel: giver.qualityLabel,
                  factor: p.max_factor,
                  family,
                });
              }
            } else {
              bucket.multMods.push({
                sourceUid: giver.uid,
                sourceName: giver.displayName,
                qualityLabel: giver.qualityLabel,
                factor: p.max_factor,
                family,
              });
            }
          }
          if (p.max_add) {
            if (!rules.stackCapBoosts) {
              const idx = bucket.addMods.findIndex((m) => m.family === family);
              if (idx >= 0) {
                if (p.max_add > bucket.addMods[idx].add) {
                  bucket.addMods[idx] = {
                    sourceUid: giver.uid,
                    sourceName: giver.displayName,
                    qualityLabel: giver.qualityLabel,
                    add: p.max_add,
                    family,
                  };
                }
              } else {
                bucket.addMods.push({
                  sourceUid: giver.uid,
                  sourceName: giver.displayName,
                  qualityLabel: giver.qualityLabel,
                  add: p.max_add,
                  family,
                });
              }
            } else {
              bucket.addMods.push({
                sourceUid: giver.uid,
                sourceName: giver.displayName,
                qualityLabel: giver.qualityLabel,
                add: p.max_add,
                family,
              });
            }
          }
        } else if (kind === "grant") {
          bucket.grants.push({
            donor: giver,
            effectTrait: effTrait,
            per: effTrait.params?.bond_add_count || 0,
          });
        } else if (kind === "extra") {
          bucket.extras.push({
            donor: giver,
            effectTrait: effTrait,
            extraCnt: effTrait.params?.extra_cnt || 0,
          });
        }
      }
    }
  }

  // Strategy: 坚雷【正直教官】(band_limit) -> selected unit gets +round additive cap boost!
  if (strategy?.id === "band_limit" && strategyTargetUid && unitBuffs.has(strategyTargetUid)) {
    unitBuffs.get(strategyTargetUid).addMods.push({
      sourceUid: "strategy_limit",
      sourceName: `坚雷策略(R${round})`,
      qualityLabel: "策略",
      add: round,
      family: "strategy_limit",
    });
  }

  // Handle duplicate Warfarin grants on the same target based on rule switch
  for (const bucket of unitBuffs.values()) {
    if (bucket.grants.length > 1) {
      if (rules.duplicateGrantRule === "highest_only") {
        bucket.grants.sort((a, b) => b.per - a.per);
        bucket.grants = [bucket.grants[0]];
      } else if (rules.duplicateGrantRule === "by_tier") {
        // Same-tier Warfarins share one trait & cap pool, doubling per-cast stacks and counting as one Amiya trigger;
        // different-tier Warfarins (initial + elite) have distinct trait IDs and remain separate traits.
        const grouped = new Map();
        for (const g of bucket.grants) {
          const key = g.effectTrait.id;
          if (!grouped.has(key)) grouped.set(key, []);
          grouped.get(key).push(g);
        }
        bucket.grants = [...grouped.values()].map((group) => {
          if (group.length === 1) return group[0];
          const first = group[0];
          const totalPer = group.reduce((sum, g) => sum + g.per, 0);
          return {
            donor: {
              ...first.donor,
              displayName: group.map((g) => g.donor.displayName).join(" + "),
            },
            effectTrait: {
              ...first.effectTrait,
              params: {
                ...(first.effectTrait.params || {}),
                bond_add_count: totalPer,
              },
            },
            per: totalPer,
          };
        });
      }
    }
    if (bucket.extras.length > 1 && !rules.stackCapBoosts) {
      bucket.extras.sort((a, b) => b.extraCnt - a.extraCnt);
      bucket.extras = [bucket.extras[0]];
    }
  }

  // 4.2 Helper to compute final cap for a trait on `carrierUnit`
  function computeCapForTrait(carrierUnit, baseCap) {
    if (baseCap == null) {
      return { baseCap: null, finalCap: null, multSum: 0, addSum: 0, multMods: [], addMods: [], roundedMult: null, roundedUp: false };
    }
    const bucket = unitBuffs.get(carrierUnit.uid) || { multMods: [], addMods: [] };
    const multSum = bucket.multMods.reduce((s, m) => s + m.factor, 0);
    const addSum = bucket.addMods.reduce((s, m) => s + m.add, 0);

    const addFirst = rules.capOrder === "add_first";
    const scaled = (baseCap + (addFirst ? addSum : 0)) * (1 + multSum);
    const roundedMult = applyRounding(scaled, rules.rounding);
    const finalCap = roundedMult + (addFirst ? 0 : addSum);

    return {
      baseCap,
      finalCap,
      multSum,
      addSum,
      multMods: bucket.multMods,
      addMods: bucket.addMods,
      roundedMult,
      roundedUp: roundedMult - scaled > 1e-9,
    };
  }

  function formatCapFormula(capInfo, effTriggers, per, gain) {
    if (capInfo.baseCap == null) {
      return `触发 ${effTriggers} 次 × +${per}`;
    }
    const multPctList = capInfo.multMods.length
      ? capInfo.multMods.map((m) => `${Math.round(m.factor * 100)}%`).join(" + ")
      : "0%";
    const addList = capInfo.addMods.map((m) => ` + ${m.add}`).join("");
    const tailRem = gain === capInfo.finalCap && per > 0 ? capInfo.finalCap % per : 0;
    const tailStr = tailRem > 0 ? `，第 ${effTriggers} 次末笔 +${tailRem}` : "";
    const roundVerb = rules.rounding === "ceil" ? "向上取整" : rules.rounding === "floor" ? "向下取整" : "四舍五入";

    if (capInfo.multSum === 0 && capInfo.addSum === 0) {
      return `上限 ${capInfo.finalCap}${tailStr}（每次 +${per}，触发 ${effTriggers} 次）`;
    }
    return `上限 ${capInfo.finalCap}${tailStr} (${capInfo.baseCap} × (1 + ${multPctList})，${roundVerb} ${capInfo.roundedMult}${addList})`;
  }

  // 4.3 Collect all battle trait jobs
  const globalConditionalGrants = [];
  for (const giver of fieldUnits) {
    for (const trait of giver.battleTraits) {
      if (classifyTrait(trait) === "grant" && trait.params?.check_bond_id && trait.recipientTrait) {
        globalConditionalGrants.push({ giver, checkBond: trait.params.check_bond_id, effectTrait: trait.recipientTrait });
      }
    }
  }

  const battleJobs = [];
  for (const u of fieldUnits) {
    // Own battle traits (e.g. 霍尔海雅, 佩佩's 2 sub-traits, 锏, 云迹, 余, etc.)
    for (const trait of u.battleTraits) {
      if (classifyTrait(trait) === "battle") {
        battleJobs.push({ carrier: u, donor: u, trait, jobKind: "self_battle" });
      }
    }
    // Warfarin granted traits
    const bucket = unitBuffs.get(u.uid);
    for (const g of bucket.grants) {
      battleJobs.push({ carrier: u, donor: g.donor, trait: g.effectTrait, jobKind: "warfarin_grant" });
    }
    // Global conditional grants (e.g. 精锐荒芜拉普兰德 granting kill trait to all Siracusa units)
    for (const cg of globalConditionalGrants) {
      if (u.bonds.has(cg.checkBond)) {
        battleJobs.push({ carrier: u, donor: cg.giver, trait: cg.effectTrait, jobKind: "global_grant" });
      }
    }
    // Equipment battle traits (e.g. 多功能补剂 temp_stack_count_add)
    for (const eq of u.equipment) {
      for (const fx of eq.effects || []) {
        const fp = fx.params || {};
        if (fp.temp_stack_count_add) {
          battleJobs.push({
            carrier: u,
            donor: u,
            jobKind: "equip_battle",
            equipName: eq.name,
            trait: {
              id: eq.id,
              text: eq.description,
              params: {
                ...fp,
                bond_add_as_tmp: 1,
                bond_add_count: fp.temp_stack_count_add,
                max_add_count_per_battle: fp.temp_stack_count_max,
              },
            },
          });
        }
      }
    }
  }

  // Track Amiya extra contributions grouped per (Amiya copy, carrier, targetBonds) for clean display
  // while preserving exact per-trait trigger counts
  function executeBattleJob(job, forcedEventCount = null) {
    const { carrier, donor, trait, jobKind } = job;
    const p = trait.params || {};
    const eventKey = getBattleEventKey(p);
    const every = p.kill_count ?? p.check_cnt ?? 1;
    const per = p.bond_add_count ?? p.temp_stack_count_add ?? 0;
    const isTemp = Boolean(p.bond_add_as_tmp);
    const baseCap = p.max_add_count_per_battle ?? null;

    // 佩佩's second trait uses her own cap and 阿米娅 bonuses but adds to the bonds of the unit behind her.
    let bondOwner = carrier;
    let targetBonds = [];
    if (p.bond_type === "bond_allinrange") {
      const behindUnit = fieldUnits.find((other) => isAtFacingOffset(carrier, other, -1));
      if (!behindUnit) return;
      bondOwner = behindUnit;
      targetBonds = [...behindUnit.bonds];
    } else if (p.bond_id) {
      targetBonds = splitIds(p.bond_id);
    } else {
      targetBonds = [...carrier.bonds];
    }

    const capInfo = computeCapForTrait(carrier, baseCap);
    // The reference replay permits Warfarin's partial grant when the percentage cap rounds up.
    const wholeWarfarinProcs = jobKind === "warfarin_grant" &&
      rules.warfarinLastProc === "rounded" && !capInfo.roundedUp && capInfo.finalCap != null && per > 0;
    const usableCap = wholeWarfarinProcs ? Math.floor(capInfo.finalCap / per) * per : capInfo.finalCap;
    const reqTriggers =
      usableCap != null && per > 0 && eventKey !== "start" ? Math.ceil(usableCap / per) : null;
    const reqRawEvents = reqTriggers != null ? reqTriggers * every : null;

    const rawCount = forcedEventCount != null ? forcedEventCount : getUnitEventCount(carrier, eventKey, reqRawEvents);
    const attemptedTriggers = eventKey === "start" ? 1 : Math.floor(rawCount / every);
    const gain = Math.min(usableCap ?? Infinity, attemptedTriggers * per);
    const effTriggers =
      per > 0 ? Math.min(attemptedTriggers, Math.ceil(gain / per)) : attemptedTriggers > 0 && gain > 0 ? 1 : 0;

    if (gain <= 0 && attemptedTriggers <= 0) return;

    const stageLabel =
      jobKind === "warfarin_grant"
        ? "转授叠层"
        : jobKind === "global_grant"
        ? "光环叠层"
        : jobKind === "equip_battle"
        ? `装备·${job.equipName}`
        : bondOwner.uid !== carrier.uid
        ? `传导叠层 → ${bondOwner.displayName}`
        : `${EVENT_LABELS[eventKey] || "战斗"}叠层`;

    pushLedger({
      phase: "battle",
      stageLabel,
      actorUid: donor.uid,
      actorName: donor.displayName,
      actorQuality: donor.qualityLabel,
      carrierUid: carrier.uid,
      carrierName: carrier.displayName,
      receiverUid: bondOwner.uid,
      receiverName: bondOwner.displayName,
      bonds: targetBonds,
      requiresActive: true,
      eventKey,
      uses: effTriggers,
      reqTriggers,
      reqRawEvents,
      per,
      baseCap: capInfo.baseCap,
      finalCap: capInfo.finalCap,
      capInfo,
      permanent: isTemp ? 0 : gain,
      temporary: isTemp ? gain : 0,
      formulaText: formatCapFormula(capInfo, effTriggers, per, gain) +
        (usableCap !== capInfo.finalCap ? `，整笔可叠 ${usableCap} 层` : ""),
    });

    // Amiya (医疗) Extra Layers: checks `carrier`'s facing Amiyas!
    // Only triggers if targetBonds has at least one active stackable bond!
    const hasActiveBond = targetBonds.some((bid) => bondViews[bid]?.active && bondViews[bid]?.stackable);
    const amiyaTriggers = rules.amiyaAfterCap ? attemptedTriggers : effTriggers;
    const carrierExtras = unitBuffs.get(carrier.uid)?.extras || [];
    if (hasActiveBond && amiyaTriggers > 0 && carrierExtras.length > 0) {
      for (const ex of carrierExtras) {
        const bonus = amiyaTriggers * ex.extraCnt;
        const viaNote =
          jobKind === "warfarin_grant"
            ? `${donor.displayName}转授 → ${carrier.displayName}`
            : bondOwner.uid !== carrier.uid
            ? `${carrier.displayName} → ${bondOwner.displayName}`
            : `${carrier.displayName}自身特质`;
        pushLedger({
          phase: "battle",
          stageLabel: "额外叠层",
          isAmiyaExtra: true,
          actorUid: ex.donor.uid,
          actorName: ex.donor.displayName,
          actorQuality: ex.donor.qualityLabel,
          carrierUid: carrier.uid,
          carrierName: carrier.displayName,
          receiverUid: bondOwner.uid,
          receiverName: bondOwner.displayName,
          bonds: targetBonds,
          requiresActive: true,
          eventKey,
          uses: amiyaTriggers,
          per: ex.extraCnt,
          permanent: isTemp ? 0 : bonus,
          temporary: isTemp ? bonus : 0,
          formulaText: `随「${viaNote}」有效触发 ${amiyaTriggers} 次 × +${ex.extraCnt}（不受特质上限影响）`,
        });
      }
    }

    // 耀骑士临光 switch summon from bench
    if (p.switch_bond_id && donor.uid === carrier.uid && rawCount > 0) {
      const reqSwitchBonds = splitIds(p.switch_bond_id);
      const summoned = [...benchUnits].reverse().find((bu) => reqSwitchBonds.every((bid) => bu.bonds.has(bid)));
      if (summoned) {
        const subGain = Math.min(baseCap ?? Infinity, per);
        pushLedger({
          phase: "battle",
          stageLabel: "召援叠层",
          actorUid: donor.uid,
          actorName: donor.displayName,
          actorQuality: donor.qualityLabel,
          receiverUid: summoned.uid,
          receiverName: summoned.displayName,
          bonds: [...summoned.bonds],
          requiresActive: true,
          uses: 1,
          per,
          baseCap,
          finalCap: baseCap,
          permanent: subGain,
          temporary: 0,
          formulaText: `召援整备区 ${summoned.displayName} 上场 +${subGain}`,
        });
      }
    }
  }

  for (const job of battleJobs) {
    executeBattleJob(job);
  }

  // 4.4 Ursus Covenant inherent kill temporary stacking + 塔露拉 modifier
  const ursusView = bondViews.ursusShip;
  if (ursusView?.active) {
    let bestUrsusMod = null;
    for (const u of fieldUnits) {
      for (const t of u.battleTraits) {
        if (classifyTrait(t) === "ursus") {
          if (!bestUrsusMod || (t.params?.ex_bond_cnt || 0) > (bestUrsusMod.trait.params?.ex_bond_cnt || 0)) {
            bestUrsusMod = { unit: u, trait: t };
          }
        }
      }
    }
    const up = ursusView.effects?.[0]?.params || {};
    const powered = ursusView.phaseCount >= (up.power_bond_char_cnt || 6);
    const baseUrsusPer = powered ? (up["temp_bond_stack_cnt[power]"] || 4) : (up.temp_bond_stack_cnt || 2);
    const extraUrsusPer = bestUrsusMod
      ? bestUrsusMod.trait.params?.[powered ? "ex_bond_cnt[power]" : "ex_bond_cnt"] || 0
      : 0;

    for (const u of fieldUnits.filter((x) => x.bonds.has("ursusShip"))) {
      const kills = getUnitEventCount(u, "kills");
      if (kills <= 0) continue;
      const tempGain = kills * (baseUrsusPer + extraUrsusPer);
      pushLedger({
        phase: "battle",
        stageLabel: "乌萨斯击倒(临时)",
        actorUid: u.uid,
        actorName: u.displayName,
        actorQuality: u.qualityLabel,
        receiverUid: u.uid,
        receiverName: u.displayName,
        bonds: ["ursusShip"],
        requiresActive: true,
        uses: kills,
        per: baseUrsusPer + extraUrsusPer,
        permanent: 0,
        temporary: tempGain,
        formulaText: `击倒 ${kills} 次 × +${baseUrsusPer + extraUrsusPer} 临时层${bestUrsusMod ? `（含${bestUrsusMod.unit.displayName}强化）` : ""}`,
      });
    }
  }

  // 阿戈尔的吞噬先按部署顺序标记，整场每个被标记目标只贡献一次层数。
  if (bondViews.egirShip.active) {
    const actors = fieldUnits.filter((u) => u.bonds.has("egirShip")).sort((a, b) => a.x - b.x || a.y - b.y);
    const actorUids = new Set(actors.map((unit) => unit.uid));
    const markSources = new Map(fieldUnits.map((unit) => [unit.uid, new Set()]));
    for (const actor of actors) {
      let front = fieldUnits.find((unit) => isAtFacingOffset(actor, unit, 1));
      while (front && front.uid !== actor.uid &&
        !markSources.get(front.uid).has(actor.uid) && !markSources.get(actor.uid).has(front.uid)) {
        const sources = markSources.get(front.uid);
        if (!sources.size) {
          pushLedger({
            phase: "battle",
            stageLabel: "盟约·吞噬",
            actorUid: actor.uid,
            actorName: actor.displayName,
            actorQuality: actor.qualityLabel,
            receiverUid: front.uid,
            receiverName: front.displayName,
            bonds: ["egirShip"],
            uses: 1,
            per: front.tier,
            permanent: front.tier,
            temporary: 0,
            formulaText: `吞噬 ${front.tier} 阶 ${front.displayName} +${front.tier}`,
          });
        }
        sources.add(actor.uid);
        if (!actorUids.has(front.uid)) break;
        const marked = front;
        front = fieldUnits.find((unit) => isAtFacingOffset(marked, unit, 1));
      }
    }
  }

  // 4.5 Battle Strategies: 华法琳【重点监护】(band_takecare) & 克莱门莎【崇高牺牲】(band_clementia)
  if (strategy?.id === "band_takecare" && fieldUnits.length > 0) {
    const per = 1 + (globalEvents.shopLevel >= 3 ? 1 : 0) + (globalEvents.shopLevel >= 5 ? 1 : 0);
    const byTier = new Map();
    for (const u of fieldUnits) {
      if (!byTier.has(u.tier)) byTier.set(u.tier, []);
      byTier.get(u.tier).push(u);
    }
    for (const [tier, group] of byTier.entries()) {
      // Pick the candidate in this tier that matches targetBond (or most active bonds) for upper-bound calculation
      const targetBondId = rawState.targetBond || "";
      const best = group.reduce((a, b) => {
        const scoreA = (a.bonds.has(targetBondId) ? 100 : 0) + [...a.bonds].filter((id) => bondViews[id]?.active).length;
        const scoreB = (b.bonds.has(targetBondId) ? 100 : 0) + [...b.bonds].filter((id) => bondViews[id]?.active).length;
        return scoreB > scoreA ? b : a;
      });
      pushLedger({
        phase: "battle",
        stageLabel: "策略·重点监护",
        actorUid: "strategy_takecare",
        actorName: "华法琳策略（重点监护）",
        actorQuality: "策略",
        receiverUid: best.uid,
        receiverName: best.displayName,
        bonds: [...best.bonds],
        requiresActive: true,
        uses: 1,
        per,
        permanent: per,
        temporary: 0,
        formulaText: `${tier} 阶命中 ${best.displayName} +${per}（调度中心 ${globalEvents.shopLevel} 级）`,
      });
    }
  }

  if (strategy?.id === "band_clementia" && bondViews.egirShip?.active) {
    for (const u of fieldUnits.filter((x) => x.bonds.has("egirShip"))) {
      const falls = getUnitEventCount(u, "falls");
      if (falls > 0) {
        const gain = falls * u.tier;
        pushLedger({
          phase: "battle",
          stageLabel: "策略·崇高牺牲",
          actorUid: "strategy_clementia",
          actorName: "克莱门莎策略",
          actorQuality: "策略",
          receiverUid: u.uid,
          receiverName: u.displayName,
          bonds: ["egirShip"],
          requiresActive: true,
          uses: falls,
          per: u.tier,
          permanent: gain,
          temporary: 0,
          formulaText: `${u.displayName}（${u.tier} 阶）倒地 ${falls} 次 × +${u.tier}`,
        });
      }
    }
  }

  // 4.6 Optional post-battle temporary-to-permanent conversion (折桠 etc.)
  if (globalEvents.includeNextPrepConvert) {
    for (const u of fieldUnits) {
      for (const t of u.prepTraits) {
        if (t.trigger === "SERVER_BATTLE_FIN" && t.effectType.startsWith("SERVER_CONVERT_TEMP")) {
          const p = t.params || {};
          const bondId = p.bond;
          if (!bondId || !totals[bondId]) continue;
          const mult = p.bond2 ? fieldUnits.filter((x) => x.bonds.has(p.bond2)).length : 1;
          const amount = Math.min(mult * (p.count || 0), totals[bondId].battleTemp);
          if (amount > 0) {
            pushLedger({
              phase: "convert",
              stageLabel: "战后临时转固定",
              actorUid: u.uid,
              actorName: u.displayName,
              actorQuality: u.qualityLabel,
              receiverUid: u.uid,
              receiverName: u.displayName,
              bonds: [bondId],
              requiresActive: false,
              uses: mult,
              per: p.count || 0,
              permanent: amount,
              temporary: -amount,
              formulaText: `转化 ${amount} 层临时层数为固定层数`,
            });
          }
        }
      }
    }
  }

  // =========================================================================
  // 5. SUMMARIZE PER-BOND RESULTS & AGGREGATED LEDGER FOR SELECTED BOND
  // =========================================================================
  const summaryByBond = {};
  for (const b of GAME_DATA.bonds) {
    const t = totals[b.id];
    const battleGain = t.battlePerm + t.battleTemp;
    const prepGain = t.prepPerm;
    const totalGain = battleGain + prepGain;
    const cumulative = t.initial + totalGain;
    summaryByBond[b.id] = {
      bondId: b.id,
      name: b.name,
      category: b.category,
      active: bondViews[b.id].active,
      activationCount: bondViews[b.id].activationCount,
      minimum: b.minimum,
      hasIsoContributor: bondViews[b.id].hasIsoContributor,
      initial: t.initial,
      battlePerm: t.battlePerm,
      battleTemp: t.battleTemp,
      battleGain,
      prepGain,
      totalGain,
      cumulative,
    };
  }

  // Compute minimum casts needed on this board to hit all skill-based caps
  let maxRequiredCasts = 0;
  for (const item of ledger) {
    if (item.eventKey === "casts" && item.appliedBonds.length > 0 && item.reqRawEvents != null) {
      maxRequiredCasts = Math.max(maxRequiredCasts, item.reqRawEvents);
    }
  }

  return {
    round,
    maxPopulation,
    boardCols,
    boardRows,
    strategy,
    strategyTargetUid,
    rules,
    globalEvents,
    units,
    fieldUnits,
    benchUnits,
    unitBuffs,
    bondViews,
    summaryByBond,
    ledger,
    maxRequiredCasts,
    warnings,
  };
}

/**
 * Group ledger items for a specific targetBond, merging multiple Amiya extra triggers
 * per Amiya copy if desired, or keeping exact per-source transparent breakdown.
 */
export function getBondLedgerBreakdown(simResult, bondId, mergeAmiyaByCopy = true) {
  const relevant = simResult.ledger
    .filter((row) => row.appliedBonds.includes(bondId))
    .map((row) => {
      const capped = row.cappedGains?.[bondId];
      const { permanent = 0, temporary = 0 } = capped ?? row;
      return { ...row, permanent, temporary, totalGain: permanent + temporary, capped: Boolean(capped) };
    });

  const out = [];
  const amiyaMap = new Map();
  for (const row of relevant) {
    if (mergeAmiyaByCopy && row.isAmiyaExtra) {
      const key = `${row.actorUid}->${row.receiverUid}`;
      if (!amiyaMap.has(key)) {
        const clone = {
          ...row,
          subDetails: [`${row.uses}次`],
          totalUses: row.uses,
        };
        amiyaMap.set(key, clone);
        out.push(clone);
      } else {
        const cur = amiyaMap.get(key);
        cur.permanent += row.permanent || 0;
        cur.temporary += row.temporary || 0;
        cur.totalGain += row.totalGain;
        cur.capped ||= row.capped;
        cur.totalUses += row.uses;
        cur.subDetails.push(`${row.uses}次`);
        cur.formulaText = `共触发 ${cur.totalUses} 次（${cur.subDetails.join(" + ")}）× +${cur.per}，目标 ${row.receiverName}（不受特质上限影响）`;
      }
    } else {
      out.push(row);
    }
  }
  for (const row of out) {
    if (row.capped) row.formulaText += `，盟约上限 ${MAX_COVENANT_STACKS} 层，实际 +${row.totalGain}`;
  }
  return out;
}

/**
 * Multi-round projection (for the per-round stacked bar chart)
 */
export function simulateTimeline(rawState, fromRound = null, toRound = null) {
  const curRound = clampInteger(rawState.round, 1, MAX_ROUND, 14);
  const start = clampInteger(fromRound, 1, MAX_ROUND, curRound);
  const end = clampInteger(toRound, 1, MAX_ROUND, MAX_ROUND);
  const targetBond = rawState.targetBond || "skillfulShip";

  let initialStacks = rawState.initialStacks;
  let units = rawState.units;
  const points = [];
  for (let r = start; r <= end; r++) {
    const res = simulateRound({ ...rawState, round: r, initialStacks, units });
    const s = res.summaryByBond[targetBond] || { initial: 0, battleGain: 0, prepGain: 0, totalGain: 0, cumulative: 0 };
    points.push({
      round: r,
      isCurrent: r === curRound,
      initial: s.initial,
      battleGain: s.battleGain,
      prepGain: s.prepGain,
      totalGain: s.totalGain,
      cumulative: s.cumulative,
    });
    // Temporary stacks expire between battles. Every covenant carries its own permanent stacks.
    initialStacks = Object.fromEntries(GAME_DATA.bonds.filter((bond) => bond.stackable).map(({ id }) => {
      const { initial, battlePerm, prepGain } = res.summaryByBond[id];
      return [id, initial + battlePerm + prepGain];
    }));
    // Carry growth sell prices (e.g. 宴 / 海沫) forward to subsequent rounds.
    const simUnitByUid = new Map(res.units.map((u) => [u.uid, u]));
    units = (units || []).map((u) => {
      const simUnit = simUnitByUid.get(u.uid);
      if (simUnit && simUnit.nextSalePrice !== simUnit.salePrice) {
        return { ...u, salePrice: simUnit.nextSalePrice };
      }
      return u;
    });
  }
  return points;
}
