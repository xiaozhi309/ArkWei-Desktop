import assert from "node:assert/strict";
import test from "node:test";
import { simulateRound } from "../../vendor/arkwei-core/engine.mjs";
import { optimizeBoardLayout } from "../../vendor/arkwei-core/optimizer.mjs";
import { PRESETS } from "../../vendor/arkwei-core/presets.mjs";
import { calculateRoundRewards, summarizeStackConditions } from "../../vendor/arkwei-core/rewards.mjs";

test("vendored optimizer, engine and rewards settle the same round", () => {
  const { state } = PRESETS.find((preset) => preset.id === "heyak_dual_warfarin_437");
  const optimized = optimizeBoardLayout(state);
  assert.equal(optimized.afterGain, 437);
  const sim = simulateRound(state);
  const result = calculateRoundRewards(sim);
  assert.equal(Object.keys(result.byBond).length, 26);
  assert.equal(result.byBond.skillfulShip.endDisplayStacks, optimized.afterGain);
  assert.equal(result.byBond.skillfulShip.stats[0].endValue, 447);
  assert.ok(summarizeStackConditions(sim).find((bond) => bond.bondId === "skillfulShip")
    .conditions.some((condition) => condition.eventKey === "casts"));
});

test("vendored rewards calculate ice from a real simulator ledger", () => {
  const { state } = PRESETS.find((preset) => preset.id === "qiubai_kjerag_107");
  const result = calculateRoundRewards(simulateRound(state));
  const ice = result.byBond.kjeragShip.reward;
  assert.deepEqual([ice.label, ice.amount, ice.toNextTier], ["谢拉格不融冰", 1, 93]);
  assert.ok(result.cards.equipment.includes(ice));
});
