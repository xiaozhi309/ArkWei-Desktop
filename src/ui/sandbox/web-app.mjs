import { showDetail } from "../detail-sheet.mjs";
import { renderBondIcon } from "../bond-icon.mjs";
import { mountToolEditor } from "../unit-editor.mjs";
import { desktop, normalizePresets, renderDesktopResults, renderSidebarRewards, sandboxAvatar } from "./desktop.mjs?v=7";
import { phoneView, setToolUrl, openTool } from "./toolShell.mjs";
import { GAME_DATA } from "../vendor/arkwei-core/data.mjs";
import { BATTLEFIELD_MAPS, BATTLEFIELD_TERRAIN, getBattlefieldMap, mirrorBattlefield } from "../vendor/arkwei-core/maps.mjs";
import {
  DIRECTIONS,
  MAX_ROUND,
  MAX_POPULATION,
  MAX_COVENANT_STACKS,
  clampInteger,
  BOND_GRANT_EQUIPS,
  getOperator,
  getBond,
  getEquipment,
  getStrategy,
  toggleUnitIsomorphismBond,
  isAtFacingOffset,
  isInSurrounding8,
  simulateRound,
  getBondLedgerBreakdown,
  simulateTimeline,
} from "../vendor/arkwei-core/engine.mjs";
import {
  MAX_ROSTER_EXTRA_UNITS,
  getRosterOptimizationMeta,
  optimizeBoardLayout,
  optimizeRosterLayout,
} from "../vendor/arkwei-core/optimizer.mjs";
import { PRESETS } from "../vendor/arkwei-core/presets.mjs";

import {
  normalizeState, configEnvelope, readConfiguration, encodeShareConfig, decodeShareConfig,
  readLocalWorkspace, writeLocalConfig, readSharedWorkspace, writeSharedSession, clearSharedSession,
  SAVED_PRESETS_KEY, readSavedPresets, writeSavedPresets, takeStackDbRequest,
} from "./config.mjs";
import {
  escapeHtml, renderSearchField, renderNumberField, renderStepper, renderDisclosure,
  renderCustomSelect, closeCustomSelect, bindCustomSelects, bindToolTopbar,
} from "./controls.mjs";

// Crisp 1.8px-stroke authored SVG icons (no emoji icons)
const ICONS = {
  up: `<svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M8 13V3M4 7l4-4 4 4"/></svg>`,
  down: `<svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M8 3v10M4 9l4 4 4-4"/></svg>`,
  left: `<svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M13 8H3M7 4L3 8l4 4"/></svg>`,
  right: `<svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 8h10M9 4l4 4-4 4"/></svg>`,
  optimize: `<svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M8 1.5l1.6 3.9 3.9 1.6-3.9 1.6L8 12.5 6.4 8.6 2.5 7l3.9-1.6L8 1.5z"/><path d="M12.5 11.5l.7 1.8 1.8.7-1.8.7-.7 1.8-.7-1.8-1.8-.7 1.8-.7.7-1.8z"/></svg>`,
  copy: `<svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="5.5" y="5.5" width="8" height="8" rx="1.8"/><path d="M3.5 10.5h-1A1.5 1.5 0 0 1 1 9V2.5A1.5 1.5 0 0 1 2.5 1H9a1.5 1.5 0 0 1 1.5 1.5v1"/></svg>`,
  trash: `<svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M2.5 4.5h11M5.5 4.5V3a1 1 0 0 1 1-1h3a1 1 0 0 1 1 1v1.5M4 4.5l.7 9a1.5 1.5 0 0 0 1.5 1.4h3.6a1.5 1.5 0 0 0 1.5-1.4l.7-9"/></svg>`,
  block: `<svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="8" cy="8" r="6"/><path d="M3.8 3.8l8.4 8.4"/></svg>`,
  undo: `<svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4.5 6.5H10a3.5 3.5 0 1 1 0 7H7.5"/><path d="M6.8 4L4.2 6.5 6.8 9"/></svg>`,
  plus: `<svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M8 3v10M3 8h10"/></svg>`,
  book: `<svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round" aria-hidden="true"><path d="M8 4C6 2.5 4 2.5 1.5 3v9c2.5-.5 4.5-.5 6.5 1 2-1.5 4-1.5 6.5-1V3C12 2.5 10 2.5 8 4v9"/></svg>`,
};

const CLOCKWISE_NEXT = { up: "right", right: "down", down: "left", left: "up" };
const STACKABLE_BONDS = GAME_DATA.bonds.filter((bond) => bond.stackable);
const BUILT_IN_PRESETS = PRESETS.map((preset) => ({ ...preset, state: normalizeState(preset.state) }));

const EXTRA_STACK_EQUIPS = [
  { id: "chess_item_2_08_e_a", label: "卫戍推荐信(普 · 休整+1)" },
  { id: "chess_item_2_08_e_b", label: "卫戍推荐信(进 · 休整+2)" },
  { id: "chess_item_3_13_e_a", label: "多功能补剂(普 · 伤叠临时12)" },
  { id: "chess_item_3_13_e_b", label: "多功能补剂(进 · 伤叠临时24)" },
];

function deepClone(obj) {
  return JSON.parse(JSON.stringify(obj));
}

function presetMatches(preset, state) {
  // Switching the bond display does not edit the lineup.
  return JSON.stringify({ ...preset.state, targetBond: "" }) === JSON.stringify({ ...state, targetBond: "" });
}

function loadSavedPresets() {
  try {
    return readSavedPresets(window.localStorage);
  } catch (_) {
    return [];
  }
}

const desktopInitial = desktop?.initial();
let savedPresets = desktopInitial ? normalizePresets(desktopInitial.presets, normalizeState) : loadSavedPresets();

function findPreset(id) {
  return savedPresets.find((preset) => preset.id === id) || BUILT_IN_PRESETS.find((preset) => preset.id === id);
}

function loadLocalState() {
  const workspace = desktop?.initial().state;
  if (workspace) {
    const state = normalizeState(workspace);
    const presetId = [...savedPresets, ...BUILT_IN_PRESETS].find(preset => presetMatches(preset, state))?.id ?? "";
    return { state, presetId, message: "" };
  }
  const defaultPreset = savedPresets[0] || BUILT_IN_PRESETS[0];
  const fallback = { state: defaultPreset.state, presetId: defaultPreset.id, needsDefaultBond: true };
  try {
    const saved = readLocalWorkspace(window.localStorage);
    if (saved) {
      const { state, view } = saved;
      // Old workspaces used manual counts by default before the mode covered all battle events.
      if (!view?.battleModeVersion) state.capJumpMode = true;
      const presetId = view?.presetId ?? [...savedPresets, ...BUILT_IN_PRESETS].find((preset) => presetMatches(preset, state))?.id ?? "";
      return { state, presetId, needsDefaultBond: !view, message: "", fromStorage: true };
    }
  } catch (_) {
    return { ...fallback, message: "无法读取本地配置，已载入默认阵容。" };
  }
  return { ...fallback, message: "" };
}

function loadPageConfig() {
  const hash = typeof window === "undefined" ? "" : window.location.hash;
  if (hash.startsWith("#cfg=")) {
    const token = hash.slice(5);
    try {
      const state = decodeShareConfig(token);
      let saved = null;
      try {
        saved = readSharedWorkspace(window.sessionStorage, token);
      } catch (_) {
        // The link can still be opened if session storage is unavailable.
      }
      return { state: saved?.state || state, token, presetId: saved?.view?.presetId || "", message: "" };
    } catch (_) {
      return { ...loadLocalState(), message: "无法打开分享配置，已载入我的配置。" };
    }
  }
  return loadLocalState();
}

const STACK_DB_HASH = /^#(addOp|strategy)=/;

export function parseStackDbHash(hash = "") {
  if (typeof hash !== "string") return null;
  const match = STACK_DB_HASH.exec(hash);
  if (!match) return null;
  const type = match[1];
  try {
    const id = decodeURIComponent(hash.slice(match[0].length));
    return (type === "addOp" ? getOperator(id) : getStrategy(id)) ? { type, id } : null;
  } catch {
    return null;
  }
}

const startup = loadPageConfig();

if (desktop) {
  window.arkWeiWeb = {
    loadFormation(raw) {
      const next = normalizeState(raw);
      if (!next.units.length) throw new Error("没有可导入的干员");
      appState = next;
      uiState.activePresetId = "";
      uiState.toast = "";
      uiState.manualShareUrl = "";
      resetBoardSelection(next.units[0].uid);
      saveState();
      renderApp();
      return next.units.length;
    },
    fromDatabase(hash) {
      setToolUrl(hash);
      consumeStackDbRequest();
      renderApp();
    },
    setPresets(presets) {
      savedPresets = normalizePresets(presets, normalizeState);
      renderApp();
    },
  };
}
let sharedToken = startup.token || "";
let appState = normalizeState(startup.state);
const uiState = {
  activePresetId: startup.presetId,
  selectedUid: startup.presetId ? appState.units[3]?.uid || appState.units[0]?.uid || "" : "",
  terrainEditMode: false,
  pickerQuery: "",
  pickerRole: "all",
  pickerBond: "",
  showAllBonds: false,
  needsDefaultBond: startup.needsDefaultBond,
  chartMultiRound: true,
  mergeAmiyaRows: true,
  optMessage: "",
  optTone: "ok",
  optPending: false,
  toast: startup.message,
  manualShareUrl: "",
  advancedEventsOpen: false,
  rulesOpen: false,
};

let uidCounter = Date.now() % 100000;
function nextUid() {
  do {
    uidCounter += 1;
  } while (appState.units.some((unit) => unit.uid === `u_${uidCounter}`));
  return `u_${uidCounter}`;
}

const MAX_UNDO_STEPS = 40;
const undoStack = [];
let lastCommittedStateJson = JSON.stringify(appState);
let lastCommittedMeta = { selectedUid: uiState.selectedUid, activePresetId: uiState.activePresetId };

function syncUndoBaseline() {
  lastCommittedStateJson = JSON.stringify(appState);
  lastCommittedMeta = { selectedUid: uiState.selectedUid, activePresetId: uiState.activePresetId };
}

function resetUndoHistory() {
  undoStack.length = 0;
  syncUndoBaseline();
}

function saveState({ recordUndo = true } = {}) {
  appState = normalizeState(appState);
  const nextJson = JSON.stringify(appState);
  if (recordUndo && nextJson !== lastCommittedStateJson) {
    undoStack.push({
      stateJson: lastCommittedStateJson,
      selectedUid: lastCommittedMeta.selectedUid,
      activePresetId: lastCommittedMeta.activePresetId,
    });
    if (undoStack.length > MAX_UNDO_STEPS) undoStack.shift();
  }
  syncUndoBaseline();
  const view = { presetId: uiState.activePresetId, battleModeVersion: 1 };
  try {
    if (sharedToken) writeSharedSession(window.sessionStorage, sharedToken, appState, view);
    else if (desktop) desktop.saveState(appState).catch(() => {
      uiState.toast = "无法保存静态棋盘，请导出配置后重试。";
      renderApp();
    });
    else writeLocalConfig(window.localStorage, appState, view);
  } catch (_) {
    uiState.toast = "浏览器存储不可用，可导出配置以保留改动。";
  }
}

function undoLastChange() {
  if (!undoStack.length || uiState.optPending) return false;
  const previous = undoStack.pop();
  appState = normalizeState(JSON.parse(previous.stateJson));
  uiState.activePresetId = previous.activePresetId || "";
  uiState.selectedUid = appState.units.some((u) => u.uid === previous.selectedUid) ? previous.selectedUid : "";
  uiState.terrainEditMode = false;
  uiState.optMessage = "";
  uiState.optTone = "ok";
  uiState.toast = "已撤销上一步操作。";
  saveState({ recordUndo: false });
  renderApp();
  return true;
}

function resetBoardSelection(selectedUid = "") {
  uiState.selectedUid = selectedUid;
  uiState.terrainEditMode = false;
  uiState.optMessage = "";
  uiState.optTone = "ok";
}

function applyLoadedConfig(config) {
  appState = normalizeState(config.state);
  sharedToken = config.token || "";
  uiState.activePresetId = config.presetId;
  uiState.showAllBonds = false;
  uiState.needsDefaultBond = config.needsDefaultBond;
  uiState.toast = config.message;
  uiState.manualShareUrl = "";
  resetBoardSelection();
  resetUndoHistory();
}

function consumeStackDbRequest({ reloadWorkspace = false } = {}) {
  const { hash } = window.location;
  const fromHash = STACK_DB_HASH.test(hash);
  if (hash && !fromHash) return false;
  const pending = takeStackDbRequest();
  const request = parseStackDbHash(hash || pending);
  if (!request) return fromHash;

  if (reloadWorkspace) {
    const local = loadLocalState();
    if (sharedToken || (local.fromStorage && JSON.stringify(local.state) !== JSON.stringify(appState))) {
      applyLoadedConfig(local);
    }
  }
  let message;
  if (request.type === "addOp") {
    stageOperatorInLineup(request.id);
    message = `已从规程数据库将「${getOperator(request.id).name}」加入整备区`;
  } else {
    appState.strategyId = request.id;
    const strategy = getStrategy(request.id);
    const title = /^【([^】]+)】/.exec(strategy.description)?.[1] ?? strategy.name;
    message = `已从规程数据库切换策略为「${title}」`;
  }
  uiState.needsDefaultBond = false;
  uiState.optMessage = "";
  uiState.manualShareUrl = "";
  uiState.toast = message;
  saveState();
  if (uiState.toast !== message) uiState.toast = `${message}。 ${uiState.toast}`;
  if (fromHash) {
    const url = new URL(window.location.href);
    url.hash = "";
    setToolUrl(url.href);
  }
  return true;
}

function finishSharedSession(saveLocally) {
  if (saveLocally) {
    try {
      writeLocalConfig(window.localStorage, appState, { presetId: uiState.activePresetId });
    } catch (_) {
      uiState.toast = "无法保存到本地，可导出当前配置。";
      renderApp();
      return;
    }
  }
  try {
    const url = new URL(window.location.href);
    url.hash = "";
    setToolUrl(url.href);
  } catch (_) {
    window.location.hash = "";
  }
  try {
    clearSharedSession(window.sessionStorage, sharedToken);
  } catch (_) {
    // Exiting the share URL also exits the session.
  }
  if (saveLocally) {
    sharedToken = "";
    uiState.toast = "已保存到我的本地配置。";
    uiState.manualShareUrl = "";
  } else {
    applyLoadedConfig(loadLocalState());
    uiState.toast ||= "已返回我的配置。";
  }
  renderApp();
}

async function copyShareLink() {
  const url = new URL(desktop ? "https://arkwei.yinkuns7.top/" : window.location.href);
  url.hash = `cfg=${encodeShareConfig(appState)}`;
  const link = location.protocol === "file:" ? "https://arkwei.yinkuns7.top/index.html" + url.hash : url.href;
  let copied = false;
  try {
    await navigator.clipboard.writeText(link);
    copied = true;
  } catch (_) {
    const field = document.createElement("textarea");
    field.className = "clipboard-buffer";
    field.value = link;
    field.readOnly = true;
    const focused = document.activeElement;
    document.body.append(field);
    field.select();
    try {
      copied = document.execCommand("copy");
    } catch (_) {
      // The link remains available to copy manually.
    } finally {
      field.remove();
      focused?.focus({ preventScroll: true });
    }
  }
  uiState.manualShareUrl = copied ? "" : link;
  uiState.toast = copied ? "分享链接已复制。" : "请复制下方的分享链接。";
  renderApp();
  if (!copied) {
    const field = document.getElementById("manual-share-url");
    field.focus();
    field.select();
  }
}

/**
 * Determine which cells on the board are highlighted by/for the currently selected unit
 */
function computeCellHighlights(sim, selectedUid) {
  const targets = new Set();
  const sources = new Set();
  if (!selectedUid) return { targets, sources };

  const sel = sim.fieldUnits.find((u) => u.uid === selectedUid);
  if (!sel || !sel.hasPos) return { targets, sources };

  const checkAffects = (giver, rec) => {
    if (giver.traitDisabled || !giver.hasPos || !rec.hasPos || giver.uid === rec.uid) return false;
    const allTraits = [...giver.prepTraits, ...giver.battleTraits];
    for (const t of allTraits) {
      const p = t.params || {};
      const eff = t.effectType || "";
      if (t.recipientTrait && !p.check_bond_id && isAtFacingOffset(giver, rec, 1)) return true; // 华法琳 / 阿米娅
      if (p.key?.endsWith("bondstackmax")) {
        if (p.range_id === "1-1" && isAtFacingOffset(giver, rec, 1)) return true; // 银灰
        if (p.range_id === "x-4" && isInSurrounding8(giver, rec)) return true; // Mon3tr
      }
      if (p.bond_type === "bond_allinrange" && isAtFacingOffset(giver, rec, -1)) return true; // 佩佩身后
      if (eff === "SERVER_ADD_BOND_POSITION" || eff === "SERVER_ADD_BOND_POSITION_COUNT_SELL_PRICE") {
        const off = p.dir === "behind" ? -1 : 1;
        if (isAtFacingOffset(giver, rec, off)) return true;
      }
      if (
        eff === "SERVER_TRIGGER_ANOTHER" ||
        eff === "SERVER_TRIGGER_FRONT_COUNT" ||
        eff === "SERVER_FRONT_SAME_EFFECT_PREP_FIN"
      ) {
        if (isAtFacingOffset(giver, rec, 1) || (p.count === 2 && isAtFacingOffset(giver, rec, 2))) return true;
      }
    }
    return false;
  };

  // Highlight cells `sel` points to even if currently empty, for clear spatial feedback!
  if (!sel.traitDisabled) {
    const allTraits = [...sel.prepTraits, ...sel.battleTraits];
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
    if (checkAffects(other, sel)) {
      sources.add(`${other.x},${other.y}`);
    }
  }

  return { targets, sources };
}

function findFirstFreeCell(cols, rows, disabledSet, units) {
  const used = new Set(
    units.filter((u) => u.zone !== "bench" && u.x != null && u.y != null).map((u) => `${u.x},${u.y}`)
  );
  for (let y = 0; y < rows; y++) {
    for (let x = 0; x < cols; x++) {
      const k = `${x},${y}`;
      if (!disabledSet.has(k) && !used.has(k)) return { x, y };
    }
  }
  return { x: null, y: null };
}

function stageOperatorInLineup(opId, preferredCell) {
  const newUnit = {
    uid: nextUid(),
    opId,
    quality: "elite",
    traitDisabled: false,
    zone: preferredCell ? "board" : "bench",
    x: preferredCell?.x ?? null,
    y: preferredCell?.y ?? null,
    facing: "right",
    equipment: [],
    customEvents: {},
  };
  appState.units.push(newUnit);
  uiState.selectedUid = newUnit.uid;
  uiState.optMessage = "";
}

function addOperatorToLineup(opId, preferredCell) {
  if (preferredCell && (!isUsableCell(preferredCell.x, preferredCell.y) || appState.units.some(
    (unit) => unit.zone === "board" && unit.x === preferredCell.x && unit.y === preferredCell.y
  ))) return;
  stageOperatorInLineup(opId, preferredCell);
  saveState();
  renderApp();
}

function moveOrSwapUnit(uid, zone, x = null, y = null, occupantUid = "") {
  if (x !== null && !isUsableCell(x, y)) return;
  const srcUnit = appState.units.find((u) => u.uid === uid);
  if (!srcUnit || occupantUid === uid || (srcUnit.zone === zone && srcUnit.x === x && srcUnit.y === y && !occupantUid)) return;
  const occupant = x !== null
    ? appState.units.find((u) => u.zone === "board" && u.x === x && u.y === y)
    : appState.units.find((u) => u.uid === occupantUid);
  if (occupant === srcUnit) return;
  if (occupant) {
    Object.assign(occupant, { zone: srcUnit.zone, x: srcUnit.x, y: srcUnit.y });
  }
  Object.assign(srcUnit, { zone, x, y });
  uiState.selectedUid = uid;
  uiState.optMessage = "";
  saveState();
  renderApp();
}

function isUsableCell(x, y) {
  return Number.isInteger(x) && x >= 0 && x < appState.boardCols &&
    Number.isInteger(y) && y >= 0 && y < appState.boardRows &&
    !appState.disabledCells.includes(`${x},${y}`);
}

function renderSessionBanner() {
  return sharedToken ? `
    <section class="session-banner" aria-label="分享会话">
      <div><strong>分享会话</strong><span>此配置在当前标签页独立保存。</span></div>
      <div class="session-actions">
        <button type="button" class="btn btn-sm btn-soft" data-action="save-shared-config">保存到我的本地配置</button>
        <button type="button" class="btn btn-sm" data-action="return-local-config">返回我的配置</button>
      </div>
    </section>` : "";
}

function renderNotice() {
  return uiState.toast ? `<div class="toast">
    <div class="toast-row">
      <span>${escapeHtml(uiState.toast)}</span>
      <button type="button" class="btn btn-sm" data-action="dismiss-toast" aria-label="关闭提示">关闭</button>
    </div>
    ${uiState.manualShareUrl ? `<input id="manual-share-url" class="input" type="text"
      aria-label="分享链接" readonly value="${escapeHtml(uiState.manualShareUrl)}" />` : ""}
  </div>` : "";
}

function renderDbReference(type, id, name, quality = "") {
  const label = escapeHtml(`查看${name}详情`);
  return `<button type="button" class="db-ref-link" data-db-ref="#${type}=${encodeURIComponent(id)}"
    ${quality ? `data-quality="${quality}"` : ""} aria-haspopup="dialog" aria-label="${label}" title="${label}">${ICONS.book}</button>`;
}

function renderDbEquipmentReference(item) {
  return renderDbReference("equip", item.id, item.name);
}

async function loadDbReferences() {
    await import("./dbApp.mjs");
    return window.openArkWeiDbReference;
  }
  async function openDbReference(trigger) {
  if (trigger.hasAttribute("aria-busy")) return;
  trigger.setAttribute("aria-busy", "true");
  try {
    const open = await loadDbReferences();
    if (trigger.isConnected && !open(trigger.dataset.dbRef, trigger)) {
      uiState.toast = "规程数据库未收录这条记录。";
      renderApp();
    }
  } catch {
    uiState.toast = "详情暂时无法加载，请重试。";
    renderApp();
  } finally {
    trigger.removeAttribute("aria-busy");
  }
}

function renderSimControlsCard(sim, currentPreset) {
  const { strategy: strat, globalEvents, rules } = sim;
  const needsTarget = Boolean(strat?.stackMeta?.needsTarget);
  const strategyOptions = [
    ["", "无开局策略"],
    ...GAME_DATA.strategies.filter((s) => s.stackMeta).map((s) =>
      [s.id, `${s.name} · ${s.stackMeta.badge}`, "叠层与休整策略", s.description]
    ),
    ...GAME_DATA.strategies.filter((s) => !s.stackMeta).map((s) =>
      [s.id, s.name, "其他策略", s.description]
    ),
  ];
  const field = (id, label, control, reference = "") =>
    `<div class="field">${reference
      ? `<div class="field-label"><label for="${id}">${label}</label>${reference}</div>`
      : `<label class="field-label" for="${id}">${label}</label>`}${control}</div>`;
  const choice = (id, label, value, options, settings, reference) =>
    field(id, label, renderCustomSelect(id, label, value, options, settings), reference);
  const number = (key, label, value, min, max, disabled) => field(
    `inp-${key}`, label,
    renderNumberField(`inp-${key}`, key, value, min, max, label, disabled)
  );

  const eventFields = [
    ["sleepStun", "沉睡或眩晕次数", 0, 999],
    ["deploy", "每名干员部署次数", 0, 999],
    ["kills", "本人击倒敌人数", 0, 999],
    ["nearKills", "范围内敌人倒地次数", 0, 999],
    ["element", "元素爆发次数", 0, 999],
    ["freeze", "范围内冻结次数", 0, 999],
    ["fear", "范围内恐惧次数", 0, 999],
    ["nearDeploy", "范围内友方部署次数", 0, 999],
    ["falls", "本人倒地或替换次数", 0, 999],
    ["switches", "倒地召援次数", 0, 999],
    ["gearHits", "补剂伤害触发次数", 0, 999],
    ["gain", "获得干员次数", 0, 99],
    ["shopLevel", "调度中心等级", 0, 6],
    ["refreshes", "刷新商店次数", 0, 99],
    ["obtained", "招募干员数", 0, 99],
    ["spent", "消耗资金", 0, 999],
  ];
  const representedBonds = new Set(sim.units.flatMap((unit) => [...unit.bonds]));
  const initialStackBonds = STACKABLE_BONDS.filter((bond) => representedBonds.has(bond.id))
    .sort((a, b) => Number(sim.bondViews[b.id].active) - Number(sim.bondViews[a.id].active));

  return `
    <section class="surface-card settings-card">
      <div class="card-header"><h2 class="card-title">阵容预设</h2></div>

      <div class="preset-strip" role="group" aria-label="阵容预设">
        ${savedPresets.map((p) => {
          const active = currentPreset?.id === p.id;
          return `
            <button type="button" class="preset-chip is-user ${active ? "is-active" : ""}"
              data-action="load-preset" data-preset="${escapeHtml(p.id)}" title="我的预设：${escapeHtml(p.name)}"
              aria-pressed="${active}"><span class="preset-tag">我的</span>${escapeHtml(p.name)}</button>
          `;
        }).join("")}
        ${BUILT_IN_PRESETS.map((p) => {
          const active = currentPreset?.id === p.id;
          return `
            <button type="button" class="preset-chip ${active ? "is-active" : ""}"
              data-action="load-preset" data-preset="${escapeHtml(p.id)}" title="${escapeHtml(p.subtitle)}"
              aria-pressed="${active}">${escapeHtml(p.name)}</button>
          `;
        }).join("")}
      </div>

      <div class="field-grid-4">
        ${field("inp-round", "当前回合", renderStepper("inp-round", "round", sim.round, 1, MAX_ROUND, "回合数"))}
        ${field("inp-pop", "人口上限", renderStepper("inp-pop", "maxPopulation", sim.maxPopulation, 1, MAX_POPULATION, "人口上限"))}
        ${number("casts", "单回合开技次数", globalEvents.casts, 0, 999, appState.capJumpMode)}
        ${choice("sel-capjump", "战斗叠层模式", appState.capJumpMode, [
          ["false", "按设定次数结算"], ["true", "满足全部叠层条件"],
        ], { change: "capJumpMode" })}
      </div>

      <div class="field-grid-strategy ${needsTarget ? "" : "no-target"}">
        <div class="field-strat-main">
          ${choice("sel-strategy", "开局策略", appState.strategyId, strategyOptions, { search: true, change: "strategyId" },
            strat ? renderDbReference("strategy", strat.id, strat.name) : "")}
        </div>
        ${needsTarget ? choice("sel-strat-target", "策略指定目标", appState.strategyTargetUid, [
          ["", "未指定目标"],
          ...sim.units.map((u) => [u.uid, `${u.displayName}（${u.qualityLabel}）`]),
        ], { search: sim.units.length > 8, change: "strategyTargetUid" }) : ""}
        ${choice("sel-bond-mode", "盟约激活判定", appState.bondActivationMode, [
          ["auto", "按阵容自动激活"], ["force_active", "强制全部激活"],
          ...(appState.bondActivationMode === "manual" ? [["manual", "按已配置的盟约激活"]] : []),
        ], { change: "bondActivationMode" })}
      </div>
      ${appState.capJumpMode ? '<p class="board-hint">自动补足开技、击倒、眩晕、冻结等次数，叠至各特质上限。仍需满足站位和盟约要求。单人开技设置优先，无上限效果按设定次数计算。</p>' : ""}
      ${renderDisclosure("advancedEvents", "触发次数、休整与起始层数", uiState.advancedEventsOpen, `
        <div class="field-grid">
          ${eventFields.map(([key, label, min, max]) => number(key, label, globalEvents[key], min, max)).join("")}
          ${choice("sel-include-prep", "休整期叠层", globalEvents.includePrep, [
            ["true", "计入休整期叠层"], ["false", "仅计战斗期叠层"],
          ], { change: "includePrep" })}
          ${initialStackBonds.map((bond) =>
            number(`initialStacks-${bond.id}`, `${bond.name}起始层数`,
              sim.bondViews[bond.id].initialPermanent, 0, MAX_COVENANT_STACKS)
          ).join("")}
        </div>`)}

      ${renderDisclosure("rules", "进阶结算规则", uiState.rulesOpen, `
        <div class="field-grid">
          ${choice("sel-duplicate-grant", "同名赋予特质", rules.duplicateGrantRule, [
            ["by_tier", "同级共享上限且叠层倍增，异级独立"], ["per_copy", "逐副本分别计入"], ["highest_only", "单目标同名取最高"],
          ], { change: "duplicateGrantRule" })}
          ${choice("sel-rounding", "取整方式", rules.rounding, [
            ["ceil", "向上取整"], ["floor", "向下取整"], ["round", "四舍五入"],
          ], { change: "rounding" })}
          ${choice("sel-cap-order", "上限结算顺序", rules.capOrder, [
            ["mult_first", "先乘算取整，再加算"], ["add_first", "先加算，再乘算取整"],
          ], { change: "capOrder" })}
        </div>`)}
    </section>`;
}

function renderActiveCovenants(sim) {
  const heading = appState.bondActivationMode === "auto" ? "阵容盟约" : "试算激活盟约";
  const layerTiers = new Set(["swiftShip", "skillfulShip", "visiShip", "miraShip", "investShip", "raidShip"]);
  const represented = Object.values(sim.bondViews).filter((bond) => bond.distinctCount > 0).map((bond) => {
    const harmony = sim.bondViews.maniShip.distinctCount > 0 ? bond.harmonyBonus : 0;
    const count = bond.distinctCount + harmony;
    const active = bond.id === "soloShip" ? count === 1 : count >= bond.minimum;
    return { bond, harmony, active };
  }).sort((a, b) => Number(b.active) - Number(a.active));
  return `
    <div class="covenant-bar" aria-label="${heading}">
      <span class="field-label">${heading}</span>
      ${represented.length ? `<ul class="covenant-list">${represented.map(({ bond, harmony, active }) => {
        const second = bond.thresholds[1];
        const byLayer = layerTiers.has(bond.id);
        const progress = byLayer ? bond.initialPermanent : bond.phaseCount - bond.harmonyBonus + harmony;
        const tier = active ? (second !== undefined && progress >= second ? 2 : 1) : 0;
        const trial = !active && bond.active;
        const bonus = harmony ? ` +${harmony} 调和` : "";
        const status = tier === 2 ? "Ⅱ阶" : tier === 1 ? "已激活" : trial ? "试算开启" : "未激活";
        const next = second !== undefined && tier === 1 ? `，Ⅱ阶 ${second} ${byLayer ? "层" : "人"}` : "";
        return `<li class="covenant-badge" data-tier="${tier}" data-bond="${bond.id}"
          title="${bond.name}：${bond.distinctCount} 人${bonus}，${status}，激活门槛 ${bond.minimum} 人${next}">
          ${renderBondIcon(bond.id, { tier, showRing: true, progress: !active ? (bond.distinctCount + harmony) / bond.minimum : tier === 1 && second && !byLayer ? progress / second : 1 })}
          <span class="covenant-label">
            <span>${bond.name} <strong>${bond.distinctCount}</strong>${bonus ? `<small aria-label="${bonus}"> +${harmony}</small>` : ""}</span>
          </span>
        </li>`;
      }).join("")}</ul>` : '<span class="strip-empty">暂无盟约成员</span>'}
    </div>`;
}

function renderUnitStrip(label, zone, units) {
  return `
    <div class="bench-section">
      <div class="field-label"><span>${label}${zone === "bench" ? ' <span class="bench-hint">（远见、奇迹和投资人可激活）</span>' : ""}</span></div>
      <div class="unit-pill-list" data-drop-zone="${zone}">
        ${units.length ? units.map((unit) => `
          <div class="unit-chip-wrap" data-drag-uid="${escapeHtml(unit.uid)}" data-drop-zone="${zone}">
            <button type="button" class="unit-chip ${uiState.selectedUid === unit.uid ? "is-selected" : ""}"
              data-action="select-unit" data-uid="${escapeHtml(unit.uid)}">
              <img src="${escapeHtml(sandboxAvatar(unit.opId, unit.avatar))}" alt="" loading="lazy" draggable="false" onerror="this.style.display='none'" />
              <span>${escapeHtml(unit.displayName)}（${unit.qualityLabel}${unit.traitDisabled ? "·停" : ""}）</span>
            </button>
            <button type="button" class="chip-remove" data-action="remove-unit" data-uid="${escapeHtml(unit.uid)}"
              aria-label="移除${escapeHtml(unit.displayName)}" title="移除${escapeHtml(unit.displayName)}">×</button>
          </div>`).join("") : '<span class="strip-empty">拖入干员</span>'}
      </div>
    </div>`;
}

function openBattlefieldPicker(dialog) {
  dialog.querySelector(".battlefield-gallery").innerHTML = BATTLEFIELD_MAPS.map((map) => `
    <button type="button" class="battlefield-choice" data-action="pick-battlefield" data-map-id="${map.id}"
      aria-pressed="${map.id === getBattlefieldMap(appState.mapId)?.baseId}">
      <img src="./assets/battlefields/${map.preview}.webp" alt="" draggable="false">
      <span>${map.name}</span>
    </button>
  `).join("");
  dialog.querySelector(".battlefield-dialog-footer").innerHTML = `
    <button type="button" class="btn btn-sm" data-action="pick-battlefield" data-map-id=""
      aria-pressed="${!appState.mapId}">自定义棋盘</button>
  `;
  dialog.scrollTop = 0;
  dialog.showModal();
}

function renderBattlefieldTerrain(terrain) {
  if (terrain.elevated) return `<span class="high-tile" aria-hidden="true">${terrain.label}</span>`;
  if (terrain.mark) return `<span class="terrain-mark" aria-hidden="true">${terrain.mark}</span>`;
  return "";
}

function renderBattlefieldDevices(map) {
  return [...map.devices].map((tile) => {
    const terrain = BATTLEFIELD_TERRAIN[tile];
    if (!terrain.label) return '<div class="battlefield-device-slot" aria-hidden="true"></div>';
    return `<div class="battlefield-device-slot" role="img" aria-label="${terrain.label}" title="${terrain.label}">
      ${renderBattlefieldTerrain(terrain)}
    </div>`;
  }).join("");
}

function renderBoardAndLineupCard(sim, currentPreset) {
  const cols = sim.boardCols;
  const rows = sim.boardRows;
  const disabledSet = new Set(appState.disabledCells || []);
  const map = getBattlefieldMap(appState.mapId);
  const { targets, sources } = computeCellHighlights(sim, uiState.selectedUid);

  const cellMap = new Map();
  for (const u of sim.fieldUnits) {
    if (u.hasPos) cellMap.set(`${u.x},${u.y}`, u);
  }
  const unplacedBoardUnits = sim.units.filter((u) => u.zone === "board" && !u.hasPos);
  const isOverPop = sim.fieldUnits.length > sim.maxPopulation;
  let validCellCount = 0;

  const gridCellsHtml = [];
  for (let y = 0; y < rows; y++) {
    for (let x = 0; x < cols; x++) {
      const key = `${x},${y}`;
      const isDisabled = disabledSet.has(key);
      if (!isDisabled) validCellCount += 1;
      const terrain = map && BATTLEFIELD_TERRAIN[map.tiles[y][x]];
      const terrainClass = terrain ? ` terrain-${terrain.kind}` : "";
      const terrainLabel = terrain ? `${terrain.label}，` : "";
      const terrainTitle = terrain ? `title="${terrain.label} · ${isDisabled ? "不可部署" : "可部署"}"` : "";
      const coordinate = map ? "" : `<span class="cell-coord">${x + 1},${y + 1}</span>`;
      const unit = cellMap.get(key);
      const isSel = unit && unit.uid === uiState.selectedUid;
      const isTargetHl = targets.has(key);
      const isSourceHl = sources.has(key);

      if (isDisabled) {
        if (terrain) {
          gridCellsHtml.push(terrain.kind === "void"
            ? '<div class="board-cell terrain-void" aria-hidden="true"></div>'
            : `<div class="board-cell${terrainClass} is-disabled-cell" role="img"
                aria-label="(${x + 1}, ${y + 1}) ${terrainLabel}不可部署" ${terrainTitle}></div>`);
        } else {
          gridCellsHtml.push(`
            <div class="board-cell is-disabled-cell" data-action="cell-click" data-x="${x}" data-y="${y}">
              ${coordinate}
              <span>${ICONS.block}</span>
              <span class="cell-empty-label">禁用地形</span>
              <button type="button" class="cell-hit" aria-label="(${x + 1}, ${y + 1}) 禁用地形" ${uiState.terrainEditMode ? "" : "disabled"}></button>
            </div>
          `);
        }
        continue;
      }

      if (!unit) {
        gridCellsHtml.push(`
          <div class="board-cell${terrainClass} ${isTargetHl ? "is-target-highlight" : ""}"
            data-action="cell-click" data-x="${x}" data-y="${y}"
            data-drop-cell="true" ${terrainTitle}>
            ${coordinate}
            ${terrain ? renderBattlefieldTerrain(terrain) : '<span class="cell-empty-label">空位</span>'}
            <button type="button" class="cell-hit"
              aria-label="(${x + 1}, ${y + 1}) ${terrainLabel}空位"></button>
          </div>
        `);
        continue;
      }

      const isStratTarget = appState.strategyTargetUid === unit.uid && sim.strategy?.stackMeta?.needsTarget;
      const bondNames = [...unit.bonds]
        .map((bid) => {
          const bName = getBond(bid)?.name || bid;
          return unit.isoBonds.has(bid) ? `${bName}·同` : bName;
        })
        .join(" / ");

      gridCellsHtml.push(`
        <div class="board-cell${terrainClass} is-occupied ${isSel ? "is-selected" : ""} ${
          !isSel && isTargetHl ? "is-target-highlight" : ""
        } ${!isSel && isSourceHl ? "is-source-highlight" : ""}"
          data-drag-uid="${escapeHtml(unit.uid)}" data-drop-cell="true"
          data-action="cell-click" data-x="${x}" data-y="${y}" data-uid="${escapeHtml(unit.uid)}" ${terrainTitle}>
          ${coordinate}
          ${terrain?.elevated ? renderBattlefieldTerrain(terrain) : ""}
          <button type="button" class="cell-hit" aria-pressed="${Boolean(isSel)}"
            aria-label="(${x + 1}, ${y + 1}) ${terrainLabel}${escapeHtml(unit.displayName)}"></button>
          <button type="button" class="facing-badge" draggable="false" data-action="rotate-unit" data-uid="${escapeHtml(unit.uid)}"
            title="当前朝${DIRECTIONS[unit.facing].label}（点击顺时针旋转朝向）" aria-label="旋转朝向">
            ${ICONS[unit.facing]}
          </button>
          <div class="avatar-wrap ${unit.battleQuality === "elite" ? "is-elite" : ""}">
            <span class="avatar-fallback" aria-hidden="true">${escapeHtml(unit.opName.slice(0, 1))}</span>
            <img class="avatar-img" src="${escapeHtml(sandboxAvatar(unit.opId, unit.avatar))}" alt="" loading="lazy" draggable="false"
              onerror="this.style.display='none'" />
            ${unit.traitDisabled ? `<span class="status-tag-top">停特</span>` : isStratTarget ? `<span class="status-tag-top is-strategy">策略</span>` : ""}
            ${unit.isoBonds.size > 0 ? `<span class="status-tag-iso">同构</span>` : ""}
            <span class="quality-pill ${unit.battleQuality === "elite" ? "is-elite" : ""}">${
              unit.battleQuality === "elite" ? "精" : "普"
            }</span>
          </div>
          <div class="cell-unit-name">${escapeHtml(unit.displayName)}</div>
          <div class="cell-unit-sub" title="${escapeHtml(bondNames)}">${escapeHtml(bondNames || "无盟约")}</div>
        </div>
      `);
    }
  }

  const fieldCount = sim.fieldUnits.length;
  const benchCount = sim.benchUnits.length;
  const poolCount = fieldCount + benchCount;
  const maxFieldSlots = Math.min(validCellCount, sim.maxPopulation);
  const targetCount = Math.min(maxFieldSlots, poolCount);
  const extraCount = Math.max(0, poolCount - targetCount);
  const rosterExceeds = extraCount > MAX_ROSTER_EXTRA_UNITS;
  const rosterNoBench = benchCount === 0 && !isOverPop;
  const rosterBtnLabel = uiState.optPending
    ? "正在优选阵容…"
    : rosterExceeds
    ? `含整备区优选（超上限 ${poolCount}/${targetCount + MAX_ROSTER_EXTRA_UNITS}）`
    : benchCount > 0 || isOverPop
    ? `含整备区优选（${poolCount} 选 ${targetCount}）`
    : "含整备区优选阵容";

  return `
    <section class="surface-card board-card">
      <div class="card-header board-header">
        <div class="board-heading">
          <h2 class="card-title">阵容棋盘</h2>
          <div class="board-preset-actions">
            <button type="button" class="btn btn-sm btn-soft" id="save-lineup" data-action="save-lineup"
              aria-haspopup="dialog" aria-controls="preset-dialog">保存阵容</button>
            ${currentPreset?.id.startsWith("user-") ? `
              <button type="button" class="btn btn-sm btn-danger-soft" id="delete-preset" data-action="delete-preset"
                aria-haspopup="dialog" aria-controls="preset-dialog">删除预设</button>
            ` : ""}
          </div>
        </div>
        <p class="card-subtitle">从目录拖动干员头像到空格可直接部署。点击棋盘上的干员查看配置。</p>
      </div>

      ${
        sim.warnings.length
          ? `<div class="warn-banner">${sim.warnings.map((w) => escapeHtml(w)).join("；")}</div>`
          : ""
      }

      ${renderActiveCovenants(sim)}
      <div class="board-well">
        <div class="board-toolbar">
          <div class="board-map-controls">
            <button type="button" class="btn btn-sm" id="battlefield-map" data-action="open-battlefield-picker"
              aria-haspopup="dialog" aria-controls="battlefield-dialog">地图选择</button>
            ${map ? `<button type="button" class="btn btn-sm ${map.mirrored ? "btn-mint-soft" : ""}" data-action="mirror-map" aria-pressed="${map.mirrored}" title="左右翻转战场和阵容">左右镜像</button>` : ""}
            <span class="map-current">${map?.name || "自定义棋盘"}</span>
            ${map ? "" : `<div class="board-size-controls">
              ${renderStepper("inp-board-cols", "boardCols", cols, 2, 8, "棋盘列数", true)}
              <span aria-hidden="true">×</span>
              ${renderStepper("inp-board-rows", "boardRows", rows, 2, 8, "棋盘行数", true)}
            </div>`}
          </div>

          <div style="display:flex;flex-wrap:wrap;gap:0.4rem;">
            ${map ? "" : `<button type="button" class="btn btn-sm ${uiState.terrainEditMode ? "btn-danger-soft" : ""}"
              data-action="toggle-terrain-mode">
              ${ICONS.block}
              <span>${uiState.terrainEditMode ? "完成地形标记" : "标记禁用格"}</span>
            </button>`}
            <button type="button" class="btn btn-sm" data-action="undo-board"
              ${undoStack.length && !uiState.optPending ? "" : "disabled"}
              title="${undoStack.length ? "撤销上一步操作 (Ctrl/⌘+Z)" : "暂无可撤销的操作"}">
              ${ICONS.undo}
              <span>撤销</span>
            </button>
            <button type="button" class="btn btn-sm" data-action="clear-board">清空阵容</button>
          </div>
          <span class="pop-badge ${isOverPop ? "is-over" : ""}">在场 ${sim.fieldUnits.length} / ${sim.maxPopulation} 人</span>
        </div>

        <div class="${map ? "battlefield-frame" : ""}">
          <div class="board-scroll">
            <div class="board-grid${map ? ` is-battlefield${map.cols > 2 && map.tiles.every((row) => "ES-".includes(row[0]) && "ES-".includes(row[map.cols - 1])) ? " has-edge-gates" : ""}${map.mirrored ? " is-mirrored" : ""}` : ""}" style="--board-columns: ${cols}">
              ${map ? renderBattlefieldDevices(map) : ""}
              ${gridCellsHtml.join("")}
            </div>
          </div>
          ${map ? `<ul class="battlefield-legend" aria-label="地形图例">
            <li><i class="terrain-ground"></i>地面</li>
            <li><i class="terrain-high"></i>高台</li>
            <li><i class="terrain-obstacle"></i>不可部署</li>
            <li><i class="terrain-goal"></i>蓝门</li>
            <li><i class="terrain-spawn"></i>红门</li>
          </ul>` : ""}
        </div>

        <p class="board-hint">
          点击格角箭头旋转朝向。绿色标记作用格，琥珀色标记增益来源。
        </p>
        ${renderUnitStrip("整备区", "bench", sim.benchUnits)}
        ${renderUnitStrip("待摆放干员", "board", unplacedBoardUnits)}
      </div>

      <div class="opt-panel">
        <div class="opt-actions">
          <button type="button" class="btn btn-soft btn-block" data-action="optimize-board"
            ${fieldCount === 0 || uiState.optPending ? "disabled" : ""}
            title="仅优化当前已在棋盘上的干员站位、朝向与策略目标">
            ${ICONS.optimize}
            <span>优化场上站位</span>
          </button>
          <button type="button" class="btn btn-primary btn-block" data-action="optimize-roster"
            ${poolCount === 0 || rosterNoBench || uiState.optPending ? "disabled" : ""}
            title="${
              rosterNoBench
                ? "整备区暂无备选干员，可直接优化场上站位"
                : rosterExceeds
                ? `场上与整备区共 ${poolCount} 人，最多支持超出人口上限 ${MAX_ROSTER_EXTRA_UNITS} 名备选`
                : `从场上与整备区共 ${poolCount} 人中选出最优 ${targetCount} 人上场并优化站位（不含待摆放干员）`
            }">
            ${ICONS.optimize}
            <span>${escapeHtml(rosterBtnLabel)}</span>
          </button>
        </div>
        ${uiState.optMessage ? `<div class="opt-feedback${uiState.optTone === "warn" ? " is-warn" : ""}">${escapeHtml(uiState.optMessage)}</div>` : ""}
      </div>

    </section>
  `;
}

function renderUnitInspector(sim) {
  const rawUnit = appState.units.find((u) => u.uid === uiState.selectedUid);
  const simUnit = sim.units.find((u) => u.uid === uiState.selectedUid);
  if (!rawUnit || !simUnit) return '<p class="inspector-empty">选择一名干员查看配置。</p>';

  const op = getOperator(rawUnit.opId);

  const curState = op.states[rawUnit.quality === "initial" ? "initial" : "elite"];
  const traitTexts = [...new Set(curState.traits.map((t) => t.text).filter(Boolean))];
  const convertibleBonds = GAME_DATA.bonds.filter((b) => BOND_GRANT_EQUIPS.has(b.id));
  const hasGrowthSaleTrait = simUnit.salePriceMeta.isGrowthTrait ||
    curState.traits.some((t) => t.effectType === "SERVER_SELF_SELL_PRICE_DELTA") ||
    rawUnit.salePrice != null;

  return `
    <div class="inspector-panel">
      <div class="inspector-top">
        <div class="inspector-identity">
          <div class="avatar-wrap ${simUnit.battleQuality === "elite" ? "is-elite" : ""}">
            <img class="avatar-img" src="${escapeHtml(sandboxAvatar(simUnit.opId, simUnit.avatar))}" alt="" onerror="this.style.display='none'" />
          </div>
          <div>
            <div style="font-size:0.96875rem;font-weight:800;color:var(--ink-primary);">
              ${escapeHtml(simUnit.displayName)}
              ${renderDbReference("op", op.id, op.name, simUnit.battleQuality === "elite" ? "elite" : "normal")}
              <span style="font-size:0.78125rem;font-weight:600;color:var(--ink-secondary);margin-left:0.35rem;">
                ${op.tier}阶 · 售价 ${simUnit.salePrice} · 装备栏 ${curState.slots} 格 ${
                  simUnit.hasPos ? `· 坐标 (${simUnit.x + 1}, ${simUnit.y + 1})` : `· ${simUnit.zone === "bench" ? "整备区" : "未摆入网格"}`
                }
              </span>
            </div>
            <div style="font-size:0.78125rem;color:var(--ink-secondary);">
              当前盟约：${
                [...simUnit.bonds]
                  .map((bid) => `${getBond(bid)?.name || bid}${simUnit.isoBonds.has(bid) ? "(同构)" : ""}`)
                  .join("、") || "无"
              }
            </div>
          </div>
        </div>

        <div class="inspector-actions">
          <button type="button" class="btn btn-sm" data-action="duplicate-unit" data-uid="${escapeHtml(rawUnit.uid)}">
            ${ICONS.copy}
            <span>复制干员</span>
          </button>
          <button type="button" class="btn btn-sm btn-danger-soft" data-action="remove-unit" data-uid="${escapeHtml(rawUnit.uid)}">
            ${ICONS.trash}
            <span>移出</span>
          </button>
        </div>
      </div>

      <div class="inspector-controls">
        <div class="field inspector-quality">
          <span class="field-label">干员品质</span>
          <div class="segmented">
            <button type="button" class="${rawUnit.quality === "initial" ? "is-active" : ""}"
              data-action="set-unit-prop" data-uid="${escapeHtml(rawUnit.uid)}" data-prop="quality" data-val="initial">普通（初始）</button>
            <button type="button" class="${rawUnit.quality !== "initial" ? "is-active-amber" : ""}"
              data-action="set-unit-prop" data-uid="${escapeHtml(rawUnit.uid)}" data-prop="quality" data-val="elite">精锐（金色）</button>
          </div>
        </div>

        <div class="field inspector-facing">
          <span class="field-label">站位朝向</span>
          <div class="segmented">
            ${Object.entries(DIRECTIONS)
              .map(
                ([dirKey, info]) => `
                <button type="button" class="${simUnit.facing === dirKey ? "is-active" : ""}"
                  data-action="set-unit-prop" data-uid="${escapeHtml(rawUnit.uid)}" data-prop="facing" data-val="${dirKey}"
                  title="朝${info.label}">
                  ${info.arrow} ${info.label}
                </button>
              `
              )
              .join("")}
          </div>
        </div>

        <div class="field inspector-casts">
          <label class="field-label" for="inp-unit-casts">该干员单回合开技次数</label>
          ${renderNumberField("inp-unit-casts", "unitCasts", rawUnit.customEvents?.casts, 0, 999,
            "该干员单回合开技次数", false,
            appState.capJumpMode ? "留空则自动叠满，填写后按指定次数开技" : `留空沿用阵容（${sim.globalEvents.casts} 次）`)}
        </div>

        ${hasGrowthSaleTrait ? `
        <div class="field inspector-sale-price">
          <label class="field-label" for="inp-unit-sale-price">当前售出价格${
            simUnit.salePriceMeta.isGrowthTrait
              ? `（休整结束 +${simUnit.salePriceMeta.growthDelta}，至多 ${simUnit.salePriceMeta.maxSalePrice}）`
              : ""
          }</label>
          ${renderNumberField("inp-unit-sale-price", "unitSalePrice", rawUnit.salePrice, 0, 999,
            "当前售出价格", false,
            `留空按默认售价（${simUnit.defaultSalePrice}）`)}
        </div>` : ""}

        <div class="field">
          <span class="field-label">特质（停用仍计入盟约人数）</span>
          <div class="segmented">
            <button type="button" class="${!rawUnit.traitDisabled ? "is-active" : ""}"
              data-action="set-unit-prop" data-uid="${escapeHtml(rawUnit.uid)}" data-prop="traitDisabled" data-val="false">启用特质</button>
            <button type="button" class="${rawUnit.traitDisabled ? "is-active-amber" : ""}"
              data-action="set-unit-prop" data-uid="${escapeHtml(rawUnit.uid)}" data-prop="traitDisabled" data-val="true">停用特质</button>
          </div>
        </div>

        <div class="field">
          <span class="field-label">所在区域</span>
          <div class="segmented">
            <button type="button" class="${rawUnit.zone !== "bench" ? "is-active" : ""}"
              data-action="set-unit-zone" data-uid="${escapeHtml(rawUnit.uid)}" data-zone="board">在场棋盘</button>
            <button type="button" class="${rawUnit.zone === "bench" ? "is-active" : ""}"
              data-action="set-unit-zone" data-uid="${escapeHtml(rawUnit.uid)}" data-zone="bench">整备区</button>
          </div>
        </div>
      </div>

      <div style="margin-top:0.75rem;">
        <div class="field-label">
          <span>变形同构 · 选择盟约装备对应信物</span>
          ${
            (rawUnit.equipment || []).length > 0
              ? `<button type="button" class="btn btn-sm" style="padding:0.1rem 0.45rem;font-size:0.72rem;"
                  data-action="clear-unit-equip" data-uid="${escapeHtml(rawUnit.uid)}">清空装备</button>`
              : ""
          }
        </div>
        <div class="iso-chip-grid">
          ${convertibleBonds
            .map((b) => {
              const isNative = simUnit.nativeBonds.has(b.id);
              const isConverted = simUnit.isoBonds.has(b.id);
              return `
                <button type="button"
                  class="iso-chip ${isNative ? "is-native" : isConverted ? "is-converted" : ""}"
                  ${isNative ? "disabled" : ""}
                  data-action="toggle-iso-bond" data-uid="${escapeHtml(rawUnit.uid)}" data-bond="${b.id}">
                  ${escapeHtml(b.name)}${isNative ? "·原生" : isConverted ? "·同构" : ""}
                </button>
              `;
            })
            .join("")}
        </div>
      </div>

      <div style="margin-top:0.65rem;display:flex;flex-wrap:wrap;align-items:center;gap:0.5rem;">
        <span style="font-size:0.75rem;font-weight:600;color:var(--ink-secondary);">叠层辅助装备：</span>
        ${EXTRA_STACK_EQUIPS.map((item) => {
          const equipped = (rawUnit.equipment || []).includes(item.id);
          return `
            <span class="db-ref-pair">
              <button type="button" class="iso-chip ${equipped ? "is-converted" : ""}"
                data-action="toggle-extra-equip" data-uid="${escapeHtml(rawUnit.uid)}" data-equip="${item.id}">
                ${escapeHtml(item.label)}
              </button>
              ${renderDbEquipmentReference(getEquipment(item.id))}
            </span>
          `;
        }).join("")}
      </div>

      <div class="trait-preview-box">
        <strong>卫戍特质（${rawUnit.quality === "initial" ? "普通" : "精锐"}）：</strong>
        ${
          traitTexts.length > 0
            ? traitTexts.map((t) => escapeHtml(t)).join("；")
            : "无自带卫戍特质"
        }
        ${
          simUnit.equipment.length > 0
            ? `<div style="margin-top:0.3rem;color:var(--ink-emerald);font-weight:600;">已装备：${simUnit.equipment
                .map((e) => `<span class="db-ref-pair">${escapeHtml(e.name)} ${renderDbEquipmentReference(e)}</span>`)
                .join(" + ")}</div>`
            : ""
        }
      </div>
    </div>
  `;
}

function matchingOperators() {
  const q = uiState.pickerQuery.trim().toLowerCase();
  const roleFilter = uiState.pickerRole;
  const bondFilter = uiState.pickerBond;

  const filtered = GAME_DATA.operators.filter((op) => {
    if (bondFilter && !op.states.elite.bonds.includes(bondFilter)) return false;
    if (roleFilter === "boosters") {
      if (!op.roles.some((r) => ["special_grant", "special_extra", "cap_mult", "cap_add"].includes(r))) return false;
    } else if (roleFilter === "stackers") {
      if (op.roles.length === 1 && op.roles[0] === "member") return false;
    } else if (roleFilter === "battle") {
      if (!op.roles.some((r) => ["battle_trigger", "special_grant", "special_extra", "cap_mult", "cap_add"].includes(r)))
        return false;
    } else if (roleFilter === "prep") {
      if (!op.roles.some((r) => ["prep_gain", "convert"].includes(r))) return false;
    }

    if (q) {
      const inName = op.name.toLowerCase().includes(q);
      const inAlias = (op.aliases || []).some((a) => a.toLowerCase().includes(q));
      const inBond = op.states.elite.bonds.some((bid) => (getBond(bid)?.name || "").toLowerCase().includes(q));
      return inName || inAlias || inBond;
    }
    return true;
  });

  // Sort: core boosters first, then tier desc
  const roleWeight = (op) => {
    if (op.roles.includes("special_grant") || op.roles.includes("special_extra")) return 0;
    if (op.roles.includes("cap_mult") || op.roles.includes("cap_add")) return 1;
    if (op.roles.includes("battle_trigger")) return 2;
    if (op.roles.includes("prep_gain")) return 3;
    return 4;
  };
  filtered.sort((a, b) => roleWeight(a) - roleWeight(b) || b.tier - a.tier);

  return filtered;
}

function renderCatalogCards(filtered) {
  if (!filtered.length) return '<p class="catalog-empty">没有匹配的干员</p>';
  return filtered.map((op) => {
    const bondText = op.states.elite.bonds.map((bid) => getBond(bid)?.name || bid).join(" · ");
    return `
      <button type="button" class="op-card-btn"
        data-action="add-operator" data-op="${op.id}" data-drag-op="${op.id}"
        title="加入整备区：${escapeHtml(op.name)}">
        <span class="catalog-avatar">
          <span class="avatar-fallback" aria-hidden="true">${escapeHtml(op.name.slice(0, 1))}</span>
          <img src="${escapeHtml(sandboxAvatar(op.id))}" alt="" loading="lazy" draggable="false" onerror="this.style.display='none'" />
        </span>
        <div class="op-card-info">
          <div class="op-card-name">${escapeHtml(op.name)} <span class="op-tier">${op.tier}阶</span></div>
          <div class="op-card-bonds">${escapeHtml(bondText || "无原生盟约")}</div>
        </div>
      </button>`;
  }).join("");
}

function renderOperatorPicker() {
  const filtered = matchingOperators();

  return `
    <section class="surface-card picker-panel" aria-labelledby="picker-title">
      <div class="section-bar picker-heading">
        <h2 class="section-title" id="picker-title">干员目录</h2>
        <span id="picker-count" class="picker-count">${filtered.length} 名干员</span>
      </div>
      <div class="picker-fields">
        ${renderSearchField("inp-op-search", "搜索干员名或简称", uiState.pickerQuery)}
        ${renderCustomSelect("sel-picker-bond", "按盟约筛选干员", uiState.pickerBond, [
          ["", "全部盟约"], ...GAME_DATA.bonds.map((b) => [b.id, b.name]),
        ], { search: true, change: "pickerBond" })}
      </div>
      <div class="picker-filters">
        ${[
          ["all", "全部干员"],
          ["stackers", "叠层与增幅"],
          ["boosters", "叠层增幅"],
          ["battle", "战斗叠层"],
          ["prep", "休整与招募"],
        ].map(([key, label]) => `
          <button type="button" class="filter-tab ${uiState.pickerRole === key ? "is-active" : ""}"
            aria-pressed="${uiState.pickerRole === key}" data-action="set-picker-role" data-role="${key}">${label}</button>`
        ).join("")}
      </div>
      <div class="op-catalog-grid" id="operator-catalog">
        ${renderCatalogCards(filtered)}
      </div>
    </section>
  `;
}

function updatePickerSearch(field, composing) {
  uiState.pickerQuery = field.value;
  field.closest(".search-field").querySelector("[data-clear-search]").hidden = !field.value;
  if (composing) return;
  const filtered = matchingOperators();
  const catalog = document.getElementById("operator-catalog");
  catalog.innerHTML = renderCatalogCards(filtered);
  catalog.scrollTop = 0;
  document.getElementById("picker-count").textContent = `${filtered.length} 名干员`;
}

function renderBondOverview(bondSummaries) {
  const gainingBonds = bondSummaries.filter((summary) => summary.totalGain > 0);
  if (!gainingBonds.length) {
    return '<div class="empty-ledger bond-overview">本回合暂无新增叠层。</div>';
  }
  return `
    <ul class="bond-overview" aria-label="本回合新增叠层的盟约">
      ${gainingBonds.map((summary) => `
        <li>
          <button type="button" class="bond-overview-row" data-action="pick-target-bond"
            data-bond="${summary.bondId}">
            ${renderBondIcon(summary.bondId, { size: 26, active: true, showRing: true })}
            <span>${escapeHtml(summary.name)}</span>
            <strong class="bond-overview-gain">+${summary.totalGain} 层</strong>
          </button>
        </li>
      `).join("")}
    </ul>
  `;
}

function renderStackSegments({ initial, prepGain, battleGain }) {
  return `
    ${prepGain > 0 ? `<span class="bar-seg-prep" style="flex-grow:${prepGain}"></span>` : ""}
    ${battleGain > 0 ? `<span class="bar-seg-battle" style="flex-grow:${battleGain}"></span>` : ""}
    ${initial > 0 ? `<span class="bar-seg-initial" style="flex-grow:${initial}"></span>` : ""}`;
}

function describeStacks({ initial, battleGain, prepGain, cumulative }) {
  return `已有 ${initial} 层，战斗 +${battleGain}，休整 +${prepGain}，合计 ${cumulative} 层`;
}

function renderStackChart(bondSummaries, targetBondId) {
  const multiRound = uiState.chartMultiRound;
  const points = multiRound ? simulateTimeline(appState) : [];
  const maxBarTotal = Math.max(1, ...(multiRound ? points : bondSummaries).map((item) => item.cumulative));
  return `
    <section class="chart-section" aria-labelledby="stack-chart-title">
      <div class="section-bar chart-header">
        <div class="chart-heading">
          <h3 class="section-title" id="stack-chart-title">${multiRound ? "逐回合层数变化" : "本回合盟约层数"}</h3>
          <button type="button" id="stack-chart-mode" class="btn btn-sm chart-mode" data-action="toggle-chart-mode">
            ${multiRound ? "切换单回合视图" : "展开多回合成长"}
          </button>
        </div>
        <div class="chart-legend">
          <span><i class="legend-swatch bar-seg-initial"></i>已有</span>
          <span><i class="legend-swatch bar-seg-battle"></i>战斗</span>
          <span><i class="legend-swatch bar-seg-prep"></i>休整</span>
        </div>
      </div>
      <div class="chart-well">
        ${multiRound ? `
          <div class="bars-track">
            ${points.map((point) => {
              const height = Math.max(6, Math.round(point.cumulative / maxBarTotal * 76));
              const label = `第 ${point.round} 回合：${describeStacks(point)}`;
              return `
                <button type="button" id="chart-round-${point.round}" class="bar-col ${point.isCurrent ? "is-current" : ""}"
                  data-action="jump-round" data-round="${point.round}"
                  title="${label}" aria-label="${label}" ${point.isCurrent ? 'aria-current="true"' : ""}>
                  <span class="bar-val-top">${point.cumulative}</span>
                  <span class="bar-stack" style="height:${height}px;">${renderStackSegments(point)}</span>
                  <span class="bar-round-lbl">${point.round}</span>
                </button>`;
            }).join("")}
          </div>
          <p class="chart-note">从当前回合起推演，固定层数逐回合保留。</p>`
          : bondSummaries.length ? `
            <div class="covenant-chart">
              ${bondSummaries.map((summary) => {
                const selected = summary.bondId === targetBondId;
                const label = escapeHtml(`${summary.name}：${describeStacks(summary)}`);
                return `
                  <button type="button" id="chart-bond-${summary.bondId}" class="covenant-chart-row"
                    data-action="pick-target-bond" data-bond="${summary.bondId}" aria-pressed="${selected}"
                    title="${label}" aria-label="${label}">
                    <span class="covenant-chart-name">${escapeHtml(summary.name)}</span>
                    <span class="covenant-chart-track">
                      <span class="covenant-chart-stack" style="width:${summary.cumulative / maxBarTotal * 100}%;">
                        ${renderStackSegments(summary)}
                      </span>
                    </span>
                    <span class="covenant-chart-total">${summary.cumulative}</span>
                  </button>`;
              }).join("")}
            </div>`
            : '<p class="chart-note">本回合暂无已激活或新增层数的盟约。</p>'}
      </div>
    </section>`;
}

function renderSingleBondSummary(sim, targetBondId, bondSummaries) {
  const targetSummary = sim.summaryByBond[targetBondId];
  const chartBonds = bondSummaries.filter((summary) => summary.active || summary.totalGain > 0);
  const pillBonds = chartBonds.includes(targetSummary) ? chartBonds : [targetSummary, ...chartBonds];

  return `
      <div class="hero-number-row">
        <span class="hero-plus-num ${!targetSummary.active && targetSummary.totalGain === 0 ? "is-inactive" : ""}">
          +${targetSummary.totalGain}
        </span>
        <span class="hero-unit">层</span>
      </div>

      <div class="activation-line ${!targetSummary.active ? "is-warn" : ""}">
        <span>
          「${escapeHtml(targetSummary.name)}」${targetSummary.active ? "已激活" : "未激活"} ·
          ${targetSummary.activationCount}/${targetSummary.minimum} 人
          ${targetSummary.hasIsoContributor ? "（含变形同构转职）" : ""}
        </span>
        ${renderDbReference("bond", targetBondId, targetSummary.name)}
        ${
          !targetSummary.active
            ? `<button type="button" class="btn btn-sm btn-soft" data-action="force-activate-bonds">强制全部激活</button>`
            : sim.maxRequiredCasts > 0
            ? `<span style="font-size:0.78125rem;color:var(--ink-emerald);">叠满技能特质需开技 ${sim.maxRequiredCasts} 次</span>`
            : ""
        }
      </div>

      <div class="stat-trio">
        <div class="stat-cell">
          <div class="stat-label">战斗叠层${targetSummary.battleTemp > 0 ? ` (含临时${targetSummary.battleTemp})` : ""}</div>
          <div class="stat-val">+${targetSummary.battleGain}</div>
        </div>
        <div class="stat-cell">
          <div class="stat-label">休整叠层</div>
          <div class="stat-val">+${targetSummary.prepGain}</div>
        </div>
        <div class="stat-cell">
          <div class="stat-label">本回合结束累计</div>
          <div class="stat-val">${targetSummary.cumulative}</div>
        </div>
      </div>

      <div class="bond-pills-row" role="group" aria-label="激活与产出盟约切换">
        ${pillBonds.map((summary) => `
          <button type="button" class="bond-pill ${summary.bondId === targetBondId ? "is-selected" : ""}"
            aria-pressed="${summary.bondId === targetBondId}" data-action="pick-target-bond" data-bond="${summary.bondId}">
            ${escapeHtml(summary.name)} +${summary.totalGain}${summary.hasIsoContributor ? ` <span class="iso-dot">· 同构</span>` : ""}
          </button>`).join("")}
      </div>
  `;
}

function renderSingleBondDetails(sim, targetBondId, bondSummaries, breakdownRows) {
  const targetSummary = sim.summaryByBond[targetBondId];
  const chartBonds = bondSummaries.filter((summary) => summary.active || summary.totalGain > 0);

  return `
      ${renderStackChart(chartBonds, targetBondId)}

      <div class="ledger-section">
        <div class="section-bar">
          <h3 class="section-title">本回合明细</h3>
          <div style="display:flex;align-items:center;gap:0.5rem;">
            <span style="font-size:0.78125rem;color:var(--ink-secondary);font-weight:600;">
              ${appState.capJumpMode ? "默认满足全部叠层条件" : `阵容默认开技 ${sim.globalEvents.casts} 次`}
            </span>
            <button type="button" class="btn btn-sm" style="padding:0.15rem 0.45rem;font-size:0.72rem;"
              data-action="toggle-amiya-merge">
              ${uiState.mergeAmiyaRows ? "拆分阿米娅明细" : "合并阿米娅明细"}
            </button>
          </div>
        </div>

        ${
          breakdownRows.length > 0
            ? `
            <div class="ledger-list">
              ${breakdownRows
                .map((row) => {
                  const targetDiff =
                    row.receiverName && row.receiverName !== row.actorName ? ` → ${row.receiverName}` : "";
                  return `
                    <div class="ledger-item">
                      <div class="ledger-main">
                        <div class="ledger-title">
                          ${escapeHtml(row.actorName)}（${escapeHtml(row.actorQuality)}） · ${escapeHtml(
                            row.stageLabel + targetDiff
                          )}
                        </div>
                        <div class="ledger-formula">${escapeHtml(row.formulaText)}</div>
                      </div>
                      <div class="ledger-gain ${row.phase === "prep" ? "is-prep" : ""}">
                        +${row.totalGain}
                      </div>
                    </div>
                  `;
                })
                .join("")}
            </div>
          `
            : `
            <div class="empty-ledger">
              ${
                !targetSummary.active
                  ? `上阵 ${targetSummary.minimum} 名不同的「${escapeHtml(targetSummary.name)}」干员即可激活盟约，也可通过变形同构补足。`
                  : `本回合尚未获得「${escapeHtml(targetSummary.name)}」叠层，可检查干员的朝向与触发次数。`
              }
            </div>
          `
        }
      </div>
  `;
}

function rankBondSummaries(sim) {
  return STACKABLE_BONDS.map(({ id }) => sim.summaryByBond[id])
    .sort((a, b) => b.totalGain - a.totalGain || Number(b.active) - Number(a.active));
}

function buildResultCardContext(sim, bondSummaries) {
  const { targetBond } = appState;
  const { showAllBonds } = uiState;
  const bondOptions = [["all", "全部"], ...bondSummaries.map((summary) => {
    const tag = summary.totalGain > 0 ? ` · +${summary.totalGain}` : summary.active ? " · 已激活" : "";
    return [summary.bondId, summary.name + tag];
  })];
  const breakdownRows = showAllBonds ? [] : getBondLedgerBreakdown(sim, targetBond, uiState.mergeAmiyaRows);
  const primaryReceiver = showAllBonds ? "" : (
    breakdownRows.find((row) => !row.isAmiyaExtra)?.receiverName ||
    sim.fieldUnits.find((unit) => unit.bonds.has(targetBond))?.displayName ||
    sim.strategy?.name || "自定义阵容"
  );
  return { targetBond, showAllBonds, bondOptions, breakdownRows, primaryReceiver };
}

function renderResultHeader(sim, { targetBond, showAllBonds, bondOptions, primaryReceiver }) {
  return `
      <div class="result-top-row">
        <div>
          <div class="round-context-tag">第 ${sim.round} 回合${primaryReceiver ? ` · ${escapeHtml(primaryReceiver)}` : ""}</div>
          <h2 class="hero-heading">本回合新增</h2>
        </div>

        <div class="bond-selector-box">
          <label class="field-label" for="sel-target-bond" style="margin-bottom:0.25rem;">计算盟约</label>
          ${renderCustomSelect("sel-target-bond", "计算盟约", showAllBonds ? "all" : targetBond,
            bondOptions, { search: true, change: "targetBond" })}
        </div>
      </div>`;
}

function renderResultSummaryCard(sim, bondSummaries, ctx = buildResultCardContext(sim, bondSummaries)) {
  return `
    <section class="surface-card phone-result-summary" aria-label="本回合叠层计算概览">
      ${renderResultHeader(sim, ctx)}
      ${ctx.showAllBonds
        ? renderBondOverview(bondSummaries)
        : renderSingleBondSummary(sim, ctx.targetBond, bondSummaries)}
    </section>
  `;
}

function renderResultDetailsCard(sim, bondSummaries, ctx = buildResultCardContext(sim, bondSummaries)) {
  if (ctx.showAllBonds) return "";
  const targetSummary = sim.summaryByBond[ctx.targetBond];
  return `
    <section class="surface-card phone-result-details" aria-label="本回合叠层计算结果">
      <div class="phone-detail-context">
        <span>第 ${sim.round} 回合 · ${escapeHtml(targetSummary.name)}${ctx.primaryReceiver ? ` · ${escapeHtml(ctx.primaryReceiver)}` : ""}</span>
        <strong>+${targetSummary.totalGain} 层</strong>
      </div>
      ${renderSingleBondDetails(sim, ctx.targetBond, bondSummaries, ctx.breakdownRows)}
    </section>
  `;
}

function renderResultCard(sim, bondSummaries) {
  const ctx = buildResultCardContext(sim, bondSummaries);
  return `
    <section class="surface-card" aria-label="本回合叠层计算结果">
      ${renderResultHeader(sim, ctx)}
      ${ctx.showAllBonds
        ? renderBondOverview(bondSummaries)
        : `${renderSingleBondSummary(sim, ctx.targetBond, bondSummaries)}${renderSingleBondDetails(sim, ctx.targetBond, bondSummaries, ctx.breakdownRows)}`}
    </section>
  `;
}

function selectResultBond(bondId) {
  uiState.showAllBonds = bondId === "all";
  if (!uiState.showAllBonds && appState.targetBond !== bondId) {
    appState.targetBond = bondId;
    uiState.optMessage = "";
    saveState();
  }
  renderApp();
}

export function renderApp(preserveInputDraft = false) {
  const root = document.getElementById("app-interface");
  if (!root) return;

  closeCustomSelect();
  const active = document.activeElement;
  const activeId = active?.id || "";
  const selection = active instanceof HTMLInputElement && active.selectionStart !== null
    ? [active.selectionStart, active.selectionEnd, active.selectionDirection] : null;
  const draft = preserveInputDraft && active?.matches("[data-number]") ? active.value : null;
  const catalogScroll = document.getElementById("operator-catalog")?.scrollTop || 0;
  const boardScroll = root.querySelector(".board-scroll")?.scrollLeft || 0;
  const inspector = root.querySelector(".col-inspector");
  const inspectorScroll = inspector?.dataset.uid === uiState.selectedUid ? inspector.scrollTop : 0;

  let sim = simulateRound(appState);
  let bondSummaries = rankBondSummaries(sim);
  if (uiState.needsDefaultBond) {
    uiState.needsDefaultBond = false;
    const defaultBond = bondSummaries[0].bondId;
    if (appState.targetBond !== defaultBond) {
      appState.targetBond = defaultBond;
      sim = simulateRound(appState);
      bondSummaries = rankBondSummaries(sim);
    }
    saveState({ recordUndo: false });
  }
  const preset = findPreset(uiState.activePresetId);
  const currentPreset = preset && presetMatches(preset, appState) ? preset : null;
  if (uiState.selectedUid && !appState.units.some((u) => u.uid === uiState.selectedUid)) {
    uiState.selectedUid = "";
  }

  const isPhone = phoneView.bind(renderApp);
  const resultCtx = isPhone ? buildResultCardContext(sim, bondSummaries) : null;

  root.innerHTML = `
    ${renderSessionBanner()}
    <main class="app-shell">
      ${renderSimControlsCard(sim, currentPreset)}
      ${isPhone ? renderResultSummaryCard(sim, bondSummaries, resultCtx) : ""}
      ${isPhone ? renderSidebarRewards(sim, appState) : ""}
      ${renderBoardAndLineupCard(sim, currentPreset)}
      <aside class="surface-card col-inspector" aria-labelledby="inspector-title" data-uid="${escapeHtml(uiState.selectedUid)}">
        <div class="card-header"><h2 class="card-title" id="inspector-title">干员配置</h2></div>
        ${renderUnitInspector(sim)}
      </aside>
      ${renderOperatorPicker()}
      <aside class="col-results">
        ${isPhone ? renderResultDetailsCard(sim, bondSummaries, resultCtx) : renderResultCard(sim, bondSummaries)}
        ${renderDesktopResults(sim, appState)}
      </aside>
    </main>
  `;

  phoneView.board(renderApp, moveOrSwapUnit, sim.round);
  mountToolEditor(appState, uiState, saveState, renderApp);
  document.getElementById("operator-catalog").scrollTop = catalogScroll;
  root.querySelector(".board-scroll").scrollLeft = boardScroll;
  root.querySelector(".col-inspector").scrollTop = inspectorScroll;
  const notice = document.getElementById("app-notice");
  const noticeMarkup = renderNotice();
  if (notice.dataset.message !== noticeMarkup) {
    notice.innerHTML = noticeMarkup;
    notice.dataset.message = noticeMarkup;
  }
  const restored = activeId && document.getElementById(activeId);
  if (restored) {
    if (draft !== null) restored.value = draft;
    restored.focus({ preventScroll: true });
    if (selection) restored.setSelectionRange(...selection);
  }
}

function commitNumber(field, rawValue, preserveDraft = false) {
  const key = field.dataset.number;
  const previous = field.hasAttribute("aria-valuenow") ? Number(field.getAttribute("aria-valuenow")) : null;
  const nullableKey = key === "unitCasts" || key === "unitSalePrice";
  const value = nullableKey && String(rawValue).trim() === "" ? null :
    clampInteger(rawValue, Number(field.dataset.min), Number(field.dataset.max), previous);
  const clamped = typeof rawValue === "string" && rawValue.trim() && Number.isFinite(Number(rawValue)) && Number(rawValue) !== value;
  if (value === previous) {
    if (clamped) field.value = String(value);
    return;
  }

  if (key === "unitCasts") {
    const unit = appState.units.find((u) => u.uid === uiState.selectedUid);
    if (unit) {
      if (value === null) delete unit.customEvents.casts;
      else unit.customEvents.casts = value;
    }
  } else if (key === "unitSalePrice") {
    const unit = appState.units.find((u) => u.uid === uiState.selectedUid);
    if (unit) {
      if (value === null) delete unit.salePrice;
      else unit.salePrice = value;
    }
  } else if (key.startsWith("initialStacks-")) {
    appState.initialStacks[key.slice("initialStacks-".length)] = value;
  } else if (["round", "maxPopulation", "boardCols", "boardRows"].includes(key)) appState[key] = value;
  else appState.globalEvents[key] = value;

  uiState.optMessage = "";
  saveState();
  renderApp(preserveDraft && !clamped);
}

function bindBoardDrag(root) {
  let source = null;
  let target = null;
  let pointer = null;
  let suppressClick = false;
  let scrollFrame = 0;

  function highlight(cell) {
    if (target === cell) return;
    if (target) {
      target.classList.remove("is-drag-over", "is-drag-swap");
      delete target.dataset.dragHint;
    }
    target = cell;
    if (!target) return;
    const swap = Boolean(target.dataset.dragUid);
    target.classList.add("is-drag-over");
    target.classList.toggle("is-drag-swap", swap);
    target.dataset.dragHint = swap ? "互换位置" : source.dataset.dragOp ? "部署到此处" : "移至此处";
  }

  function startDrag(cell) {
    source = cell;
    source.classList.add("is-dragging");
    if (source.dataset.dragOp) scrollFrame = window.requestAnimationFrame(scrollTowardBoard);
  }

  function endDrag() {
    source?.classList.remove("is-dragging");
    source = null;
    pointer = null;
    highlight(null);
    window.cancelAnimationFrame(scrollFrame);
    scrollFrame = 0;
  }

  function dropCell(element) {
    const cell = element?.closest?.("[data-drop-cell], [data-drop-zone]");
    if (source?.dataset.dragOp && (!cell?.dataset.dropCell || cell.dataset.dragUid)) return null;
    if (source?.dataset.dropZone && source.dataset.dropZone === cell?.dataset.dropZone) return null;
    return source && source.isConnected && cell && cell !== source ? cell : null;
  }

  function scrollTowardBoard() {
    if (!source?.isConnected || !pointer) return;
    const { x, y } = pointer;
    const edge = 72;
    const offset = Math.max(0, y - (window.innerHeight - edge)) - Math.max(0, edge - y);
    if (offset) {
      window.scrollBy(0, Math.max(-24, Math.min(24, offset / 3)));
      highlight(dropCell(document.elementFromPoint(x, y)));
    }
    scrollFrame = window.requestAnimationFrame(scrollTowardBoard);
  }

  function moveTo(cell) {
    const uid = source?.dataset.dragUid;
    const opId = source?.dataset.dragOp;
    endDrag();
    if (!cell) return;
    if (opId) addOperatorToLineup(opId, { x: Number(cell.dataset.x), y: Number(cell.dataset.y) });
    else if (cell.dataset.dropCell) moveOrSwapUnit(uid, "board", Number(cell.dataset.x), Number(cell.dataset.y));
    else moveOrSwapUnit(uid, cell.dataset.dropZone, null, null, cell.dataset.dragUid);
  }

  root.addEventListener("pointerdown", (event) => {
    if (!event.isPrimary || event.button !== 0) return;
    suppressClick = false;
    if (event.target.closest(".facing-badge, .chip-remove, .db-ref-link") || uiState.terrainEditMode) return;
    const cell = event.target.closest("[data-drag-uid], [data-drag-op]");
    if (phoneView.media?.matches && event.pointerType === "touch" &&
        (cell?.dataset.dragOp || (cell?.dataset.dragUid && !phoneView.drag && !phoneView.moving))) return;
    if (!cell || (cell.dataset.dragOp && event.pointerType === "touch" && !event.target.closest(".catalog-avatar"))) return;
    pointer = { cell, id: event.pointerId, x: event.clientX, y: event.clientY, startX: event.clientX, startY: event.clientY };
  });
  root.addEventListener("click", (event) => {
    if (suppressClick && event.detail > 0) {
      suppressClick = false;
      event.stopImmediatePropagation();
    }
  }, true);
  window.addEventListener("blur", endDrag);

  window.addEventListener("pointermove", (event) => {
    if (pointer?.id !== event.pointerId) return;
    pointer.x = event.clientX;
    pointer.y = event.clientY;
    if (!source && Math.hypot(pointer.x - pointer.startX, pointer.y - pointer.startY) >= 8) {
      startDrag(pointer.cell);
      suppressClick = true;
    }
    if (source) highlight(dropCell(document.elementFromPoint(event.clientX, event.clientY)));
  });
  window.addEventListener("pointerup", (event) => {
    if (pointer?.id === event.pointerId) moveTo(dropCell(document.elementFromPoint(event.clientX, event.clientY)));
  });
  window.addEventListener("pointercancel", (event) => {
    if (pointer?.id === event.pointerId) endDrag();
  });
}

function bindPresetDialog(dialog) {
  const form = dialog.querySelector("form");
  const title = document.getElementById("preset-dialog-title");
  const field = document.getElementById("preset-name-field");
  const nameInput = document.getElementById("preset-name");
  const message = document.getElementById("preset-delete-message");
  const error = document.getElementById("preset-error");
  const cancel = document.getElementById("preset-cancel");
  const submit = document.getElementById("preset-submit");
  let deleting = null;

  cancel.addEventListener("click", () => dialog.close());
  dialog.addEventListener("click", (event) => {
    if (event.target === dialog) dialog.close();
  });
  dialog.addEventListener("close", () => {
    const trigger = deleting && document.getElementById("delete-preset");
    (trigger || document.getElementById("save-lineup")).focus({ preventScroll: true });
  });
  nameInput.addEventListener("input", () => {
    error.textContent = "";
    nameInput.removeAttribute("aria-invalid");
  });

  function rejectName(text) {
    error.textContent = text;
    nameInput.setAttribute("aria-invalid", "true");
    nameInput.focus();
  }

  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    const name = nameInput.value.trim();
    if (!deleting && !name) {
      rejectName("请输入阵容预设名。");
      return;
    }
    try {
      const storage = window.localStorage;
      const presets = desktop ? savedPresets : readSavedPresets(storage);
      submit.disabled = true;
      if (deleting) {
        const remaining = presets.filter(({ id }) => id !== deleting.id);
        if (desktop) savedPresets = normalizePresets(await desktop.deletePreset(deleting.id), normalizeState);
        else {
          writeSavedPresets(storage, remaining);
          savedPresets = remaining;
        }
        uiState.activePresetId = "";
        uiState.toast = `已删除预设「${deleting.name}」。`;
      } else {
        if (presets.some((preset) => preset.name === name)) {
          rejectName("已有同名预设，请换一个名称。");
          return;
        }
        const id = `user-${crypto.getRandomValues(new Uint32Array(4)).join("-")}`;
        const preset = { id, name, state: normalizeState(appState) };
        const updated = [preset, ...presets];
        if (desktop) savedPresets = normalizePresets(await desktop.savePreset(preset), normalizeState);
        else {
          writeSavedPresets(storage, updated);
          savedPresets = updated;
        }
        uiState.activePresetId = id;
        uiState.toast = `已保存预设「${name}」。`;
      }
    } catch (_) {
      error.textContent = deleting ? "无法删除预设，请重试。" : "无法写入浏览器存储，请重试。";
      return;
    } finally {
      submit.disabled = false;
    }
    saveState();
    dialog.close();
    renderApp();
  });

  return (preset = null) => {
    deleting = preset;
    title.textContent = deleting ? "删除预设" : "保存阵容";
    field.hidden = Boolean(deleting);
    nameInput.value = "";
    nameInput.removeAttribute("aria-invalid");
    message.hidden = !deleting;
    message.textContent = deleting ? `确认删除「${preset.name}」？棋盘上的阵容会保留。` : "";
    error.textContent = "";
    submit.textContent = deleting ? "确认删除" : "确认保存";
    submit.classList.toggle("btn-danger-soft", Boolean(deleting));
    submit.classList.toggle("btn-primary", !deleting);
    dialog.showModal();
    (deleting ? cancel : nameInput).focus();
  };
}



function bindEvents() {
  const root = document.getElementById("app");
  if (!root) return;
  const battlefieldDialog = document.getElementById("battlefield-dialog");
  const presetDialog = document.getElementById("preset-dialog");
  const openPresetDialog = bindPresetDialog(presetDialog);

  bindBoardDrag(root);
  bindCustomSelects(root, (key, value) => {
    if (key === "targetBond") {
      selectResultBond(value);
      return;
    }
    if (key === "pickerBond") {
      uiState.pickerBond = value;
      renderApp();
      document.getElementById("operator-catalog").scrollTop = 0;
      return;
    }
    if (key === "includePrep") appState.globalEvents[key] = value === "true";
    else if (Object.prototype.hasOwnProperty.call(appState.rules, key)) appState.rules[key] = value;
    else if (key === "capJumpMode") appState[key] = value === "true";
    else appState[key] = value;
    uiState.optMessage = "";
    saveState();
    renderApp();
  });

  root.addEventListener("input", (event) => {
    const field = event.target;
    if (field.id === "inp-op-search") updatePickerSearch(field, event.isComposing);
    if (field.matches("[data-number]") && !event.isComposing) commitNumber(field, field.value, true);
  });
  root.addEventListener("compositionend", (event) => {
    const field = event.target;
    if (field.id === "inp-op-search") updatePickerSearch(field, false);
    if (field.matches("[data-number]")) commitNumber(field, field.value, true);
  });
  root.addEventListener("focusout", (event) => {
    if (event.target.matches("[data-number]")) event.target.value = event.target.defaultValue;
  });

  root.addEventListener("click", (e) => {
    const reference = e.target.closest("[data-db-ref]");
    if (reference) {
      void openDbReference(reference);
      return;
    }
    if (e.target === battlefieldDialog) battlefieldDialog.close();
    if (e.target.closest("[data-clear-search]")) {
      const field = document.getElementById("inp-op-search");
      field.value = "";
      field.focus();
      updatePickerSearch(field, false);
      return;
    }
    const actionEl = e.target.closest("[data-action]");
    if (!actionEl) return;
    const action = actionEl.getAttribute("data-action");


    if (action === "save-lineup") {
      openPresetDialog();
      return;
    }
    if (action === "delete-preset") {
      const preset = savedPresets.find(({ id }) => id === uiState.activePresetId);
      if (preset && presetMatches(preset, appState)) openPresetDialog(preset);
      return;
    }
    if (action === "open-battlefield-picker") {
      openBattlefieldPicker(battlefieldDialog);
      return;
    }
    if (action === "close-battlefield-picker") {
      battlefieldDialog.close();
      return;
    }
    if (action === "mirror-map") {
      mirrorBattlefield(appState);
      resetBoardSelection(uiState.selectedUid);
      saveState();
      renderApp();
      return;
    }
    if (action === "pick-battlefield") {
      battlefieldDialog.close();
      const id = actionEl.dataset.mapId;
      if (id !== appState.mapId) {
        appState.mapId = id;
        appState.disabledCells = [];
        if (!id) {
          appState.boardCols = 3;
          appState.boardRows = 3;
        }
        resetBoardSelection(uiState.selectedUid);
        saveState();
        renderApp();
        root.querySelector(".board-scroll").scrollLeft = 0;
      }
      document.getElementById("battlefield-map").focus({ preventScroll: true });
      return;
    }

    if (action === "load-preset") {
      if (phoneView.panel) phoneView.close();
      const preset = findPreset(actionEl.dataset.preset);
      if (preset) {
        appState = normalizeState(preset.state);
        resetBoardSelection(appState.units[3]?.uid || appState.units[0]?.uid || "");
        uiState.activePresetId = preset.id;
        uiState.showAllBonds = false;
        uiState.needsDefaultBond = true;
        uiState.toast = `已载入「${preset.name}」。`;
        saveState();
        renderApp();
      }
      return;
    }

    if (action === "rotate-unit") {
      e.stopPropagation();
      const uid = actionEl.getAttribute("data-uid");
      const u = appState.units.find((x) => x.uid === uid);
      if (u) {
        u.facing = CLOCKWISE_NEXT[u.facing] || "right";
        uiState.selectedUid = uid;
        uiState.optMessage = "";
        saveState();
        renderApp();
      }
      return;
    }

    if (action === "undo-board") {
      undoLastChange();
      return;
    }

    if (action === "new-empty-board" || action === "clear-board") {
      appState.units = [];
      if (action === "new-empty-board") {
        appState.capJumpMode = true;
        appState.mapId = "";
        appState.boardCols = 3;
        appState.boardRows = 3;
        appState.disabledCells = [];
        appState.initialStacks = {};
        const { casts, includePrep, includeNextPrepConvert } = appState.globalEvents;
        appState.globalEvents = { casts, includePrep, includeNextPrepConvert };
      }
      resetBoardSelection();
      uiState.activePresetId = "";
      uiState.toast = action === "new-empty-board" ? "已新建空白棋盘。" : "已清空阵容。";
      saveState();
      renderApp();
      return;
    }

    if (action === "step-number") {
      const field = document.getElementById(actionEl.dataset.field);
      commitNumber(field, Number(field.getAttribute("aria-valuenow")) + Number(actionEl.dataset.delta));
      return;
    }

    if (action === "toggle-disclosure") {
      const disclosure = actionEl.closest("[data-disclosure]");
      const key = `${disclosure.dataset.disclosure}Open`;
      const panel = document.getElementById(actionEl.getAttribute("aria-controls"));
      const body = panel.querySelector(".disclosure-body");
      actionEl.setAttribute("aria-expanded", "true");
      uiState[key] = false;
      showDetail(disclosure, actionEl.textContent.trim(), [body], () => {
        panel.querySelector(".disclosure-clip").append(body);
        actionEl.setAttribute("aria-expanded", "false");
      });
      return;
    }

    if (action === "share-config") {
      void copyShareLink();
      return;
    }
    if (action === "save-shared-config" || action === "return-local-config") {
      finishSharedSession(action === "save-shared-config");
      return;
    }
    if (action === "dismiss-toast") {
      uiState.toast = "";
      uiState.manualShareUrl = "";
      renderApp();
      return;
    }

    if (action === "toggle-terrain-mode") {
      uiState.terrainEditMode = !uiState.terrainEditMode;
      renderApp();
      return;
    }

    if (action === "cell-click") {
      const x = Number(actionEl.getAttribute("data-x"));
      const y = Number(actionEl.getAttribute("data-y"));
      const key = `${x},${y}`;

      if (uiState.terrainEditMode) {
        const list = new Set(appState.disabledCells || []);
        if (list.has(key)) {
          list.delete(key);
        } else {
          list.add(key);
          // Unplace any unit standing on this newly disabled cell
          for (const u of appState.units) {
            if (u.zone !== "bench" && u.x === x && u.y === y) {
              u.x = null;
              u.y = null;
            }
          }
        }
        appState.disabledCells = [...list];
        saveState();
        renderApp();
        return;
      }

      if (!isUsableCell(x, y)) return;
      if (phoneView.tapCell(actionEl, x, y, moveOrSwapUnit)) return;
      uiState.selectedUid = actionEl.dataset.uid || "";
      renderApp();
      document.querySelector(`.board-cell[data-x="${x}"][data-y="${y}"] .cell-hit`)?.focus({ preventScroll: true });
      return;
    }

    if (action === "select-unit") {
      uiState.selectedUid = actionEl.dataset.uid || "";
      renderApp();
      return;
    }

    if (action === "duplicate-unit") {
      const uid = actionEl.getAttribute("data-uid");
      const src = appState.units.find((u) => u.uid === uid);
      if (src) {
        const free = findFirstFreeCell(
          Number(appState.boardCols) || 3,
          Number(appState.boardRows) || 3,
          new Set(appState.disabledCells || []),
          appState.units
        );
        const copy = deepClone(src);
        copy.uid = nextUid();
        if (copy.zone === "board") {
          copy.x = free.x;
          copy.y = free.y;
        }
        appState.units.push(copy);
        uiState.selectedUid = copy.uid;
        uiState.optMessage = "";
        saveState();
        renderApp();
      }
      return;
    }

    if (action === "remove-unit") {
      const uid = actionEl.getAttribute("data-uid");
      appState.units = appState.units.filter((u) => u.uid !== uid);
      if (appState.strategyTargetUid === uid) appState.strategyTargetUid = "";
      if (uiState.selectedUid === uid) uiState.selectedUid = appState.units[0]?.uid || "";
      uiState.optMessage = "";
      saveState();
      renderApp();
      return;
    }

    if (action === "set-unit-prop") {
      const uid = actionEl.getAttribute("data-uid");
      const prop = actionEl.getAttribute("data-prop");
      const val = actionEl.getAttribute("data-val");
      const u = appState.units.find((x) => x.uid === uid);
      if (u) {
        if (prop === "traitDisabled") u.traitDisabled = val === "true";
        else u[prop] = val;
        uiState.optMessage = "";
        saveState();
        renderApp();
      }
      return;
    }

    if (action === "set-unit-zone") {
      const uid = actionEl.getAttribute("data-uid");
      const zone = actionEl.getAttribute("data-zone");
      const u = appState.units.find((x) => x.uid === uid);
      if (u && u.zone !== zone) {
        u.zone = zone;
        if (zone === "bench") {
          u.x = null;
          u.y = null;
        } else {
          const free = findFirstFreeCell(
            Number(appState.boardCols) || 3,
            Number(appState.boardRows) || 3,
            new Set(appState.disabledCells || []),
            appState.units
          );
          u.x = free.x;
          u.y = free.y;
        }
        uiState.optMessage = "";
        saveState();
        renderApp();
      }
      return;
    }

    if (action === "toggle-iso-bond") {
      const uid = actionEl.getAttribute("data-uid");
      const bid = actionEl.getAttribute("data-bond");
      const u = appState.units.find((x) => x.uid === uid);
      if (u) {
        u.equipment = toggleUnitIsomorphismBond(u, bid);
        uiState.optMessage = "";
        saveState();
        renderApp();
      }
      return;
    }

    if (action === "toggle-extra-equip") {
      const uid = actionEl.getAttribute("data-uid");
      const eqId = actionEl.getAttribute("data-equip");
      const u = appState.units.find((x) => x.uid === uid);
      if (u) {
        const op = getOperator(u.opId);
        const maxSlots = op?.states[u.quality || "elite"]?.slots || 2;
        const cur = [...(u.equipment || [])];
        const idx = cur.indexOf(eqId);
        if (idx >= 0) {
          cur.splice(idx, 1);
        } else if (cur.length < maxSlots) {
          cur.push(eqId);
        } else {
          cur[cur.length - 1] = eqId;
        }
        u.equipment = cur;
        uiState.optMessage = "";
        saveState();
        renderApp();
      }
      return;
    }

    if (action === "clear-unit-equip") {
      const uid = actionEl.getAttribute("data-uid");
      const u = appState.units.find((x) => x.uid === uid);
      if (u) {
        u.equipment = [];
        saveState();
        renderApp();
      }
      return;
    }

    if (action === "set-picker-role") {
      uiState.pickerRole = actionEl.getAttribute("data-role") || "all";
      renderApp();
      document.getElementById("operator-catalog").scrollTop = 0;
      return;
    }

    if (action === "add-operator") {
      const cell = phoneView.cell;
      if (phoneView.panel) phoneView.close();
      addOperatorToLineup(actionEl.dataset.op, cell);
      return;
    }

    if (action === "pick-target-bond") {
      selectResultBond(actionEl.dataset.bond);
      document.getElementById("sel-target-bond")?.focus({ preventScroll: true });
      return;
    }

    if (action === "force-activate-bonds") {
      appState.bondActivationMode = "force_active";
      saveState();
      renderApp();
      return;
    }

    if (action === "toggle-chart-mode") {
      uiState.chartMultiRound = !uiState.chartMultiRound;
      renderApp();
      return;
    }

    if (action === "jump-round") {
      appState.round = Number(actionEl.getAttribute("data-round")) || appState.round;
      saveState();
      renderApp();
      return;
    }

    if (action === "toggle-amiya-merge") {
      uiState.mergeAmiyaRows = !uiState.mergeAmiyaRows;
      renderApp();
      return;
    }

    if (action === "optimize-board") {
      if (uiState.optPending) return;
      const bName = getBond(appState.targetBond)?.name || "当前盟约";
      const result = optimizeBoardLayout(appState, { placedOnly: true });
      uiState.optTone = "ok";
      if (result.improved) {
        appState = result.state;
        uiState.optMessage = `场上最优：第 ${appState.round} 回合「${bName}」可获得 +${result.afterGain} 层，比原站位多 ${result.delta} 层。`;
        saveState();
      } else {
        uiState.optMessage = `场上最优：第 ${appState.round} 回合「${bName}」可获得 +${result.afterGain} 层。当前场上站位与朝向已保留。`;
      }
      renderApp();
      return;
    }

    if (action === "optimize-roster") {
      if (uiState.optPending) return;
      const meta = getRosterOptimizationMeta(appState, MAX_ROSTER_EXTRA_UNITS);
      if (meta.exceedsLimit) {
        const maxPool = meta.targetCount + meta.maxExtra;
        const overflow = meta.poolCount - maxPool;
        uiState.optTone = "warn";
        uiState.optMessage = `当前场上与整备区共 ${meta.poolCount} 人，超出 ${meta.targetCount} 人口优选上限（最多多出 ${meta.maxExtra} 名备选，即 ${maxPool} 人），不予计算。请先将 ${overflow} 名干员拖至待摆放区或移除后再试。`;
        renderApp();
        return;
      }
      if (meta.benchIndices.length === 0 && !meta.isOverPop) {
        uiState.optTone = "warn";
        uiState.optMessage = "整备区暂无备选干员，可直接点击「优化场上站位」。";
        renderApp();
        return;
      }

      const bName = getBond(appState.targetBond)?.name || "当前盟约";
      const sourceState = appState;
      const snapshotState = deepClone(sourceState);
      uiState.optPending = true;
      uiState.optTone = "ok";
      uiState.optMessage = `正在从场上与整备区（${meta.poolCount} 选 ${meta.targetCount}）优选最优阵容…`;
      renderApp();

      window.setTimeout(() => {
        uiState.optPending = false;
        if (appState !== sourceState) {
          renderApp();
          return;
        }
        const result = optimizeRosterLayout(snapshotState, { maxExtra: MAX_ROSTER_EXTRA_UNITS });
        if (result.status === "too_many") {
          const maxPool = result.targetCount + result.maxExtra;
          uiState.optTone = "warn";
          uiState.optMessage = `当前场上与整备区共 ${result.poolCount} 人，超出优选上限（${maxPool} 人），不予计算。`;
        } else if (result.improved) {
          appState = result.state;
          uiState.optTone = "ok";
          const swaps = [];
          if (result.movedToBoard.length) swaps.push(`上场：${result.movedToBoard.join("、")}`);
          if (result.movedToBench.length) swaps.push(`移入整备区：${result.movedToBench.join("、")}`);
          const swapNote = swaps.length ? `（${swaps.join("；")}）` : "";
          if (result.fixedOverPop) {
            uiState.optMessage = `已按人口上限从 ${result.poolCount} 人中优选 ${result.targetCount} 人上场${swapNote}。第 ${appState.round} 回合「${bName}」可获得 +${result.afterGain} 层。`;
          } else {
            uiState.optMessage = `已从 ${result.poolCount} 人中优选 ${result.targetCount} 人上场${swapNote}。第 ${appState.round} 回合「${bName}」可获得 +${result.afterGain} 层，比原阵容多 ${result.delta} 层。`;
          }
          saveState();
        } else {
          uiState.optTone = "ok";
          uiState.optMessage = `已评估 ${result.poolCount} 选 ${result.targetCount} 共 ${result.evaluatedCombinations} 种组合：第 ${appState.round} 回合「${bName}」保持 +${result.afterGain} 层，保留当前阵容。`;
        }
        renderApp();
      }, 0);
      return;
    }

    if (action === "export-json") {
      const blob = new Blob([JSON.stringify(configEnvelope(appState), null, 2)], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `stronghold-stack-r${appState.round}-${appState.targetBond}.json`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 0);
      uiState.toast = "已导出配置。";
      renderApp();
      return;
    }

    if (action === "import-json") {
      const input = document.createElement("input");
      input.type = "file";
      input.accept = "application/json,.json";
      input.addEventListener("change", async () => {
        const file = input.files?.[0];
        if (!file) return;
        const importingToken = sharedToken;
        try {
          const state = readConfiguration(JSON.parse(await file.text()));
          if (sharedToken !== importingToken) return;
          appState = state;
          resetBoardSelection();
          uiState.activePresetId = "";
          uiState.toast = "已导入阵容配置。";
          saveState();
        } catch (_) {
          uiState.toast = "无法导入，请选择有效的阵容配置文件。";
        }
        renderApp();
      }, { once: true });
      input.click();
    }
  });

  window.addEventListener("hashchange", () => {
    if (presetDialog.open) presetDialog.close();
    if (!consumeStackDbRequest({ reloadWorkspace: true })) applyLoadedConfig(loadPageConfig());
    renderApp();
  });
  window.addEventListener("storage", (event) => {
    if (desktop) return;
    if (event.key !== SAVED_PRESETS_KEY && event.key !== null) return;
    savedPresets = loadSavedPresets();
    renderApp();
  });

  // Keyboard shortcuts for fast facing rotation when a unit is selected (and no text input is focused)
  window.addEventListener("keydown", (e) => {
    if (e.defaultPrevented || document.querySelector("dialog[open]")) return;
    const input = document.activeElement;
    if (input?.matches("[data-number]")) {
      if (e.key === "Enter") input.value = input.defaultValue;
      if (e.key === "ArrowUp" || e.key === "ArrowDown") {
        e.preventDefault();
        commitNumber(input, Number(input.getAttribute("aria-valuenow")) + (e.key === "ArrowUp" ? 1 : -1));
      }
      return;
    }
    if (input?.matches("input, textarea")) return;
    if ((e.metaKey || e.ctrlKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === "z") {
      if (undoLastChange()) e.preventDefault();
      return;
    }
    if (!uiState.selectedUid) return;
    const keyMap = { ArrowUp: "up", ArrowDown: "down", ArrowLeft: "left", ArrowRight: "right" };
    if (keyMap[e.key]) {
      const u = appState.units.find((x) => x.uid === uiState.selectedUid);
      if (u && u.zone !== "bench") {
        e.preventDefault();
        u.facing = keyMap[e.key];
        uiState.optMessage = "";
        saveState();
        renderApp();
      }
    }
  });
}

if (typeof document !== "undefined") {
  const start = () => {
    bindEvents();
    bindToolTopbar("app-notice");
    consumeStackDbRequest();
    renderApp();
  };
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start);
  else start();
}
