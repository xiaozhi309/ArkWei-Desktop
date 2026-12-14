import { DIRECTIONS, classifyTrait, simulateRound } from "./engine.mjs";
import { getBattlefieldMap } from "./maps.mjs";

export const MAX_ROSTER_EXTRA_UNITS = 4;

const DIR_KEYS = Object.keys(DIRECTIONS); // ["up", "down", "left", "right"]

function activeStackGain(sim) {
  return Object.values(sim.summaryByBond).reduce((sum, bond) =>
    sum + (bond.active && sim.bondViews[bond.bondId].stackable ? bond.totalGain : 0), 0);
}

function unitNeedsFacing(unit) {
  for (const t of [...unit.prepTraits, ...unit.battleTraits]) {
    const kind = classifyTrait(t);
    const p = t.params || {};
    const eff = t.effectType || "";
    if (kind === "grant" && !p.check_bond_id) return true; // 华法琳
    if (kind === "extra") return true; // 阿米娅
    if (kind === "cap" && p.range_id === "1-1") return true; // 凛御银灰
    if (p.bond_type === "bond_allinrange") return true; // 佩佩 (behind)
    if (
      eff === "SERVER_ADD_BOND_POSITION" ||
      eff === "SERVER_ADD_BOND_POSITION_COUNT_SELL_PRICE" ||
      eff === "SERVER_TRIGGER_ANOTHER" ||
      eff === "SERVER_TRIGGER_FRONT_COUNT" ||
      eff === "SERVER_FRONT_SAME_EFFECT_PREP_FIN"
    ) {
      return true;
    }
  }
  return false;
}

function cloneOptimizerState(st) {
  return {
    ...st,
    units: st.units.map((u) => ({
      ...u,
      equipment: [...(u.equipment || [])],
      customEvents: { ...(u.customEvents || {}) },
    })),
  };
}

function buildValidCells(cols, rows, disabledSet) {
  const validCells = [];
  for (let y = 0; y < rows; y++) {
    for (let x = 0; x < cols; x++) {
      if (!disabledSet.has(`${x},${y}`)) {
        // Compute neighbor centrality score so core units prefer central high-degree cells
        let ortho = 0;
        let diag = 0;
        for (let dy = -1; dy <= 1; dy++) {
          for (let dx = -1; dx <= 1; dx++) {
            if (dx === 0 && dy === 0) continue;
            const nx = x + dx;
            const ny = y + dy;
            if (nx >= 0 && nx < cols && ny >= 0 && ny < rows && !disabledSet.has(`${nx},${ny}`)) {
              if (Math.abs(dx) + Math.abs(dy) === 1) ortho++;
              else diag++;
            }
          }
        }
        validCells.push({ x, y, ortho, diag, degree: ortho * 3 + diag });
      }
    }
  }
  return validCells;
}

function computeUnitPriorityScore(rawUnit, simUnit, targetBond) {
  let prio = 0;
  if (simUnit?.bonds.has(targetBond)) prio += 20;
  if (simUnit?.battleTraits.some((t) => classifyTrait(t) === "battle")) prio += 30;
  if (simUnit?.prepTraits.length) prio += 10;
  if ((simUnit?.salePrice || 1) > 1) prio += 8;
  // Directional supports want orthogonal neighbors of center; M3 wants diagonal; VVAN / fillers can stand anywhere!
  if (simUnit && unitNeedsFacing(simUnit)) prio += 15;
  if (simUnit?.opName === "Mon3tr") prio += 12;
  if (simUnit?.opName === "薇薇安娜" || rawUnit.traitDisabled) prio -= 25;
  return prio;
}

function buildScoringHelpers(rawState, options = {}) {
  const targetBond = rawState.targetBond || "skillfulShip";
  const totalMode = options.scoreMode === "total";
  const targetGain = (sim) => sim.summaryByBond[targetBond]?.totalGain || 0;
  const objectiveGain = totalMode ? activeStackGain : targetGain;
  // Each bond is capped at 999. The secondary score cannot outweigh one primary layer.
  const scoreSimulation = (sim) => {
    const target = targetGain(sim);
    const total = activeStackGain(sim);
    return totalMode ? total * 10000000 + target * 100 : target * 10000000 + total * 100;
  };
  return { targetBond, totalMode, objectiveGain, scoreSimulation };
}

function isPlacedOnValidCell(u, cols, rows, disabledSet) {
  return (
    u.zone !== "bench" &&
    Number.isInteger(u.x) &&
    Number.isInteger(u.y) &&
    u.x >= 0 &&
    u.x < cols &&
    u.y >= 0 &&
    u.y < rows &&
    !disabledSet.has(`${u.x},${u.y}`)
  );
}

function bestFacingForUnit(state, idx, scoreSimulation) {
  let bestDir = null;
  let bestScore = -1;
  if (idx < 0 || idx >= state.units.length) return null;
  const origDir = state.units[idx].facing || "right";

  for (const dir of DIR_KEYS) {
    state.units[idx].facing = dir;
    const sim = simulateRound(state);
    const sc = scoreSimulation(sim) + (dir === origDir ? 1 : 0);
    if (sc > bestScore) {
      bestScore = sc;
      bestDir = dir;
    }
  }
  state.units[idx].facing = bestDir || origDir;
  return bestScore;
}

function polishActiveState(workState, activeIndices, directionalUids, strategyNeedsTarget, strategyTargetUids, scoreSimulation) {
  for (const idx of activeIndices) {
    const u = workState.units[idx];
    if (u.zone === "bench" || u.x == null || u.y == null) continue;
    if (directionalUids.has(u.uid)) {
      bestFacingForUnit(workState, idx, scoreSimulation);
    }
  }
  if (strategyNeedsTarget && strategyTargetUids.length > 0) {
    let bestTarget = workState.strategyTargetUid;
    let localBest = -1;
    for (const tUid of strategyTargetUids) {
      workState.strategyTargetUid = tUid;
      const sc = scoreSimulation(simulateRound(workState));
      if (sc > localBest) {
        localBest = sc;
        bestTarget = tUid;
      }
    }
    workState.strategyTargetUid = bestTarget;
    return localBest;
  }
  return scoreSimulation(simulateRound(workState));
}

/**
 * Automatically optimize board coordinates (x, y), unit facings (up/down/left/right),
 * and targeted strategy recipient (`strategyTargetUid`) on an M×N grid with disabledCells.
 * When `options.placedOnly` is true, only units currently placed on valid board cells are moved.
 */
export function optimizeBoardLayout(rawState, options = {}) {
  const { targetBond, objectiveGain, scoreSimulation } = buildScoringHelpers(rawState, options);
  const baseSim = simulateRound(rawState);
  const cols = baseSim.boardCols;
  const rows = baseSim.boardRows;
  const disabledSet = new Set(getBattlefieldMap(rawState.mapId)?.disabledCells ?? rawState.disabledCells ?? []);
  const validCells = buildValidCells(cols, rows, disabledSet);

  const beforeGain = objectiveGain(baseSim);
  const beforeScore = scoreSimulation(baseSim);
  const placedOnly = Boolean(options.placedOnly);

  const boardIndices = [];
  rawState.units.forEach((u, idx) => {
    if (placedOnly) {
      if (isPlacedOnValidCell(u, cols, rows, disabledSet)) boardIndices.push(idx);
    } else if (u.zone !== "bench") {
      boardIndices.push(idx);
    }
  });

  if (boardIndices.length === 0 || validCells.length === 0) {
    return {
      improved: false,
      beforeGain,
      afterGain: beforeGain,
      delta: 0,
      state: rawState,
      sim: baseSim,
    };
  }

  let bestState = cloneOptimizerState(rawState);
  let bestScore = beforeScore;

  const activeUidSet = new Set(boardIndices.map((idx) => rawState.units[idx].uid));
  const simUnitByUid = new Map(baseSim.units.map((u) => [u.uid, u]));

  // Identify which active board units actually care about facing
  const directionalUids = new Set(
    baseSim.units
      .filter((unit) => activeUidSet.has(unit.uid) && unitNeedsFacing(unit))
      .map((unit) => unit.uid)
  );

  const strategyNeedsTarget = Boolean(baseSim.strategy?.stackMeta?.needsTarget);
  const strategyIncludesBench = baseSim.strategy?.id === "band_gain";
  const hasSpatialScoring = boardIndices.length > validCells.length || directionalUids.size > 0
    || baseSim.strategy?.id === "band_clementia"
    || baseSim.units.some((unit) => activeUidSet.has(unit.uid) && [...unit.prepTraits, ...unit.battleTraits].some((trait) =>
      (classifyTrait(trait) === "cap" && trait.params?.range_id === "x-4")
      || trait.params?.add_method === "same_row"));
  if (baseSim.strategy?.id === "band_clementia") {
    for (const uid of activeUidSet) directionalUids.add(uid);
  }

  const getCandidateTargetUids = (workState) => {
    const uids = [];
    for (const idx of boardIndices) {
      const u = workState.units[idx];
      if (u.zone !== "bench" && u.x != null && u.y != null) uids.push(u.uid);
    }
    if (strategyIncludesBench) {
      for (const u of workState.units) {
        if (u.zone === "bench") uids.push(u.uid);
      }
    }
    return uids;
  };

  // Local polish: optimize all placed directional units' facings + strategyTargetUid
  function polishFacingsAndStrategy(workState) {
    return polishActiveState(
      workState,
      boardIndices,
      directionalUids,
      strategyNeedsTarget,
      strategyNeedsTarget ? getCandidateTargetUids(workState) : [],
      scoreSimulation
    );
  }

  // First try polishing current placement's facings & strategy target without moving tiles
  {
    const polished = cloneOptimizerState(rawState);
    // Ensure any unplaced board units (up to validCells.length, when !placedOnly) get a valid cell
    const used = new Set();
    for (const idx of boardIndices) {
      const u = polished.units[idx];
      const key = `${u.x},${u.y}`;
      if (isPlacedOnValidCell(u, cols, rows, disabledSet) && !used.has(key)) {
        used.add(key);
      } else {
        u.x = null;
        u.y = null;
      }
    }
    for (const idx of boardIndices) {
      const u = polished.units[idx];
      if (u.x == null) {
        const free = validCells.find((c) => !used.has(`${c.x},${c.y}`));
        if (free) {
          u.x = free.x;
          u.y = free.y;
          used.add(`${free.x},${free.y}`);
        }
      }
    }
    const sc = polishFacingsAndStrategy(polished);
    if (sc > bestScore) {
      bestScore = sc;
      bestState = cloneOptimizerState(polished);
    }
  }

  // Build constructive seed + multi-start hill climbing over cell assignments
  // Categorize board units by heuristic priority for central cells
  const sortedCells = [...validCells].sort((a, b) => b.degree - a.degree);
  const unitPriority = boardIndices.map((idx) => {
    const u = rawState.units[idx];
    const simU = simUnitByUid.get(u.uid);
    return { idx, prio: computeUnitPriorityScore(u, simU, targetBond) };
  });
  unitPriority.sort((a, b) => b.prio - a.prio);

  // Deterministic seed 1: place highest-priority units on highest-degree cells
  const seeds = [];
  {
    const seeded = cloneOptimizerState(bestState);
    unitPriority.forEach((item, rank) => {
      const cell = sortedCells[rank] || null;
      seeded.units[item.idx].x = cell ? cell.x : null;
      seeded.units[item.idx].y = cell ? cell.y : null;
    });
    seeds.push(seeded);
  }
  // Seed 2: start from current bestState
  seeds.push(cloneOptimizerState(bestState));

  // Deterministic pseudo-RNG for reproducible fast search
  let rngState = 20261207;
  const nextRand = () => {
    rngState = (rngState * 1664525 + 1013904223) >>> 0;
    return rngState / 4294967296;
  };

  // Add randomized perturbations around central cells
  const randomStarts = hasSpatialScoring ? options.randomStarts ?? 3 : 0;
  const searchSteps = hasSpatialScoring ? options.searchSteps ?? 36 : 0;
  for (let r = 0; r < randomStarts; r++) {
    const s = cloneOptimizerState(seeds[0]);
    const pool = [...validCells];
    for (let i = pool.length - 1; i > 0; i--) {
      const j = Math.floor(nextRand() * (i + 1));
      [pool[i], pool[j]] = [pool[j], pool[i]];
    }
    unitPriority.forEach((item, rank) => {
      const cell = pool[rank] || null;
      s.units[item.idx].x = cell ? cell.x : null;
      s.units[item.idx].y = cell ? cell.y : null;
    });
    seeds.push(s);
  }

  for (const startSeed of seeds) {
    let cur = cloneOptimizerState(startSeed);
    let curScore = polishFacingsAndStrategy(cur);
    if (curScore > bestScore) {
      bestScore = curScore;
      bestState = cloneOptimizerState(cur);
    }

    // Hill-climb with swap(unitA, unitB) and move(unitA, emptyCell)
    for (let step = 0; step < searchSteps; step++) {
      const candidate = cloneOptimizerState(cur);
      const roll = nextRand();

      if (roll < 0.6 && boardIndices.length >= 2) {
        // Swap positions of two board units (can also swap an on-grid unit with an off-grid board unit if squad > grid size!)
        const a = boardIndices[Math.floor(nextRand() * boardIndices.length)];
        let b = boardIndices[Math.floor(nextRand() * boardIndices.length)];
        if (a === b) b = boardIndices[(boardIndices.indexOf(a) + 1) % boardIndices.length];
        const tx = candidate.units[a].x;
        const ty = candidate.units[a].y;
        candidate.units[a].x = candidate.units[b].x;
        candidate.units[a].y = candidate.units[b].y;
        candidate.units[b].x = tx;
        candidate.units[b].y = ty;
      } else {
        // Move a random unit to an unoccupied valid cell
        const occupied = new Set(
          boardIndices
            .map((i) => candidate.units[i])
            .filter((u) => u.x != null && u.y != null)
            .map((u) => `${u.x},${u.y}`)
        );
        const emptyCells = validCells.filter((c) => !occupied.has(`${c.x},${c.y}`));
        if (emptyCells.length > 0) {
          const a = boardIndices[Math.floor(nextRand() * boardIndices.length)];
          const targetCell = emptyCells[Math.floor(nextRand() * emptyCells.length)];
          candidate.units[a].x = targetCell.x;
          candidate.units[a].y = targetCell.y;
        } else if (boardIndices.length >= 2) {
          const a = boardIndices[0];
          const b = boardIndices[1 + Math.floor(nextRand() * (boardIndices.length - 1))];
          const tx = candidate.units[a].x;
          const ty = candidate.units[a].y;
          candidate.units[a].x = candidate.units[b].x;
          candidate.units[a].y = candidate.units[b].y;
          candidate.units[b].x = tx;
          candidate.units[b].y = ty;
        }
      }

      // Point-orient directional units adjacent to affected coordinates
      const candScore = polishFacingsAndStrategy(candidate);
      if (candScore >= curScore) {
        cur = candidate;
        curScore = candScore;
        if (candScore > bestScore) {
          bestScore = candScore;
          bestState = cloneOptimizerState(candidate);
        }
      }
    }
  }

  const afterSim = simulateRound(bestState);
  const afterGain = objectiveGain(afterSim);
  const improved = bestScore > beforeScore;

  return {
    improved,
    beforeGain,
    afterGain,
    delta: afterGain - beforeGain,
    state: improved ? bestState : rawState,
    sim: improved ? afterSim : baseSim,
  };
}

function rosterUnitEquivKey(u) {
  const eq = [...(u.equipment || [])].sort().join(",");
  const ev = Object.entries(u.customEvents || {})
    .filter(([, v]) => v !== "" && v != null)
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([k, v]) => `${k}=${v}`)
    .join(",");
  return `${u.opId}|${u.quality === "initial" ? "i" : "e"}|${u.traitDisabled ? 1 : 0}|${u.salePrice ?? ""}|${eq}|${ev}`;
}

function generateMultisetCombinations(poolIndices, rawUnits, k) {
  // Group identical units so duplicate copies don't multiply equivalent combinations.
  // Preserve original order inside each group (currently placed units come first when sorted by caller).
  const groups = [];
  const byKey = new Map();
  for (const idx of poolIndices) {
    const key = rosterUnitEquivKey(rawUnits[idx]);
    let group = byKey.get(key);
    if (!group) {
      group = [];
      byKey.set(key, group);
      groups.push(group);
    }
    group.push(idx);
  }

  const suffixAvail = new Array(groups.length + 1).fill(0);
  for (let i = groups.length - 1; i >= 0; i--) {
    suffixAvail[i] = suffixAvail[i + 1] + groups[i].length;
  }

  const results = [];
  const chosen = [];
  function dfs(groupIdx, needed) {
    if (needed === 0) {
      results.push([...chosen]);
      return;
    }
    if (groupIdx >= groups.length || suffixAvail[groupIdx] < needed) return;
    const group = groups[groupIdx];
    const maxTake = Math.min(group.length, needed);
    const minTake = Math.max(0, needed - suffixAvail[groupIdx + 1]);
    for (let take = maxTake; take >= minTake; take--) {
      for (let i = 0; i < take; i++) chosen.push(group[i]);
      dfs(groupIdx + 1, needed - take);
      chosen.length -= take;
    }
  }
  dfs(0, k);
  return results;
}

/**
 * Inspect pool & limit eligibility for optimizing across currently placed field units + bench units.
 * Unplaced board units ("待摆放干员") are strictly excluded.
 */
export function getRosterOptimizationMeta(rawState, maxExtra = MAX_ROSTER_EXTRA_UNITS) {
  const baseSim = simulateRound(rawState);
  const cols = baseSim.boardCols;
  const rows = baseSim.boardRows;
  const disabledSet = new Set(getBattlefieldMap(rawState.mapId)?.disabledCells ?? rawState.disabledCells ?? []);
  const validCells = buildValidCells(cols, rows, disabledSet);
  const maxFieldSlots = Math.min(validCells.length, baseSim.maxPopulation);

  const fieldIndices = [];
  const benchIndices = [];
  rawState.units.forEach((u, idx) => {
    if (u.zone === "bench") benchIndices.push(idx);
    else if (isPlacedOnValidCell(u, cols, rows, disabledSet)) fieldIndices.push(idx);
  });

  const poolIndices = [...fieldIndices, ...benchIndices];
  const poolCount = poolIndices.length;
  const targetCount = Math.min(maxFieldSlots, poolCount);
  const extraCount = Math.max(0, poolCount - targetCount);
  const isOverPop = fieldIndices.length > maxFieldSlots;

  return {
    baseSim,
    validCells,
    maxFieldSlots,
    fieldIndices,
    benchIndices,
    poolIndices,
    poolCount,
    targetCount,
    extraCount,
    maxExtra,
    isOverPop,
    exceedsLimit: extraCount > maxExtra,
  };
}

/**
 * Optimize both unit selection (from currently placed field units + bench units, excluding unplaced board units)
 * and board layout/facings/strategy target under the population and grid limit.
 * Refuses to run when (N - K) > maxExtra (default 4).
 */
export function optimizeRosterLayout(rawState, options = {}) {
  const maxExtra = options.maxExtra ?? MAX_ROSTER_EXTRA_UNITS;
  const { targetBond, objectiveGain, scoreSimulation } = buildScoringHelpers(rawState, options);
  const meta = getRosterOptimizationMeta(rawState, maxExtra);
  const {
    baseSim,
    validCells,
    fieldIndices,
    benchIndices,
    poolIndices,
    poolCount,
    targetCount,
    extraCount,
    isOverPop,
    exceedsLimit,
  } = meta;

  const beforeGain = objectiveGain(baseSim);
  const beforeScore = scoreSimulation(baseSim);

  const baseResult = {
    improved: false,
    beforeGain,
    afterGain: beforeGain,
    delta: 0,
    poolCount,
    targetCount,
    extraCount,
    maxExtra,
    evaluatedCombinations: 0,
    movedToBoard: [],
    movedToBench: [],
    fixedOverPop: false,
    state: rawState,
    sim: baseSim,
  };

  if (poolCount === 0 || validCells.length === 0) {
    return { ...baseResult, status: "empty" };
  }
  if (exceedsLimit) {
    return { ...baseResult, status: "too_many" };
  }
  if (benchIndices.length === 0 && !isOverPop) {
    return { ...baseResult, status: "no_bench" };
  }

  const simUnitByUid = new Map(baseSim.units.map((u) => [u.uid, u]));
  const sortedCells = [...validCells].sort((a, b) => b.degree - a.degree);
  const priorityByIdx = new Map(
    poolIndices.map((idx) => {
      const u = rawState.units[idx];
      return [idx, computeUnitPriorityScore(u, simUnitByUid.get(u.uid), targetBond)];
    })
  );

  const directionalUids = new Set(
    baseSim.units
      .filter((unit) => (unit.hasPos || unit.zone === "bench") && unitNeedsFacing(unit))
      .map((unit) => unit.uid)
  );
  if (baseSim.strategy?.id === "band_clementia") {
    for (const idx of poolIndices) directionalUids.add(rawState.units[idx].uid);
  }
  const strategyNeedsTarget = Boolean(baseSim.strategy?.stackMeta?.needsTarget);
  const strategyIncludesBench = baseSim.strategy?.id === "band_gain";

  // Put currently placed units first in poolIndices so multiset tie-breaking prefers minimal churn
  const combinations = generateMultisetCombinations(poolIndices, rawState.units, targetCount);

  // Stage 1: Constructive placement + single facing/strategy polish for each unique K-combination
  const stage1Ranked = [];
  const skipInactiveTarget = !options.scoreMode || options.scoreMode !== "total";
  const canStrategyActivateTarget = baseSim.strategy?.id === "band_evolve" && targetBond === "suntShip";
  for (const chosenIndices of combinations) {
    const chosenSet = new Set(chosenIndices);
    const rankedChosen = [...chosenIndices].sort((a, b) => priorityByIdx.get(b) - priorityByIdx.get(a));
    const cand = cloneOptimizerState(rawState);

    for (const idx of poolIndices) {
      if (!chosenSet.has(idx)) {
        cand.units[idx].zone = "bench";
        cand.units[idx].x = null;
        cand.units[idx].y = null;
      }
    }
    rankedChosen.forEach((idx, rank) => {
      const cell = sortedCells[rank];
      cand.units[idx].zone = "board";
      cand.units[idx].x = cell ? cell.x : null;
      cand.units[idx].y = cell ? cell.y : null;
    });

    // Exact pruning: rotating facings / picking strategy target cannot activate an inactive target bond
    // (except band_evolve + suntShip). Skip expensive polish when target bond is inactive and scores 0.
    if (skipInactiveTarget && !canStrategyActivateTarget) {
      const quickSim = simulateRound(cand);
      const quickGain = objectiveGain(quickSim);
      if (!quickSim.bondViews[targetBond]?.active && quickGain === 0) {
        stage1Ranked.push({ score: scoreSimulation(quickSim), state: cand, chosenIndices: rankedChosen });
        continue;
      }
    }

    const targetUids = strategyNeedsTarget
      ? (strategyIncludesBench
          ? poolIndices.map((idx) => cand.units[idx].uid)
          : rankedChosen
              .filter((idx) => {
                const simU = simUnitByUid.get(cand.units[idx].uid);
                return !skipInactiveTarget || simU?.bonds.has(targetBond) || (simU?.battleTraits.length || 0) > 0;
              })
              .map((idx) => cand.units[idx].uid))
      : [];
    const effectiveTargetUids = targetUids.length > 0
      ? targetUids
      : (strategyNeedsTarget ? rankedChosen.map((idx) => cand.units[idx].uid) : []);

    const sc = polishActiveState(
      cand,
      rankedChosen,
      directionalUids,
      strategyNeedsTarget,
      effectiveTargetUids,
      scoreSimulation
    );
    stage1Ranked.push({ score: sc, state: cand, chosenIndices: rankedChosen });
  }

  stage1Ranked.sort((a, b) => b.score - a.score);

  // Stage 2: Full board layout optimization on top-M combinations
  const topLimit = Math.min(stage1Ranked.length, options.topCandidates ?? 4);
  const refineStarts = options.refineStarts ?? 1;
  const refineSteps = options.refineSteps ?? 20;

  let bestState = null;
  let bestScore = -1;

  for (let i = 0; i < topLimit; i++) {
    const entry = stage1Ranked[i];
    if (entry.score > bestScore) {
      bestScore = entry.score;
      bestState = entry.state;
    }
    const refined = optimizeBoardLayout(entry.state, {
      scoreMode: options.scoreMode,
      placedOnly: true,
      randomStarts: refineStarts,
      searchSteps: refineSteps,
    });
    const refScore = scoreSimulation(refined.sim);
    if (refScore > bestScore) {
      bestScore = refScore;
      bestState = refined.state;
    }
  }

  // Also check optimizing current field-only state when !isOverPop (e.g. if keeping bench units scores higher)
  if (!isOverPop && fieldIndices.length > 0) {
    const currentOnly = optimizeBoardLayout(rawState, {
      scoreMode: options.scoreMode,
      placedOnly: true,
    });
    const curOptScore = scoreSimulation(currentOnly.sim);
    if (curOptScore > bestScore) {
      bestScore = curOptScore;
      bestState = currentOnly.state;
    }
  }

  // Final thorough polish on the winning subset
  if (bestState) {
    const finalPolish = optimizeBoardLayout(bestState, {
      scoreMode: options.scoreMode,
      placedOnly: true,
      randomStarts: options.randomStarts ?? 3,
      searchSteps: options.searchSteps ?? 36,
    });
    const finalScore = scoreSimulation(finalPolish.sim);
    if (finalScore >= bestScore) {
      bestScore = finalScore;
      bestState = finalPolish.state;
    }
  }

  const shouldApply = Boolean(bestState) && (isOverPop || bestScore > beforeScore);
  const finalState = shouldApply ? bestState : rawState;
  const afterSim = shouldApply ? simulateRound(finalState) : baseSim;
  const afterGain = objectiveGain(afterSim);

  const beforeFieldUids = new Set(fieldIndices.map((idx) => rawState.units[idx].uid));
  const afterFieldUids = new Set(afterSim.fieldUnits.map((u) => u.uid));
  const movedToBoard = [];
  const movedToBench = [];
  if (shouldApply) {
    for (const idx of poolIndices) {
      const uid = rawState.units[idx].uid;
      const name = simUnitByUid.get(uid)?.displayName || uid;
      const wasField = beforeFieldUids.has(uid);
      const nowField = afterFieldUids.has(uid);
      if (!wasField && nowField) movedToBoard.push(name);
      else if (wasField && !nowField) movedToBench.push(name);
    }
  }

  return {
    status: "ok",
    improved: shouldApply,
    fixedOverPop: shouldApply && isOverPop,
    beforeGain,
    afterGain,
    delta: afterGain - beforeGain,
    poolCount,
    targetCount,
    extraCount,
    maxExtra,
    evaluatedCombinations: combinations.length,
    movedToBoard,
    movedToBench,
    state: finalState,
    sim: afterSim,
  };
}
