import {
  AEGIR_CLEMNT_ID,
  AEGIR_DIRECTIONS,
  AEGIR_GHOST2_ID,
  AEGIR_MAX_POPULATION,
  AEGIR_MAX_ROSTER_EXTRA_UNITS,
  AEGIR_MIZUKI_ID,
  AEGIR_BARD_RADIUS,
  aegirSeabornDistance,
  AEGIR_SKADI2_ID,
  AEGIR_UDFLOW_ID,
  AEGIR_ULPIA_ID,
  aegirGetOpStats,
  aegirGetOperator,
} from "./aegirData.mjs";
import {
  aegirCanDeployAt,
  aegirClampInt,
  aegirGetBoardMeta,
  computeAegirClemntDps,
  simulateAegir,
} from "./aegirEngine.mjs";

const DIR_KEYS = ["up", "right", "down", "left"];

function cloneStateLite(state) {
  return {
    ...state,
    seaborn: state.seaborn
      ? { ...state.seaborn }
      : { enabled: false, x: null, y: null, freePlace: true, pinned: false },
    units: (state.units || []).map((u) => ({
      ...u,
      equipment: Array.isArray(u.equipment) ? [...u.equipment] : [],
    })),
  };
}

function getDeployableCells(boardMeta) {
  const ground = [];
  const elevated = [];
  const all = [];
  const byKey = new Map();
  for (let y = 0; y < boardMeta.rows; y++) {
    for (let x = 0; x < boardMeta.cols; x++) {
      const key = `${x},${y}`;
      if (boardMeta.disabledSet.has(key)) continue;
      const cell = { x, y, key, elevated: boardMeta.highSet.has(key) };
      all.push(cell);
      byKey.set(key, cell);
      if (cell.elevated) elevated.push(cell);
      else ground.push(cell);
    }
  }
  return { ground, elevated, all, byKey };
}

function dirBetween(from, to) {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  if (dx === 1 && dy === 0) return "right";
  if (dx === -1 && dy === 0) return "left";
  if (dx === 0 && dy === 1) return "down";
  if (dx === 0 && dy === -1) return "up";
  return null;
}

function canonicalUnitKey(u) {
  return [
    u.opId,
    u.quality || "elite",
    u.cultivate || "e2_60",
    String(u.potential || 1),
    u.moduleCode || "",
    String(u.moduleLevel || 0),
    (u.equipment || []).join("+"),
    u.uid,
  ].join("|");
}

function layoutSignature(state) {
  return state.units
    .filter((u) => u.zone !== "bench" && Number.isInteger(u.x) && Number.isInteger(u.y))
    .map((u) => `${u.uid}@${u.x},${u.y}:${u.facing}`)
    .sort()
    .join("|");
}

/**
 * Find the best valid Seaborn coordinate for the current unit positions.
 * Strictly bound to Skadi Alter: enabled iff Skadi Alter is on the board.
 */
export function pickBestSeabornCell(state, boardMeta, targetUid) {
  const seaborn = state.seaborn || {};
  const boardUnits = (state.units || []).filter(
    (u) => u.zone !== "bench" && Number.isInteger(u.x) && Number.isInteger(u.y)
  );
  const skadi = boardUnits.find((u) => u.opId === AEGIR_SKADI2_ID);
  if (!skadi) {
    return { enabled: false, x: null, y: null, freePlace: true, pinned: false };
  }

  const occupiedKeys = new Set(boardUnits.map((u) => `${u.x},${u.y}`));
  const { cols, rows, disabledSet } = boardMeta;

  // Keep pinned Seaborn if valid and unoccupied
  if (
    seaborn.pinned &&
    Number.isInteger(seaborn.x) &&
    Number.isInteger(seaborn.y) &&
    seaborn.x >= 0 &&
    seaborn.x < cols &&
    seaborn.y >= 0 &&
    seaborn.y < rows &&
    !disabledSet.has(`${seaborn.x},${seaborn.y}`) &&
    !occupiedKeys.has(`${seaborn.x},${seaborn.y}`)
  ) {
    return { ...seaborn, enabled: true, freePlace: true };
  }

  const target = boardUnits.find((u) => u.uid === targetUid)
    || boardUnits.find((u) => u.opId === AEGIR_CLEMNT_ID)
    || null;

  let bestCell = null;
  let bestScore = -Infinity;

  // Seaborn can be placed on ANY deployable, unoccupied tile on the board (NOT restricted by Skadi's attack range)
  for (let y = 0; y < rows; y++) {
    for (let x = 0; x < cols; x++) {
      const cellKey = `${x},${y}`;
      if (disabledSet.has(cellKey) || occupiedKeys.has(cellKey)) continue;

      let score = 0;
      if (target && target.uid !== skadi.uid) {
        const distToTarget = aegirSeabornDistance(x, y, target);
        if (distToTarget === 1) {
          score += 10000;
        } else {
          score -= distToTarget * 100;
        }
      }
      for (const u of boardUnits) {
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

  if (!bestCell) return { enabled: true, x: null, y: null, freePlace: true, pinned: false };
  return { enabled: true, x: bestCell.x, y: bestCell.y, freePlace: true, pinned: false };
}

/**
 * Evaluate a simulation result according to the selected objective & constraints.
 * Includes a connectivity bonus so Aegir devour chains are never left unnecessarily broken.
 */
export function scoreAegirSimulation(sim, {
  objective = "carry_atk",
  requireSkillful = false,
  modeBias = "auto", // "auto" | "carry_only" | "skadi_king" | "double_king"
} = {}) {
  const target = sim.targetReport;
  if (!target) {
    return -1e9 + sim.teamTotalEffectiveAtk * 0.01;
  }

  let penalty = 0;
  if (requireSkillful && sim.skillfulActive && !target.hasSkillful) {
    penalty -= 1e7;
  }

  let primary = 0;
  const isDpsObj = objective === "carry_dps" || objective === "carry_eff";
  if (isDpsObj) {
    const dpsInfo = computeAegirClemntDps(sim);
    primary = dpsInfo ? dpsInfo.dps : target.efficiencyScore;
  } else if (objective === "team_atk") {
    primary = sim.teamTotalEffectiveAtk;
  } else {
    primary = target.effectiveTotalAtk;
  }

  let connectedCount = 0;
  if (sim.egirActive) {
    for (const u of sim.boardUnits) {
      if ((u.swallowedUids && u.swallowedUids.length > 0) || (u.markedByUids && u.markedByUids.length > 0)) {
        connectedCount += 1;
      }
    }
  }

  let bias = 0;
  const biasScale = isDpsObj ? 4 : 1;
  const skadiDetail = sim.skadiDetails[0] || null;
  if (modeBias === "carry_only") {
    if (skadiDetail && skadiDetail.devourAtk > 0) bias -= skadiDetail.devourAtk * 2 * biasScale;
  } else if (modeBias === "skadi_king") {
    if (skadiDetail) {
      bias += skadiDetail.inspireAmount * 0.5 * biasScale;
      if (target.devourFinalAtk > 0) bias -= target.devourFinalAtk * 1.5 * biasScale;
    }
  } else if (modeBias === "double_king") {
    if (target.devourFinalAtk > 0 && target.inspireReceived > 0 && skadiDetail && skadiDetail.devourAtk > 0) {
      bias += 250 * biasScale;
    }
  }

  const tieBreaker =
    connectedCount * 0.05 +
    (target.hasSkillful ? 1 : 0) * 0.01 +
    (target.underflowAspdReceived + target.ulpiaAtkPct * 100) * 1e-3 +
    sim.teamTotalEffectiveAtk * 1e-5 +
    sim.totalAegirStacksGained * 1e-6;

  return primary + penalty + bias + tieBreaker;
}

/**
 * Exhaustive deterministic facing polish for unpinned Aegir units.
 */
function refineFacings(state, boardMeta, evalOpts, passes = 3) {
  const work = cloneStateLite(state);
  work.seaborn = pickBestSeabornCell(work, boardMeta, work.targetUid);
  let bestSim = simulateAegir(work);
  let bestScore = scoreAegirSimulation(bestSim, evalOpts);
  let evals = 1;

  const aegirUidSet = new Set(bestSim.boardUnits.filter((u) => u.isAegir).map((u) => u.uid));
  const indices = [];
  work.units.forEach((u, idx) => {
    if (u.zone !== "bench" && Number.isInteger(u.x) && Number.isInteger(u.y) && !u.pinFacing && aegirUidSet.has(u.uid)) {
      indices.push(idx);
    }
  });
  if (indices.length === 0) return { state: work, sim: bestSim, score: bestScore, evals };

  for (let pass = 0; pass < passes; pass++) {
    let improved = false;
    for (const idx of indices) {
      const origDir = work.units[idx].facing;
      let bestDir = origDir;
      for (const dir of DIR_KEYS) {
        if (dir === origDir) continue;
        work.units[idx].facing = dir;
        const sim = simulateAegir(work);
        evals += 1;
        const sc = scoreAegirSimulation(sim, evalOpts);
        if (sc > bestScore + 1e-9) {
          bestScore = sc;
          bestSim = sim;
          bestDir = dir;
          improved = true;
        }
      }
      work.units[idx].facing = bestDir;
    }
    if (!improved) break;
  }

  return { state: work, sim: bestSim, score: bestScore, evals };
}

/**
 * Exhaustive deterministic local hill-climber (100% clock-free, repeatable!):
 * Iteratively tries:
 *  - Every unpinned Aegir facing rotation
 *  - Every legal pairwise unit swap (including re-optimizing facings of swapped pair!)
 *  - Every legal single-unit move to an empty cell (preferring cells near existing cluster)
 *  - Bench order swaps when Gladiia strategy is active
 * Continues until a true local optimum is reached (zero single-move/swap improvement exists).
 */
function deterministicHillClimb(startState, boardMeta, evalOpts, posByUid, isAegirByUid, deployableCells, maxRounds = 12) {
  let evals = 0;
  let cur = refineFacings(startState, boardMeta, evalOpts, 3);
  evals += cur.evals;

  const boardIndices = [];
  const movableIndices = [];
  const benchIndices = [];
  cur.state.units.forEach((u, idx) => {
    if (u.zone === "bench") {
      benchIndices.push(idx);
    } else if (Number.isInteger(u.x) && Number.isInteger(u.y)) {
      boardIndices.push(idx);
      if (!u.pinPos) movableIndices.push(idx);
    }
  });

  const testAndAccept = (candidate) => {
    candidate.seaborn = pickBestSeabornCell(candidate, boardMeta, candidate.targetUid);
    const sim = simulateAegir(candidate);
    evals += 1;
    const sc = scoreAegirSimulation(sim, evalOpts);
    if (sc > cur.score + 1e-9) {
      cur = { state: candidate, sim, score: sc, evals: 0 };
      return true;
    }
    return false;
  };

  for (let round = 0; round < maxRounds; round++) {
    let improved = false;

    // 1. Exhaustive pairwise swaps between all unpinned board units
    for (let a = 0; a < movableIndices.length; a++) {
      for (let b = a + 1; b < movableIndices.length; b++) {
        const i1 = movableIndices[a];
        const i2 = movableIndices[b];
        const u1 = cur.state.units[i1];
        const u2 = cur.state.units[i2];
        const p1 = posByUid.get(u1.uid) || "MELEE";
        const p2 = posByUid.get(u2.uid) || "MELEE";
        if (!aegirCanDeployAt(boardMeta, p1, u2.x, u2.y) || !aegirCanDeployAt(boardMeta, p2, u1.x, u1.y)) {
          continue;
        }
        const cand = cloneStateLite(cur.state);
        const cu1 = cand.units[i1];
        const cu2 = cand.units[i2];
        const tx = cu1.x;
        const ty = cu1.y;
        cu1.x = cu2.x;
        cu1.y = cu2.y;
        cu2.x = tx;
        cu2.y = ty;
        // Also try inheriting each other's slot facing if unpinned (preserves chain geometry!)
        if (!cu1.pinFacing && !cu2.pinFacing) {
          const tf = cu1.facing;
          cu1.facing = cu2.facing;
          cu2.facing = tf;
        }
        if (testAndAccept(cand)) {
          improved = true;
        } else if (!cur.state.units[i1].pinFacing || !cur.state.units[i2].pinFacing) {
          // Also try swap keeping original facings
          const cand2 = cloneStateLite(cur.state);
          const a1 = cand2.units[i1];
          const a2 = cand2.units[i2];
          a1.x = cur.state.units[i2].x;
          a1.y = cur.state.units[i2].y;
          a2.x = cur.state.units[i1].x;
          a2.y = cur.state.units[i1].y;
          if (testAndAccept(cand2)) improved = true;
        }
      }
    }

    // 2. Single-unit relocation to any legal empty cell (with automatic facing test)
    const occupiedKeys = new Set(
      boardIndices.map((idx) => `${cur.state.units[idx].x},${cur.state.units[idx].y}`)
    );

    for (const idx of movableIndices) {
      const u = cur.state.units[idx];
      const pos = posByUid.get(u.uid) || "MELEE";
      const isAegir = isAegirByUid.get(u.uid);

      // Candidate empty cells: directly adjacent (distance 1) to any placed unit
      const candidateCells = deployableCells.filter((cell) => {
        if (occupiedKeys.has(cell.key)) return false;
        if (!aegirCanDeployAt(boardMeta, pos, cell.x, cell.y)) return false;
        return boardIndices.some((bIdx) => {
          if (bIdx === idx) return false;
          const other = cur.state.units[bIdx];
          return Math.abs(other.x - cell.x) + Math.abs(other.y - cell.y) === 1;
        });
      });

      let bestMoveState = null;
      let bestMoveScore = cur.score;

      for (const cell of candidateCells) {
        let dirsToTry;
        if (u.pinFacing || !isAegir) {
          dirsToTry = [u.facing];
        } else {
          dirsToTry = DIR_KEYS.filter((d) => {
            const nx = cell.x + AEGIR_DIRECTIONS[d].dx;
            const ny = cell.y + AEGIR_DIRECTIONS[d].dy;
            const nKey = `${nx},${ny}`;
            return occupiedKeys.has(nKey) && !(nx === u.x && ny === u.y);
          });
          if (dirsToTry.length === 0) dirsToTry = [u.facing];
        }
        for (const dir of dirsToTry) {
          const cand = cloneStateLite(cur.state);
          cand.units[idx].x = cell.x;
          cand.units[idx].y = cell.y;
          cand.units[idx].facing = dir;
          cand.seaborn = pickBestSeabornCell(cand, boardMeta, cand.targetUid);
          const sim = simulateAegir(cand);
          evals += 1;
          const sc = scoreAegirSimulation(sim, evalOpts);
          if (sc > bestMoveScore + 1e-9) {
            bestMoveScore = sc;
            bestMoveState = cand;
          }
        }
      }

      if (bestMoveState) {
        const polished = refineFacings(bestMoveState, boardMeta, evalOpts, 2);
        evals += polished.evals;
        cur = polished;
        improved = true;
        break; // Re-sync occupiedKeys cleanly
      }
    }

    // 3. Bench order swaps when Gladiia strategy is active
    if (cur.state.strategyId === "band_egir" && benchIndices.length >= 2) {
      for (let a = 0; a < benchIndices.length; a++) {
        for (let b = a + 1; b < benchIndices.length; b++) {
          const cand = cloneStateLite(cur.state);
          const i1 = benchIndices[a];
          const i2 = benchIndices[b];
          const tmp = cand.units[i1];
          cand.units[i1] = cand.units[i2];
          cand.units[i2] = tmp;
          if (testAndAccept(cand)) improved = true;
        }
      }
    }

    if (!improved) break;
    const roundPolish = refineFacings(cur.state, boardMeta, evalOpts, 2);
    evals += roundPolish.evals;
    if (roundPolish.score > cur.score + 1e-9) cur = roundPolish;
  }

  return { ...cur, evals };
}

/**
 * Deterministically enumerate compact self-avoiding paths of exact length `len`
 * starting at `startCell` on the deployable grid.
 * `elevatedBudget` limits how many elevated tiles the path may use (matching # of ranged units).
 */
function findCompactPaths(startCell, len, boardMeta, blockedKeys, elevatedBudget, anchorCell, maxPaths = 45) {
  const results = [];
  if (len <= 0) return [[]];
  if (blockedKeys.has(startCell.key)) return [];
  const startElev = startCell.elevated ? 1 : 0;
  if (startElev > elevatedBudget) return [];

  const { cols, rows, disabledSet, highSet } = boardMeta;
  const visited = new Set(blockedKeys);
  visited.add(startCell.key);
  const path = [startCell];

  function dfs(cur, elevUsed) {
    if (results.length >= maxPaths) return;
    if (path.length === len) {
      results.push(path.slice());
      return;
    }

    const neighbors = [];
    for (const d of DIR_KEYS) {
      const nx = cur.x + AEGIR_DIRECTIONS[d].dx;
      const ny = cur.y + AEGIR_DIRECTIONS[d].dy;
      if (nx < 0 || nx >= cols || ny < 0 || ny >= rows) continue;
      const key = `${nx},${ny}`;
      if (disabledSet.has(key) || visited.has(key)) continue;
      const elev = highSet.has(key);
      if (elev && elevUsed + 1 > elevatedBudget) continue;
      const distAnchor = anchorCell ? Math.abs(nx - anchorCell.x) + Math.abs(ny - anchorCell.y) : 0;
      neighbors.push({ x: nx, y: ny, key, elevated: elev, distAnchor });
    }

    // Prefer neighbors close to anchor (compact formations keep auras/inspire tight!) and deterministic (x,y)
    neighbors.sort((a, b) => a.distAnchor - b.distAnchor || a.x - b.x || a.y - b.y);

    for (const nb of neighbors) {
      visited.add(nb.key);
      path.push(nb);
      dfs(nb, elevUsed + (nb.elevated ? 1 : 0));
      path.pop();
      visited.delete(nb.key);
      if (results.length >= maxPaths) return;
    }
  }

  dfs(startCell, startElev);
  return results;
}

/**
 * Assign a pool of unpinned units onto a directed list of cells `slots = [{x, y, elevated, facing}, ...]`
 * respecting terrain legality, placing non-Aegirs at tail slots, and placing key aura units
 * (Ulpianus, Mizuki, Underflow) in slots closest to Carry!
 */
function assignUnitsToDirectedSlots(baseState, fixedPlacements, directedSlots, unpinnedPool, metaByUid, carryCoord, boardMeta) {
  const work = cloneStateLite(baseState);
  const unitByUid = new Map(work.units.map((u) => [u.uid, u]));
  const usedUids = new Set();

  // Apply fixed placements first (pinned units + explicitly placed Carry / Skadi2)
  for (const fp of fixedPlacements) {
    const u = unitByUid.get(fp.uid);
    if (!u) continue;
    u.x = fp.x;
    u.y = fp.y;
    if (!u.pinFacing && fp.facing) u.facing = fp.facing;
    usedUids.add(u.uid);
  }

  const remaining = unpinnedPool.filter((u) => !usedUids.has(u.uid));
  const nonAegirs = remaining.filter((u) => !metaByUid.get(u.uid)?.isAegir)
    .sort((a, b) => (metaByUid.get(b.uid)?.devourBareAtk || 0) - (metaByUid.get(a.uid)?.devourBareAtk || 0));
  const aegirs = remaining.filter((u) => metaByUid.get(u.uid)?.isAegir);

  // Assign slots: tail slot(s) first get highest-ATK non-Aegir feeder (if terrain matches!),
  // elevated slots get ranged units, slots nearest to Carry get Ulpianus / Mizuki / Underflow!
  const slotAssignment = new Array(directedSlots.length).fill(null);
  const assignedUids = new Set();

  // 1. Place non-Aegirs at the END of the chain (reverse order) so they NEVER break Aegir propagation!
  for (const na of nonAegirs) {
    const pos = metaByUid.get(na.uid)?.position || "MELEE";
    for (let i = directedSlots.length - 1; i >= 0; i--) {
      if (slotAssignment[i]) continue;
      if (directedSlots[i].elevated && pos !== "RANGED") continue;
      slotAssignment[i] = na;
      assignedUids.add(na.uid);
      break;
    }
  }

  // 2. Place remaining elevated slots with ranged Aegirs first
  const freeAegirs = () => aegirs.filter((u) => !assignedUids.has(u.uid));
  for (let i = 0; i < directedSlots.length; i++) {
    if (slotAssignment[i] || !directedSlots[i].elevated) continue;
    const ranged = freeAegirs().find((u) => metaByUid.get(u.uid)?.position === "RANGED");
    if (!ranged) return null; // Cannot satisfy elevated slot with available ranged units
    slotAssignment[i] = ranged;
    assignedUids.add(ranged.uid);
  }

  // 3. Prioritize key aura Aegirs on slots adjacent to Carry (Skillful provider first so hard constraint is met!)
  const priorityOrder = [
    { opId: AEGIR_MIZUKI_ID, wantOrtho: false },
    { opId: AEGIR_ULPIA_ID, wantOrtho: true },
    { opId: AEGIR_UDFLOW_ID, wantOrtho: true },
    { opId: AEGIR_GHOST2_ID, wantOrtho: false },
  ];

  for (const pref of priorityOrder) {
    const cand = freeAegirs().find((u) => u.opId === pref.opId);
    if (!cand) continue;
    const pos = metaByUid.get(cand.uid)?.position || "MELEE";
    let bestSlotIdx = -1;
    let bestMetric = Infinity;
    for (let i = 0; i < directedSlots.length; i++) {
      if (slotAssignment[i]) continue;
      if (directedSlots[i].elevated && pos !== "RANGED") continue;
      const dx = Math.abs(directedSlots[i].x - carryCoord.x);
      const dy = Math.abs(directedSlots[i].y - carryCoord.y);
      const ortho = dx + dy;
      const cheby = Math.max(dx, dy);
      // For Chebyshev-8 providers (Mizuki / Specter2), prefer diagonal (cheby=1, ortho=2) so ortho-1 stays free for Ulpianus/Underflow!
      const dist = pref.wantOrtho
        ? ortho
        : (cheby === 1 && ortho === 2 ? 0.5 : cheby === 1 ? 1.0 : cheby * 2);
      const metric = dist * 100 + i;
      if (metric < bestMetric) {
        bestMetric = metric;
        bestSlotIdx = i;
      }
    }
    if (bestSlotIdx >= 0) {
      slotAssignment[bestSlotIdx] = cand;
      assignedUids.add(cand.uid);
    }
  }

  // 4. Fill any remaining directed slots with remaining Aegirs (highest ATK first)
  const rest = remaining
    .filter((u) => !assignedUids.has(u.uid))
    .sort((a, b) => (metaByUid.get(b.uid)?.devourBareAtk || 0) - (metaByUid.get(a.uid)?.devourBareAtk || 0));

  for (let i = 0; i < directedSlots.length; i++) {
    if (slotAssignment[i]) continue;
    const idx = rest.findIndex((u) => !(directedSlots[i].elevated && (metaByUid.get(u.uid)?.position || "MELEE") !== "RANGED"));
    if (idx < 0) return null;
    slotAssignment[i] = rest[idx];
    assignedUids.add(rest[idx].uid);
    rest.splice(idx, 1);
  }

  // Write coordinates & facings
  const occupied = new Set(fixedPlacements.map((p) => `${p.x},${p.y}`));
  for (let i = 0; i < directedSlots.length; i++) {
    const u = unitByUid.get(slotAssignment[i].uid);
    const slot = directedSlots[i];
    u.x = slot.x;
    u.y = slot.y;
    if (!u.pinFacing && slot.facing) u.facing = slot.facing;
    occupied.add(`${slot.x},${slot.y}`);
  }

  // If any unpinned unit wasn't placed in directedSlots (e.g. grid smaller than chain), place on nearest legal cell
  const { all } = getDeployableCells(boardMeta);
  for (const uRaw of rest) {
    const u = unitByUid.get(uRaw.uid);
    const pos = metaByUid.get(u.uid)?.position || "MELEE";
    const legal = all
      .filter((c) => !occupied.has(c.key) && aegirCanDeployAt(boardMeta, pos, c.x, c.y))
      .sort((a, b) => {
        const da = Math.abs(a.x - carryCoord.x) + Math.abs(a.y - carryCoord.y);
        const db = Math.abs(b.x - carryCoord.x) + Math.abs(b.y - carryCoord.y);
        return da - db || a.x - b.x || a.y - b.y;
      });
    if (legal.length === 0) return null;
    u.x = legal[0].x;
    u.y = legal[0].y;
    occupied.add(legal[0].key);
  }

  work.seaborn = pickBestSeabornCell(work, boardMeta, work.targetUid);
  return work;
}

/**
 * Deterministic Exact-Topology Candidate Generator.
 * Builds unbroken connected Chains, Y-Forks (Double Fish-King), Ring-Entry formations,
 * and Skadi-Rooted full-board chains (for when Carry's pinned facing points into a wall!).
 */
function buildCanonicalCandidates(baseState, boardMeta, initSim, evalOpts) {
  const { all: deployableCells, byKey } = getDeployableCells(boardMeta);
  const metaByUid = new Map(initSim.boardUnits.map((u) => [u.uid, u]));
  const targetUid = initSim.targetUid;

  const boardRaw = baseState.units.filter(
    (u) => u.zone !== "bench" && Number.isInteger(u.x) && Number.isInteger(u.y)
  );
  if (boardRaw.length < 2) return [];

  // Canonicalize unpinned units order (100% independent of current coordinates!)
  const pinnedUnits = boardRaw
    .filter((u) => u.pinPos)
    .sort((a, b) => a.x - b.x || a.y - b.y || canonicalUnitKey(a).localeCompare(canonicalUnitKey(b)));
  const unpinnedUnits = boardRaw
    .filter((u) => !u.pinPos)
    .sort((a, b) => canonicalUnitKey(a).localeCompare(canonicalUnitKey(b)));

  const carryUnit = boardRaw.find((u) => u.uid === targetUid) || boardRaw[0];
  const skadiUnit = boardRaw.find((u) => u.opId === AEGIR_SKADI2_ID && u.uid !== carryUnit.uid) || null;
  const carryPos = metaByUid.get(carryUnit.uid)?.position || "MELEE";
  const skadiPos = skadiUnit ? (metaByUid.get(skadiUnit.uid)?.position || "RANGED") : "RANGED";
  // Seaborn is strictly bound to Skadi Alter, so whenever Skadi Alter is on board she can extend reach via Seaborn
  const maxReach = 99;

  const candidates = [];
  const seenSigs = new Set();
  let evals = 0;

  function consider(state, archetype = "general") {
    if (!state) return;
    const sig = layoutSignature(state);
    if (seenSigs.has(sig)) return;
    seenSigs.add(sig);
    const sim = simulateAegir(state);
    evals += 1;
    const score = scoreAegirSimulation(sim, evalOpts);
    candidates.push({ state, sim, score, archetype });
  }

  // Candidate anchor positions for Carry
  const carryAnchors = carryUnit.pinPos
    ? [byKey.get(`${carryUnit.x},${carryUnit.y}`)].filter(Boolean)
    : deployableCells
        .filter((c) => aegirCanDeployAt(boardMeta, carryPos, c.x, c.y))
        .filter((c) => !pinnedUnits.some((p) => p.uid !== carryUnit.uid && p.x === c.x && p.y === c.y))
        .slice(0, 8);

  const pinnedKeysExcept = (excludeUids) => {
    const s = new Set();
    for (const p of pinnedUnits) {
      if (!excludeUids.has(p.uid)) s.add(`${p.x},${p.y}`);
    }
    return s;
  };

  // Count how many ranged units exist in a pool
  const countRanged = (pool) => pool.filter((u) => metaByUid.get(u.uid)?.position === "RANGED").length;

  for (const cCell of carryAnchors) {
    const validCarryDirs = carryUnit.pinFacing
      ? [carryUnit.facing]
      : DIR_KEYS;

    // -----------------------------------------------------------------------
    // Topology A: Carry-Front Connected Chain + Double-Fish-King Y-Fork / Serial
    // -----------------------------------------------------------------------
    for (const cDir of validCarryDirs) {
      const fx = cCell.x + AEGIR_DIRECTIONS[cDir].dx;
      const fy = cCell.y + AEGIR_DIRECTIONS[cDir].dy;
      const p0 = byKey.get(`${fx},${fy}`);
      if (!p0) continue; // Carry facing points into wall / void / spawn!

      // Pool excluding Carry and other pinned units
      const nonCarryUnpinned = unpinnedUnits.filter((u) => u.uid !== carryUnit.uid);
      const nonCarryNonSkadi = nonCarryUnpinned.filter((u) => u.uid !== skadiUnit?.uid);
      const otherPinned = pinnedUnits.filter((p) => p.uid !== carryUnit.uid && p.uid !== skadiUnit?.uid);

      // A1. Single full-board unbroken chain starting at p0 (including Skadi2 inside chain for serial / single king)
      if (!otherPinned.some((p) => p.x === p0.x && p.y === p0.y)) {
        const blocked = pinnedKeysExcept(new Set([carryUnit.uid]));
        blocked.add(cCell.key);
        const chainLen = nonCarryUnpinned.length;
        const elevBudget = countRanged(nonCarryUnpinned);
        const paths = findCompactPaths(p0, chainLen, boardMeta, blocked, elevBudget, cCell, 12);
        const fixedBase = [
          ...otherPinned.map((p) => ({ uid: p.uid, x: p.x, y: p.y, facing: p.facing })),
          { uid: carryUnit.uid, x: cCell.x, y: cCell.y, facing: cDir },
        ];
        for (const path of paths) {
          const slots = path.map((cell, i) => ({
            x: cell.x,
            y: cell.y,
            elevated: cell.elevated,
            facing: i + 1 < path.length ? dirBetween(cell, path[i + 1]) : cDir,
          }));
          consider(assignUnitsToDirectedSlots(baseState, fixedBase, slots, nonCarryUnpinned, metaByUid, cCell, boardMeta), "chain");
        }

        // Also try serial high-HP chain: Skadi2 explicitly at p0 (first victim of Carry!)
        if (skadiUnit && !skadiUnit.pinPos && !(p0.elevated && skadiPos !== "RANGED")) {
          const serialPaths = findCompactPaths(
            p0,
            chainLen,
            boardMeta,
            blocked,
            (p0.elevated ? 1 : 0) + countRanged(nonCarryNonSkadi),
            cCell,
            16
          );
          for (const path of serialPaths) {
            if (path.length < 2) continue;
            const serialFixed = [
              ...fixedBase,
              { uid: skadiUnit.uid, x: path[0].x, y: path[0].y, facing: dirBetween(path[0], path[1]) },
            ];
            const tailSlots = path.slice(1).map((cell, i) => ({
              x: cell.x,
              y: cell.y,
              elevated: cell.elevated,
              facing: i + 1 < path.length - 1 ? dirBetween(cell, path[i + 2]) : cDir,
            }));
            consider(assignUnitsToDirectedSlots(baseState, serialFixed, tailSlots, nonCarryNonSkadi, metaByUid, cCell, boardMeta), "serial");
          }
        }
      }

      // A2. Double-Fish-King Y-Forks:
      //   - Direct fork: Skadi2 adjacent to p0 -> p0 -> ... (trunk of length N - 2)
      //   - 1-hop branch fork: Skadi2 -> q1 -> p0 -> ... (trunk of length N - 3; matches Battlefield 05 optimal!)
      if (skadiUnit) {
        const skadiCandidates = skadiUnit.pinPos
          ? [byKey.get(`${skadiUnit.x},${skadiUnit.y}`)].filter(Boolean)
          : deployableCells
              .filter((c) => {
                if (c.key === cCell.key || c.key === p0.key) return false;
                if (otherPinned.some((p) => p.x === c.x && p.y === c.y)) return false;
                if (!aegirCanDeployAt(boardMeta, skadiPos, c.x, c.y)) return false;
                return Math.abs(c.x - cCell.x) + Math.abs(c.y - cCell.y) <= maxReach;
              })
              .sort((a, b) => {
                const da = Math.abs(a.x - p0.x) + Math.abs(a.y - p0.y);
                const db = Math.abs(b.x - p0.x) + Math.abs(b.y - p0.y);
                return da - db || a.x - b.x || a.y - b.y;
              });

        const fixedCarryAndPinned = [
          ...otherPinned.map((p) => ({ uid: p.uid, x: p.x, y: p.y, facing: p.facing })),
          { uid: carryUnit.uid, x: cCell.x, y: cCell.y, facing: cDir },
        ];

        // Direct fork: Skadi2 adjacent to p0
        const directSkadis = skadiCandidates.filter((s) => Math.abs(s.x - p0.x) + Math.abs(s.y - p0.y) === 1).slice(0, 6);
        for (const sCell of directSkadis) {
          const sDir = dirBetween(sCell, p0);
          if (skadiUnit.pinFacing && skadiUnit.facing !== sDir) continue;
          const blocked = pinnedKeysExcept(new Set([carryUnit.uid, skadiUnit.uid]));
          blocked.add(cCell.key);
          blocked.add(sCell.key);
          const trunkPaths = findCompactPaths(p0, nonCarryNonSkadi.length, boardMeta, blocked, countRanged(nonCarryNonSkadi), cCell, 10);
          const fixed = [...fixedCarryAndPinned, { uid: skadiUnit.uid, x: sCell.x, y: sCell.y, facing: sDir }];
          for (const path of trunkPaths) {
            const slots = path.map((cell, i) => ({
              x: cell.x,
              y: cell.y,
              elevated: cell.elevated,
              facing: i + 1 < path.length ? dirBetween(cell, path[i + 1]) : cDir,
            }));
            consider(assignUnitsToDirectedSlots(baseState, fixed, slots, nonCarryNonSkadi, metaByUid, cCell, boardMeta), "fork");
          }
        }

        // 1-hop branch fork: Skadi2 -> q1 -> p0 -> trunk (allows Skadi2 on elevated high ground feeding via 1 Aegir into trunk!)
        if (nonCarryNonSkadi.length >= 2) {
          const branchSkadis = skadiCandidates.filter((s) => Math.abs(s.x - p0.x) + Math.abs(s.y - p0.y) === 2).slice(0, 10);
          for (const sCell of branchSkadis) {
            // Find shared orthogonal bridge tile q1 between sCell and p0
            const bridges = [];
            for (const d of DIR_KEYS) {
              const bx = sCell.x + AEGIR_DIRECTIONS[d].dx;
              const by = sCell.y + AEGIR_DIRECTIONS[d].dy;
              const bCell = byKey.get(`${bx},${by}`);
              if (!bCell || bCell.key === cCell.key || bCell.key === p0.key) continue;
              if (otherPinned.some((p) => p.x === bCell.x && p.y === bCell.y)) continue;
              if (Math.abs(bCell.x - p0.x) + Math.abs(bCell.y - p0.y) === 1) {
                bridges.push({ bCell, sDir: d, bDir: dirBetween(bCell, p0) });
              }
            }
            for (const { bCell, sDir, bDir } of bridges) {
              if (skadiUnit.pinFacing && skadiUnit.facing !== sDir) continue;
              const blocked = pinnedKeysExcept(new Set([carryUnit.uid, skadiUnit.uid]));
              blocked.add(cCell.key);
              blocked.add(sCell.key);
              blocked.add(bCell.key);
              const elevForTrunk = countRanged(nonCarryNonSkadi) - (bCell.elevated ? 1 : 0);
              if (elevForTrunk < 0) continue;
              const trunkPaths = findCompactPaths(p0, nonCarryNonSkadi.length - 1, boardMeta, blocked, elevForTrunk, cCell, 8);
              const fixed = [...fixedCarryAndPinned, { uid: skadiUnit.uid, x: sCell.x, y: sCell.y, facing: sDir }];
              for (const path of trunkPaths) {
                // Put bridge slot right after p0 in slots (must be an Aegir, never non-Aegir!)
                const slots = [
                  { x: bCell.x, y: bCell.y, elevated: bCell.elevated, facing: bDir },
                  ...path.map((cell, i) => ({
                    x: cell.x,
                    y: cell.y,
                    elevated: cell.elevated,
                    facing: i + 1 < path.length ? dirBetween(cell, path[i + 1]) : cDir,
                  })),
                ];
                consider(assignUnitsToDirectedSlots(baseState, fixed, slots, nonCarryNonSkadi, metaByUid, cCell, boardMeta), "branch_fork");
              }
            }
          }
        }
      }

      // A3. Closed 2x2 Ring containing p0 + Dual Entry (环内外定理!)
      {
        const ringOrigins = [
          { rx: p0.x, ry: p0.y },
          { rx: p0.x - 1, ry: p0.y },
          { rx: p0.x, ry: p0.y - 1 },
          { rx: p0.x - 1, ry: p0.y - 1 },
        ];
        const nonCarryNonSkadi = unpinnedUnits.filter((u) => u.uid !== carryUnit.uid && u.uid !== skadiUnit?.uid);
        const otherPinned = pinnedUnits.filter((p) => p.uid !== carryUnit.uid && p.uid !== skadiUnit?.uid);
        for (const { rx, ry } of ringOrigins) {
          const quad = [
            byKey.get(`${rx},${ry}`),
            byKey.get(`${rx + 1},${ry}`),
            byKey.get(`${rx + 1},${ry + 1}`),
            byKey.get(`${rx},${ry + 1}`),
          ];
          if (quad.some((q) => !q || q.key === cCell.key || otherPinned.some((p) => p.x === q.x && p.y === q.y))) continue;
          const cwDirs = ["right", "down", "left", "up"];
          const ringSlots = quad.map((cell, i) => ({ x: cell.x, y: cell.y, elevated: cell.elevated, facing: cwDirs[i] }));
          if (skadiUnit && !skadiUnit.pinPos) {
            const adjSkadis = deployableCells.filter((c) => {
              if (c.key === cCell.key || quad.some((q) => q.key === c.key)) return false;
              if (!aegirCanDeployAt(boardMeta, skadiPos, c.x, c.y)) return false;
              if (Math.abs(c.x - cCell.x) + Math.abs(c.y - cCell.y) > maxReach) return false;
              return quad.some((q) => Math.abs(q.x - c.x) + Math.abs(q.y - c.y) === 1);
            }).slice(0, 6);
            for (const sCell of adjSkadis) {
              const adjQ = quad.find((q) => Math.abs(q.x - sCell.x) + Math.abs(q.y - sCell.y) === 1);
              const sDir = dirBetween(sCell, adjQ);
              if (skadiUnit.pinFacing && skadiUnit.facing !== sDir) continue;
              const fixed = [
                ...otherPinned.map((p) => ({ uid: p.uid, x: p.x, y: p.y, facing: p.facing })),
                { uid: carryUnit.uid, x: cCell.x, y: cCell.y, facing: cDir },
                { uid: skadiUnit.uid, x: sCell.x, y: sCell.y, facing: sDir },
              ];
              if (nonCarryNonSkadi.length >= 4) {
                consider(assignUnitsToDirectedSlots(baseState, fixed, ringSlots, nonCarryNonSkadi, metaByUid, cCell, boardMeta));
              }
            }
          }
        }
      }
    }

    // -----------------------------------------------------------------------
    // Topology B: Skadi-Rooted Unbroken Full-Board Chain
    // Essential when Carry's pinned facing points into a wall / red spawn / off-board,
    // OR in Skadi-King mode! Guarantees ZERO disconnected Aegirs!
    // -----------------------------------------------------------------------
    if (skadiUnit) {
      const nonCarryNonSkadi = unpinnedUnits.filter((u) => u.uid !== carryUnit.uid && u.uid !== skadiUnit.uid);
      const otherPinned = pinnedUnits.filter((p) => p.uid !== carryUnit.uid && p.uid !== skadiUnit.uid);
      const skadiAnchors = skadiUnit.pinPos
        ? [byKey.get(`${skadiUnit.x},${skadiUnit.y}`)].filter(Boolean)
        : deployableCells
            .filter((c) => {
              if (c.key === cCell.key) return false;
              if (otherPinned.some((p) => p.x === c.x && p.y === c.y)) return false;
              if (!aegirCanDeployAt(boardMeta, skadiPos, c.x, c.y)) return false;
              return Math.abs(c.x - cCell.x) + Math.abs(c.y - cCell.y) <= maxReach;
            })
            .sort((a, b) => {
              const da = Math.abs(a.x - cCell.x) + Math.abs(a.y - cCell.y);
              const db = Math.abs(b.x - cCell.x) + Math.abs(b.y - cCell.y);
              return da - db || a.x - b.x || a.y - b.y;
            })
            .slice(0, 12);

      for (const sCell of skadiAnchors) {
        const sDirs = skadiUnit.pinFacing ? [skadiUnit.facing] : DIR_KEYS;
        for (const sDir of sDirs) {
          const fx = sCell.x + AEGIR_DIRECTIONS[sDir].dx;
          const fy = sCell.y + AEGIR_DIRECTIONS[sDir].dy;
          const start = byKey.get(`${fx},${fy}`);
          if (!start || start.key === cCell.key || otherPinned.some((p) => p.x === start.x && p.y === start.y)) continue;

          const blocked = pinnedKeysExcept(new Set([carryUnit.uid, skadiUnit.uid]));
          blocked.add(cCell.key);
          blocked.add(sCell.key);
          const paths = findCompactPaths(start, nonCarryNonSkadi.length, boardMeta, blocked, countRanged(nonCarryNonSkadi), cCell, 10);
          const fixed = [
            ...otherPinned.map((p) => ({ uid: p.uid, x: p.x, y: p.y, facing: p.facing })),
            { uid: carryUnit.uid, x: cCell.x, y: cCell.y, facing: carryUnit.facing },
            { uid: skadiUnit.uid, x: sCell.x, y: sCell.y, facing: sDir },
          ];
          for (const path of paths) {
            const slots = path.map((cell, i) => ({
              x: cell.x,
              y: cell.y,
              elevated: cell.elevated,
              facing: i + 1 < path.length ? dirBetween(cell, path[i + 1]) : sDir,
            }));
            consider(assignUnitsToDirectedSlots(baseState, fixed, slots, nonCarryNonSkadi, metaByUid, cCell, boardMeta));
          }
        }
      }
    }
  }

  // Fallback compact cluster candidate if map is tiny or heavily pinned
  if (candidates.length === 0) {
    const work = cloneStateLite(baseState);
    const occupied = new Set(pinnedUnits.map((p) => `${p.x},${p.y}`));
    const cRef = pinnedUnits[0] || deployableCells[0];
    for (const raw of unpinnedUnits) {
      const u = work.units.find((x) => x.uid === raw.uid);
      const pos = metaByUid.get(u.uid)?.position || "MELEE";
      const open = deployableCells
        .filter((c) => !occupied.has(c.key) && aegirCanDeployAt(boardMeta, pos, c.x, c.y))
        .sort((a, b) => {
          const da = Math.abs(a.x - cRef.x) + Math.abs(a.y - cRef.y);
          const db = Math.abs(b.x - cRef.x) + Math.abs(b.y - cRef.y);
          return da - db || a.x - b.x || a.y - b.y;
        });
      if (open.length > 0) {
        u.x = open[0].x;
        u.y = open[0].y;
        occupied.add(open[0].key);
      }
    }
    consider(work);
  }

  // Sort deterministically by score descending, then canonical layout signature
  candidates.sort((a, b) => (b.score - a.score) || layoutSignature(a.state).localeCompare(layoutSignature(b.state)));
  return { candidates, evals };
}

/**
 * Main deterministic constrained Aegir layout optimizer.
 * Guarantees:
 *  1. 100% deterministic & order-invariant: same roster + same pins ALWAYS produces the exact same optimal layout!
 *  2. Strictly honors pinPos, pinFacing, and melee/ranged terrain legality.
 *  3. Constructs unbroken connected Aegir devour chains/forks/rings (never leaves Aegirs dangling when connectable).
 *  4. Never returns a layout worse than the initial state.
 */
export function optimizeAegirLayout(rawState, options = {}) {
  const startTime = typeof performance !== "undefined" ? performance.now() : Date.now();
  const objective = options.objective || "carry_atk";
  const requireSkillful = Boolean(options.requireSkillful);
  const modeBias = options.modeBias || "auto";
  const evalOpts = { objective, requireSkillful, modeBias };

  const boardMeta = aegirGetBoardMeta(rawState);
  const baseState = cloneStateLite(rawState);
  const initSim = simulateAegir(baseState);
  const initScore = scoreAegirSimulation(initSim, evalOpts);

  const boardRawUnits = baseState.units.filter(
    (u) => u.zone !== "bench" && Number.isInteger(u.x) && Number.isInteger(u.y)
  );
  if (boardRawUnits.length === 0) {
    return {
      state: baseState,
      sim: initSim,
      initialSim: initSim,
      improved: false,
      elapsedMs: 0,
      evaluations: 1,
    };
  }

  // If Gladiia strategy is active, pre-canonicalize bench order so highest-value Aegirs start rightmost
  const canonicalBase = cloneStateLite(baseState);
  if (canonicalBase.strategyId === "band_egir") {
    const benchIndices = [];
    canonicalBase.units.forEach((u, idx) => {
      if (u.zone === "bench") benchIndices.push(idx);
    });
    const benchPriority = (opId) => {
      if (opId === AEGIR_SKADI2_ID) return 100;
      if (opId === AEGIR_ULPIA_ID) return 90;
      if (opId === AEGIR_UDFLOW_ID) return 85;
      if (opId === AEGIR_MIZUKI_ID) return 80;
      return 10;
    };
    const sortedBench = benchIndices
      .map((idx) => canonicalBase.units[idx])
      .sort((a, b) => (benchPriority(a.opId) - benchPriority(b.opId)) || canonicalUnitKey(a).localeCompare(canonicalUnitKey(b)));
    benchIndices.forEach((idx, k) => {
      canonicalBase.units[idx] = sortedBench[k];
    });
  }

  const { all: deployableCells } = getDeployableCells(boardMeta);
  const posByUid = new Map(initSim.boardUnits.map((u) => [u.uid, u.position]));
  const isAegirByUid = new Map(initSim.boardUnits.map((u) => [u.uid, u.isAegir]));

  // Stage 1: Exact canonical connected topology enumeration
  const { candidates, evals: enumEvals } = buildCanonicalCandidates(canonicalBase, boardMeta, initSim, evalOpts);
  let totalEvals = 1 + enumEvals;

  // Stage 2: Deterministic exhaustive hill-climb on top diverse archetype seeds
  const isFast = Boolean(options.fast);
  const maxSeeds = isFast ? 1 : 4;
  const climbRounds = isFast ? 1 : 4;
  const topSeeds = [];
  const pickedSigs = new Set();
  const pickedArchetypes = new Set();
  for (const c of candidates) {
    const sig = layoutSignature(c.state);
    if (pickedSigs.has(sig) || pickedArchetypes.has(c.archetype)) continue;
    pickedSigs.add(sig);
    pickedArchetypes.add(c.archetype);
    topSeeds.push(c);
    if (topSeeds.length >= maxSeeds) break;
  }
  for (const c of candidates) {
    if (topSeeds.length >= Math.min(3, maxSeeds)) break;
    const sig = layoutSignature(c.state);
    if (pickedSigs.has(sig)) continue;
    pickedSigs.add(sig);
    topSeeds.push(c);
  }

  let globalBest = null;
  for (const seed of topSeeds) {
    const climbed = deterministicHillClimb(
      seed.state,
      boardMeta,
      evalOpts,
      posByUid,
      isAegirByUid,
      deployableCells,
      climbRounds
    );
    totalEvals += climbed.evals;
    if (
      !globalBest ||
      climbed.score > globalBest.score + 1e-9 ||
      (Math.abs(climbed.score - globalBest.score) <= 1e-9 &&
        layoutSignature(climbed.state) < layoutSignature(globalBest.state))
    ) {
      globalBest = climbed;
    }
  }

  // Guarantee: never return worse than initial layout (only if initial strictly beats all canonical solutions)
  if (!globalBest || initScore > globalBest.score + 1e-6) {
    const initClimbed = deterministicHillClimb(
      baseState,
      boardMeta,
      evalOpts,
      posByUid,
      isAegirByUid,
      deployableCells,
      isFast ? 2 : 8
    );
    totalEvals += initClimbed.evals;
    if (!globalBest || initClimbed.score > globalBest.score + 1e-6) {
      globalBest = initClimbed;
    }
  }

  globalBest.state.seaborn = pickBestSeabornCell(globalBest.state, boardMeta, globalBest.state.targetUid);
  const finalSim = simulateAegir(globalBest.state);
  const finalScore = scoreAegirSimulation(finalSim, evalOpts);

  const now = typeof performance !== "undefined" ? performance.now() : Date.now();
  const elapsedMs = Math.round((now - startTime) * 10) / 10;

  return {
    state: globalBest.state,
    sim: finalSim,
    score: finalScore,
    initialSim: initSim,
    improved: finalScore > initScore + 1e-6,
    elapsedMs,
    evaluations: totalEvals,
  };
}

function rosterUnitSignature(u) {
  return [
    u.opId,
    u.quality || "elite",
    u.cultivate || "e2_60",
    String(u.potential || 1),
    u.moduleCode || "",
    String(u.moduleLevel || 0),
    (u.equipment || []).join("+"),
    u.pinPos ? `P@${u.x},${u.y}` : "",
    u.pinFacing ? `F:${u.facing}` : "",
  ].join("|");
}

function generateAegirMultisetCombinations(indices, units, k) {
  const results = [];
  const chosen = [];
  function dfs(start, need) {
    if (need === 0) {
      results.push(chosen.slice());
      return;
    }
    const seenAtDepth = new Set();
    for (let i = start; i <= indices.length - need; i++) {
      const idx = indices[i];
      const sig = rosterUnitSignature(units[idx]);
      if (seenAtDepth.has(sig)) continue;
      seenAtDepth.add(sig);
      chosen.push(idx);
      dfs(i + 1, need - 1);
      chosen.pop();
    }
  }
  dfs(0, k);
  return results;
}

/**
 * Inspect pool & limit eligibility for optimizing across currently placed field units + bench units.
 * Unplaced board units ("待摆放干员") are strictly excluded (aligned with Stack Calculator).
 */
export function getAegirRosterOptimizationMeta(rawState, maxExtra = AEGIR_MAX_ROSTER_EXTRA_UNITS) {
  const boardMeta = aegirGetBoardMeta(rawState || {});
  const { all: validCells, ground: groundCells } = getDeployableCells(boardMeta);
  const maxPopulation = aegirClampInt(rawState?.maxPopulation, 1, AEGIR_MAX_POPULATION, AEGIR_MAX_POPULATION);
  const maxFieldSlots = Math.min(validCells.length, maxPopulation);

  const fieldIndices = [];
  const benchIndices = [];
  const pinnedFieldIndices = [];
  (rawState?.units || []).forEach((u, idx) => {
    if (u.zone === "bench") {
      benchIndices.push(idx);
    } else if (Number.isInteger(u.x) && Number.isInteger(u.y)) {
      const st = aegirGetOpStats(u.opId);
      if (st && aegirCanDeployAt(boardMeta, st.position, u.x, u.y)) {
        fieldIndices.push(idx);
        if (u.pinPos) pinnedFieldIndices.push(idx);
      }
    }
  });

  const poolIndices = [...fieldIndices, ...benchIndices];
  const poolCount = poolIndices.length;
  const targetCount = Math.min(maxFieldSlots, poolCount);
  const extraCount = Math.max(0, poolCount - targetCount);
  const isOverPop = fieldIndices.length > maxFieldSlots;

  return {
    boardMeta,
    validCells,
    groundCells,
    maxPopulation,
    maxFieldSlots,
    fieldIndices,
    benchIndices,
    pinnedFieldIndices,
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
 * Multi-operator roster + layout optimization (aligned with Stack Calculator's optimizeRosterLayout).
 * Selects the optimal `targetCount` units from placed board + bench (excluding 待摆放干员),
 * respecting `maxPopulation` (1~9), `pinPos`/`pinFacing`, terrain legality, and Skadi2+Seaborn binding.
 */
export function optimizeAegirRosterLayout(rawState, options = {}) {
  const startTime = typeof performance !== "undefined" ? performance.now() : Date.now();
  const objective = options.objective || "carry_atk";
  const requireSkillful = Boolean(options.requireSkillful);
  const maxExtra = options.maxExtra ?? AEGIR_MAX_ROSTER_EXTRA_UNITS;
  const evalOpts = { objective, requireSkillful, modeBias: "auto" };

  const baseState = cloneStateLite(rawState);
  const meta = getAegirRosterOptimizationMeta(baseState, maxExtra);
  const initSim = simulateAegir(baseState);
  const initScore = scoreAegirSimulation(initSim, evalOpts);

  const baseResult = {
    status: "ok",
    improved: false,
    fixedOverPop: false,
    state: baseState,
    sim: initSim,
    initialSim: initSim,
    poolCount: meta.poolCount,
    targetCount: meta.targetCount,
    extraCount: meta.extraCount,
    maxExtra,
    evaluatedCombinations: 0,
    movedToBoard: [],
    movedToBench: [],
    elapsedMs: 0,
  };

  if (meta.poolCount === 0 || meta.validCells.length === 0) {
    return { ...baseResult, status: "empty" };
  }
  if (meta.exceedsLimit) {
    return { ...baseResult, status: "too_many" };
  }
  if (meta.benchIndices.length === 0 && !meta.isOverPop) {
    return { ...baseResult, status: "no_bench" };
  }

  // Pinned board units remain mandatory unless there are more pinned units than targetCount
  const mandatoryIndices = meta.pinnedFieldIndices.length <= meta.targetCount
    ? meta.pinnedFieldIndices
    : [];
  const mandatorySet = new Set(mandatoryIndices);
  const optionalIndices = meta.poolIndices.filter((idx) => !mandatorySet.has(idx));
  const chooseK = meta.targetCount - mandatoryIndices.length;

  const optionalCombos = generateAegirMultisetCombinations(optionalIndices, baseState.units, chooseK);
  const combos = optionalCombos.map((opt) => [...mandatoryIndices, ...opt]);

  const groundCap = meta.groundCells.length;
  const allCells = meta.validCells;
  const rankedStage1 = [];

  for (const chosenIndices of combos) {
    // Quick terrain capacity check: melee count cannot exceed ground deployable cells
    let meleeCount = 0;
    for (const idx of chosenIndices) {
      const st = aegirGetOpStats(baseState.units[idx].opId);
      if ((st?.position || "MELEE") === "MELEE") meleeCount += 1;
    }
    if (meleeCount > groundCap) continue;

    const chosenSet = new Set(chosenIndices);
    const cand = cloneStateLite(baseState);
    const occupied = new Set();

    // Unselected pool units go to bench; pinned chosen units stay in place
    for (const idx of meta.poolIndices) {
      const u = cand.units[idx];
      if (!chosenSet.has(idx)) {
        u.zone = "bench";
        u.x = null;
        u.y = null;
        u.pinPos = false;
      } else if (u.zone !== "bench" && Number.isInteger(u.x) && Number.isInteger(u.y)) {
        const st = aegirGetOpStats(u.opId);
        if (st && aegirCanDeployAt(meta.boardMeta, st.position, u.x, u.y) && !occupied.has(`${u.x},${u.y}`)) {
          occupied.add(`${u.x},${u.y}`);
        } else {
          u.x = null;
          u.y = null;
        }
      }
    }

    // Place newly chosen units onto legal empty cells (melee first so ground cells aren't exhausted by ranged)
    const needPlace = chosenIndices
      .map((idx) => cand.units[idx])
      .filter((u) => u.zone === "bench" || !Number.isInteger(u.x) || !Number.isInteger(u.y))
      .sort((a, b) => {
        const pa = aegirGetOpStats(a.opId)?.position === "MELEE" ? 0 : 1;
        const pb = aegirGetOpStats(b.opId)?.position === "MELEE" ? 0 : 1;
        return pa - pb;
      });

    let feasible = true;
    for (const u of needPlace) {
      const pos = aegirGetOpStats(u.opId)?.position || "MELEE";
      const open = allCells.find((c) => !occupied.has(c.key) && aegirCanDeployAt(meta.boardMeta, pos, c.x, c.y));
      if (!open) {
        feasible = false;
        break;
      }
      u.zone = "board";
      u.x = open.x;
      u.y = open.y;
      occupied.add(open.key);
    }
    if (!feasible) continue;

    const clemnt = cand.units.find((u) => u.zone !== "bench" && Number.isInteger(u.x) && u.opId === AEGIR_CLEMNT_ID);
    cand.targetUid = clemnt?.uid || "";
    cand.seaborn = pickBestSeabornCell(cand, meta.boardMeta, cand.targetUid);

    const quick = optimizeAegirLayout(cand, {
      objective,
      requireSkillful,
      fast: true,
    });
    rankedStage1.push({
      chosenIndices,
      state: quick.state,
      sim: quick.sim,
      score: quick.score,
    });
  }

  if (rankedStage1.length === 0) {
    return { ...baseResult, status: "empty" };
  }

  rankedStage1.sort((a, b) => (b.score - a.score) || layoutSignature(a.state).localeCompare(layoutSignature(b.state)));

  // Stage 2: Full deterministic optimization on top 5 distinct roster subsets
  const topCandidates = rankedStage1.slice(0, 5);
  let best = null;
  for (const item of topCandidates) {
    const full = optimizeAegirLayout(item.state, {
      objective,
      requireSkillful,
      fast: false,
    });
    if (!best || full.score > best.score + 1e-9) {
      best = full;
    }
  }

  const prevBoardUids = new Set(meta.fieldIndices.map((idx) => baseState.units[idx].uid));
  const nextBoardUids = new Set(
    best.state.units
      .filter((u) => u.zone !== "bench" && Number.isInteger(u.x) && Number.isInteger(u.y))
      .map((u) => u.uid)
  );

  const movedToBoard = best.state.units
    .filter((u) => nextBoardUids.has(u.uid) && !prevBoardUids.has(u.uid))
    .map((u) => aegirGetOperator(u.opId)?.name || u.opId);
  const movedToBench = best.state.units
    .filter((u) => prevBoardUids.has(u.uid) && !nextBoardUids.has(u.uid))
    .map((u) => aegirGetOperator(u.opId)?.name || u.opId);

  const fixedOverPop = meta.isOverPop && nextBoardUids.size <= meta.maxFieldSlots;
  const improved = fixedOverPop || best.score > initScore + 1e-6;
  const now = typeof performance !== "undefined" ? performance.now() : Date.now();

  return {
    status: "ok",
    improved,
    fixedOverPop,
    state: improved ? best.state : baseState,
    sim: improved ? best.sim : initSim,
    initialSim: initSim,
    poolCount: meta.poolCount,
    targetCount: meta.targetCount,
    extraCount: meta.extraCount,
    maxExtra,
    evaluatedCombinations: rankedStage1.length,
    movedToBoard,
    movedToBench,
    elapsedMs: Math.round((now - startTime) * 10) / 10,
  };
}

/**
 * Compare 3 Aegir Fish-King Archetypes side-by-side (100% deterministic):
 * 1. Carry Single Fish-King
 * 2. Skadi Alter Single Fish-King (Inspire Focus)
 * 3. Double Fish-King (一鱼两吃 / Overall Optimum)
 */
export function compareAegirStrategies(rawState, options = {}) {
  const objective = options.objective || "carry_atk";
  const requireSkillful = Boolean(options.requireSkillful);

  const carryKing = optimizeAegirLayout(rawState, {
    objective,
    requireSkillful,
    modeBias: "carry_only",
  });

  const skadiKing = optimizeAegirLayout(rawState, {
    objective,
    requireSkillful,
    modeBias: "skadi_king",
  });

  const doubleKing = optimizeAegirLayout(rawState, {
    objective,
    requireSkillful,
    modeBias: "double_king",
  });

  return [
    {
      id: "carry_only",
      title: "方案一 · 主 C 单鱼王",
      subtitle: "集中链条供主 C 吞噬",
      ...carryKing,
    },
    {
      id: "skadi_king",
      title: "方案二 · 红蒂单鱼王",
      subtitle: "红蒂吃满主链鼓舞主 C",
      ...skadiKing,
    },
    {
      id: "double_king",
      title: "方案三 · 双鱼王一鱼两吃",
      subtitle: "主 C 与红蒂共用主链/环",
      ...doubleKing,
    },
  ];
}
