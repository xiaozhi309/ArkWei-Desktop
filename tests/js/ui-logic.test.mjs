import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { createMockBridge, createWebViewBridge, MOCK_SCENARIOS, mockScenario } from "../../src/ui/bridge.mjs";
import { buildUnitOptions, elitePatch, identityPatch, operatorAvatar, optimizeLivePlacement, placementChanges, rankTargets, toggleEquipment } from "../../src/ui/live-logic.mjs";
import { GAME_DATA } from "../../src/ui/vendor/arkwei-core/data.mjs";
import { ISOMORPHISM_ITEM_ID, getEquipment, simulateRound } from "../../src/ui/vendor/arkwei-core/engine.mjs";
import { calculateRoundRewards } from "../../src/ui/vendor/arkwei-core/rewards.mjs";
import { renderBondIcon } from "../../src/ui/bond-icon.mjs";
import { renderCovenantBar, renderSidebar } from "../../src/ui/sidebar.mjs";
import { readBoardFile, renderWorkbench } from "../../src/ui/workbench.mjs";

function memoryStorage() {
  const entries = new Map();
  return {
    getItem: key => entries.get(key) ?? null,
    setItem: (key, value) => entries.set(key, value),
  };
}

test("live optimizer uses a fixed roster and leaves the recognized board untouched", () => {
  const live = mockScenario("r10");
  const original = structuredClone(live);
  const target = "visiShip";
  const result = optimizeLivePlacement(live, target);
  assert.deepEqual(live, original);
  assert.ok(result.optimal.totalGain > result.current.totalGain);
  assert.ok(result.units.length > 0);
  assert.ok(result.rewards.some(card => card.bondId === target && card.source === "economy"));
  assert.ok(result.rewards.some(card => card.bondId === target && card.deltaLabel?.startsWith("+")));
  assert.deepEqual(result.state.units.map(unit => unit.uid).sort(),
    live.units.filter(unit => unit.zone === "board").map(unit => unit.uid).sort());
  assert.equal(rankTargets(simulateRound(live))[0].bondId, "skillfulShip");
});

test("live views render covenant details and placement before, during and after optimization", () => {
  const live = mockScenario("r10");
  const sim = simulateRound(live);
  const target = "skillfulShip";
  const model = {
    live, board: live, sim, rewards: calculateRoundRewards(sim, live), target,
    tab: "live", expandedStackBond: target,
  };
  const checkViews = (view, expected) => {
    const sidebar = renderSidebar(view);
    assert.doesNotMatch(sidebar, /aria-label="阵容盟约"/);
    assert.match(sidebar, /class="stack-icon-row"/);
    assert.doesNotMatch(sidebar, /is-inactive-row/);
    assert.match(sidebar, /data-action="bond-bans" data-value="yanShip"/);
    assert.match(sidebar, /class="stack-detail-drawer"/);
    assert.match(sidebar, /class="stack-detail-bans"/);
    assert.match(sidebar, /class="op-tile"/);
    assert.match(sidebar, expected);
    const workbench = renderWorkbench(view);
    assert.doesNotMatch(workbench, /aria-label="阵容盟约"/);
    assert.match(workbench, expected);
  };

  checkViews(model, /点击一键寻优生成站位/);
  checkViews({ ...model, running: true }, /正在计算站位与朝向/);

  const diff = optimizeLivePlacement(live, target);
  checkViews({ ...model, diff }, /class="optimization-score/);
  const sidebarHtml = renderSidebar(model);
  assert.doesNotMatch(sidebarHtml, /facing-detail|data-action="zoom-board"|data-zoom-surface/);
  assert.match(sidebarHtml, /board-grid is-battlefield has-edge-gates/);
  assert.match(sidebarHtml, /class="op-tile bench-op-tile[^"]*" data-tier="5"[^>]*data-drag-uid="r10-7" draggable="true"/);
  assert.match(sidebarHtml, /data-live-cell data-x="2" data-y="0"/);
  assert.match(sidebarHtml, /data-live-bench/);

  const { sim: _unused, ...placement } = diff;
  checkViews({ ...model, diff: placement }, /class="optimization-score/);
});

test("static imports keep v2 positions and migrate legacy map rows and directions", () => {
  const { units } = mockScenario("r10");
  const board = { mapId: "01", round: 10, units: [{ ...units[0], x: 2, y: 3, facing: "down" }] };
  const old = readBoardFile({ version: 1, state: board });
  assert.equal(old.mapId, "03");
  assert.deepEqual([old.units[0].x, old.units[0].y, old.units[0].facing], [2, 0, "up"]);
  const current = readBoardFile({ version: 2, state: board });
  assert.equal(current.mapId, "01");
  assert.deepEqual([current.units[0].x, current.units[0].y, current.units[0].facing], [2, 3, "down"]);
  assert.throws(() => readBoardFile({ version: 100, state: board }), /不支持/);
});

test("placement diff includes moves, rotations and strategy updates only", () => {
  const before = mockScenario("r10");
  const after = structuredClone(before);
  after.units[0].x += 1;
  after.units[1].facing = "up";
  after.units[2].quality = "initial";
  after.units.find(unit => unit.zone === "bench").facing = "down";
  after.strategyTargetUid = after.units[2].uid;
  const changes = placementChanges(before, after);
  assert.deepEqual(changes.units.map(({ uid, moved, rotated }) => [uid, moved, rotated]),
    [[before.units[0].uid, true, false], [before.units[1].uid, false, true]]);
  assert.equal(changes.strategyChanged, true);
  assert.deepEqual(placementChanges(before, structuredClone(before)), { units: [], strategyChanged: false });
});

test("rapid overrides pin active covenants, toggle conversion and enforce equipment slots", () => {
  const unit = mockScenario("r10").units[0];
  const active = "skillfulShip";
  const options = buildUnitOptions(unit, [active]);
  const conversion = options.converts[0];
  assert.equal(conversion.id, active);
  assert.equal(conversion.active, true);
  assert.ok(!options.converts.some(option => option.id === "visiShip"));
  assert.ok(conversion.equipment.includes(ISOMORPHISM_ITEM_ID));
  assert.ok(conversion.equipment.some(id => getEquipment(id)?.grantsBond === active));
  const converted = { ...unit, equipment: conversion.equipment };
  assert.deepEqual(buildUnitOptions(converted, [active]).converts[0].equipment, []);
  const supplement = options.equipment.find(item => item.name === "多功能补剂" && item.quality === "advanced");
  assert.ok(supplement);
  assert.deepEqual(toggleEquipment(unit, supplement.id), [...unit.equipment, supplement.id]);
  assert.deepEqual(toggleEquipment(converted, supplement.id), converted.equipment);
  assert.deepEqual(toggleEquipment(unit, unit.equipment[0]), []);
  assert.deepEqual(elitePatch(unit), { quality: "initial", eliteLocked: true });
  assert.equal(identityPatch(unit.opId).identityStatus, "locked");
});

test("all preview scenarios expose their intended covenants and reward differences", () => {
  const [r10, r14, cap, mixed, standby] = MOCK_SCENARIOS.map(([id]) => mockScenario(id));
  const rewards = (state, options = state) => calculateRoundRewards(simulateRound(state), options);
  assert.ok(rewards(r10).byBond.skillfulShip.active);
  const vision = rewards(r14).byBond.visiShip;
  assert.ok(vision.rawBattlePermanent > 0);
  assert.equal(vision.reward.eligibleRawGain, vision.rawPrepPermanent);
  assert.ok(rewards(r14, { round: 13 }).byBond.visiShip.reward.gold > vision.reward.gold);
  const estimate = rewards(cap).byBond.visiShip.reward;
  assert.equal(estimate.gold, null);
  const aligned = rewards(cap, { ...cap, visionCapRemainder: 7 }).byBond.visiShip.reward;
  assert.ok(aligned.gold >= estimate.minGold && aligned.gold <= estimate.maxGold);
  const result = rewards(mixed);
  assert.deepEqual(result.cards.equipment.map(item => item.label), ["维式重锤", "谢拉格不融冰"]);
  assert.ok(result.byBond.preciShip.stats.some(item => item.endText === "30%"));
  assert.ok(result.byBond.miraShip.milestones.length > 0);
  assert.equal(standby.connected, false);
  assert.deepEqual(standby.units, []);
});

test("mock host persists independent live, static, preset and replay states", async () => {
  const storage = memoryStorage();
  const host = createMockBridge({ storage });
  const initial = await host.request("getInitialState");
  const events = [];
  const off = host.on("liveStateUpdated", payload => events.push(payload));
  const uid = initial.liveState.units[0].uid;
  await host.request("updateLiveUnit", { uid, quality: "initial", opId: initial.liveState.units[1].opId });
  assert.equal(events.at(-1).units[0].eliteLocked, true);
  assert.equal(events.at(-1).units[0].identityStatus, "locked");
  const { liveState } = await host.request("triggerRecognition");
  assert.equal(liveState.units[0].identityStatus, "locked");
  assert.ok(liveState.lastRecognizedAt);
  const transfer = await host.request("saveLiveToStatic", { name: "测试复盘", alsoSaveReplay: true });
  assert.equal(transfer.replay.name, "测试复盘");
  const staticState = { ...transfer.staticState, round: 15, maxPopulation: 6, strategyTargetUid: uid };
  await host.request("saveStaticState", { staticState });
  const preset = (await host.request("savePreset", { preset: { name: "沙盒", state: staticState } })).presets[0];
  await host.request("savePreset", { preset: { ...preset, name: "改名" } });
  const { liveState: cleared } = await host.request("resetLiveLocks");
  assert.notEqual(cleared.units[0].identityStatus, "locked");
  assert.equal(cleared.units[0].eliteLocked, false);
  off();
  await host.request("setMockScenario", { scenario: "cap" });
  await host.request("setLiveMeta", { visionCapRemainder: 5 });
  await host.request("setWindowMode", { mode: "workbench" });

  const restored = createMockBridge({ storage });
  const current = await restored.request("getInitialState");
  assert.equal(current.windowMode, "workbench");
  assert.equal(current.liveState.visionCapRemainder, 5);
  assert.equal(current.presets[0].name, "改名");
  assert.equal(current.replays[0].state.round, 10);
  assert.deepEqual(current.staticState, staticState);
  assert.equal((await restored.request("deleteReplay", { id: transfer.replay.id })).replays.length, 0);
  assert.equal((await restored.request("deletePreset", { id: preset.id })).presets.length, 0);
});

test("mock standby, capture settings and channel update progress follow host responses", async () => {
  const scheduled = [];
  const host = createMockBridge({ storage: memoryStorage(), schedule: callback => scheduled.push(callback) });
  const modes = [];
  const progress = [];
  host.on("windowModeChanged", event => modes.push(event.windowMode));
  host.on("updateProgress", event => progress.push(event));
  await host.request("setMockScenario", { scenario: "standby" });
  assert.equal((await host.request("triggerRecognition")).captureStatus.connected, false);
  const { windows } = await host.request("listCandidateWindows");
  assert.equal((await host.request("selectGameWindow", { hwnd: windows[0].hwnd })).captureStatus.connected, true);
  await host.request("setCaptureMode", { mode: "wgc", hideYellowBorder: true });
  assert.equal((await host.request("getInitialState")).captureStatus.mode, "wgc");
  await host.request("setWindowMode", { mode: "workbench" });
  assert.deepEqual(modes, ["workbench"]);
  assert.equal((await host.request("checkUpdate", { channel: "mirrorchyan" })).errorCode, "rid_missing");
  await host.request("saveSettings", { settings: { updateSettings: { channel: "mirrorchyan", mirrorChyanRid: "test-resource" } } });
  assert.equal((await host.request("checkUpdate")).available, true);
  assert.equal((await host.request("downloadAndApplyUpdate")).started, true);
  assert.equal((await host.request("downloadAndApplyUpdate")).started, false);
  scheduled.forEach(callback => callback());
  assert.deepEqual(progress.map(event => event.percent), [0, 45, 90, 100]);
});

test("WebView RPC matches out-of-order replies, dispatches pushes and reports errors", async () => {
  const sent = [];
  let receive;
  const bridge = createWebViewBridge({
    postMessage: json => sent.push(JSON.parse(json)),
    addEventListener(type, handler) { assert.equal(type, "message"); receive = data => handler({ data }); },
  });
  const first = bridge.request("getInitialState");
  const second = bridge.request("setWindowMode", { mode: "workbench" });
  assert.notEqual(sent[0].id, sent[1].id);
  assert.deepEqual(sent[1].params, { mode: "workbench" });
  const events = [];
  bridge.on("windowModeChanged", event => events.push(event));
  receive({ event: "windowModeChanged", payload: { windowMode: "workbench" } });
  receive("invalid JSON");
  receive({ id: sent[1].id, ok: true, result: { windowMode: "workbench" } });
  receive(JSON.stringify({ id: sent[0].id, ok: false, error: { code: "unavailable", message: "宿主不可用" } }));
  assert.deepEqual(await second, { windowMode: "workbench" });
  await assert.rejects(first, { code: "unavailable", message: "宿主不可用" });
  assert.deepEqual(events, [{ windowMode: "workbench" }]);
});

test("all operators have local avatar assets and custom window commands update bridge state", async () => {
  const dir = path.resolve("src/ui/assets/operators");
  for (const op of GAME_DATA.operators) {
    assert.equal(operatorAvatar(op), `./assets/operators/${encodeURIComponent(op.id)}.webp`);
    assert.ok(fs.existsSync(path.join(dir, `${op.id}.webp`)), `Missing local avatar for ${op.name} (${op.id})`);
  }
  const host = createMockBridge({ storage: memoryStorage() });
  const states = [];
  host.on("windowStateChanged", payload => states.push(payload));
  const pin = await host.request("windowCommand", { command: "togglePin" });
  assert.equal(pin.alwaysOnTop, true);
  assert.equal((await host.request("setBoardZoom", { open: true })).ok, true);
  assert.equal(states.at(-1).alwaysOnTop, true);
});

test("covenant icons use StrongholdAssistant disc assets, masked glyphs, rings and I/II ticks", () => {
  for (const skinFile of ["bond_on.png", "bond_off.png"]) {
    assert.ok(fs.existsSync(path.resolve("src/ui/assets/skin", skinFile)), `Missing skin asset: ${skinFile}`);
  }
  const offIcon = renderBondIcon("kazimierzShip", { size: 36, tier: 0, active: false, progress: 0.5, showRing: true });
  assert.match(offIcon, /class="bond-icon is-off has-ring"/);
  assert.match(offIcon, /class="bond-glyph" style="--src:url\('\.\/assets\/covenants\/kazimierzShip\.webp'\)"/);
  assert.match(offIcon, /class="bond-ring-fill"/);
  assert.doesNotMatch(offIcon, /class="bond-tick"/);

  const tier2Icon = renderBondIcon("lethaniaShip", { size: 36, tier: 2, active: true, progress: 1, showRing: true, overlayCount: 360 });
  assert.match(tier2Icon, /class="bond-icon is-on has-ring has-count" data-tier="2"/);
  assert.equal((tier2Icon.match(/class="bond-tick"/g) ?? []).length, 2);
  assert.match(tier2Icon, /<span class="bond-count">360<\/span>/);

  const barHtml = renderCovenantBar(simulateRound(mockScenario("rewards")));
  assert.match(barHtml, /class="bond-icon is-on has-ring" data-tier="2"/);
  assert.match(barHtml, /class="bond-icon is-off has-ring" data-tier="0"/);
  assert.match(barHtml, /class="covenant-list is-active-row"/);
  assert.match(barHtml, /class="covenant-list is-inactive-row"/);
  assert.doesNotMatch(barHtml, /covenant-tier-pill/);
});

test("live HUD overrides projected activation, including observed zero stacks", () => {
  const live = mockScenario("r10");
  const sim = simulateRound(live);
  live.observedLevels = {skillfulShip: 0, soloShip: 1};
  live.observedBonds = Object.keys(live.observedLevels);
  live.initialStacks.skillfulShip = 0;
  live.match = {bossId:"boss_17", incompleteBonds:["yanShip"]};
  const html = renderSidebar({live, board:live, sim, rewards:calculateRoundRewards(sim,live)});
  assert.doesNotMatch(html, /首领 · 矩兽|阵容不完整 · 炎/);
  assert.match(html, /data-value="skillfulShip" data-tier="0"[^>]+0 → 0/);
  assert.match(html, /data-value="soloShip" data-tier="1"/);
  assert.ok(sim.summaryByBond.skillfulShip.active);
});
