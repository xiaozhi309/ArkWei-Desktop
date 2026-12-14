import { GAME_DATA } from "../vendor/arkwei-core/data.mjs";
import { BATTLEFIELD_TERRAIN, getBattlefieldMap } from "../vendor/arkwei-core/maps.mjs";
import { CULTIVATE_PRESETS, OP_STATS, computeRegulationStats, getMaxModuleLevel } from "./opStats.mjs";
const DPS_MODEL_EQUIPMENT_BY_GAME_ID = new Map();

import {
  AEGIR_BARD_SET,
  AEGIR_CETSYR_ID,
  AEGIR_CLEMNT_ID,
  AEGIR_CONFIGURABLE_SET,
  AEGIR_CORE_SET,
  AEGIR_DEVOUR_DAMAGE,
  AEGIR_DIRECTIONS,
  AEGIR_EQUIP_MAP,
  AEGIR_GHOST2_ID,
  AEGIR_GHOST_ID, AEGIR_SKADI_ID, AEGIR_CUTTLE_ID, AEGIR_GLADY_ID,
  AEGIR_ISOMORPHISM_ID,
  AEGIR_PITH_ID,
  AEGIR_MAX_POPULATION,
  AEGIR_MAX_STACKS,
  AEGIR_OPERATOR_META,
  AEGIR_BARD_RADIUS,
  aegirSeabornDistance,
  AEGIR_SIX_TRIGGERS,
  AEGIR_SKADI2_ID,
  AEGIR_STRATEGY_MAP,
  AEGIR_UDFLOW_ID,
  AEGIR_ULPIA_ID,
  aegirEquipLabel,
  aegirGetEquipStats,
  aegirGetOpStats,
  aegirGetOperator,
} from "./aegirData.mjs";

export function aegirClampInt(value, min, max, fallback = min) {
  const num = typeof value === "string" && value.trim() !== "" ? Number(value) : value;
  if (!Number.isFinite(num)) return fallback;
  return Math.max(min, Math.min(max, Math.trunc(num)));
}

export function aegirGetBoardMeta(state) {
  const map = state.mapId ? getBattlefieldMap(state.mapId) : null;
  const cols = map ? map.cols : aegirClampInt(state.boardCols, 2, 8, 5);
  const rows = map ? map.rows : aegirClampInt(state.boardRows, 2, 8, 4);
  const disabledSet = new Set(map ? map.disabledCells : (state.disabledCells || []));
  const highSet = new Set(map ? map.highCells : (state.highCells || []));
  return { map, cols, rows, disabledSet, highSet };
}

export function aegirIsCellElevated(boardMeta, x, y) {
  return boardMeta.highSet.has(`${x},${y}`);
}

export function aegirCanDeployAt(boardMeta, position, x, y) {
  if (!Number.isInteger(x) || !Number.isInteger(y)) return false;
  if (x < 0 || x >= boardMeta.cols || y < 0 || y >= boardMeta.rows) return false;
  const key = `${x},${y}`;
  if (boardMeta.disabledSet.has(key)) return false;
  if (position === "MELEE" && boardMeta.highSet.has(key)) return false;
  return true;
}

export function aegirResolveUnitBonds(op, quality, equipment = []) {
  const stateData = op.states[quality === "initial" ? "initial" : "elite"] || op.states.elite;
  const bonds = new Set(stateData.bonds || []);
  const isoBonds = new Set();
  const hasIso = equipment.includes(AEGIR_ISOMORPHISM_ID);
  if (hasIso) {
    for (const eqId of equipment) {
      const eq = AEGIR_EQUIP_MAP.get(eqId);
      if (eq?.grantsBond) {
        bonds.add(eq.grantsBond);
        isoBonds.add(eq.grantsBond);
      }
    }
  }
  return { bonds, isoBonds };
}

function resolveUnitBaseData(rawUnit, globalCultivate) {
  const op = aegirGetOperator(rawUnit.opId);
  const statsRow = aegirGetOpStats(rawUnit.opId);
  if (!op || !statsRow) return null;

  const quality = rawUnit.quality === "initial" ? "initial" : "elite";
  const statQuality = quality === "elite" ? "elite" : "normal";
  const isCore = AEGIR_CORE_SET.has(op.id);
  const isConfigurable = AEGIR_CONFIGURABLE_SET.has(op.id);
  const cultivate = Object.prototype.hasOwnProperty.call(CULTIVATE_PRESETS, rawUnit.cultivate)
    ? rawUnit.cultivate
    : (Object.prototype.hasOwnProperty.call(CULTIVATE_PRESETS, globalCultivate) ? globalCultivate : "e2_60");
  const potential = isConfigurable ? aegirClampInt(rawUnit.potential, 1, 6, 1) : 1;
  const maxModLv = getMaxModuleLevel(op.tier, statQuality);
  const moduleCode = isConfigurable && maxModLv > 0 ? (rawUnit.moduleCode ?? null) : null;
  const moduleLevel = isConfigurable && moduleCode ? aegirClampInt(rawUnit.moduleLevel, 0, maxModLv, 0) : 0;
  const equipment = Array.isArray(rawUnit.equipment)
    ? rawUnit.equipment.filter((id) => AEGIR_EQUIP_MAP.has(id)).slice(0, 2)
    : [];
  const { bonds, isoBonds } = aegirResolveUnitBonds(op, quality, equipment);
  const computed = computeRegulationStats(op.id, {
    quality: statQuality,
    cultivate,
    potential,
    moduleCode,
    moduleLevel,
  });

  return {
    uid: rawUnit.uid,
    opId: op.id,
    charId: op.charId || op.id,
    name: op.name,
    tier: op.tier,
    position: statsRow.position, // "MELEE" | "RANGED"
    quality,
    statQuality,
    isCore,
    zone: rawUnit.zone === "bench" ? "bench" : "board",
    x: Number.isInteger(rawUnit.x) ? rawUnit.x : null,
    y: Number.isInteger(rawUnit.y) ? rawUnit.y : null,
    facing: Object.prototype.hasOwnProperty.call(AEGIR_DIRECTIONS, rawUnit.facing) ? rawUnit.facing : "right",
    cultivate,
    potential,
    moduleCode,
    moduleLevel,
    equipment,
    pinPos: Boolean(rawUnit.pinPos),
    pinFacing: Boolean(rawUnit.pinFacing),
    traitAtkScale: typeof rawUnit.traitAtkScale === "number" && rawUnit.traitAtkScale > 0 ? rawUnit.traitAtkScale : 1,
    bonds,
    isoBonds,
    computed,
    // Pure bare stats for devour contribution (0% trust, no pot, no mod)
    devourBareAtk: computed.bare.atk,
    devourBlock: computed.bare.block,
    cultivateAtk: computed.cultivate.atk,
    cultivateHp: computed.cultivate.hp,
  };
}

function getDiamondTiles(cx, cy, radius, cols, rows) {
  const set = new Set();
  for (let y = Math.max(0, cy - radius); y <= Math.min(rows - 1, cy + radius); y++) {
    for (let x = Math.max(0, cx - radius); x <= Math.min(cols - 1, cx + radius); x++) {
      if (Math.abs(x - cx) + Math.abs(y - cy) <= radius) {
        set.add(`${x},${y}`);
      }
    }
  }
  return set;
}

function isWithinOrtho4(a, b, includeSelf = true) {
  const dist = Math.abs(a.x - b.x) + Math.abs(a.y - b.y);
  return includeSelf ? dist <= 1 : dist === 1;
}

function isWithinCheby8(a, b, includeSelf = true) {
  const dist = Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y));
  return includeSelf ? dist <= 1 : dist === 1;
}

function getLateralCells(unit) {
  // Left & right relative to unit facing (used by 叙拉古正装)
  const dir = AEGIR_DIRECTIONS[unit.facing] || AEGIR_DIRECTIONS.right;
  return [
    `${unit.x - dir.dy},${unit.y + dir.dx}`,
    `${unit.x + dir.dy},${unit.y - dir.dx}`,
  ];
}

function pickFallbackSeabornTile(boardMeta, occupiedKeys, activeUnits, skadi, targetUid) {
  const target = activeUnits.find((u) => u.uid === targetUid)
    || activeUnits.find((u) => u.opId === AEGIR_CLEMNT_ID)
    || null;
  let bestCell = null;
  let bestScore = -Infinity;

  for (let y = 0; y < boardMeta.rows; y++) {
    for (let x = 0; x < boardMeta.cols; x++) {
      const cellKey = `${x},${y}`;
      if (boardMeta.disabledSet.has(cellKey) || occupiedKeys.has(cellKey)) continue;

      let score = 0;
      if (target && target.uid !== skadi.uid) {
        const distToTarget = aegirSeabornDistance(x, y, target);
        score += distToTarget === 1 ? 10000 : -distToTarget * 100;
      }
      for (const u of activeUnits) {
        if (u.uid === skadi.uid) continue;
        const inSkadi = Math.abs(u.x - skadi.x) + Math.abs(u.y - skadi.y) <= AEGIR_BARD_RADIUS;
        const inSeaborn = aegirSeabornDistance(x, y, u) === 1;
        if (inSeaborn) score += inSkadi ? 1 : 25;
      }
      score -= x * 1e-4 + y * 1e-5;
      if (score > bestScore) {
        bestScore = score;
        bestCell = { x, y };
      }
    }
  }
  return bestCell;
}

// The public edition has no damage estimator.
export function computeAegirClemntDps() { return null; }

const abyssalHunters = new Set([
  AEGIR_GHOST_ID, AEGIR_GHOST2_ID, AEGIR_SKADI_ID,
  AEGIR_CUTTLE_ID, AEGIR_GLADY_ID, AEGIR_ULPIA_ID,
]);

export function simulateAegir(rawState) {
  const boardMeta = aegirGetBoardMeta(rawState || {});
  const { cols, rows } = boardMeta;
  const maxPopulation = aegirClampInt(rawState?.maxPopulation, 1, AEGIR_MAX_POPULATION, AEGIR_MAX_POPULATION);
  const egirStacks = aegirClampInt(rawState?.egirStacks, 0, AEGIR_MAX_STACKS, 120);
  const skillfulStacks = aegirClampInt(rawState?.skillfulStacks, 0, AEGIR_MAX_STACKS, 40);
  const deputStacks = aegirClampInt(rawState?.deputStacks, 0, AEGIR_MAX_STACKS, 0);
  const steadStacks = aegirClampInt(rawState?.steadStacks, 0, AEGIR_MAX_STACKS, 0);
  const raidStacks = aegirClampInt(rawState?.raidStacks, 0, AEGIR_MAX_STACKS, 0);
  const kjeragStacks = aegirClampInt(rawState?.kjeragStacks, 0, 999, 0);
  const victoriaStacks = aegirClampInt(rawState?.victoriaStacks, 0, 999, 0);
  const cold = rawState?.cold === "none" ? "none" : "cold";
  const strategyId = AEGIR_STRATEGY_MAP.has(rawState?.strategyId) ? rawState.strategyId : "";
  const cetsyrSkill = rawState?.cetsyrSkill === "s3" ? "s3" : "s2";
  const skadiSkill = rawState?.skadiSkill === "s3" ? "s3" : "s2";
  const globalCultivate = Object.prototype.hasOwnProperty.call(CULTIVATE_PRESETS, rawState?.globalCultivate)
    ? rawState.globalCultivate
    : "e2_60";
  const seabornCfg = rawState?.seaborn || {};
  const seabornX = Number.isInteger(seabornCfg.x) ? seabornCfg.x : null;
  const seabornY = Number.isInteger(seabornCfg.y) ? seabornCfg.y : null;

  const warnings = [];
  const allUnits = [];
  const boardUnits = [];
  const unplacedBoardUnits = [];
  const benchUnits = [];
  const cellMap = new Map();

  for (const rawUnit of rawState?.units || []) {
    const resolved = resolveUnitBaseData(rawUnit, globalCultivate);
    if (!resolved) continue;
    allUnits.push(resolved);
    if (resolved.zone === "bench") {
      benchUnits.push(resolved);
    } else if (resolved.x !== null && resolved.y !== null) {
      const key = `${resolved.x},${resolved.y}`;
      if (!aegirCanDeployAt(boardMeta, resolved.position, resolved.x, resolved.y)) {
        warnings.push(`${resolved.name} 位于不可部署或地形不合法格子 (${resolved.x},${resolved.y})`);
        unplacedBoardUnits.push(resolved);
        continue;
      }
      if (cellMap.has(key)) {
        warnings.push(`坐标 (${resolved.x},${resolved.y}) 存在重叠干员`);
        unplacedBoardUnits.push(resolved);
        continue;
      }
      cellMap.set(key, resolved);
      boardUnits.push(resolved);
    } else {
      unplacedBoardUnits.push(resolved);
    }
  }

  if (boardUnits.length > maxPopulation) {
    warnings.push(`在场人数 ${boardUnits.length} 超过当前人口上限 ${maxPopulation} 人`);
  }

  // --- Resolve Initial Board Bond Activations ---
  const harmonyActive = boardUnits.some((u) => u.bonds.has("maniShip"));
  const eliteBoardCount = boardUnits.filter((u) => u.quality === "elite").length;

  const bondStatus = {};
  let activeBondCount = 0;
  for (const bond of GAME_DATA.bonds) {
    const pool = bond.condition === "BOARD_AND_DECK" ? [...boardUnits, ...benchUnits] : boardUnits;
    const matched = pool.filter((u) => u.bonds.has(bond.id));
    const distinctCount = bond.id === "suntShip"
      ? eliteBoardCount
      : new Set(matched.map((u) => u.charId)).size;
    const harmonyBonus = bond.category === "core" && harmonyActive && distinctCount > 0 ? 1 : 0;
    const count = distinctCount + harmonyBonus;
    const active = bond.id === "soloShip" ? count === 1 : count >= bond.minimum;
    bondStatus[bond.id] = {
      id: bond.id,
      name: bond.name,
      category: bond.category,
      minimum: bond.minimum,
      distinctCount,
      harmonyBonus,
      count,
      active,
    };
    if (active) activeBondCount += 1;
  }

  const egirCount = bondStatus.egirShip.count;
  const egirActive = bondStatus.egirShip.active;
  const egirSixActive = egirCount >= 6;
  const skillfulActive = bondStatus.skillfulShip.active;
  const steadActive = bondStatus.steadShip.active;
  const suntActive = bondStatus.suntShip.active;
  const soloActive = bondStatus.soloShip.active;
  const raidActive = bondStatus.raidShip.active;

  for (const u of boardUnits) {
    u.isAegir = u.bonds.has("egirShip") || (egirActive && u.bonds.has("maniShip"));
    u.deployOrder = null;
  }
  for (const b of benchUnits) {
    b.isAegir = b.bonds.has("egirShip");
    b.deployOrder = null;
  }

  // =========================================================================
  // PHASE A: Devour Marking & Pure Bare ATK Calculation (5 Theorems Unified)
  // =========================================================================
  const sortedAegirActors = egirActive
    ? boardUnits.filter((u) => u.isAegir).sort((a, b) => a.x - b.x || a.y - b.y)
    : [];
  sortedAegirActors.forEach((actor, idx) => {
    actor.deployOrder = idx + 1;
  });

  const markSources = new Map(boardUnits.map((u) => [u.uid, []]));
  const swallowedBy = new Map(boardUnits.map((u) => [u.uid, []]));
  const devourEdges = [];
  const markEvents = [];

  function getFrontUnit(unit) {
    const dir = AEGIR_DIRECTIONS[unit.facing];
    if (!dir) return null;
    return cellMap.get(`${unit.x + dir.dx},${unit.y + dir.dy}`) || null;
  }

  for (const actor of sortedAegirActors) {
    let cur = getFrontUnit(actor);
    let prev = actor;
    while (cur) {
      if (cur.uid === actor.uid) break;
      if (markSources.get(cur.uid).includes(actor.uid)) break;
      if (markSources.get(actor.uid).includes(cur.uid)) break;

      markSources.get(cur.uid).push(actor.uid);
      swallowedBy.get(actor.uid).push(cur.uid);
      markEvents.push({
        seq: markEvents.length + 1,
        actorUid: actor.uid,
        targetUid: cur.uid,
      });
      devourEdges.push({
        actorUid: actor.uid,
        fromUid: prev.uid,
        toUid: cur.uid,
      });
      if (!cur.isAegir) break;
      prev = cur;
      cur = getFrontUnit(cur);
    }
  }

  const unitByUid = new Map(allUnits.map((u) => [u.uid, u]));
  let devourStacksGained = 0;

  for (const u of boardUnits) {
    const victims = swallowedBy.get(u.uid) || [];
    const rawSwallowedAtk = victims.reduce((sum, vid) => sum + unitByUid.get(vid).devourBareAtk, 0);
    const rawSwallowedBlock = victims.reduce((sum, vid) => sum + unitByUid.get(vid).devourBlock, 0);
    const phaseADevourAtk = rawSwallowedAtk * u.cultivateAtk * u.traitAtkScale;

    u.swallowedUids = victims;
    u.markedByUids = markSources.get(u.uid) || [];
    u.rawSwallowedAtk = rawSwallowedAtk;
    u.rawSwallowedBlock = rawSwallowedBlock;
    u.phaseADevourAtk = phaseADevourAtk;
    u.phaseADevourBlock = rawSwallowedBlock;
    if (u.markedByUids.length > 0) {
      devourStacksGained += u.tier;
    }
  }

  // =========================================================================
  // Phase B uses one battle-start snapshot for every mark, including lethal hits.
  // =========================================================================
  const amiyaBonus = strategyId === "band_amiya"
    ? (activeBondCount >= 5 ? 0.40 : activeBondCount === 4 ? 0.30 : activeBondCount === 3 ? 0.20 : 0)
    : 0;
  const ioletaBonus = strategyId === "band_ioleta" ? 0.10 * eliteBoardCount : 0;

  const supportDef = bondStatus.deputShip.active ? .15 + .012 * deputStacks : 0;
  const damageScale = bondStatus.emptyShip.active ? .8 : 1;
  // Only elite Specter the Unchained has the second talent. Copies do not stack.
  let hunterHp = 0;
  for (const u of boardUnits) {
    if (u.opId === AEGIR_GHOST2_ID && u.quality === "elite") {
      hunterHp = Math.max(hunterHp, u.potential >= 5 ? .23 : .20);
    }
  }

  function computeUnitMaxHp(u, frontEmpty) {
    const hpSources = [];
    let defPct = supportDef;
    if (u.opId === AEGIR_GHOST_ID) hpSources.push({ label: "幽灵鲨天赋", value: u.potential >= 5 ? .12 : .10 });
    if (hunterHp && abyssalHunters.has(u.opId)) hpSources.push({ label: "归溟幽灵鲨天赋", value: hunterHp });
    if (u.opId === AEGIR_PITH_ID) hpSources.push({ label: "优等生特质", value: u.quality === "elite" ? .4 : .2 });
    const egirHpPct = egirActive && u.isAegir ? 0.35 + 0.01 * egirStacks : 0;
    if (egirHpPct > 0) hpSources.push({ label: `阿戈尔(${egirStacks}层)`, value: egirHpPct });

    const steadHpPct = steadActive ? 0.25 + 0.012 * steadStacks : 0;
    if (steadHpPct > 0) hpSources.push({ label: `坚守(${steadStacks}层)`, value: steadHpPct });

    if (soloActive && u.bonds.has("soloShip")) {
      hpSources.push({ label: "独行", value: 0.60 });
    }
    if (amiyaBonus > 0) {
      hpSources.push({ label: `阿米娅策略(${activeBondCount}盟约)`, value: amiyaBonus });
    }
    if (ioletaBonus > 0 && u.quality === "elite") {
      hpSources.push({ label: `统御号令(${eliteBoardCount}精锐)`, value: ioletaBonus });
    }

    for (const eqId of u.equipment) {
      const es = aegirGetEquipStats(eqId, { frontEmpty, activeBondCount });
      defPct += es.defPct;
      if (es.hpPct !== 0) {
        hpSources.push({ label: aegirEquipLabel(eqId), value: es.hpPct });
      }
    }

    const totalHpPct = hpSources.reduce((s, item) => s + item.value, 0);
    // Keep fractional stats through the lethal comparison. Round for display only.
    const { bare, pot, mod, cultivate } = u.computed;
    const baseHp = (bare.hp + pot.hp + mod.hp) * cultivate.hp;
    const defense = (bare.def + pot.def + mod.def) * cultivate.def * (1 + defPct);
    const hitDamage = Math.max(AEGIR_DEVOUR_DAMAGE * .05, AEGIR_DEVOUR_DAMAGE - defense) * damageScale;
    const openingHp = Math.max(1, baseHp * Math.max(.1, 1 + totalHpPct));
    const marks = u.markedByUids?.length ?? 0;
    const firstLifeStacks = marks && egirActive && u.isAegir
      ? Math.max(0, Math.floor(100 * (marks * hitDamage / baseHp - (1 + totalHpPct - egirHpPct) - .35) + 1e-8) + 1)
      : null;
    return { hpSources, totalHpPct, maxHp: Math.round(openingHp), openingHp, defense, hitDamage, firstLifeStacks };
  }

  for (const u of boardUnits) {
    Object.assign(u, computeUnitMaxHp(u, !getFrontUnit(u)));
    u.hpAfterPhaseB = u.openingHp;
    u.hitHistory = [];
    u.moduleRevived = false;
    u.damageTaken = 0;
    u.hitsTaken = 0;
    u.hitsCancelled = 0;
    u.phaseBStatus = "survived";
    u.fallOrder = null;
  }

  let fallCounter = 0;
  for (const ev of markEvents) {
    const target = unitByUid.get(ev.targetUid);
    if (!target) continue;
    if (target.phaseBStatus === "fallen" || target.phaseBStatus === "substitute") {
      target.hitsCancelled += 1;
      continue;
    }
    target.hitsTaken += 1;
    target.damageTaken += target.hitDamage;
    target.hpAfterPhaseB -= target.hitDamage;
    if (target.hpAfterPhaseB <= 1e-8) {
      target.hpAfterPhaseB = 0;
      if (target.opId === AEGIR_SKADI_ID && target.moduleCode === "DRE-Y" &&
          target.computed.moduleLevel > 0 && !target.moduleRevived) {
        // Prevent retreat once. Later simultaneous marks still hit this unit.
        target.moduleRevived = true;
        target.moduleReviveHit = target.hitsTaken;
        target.maxHp = Math.round(target.openingHp * .4);
        target.hpAfterPhaseB = target.openingHp * .4;
      } else if (target.opId === AEGIR_GHOST2_ID) {
        target.phaseBStatus = "substitute";
      } else {
        fallCounter += 1;
        target.phaseBStatus = "fallen";
        target.fallOrder = fallCounter;
      }
    }
    target.hitHistory.push(Math.round(target.hpAfterPhaseB));
  }
  for (const u of boardUnits) {
    u.hpAfterPhaseB = Math.round(u.hpAfterPhaseB);
    u.damageTaken = Math.round(u.damageTaken);
  }

  const totalFallenCount = fallCounter;
  let clementiaFallStacks = 0;
  for (const u of boardUnits) {
    if (u.phaseBStatus === "fallen") {
      u.finalDevourAtk = 0;
      u.finalDevourBlock = 0;
      u.finalStatus = "fallen";
      u.activeOnField = false;
      if (strategyId === "band_clementia" && egirActive && u.isAegir) {
        clementiaFallStacks += u.tier;
      }
    } else if (u.phaseBStatus === "substitute") {
      u.finalDevourAtk = u.phaseADevourAtk;
      u.finalDevourBlock = u.phaseADevourBlock;
      u.finalStatus = "substitute";
      u.activeOnField = true;
    } else {
      u.finalDevourAtk = u.phaseADevourAtk;
      u.finalDevourBlock = u.phaseADevourBlock;
      u.finalStatus = "survived";
      u.activeOnField = true;
    }
  }

  // =========================================================================
  // PHASE C: 6-Aegir Revive OR Gladiia Strategy 【猎人战法】 Bench Swap
  // =========================================================================
  const phaseCEvents = [];
  const summonedUnits = [];
  const usedBenchUids = new Set();
  const benchMeta = benchUnits.map((b, idx) => ({
    uid: b.uid,
    opId: b.opId,
    name: b.name,
    position: b.position,
    isAegir: b.isAegir,
    benchIndex: idx,
    rightRank: null,
    summonedForUid: null,
    summonedAt: null,
  }));

  let aegirBenchRank = 0;
  for (let i = benchUnits.length - 1; i >= 0; i--) {
    if (benchUnits[i].isAegir) {
      aegirBenchRank += 1;
      benchMeta[i].rightRank = aegirBenchRank;
    }
  }

  if (egirSixActive) {
    const fallenAegirs = boardUnits
      .filter((u) => u.phaseBStatus === "fallen" && u.isAegir)
      .sort((a, b) => a.fallOrder - b.fallOrder)
      .slice(0, AEGIR_SIX_TRIGGERS);

    if (strategyId === "band_egir") {
      for (const fallen of fallenAegirs) {
        const elevated = aegirIsCellElevated(boardMeta, fallen.x, fallen.y);
        let chosen = null;
        let chosenIdx = -1;
        for (let i = benchUnits.length - 1; i >= 0; i--) {
          const cand = benchUnits[i];
          if (usedBenchUids.has(cand.uid)) continue;
          if (!cand.isAegir) continue;
          if (elevated && cand.position !== "RANGED") continue;
          chosen = cand;
          chosenIdx = i;
          break;
        }
        if (chosen) {
          usedBenchUids.add(chosen.uid);
          fallen.finalStatus = "replaced";
          fallen.activeOnField = false;
          fallen.replacedByUid = chosen.uid;

          const summonedBase = {
            ...chosen,
            zone: "board",
            x: fallen.x,
            y: fallen.y,
            facing: fallen.facing,
          };
          const summonedFrontEmpty = !getFrontUnit(summonedBase);
          const { hpSources, totalHpPct, maxHp } = computeUnitMaxHp(summonedBase, summonedFrontEmpty);

          const summoned = {
            ...summonedBase,
            swallowedUids: [],
            markedByUids: [],
            rawSwallowedAtk: 0,
            rawSwallowedBlock: 0,
            phaseADevourAtk: 0,
            phaseADevourBlock: 0,
            finalDevourAtk: 0,
            finalDevourBlock: 0,
            hpSources,
            totalHpPct,
            maxHp,
            hpAfterPhaseB: maxHp,
            damageTaken: 0,
            hitsTaken: 0,
            hitsCancelled: 0,
            phaseBStatus: "summoned_from_bench",
            finalStatus: "summoned_from_bench",
            activeOnField: true,
            replacedUid: fallen.uid,
            fallOrder: null,
          };
          summonedUnits.push(summoned);
          unitByUid.set(summoned.uid, summoned);
          benchMeta[chosenIdx].summonedForUid = fallen.uid;
          benchMeta[chosenIdx].summonedAt = { x: fallen.x, y: fallen.y };
          phaseCEvents.push({
            type: "swap",
            fallenUid: fallen.uid,
            fallenName: fallen.name,
            summonedUid: summoned.uid,
            summonedName: summoned.name,
            x: fallen.x,
            y: fallen.y,
            elevated,
          });
        } else {
          fallen.swapMissed = true;
          const terrainLabel = elevated ? "高台（需远程阿戈尔）" : "地面";
          warnings.push(`歌蕾蒂娅换人落空：${fallen.name}(${fallen.x},${fallen.y} ${terrainLabel}) 整备区无合法阿戈尔替补`);
          phaseCEvents.push({
            type: "swap_missed",
            fallenUid: fallen.uid,
            fallenName: fallen.name,
            x: fallen.x,
            y: fallen.y,
            elevated,
          });
        }
      }
    } else {
      for (const fallen of fallenAegirs) {
        fallen.finalStatus = "revived";
        fallen.activeOnField = true;
        fallen.finalDevourAtk = 0;
        fallen.finalDevourBlock = 0;
        phaseCEvents.push({
          type: "revive",
          uid: fallen.uid,
          name: fallen.name,
          x: fallen.x,
          y: fallen.y,
        });
      }
    }
  }

  // Build final active field units
  const activeUnits = [
    ...boardUnits.filter((u) => u.activeOnField),
    ...summonedUnits,
  ];
  const activeByCell = new Map(activeUnits.map((u) => [`${u.x},${u.y}`, u]));

  // =========================================================================
  // PHASE D: Bard Inspire (Skadi Alter + Seaborn & Civilight, Non-Stacking),
  //          Skillful, Traits & Totals
  // =========================================================================

  // 1. Bard Inspire Providers: Skadi Alter (+ Bound Seaborn) & Civilight (魔王 S2/S3)
  // Seaborn MUST be on field if and only if Skadi Alter is active on field!
  // Inspire sources for the same stat never stack (take single maximum); Bards never receive inspire.
  const activeSkadis = activeUnits.filter((u) => u.opId === AEGIR_SKADI2_ID);
  const activeCetsyrs = activeUnits.filter((u) => u.opId === AEGIR_CETSYR_ID);
  const inspireCoverage = new Set();
  const skadiDetails = [];
  const cetsyrDetails = [];
  const inspireProviders = [];
  let resolvedSeaborn = {
    enabled: false,
    x: null,
    y: null,
    valid: false,
    freePlace: true,
    inSkadiRange: false,
    tiles: new Set(),
  };

  const occupiedKeysForSeaborn = new Set([
    ...boardUnits.map((u) => `${u.x},${u.y}`),
    ...summonedUnits.map((u) => `${u.x},${u.y}`),
  ]);

  // Opening counts persist through devour. Harmony grants effects without adding extra members.
  const hammerTypes = new Set();
  for (const u of activeUnits) {
    const benefits = id => bondStatus[id].active && (u.bonds.has(id) || u.bonds.has("maniShip"));
    u.kjeragMultiplier = !benefits("kjeragShip") ? 1 : cold === "cold" ? 1.35 + .01 * kjeragStacks : 1.25;
    u.victoriaMultiplier = benefits("victoriaShip") && u.equipment.length ? 1.25 + .008 * victoriaStacks : 1;
    u.victoriaAtk = 0;
    for (const item of u.equipment) {
      const hammer = DPS_MODEL_EQUIPMENT_BY_GAME_ID.get(item)?.hammer;
      if (hammer) hammerTypes.add(hammer);
      if (u.victoriaMultiplier > 1 && bondStatus.victoriaShip.count >= 6)
        u.victoriaAtk += AEGIR_EQUIP_MAP.get(item)?.quality === "advanced" ? .8 : .4;
    }
  }

  for (let idx = 0; idx < activeSkadis.length; idx++) {
    const skadi = activeSkadis[idx];
    // Only the core pact bonus affects the bard base. Devour stays flat.
    const ownBareCultivatedAtk = skadi.computed.final.atk;
    const skadiInspireBase = ownBareCultivatedAtk * (1 + skadi.victoriaAtk) + skadi.finalDevourAtk;
    const skillCfg = AEGIR_OPERATOR_META[AEGIR_SKADI2_ID].inspireRatios[skadiSkill];
    const ratio = skadi.quality === "elite" ? skillCfg.elite : skillCfg.initial;
    const inspireAmount = skadiInspireBase * ratio;

    const bodyTiles = getDiamondTiles(skadi.x, skadi.y, AEGIR_BARD_RADIUS, cols, rows);
    const unionTiles = new Set(bodyTiles);

    // Seaborn is strictly bound to primary active Skadi Alter:
    // If explicit coordinates are given, validate them; if no coordinates exist yet, auto-place on best empty deployable tile.
    if (idx === 0) {
      let sx = seabornX;
      let sy = seabornY;
      if (sx === null || sy === null) {
        const auto = pickFallbackSeabornTile(boardMeta, occupiedKeysForSeaborn, activeUnits, skadi, rawState?.targetUid);
        if (auto) {
          sx = auto.x;
          sy = auto.y;
        }
      }
      if (sx !== null && sy !== null) {
        const cellKey = `${sx},${sy}`;
        const deployable = sx >= 0 && sx < cols && sy >= 0 && sy < rows && !boardMeta.disabledSet.has(cellKey);
        const occupiedByOp = cellMap.has(cellKey) || activeByCell.has(cellKey);
        const inRange = bodyTiles.has(cellKey);
        const valid = deployable && !occupiedByOp;
        if (valid) {
          const sTiles = new Set();
          for (let y = Math.max(0, sy - 1); y <= Math.min(rows - 1, sy + 1); y++) {
            for (let x = Math.max(0, sx - 1); x <= Math.min(cols - 1, sx + 1); x++) {
              if (x !== sx || y !== sy) sTiles.add(`${x},${y}`);
            }
          }
          for (const t of sTiles) unionTiles.add(t);
          resolvedSeaborn = {
            enabled: true,
            x: sx,
            y: sy,
            valid: true,
            freePlace: true,
            inSkadiRange: inRange,
            tiles: sTiles,
          };
        } else {
          resolvedSeaborn = {
            enabled: true,
            x: sx,
            y: sy,
            valid: false,
            freePlace: true,
            inSkadiRange: inRange,
            tiles: new Set(),
          };
          if (!deployable) {
            warnings.push("海嗣位于不可部署格，已忽略");
          } else if (occupiedByOp) {
            warnings.push("海嗣不可与其他干员重叠，请将海嗣移至空闲可部署格");
          }
        }
      } else {
        resolvedSeaborn = {
          enabled: true,
          x: null,
          y: null,
          valid: false,
          freePlace: true,
          inSkadiRange: false,
          tiles: new Set(),
        };
      }
    }

    for (const t of unionTiles) inspireCoverage.add(t);
    const detail = {
      kind: "skadi2",
      uid: skadi.uid,
      name: skadi.name,
      x: skadi.x,
      y: skadi.y,
      finalStatus: skadi.finalStatus,
      skill: skadiSkill,
      skillLabel: skillCfg.label,
      ratio,
      ownBareCultivatedAtk,
      victoriaAtk: skadi.victoriaAtk,
      devourAtk: skadi.finalDevourAtk,
      inspireBase: skadiInspireBase,
      inspireAmount,
      bodyTiles,
      unionTiles,
    };
    skadiDetails.push(detail);
    inspireProviders.push(detail);
  }

  for (const cetsyr of activeCetsyrs) {
    const ownBareCultivatedAtk = cetsyr.computed.final.atk;
    const hpSkill = cetsyrSkill === "s3";
    const cetsyrInspireBase = hpSkill ? cetsyr.maxHp : ownBareCultivatedAtk * (1 + cetsyr.victoriaAtk) + cetsyr.finalDevourAtk;
    const skillCfg = AEGIR_OPERATOR_META[AEGIR_CETSYR_ID].inspireRatios[cetsyrSkill];
    const ratio = cetsyr.quality === "elite" ? skillCfg.elite : skillCfg.initial;
    const inspireAmount = cetsyrInspireBase * ratio;
    const bodyTiles = getDiamondTiles(cetsyr.x, cetsyr.y, AEGIR_BARD_RADIUS, cols, rows);
    // S3 adds the eight (±1, ±2) and (±2, ±1) tiles to the S2 diamond.
    if (hpSkill) {
      for (const dx of [-2, -1, 1, 2]) {
        for (const dy of [-2, -1, 1, 2]) {
          const x = cetsyr.x + dx, y = cetsyr.y + dy;
          if (Math.abs(dx) !== Math.abs(dy) && x >= 0 && x < cols && y >= 0 && y < rows) bodyTiles.add(`${x},${y}`);
        }
      }
    }
    for (const t of bodyTiles) inspireCoverage.add(t);
    const detail = {
      kind: "cetsyr",
      uid: cetsyr.uid,
      name: cetsyr.name,
      x: cetsyr.x,
      y: cetsyr.y,
      finalStatus: cetsyr.finalStatus,
      skill: cetsyrSkill,
      inspireStat: hpSkill ? "hp" : "atk",
      skillLabel: skillCfg.label,
      ratio,
      ownBareCultivatedAtk,
      victoriaAtk: cetsyr.victoriaAtk,
      devourAtk: cetsyr.finalDevourAtk,
      inspireBase: cetsyrInspireBase,
      inspireAmount,
      bodyTiles,
      unionTiles: bodyTiles,
    };
    cetsyrDetails.push(detail);
    inspireProviders.push(detail);
  }

  // 2. Skillful Coverage (Official formula: base 10 + 1*stacks ASPD; 4-tile <40 stacks, 8-tile >=40 stacks)
  // 灵巧效果为战斗开始时施加的脱手增益，灵巧干员被吞噬击倒后依然生效（含整备区换上场的灵巧干员）
  const skillfulRadiusMode = skillfulStacks >= 40 ? 8 : 4;
  const skillfulAspdBonus = skillfulActive ? 10 + skillfulStacks : 0;
  const skillfulProviders = [...boardUnits, ...summonedUnits].filter((u) => u.bonds.has("skillfulShip"));
  const skillfulCoverage = new Set();
  if (skillfulActive) {
    for (const p of skillfulProviders) {
      for (let y = Math.max(0, p.y - 1); y <= Math.min(rows - 1, p.y + 1); y++) {
        for (let x = Math.max(0, p.x - 1); x <= Math.min(cols - 1, p.x + 1); x++) {
          const ok = skillfulRadiusMode === 8
            ? Math.max(Math.abs(x - p.x), Math.abs(y - p.y)) <= 1
            : Math.abs(x - p.x) + Math.abs(y - p.y) <= 1;
          if (ok) skillfulCoverage.add(`${x},${y}`);
        }
      }
    }
  }

  // 3. Aegir Adjacent Traits (Ulpianus ATK%, Underflow ASPD, Specter Alter SP)
  const activeUlpias = activeUnits.filter((u) => u.opId === AEGIR_ULPIA_ID);
  const activeUdflows = activeUnits.filter((u) => u.opId === AEGIR_UDFLOW_ID);
  const triggeredGhost2s = boardUnits.filter(
    (u) => u.opId === AEGIR_GHOST2_ID && (u.phaseBStatus === "substitute" || u.phaseBStatus === "fallen")
  );
  const effectiveEgirStacks = egirActive ? egirStacks : 0;

  // Lateral ASPD aura from 叙拉古正装 on active units
  const lateralAspdByCell = new Map();
  for (const u of activeUnits) {
    let sideBonus = 0;
    for (const eqId of u.equipment) {
      sideBonus += aegirGetEquipStats(eqId).sideAspd;
    }
    if (sideBonus > 0) {
      for (const cellKey of getLateralCells(u)) {
        lateralAspdByCell.set(cellKey, (lateralAspdByCell.get(cellKey) || 0) + sideBonus);
      }
    }
  }

  // 4. Final Panel Summary for every unit
  const qalaisaBonus = strategyId === "band_qalaisa" ? Math.min(2.0, totalFallenCount * 0.2) : 0;
  const chenAtkBonus = strategyId === "band_weakness" ? 0.16 : 0;
  const chenAspdBonus = strategyId === "band_weakness" ? 16 : 0;

  const finalReports = new Map();
  let teamTotalEffectiveAtk = 0;

  for (const u of activeUnits) {
    const { bare, pot, mod } = u.computed;
    const basePanelAtk = u.computed.final.atk;
    const atkPctSources = [];
    if (u.opId === AEGIR_PITH_ID) atkPctSources.push({ label: "优等生特质", value: u.quality === "elite" ? .4 : .2 });
    if (u.victoriaAtk) atkPctSources.push({ label: "六维多利亚", value: u.victoriaAtk });
    let strategyAtkPct = 0;

    if (suntActive && u.quality === "elite") {
      atkPctSources.push({ label: "绝技(精锐)", value: 0.30 });
    }
    if (soloActive && u.bonds.has("soloShip")) {
      atkPctSources.push({ label: "独行", value: 0.60 });
    }
    if (amiyaBonus > 0) {
      strategyAtkPct += amiyaBonus;
      atkPctSources.push({ label: `阿米娅策略(${activeBondCount}盟约)`, value: amiyaBonus });
    }
    if (ioletaBonus > 0 && u.quality === "elite") {
      strategyAtkPct += ioletaBonus;
      atkPctSources.push({ label: `统御号令(${eliteBoardCount}精锐)`, value: ioletaBonus });
    }
    if (chenAtkBonus > 0 && u.quality === "elite") {
      strategyAtkPct += chenAtkBonus;
      atkPctSources.push({ label: "以己之长(精锐)", value: chenAtkBonus });
    }
    if (qalaisaBonus > 0) {
      strategyAtkPct += qalaisaBonus;
      atkPctSources.push({ label: `食腐之蝶(${totalFallenCount}倒地)`, value: qalaisaBonus });
    }

    let ulpiaAtkPct = 0;
    for (const ulp of activeUlpias) {
      if (isWithinOrtho4(ulp, u, true)) {
        const div = ulp.quality === "elite" ? 10 : 20;
        const pct = Math.floor(effectiveEgirStacks / div) * 0.01;
        if (pct > 0) {
          ulpiaAtkPct += pct;
          atkPctSources.push({ label: `乌尔比安(${Math.round(pct * 100)}%)`, value: pct });
        }
      }
    }

    let equipAtkPct = 0;
    let equipAspd = 0;
    let equipBlock = 0;
    for (const eqId of u.equipment) {
      const es = aegirGetEquipStats(eqId, { activeBondCount });
      const ultimate = DPS_MODEL_EQUIPMENT_BY_GAME_ID.get(eqId)?.ultimateAtk;
      if (ultimate) {
        es.atkPct += ultimate * hammerTypes.size;
        if (hammerTypes.has("speed")) es.aspd += 30;
      }
      if (es.atkPct !== 0) {
        equipAtkPct += es.atkPct;
        atkPctSources.push({ label: aegirEquipLabel(eqId), value: es.atkPct });
      }
      equipAspd += es.aspd;
      equipBlock += es.block;
    }

    const totalAtkPct = atkPctSources.reduce((sum, s) => sum + s.value, 0);
    const ownPanelAtk = basePanelAtk * (1 + totalAtkPct);

    // Inspire: take the single highest Bard source (Skadi Alter / Civilight) covering u.
    // Skill bonuses apply after devour. Keep phase B health separate from combat health.
    let hpInspireReceived = 0;
    let hpInspireSourceUid = null;
    let inspireReceived = 0;
    let inspireSourceUid = null;
    let inspireSourceName = null;
    let inspireSourceKind = null;
    let inspireOverlapCount = 0;
    const uKey = `${u.x},${u.y}`;
    if (!AEGIR_BARD_SET.has(u.opId)) {
      for (const provider of inspireProviders) {
        if (provider.uid === u.uid) continue;
        if (provider.unionTiles.has(uKey)) {
          if (provider.inspireStat === "hp") {
            if (provider.inspireAmount > hpInspireReceived) {
              hpInspireReceived = provider.inspireAmount;
              hpInspireSourceUid = provider.uid;
            }
            continue;
          }
          inspireOverlapCount += 1;
          if (provider.inspireAmount > inspireReceived) {
            inspireReceived = provider.inspireAmount;
            inspireSourceUid = provider.uid;
            inspireSourceName = provider.name;
            inspireSourceKind = provider.kind;
          }
        }
      }
    }

    // Skillful ASPD
    const hasSkillful = skillfulActive && (u.bonds.has("skillfulShip") || skillfulCoverage.has(uKey));
    const skillfulAspdReceived = hasSkillful ? skillfulAspdBonus : 0;

    // Underflow ASPD
    let underflowAspdReceived = 0;
    for (const udf of activeUdflows) {
      if (isWithinOrtho4(udf, u, true)) {
        const div = udf.quality === "elite" ? 10 : 20;
        underflowAspdReceived += Math.floor(effectiveEgirStacks / div);
      }
    }

    // Specter Alter SP recovery (surrounding 8 tiles, excluding self, Aegir only)
    let ghost2SpBonus = 0;
    if (u.isAegir) {
      for (const g2 of triggeredGhost2s) {
        if (g2.uid !== u.uid && isWithinCheby8(g2, u, false)) {
          ghost2SpBonus += g2.quality === "elite" ? 10 : 5;
        }
      }
    }

    const lateralAspd = lateralAspdByCell.get(uKey) || 0;
    const raidAspd = raidActive && raidStacks >= 50 ? 50 : 0;
    const strategyAspd = (chenAspdBonus > 0 && u.quality === "elite") ? chenAspdBonus : 0;

    const totalAspdBonus =
      (pot.aspd || 0) +
      (mod.aspd || 0) +
      equipAspd +
      lateralAspd +
      skillfulAspdReceived +
      underflowAspdReceived +
      raidAspd +
      strategyAspd;

    const effectiveAspd = Math.max(20, Math.min(600, 100 + totalAspdBonus));
    const effectiveTotalAtk = ownPanelAtk + u.finalDevourAtk + inspireReceived;
    const finalBlock = Math.max(0, bare.block + (pot.block || 0) + (mod.block || 0) + equipBlock + u.finalDevourBlock);
    const efficiencyScore = effectiveTotalAtk * effectiveAspd / 100;
    const clemntWaterRecoveryPct = u.opId === AEGIR_CLEMNT_ID
      ? Math.floor(effectiveEgirStacks / (u.quality === "elite" ? 10 : 20))
      : 0;

    teamTotalEffectiveAtk += effectiveTotalAtk;

    const devourBreakdown = (u.swallowedUids || []).map((vid) => {
      const v = unitByUid.get(vid);
      return {
        uid: v.uid,
        opId: v.opId,
        name: v.name,
        tier: v.tier,
        bareAtk: v.devourBareAtk,
        contributedAtk: v.devourBareAtk * u.cultivateAtk * u.traitAtkScale,
        block: v.devourBlock,
      };
    });

    finalReports.set(u.uid, {
      uid: u.uid,
      opId: u.opId,
      name: u.name,
      tier: u.tier,
      position: u.position,
      quality: u.quality,
      x: u.x,
      y: u.y,
      facing: u.facing,
      isAegir: u.isAegir,
      deployOrder: u.deployOrder,
      finalStatus: u.finalStatus,
      activeOnField: true,
      maxHp: u.maxHp,
      effectiveMaxHp: u.maxHp + hpInspireReceived,
      hpInspireReceived,
      hpInspireSourceUid,
      hpAfterPhaseB: u.hpAfterPhaseB,
      damageTaken: u.damageTaken,
      hitsTaken: u.hitsTaken,
      kjeragMultiplier: u.kjeragMultiplier, victoriaMultiplier: u.victoriaMultiplier,
      basePanelAtk,
      atkPctSources,
      totalAtkPct,
      strategyAtkPct,
      ownPanelAtk,
      phaseADevourAtk: u.phaseADevourAtk,
      devourFinalAtk: u.finalDevourAtk,
      devourBreakdown,
      inspireReceived,
      inspireSourceUid,
      inspireSourceName,
      inspireSourceKind,
      inspireOverlapCount,
      effectiveTotalAtk,
      finalBlock,
      hasSkillful,
      skillfulAspdReceived,
      underflowAspdReceived,
      ulpiaAtkPct,
      ghost2SpBonus,
      equipAspd,
      lateralAspd,
      strategyAspd,
      raidAspd,
      totalAspdBonus,
      effectiveAspd,
      efficiencyScore,
      clemntWaterRecoveryPct,
    });
  }

  // Resolve target carry (default: requested targetUid -> Clemnt on board -> highest effectiveTotalAtk)
  let targetUid = rawState?.targetUid || "";
  if (!targetUid || (!unitByUid.has(targetUid) && !finalReports.has(targetUid))) {
    const clemnt = activeUnits.find((u) => u.opId === AEGIR_CLEMNT_ID)
      || boardUnits.find((u) => u.opId === AEGIR_CLEMNT_ID);
    if (clemnt) {
      targetUid = clemnt.uid;
    } else if (activeUnits.length > 0) {
      let best = activeUnits[0];
      for (const u of activeUnits) {
        if ((finalReports.get(u.uid)?.effectiveTotalAtk || 0) > (finalReports.get(best.uid)?.effectiveTotalAtk || 0)) {
          best = u;
        }
      }
      targetUid = best.uid;
    } else {
      targetUid = "";
    }
  }

  const targetUnit = targetUid ? unitByUid.get(targetUid) || null : null;
  const targetReport = targetUid ? finalReports.get(targetUid) || null : null;

  // Build ordered settlement table
  const settlementRows = [
    ...boardUnits.slice().sort((a, b) => {
      if (a.deployOrder !== null && b.deployOrder !== null) return a.deployOrder - b.deployOrder;
      if (a.deployOrder !== null) return -1;
      if (b.deployOrder !== null) return 1;
      return a.x - b.x || a.y - b.y;
    }),
    ...summonedUnits,
  ].map((u) => {
    const report = finalReports.get(u.uid) || null;
    const replacedBy = u.replacedByUid ? unitByUid.get(u.replacedByUid) : null;
    const replacedUnit = u.replacedUid ? unitByUid.get(u.replacedUid) : null;
    return {
      uid: u.uid,
      opId: u.opId,
      name: u.name,
      tier: u.tier,
      position: u.position,
      quality: u.quality,
      x: u.x,
      y: u.y,
      facing: u.facing,
      isAegir: u.isAegir,
      deployOrder: u.deployOrder,
      swallowedNames: (u.swallowedUids || []).map((id) => unitByUid.get(id)?.name || id),
      swallowedUids: u.swallowedUids || [],
      markedByUids: u.markedByUids || [],
      rawSwallowedAtk: u.rawSwallowedAtk || 0,
      phaseADevourAtk: u.phaseADevourAtk || 0,
      devourFinalAtk: u.finalDevourAtk || 0,
      maxHp: u.maxHp || 0,
      openingHp: Math.round(u.openingHp ?? u.maxHp),
      defense: u.defense,
      hitDamage: u.hitDamage,
      moduleReviveHit: u.moduleReviveHit,
      firstLifeStacks: u.firstLifeStacks,
      hitHistory: u.hitHistory || [],
      hpInspireReceived: report?.hpInspireReceived ?? 0,
      damageTaken: u.damageTaken || 0,
      hpAfterPhaseB: u.hpAfterPhaseB ?? 0,
      hitsTaken: u.hitsTaken || 0,
      hitsCancelled: u.hitsCancelled || 0,
      phaseBStatus: u.phaseBStatus,
      finalStatus: u.finalStatus,
      fallOrder: u.fallOrder,
      replacedByUid: u.replacedByUid || null,
      replacedByName: replacedBy?.name || null,
      replacedUid: u.replacedUid || null,
      replacedName: replacedUnit?.name || null,
      swapMissed: Boolean(u.swapMissed),
      effectiveTotalAtk: report ? report.effectiveTotalAtk : 0,
      inspireReceived: report ? report.inspireReceived : 0,
      hasSkillful: report ? report.hasSkillful : false,
      totalAspdBonus: report ? report.totalAspdBonus : 0,
      effectiveAspd: report ? report.effectiveAspd : 100,
      finalBlock: report ? report.finalBlock : 0,
    };
  });

  // Classify visual edge sets: target chain, skadi chain, shared chain
  const targetEdgeKeys = new Set();
  const skadiEdgeKeys = new Set();
  const primarySkadiUid = activeSkadis[0]?.uid || boardUnits.find((u) => u.opId === AEGIR_SKADI2_ID)?.uid || "";

  for (const e of devourEdges) {
    const key = `${e.fromUid}->${e.toUid}`;
    if (e.actorUid === targetUid) targetEdgeKeys.add(key);
    if (e.actorUid === primarySkadiUid) skadiEdgeKeys.add(key);
  }

  return {
    boardMeta,
    egirStacks,
    skillfulStacks,
    steadStacks,
    deputStacks,
    raidStacks, kjeragStacks, victoriaStacks, cold,
    strategyId,
    skadiSkill,
    cetsyrSkill,
    boardCount: boardUnits.length,
    maxPopulation,
    bondStatus,
    activeBondCount,
    egirCount,
    egirActive,
    egirSixActive,
    skillfulActive,
    skillfulRadiusMode,
    skillfulAspdBonus,
    steadActive,
    boardUnits,
    unplacedBoardUnits,
    benchUnits,
    benchMeta,
    summonedUnits,
    activeUnits,
    activeByCell,
    sortedAegirActors,
    markSources,
    swallowedBy,
    markEvents,
    devourEdges,
    targetEdgeKeys,
    skadiEdgeKeys,
    devourStacksGained,
    clementiaFallStacks,
    totalAegirStacksGained: devourStacksGained + clementiaFallStacks,
    totalFallenCount,
    phaseCEvents,
    skadiDetails,
    cetsyrDetails,
    inspireProviders,
    primarySkadiUid,
    seaborn: resolvedSeaborn,
    inspireCoverage,
    skillfulCoverage,
    finalReports,
    teamTotalEffectiveAtk,
    targetUid,
    targetUnit,
    targetReport,
    settlementRows,
    warnings,
  };
}
