import { renderBondIcon } from "../bond-icon.mjs";
import { bindDetails } from "../detail-sheet.mjs";
if (typeof document !== "undefined") bindDetails(document);
import { mountToolEditor } from "../unit-editor.mjs";
import { sandboxAvatar, renderAegirSummary } from "./desktop.mjs";
import { phoneView, setToolUrl } from "./toolShell.mjs";
import { GAME_DATA } from "../vendor/arkwei-core/data.mjs";
import { BATTLEFIELD_MAPS, BATTLEFIELD_TERRAIN, getBattlefieldMap, mirrorBattlefield } from "../vendor/arkwei-core/maps.mjs";
import { CULTIVATE_PRESETS, OP_STATS, getMaxModuleLevel } from "./opStats.mjs";
import {
  AEGIR_CLEMNT_ID,
  AEGIR_CLOCKWISE,
  AEGIR_CONFIGURABLE_SET,
  AEGIR_CORE_IDS,
  AEGIR_CORE_SET,
  AEGIR_CULTIVATE_OPTIONS,
  AEGIR_DEFAULT_POPULATION,
  AEGIR_DIRECTIONS,
  AEGIR_EQUIP_MAP,
  AEGIR_ISOMORPHISM_ID,
  AEGIR_MAX_POPULATION,
  AEGIR_MAX_ROSTER_EXTRA_UNITS,
  AEGIR_MAX_STACKS,
  AEGIR_OPERATOR_META,
  AEGIR_SEABORN_ICON,
  AEGIR_SKADI2_ID,
  AEGIR_STRATEGIES,
  AEGIR_PITH_ID,
  AEGIR_STRATEGY_MAP,
  aegirBuildAllEquipmentOptions,
  aegirCreateUnit,
  aegirDefaultModuleFor,
  aegirEquipIcon,
  aegirEquipLabel,
  aegirEquipVariantPair,
  aegirGetBond,
  aegirGetOpStats,
  aegirGetOperator,
  aegirToggleTransfer,
} from "./aegirData.mjs";
import {
  aegirCanDeployAt,
  aegirClampInt,
  aegirGetBoardMeta,
  aegirIsCellElevated,
  computeAegirClemntDps,
  simulateAegir,
} from "./aegirEngine.mjs";
import {
  compareAegirStrategies,
  getAegirRosterOptimizationMeta,
  optimizeAegirLayout,
  optimizeAegirRosterLayout,
  pickBestSeabornCell,
} from "./aegirOptimizer.mjs";
import { AEGIR_DEFAULT_PRESET_ID, AEGIR_PRESETS } from "./aegirPresets.mjs";
import {
  bindCustomSelects,
  bindToolTopbar,
  closeCustomSelect,
  escapeHtml,
  renderCustomSelect,
  renderSearchField,
  renderStepper,
} from "./controls.mjs";

const AEGIR_LOCAL_KEY = "arkwei_aegir_workspace_v1";
const AEGIR_SAVED_PRESETS_KEY = "arkwei_aegir_presets_v1";
const AEGIR_MAX_UNDO_STEPS = 40;

const AEGIR_ICONS = {
  up: `<svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M8 13V3M4 7l4-4 4 4"/></svg>`,
  right: `<svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 8h10M9 4l4 4-4 4"/></svg>`,
  down: `<svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M8 3v10M4 9l4 4 4-4"/></svg>`,
  left: `<svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M13 8H3M7 4L3 8l4 4"/></svg>`,
  pin: `<svg width="11" height="11" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true"><path d="M9.8 1.6a1 1 0 0 1 1.4 0l3.2 3.2a1 1 0 0 1-.2 1.6l-2.3 1.2-1.8 1.8.4 2.6a.8.8 0 0 1-1.3.7L6.7 10.2 3 14l-.9-.9 3.8-3.7-2.5-2.5a.8.8 0 0 1 .7-1.3l2.6.4 1.8-1.8 1.3-2.6z"/></svg>`,
  spark: `<svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M8 1.5l1.6 3.9 3.9 1.6-3.9 1.6L8 12.5 6.4 8.6 2.5 7l3.9-1.6L8 1.5z"/><path d="M12.5 11.5l.7 1.8 1.8.7-1.8.7-.7 1.8-.7-1.8-1.8-.7 1.8-.7.7-1.8z"/></svg>`,
  compare: `<svg width="15" height="15" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><rect x="1.8" y="3" width="4.4" height="10" rx="1"/><rect x="9.8" y="3" width="4.4" height="10" rx="1"/><path d="M6.2 8h3.6"/></svg>`,
  undo: `<svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4.5 6.5H10a3.5 3.5 0 1 1 0 7H7.5"/><path d="M6.8 4L4.2 6.5 6.8 9"/></svg>`,
  book: `<svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round"><path d="M8 4C6 2.5 4 2.5 1.5 3v9c2.5-.5 4.5-.5 6.5 1 2-1.5 4-1.5 6.5-1V3C12 2.5 10 2.5 8 4v9"/></svg>`,
  rotate: `<svg width="12" height="12" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M13 8a5 5 0 1 1-1.5-3.6L13 6"/><path d="M13 2.5V6H9.5"/></svg>`,
  trash: `<svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M2.5 4.5h11M5.5 4.5V3a1 1 0 0 1 1-1h3a1 1 0 0 1 1 1v1.5M4 4.5l.7 9a1.5 1.5 0 0 0 1.5 1.4h3.6a1.5 1.5 0 0 0 1.5-1.4l.7-9"/></svg>`,
  block: `<svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="8" cy="8" r="6"/><path d="M3.8 3.8l8.4 8.4"/></svg>`,
};

function aegirDeepClone(obj) {
  return JSON.parse(JSON.stringify(obj));
}

function aegirFormatNum(val) {
  return Math.round(Number(val) || 0).toLocaleString("zh-CN");
}

function aegirFormatPct(val) {
  return `${Math.round((Number(val) || 0) * 100)}%`;
}

function getDefaultAegirPreset() {
  return AEGIR_PRESETS.find((p) => p.id === AEGIR_DEFAULT_PRESET_ID) || AEGIR_PRESETS[0];
}

function renderAegirBattlefieldTerrain(terrain) {
  if (terrain.elevated) return `<span class="high-tile" aria-hidden="true">${terrain.label}</span>`;
  if (terrain.mark) return `<span class="terrain-mark" aria-hidden="true">${terrain.mark}</span>`;
  return "";
}

function renderAegirBattlefieldDevices(map) {
  if (!map?.devices) return "";
  return [...map.devices].map((tile) => {
    const terrain = BATTLEFIELD_TERRAIN[tile];
    if (!terrain?.label) return '<div class="battlefield-device-slot" aria-hidden="true"></div>';
    return `<div class="battlefield-device-slot" role="img" aria-label="${escapeHtml(terrain.label)}" title="${escapeHtml(terrain.label)}">
      ${renderAegirBattlefieldTerrain(terrain)}
    </div>`;
  }).join("");
}

function findClemntUid(units) {
  return (units || []).find((u) => u.zone === "board" && Number.isInteger(u.x) && Number.isInteger(u.y) && u.opId === AEGIR_CLEMNT_ID)?.uid || "";
}

/**
 * Strictly enforce Seaborn <-> Skadi Alter binding on state:
 * Seaborn is on the board if and only if Skadi Alter is placed on the board.
 */
export function syncSeabornWithSkadi(state) {
  const bm = aegirGetBoardMeta(state);
  const placedUnits = (state.units || []).filter(
    (u) => u.zone !== "bench" && Number.isInteger(u.x) && Number.isInteger(u.y)
  );
  const hasSkadiOnBoard = placedUnits.some((u) => u.opId === AEGIR_SKADI2_ID);
  if (!hasSkadiOnBoard) {
    state.seaborn = { enabled: false, x: null, y: null, freePlace: true, pinned: false };
    return state;
  }

  const opKeys = new Set(placedUnits.map((u) => `${u.x},${u.y}`));
  const sb = state.seaborn && typeof state.seaborn === "object" ? state.seaborn : {};
  const validPinned =
    Boolean(sb.pinned) &&
    Number.isInteger(sb.x) &&
    Number.isInteger(sb.y) &&
    sb.x >= 0 &&
    sb.x < bm.cols &&
    sb.y >= 0 &&
    sb.y < bm.rows &&
    !bm.disabledSet.has(`${sb.x},${sb.y}`) &&
    !opKeys.has(`${sb.x},${sb.y}`);

  if (validPinned) {
    state.seaborn = { enabled: true, x: sb.x, y: sb.y, freePlace: true, pinned: true };
  } else {
    state.seaborn = pickBestSeabornCell(
      { ...state, seaborn: { enabled: true, x: null, y: null, freePlace: true, pinned: false } },
      bm,
      findClemntUid(state.units)
    );
  }
  return state;
}

export function normalizeAegirState(raw) {
  if (!raw || typeof raw !== "object" || !Array.isArray(raw.units)) {
    return syncSeabornWithSkadi(aegirDeepClone(getDefaultAegirPreset().state));
  }
  const map = raw.mapId ? getBattlefieldMap(raw.mapId) : null;
  const boardCols = map ? map.cols : aegirClampInt(raw.boardCols, 2, 8, 5);
  const boardRows = map ? map.rows : aegirClampInt(raw.boardRows, 2, 8, 4);
  const maxPopulation = aegirClampInt(raw.maxPopulation, 1, AEGIR_MAX_POPULATION, AEGIR_DEFAULT_POPULATION);
  const disabledCells = map
    ? [...map.disabledCells]
    : (Array.isArray(raw.disabledCells) ? raw.disabledCells.filter((k) => typeof k === "string" && /^[0-7],[0-7]$/.test(k)) : []);
  const highCells = map
    ? [...map.highCells]
    : (Array.isArray(raw.highCells) ? raw.highCells.filter((k) => typeof k === "string" && /^[0-7],[0-7]$/.test(k)) : []);

  const boardMeta = { map, cols: boardCols, rows: boardRows, disabledSet: new Set(disabledCells), highSet: new Set(highCells) };
  const usedUids = new Set();
  const occupied = new Set();
  const units = [];

  for (const item of raw.units) {
    const op = aegirGetOperator(item?.opId);
    const st = aegirGetOpStats(item?.opId);
    if (!op || !st) continue;
    let uid = typeof item.uid === "string" && item.uid ? item.uid : `u_${units.length + 1}`;
    while (usedUids.has(uid)) uid += "_";
    usedUids.add(uid);

    const quality = item.quality === "initial" ? "initial" : "elite";
    const zone = item.zone === "bench" ? "bench" : "board";
    let x = Number.isInteger(item.x) ? item.x : null;
    let y = Number.isInteger(item.y) ? item.y : null;

    if (zone === "board") {
      if (x === null || y === null || !aegirCanDeployAt(boardMeta, st.position, x, y) || occupied.has(`${x},${y}`)) {
        // Keep unplaced board units in 待摆放干员 (zone: "board", x: null, y: null) — aligned with Stack Calculator!
        x = null;
        y = null;
      } else {
        occupied.add(`${x},${y}`);
      }
    } else {
      x = null;
      y = null;
    }

    const isCore = AEGIR_CORE_SET.has(op.id);
    const maxModLv = getMaxModuleLevel(op.tier, quality === "elite" ? "elite" : "normal");
    const validMod = isCore && item.moduleCode && st.mods.some((m) => m.code === item.moduleCode)
      ? item.moduleCode
      : null;

    units.push({
      uid,
      opId: op.id,
      quality,
      zone,
      x,
      y,
      facing: Object.prototype.hasOwnProperty.call(AEGIR_DIRECTIONS, item.facing) ? item.facing : "right",
      cultivate: Object.prototype.hasOwnProperty.call(CULTIVATE_PRESETS, item.cultivate) ? item.cultivate : "e2_60",
      potential: isCore ? aegirClampInt(item.potential, 1, 6, 1) : 1,
      moduleCode: validMod,
      moduleLevel: validMod ? aegirClampInt(item.moduleLevel, 0, maxModLv, 0) : 0,
      equipment: Array.isArray(item.equipment) ? item.equipment.filter((id) => AEGIR_EQUIP_MAP.has(id)).slice(0, 2) : [],
      pinPos: zone === "board" && x !== null && y !== null ? Boolean(item.pinPos) : false,
      pinFacing: Boolean(item.pinFacing),
      traitAtkScale: typeof item.traitAtkScale === "number" && item.traitAtkScale > 0 ? item.traitAtkScale : 1,
    });
  }

  const rawSeaborn = raw.seaborn && typeof raw.seaborn === "object" ? raw.seaborn : {};
  let sx = Number.isInteger(rawSeaborn.x) && rawSeaborn.x >= 0 && rawSeaborn.x < boardCols ? rawSeaborn.x : null;
  let sy = Number.isInteger(rawSeaborn.y) && rawSeaborn.y >= 0 && rawSeaborn.y < boardRows ? rawSeaborn.y : null;
  let sPinned = Boolean(rawSeaborn.pinned);
  if (sx !== null && sy !== null && (occupied.has(`${sx},${sy}`) || boardMeta.disabledSet.has(`${sx},${sy}`))) {
    sx = null;
    sy = null;
    sPinned = false;
  }

  const normalized = {
    mapId: map ? map.id : "",
    boardCols,
    boardRows,
    maxPopulation,
    disabledCells,
    highCells,
    egirStacks: aegirClampInt(raw.egirStacks, 0, AEGIR_MAX_STACKS, 120),
    skillfulStacks: aegirClampInt(raw.skillfulStacks, 0, AEGIR_MAX_STACKS, 40),
    deputStacks: aegirClampInt(raw.deputStacks, 0, AEGIR_MAX_STACKS, 0),
    steadStacks: aegirClampInt(raw.steadStacks, 0, AEGIR_MAX_STACKS, 0),
    kjeragStacks: aegirClampInt(raw.kjeragStacks, 0, 999, 0),
    victoriaStacks: aegirClampInt(raw.victoriaStacks, 0, 999, 0),
    cold: raw.cold === "none" ? "none" : "cold",
    raidStacks: aegirClampInt(raw.raidStacks, 0, AEGIR_MAX_STACKS, 0),
    strategyId: AEGIR_STRATEGY_MAP.has(raw.strategyId) ? raw.strategyId : "",
    cetsyrSkill: raw.cetsyrSkill === "s3" ? "s3" : "s2",
    skadiSkill: raw.skadiSkill === "s3" ? "s3" : "s2",
    globalCultivate: Object.prototype.hasOwnProperty.call(CULTIVATE_PRESETS, raw.globalCultivate) ? raw.globalCultivate : "e2_60",
    targetUid: findClemntUid(units),
    seaborn: {
      enabled: Boolean(rawSeaborn.enabled),
      x: sx,
      y: sy,
      freePlace: true,
      pinned: sPinned,
    },
    units,
  };

  return syncSeabornWithSkadi(normalized);
}

export function encodeAegirShareConfig(state) {
  const payload = JSON.stringify({ v: 1, kind: "aegir", state });
  const bytes = new TextEncoder().encode(payload);
  let binary = "";
  for (const b of bytes) binary += String.fromCharCode(b);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export function decodeAegirShareConfig(token) {
  if (typeof token !== "string" || !token) throw new Error("Empty share token");
  const normalized = token.replace(/-/g, "+").replace(/_/g, "/");
  const pad = normalized.length % 4 ? "=".repeat(4 - (normalized.length % 4)) : "";
  const binary = atob(normalized + pad);
  const bytes = Uint8Array.from(binary, (ch) => ch.charCodeAt(0));
  const parsed = JSON.parse(new TextDecoder().decode(bytes));
  return normalizeAegirState(parsed?.state || parsed);
}

// =========================================================================
// Browser App State & Controller
// =========================================================================
if (typeof document !== "undefined") {
  let savedPresets = (() => {
    try {
      const raw = JSON.parse(window.localStorage.getItem(AEGIR_SAVED_PRESETS_KEY) || "[]");
      return Array.isArray(raw) ? raw.filter((p) => p?.id && p?.name && p?.state) : [];
    } catch {
      return [];
    }
  })();

  function loadInitialAegirState() {
    const defaultPreset = getDefaultAegirPreset();
    const hash = window.location.hash || "";
    if (hash.startsWith("#cfg=")) {
      try {
        return { state: decodeAegirShareConfig(hash.slice(5)), presetId: "", toast: "已载入分享的阿戈尔配置。" };
      } catch {
        return { state: normalizeAegirState(defaultPreset.state), presetId: defaultPreset.id, toast: "分享链接解析失败，已载入默认实战预设。" };
      }
    }
    try {
      const stored = JSON.parse(window.localStorage.getItem(AEGIR_LOCAL_KEY) || "null");
      if (stored?.state) {
        return { state: normalizeAegirState(stored.state), presetId: stored.presetId || "", toast: "" };
      }
    } catch {
      // Fallback to default preset
    }
    return { state: normalizeAegirState(defaultPreset.state), presetId: defaultPreset.id, toast: "" };
  }

  window.loadFormation = raw => {
    if (ui.optPending) throw new Error("寻优中，请稍候");
    const next = normalizeAegirState(raw);
    if (!next.units.length) throw new Error("没有可导入的干员");
    aegirState = next;
    ui.activePresetId = "";
    ui.selectedUid = findClemntUid(next.units) || next.units[0].uid;
    ui.comparison = null;
    ui.optNotice = "";
    ui.toast = "";
    ui.manualShareUrl = "";
    commitState();
    renderApp();
    return next.units.length;
  };
  const initialBoot = loadInitialAegirState();
  let aegirState = initialBoot.state;

  const ui = {
    activePresetId: initialBoot.presetId,
    selectedUid: findClemntUid(aegirState.units) || aegirState.units[0]?.uid || "",
    hoverUid: "",
    objective: "carry_atk",
    requireSkillful: true,
    terrainEditMode: false,
    layers: {
      chains: true,
      orderPin: true,
      status: true,
      auras: true,
    },
    showMoreSettings: false,
    showSettlement: true,
    showCarryMath: false,
    catalogFilter: "aegir",
    catalogBond: "",
    catalogQuery: "",
    comparison: null,
    optNotice: "",
    optTone: "ok",
    optPending: false,
    toast: initialBoot.toast,
    manualShareUrl: "",
    presetDialogMode: "save",
    presetDeleteId: "",
  };

  // Multi-step undo history (aligned with Stack Calculator)
  const undoStack = [];
  let lastCommittedJson = JSON.stringify(aegirState);
  let lastCommittedMeta = { selectedUid: ui.selectedUid, activePresetId: ui.activePresetId };

  function syncUndoBaseline() {
    lastCommittedJson = JSON.stringify(aegirState);
    lastCommittedMeta = { selectedUid: ui.selectedUid, activePresetId: ui.activePresetId };
  }

  function commitState({ recordUndo = true } = {}) {
    aegirState = normalizeAegirState(aegirState);
    const nextJson = JSON.stringify(aegirState);
    if (recordUndo && nextJson !== lastCommittedJson) {
      undoStack.push({
        stateJson: lastCommittedJson,
        selectedUid: lastCommittedMeta.selectedUid,
        activePresetId: lastCommittedMeta.activePresetId,
      });
      if (undoStack.length > AEGIR_MAX_UNDO_STEPS) undoStack.shift();
    }
    syncUndoBaseline();
    persistWorkspace();
  }

  function undoLastChange() {
    if (!undoStack.length || ui.optPending) return false;
    const prev = undoStack.pop();
    aegirState = normalizeAegirState(JSON.parse(prev.stateJson));
    ui.activePresetId = prev.activePresetId || "";
    ui.selectedUid = aegirState.units.some((u) => u.uid === prev.selectedUid)
      ? prev.selectedUid
      : (findClemntUid(aegirState.units) || aegirState.units[0]?.uid || "");
    ui.terrainEditMode = false;
    ui.optNotice = "";
    ui.optTone = "ok";
    ui.comparison = null;
    ui.toast = "已撤销上一步操作。";
    commitState({ recordUndo: false });
    renderApp();
    return true;
  }

  function persistWorkspace() {
    try {
      window.localStorage.setItem(AEGIR_LOCAL_KEY, JSON.stringify({
        state: aegirState,
        presetId: ui.activePresetId,
      }));
    } catch {
      // Ignore storage quota failures
    }
  }

  function persistSavedPresets() {
    try {
      window.localStorage.setItem(AEGIR_SAVED_PRESETS_KEY, JSON.stringify(savedPresets));
    } catch {
      // Ignore storage errors
    }
  }

  // Lazy inline encyclopedia modal loader (identical to Stack Calculator)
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
        showToast("规程数据库未收录这条记录。");
      }
    } catch {
      showToast("详情暂时无法加载，请重试。");
    } finally {
      trigger.removeAttribute("aria-busy");
    }
  }

  function showToast(msg, manualUrl = "") {
    ui.toast = msg;
    ui.manualShareUrl = manualUrl;
    renderNotice();
  }

  function renderNotice() {
    const el = document.getElementById("aegir-notice");
    if (!el) return;
    if (!ui.toast) {
      el.innerHTML = "";
      return;
    }
    el.innerHTML = `<div class="toast">
      <div class="toast-row">
        <span>${escapeHtml(ui.toast)}</span>
        <button type="button" class="btn btn-sm" data-action="dismiss-toast" aria-label="关闭提示">关闭</button>
      </div>
      ${ui.manualShareUrl ? `<input id="aegir-share-url" class="input" type="text" readonly value="${escapeHtml(ui.manualShareUrl)}" aria-label="分享链接" />` : ""}
    </div>`;
  }

  function findFirstLegalEmptyCell(position, boardMeta, occupiedSet) {
    for (let y = 0; y < boardMeta.rows; y++) {
      for (let x = 0; x < boardMeta.cols; x++) {
        const key = `${x},${y}`;
        if (occupiedSet.has(key)) continue;
        if (aegirCanDeployAt(boardMeta, position, x, y)) return { x, y };
      }
    }
    return null;
  }

  function switchMapOrSize(mapId, cols = 5, rows = 4) {
    const prevMeta = aegirGetBoardMeta(aegirState);
    const map = mapId ? getBattlefieldMap(mapId) : null;
    aegirState.mapId = map ? map.id : "";
    aegirState.boardCols = map ? map.cols : aegirClampInt(cols, 2, 8, 5);
    aegirState.boardRows = map ? map.rows : aegirClampInt(rows, 2, 8, 4);
    aegirState.disabledCells = map ? [...map.disabledCells] : [];
    aegirState.highCells = map ? [...map.highCells] : [];

    const nextMeta = aegirGetBoardMeta(aegirState);
    const occupied = new Set();
    const displaced = [];
    for (const u of aegirState.units) {
      if (u.zone !== "board" || !Number.isInteger(u.x) || !Number.isInteger(u.y)) continue;
      const st = aegirGetOpStats(u.opId);
      const pos = st?.position || "MELEE";
      if (aegirCanDeployAt(nextMeta, pos, u.x, u.y) && !occupied.has(`${u.x},${u.y}`)) {
        occupied.add(`${u.x},${u.y}`);
      } else {
        displaced.push(u);
      }
    }
    for (const u of displaced) {
      const st = aegirGetOpStats(u.opId);
      const slot = findFirstLegalEmptyCell(st?.position || "MELEE", nextMeta, occupied);
      if (slot) {
        u.x = slot.x;
        u.y = slot.y;
        occupied.add(`${slot.x},${slot.y}`);
      } else {
        u.x = null;
        u.y = null;
        u.pinPos = false;
      }
    }
    aegirState.seaborn.pinned = false;
    ui.terrainEditMode = false;
    ui.activePresetId = "";
    ui.comparison = null;
    ui.optNotice = "";
    if (prevMeta.cols !== nextMeta.cols || prevMeta.rows !== nextMeta.rows || map) {
      showToast(map ? `已切换至 ${map.name}（${map.cols}×${map.rows}）` : `已切换至自定义棋盘 ${aegirState.boardCols}×${aegirState.boardRows}`);
    }
    commitState();
    renderApp();
  }

  function addOperatorToLineup(opId, preferredCell = null) {
    const st = aegirGetOpStats(opId);
    if (!st) return;
    const bm = aegirGetBoardMeta(aegirState);

    let zone = "bench";
    let x = null;
    let y = null;

    if (preferredCell) {
      if (!aegirCanDeployAt(bm, st.position, preferredCell.x, preferredCell.y)) {
        showToast(aegirIsCellElevated(bm, preferredCell.x, preferredCell.y) ? "近战干员不可部署于高台！" : "该格子不可部署。");
        return;
      }
      const hasOccupant = aegirState.units.some(
        (u) => u.zone === "board" && u.x === preferredCell.x && u.y === preferredCell.y
      );
      if (hasOccupant) return;
      zone = "board";
      x = preferredCell.x;
      y = preferredCell.y;
      if (aegirState.seaborn.enabled && aegirState.seaborn.x === x && aegirState.seaborn.y === y) {
        aegirState.seaborn.pinned = false;
      }
    }

    const created = aegirCreateUnit(opId, {
      zone,
      x,
      y,
      cultivate: aegirState.globalCultivate,
    });
    if (!created) return;
    aegirState.units.push(created);
    ui.selectedUid = created.uid;
    ui.activePresetId = "";
    ui.optNotice = "";
    ui.comparison = null;
    commitState();
    renderApp();
  }

  function moveOrSwapUnit(uid, targetZone, x = null, y = null, occupantUid = "") {
    const bm = aegirGetBoardMeta(aegirState);
    const srcUnit = aegirState.units.find((u) => u.uid === uid);
    if (!srcUnit) return;
    if (occupantUid === uid) return;
    if (srcUnit.zone === targetZone && srcUnit.x === x && srcUnit.y === y && !occupantUid) return;

    const srcPos = aegirGetOpStats(srcUnit.opId)?.position || "MELEE";

    // Reorder within bench when dragging a bench unit onto another bench unit
    if (srcUnit.zone === "bench" && targetZone === "bench" && occupantUid) {
      const fromIdx = aegirState.units.findIndex((u) => u.uid === uid);
      const toIdx = aegirState.units.findIndex((u) => u.uid === occupantUid);
      if (fromIdx >= 0 && toIdx >= 0 && fromIdx !== toIdx) {
        aegirState.units.splice(fromIdx, 1);
        const insertAt = aegirState.units.findIndex((u) => u.uid === occupantUid);
        aegirState.units.splice(insertAt, 0, srcUnit);
        ui.selectedUid = uid;
        ui.activePresetId = "";
        ui.optNotice = "";
        commitState();
        renderApp();
      }
      return;
    }

    if (x !== null && y !== null) {
      if (!aegirCanDeployAt(bm, srcPos, x, y)) {
        showToast(aegirIsCellElevated(bm, x, y) ? "近战干员不可部署于高台！" : "该格子不可部署。");
        return;
      }
      const hasSeabornHere = aegirState.seaborn.enabled && aegirState.seaborn.x === x && aegirState.seaborn.y === y;
      const occupant = aegirState.units.find((u) => u.zone === "board" && u.x === x && u.y === y && u.uid !== uid);

      if (hasSeabornHere && !occupant) {
        if (srcUnit.zone === "board" && srcUnit.x !== null && srcUnit.y !== null) {
          const ox = srcUnit.x;
          const oy = srcUnit.y;
          srcUnit.x = x;
          srcUnit.y = y;
          aegirState.seaborn.x = ox;
          aegirState.seaborn.y = oy;
        } else {
          srcUnit.zone = "board";
          srcUnit.x = x;
          srcUnit.y = y;
          aegirState.seaborn.pinned = false;
        }
      } else if (occupant) {
        if (srcUnit.zone === "board" && srcUnit.x !== null && srcUnit.y !== null) {
          const occPos = aegirGetOpStats(occupant.opId)?.position || "MELEE";
          if (!aegirCanDeployAt(bm, occPos, srcUnit.x, srcUnit.y)) {
            showToast("互换失败：目标干员无法部署于原格子地形。");
            return;
          }
          const ox = srcUnit.x;
          const oy = srcUnit.y;
          srcUnit.x = x;
          srcUnit.y = y;
          occupant.x = ox;
          occupant.y = oy;
        } else {
          const prevZone = srcUnit.zone;
          srcUnit.zone = "board";
          srcUnit.x = x;
          srcUnit.y = y;
          occupant.zone = prevZone;
          occupant.x = null;
          occupant.y = null;
          occupant.pinPos = false;
        }
      } else {
        srcUnit.zone = "board";
        srcUnit.x = x;
        srcUnit.y = y;
      }
    } else {
      // Moving to bench or unplaced staging strip
      const occupant = occupantUid ? aegirState.units.find((u) => u.uid === occupantUid) : null;
      if (occupant && occupant !== srcUnit) {
        const prevZone = srcUnit.zone;
        const prevX = srcUnit.x;
        const prevY = srcUnit.y;
        if (prevZone === "board" && prevX !== null && prevY !== null) {
          const occPos = aegirGetOpStats(occupant.opId)?.position || "MELEE";
          if (!aegirCanDeployAt(bm, occPos, prevX, prevY)) {
            showToast("互换失败：目标干员无法部署于原格子地形。");
            return;
          }
          occupant.zone = "board";
          occupant.x = prevX;
          occupant.y = prevY;
        } else {
          occupant.zone = prevZone;
          occupant.x = null;
          occupant.y = null;
          occupant.pinPos = false;
        }
      }
      srcUnit.zone = targetZone;
      srcUnit.x = null;
      srcUnit.y = null;
      srcUnit.pinPos = false;
    }

    ui.selectedUid = uid;
    ui.activePresetId = "";
    ui.optNotice = "";
    ui.comparison = null;
    commitState();
    renderApp();
  }

  function moveSeabornToCell(cx, cy) {
    const bm = aegirGetBoardMeta(aegirState);
    if (!aegirState.seaborn.enabled) return;
    if (bm.disabledSet.has(`${cx},${cy}`)) {
      showToast("不可部署格无法放置海嗣。");
      return;
    }
    const occupant = aegirState.units.find((u) => u.zone === "board" && u.x === cx && u.y === cy);
    if (occupant) {
      const oldSx = aegirState.seaborn.x;
      const oldSy = aegirState.seaborn.y;
      const occPos = aegirGetOpStats(occupant.opId)?.position || "MELEE";
      if (oldSx !== null && oldSy !== null && aegirCanDeployAt(bm, occPos, oldSx, oldSy)) {
        occupant.x = oldSx;
        occupant.y = oldSy;
        aegirState.seaborn.x = cx;
        aegirState.seaborn.y = cy;
        aegirState.seaborn.pinned = true;
        showToast(`已互换海嗣与${aegirGetOperator(occupant.opId)?.name || "干员"}的位置。`);
        commitState();
        renderApp();
      } else {
        showToast("海嗣不可与其他干员重叠，请拖拽至空闲可部署格。");
      }
      return;
    }
    aegirState.seaborn.x = cx;
    aegirState.seaborn.y = cy;
    aegirState.seaborn.pinned = true;
    showToast("已将海嗣移动至新位置。");
    commitState();
    renderApp();
  }

  function renderBattlefieldDialog() {
    const dialog = document.getElementById("battlefield-dialog");
    if (!dialog) return;
    const gallery = dialog.querySelector(".battlefield-gallery");
    const footer = dialog.querySelector(".battlefield-dialog-footer");

    gallery.innerHTML = BATTLEFIELD_MAPS.map((m) => `
      <button type="button" class="battlefield-choice" aria-pressed="${getBattlefieldMap(aegirState.mapId)?.baseId === m.id}"
        data-action="select-map" data-map-id="${m.id}">
        <img src="./assets/battlefields/${m.preview}.webp" alt="${escapeHtml(m.name)}" loading="lazy" />
        <span>${escapeHtml(m.name)} · ${m.cols}×${m.rows}</span>
      </button>
    `).join("");

    footer.innerHTML = `
      <button type="button" class="btn btn-sm" data-action="select-map" data-map-id=""
        aria-pressed="${!aegirState.mapId}">自定义棋盘</button>
    `;
  }

  function renderPresetStrip() {
    const userChips = savedPresets.map((p) => `
      <span class="aegir-saved-chip-wrap">
        <button type="button" class="preset-chip is-user ${ui.activePresetId === p.id ? "is-active" : ""}"
          data-action="load-saved-preset" data-preset-id="${escapeHtml(p.id)}"
          aria-pressed="${ui.activePresetId === p.id}"><span class="preset-tag">我的</span>${escapeHtml(p.name)}</button>
        <button type="button" class="aegir-chip-del" data-action="open-delete-preset"
          data-preset-id="${escapeHtml(p.id)}" aria-label="删除预设 ${escapeHtml(p.name)}" title="删除预设">×</button>
      </span>
    `).join("");

    const builtInChips = AEGIR_PRESETS.map((p) => `
      <button type="button" class="preset-chip ${ui.activePresetId === p.id ? "is-active" : ""}"
        data-action="load-preset" data-preset-id="${p.id}" title="${escapeHtml(p.description)}"
        aria-pressed="${ui.activePresetId === p.id}">
        <span class="aegir-preset-badge">${escapeHtml(p.badge)}</span>
        <span>${escapeHtml(p.name)}</span>
      </button>
    `).join("");

    return `
      <div class="card-header"><h2 class="card-title">阵容预设</h2></div>
      <div class="preset-strip" role="group" aria-label="阵容预设">${userChips}${builtInChips}</div>
    `;
  }

  function formatEgirHint(sim) {
    const pct = Math.round((0.35 + 0.01 * aegirState.egirStacks) * 100);
    return sim.egirActive ? `血量 +${pct}%` : `未激活（+${pct}%）`;
  }

  function formatSkillfulHint(sim) {
    const rangeTxt = aegirState.skillfulStacks >= 40 ? "周围 8 格" : "周围 4 格";
    const spd = 10 + aegirState.skillfulStacks;
    return sim.skillfulActive ? `${rangeTxt} · +${spd}速` : `未激活 · ${rangeTxt} +${spd}速`;
  }

  function renderPactControl(sim, key) {
    const bond = sim.bondStatus[key + "Ship"];
    if (!bond.active && !sim.boardUnits.some(u => u.isoBonds.has(bond.id))) return "";
    const field = key + "Stacks";
    return `<div class="aegir-pact-row${key === "kjerag" ? " aegir-ctrl-item" : ""}">
      <label class="field-label" for="${field}-num">${bond.name}层数 · ${bond.count}人${bond.active ? "" : "（未激活）"}</label>
      <div class="range-with-number">
        <input type="range" min="0" max="999" value="${sim[field]}" data-range="${field}" aria-label="${bond.name}层数" />
        <input type="number" class="input range-number" id="${field}-num" min="0" max="999" value="${sim[field]}" data-num="${field}" />
      </div>
      ${key === "kjerag" ? `</div>
    <div class="aegir-ctrl-item aegir-cold">
      <span class="field-label">木桩状态</span>
      <div class="seg-group" role="group" aria-label="木桩状态">
        ${["cold","none"].map(mode => `<button type="button" class="seg-btn ${sim.cold === mode ? "is-active" : ""}" data-action="set-cold" data-mode="${mode}">${mode === "cold" ? "持续寒冷" : "无寒冷"}</button>`).join("")}
      </div>` : `<small>携装成员增伤 · 六维每件加攻 40%，进阶加攻 80%</small>`}
    </div>`;
  }

  function renderControlStrip(sim) {
    const strategyOptions = AEGIR_STRATEGIES.map((s) => [s.id, s.name, "", s.description]);
    const cultivateOptions = AEGIR_CULTIVATE_OPTIONS.map((c) => [c.id, c.label]);

    return `
      <section class="surface-card settings-card aegir-control-strip">
        ${renderPresetStrip()}
        <div class="aegir-control-grid">
          <div class="aegir-ctrl-item aegir-ctrl-pop">
            <label class="field-label" for="inp-pop">人口上限</label>
            ${renderStepper("inp-pop", "maxPopulation", sim.maxPopulation, 1, AEGIR_MAX_POPULATION, "人口上限")}
          </div>

          <div class="aegir-ctrl-item aegir-ctrl-stacks">
            <div class="aegir-label-row">
              <label class="field-label" for="aegir-stacks-num">阿戈尔层数 (0~999)</label>
              <span class="aegir-mini-hint ${sim.egirActive ? "is-active-hint" : ""}" id="aegir-egir-hp-hint">${formatEgirHint(sim)}</span>
            </div>
            <div class="range-with-number">
              <input id="aegir-stacks-range" type="range" min="0" max="999" step="1" value="${aegirState.egirStacks}" data-range="egirStacks" aria-label="阿戈尔层数滑块" />
              <input id="aegir-stacks-num" type="number" class="input range-number" min="0" max="999" value="${aegirState.egirStacks}" data-num="egirStacks" />
            </div>
          </div>

          <div class="aegir-ctrl-item">
            <div class="aegir-label-row">
              <label class="field-label" for="aegir-skillful-num">灵巧层数 (0~999)</label>
              <span class="aegir-range-pill ${sim.skillfulActive && aegirState.skillfulStacks >= 40 ? "is-wide" : ""} ${sim.skillfulActive ? "" : "is-inactive"}" id="aegir-skillful-hint">
                ${formatSkillfulHint(sim)}
              </span>
            </div>
            <div class="range-with-number">
              <input id="aegir-skillful-range" type="range" min="0" max="999" step="1" value="${aegirState.skillfulStacks}" data-range="skillfulStacks" aria-label="灵巧层数滑块" />
              <input id="aegir-skillful-num" type="number" class="input range-number" min="0" max="999" value="${aegirState.skillfulStacks}" data-num="skillfulStacks" />
            </div>
          </div>

          ${renderPactControl(sim, "kjerag")}
          <div class="aegir-ctrl-item aegir-strategy">
            <span class="field-label">开局策略</span>
            ${renderCustomSelect("sel-strategyId", "开局策略", aegirState.strategyId, strategyOptions, { change: "strategyId" })}
          </div>

          <div class="aegir-ctrl-item aegir-skadi-capsule">
            <span class="field-label">浊心斯卡蒂设置</span>
            <div class="aegir-skadi-row">
              <div class="seg-group" role="group" aria-label="红蒂技能">
                <button type="button" class="seg-btn ${aegirState.skadiSkill === "s2" ? "is-active" : ""}" data-action="set-skadi-skill" data-skill="s2">S2 45%</button>
                <button type="button" class="seg-btn ${aegirState.skadiSkill === "s3" ? "is-active" : ""}" data-action="set-skadi-skill" data-skill="s3">S3 80%</button>
              </div>
            </div>
          </div>
          <div class="aegir-ctrl-item aegir-skadi-capsule">
            <span class="field-label">魔王设置</span>
            <div class="aegir-skadi-row">
              <div class="seg-group" role="group" aria-label="魔王技能">
                ${["s2", "s3"].map(skill => `<button type="button" class="seg-btn ${aegirState.cetsyrSkill === skill ? "is-active" : ""}" aria-pressed="${aegirState.cetsyrSkill === skill}" data-action="set-cetsyr-skill" data-skill="${skill}" title="普通 65% · 精锐 80%">${skill === "s2" ? "S2 攻击" : "S3 生命"}</button>`).join("")}
              </div>
            </div>
          </div>
        </div>

        ${renderPactControl(sim, "victoria")}
        <div class="aegir-action-bar">
          <div class="aegir-opt-controls">
            <div class="seg-group" role="group" aria-label="优化目标">
              <button type="button" class="seg-btn ${ui.objective === "carry_atk" ? "is-active" : ""}" data-action="set-objective" data-obj="carry_atk">克莱门莎总攻最大</button>
              <button type="button" class="seg-btn ${ui.objective === "team_atk" ? "is-active" : ""}" data-action="set-objective" data-obj="team_atk">全队总攻最大</button>
            </div>
            <label class="aegir-check">
              <input type="checkbox" data-toggle="requireSkillful" ${ui.requireSkillful ? "checked" : ""} />
              <span>必须吃到灵巧</span>
            </label>
            <button type="button" class="btn btn-sm" data-action="toggle-more-settings" aria-expanded="${ui.showMoreSettings}">进阶参数 ${ui.showMoreSettings ? "‹" : "›"}</button>
            ${ui.showMoreSettings ? `
              <div class="aegir-more-bar">
                <label class="aegir-inline-field" for="aegir-stead-num">
                  <span>坚守层数</span>
                  <input id="aegir-stead-num" type="number" class="input aegir-more-num" min="0" max="999" value="${aegirState.steadStacks}" data-num="steadStacks" />
                </label>
                <label class="aegir-inline-field" for="aegir-deput-num">
                  <span>助力层数</span>
                  <input id="aegir-deput-num" type="number" class="input aegir-more-num" min="0" max="999" value="${aegirState.deputStacks}" data-num="deputStacks" />
                </label>
                <div class="aegir-inline-field aegir-inline-select">
                  <span>全局默认练度</span>
                  ${renderCustomSelect("sel-globalCultivate", "全局默认练度", aegirState.globalCultivate, cultivateOptions, { change: "globalCultivate" })}
                </div>
              </div>
            ` : ""}
          </div>
          <div class="aegir-opt-buttons">
            <button type="button" class="btn btn-sm" data-action="compare-strategies">${AEGIR_ICONS.compare} 鱼王方案对比</button>
          </div>
        </div>
      </section>
    `;
  }

  function renderComparisonPanel() {
    if (!ui.comparison) return "";
    const cards = ui.comparison.map((item, idx) => {
      const tr = item.sim.targetReport;
      const dps = computeAegirClemntDps(item.sim);
      const total = tr ? aegirFormatNum(tr.effectiveTotalAtk) : "已离场";
      const devour = tr ? aegirFormatNum(tr.devourFinalAtk) : "0";
      const inspire = tr ? aegirFormatNum(tr.inspireReceived) : "0";
      const skillfulTag = tr?.hasSkillful ? `<span class="aegir-tag is-mint">灵巧 +${tr.skillfulAspdReceived}</span>` : `<span class="aegir-tag">无灵巧</span>`;
      const skadi = item.sim.skadiDetails[0];
      return `
        <div class="aegir-compare-card ${idx === 2 ? "is-best" : ""}">
          <div class="aegir-compare-head">
            <div>
              <strong>${escapeHtml(item.title)}</strong>
              <div class="aegir-compare-sub">${escapeHtml(item.subtitle)}</div>
            </div>
            <span class="aegir-compare-time">${item.elapsedMs}ms</span>
          </div>
          <div class="aegir-compare-kpi">${ui.objective === "carry_dps" && dps ? aegirFormatNum(dps.dps) : total}</div>
          <div class="aegir-compare-meta">
            ${dps ? `<span>木桩 DPS ${aegirFormatNum(dps.dps)}</span>` : ""}
            <span>总攻 ${total}</span>
            <span>吞噬 +${devour}</span>
            <span>鼓舞 +${inspire}</span>
            ${skadi ? `<span>红蒂吞噬 +${aegirFormatNum(skadi.devourAtk)}</span>` : ""}
            ${skillfulTag}
          </div>
          <button type="button" class="btn btn-sm ${idx === 2 ? "btn-primary" : ""}" data-action="apply-compare" data-compare-idx="${idx}">应用此站位</button>
        </div>
      `;
    }).join("");

    return `
      <section class="surface-card aegir-compare-panel">
        <div class="aegir-panel-head">
          <h2 class="card-title">鱼王方案对比（单鱼王 vs 红蒂鱼王 vs 双鱼王一鱼两吃）</h2>
          <button type="button" class="btn btn-sm" data-action="close-compare">收起对比</button>
        </div>
        <div class="aegir-compare-grid">${cards}</div>
      </section>
    `;
  }

  function renderBondPills(sim) {
    const keys = ["egirShip", "skillfulShip", "kjeragShip", "victoriaShip", "steadShip", "suntShip", "maniShip", "docShip", "deputShip", "emptyShip", "raidShip", "indomShip", "soloShip"];
    const badges = keys.map((id) => {
      const bs = sim.bondStatus[id];
      if (!bs || (bs.count === 0 && id !== "egirShip" && id !== "skillfulShip")) return "";
      const tier = id === "egirShip"
        ? (sim.egirSixActive ? 2 : bs.active ? 1 : 0)
        : (bs.active ? 1 : 0);
      const statusText = id === "egirShip"
        ? (sim.egirSixActive ? (aegirState.strategyId === "band_egir" ? "6换人" : "6复活") : bs.active ? "3吞噬" : `${bs.count}/3`)
        : id === "skillfulShip" && bs.active
          ? `${sim.skillfulRadiusMode}格`
          : bs.category === "core" && bs.active ? (bs.count >= 6 ? "6人激活" : "3人激活") : `${bs.count}/${bs.minimum}`;
      return `
        <li class="covenant-badge" data-tier="${tier}" data-bond="${id}" title="${escapeHtml(bs.name)} (${bs.count}/${bs.minimum}) · ${escapeHtml(statusText)}">
          ${renderBondIcon(id, { tier, showRing: true, progress: bs.active ? 1 : bs.count / bs.minimum })}
          <span class="covenant-label">
            <span>${escapeHtml(bs.name)} <strong>${bs.distinctCount}</strong>${bs.harmonyBonus ? `<small> +${bs.harmonyBonus}</small>` : ""}</span>
          </span>
        </li>
      `;
    }).filter(Boolean).join("");
    return `<div class="covenant-bar" aria-label="阵容盟约"><span class="field-label">阵容盟约</span><ul class="covenant-list">${badges}</ul></div>`;
  }

  function renderStatusBadge(row) {
    if (row.finalStatus === "survived") {
      const ratio = row.maxHp > 0 ? Math.max(0, Math.min(100, Math.round((row.hpAfterPhaseB / row.maxHp) * 100))) : 100;
      return `<span class="aegir-status-pill is-alive" title="存活：剩余 ${aegirFormatNum(row.hpAfterPhaseB)} / ${aegirFormatNum(row.maxHp)}">
        <i class="aegir-dot"></i>存活 ${ratio}%
      </span>`;
    }
    if (row.finalStatus === "substitute") {
      return `<span class="aegir-status-pill is-sub" title="归溟幽灵鲨触发替身，不占复活/换人名额">替身</span>`;
    }
    if (row.finalStatus === "revived") {
      return `<span class="aegir-status-pill is-revived" title="6 阿戈尔原地复活（不再二次吞噬）">复活</span>`;
    }
    if (row.finalStatus === "replaced") {
      return `<span class="aegir-status-pill is-swapped" title="歌蕾蒂娅换人：由 ${escapeHtml(row.replacedByName || "")} 替补上场">→${escapeHtml(row.replacedByName || "")}</span>`;
    }
    return `<span class="aegir-status-pill is-fallen" title="被吞噬击倒离场">击倒</span>`;
  }

  function renderAegirUnitStrip(label, zone, units, sim) {
    const isGladiia = zone === "bench" && aegirState.strategyId === "band_egir";
    const metaByUid = new Map(sim.benchMeta.map((m) => [m.uid, m]));
    const hint = isGladiia
      ? ' <span class="bench-hint aegir-gladiia-inline">（歌蕾蒂娅换人：从右向左召唤可部署的阿戈尔，可拖动排序）</span>'
      : zone === "bench"
        ? ' <span class="bench-hint">（可参与含整备区优选，拖动可与棋盘互换）</span>'
        : ' <span class="bench-hint">（暂不参与战斗与含整备区优选）</span>';

    return `
      <div class="bench-section">
        <div class="field-label"><span>${label}${hint}</span></div>
        <div class="unit-pill-list ${isGladiia ? "is-gladiia-bench" : ""}" data-drop-zone="${zone}">
          ${units.length ? units.map((unit) => {
            const op = aegirGetOperator(unit.opId);
            if (!op) return "";
            const meta = zone === "bench" ? metaByUid.get(unit.uid) : null;
            const subTag = isGladiia && meta?.rightRank && meta.rightRank <= 3 ? `·替#${meta.rightRank}` : "";
            const summonedCls = meta?.summonedAt ? "is-summoned" : "";
            const qLabel = unit.quality === "elite" ? "精" : "普";
            return `
              <div class="unit-chip-wrap ${summonedCls}" data-drag-uid="${escapeHtml(unit.uid)}" data-drop-zone="${zone}">
                <button type="button" class="unit-chip ${ui.selectedUid === unit.uid ? "is-selected" : ""}"
                  data-action="select-unit" data-uid="${escapeHtml(unit.uid)}">
                  <img src="${escapeHtml(sandboxAvatar(op.id))}" alt="" loading="lazy" draggable="false" onerror="this.style.display='none'" />
                  <span>${escapeHtml(op.name)}（${qLabel}${subTag}）</span>
                </button>
                <button type="button" class="chip-remove" data-action="remove-unit" data-uid="${escapeHtml(unit.uid)}"
                  aria-label="移除${escapeHtml(op.name)}" title="移除${escapeHtml(op.name)}">×</button>
              </div>`;
          }).join("") : '<span class="strip-empty">拖入干员</span>'}
        </div>
      </div>`;
  }

  function renderBoardCard(sim) {
    const { cols, rows, map, disabledSet, highSet } = sim.boardMeta;
    const isBattlefield = Boolean(map);
    const cellUnits = new Map(sim.boardUnits.map((u) => [`${u.x},${u.y}`, u]));
    const rowByUid = new Map(sim.settlementRows.map((r) => [r.uid, r]));
    const hoveredVictims = ui.hoverUid ? new Set(sim.swallowedBy.get(ui.hoverUid) || []) : null;
    let validCellCount = 0;

    let cellsHtml = "";
    for (let y = 0; y < rows; y++) {
      for (let x = 0; x < cols; x++) {
        const key = `${x},${y}`;
        const terrain = map ? BATTLEFIELD_TERRAIN[map.tiles[y][x]] : null;
        const disabled = disabledSet.has(key);
        if (!disabled) validCellCount += 1;
        const elevated = highSet.has(key);
        const terrainClass = terrain ? `terrain-${terrain.kind}` : (elevated ? "terrain-high" : "");
        const terrainLabel = terrain ? `${terrain.label}，` : "";
        const terrainTitle = terrain ? `${terrain.label} · ${disabled ? "不可部署" : "可部署"}` : "";
        const coordinate = map ? "" : `<span class="cell-coord">${x + 1},${y + 1}</span>`;

        if (disabled) {
          if (terrain) {
            cellsHtml += terrain.kind === "void"
              ? `<div class="board-cell terrain-void" aria-hidden="true"></div>`
              : `<div class="board-cell ${terrainClass} is-disabled-cell" role="img" aria-label="(${x + 1}, ${y + 1}) ${escapeHtml(terrainLabel)}不可部署" title="${escapeHtml(terrainTitle)}"></div>`;
          } else {
            cellsHtml += `<div class="board-cell is-disabled-cell" data-action="cell-click" data-x="${x}" data-y="${y}">
              ${coordinate}
              <span>${AEGIR_ICONS.block}</span>
              <span class="cell-empty-label">禁用地形</span>
              <button type="button" class="cell-hit" aria-label="(${x + 1}, ${y + 1}) 禁用地形" ${ui.terrainEditMode ? "" : "disabled"}></button>
            </div>`;
          }
          continue;
        }

        const unit = cellUnits.get(key) || null;
        const row = unit ? rowByUid.get(unit.uid) : null;
        const rawUnit = unit ? aegirState.units.find((u) => u.uid === unit.uid) : null;
        const op = unit ? aegirGetOperator(unit.opId) : null;
        const hasSeaborn = !unit && aegirState.seaborn.enabled && aegirState.seaborn.x === x && aegirState.seaborn.y === y;
        const unitReport = unit ? sim.finalReports.get(unit.uid) : null;
        const inInspire = Boolean(unit && ui.layers.auras && unitReport && (unitReport.inspireReceived > 0 || unitReport.hpInspireReceived > 0));
        const inSkillful = Boolean(unit && ui.layers.auras && unitReport && unitReport.hasSkillful);
        const isSelected = Boolean(unit && unit.uid === ui.selectedUid);
        const isHoverVictim = Boolean(hoveredVictims && unit && hoveredVictims.has(unit.uid));
        const isHoverActor = Boolean(ui.hoverUid && unit && unit.uid === ui.hoverUid);

        let statusBorderCls = "";
        if (ui.layers.status && row) {
          if (row.finalStatus === "fallen") {
            statusBorderCls = "is-aegir-dead";
          } else if (
            row.finalStatus === "revived" ||
            row.finalStatus === "replaced" ||
            row.finalStatus === "summoned_from_bench" ||
            row.finalStatus === "substitute"
          ) {
            statusBorderCls = "is-aegir-blue";
          }
        }

        const cls = [
          "board-cell",
          "aegir-cell",
          terrainClass,
          unit || hasSeaborn ? "is-occupied" : "",
          isSelected ? "is-selected" : "",
          statusBorderCls,
          inInspire ? "is-inspire-aura" : "",
          inSkillful ? "is-skillful-aura" : "",
          isHoverVictim ? "is-hover-victim" : "",
          isHoverActor ? "is-hover-actor" : "",
        ].filter(Boolean).join(" ");

        if (!unit) {
          if (hasSeaborn) {
            cellsHtml += `
              <div class="${cls} is-seaborn-solo" data-action="cell-click" data-x="${x}" data-y="${y}" data-drop-cell="true"
                data-drag-seaborn="true"
                title="${sim.seaborn.valid ? "海嗣（随浊心斯卡蒂绑定在场 · 可直接拖拽至任意空闲可部署格）" : "海嗣当前位置无效 · 可拖拽至任意空闲可部署格"}">
                ${coordinate}
                ${terrain?.elevated ? renderAegirBattlefieldTerrain(terrain) : ""}
                <div class="avatar-wrap is-seaborn-avatar ${sim.seaborn.valid ? "" : "is-invalid"}">
                  <img class="avatar-img aegir-seaborn-img" src="${AEGIR_SEABORN_ICON}" alt="海嗣" draggable="false" />
                  ${aegirState.seaborn.pinned ? `<span class="quality-pill is-elite">锁</span>` : ""}
                </div>
                <div class="cell-unit-name">海嗣</div>
              </div>
            `;
          } else {
            cellsHtml += `
              <div class="${cls}" data-action="cell-click" data-x="${x}" data-y="${y}" data-drop-cell="true" ${terrainTitle ? `title="${escapeHtml(terrainTitle)}"` : ""}>
                ${coordinate}
                ${terrain ? renderAegirBattlefieldTerrain(terrain) : '<span class="cell-empty-label">空位</span>'}
                <button type="button" class="cell-hit" aria-label="(${x + 1}, ${y + 1}) ${escapeHtml(terrainLabel)}空位"></button>
              </div>
            `;
          }
          continue;
        }

        const isSwapped = row.finalStatus === "replaced";
        const subOp = row.replacedByUid ? aegirGetOperator(sim.summonedUnits.find((s) => s.uid === row.replacedByUid)?.opId) : null;
        const pinText = rawUnit?.pinPos && rawUnit?.pinFacing ? "位向" : rawUnit?.pinPos ? "位" : rawUnit?.pinFacing ? "向" : "";
        const bondNames = [...unit.bonds]
          .map((bid) => {
            const bName = aegirGetBond(bid)?.name || bid;
            return unit.isoBonds.has(bid) ? `${bName}·同` : bName;
          })
          .join(" / ");
        const statusSummary = row.finalStatus === "fallen"
          ? `被吞噬击倒 (${aegirFormatNum(row.maxHp)} HP / -${aegirFormatNum(row.damageTaken)})`
          : row.finalStatus === "revived"
            ? "6阿戈尔复活"
            : row.finalStatus === "substitute"
              ? "归溟幽灵鲨替身"
              : row.finalStatus === "replaced"
                ? `歌蕾蒂娅换人 → ${row.replacedByName || ""}`
                : `存活 (${aegirFormatNum(row.hpAfterPhaseB)} / ${aegirFormatNum(row.maxHp)} HP)`;

        const tooltip = `${op.name} · ${statusSummary}${row.devourFinalAtk > 0 ? ` · 吞噬 +${aegirFormatNum(row.devourFinalAtk)}` : ""}${inInspire && unitReport.inspireReceived ? ` · 攻击鼓舞 +${aegirFormatNum(unitReport.inspireReceived)}` : ""}${inInspire && unitReport.hpInspireReceived ? ` · 生命鼓舞 +${aegirFormatNum(unitReport.hpInspireReceived)}` : ""}`;

        cellsHtml += `
          <div class="${cls}" data-action="cell-click" data-x="${x}" data-y="${y}" data-cell-uid="${escapeHtml(unit.uid)}"
            data-drag-uid="${escapeHtml(unit.uid)}" data-drop-cell="true"
            title="${escapeHtml(tooltip)}">
            ${coordinate}
            ${terrain?.elevated ? renderAegirBattlefieldTerrain(terrain) : ""}
            <button type="button" class="cell-hit" aria-pressed="${Boolean(isSelected)}"
              aria-label="(${x + 1}, ${y + 1}) ${escapeHtml(terrainLabel)}${escapeHtml(op.name)}"></button>
            ${ui.layers.orderPin && row.deployOrder ? `<span class="aegir-order-badge" title="阿戈尔部署/吞噬顺位 #${row.deployOrder}">#${row.deployOrder}</span>` : ""}
            ${ui.layers.orderPin && pinText ? `<span class="aegir-pin-badge" title="已锁定：${pinText}">${AEGIR_ICONS.pin}${pinText}</span>` : ""}
            <button type="button" class="facing-badge" draggable="false" data-action="rotate-unit" data-uid="${escapeHtml(unit.uid)}"
              title="当前朝${AEGIR_DIRECTIONS[unit.facing].label}（点击顺时针旋转朝向）" aria-label="旋转 ${escapeHtml(op.name)} 朝向">
              ${AEGIR_ICONS[unit.facing]}
            </button>
            <div class="avatar-wrap ${unit.quality === "elite" ? "is-elite" : ""}">
              <span class="avatar-fallback" aria-hidden="true">${escapeHtml(op.name.slice(0, 1))}</span>
              <img class="avatar-img" src="${escapeHtml(sandboxAvatar(op.id))}" alt="" loading="lazy" draggable="false" onerror="this.style.display='none'" />
              ${unit.isoBonds.size > 0 ? `<span class="status-tag-iso">同构</span>` : ""}
              ${isSwapped && subOp ? `<img class="aegir-swap-mini" src="${escapeHtml(sandboxAvatar(subOp.id))}" alt="${escapeHtml(subOp.name)}" title="替补上场：${escapeHtml(subOp.name)}" draggable="false" />` : ""}
              <span class="quality-pill ${unit.quality === "elite" ? "is-elite" : ""}">${unit.quality === "elite" ? "精" : "普"}</span>
            </div>
            <div class="cell-unit-name">${escapeHtml(op.name)}</div>
            <div class="cell-unit-sub" title="${escapeHtml(bondNames)}">${escapeHtml(bondNames || "无盟约")}</div>
          </div>
        `;
      }
    }

    const fieldCount = sim.boardUnits.length;
    const benchCount = sim.benchUnits.length;
    const poolCount = fieldCount + benchCount;
    const maxFieldSlots = Math.min(validCellCount, sim.maxPopulation);
    const targetCount = Math.min(maxFieldSlots, poolCount);
    const extraCount = Math.max(0, poolCount - targetCount);
    const isOverPop = fieldCount > sim.maxPopulation;
    const rosterExceeds = extraCount > AEGIR_MAX_ROSTER_EXTRA_UNITS;
    const rosterNoBench = benchCount === 0 && !isOverPop;
    const rosterBtnLabel = ui.optPending
      ? "正在优选阵容…"
      : rosterExceeds
        ? `含整备区优选（超上限 ${poolCount}/${targetCount + AEGIR_MAX_ROSTER_EXTRA_UNITS}）`
        : benchCount > 0 || isOverPop
          ? `含整备区优选（${poolCount} 选 ${targetCount}）`
          : "含整备区优选阵容";

    return `
      <section class="surface-card board-card aegir-board-card">
        <div class="card-header board-header">
          <div class="board-heading">
            <h2 class="card-title">阵容棋盘</h2>
            <div class="board-preset-actions">
              <button type="button" class="btn btn-sm btn-soft" id="save-lineup" data-action="open-save-preset"
                aria-haspopup="dialog" aria-controls="preset-dialog">保存阵容</button>
            </div>
          </div>
          <p class="card-subtitle">从目录拖动干员头像到空格可直接部署，点击目录卡片加入整备区；点击棋盘干员查看详情。</p>
        </div>

        ${sim.warnings.length > 0 ? `<div class="warn-banner">${sim.warnings.map((w) => escapeHtml(w)).join("；")}</div>` : ""}

        ${renderBondPills(sim)}

        <div class="board-well">
          <div class="board-toolbar">
            <div class="board-map-controls">
              <button type="button" class="btn btn-sm" id="battlefield-map" data-action="open-battlefield-picker"
                aria-haspopup="dialog" aria-controls="battlefield-dialog">地图选择</button>
            ${map ? `<button type="button" class="btn btn-sm ${map.mirrored ? "btn-mint-soft" : ""}" data-action="mirror-map" aria-pressed="${map.mirrored}" title="左右翻转战场和阵容">左右镜像</button>` : ""}
              <span class="map-current">${escapeHtml(map?.name || "自定义棋盘")}</span>
              ${map ? "" : `<div class="board-size-controls">
                ${renderStepper("inp-board-cols", "boardCols", cols, 2, 8, "棋盘列数", true)}
                <span aria-hidden="true">×</span>
                ${renderStepper("inp-board-rows", "boardRows", rows, 2, 8, "棋盘行数", true)}
              </div>`}
              ${aegirState.seaborn.enabled ? `
                <button type="button" class="btn btn-sm" data-action="auto-seaborn" title="取消海嗣手动锁定并自动选点">海嗣自动</button>
              ` : ""}
            </div>

            <div style="display:flex;flex-wrap:wrap;gap:0.35rem;align-items:center;">
              ${map ? "" : `<button type="button" class="btn btn-sm ${ui.terrainEditMode ? "btn-danger-soft" : ""}"
                data-action="toggle-terrain-mode">
                ${AEGIR_ICONS.block}
                <span>${ui.terrainEditMode ? "完成地形标记" : "标记禁用格"}</span>
              </button>`}
              <button type="button" class="btn btn-sm" data-action="undo-board"
                ${undoStack.length && !ui.optPending ? "" : "disabled"}
                title="${undoStack.length ? "撤销上一步操作 (Ctrl/⌘+Z)" : "暂无可撤销的操作"}">
                ${AEGIR_ICONS.undo}
                <span>撤销</span>
              </button>
              <button type="button" class="btn btn-sm" data-action="clear-board">清空阵容</button>
            </div>
            <span class="pop-badge ${isOverPop ? "is-over" : ""}">在场 ${fieldCount} / ${sim.maxPopulation} 人</span>
          </div>

          <div class="aegir-layer-bar">
            <div class="aegir-layer-toggles" role="group" aria-label="可视化图层">
              <button type="button" class="aegir-layer-btn ${ui.layers.chains ? "is-on" : ""}" data-action="toggle-layer" data-layer="chains">吞噬链路</button>
              <button type="button" class="aegir-layer-btn ${ui.layers.orderPin ? "is-on" : ""}" data-action="toggle-layer" data-layer="orderPin">顺位/锁定</button>
              <button type="button" class="aegir-layer-btn ${ui.layers.status ? "is-on" : ""}" data-action="toggle-layer" data-layer="status">生死边框</button>
              <button type="button" class="aegir-layer-btn ${ui.layers.auras ? "is-on" : ""}" data-action="toggle-layer" data-layer="auras">鼓舞/灵巧</button>
            </div>
          </div>

          <div class="${isBattlefield ? "battlefield-frame" : ""}">
            <div class="board-scroll">
              <div class="aegir-board-stage" id="aegir-board-stage">
                <div class="board-grid${isBattlefield ? ` is-battlefield${map.cols > 2 && map.tiles.every((row) => "ES-".includes(row[0]) && "ES-".includes(row[map.cols - 1])) ? " has-edge-gates" : ""}${map.mirrored ? " is-mirrored" : ""}` : ""} aegir-board-grid"
                  id="aegir-board-grid" style="--board-columns:${cols};">
                  ${isBattlefield ? renderAegirBattlefieldDevices(map) : ""}
                  ${cellsHtml}
                </div>
                <svg class="aegir-svg-overlay" id="aegir-svg-overlay" aria-hidden="true"></svg>
              </div>
            </div>
            ${isBattlefield ? `<ul class="battlefield-legend" aria-label="地形图例">
              <li><i class="terrain-ground"></i>地面</li>
              <li><i class="terrain-high"></i>高台</li>
              <li><i class="terrain-obstacle"></i>不可部署</li>
              <li><i class="terrain-goal"></i>蓝门</li>
              <li><i class="terrain-spawn"></i>红门</li>
            </ul>` : ""}
          </div>

          <div class="aegir-board-legend">
            <span><i class="lg-box lg-dead"></i>红框：击倒</span>
            <span><i class="lg-box lg-blue"></i>蓝框：复活/替换/替身</span>
            <span><i class="lg-box lg-prism"></i>头像流光：受到鼓舞</span>
            <span><i class="lg-dot lg-carry"></i>克莱门莎链</span>
            <span><i class="lg-dot lg-skadi"></i>红蒂链</span>
            <span><i class="lg-dot lg-shared"></i>双鱼王共用</span>
            <span class="aegir-legend-tip">点击格角箭头或按 R / 方向键旋转</span>
          </div>

          ${renderAegirUnitStrip("整备区", "bench", sim.benchUnits, sim)}
          ${renderAegirUnitStrip("待摆放干员", "board", sim.unplacedBoardUnits, sim)}
        </div>

        <div class="opt-panel">
          <div class="opt-actions">
            <button type="button" class="btn btn-soft btn-block" id="btn-run-optimize" data-action="optimize-board"
              ${fieldCount === 0 || ui.optPending ? "disabled" : ""}
              title="仅优化当前已在棋盘上的干员站位、朝向与海嗣选点">
              ${AEGIR_ICONS.spark}
              <span>优化场上站位</span>
            </button>
            <button type="button" class="btn btn-primary btn-block" data-action="optimize-roster"
              ${poolCount === 0 || rosterNoBench || ui.optPending ? "disabled" : ""}
              title="${
                rosterNoBench
                  ? "整备区暂无备选干员，可直接优化场上站位"
                  : rosterExceeds
                    ? `场上与整备区共 ${poolCount} 人，最多支持超出人口上限 ${AEGIR_MAX_ROSTER_EXTRA_UNITS} 名备选`
                    : `从场上与整备区共 ${poolCount} 人中选出最优 ${targetCount} 人上场并优化站位（不含待摆放干员）`
              }">
              ${AEGIR_ICONS.spark}
              <span>${escapeHtml(rosterBtnLabel)}</span>
            </button>
          </div>
          ${ui.optNotice ? `<div class="opt-feedback${ui.optTone === "warn" ? " is-warn" : ""}">${escapeHtml(ui.optNotice)}</div>` : ""}
        </div>
      </section>
    `;
  }

  function renderResultSummaryCard(sim) {
    const clemntUid = findClemntUid(aegirState.units);
    const tr = clemntUid ? sim.finalReports.get(clemntUid) || null : null;
    const tu = clemntUid ? sim.boardUnits.find((u) => u.uid === clemntUid) || null : null;
    const inspireProviders = sim.inspireProviders || sim.skadiDetails || [];
    const clemntDps = tr ? computeAegirClemntDps(sim) : null;

    let heroHtml = "";
    if (tr) {
      const total = Math.max(1, tr.effectiveTotalAtk);
      const ownW = Math.max(0, Math.min(100, (tr.ownPanelAtk / total) * 100));
      const devourW = Math.max(0, Math.min(100, (tr.devourFinalAtk / total) * 100));
      const inspireW = Math.max(0, Math.min(100, (tr.inspireReceived / total) * 100));
      const statusText = tr.finalStatus === "survived" ? "存活" : tr.finalStatus === "substitute" ? "替身" : tr.finalStatus === "revived" ? "6阿戈尔复活" : "整备换上场";
      const inspireLegendLabel = tr.inspireSourceKind === "cetsyr"
        ? "魔王鼓舞"
        : tr.inspireSourceKind === "skadi2"
          ? "红蒂鼓舞"
          : (sim.cetsyrSkill === "s2" && sim.cetsyrDetails?.length && !sim.skadiDetails?.length ? "魔王鼓舞" : "鼓舞加算");
      const inspireMathLines = inspireProviders.length
        ? inspireProviders.map((p) => {
            const stTxt = p.finalStatus === "survived" ? "存活" : p.finalStatus === "revived" ? "复活·吞噬清零" : "换上场·吞噬清零";
            const isChosen = (p.inspireStat === "hp" ? tr.hpInspireSourceUid : tr.inspireSourceUid) === p.uid;
            const covers = p.unionTiles.has(`${tr.x},${tr.y}`);
            const tag = isChosen ? "生效·最高" : covers ? "覆盖·未叠加" : "未覆盖";
            if (p.inspireStat === "hp") return `${escapeHtml(p.name)}(S3·${stTxt}) 最大生命 ${aegirFormatNum(p.inspireBase)} × ${aegirFormatPct(p.ratio)} = +${aegirFormatNum(p.inspireAmount)} 生命 [${tag}]`;
            return `${escapeHtml(p.name)}(${p.skill.toUpperCase()}·${stTxt}) (${aegirFormatNum(p.ownBareCultivatedAtk)}${p.victoriaAtk ? ` × (1 + ${aegirFormatPct(p.victoriaAtk)} 六维)` : ""} + ${aegirFormatNum(p.devourAtk)}) × ${aegirFormatPct(p.ratio)} = +${aegirFormatNum(p.inspireAmount)} [${tag}]`;
          }).join("；")
        : "场上无在场浊心斯卡蒂或魔王";

      heroHtml = `
        <div class="aegir-kpi-head">
          <div class="aegir-kpi-metric aegir-kpi-atk-hero">
            <div class="aegir-kpi-label">克莱门莎 · 终态总有效攻击力</div>
            <div class="aegir-kpi-number">${aegirFormatNum(tr.effectiveTotalAtk)}</div>
          </div>
          <div class="aegir-kpi-metric aegir-kpi-dps-hero" title="按 克莱门莎 S3 模型测算，目标为空白测试木桩（0 防御 / 0 法抗 / 0 元素抗性）">
            <div class="aegir-kpi-label">空白木桩 DPS</div>
            <div class="aegir-kpi-number">${clemntDps ? aegirFormatNum(clemntDps.dps) : "—"}</div>
          </div>
        </div>

        <div class="aegir-kpi-subrow">
          <span>全队总攻 <strong>${aegirFormatNum(sim.teamTotalEffectiveAtk)}</strong></span>
          <span class="aegir-kpi-disclaimer">理论近似值，以游戏内实际为准</span>
          ${clemntDps ? `<span>${clemntDps.seconds}s 总伤 <strong>${aegirFormatNum(clemntDps.damage)}</strong></span>` : ""}
          ${tr.inspireOverlapCount >= 2 ? `<span class="aegir-kpi-note" title="多名吟游者同时覆盖时仅取最高鼓舞，不叠加">多源鼓舞取最高（${escapeHtml(tr.inspireSourceName || "")}）</span>` : ""}
        </div>

        <div class="aegir-breakdown-bar" role="img" aria-label="攻击力组成：自身 ${aegirFormatNum(tr.ownPanelAtk)}，吞噬 ${aegirFormatNum(tr.devourFinalAtk)}，鼓舞 ${aegirFormatNum(tr.inspireReceived)}">
          <span class="seg-own" style="width:${ownW.toFixed(1)}%"></span>
          <span class="seg-devour" style="width:${devourW.toFixed(1)}%"></span>
          <span class="seg-inspire" style="width:${inspireW.toFixed(1)}%"></span>
        </div>
        <div class="aegir-breakdown-legend">
          <span><i class="lg-dot lg-own"></i>自身面板 <strong>${aegirFormatNum(tr.ownPanelAtk)}</strong></span>
          <span><i class="lg-dot lg-carry"></i>吞噬加算 <strong>+${aegirFormatNum(tr.devourFinalAtk)}</strong></span>
          <span><i class="lg-dot lg-skadi"></i>${inspireLegendLabel} <strong>+${aegirFormatNum(tr.inspireReceived)}</strong></span>
        </div>

        <div class="aegir-capsule-row">
          ${tr.hpInspireReceived ? `<span class="aegir-capsule is-mint">魔王 S3 · 最大生命 ${aegirFormatNum(tr.effectiveMaxHp)}（+${aegirFormatNum(tr.hpInspireReceived)}）</span>` : ""}
          <span class="aegir-capsule ${tr.hasSkillful ? "is-mint" : "is-muted"}">
            灵巧：${tr.hasSkillful ? `已覆盖 +${tr.skillfulAspdReceived} 速` : (sim.skillfulActive ? "未覆盖" : "未激活")}
          </span>
          <span class="aegir-capsule ${tr.totalAspdBonus > 0 ? "is-mint" : ""}" title="有效攻速 ${tr.effectiveAspd}（上限 600）">总攻速 ${tr.totalAspdBonus >= 0 ? `+${tr.totalAspdBonus}` : tr.totalAspdBonus}</span>
          <span class="aegir-capsule">阻挡 ${tr.finalBlock}</span>
          <span class="aegir-capsule is-alive">${statusText}</span>
          <span class="aegir-capsule">本回合吞噬 +${sim.totalAegirStacksGained} 层</span>
          ${tr.clemntWaterRecoveryPct > 0 ? `<span class="aegir-capsule is-mint">侵蚀冷却恢复 +${tr.clemntWaterRecoveryPct}%</span>` : ""}
          ${tr.ulpiaAtkPct > 0 ? `<span class="aegir-capsule is-amber">乌尔比安攻 +${aegirFormatPct(tr.ulpiaAtkPct)}</span>` : ""}
          ${tr.underflowAspdReceived > 0 ? `<span class="aegir-capsule is-mint">深巡速 +${tr.underflowAspdReceived}</span>` : ""}
          ${tr.ghost2SpBonus > 0 ? `<span class="aegir-capsule is-sub">归鲨回技 +${tr.ghost2SpBonus}</span>` : ""}
        </div>

        <div class="aegir-math-fold">
          <button type="button" class="aegir-fold-btn" data-action="toggle-carry-math">
            ${ui.showCarryMath ? "▾ 收起克莱门莎逐项公式明细" : "▸ 展开克莱门莎逐项公式明细（白值 / 吞噬来源 / 鼓舞 / 木桩 DPS）"}
          </button>
          ${ui.showCarryMath ? `
            <div class="aegir-math-body">
              <div><strong>自身面板：</strong>基础练度白值 ${aegirFormatNum(tr.basePanelAtk)} × (1 + ${aegirFormatPct(tr.totalAtkPct)}) = ${aegirFormatNum(tr.ownPanelAtk)}
                ${tr.atkPctSources.length ? `<small>（${tr.atkPctSources.map((s) => `${s.label} +${aegirFormatPct(s.value)}`).join("，")}）</small>` : ""}
              </div>
              <div><strong>吞噬来源（×${aegirState.units.find((u) => u.uid === tr.uid)?.cultivate ? CULTIVATE_PRESETS[aegirState.units.find((u) => u.uid === tr.uid).cultivate].atk.toFixed(2) : "1.10"} 练度最终加算）：</strong>
                ${tr.devourBreakdown.length
                  ? tr.devourBreakdown.map((d) => `${escapeHtml(d.name)}(纯白 ${d.bareAtk} → +${aegirFormatNum(d.contributedAtk)})`).join("、")
                  : "无"}
              </div>
              <div><strong>吟游者鼓舞（红蒂/魔王同类取最高，不叠加）：</strong>${inspireMathLines}</div>
              ${tr.kjeragMultiplier > 1 ? `<div>谢拉格 · ${sim.cold === "cold" ? "持续寒冷" : "无寒冷"} · 伤害倍率 ×${tr.kjeragMultiplier.toFixed(2)}</div>` : ""}
              ${tr.victoriaMultiplier > 1 ? `<div>维多利亚 · 携带装备 · 伤害倍率 ×${tr.victoriaMultiplier.toFixed(3)}</div>` : ""}
              ${clemntDps ? `
                <div><strong>空白木桩 DPS（S3 · 0 防 / 0 法抗 / 0 元素抗）：</strong>
                  ${aegirFormatNum(clemntDps.dps)} / 秒（${clemntDps.seconds} 秒累计 ${aegirFormatNum(clemntDps.damage)}，有效攻速 ${Math.round(clemntDps.effectiveSpeed)}，侵蚀爆条 ${clemntDps.breaks} 次）
                </div>
              ` : ""}
            </div>
          ` : ""}
        </div>
      `;
    } else if (tu) {
      heroHtml = `
        <div class="aegir-dead-alert">
          <strong>克莱门莎在吞噬阶段被击倒${tu.finalStatus === "replaced" ? "并被整备区替补替换" : "且未能复活"}！</strong>
          <p>请调整站位朝向、提高阿戈尔层数（增加生命上限）、启用 6 阿戈尔复活，或直接点击「优化场上站位」。</p>
        </div>
      `;
    } else {
      heroHtml = `
        <div class="aegir-empty-hint">
          当前棋盘尚未部署「克莱门莎」。可从下方干员目录拖动克莱门莎到棋盘上，或从整备区拖入棋盘。
        </div>
      `;
    }

    const rowsHtml = sim.settlementRows.map((r) => `
      <tr class="${r.opId === AEGIR_CLEMNT_ID ? "is-carry-row" : ""} ${r.uid === ui.selectedUid ? "is-sel-row" : ""}" data-action="select-unit" data-uid="${escapeHtml(r.uid)}">
        <td class="col-ord">${r.deployOrder ? `#${r.deployOrder}` : (r.finalStatus === "summoned_from_bench" ? "替" : "—")}</td>
        <td class="col-name"><strong>${escapeHtml(r.name)}</strong></td>
        <td class="col-eat">${r.swallowedNames.length ? escapeHtml(r.swallowedNames.join("、")) : "—"}</td>
        <td class="col-num">${r.devourFinalAtk > 0 ? `+${aegirFormatNum(r.devourFinalAtk)}` : (r.phaseADevourAtk > 0 ? `<s title="阵亡清零">+${aegirFormatNum(r.phaseADevourAtk)}</s>` : "0")}</td>
        <td class="col-hp">${aegirFormatNum(r.openingHp)}<small class="${r.phaseBStatus === "fallen" ? "text-danger" : ""}">-${aegirFormatNum(r.damageTaken)}</small>${r.hpInspireReceived ? `<small>开技 +${aegirFormatNum(r.hpInspireReceived)}</small>` : ""}</td>
        <td class="col-status">${renderStatusBadge(r)}</td>
      </tr>
    `).join("");

    return `
      <section class="surface-card aegir-kpi-card">
        ${heroHtml}
        <div class="aegir-settlement-wrap">
          <button type="button" class="aegir-fold-btn" data-action="toggle-settlement">
            ${ui.showSettlement ? "▾ 收起吞噬与生死结算明细表" : "▸ 展开吞噬与生死结算明细表"}（${sim.settlementRows.length} 人）
          </button>
          ${ui.showSettlement ? `
            <p class="bench-hint">开战层数固定 · 助力${sim.bondStatus.deputShip.active ? sim.deputStacks + " 层" : "未激活"} · 协防${sim.bondStatus.emptyShip.active ? "减伤 20%" : "未激活"}</p>
            <div class="aegir-table-scroll">
              <table class="aegir-table">
                <thead>
                  <tr>
                    <th>顺位</th>
                    <th>干员</th>
                    <th>吞噬目标</th>
                    <th>吞噬攻</th>
                    <th>初始血量/伤害</th>
                    <th>归宿</th>
                  </tr>
                </thead>
                <tbody>${rowsHtml || '<tr><td colspan="6" class="aegir-empty-hint">暂无结算记录</td></tr>'}</tbody>
              </table>
            </div>
            ${sim.settlementRows.filter(r => r.hitsTaken).map(r => `
              <details class="aegir-hit-details">
                <summary>${escapeHtml(r.name)} · 防御 ${aegirFormatNum(r.defense)} · 每口约 ${aegirFormatNum(r.hitDamage)}${r.moduleReviveHit ? " · 模组免死" : ""}</summary>
                <div>逐口剩余生命　${r.hitHistory.map((hp, i) => (r.moduleReviveHit === i + 1 ? "免死后 " : "") + hp).join(" → ")}${r.hitsCancelled ? "（后续 " + r.hitsCancelled + " 次取消）" : ""}</div>
                ${r.firstLifeStacks === null ? "" : `<div>首条命扛住全部 ${r.markedByUids.length} 口需 ${r.firstLifeStacks} 层阿戈尔</div>`}
              </details>
            `).join("")}
          ` : ""}
        </div>
      </section>
    `;
  }

  function renderInspectorCard(sim) {
    const rawUnit = aegirState.units.find((u) => u.uid === ui.selectedUid) || null;
    if (!rawUnit) {
      return `
        <aside class="surface-card col-inspector aegir-inspector-card" aria-labelledby="inspector-title">
          <div class="card-header"><h2 class="card-title" id="inspector-title">干员配置</h2></div>
          <p class="inspector-empty">点击棋盘、整备区或待摆放干员进行配置（普通/精锐、锁定、练度、潜能、模组与同构体转职）。</p>
        </aside>
      `;
    }
    const op = aegirGetOperator(rawUnit.opId);
    const st = aegirGetOpStats(rawUnit.opId);
    if (!op || !st) return "";

    const isConfigurable = AEGIR_CONFIGURABLE_SET.has(op.id);
    const coreMeta = AEGIR_OPERATOR_META[op.id] || null;
    const isPlaced = rawUnit.zone === "board" && Number.isInteger(rawUnit.x) && Number.isInteger(rawUnit.y);
    const maxModLv = getMaxModuleLevel(op.tier, rawUnit.quality === "elite" ? "elite" : "normal");
    const hasIso = rawUnit.equipment.includes(AEGIR_ISOMORPHISM_ID);
    const hasAegirTransfer = hasIso && rawUnit.equipment.some((id) => AEGIR_EQUIP_MAP.get(id)?.grantsBond === "egirShip");
    const hasSkillfulTransfer = hasIso && rawUnit.equipment.some((id) => AEGIR_EQUIP_MAP.get(id)?.grantsBond === "skillfulShip");

    const curReport = sim.finalReports.get(rawUnit.uid) || null;
    const bareAtk = st[rawUnit.quality === "elite" ? "elite" : "normal"].atk;
    const bareHp = st[rawUnit.quality === "elite" ? "elite" : "normal"].hp;

    const cultivateOpts = AEGIR_CULTIVATE_OPTIONS.map((c) => [c.id, c.label]);
    const potOpts = [1, 2, 3, 4, 5, 6].map((p) => [String(p), `潜能 ${p}`]);
    const modOpts = [
      ["", "无模组"],
      ...st.mods.map((m) => [m.code, `${m.code} · ${m.name}`]),
    ];
    const modLvOpts = Array.from({ length: maxModLv + 1 }, (_, lv) => [String(lv), lv === 0 ? "未装配" : `Stage ${lv}`]);

    const equipOpts = aegirBuildAllEquipmentOptions();

    const equipSlotsHtml = [0, 1].map((slotIdx) => {
      const curId = rawUnit.equipment[slotIdx] || "";
      const eq = curId ? AEGIR_EQUIP_MAP.get(curId) : null;
      const icon = eq ? aegirEquipIcon(curId) : "";
      const triggerContent = eq
        ? `${icon ? `<img class="dps-equip-icon" src="${escapeHtml(icon)}" alt="">` : ""}
           <span class="dps-equip-text"><strong>${escapeHtml(aegirEquipLabel(curId))}</strong></span>`
        : '<span class="dps-equip-empty"><span aria-hidden="true">+</span> 添加装备</span>';
      const variantPair = curId ? aegirEquipVariantPair(curId) : null;
      const variantToggle = variantPair
        ? `<div class="segmented aegir-equip-quality" role="group" aria-label="装备槽 ${slotIdx + 1} 品质">
            <button type="button" class="${curId === variantPair.baseId ? "is-active" : ""}" data-action="unit-equip-variant" data-slot="${slotIdx}" data-eq-id="${escapeHtml(variantPair.baseId)}">基础</button>
            <button type="button" class="${curId === variantPair.advancedId ? "is-active" : ""}" data-action="unit-equip-variant" data-slot="${slotIdx}" data-eq-id="${escapeHtml(variantPair.advancedId)}">进阶</button>
          </div>`
        : "";
      const selectHtml = renderCustomSelect(
        `sel-unit-equip-${slotIdx}`,
        `装备槽 ${slotIdx + 1}`,
        curId,
        equipOpts,
        { change: `unitEquip:${slotIdx}`, search: true, placeholder: "添加装备", triggerContent }
      );
      return `<div class="dps-slot aegir-equip-slot">${selectHtml}${variantToggle}</div>`;
    }).join("");

    const avatarQuality = rawUnit.quality === "elite" ? "elite" : "normal";

    return `
      <aside class="surface-card col-inspector aegir-inspector-card" aria-labelledby="inspector-title" data-uid="${escapeHtml(rawUnit.uid)}">
        <div class="card-header"><h2 class="card-title" id="inspector-title">干员配置</h2></div>
        <div class="aegir-insp-head">
          <div class="aegir-insp-ident">
            <button type="button" class="aegir-insp-avatar-btn ${rawUnit.quality === "elite" ? "is-elite" : ""}"
              data-db-ref="#op=${encodeURIComponent(op.id)}" data-quality="${avatarQuality}"
              aria-haspopup="dialog" aria-label="点击查看 ${escapeHtml(op.name)} 规程数据库详情"
              title="点击查看 ${escapeHtml(op.name)} 规程数据库详情（弹窗）">
              <img src="${escapeHtml(sandboxAvatar(op.id))}" alt="${escapeHtml(op.name)}" class="aegir-insp-avatar" draggable="false" />
              <span class="aegir-insp-avatar-badge" aria-hidden="true">${AEGIR_ICONS.book}</span>
            </button>
            <div>
              <div class="aegir-insp-title-row">
                <strong class="aegir-insp-name">${escapeHtml(op.name)}${op.id === AEGIR_PITH_ID ? "（Pith）" : ""}</strong>
                <span class="aegir-tier-tag">${op.tier}阶</span>
                <span class="aegir-pos-tag">${st.position === "RANGED" ? "远程" : "近战"}</span>
              </div>
              <div class="aegir-insp-sub">
                白攻 ${bareAtk} · 白血 ${bareHp}
                ${curReport ? ` · 终攻 <strong>${aegirFormatNum(curReport.effectiveTotalAtk)}</strong>` : ""}
              </div>
            </div>
          </div>
        </div>

        ${coreMeta ? `<div class="aegir-core-note"><strong>${escapeHtml(coreMeta.role)}：</strong>${escapeHtml(coreMeta.summary)}</div>` : ""}

        <div class="aegir-insp-controls">
          <div class="aegir-insp-row">
            <div class="seg-group" role="group" aria-label="品质">
              <button type="button" class="seg-btn ${rawUnit.quality === "initial" ? "is-active" : ""}" data-action="unit-quality" data-quality="initial">普通</button>
              <button type="button" class="seg-btn ${rawUnit.quality === "elite" ? "is-active" : ""}" data-action="unit-quality" data-quality="elite">精锐</button>
            </div>
            ${isPlaced ? `
              <div class="seg-group" role="group" aria-label="朝向">
                ${["up", "right", "down", "left"].map((d) => `
                  <button type="button" class="seg-btn ${rawUnit.facing === d ? "is-active" : ""}" data-action="unit-facing" data-facing="${d}" title="朝${AEGIR_DIRECTIONS[d].label}">${AEGIR_ICONS[d]}</button>
                `).join("")}
              </div>
            ` : ""}
          </div>

          ${isPlaced ? `
            <div class="aegir-insp-row">
              <button type="button" class="btn btn-sm ${rawUnit.pinPos ? "btn-mint-soft" : ""}" data-action="toggle-pin-pos">
                ${AEGIR_ICONS.pin} ${rawUnit.pinPos ? "已锁位置" : "锁定位置"}
              </button>
              <button type="button" class="btn btn-sm ${rawUnit.pinFacing ? "btn-mint-soft" : ""}" data-action="toggle-pin-facing">
                ${AEGIR_ICONS.rotate} ${rawUnit.pinFacing ? "已锁朝向" : "锁定朝向"}
              </button>
            </div>
          ` : ""}

          <div class="aegir-field-col">
            <span class="field-label">自持有练度</span>
            ${renderCustomSelect("sel-unit-cultivate", "自持有练度", rawUnit.cultivate, cultivateOpts, { change: "unitField:cultivate" })}
          </div>

          ${isConfigurable ? `
            <div class="aegir-field-col">
              <span class="field-label">潜能（仅影响自身面板）</span>
              ${renderCustomSelect("sel-unit-potential", "潜能", String(rawUnit.potential), potOpts, { change: "unitField:potential" })}
            </div>
            <div class="aegir-field-col">
              <span class="field-label">模组选择（上限 ${maxModLv} 级）</span>
              ${maxModLv > 0
                ? renderCustomSelect("sel-unit-moduleCode", "模组选择", rawUnit.moduleCode || "", modOpts, { change: "unitField:moduleCode" })
                : `<div class="aegir-static-pill">普通品质不可装配模组</div>`}
            </div>
            ${maxModLv > 0 && rawUnit.moduleCode ? `
              <div class="aegir-field-col">
                <span class="field-label">模组等级</span>
                ${renderCustomSelect("sel-unit-moduleLevel", "模组等级", String(rawUnit.moduleLevel), modLvOpts, { change: "unitField:moduleLevel" })}
              </div>
            ` : ""}
          ` : `
            <div class="aegir-field-col">
              <span class="field-label">鱼粮口径</span>
              <div class="aegir-static-pill">被吞噬贡献纯白值 ${bareAtk}</div>
            </div>
          `}

          <div class="aegir-equip-section">
            <span class="field-label">装备栏（最多 2 格） & 同构体转职</span>
            <div class="aegir-transfer-row">
              <button type="button" class="btn btn-sm ${hasAegirTransfer ? "btn-mint-soft" : ""}" data-action="toggle-transfer" data-bond="egirShip">
                ${hasAegirTransfer ? "✓ 已转【阿戈尔】" : "+ 转【阿戈尔】"}
              </button>
              <button type="button" class="btn btn-sm ${hasSkillfulTransfer ? "btn-mint-soft" : ""}" data-action="toggle-transfer" data-bond="skillfulShip">
                ${hasSkillfulTransfer ? "✓ 已转【灵巧】" : "+ 转【灵巧】"}
              </button>
              ${["kjeragShip","victoriaShip"].map(id => {
                const on = hasIso && rawUnit.equipment.some(eq => AEGIR_EQUIP_MAP.get(eq)?.grantsBond === id);
                return `<button type="button" class="btn btn-sm ${on ? "btn-mint-soft" : ""}" data-action="toggle-transfer" data-bond="${id}">${on ? "✓ 已转" : "+ 转"}【${aegirGetBond(id).name}】</button>`;
              }).join("")}
            </div>
            <div class="dps-equip-grid aegir-equip-grid">${equipSlotsHtml}</div>
          </div>

          <div class="aegir-insp-footer">
            <button type="button" class="btn btn-sm" data-action="toggle-zone">
              ${isPlaced ? "移至整备区" : "部署至棋盘"}
            </button>
            <button type="button" class="btn btn-sm btn-danger-soft" data-action="remove-unit" data-uid="${escapeHtml(rawUnit.uid)}">
              ${AEGIR_ICONS.trash} 移出
            </button>
          </div>
        </div>
      </aside>
    `;
  }

  function matchingAegirCatalogOperators() {
    const q = ui.catalogQuery.trim().toLowerCase();
    const bondFilter = ui.catalogBond;
    const coreOrder = new Map(AEGIR_CORE_IDS.map((id, i) => [id, i]));

    let ops = GAME_DATA.operators.filter((op) => Object.prototype.hasOwnProperty.call(OP_STATS, op.id));
    if (bondFilter) {
      ops = ops.filter((op) => op.states.elite.bonds.includes(bondFilter) || op.states.initial.bonds.includes(bondFilter));
    }
    if (ui.catalogFilter === "aegir") {
      ops = ops.filter((op) => AEGIR_CORE_SET.has(op.id));
    } else if (ui.catalogFilter === "skillful") {
      ops = ops.filter((op) => op.states.initial.bonds.includes("skillfulShip") || op.states.elite.bonds.includes("skillfulShip"));
    } else if (ui.catalogFilter === "high_atk") {
      ops = ops.filter((op) => OP_STATS[op.id].elite.atk >= 850);
    } else if (ui.catalogFilter === "harmony") {
      ops = ops.filter((op) => op.states.initial.bonds.includes("maniShip"));
    }

    if (q) {
      ops = GAME_DATA.operators.filter((op) => {
        if (!Object.prototype.hasOwnProperty.call(OP_STATS, op.id)) return false;
        if (bondFilter && !op.states.elite.bonds.includes(bondFilter)) return false;
        const inName = op.name.toLowerCase().includes(q);
        const inAlias = (op.aliases || []).some((a) => a.toLowerCase().includes(q));
        const inBond = op.states.elite.bonds.some((bid) => (aegirGetBond(bid)?.name || "").toLowerCase().includes(q));
        return inName || inAlias || inBond;
      });
    }

    ops.sort((a, b) => {
      if (ui.catalogFilter === "high_atk") {
        return OP_STATS[b.id].elite.atk - OP_STATS[a.id].elite.atk;
      }
      const ca = coreOrder.has(a.id) ? coreOrder.get(a.id) : 999;
      const cb = coreOrder.has(b.id) ? coreOrder.get(b.id) : 999;
      if (ca !== cb) return ca - cb;
      return OP_STATS[b.id].elite.atk - OP_STATS[a.id].elite.atk;
    });

    return ops;
  }

  function renderCatalogCards(filtered) {
    if (!filtered.length) return '<p class="catalog-empty">没有匹配的干员</p>';
    return filtered.map((op) => {
      const bondText = op.states.elite.bonds.map((bid) => aegirGetBond(bid)?.name || bid).join(" · ");
      return `
        <button type="button" class="op-card-btn"
          data-action="add-operator" data-op="${escapeHtml(op.id)}" data-drag-op="${escapeHtml(op.id)}"
          title="加入整备区：${escapeHtml(op.name)}（可直接拖至棋盘空格部署）">
          <span class="catalog-avatar">
            <span class="avatar-fallback" aria-hidden="true">${escapeHtml(op.name.slice(0, 1))}</span>
            <img src="${escapeHtml(sandboxAvatar(op.id))}" alt="" loading="lazy" draggable="false" onerror="this.style.display='none'" />
          </span>
          <div class="op-card-info">
            <div class="op-card-name">${escapeHtml(op.name)}${op.id === AEGIR_PITH_ID ? "（Pith）" : ""} <span class="op-tier">${op.tier}阶</span></div>
            <div class="op-card-bonds">${escapeHtml(bondText || "无原生盟约")}</div>
          </div>
        </button>`;
    }).join("");
  }

  function renderCatalogCard() {
    const filtered = matchingAegirCatalogOperators();
    const q = ui.catalogQuery.trim();

    return `
      <section class="surface-card picker-panel" aria-labelledby="picker-title">
        <div class="section-bar picker-heading">
          <h2 class="section-title" id="picker-title">干员目录</h2>
          <span id="picker-count" class="picker-count">${filtered.length} 名干员</span>
        </div>
        <div class="picker-fields">
          ${renderSearchField("aegir-catalog-search", "搜索干员名或简称", ui.catalogQuery)}
          ${renderCustomSelect("sel-picker-bond", "按盟约筛选干员", ui.catalogBond, [
            ["", "全部盟约"], ...GAME_DATA.bonds.map((b) => [b.id, b.name]),
          ], { search: true, change: "pickerBond" })}
        </div>
        <div class="picker-filters">
          ${[
            ["aegir", "阿戈尔"],
            ["skillful", "灵巧"],
            ["high_atk", "高攻鱼粮"],
            ["harmony", "调和"],
            ["all", "全部干员"],
          ].map(([id, label]) => `
            <button type="button" class="filter-tab ${ui.catalogFilter === id && !q ? "is-active" : ""}"
              aria-pressed="${ui.catalogFilter === id && !q}"
              data-action="set-catalog-filter" data-filter="${id}">${label}</button>
          `).join("")}
        </div>
        <div class="op-catalog-grid" id="operator-catalog">
          ${renderCatalogCards(filtered)}
        </div>
      </section>
    `;
  }

  function updateCatalogSearchInPlace(field, composing) {
    ui.catalogQuery = field.value;
    const clearBtn = field.closest(".search-field")?.querySelector("[data-clear-search]");
    if (clearBtn) clearBtn.hidden = !field.value;
    if (composing) return;
    const filtered = matchingAegirCatalogOperators();
    const catalog = document.getElementById("operator-catalog");
    if (catalog) {
      catalog.innerHTML = renderCatalogCards(filtered);
      catalog.scrollTop = 0;
    }
    const countEl = document.getElementById("picker-count");
    if (countEl) countEl.textContent = `${filtered.length} 名干员`;
  }

  function drawDevourSvgOverlay(sim) {
    const svg = document.getElementById("aegir-svg-overlay");
    const stage = document.getElementById("aegir-board-stage");
    if (!svg || !stage) return;

    if (!ui.layers.chains || !sim.egirActive || sim.devourEdges.length === 0) {
      svg.innerHTML = "";
      return;
    }

    const stageRect = stage.getBoundingClientRect();
    if (stageRect.width === 0 || stageRect.height === 0) return;

    svg.setAttribute("viewBox", `0 0 ${stageRect.width} ${stageRect.height}`);
    svg.setAttribute("width", String(stageRect.width));
    svg.setAttribute("height", String(stageRect.height));

    const centers = new Map();
    for (const el of stage.querySelectorAll("[data-cell-uid]")) {
      const uid = el.dataset.cellUid;
      const r = el.getBoundingClientRect();
      centers.set(uid, {
        x: r.left - stageRect.left + r.width / 2,
        y: r.top - stageRect.top + r.height / 2,
      });
    }

    const uniqueEdges = new Map();
    for (const edge of sim.devourEdges) {
      const key = `${edge.fromUid}->${edge.toUid}`;
      if (!uniqueEdges.has(key)) {
        uniqueEdges.set(key, { fromUid: edge.fromUid, toUid: edge.toUid, actors: new Set() });
      }
      uniqueEdges.get(key).actors.add(edge.actorUid);
    }

    const defs = `
      <defs>
        <marker id="arr-carry" viewBox="0 0 10 10" refX="7.5" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
          <path d="M 1 1.5 L 9 5 L 1 8.5 z" fill="var(--accent-emerald)" />
        </marker>
        <marker id="arr-skadi" viewBox="0 0 10 10" refX="7.5" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
          <path d="M 1 1.5 L 9 5 L 1 8.5 z" fill="var(--accent-amber)" />
        </marker>
        <marker id="arr-shared" viewBox="0 0 10 10" refX="7.5" refY="5" markerWidth="6.5" markerHeight="6.5" orient="auto-start-reverse">
          <path d="M 1 1.5 L 9 5 L 1 8.5 z" fill="#5ce8ff" />
        </marker>
        <marker id="arr-other" viewBox="0 0 10 10" refX="7.5" refY="5" markerWidth="5.5" markerHeight="5.5" orient="auto-start-reverse">
          <path d="M 1 1.5 L 9 5 L 1 8.5 z" fill="var(--ink-muted)" />
        </marker>
        <linearGradient id="grad-shared" x1="0%" y1="0%" x2="100%" y2="0%">
          <stop offset="0%" stop-color="var(--accent-emerald)" />
          <stop offset="100%" stop-color="var(--accent-amber)" />
        </linearGradient>
      </defs>
    `;

    let lines = "";
    for (const [key, edge] of uniqueEdges.entries()) {
      const p1 = centers.get(edge.fromUid);
      const p2 = centers.get(edge.toUid);
      if (!p1 || !p2) continue;

      const dx = p2.x - p1.x;
      const dy = p2.y - p1.y;
      const len = Math.hypot(dx, dy);
      if (len < 1) continue;
      const ux = dx / len;
      const uy = dy / len;

      const pad = Math.min(22, len * 0.28);
      const x1 = p1.x + ux * pad;
      const y1 = p1.y + uy * pad;
      const x2 = p2.x - ux * pad;
      const y2 = p2.y - uy * pad;

      const inCarry = sim.targetEdgeKeys.has(key);
      const inSkadi = sim.skadiEdgeKeys.has(key);
      const isHoverMatch = ui.hoverUid ? edge.actors.has(ui.hoverUid) : false;
      const dimmed = ui.hoverUid && !isHoverMatch;

      let kind = "other";
      let marker = "url(#arr-other)";
      if (inCarry && inSkadi) {
        kind = "shared";
        marker = "url(#arr-shared)";
      } else if (inCarry) {
        kind = "carry";
        marker = "url(#arr-carry)";
      } else if (inSkadi) {
        kind = "skadi";
        marker = "url(#arr-skadi)";
      }

      if (kind === "shared") {
        lines += `<line class="aegir-edge is-shared-glow ${dimmed ? "is-dimmed" : ""}" x1="${x1.toFixed(1)}" y1="${y1.toFixed(1)}" x2="${x2.toFixed(1)}" y2="${y2.toFixed(1)}" />`;
      }
      lines += `<line class="aegir-edge is-${kind} ${isHoverMatch ? "is-hovered" : ""} ${dimmed ? "is-dimmed" : ""}"
        x1="${x1.toFixed(1)}" y1="${y1.toFixed(1)}" x2="${x2.toFixed(1)}" y2="${y2.toFixed(1)}"
        marker-end="${marker}" />`;
    }

    svg.innerHTML = defs + lines;
  }

  let latestSim = null;

  function ensureShellMounts() {
    const root = document.getElementById("aegir-interface");
    if (!root) return null;
    if (!document.getElementById("aegir-controls-mount")) {
      root.innerHTML = `
        <div class="aegir-shell">
          <div id="aegir-controls-mount"></div>
          <div id="aegir-compare-mount"></div>
          <div id="aegir-workspace-mount"></div>
        </div>
      `;
    }
    return {
      controls: document.getElementById("aegir-controls-mount"),
      compare: document.getElementById("aegir-compare-mount"),
      workspace: document.getElementById("aegir-workspace-mount"),
    };
  }

  function syncStackHintsInPlace(sim) {
    const egirHint = document.getElementById("aegir-egir-hp-hint");
    if (egirHint) {
      egirHint.textContent = formatEgirHint(sim);
      egirHint.classList.toggle("is-active-hint", sim.egirActive);
    }
    const egirRange = document.getElementById("aegir-stacks-range");
    if (egirRange && document.activeElement !== egirRange) egirRange.value = String(aegirState.egirStacks);
    const egirNum = document.getElementById("aegir-stacks-num");
    if (egirNum && document.activeElement !== egirNum) egirNum.value = String(aegirState.egirStacks);

    const skHint = document.getElementById("aegir-skillful-hint");
    if (skHint) {
      skHint.textContent = formatSkillfulHint(sim);
      skHint.classList.toggle("is-wide", sim.skillfulActive && aegirState.skillfulStacks >= 40);
      skHint.classList.toggle("is-inactive", !sim.skillfulActive);
    }
    const skRange = document.getElementById("aegir-skillful-range");
    if (skRange && document.activeElement !== skRange) skRange.value = String(aegirState.skillfulStacks);
    const skNum = document.getElementById("aegir-skillful-num");
    if (skNum && document.activeElement !== skNum) skNum.value = String(aegirState.skillfulStacks);
  }

  function renderApp({ skipControls = false, preserveFocusId = null } = {}) {
    if (!skipControls) closeCustomSelect();

    const activeEl = document.activeElement;
    const focusId = preserveFocusId || (activeEl && activeEl.tagName === "INPUT" ? activeEl.id : null);
    const selStart = activeEl && typeof activeEl.selectionStart === "number" ? activeEl.selectionStart : null;
    const selEnd = activeEl && typeof activeEl.selectionEnd === "number" ? activeEl.selectionEnd : null;
    const catalogScroll = document.getElementById("operator-catalog")?.scrollTop || 0;
    const boardScroll = document.querySelector("#aegir-workspace-mount .board-scroll")?.scrollLeft || 0;
    const inspEl = document.querySelector("#aegir-workspace-mount .col-inspector");
    const inspScroll = inspEl?.dataset.uid === ui.selectedUid ? inspEl.scrollTop : 0;

    // Enforce target carry + Seaborn <-> Skadi Alter binding
    aegirState.targetUid = findClemntUid(aegirState.units);
    syncSeabornWithSkadi(aegirState);

    const sim = simulateAegir(aegirState);
    latestSim = sim;

    const mounts = ensureShellMounts();
    if (!mounts) return;

    if (skipControls) {
      for (const el of mounts.controls.querySelectorAll(".aegir-pact-row input")) {
        if (el !== document.activeElement) el.value = sim[el.dataset.num || el.dataset.range];
      }
      syncStackHintsInPlace(sim);
    } else {
      mounts.controls.innerHTML = renderControlStrip(sim);
    }

    mounts.compare.innerHTML = renderComparisonPanel();
    mounts.workspace.innerHTML = `
      <div class="aegir-workspace-grid">
        ${renderInspectorCard(sim)}
        <div class="aegir-center-col">
          ${renderBoardCard(sim)}
          ${phoneView.bind(renderApp) ? renderAegirSummary(sim, findClemntUid(aegirState.units), computeAegirClemntDps(sim)) : ""}
          ${renderCatalogCard()}
        </div>
        <aside class="col-results aegir-results-col">
          ${renderResultSummaryCard(sim)}
        </aside>
      </div>
    `;

    phoneView.board(renderApp, moveOrSwapUnit, null, () => drawDevourSvgOverlay(sim));
    mountToolEditor(aegirState, ui, commitState, renderApp, true);
    const nextCatalog = document.getElementById("operator-catalog");
    if (nextCatalog) nextCatalog.scrollTop = catalogScroll;
    const nextBoardScroll = document.querySelector("#aegir-workspace-mount .board-scroll");
    if (nextBoardScroll) nextBoardScroll.scrollLeft = boardScroll;
    const nextInsp = document.querySelector("#aegir-workspace-mount .col-inspector");
    if (nextInsp) nextInsp.scrollTop = inspScroll;

    renderNotice();
    persistWorkspace();

    window.requestAnimationFrame(() => drawDevourSvgOverlay(sim));

    if (!skipControls && focusId) {
      const nextEl = document.getElementById(focusId);
      if (nextEl) {
        nextEl.focus({ preventScroll: true });
        if (selStart !== null && typeof nextEl.setSelectionRange === "function" && nextEl.type !== "number" && nextEl.type !== "range") {
          try { nextEl.setSelectionRange(selStart, selEnd ?? selStart); } catch { /* ignore */ }
        }
      }
    }
  }

  function commitStepperNumber(field, rawValue) {
    const key = field.dataset.number;
    const min = Number(field.dataset.min);
    const max = Number(field.dataset.max);
    const prev = Number(field.getAttribute("aria-valuenow"));
    const next = aegirClampInt(rawValue, min, max, prev);
    if (next === prev) {
      field.value = String(next);
      return;
    }
    if (key === "maxPopulation") {
      aegirState.maxPopulation = next;
      ui.activePresetId = "";
      ui.optNotice = "";
      commitState();
      renderApp();
    } else if (key === "boardCols") {
      switchMapOrSize("", next, aegirState.boardRows);
    } else if (key === "boardRows") {
      switchMapOrSize("", aegirState.boardCols, next);
    }
  }

  function handleCustomSelectChange(key, value) {
    if (key === "pickerBond") {
      ui.catalogBond = value;
      renderApp();
      const catalog = document.getElementById("operator-catalog");
      if (catalog) catalog.scrollTop = 0;
      return;
    }
    if (key === "strategyId") {
      aegirState.strategyId = AEGIR_STRATEGY_MAP.has(value) ? value : "";
      if (value === "band_pith") {
        const gift = aegirState.units.find(u => u.opId === AEGIR_PITH_ID);
        if (!gift) {
          addOperatorToLineup(AEGIR_PITH_ID);
          showToast("Pith 赠送的盟约·辅助干员已加入整备区，上场后生效。");
          return;
        }
        ui.selectedUid = gift.uid;
        showToast("已选中现有的 Pith 辅助干员。");
      }
      ui.activePresetId = "";
      ui.optNotice = "";
      commitState();
      renderApp();
      return;
    }
    if (key === "globalCultivate") {
      aegirState.globalCultivate = Object.prototype.hasOwnProperty.call(CULTIVATE_PRESETS, value) ? value : "e2_60";
      for (const u of aegirState.units) u.cultivate = aegirState.globalCultivate;
      ui.activePresetId = "";
      ui.optNotice = "";
      commitState();
      renderApp();
      return;
    }
    if (key.startsWith("unitField:")) {
      const field = key.slice("unitField:".length);
      const u = aegirState.units.find((x) => x.uid === ui.selectedUid);
      if (!u) return;
      if (field === "cultivate") u.cultivate = value;
      else if (field === "potential") u.potential = aegirClampInt(value, 1, 6, 1);
      else if (field === "moduleCode") {
        u.moduleCode = value || null;
        const op = aegirGetOperator(u.opId);
        const maxLv = getMaxModuleLevel(op.tier, u.quality === "elite" ? "elite" : "normal");
        u.moduleLevel = u.moduleCode ? Math.max(1, Math.min(maxLv, u.moduleLevel || maxLv)) : 0;
      } else if (field === "moduleLevel") {
        u.moduleLevel = aegirClampInt(value, 0, 3, 0);
      }
      ui.activePresetId = "";
      ui.optNotice = "";
      commitState();
      renderApp();
      return;
    }
    if (key.startsWith("unitEquip:")) {
      const slotIdx = Number(key.slice("unitEquip:".length));
      const u = aegirState.units.find((x) => x.uid === ui.selectedUid);
      if (!u) return;
      const eqs = [u.equipment[0] || "", u.equipment[1] || ""];
      eqs[slotIdx] = value || "";
      u.equipment = eqs.filter(Boolean);
      ui.activePresetId = "";
      ui.optNotice = "";
      commitState();
      renderApp();
    }
  }

  // =========================================================================
  // Pointer-Based Drag & Drop (100% aligned with Stack Calculator bindBoardDrag)
  // =========================================================================
  function bindAegirBoardDrag(root) {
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
      const swap = Boolean(target.dataset.dragUid || target.dataset.dragSeaborn);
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

    function dropTarget(element) {
      const cell = element?.closest?.("[data-drop-cell], [data-drop-zone]");
      if (!source || !source.isConnected || !cell || cell === source) return null;
      if (source.dataset.dragSeaborn) {
        return cell.dataset.dropCell ? cell : null;
      }
      if (source.dataset.dragOp) {
        return cell.dataset.dropCell && !cell.dataset.dragUid ? cell : null;
      }
      // Allow dragging bench chip onto another bench chip to reorder, but not onto the bench container itself
      if (source.dataset.dropZone && source.dataset.dropZone === cell.dataset.dropZone) {
        if (source.dataset.dropZone === "bench" && cell.dataset.dragUid && cell.dataset.dragUid !== source.dataset.dragUid) {
          return cell;
        }
        return null;
      }
      return cell;
    }

    function scrollTowardBoard() {
      if (!source?.isConnected || !pointer) return;
      const { x, y } = pointer;
      const edge = 72;
      const offset = Math.max(0, y - (window.innerHeight - edge)) - Math.max(0, edge - y);
      if (offset) {
        window.scrollBy(0, Math.max(-24, Math.min(24, offset / 3)));
        highlight(dropTarget(document.elementFromPoint(x, y)));
      }
      scrollFrame = window.requestAnimationFrame(scrollTowardBoard);
    }

    function finishDrop(cell) {
      const uid = source?.dataset.dragUid;
      const opId = source?.dataset.dragOp;
      const isSeaborn = Boolean(source?.dataset.dragSeaborn);
      endDrag();
      if (!cell) return;
      if (isSeaborn) {
        moveSeabornToCell(Number(cell.dataset.x), Number(cell.dataset.y));
      } else if (opId) {
        addOperatorToLineup(opId, { x: Number(cell.dataset.x), y: Number(cell.dataset.y) });
      } else if (cell.dataset.dropCell) {
        moveOrSwapUnit(uid, "board", Number(cell.dataset.x), Number(cell.dataset.y));
      } else {
        moveOrSwapUnit(uid, cell.dataset.dropZone, null, null, cell.dataset.dragUid || "");
      }
    }

    root.addEventListener("pointerdown", (event) => {
      if (!event.isPrimary || event.button !== 0) return;
      suppressClick = false;
      if (event.target.closest(".facing-badge, .chip-remove, [data-db-ref]") || ui.terrainEditMode) return;
      const cell = event.target.closest("[data-drag-uid], [data-drag-op], [data-drag-seaborn]");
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
      if (source) highlight(dropTarget(document.elementFromPoint(event.clientX, event.clientY)));
    });

    window.addEventListener("pointerup", (event) => {
      if (pointer?.id === event.pointerId) finishDrop(dropTarget(document.elementFromPoint(event.clientX, event.clientY)));
    });

    window.addEventListener("pointercancel", (event) => {
      if (pointer?.id === event.pointerId) endDrag();
    });
  }

  // =========================================================================
  // Event Delegation & Interactions
  // =========================================================================
  function bindEvents() {
    const appRoot = document.getElementById("app");
    if (appRoot) bindAegirBoardDrag(appRoot);

    document.addEventListener("click", (e) => {
      const dbRef = e.target.closest("[data-db-ref]");
      if (dbRef) {
        void openDbReference(dbRef);
        return;
      }

      const clearSearch = e.target.closest(".picker-fields [data-clear-search]");
      if (clearSearch) {
        const field = document.getElementById("aegir-catalog-search");
        if (field) {
          field.value = "";
          field.focus();
          updateCatalogSearchInPlace(field, false);
        }
        return;
      }

      const btn = e.target.closest("[data-action]");
      if (!btn) return;
      const action = btn.dataset.action;
      if (phoneView.panel && ["load-preset", "load-saved-preset"].includes(action)) phoneView.close();

      if (action === "dismiss-toast") {
        ui.toast = "";
        ui.manualShareUrl = "";
        renderNotice();
      } else if (action === "step-number") {
        const field = document.getElementById(btn.dataset.field);
        if (field) {
          commitStepperNumber(field, Number(field.getAttribute("aria-valuenow")) + Number(btn.dataset.delta));
        }
      } else if (action === "new-empty-board" || action === "clear-board") {
        aegirState.units = [];
        aegirState.targetUid = "";
        if (action === "new-empty-board") {
          aegirState.mapId = "";
          aegirState.boardCols = 5;
          aegirState.boardRows = 4;
          aegirState.disabledCells = [];
          aegirState.highCells = [];
        }
        aegirState.seaborn = { enabled: false, x: null, y: null, freePlace: true, pinned: false };
        ui.activePresetId = "";
        ui.selectedUid = "";
        ui.terrainEditMode = false;
        ui.comparison = null;
        ui.optNotice = "";
        showToast(action === "new-empty-board" ? "已新建空白棋盘，可从下方干员目录添加干员。" : "已清空阵容。");
        commitState();
        renderApp();
      } else if (action === "undo-board") {
        undoLastChange();
      } else if (action === "toggle-terrain-mode") {
        ui.terrainEditMode = !ui.terrainEditMode;
        renderApp();
      } else if (action === "cell-click") {
        const cx = Number(btn.dataset.x);
        const cy = Number(btn.dataset.y);
        const key = `${cx},${cy}`;
        const bm = aegirGetBoardMeta(aegirState);

        if (ui.terrainEditMode && !bm.map) {
          const list = new Set(aegirState.disabledCells || []);
          if (list.has(key)) {
            list.delete(key);
          } else {
            list.add(key);
            for (const u of aegirState.units) {
              if (u.zone === "board" && u.x === cx && u.y === cy) {
                u.x = null;
                u.y = null;
                u.pinPos = false;
              }
            }
          }
          aegirState.disabledCells = [...list];
          ui.activePresetId = "";
          commitState();
          renderApp();
          return;
        }

        if (phoneView.tapCell(btn, cx, cy, moveOrSwapUnit)) return;
        if (btn.dataset.cellUid) {
          ui.selectedUid = btn.dataset.cellUid;
          renderApp();
        }
      } else if (action === "export-json") {
        const json = JSON.stringify({ v: 1, kind: "aegir", state: aegirState }, null, 2);
        const blob = new Blob([json], { type: "application/json" });
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = `arkwei-aegir-${Date.now()}.json`;
        a.click();
        URL.revokeObjectURL(url);
        showToast("已导出阿戈尔配置 JSON。");
      } else if (action === "import-json") {
        const input = document.createElement("input");
        input.type = "file";
        input.accept = ".json,application/json";
        input.addEventListener("change", async () => {
          const file = input.files?.[0];
          if (!file) return;
          try {
            const parsed = JSON.parse(await file.text());
            aegirState = normalizeAegirState(parsed?.state || parsed);
            ui.activePresetId = "";
            ui.selectedUid = findClemntUid(aegirState.units) || aegirState.units[0]?.uid || "";
            ui.comparison = null;
            ui.optNotice = "";
            showToast(`已导入配置：${file.name}`);
            commitState();
            renderApp();
          } catch {
            showToast("JSON 格式无效，导入失败。");
          }
        });
        input.click();
      } else if (action === "share-config") {
        try {
          const token = encodeAegirShareConfig(aegirState);
          const url = `https://arkwei.yinkuns7.top/aegir.html#cfg=${token}`;
          setToolUrl(`#cfg=${token}`);
          if (navigator.clipboard?.writeText) {
            navigator.clipboard.writeText(url).then(
              () => showToast("已复制阿戈尔配置分享链接！"),
              () => showToast("请手动复制下方分享链接：", url)
            );
          } else {
            showToast("请手动复制下方分享链接：", url);
          }
        } catch {
          showToast("生成分享链接失败。");
        }
      } else if (action === "open-battlefield-picker") {
        renderBattlefieldDialog();
        document.getElementById("battlefield-dialog")?.showModal();
      } else if (action === "close-battlefield-picker") {
        document.getElementById("battlefield-dialog")?.close();
      } else if (action === "mirror-map") {
        mirrorBattlefield(aegirState);
        ui.activePresetId = "";
        ui.comparison = null;
        ui.optNotice = "";
        ui.terrainEditMode = false;
        commitState();
        renderApp();
      } else if (action === "select-map") {
        switchMapOrSize(btn.dataset.mapId || "", 5, 4);
        document.getElementById("battlefield-dialog")?.close();
      } else if (action === "load-preset") {
        const preset = AEGIR_PRESETS.find((p) => p.id === btn.dataset.presetId);
        if (!preset) return;
        aegirState = normalizeAegirState(preset.state);
        ui.activePresetId = preset.id;
        ui.selectedUid = findClemntUid(aegirState.units) || aegirState.units[0]?.uid || "";
        ui.comparison = null;
        ui.optNotice = "";
        ui.terrainEditMode = false;
        showToast(`已载入预设：${preset.name}`);
        commitState();
        renderApp();
      } else if (action === "load-saved-preset") {
        const preset = savedPresets.find((p) => p.id === btn.dataset.presetId);
        if (!preset) return;
        aegirState = normalizeAegirState(preset.state);
        ui.activePresetId = preset.id;
        ui.selectedUid = findClemntUid(aegirState.units) || aegirState.units[0]?.uid || "";
        ui.comparison = null;
        ui.optNotice = "";
        ui.terrainEditMode = false;
        showToast(`已载入自定义预设：${preset.name}`);
        commitState();
        renderApp();
      } else if (action === "open-save-preset") {
        ui.presetDialogMode = "save";
        const dlg = document.getElementById("preset-dialog");
        document.getElementById("preset-dialog-title").textContent = "保存当前阿戈尔预设";
        document.getElementById("preset-name-field").hidden = false;
        document.getElementById("preset-delete-message").hidden = true;
        document.getElementById("preset-submit").textContent = "确认保存";
        document.getElementById("preset-error").textContent = "";
        const inp = document.getElementById("preset-name");
        inp.value = "";
        dlg?.showModal();
        inp?.focus();
      } else if (action === "open-delete-preset") {
        const preset = savedPresets.find((p) => p.id === btn.dataset.presetId);
        if (!preset) return;
        ui.presetDialogMode = "delete";
        ui.presetDeleteId = preset.id;
        const dlg = document.getElementById("preset-dialog");
        document.getElementById("preset-dialog-title").textContent = "删除自定义预设";
        document.getElementById("preset-name-field").hidden = true;
        const msg = document.getElementById("preset-delete-message");
        msg.hidden = false;
        msg.textContent = `确认删除预设「${preset.name}」吗？此操作无法撤销。`;
        document.getElementById("preset-submit").textContent = "确认删除";
        document.getElementById("preset-error").textContent = "";
        dlg?.showModal();
      } else if (action === "set-cold") {
        aegirState.cold = btn.dataset.mode === "none" ? "none" : "cold";
        ui.activePresetId = "";
        ui.optNotice = "";
        commitState();
        renderApp();
      } else if (action === "set-skadi-skill" || action === "set-cetsyr-skill") {
        const field = action === "set-skadi-skill" ? "skadiSkill" : "cetsyrSkill";
        aegirState[field] = btn.dataset.skill === "s3" ? "s3" : "s2";
        ui.activePresetId = "";
        commitState();
        renderApp();
      } else if (action === "auto-seaborn") {
        aegirState.seaborn.pinned = false;
        syncSeabornWithSkadi(aegirState);
        showToast(aegirState.seaborn.x !== null ? "已自动为海嗣选择最佳空闲鼓舞位置。" : "当前无可用空位或场上无浊心斯卡蒂");
        commitState();
        renderApp();
      } else if (action === "set-objective") {
        ui.objective = btn.dataset.obj || "carry_atk";
        renderApp();
      } else if (action === "toggle-more-settings") {
        ui.showMoreSettings = !ui.showMoreSettings;
        renderApp();
      } else if (action === "toggle-layer") {
        const layer = btn.dataset.layer;
        if (Object.prototype.hasOwnProperty.call(ui.layers, layer)) {
          ui.layers[layer] = !ui.layers[layer];
          renderApp();
        }
      } else if (action === "optimize-board" || action === "run-optimize") {
        if (ui.optPending) return;
        const beforeAtk = latestSim?.targetReport?.effectiveTotalAtk || 0;
        const beforeDps = latestSim ? (computeAegirClemntDps(latestSim)?.dps || 0) : 0;
        const result = optimizeAegirLayout(aegirState, {
          objective: ui.objective,
          requireSkillful: ui.requireSkillful,
        });
        aegirState = normalizeAegirState(result.state);
        ui.activePresetId = "";
        ui.optTone = "ok";
        const afterAtk = result.sim.targetReport?.effectiveTotalAtk || 0;
        const afterDps = computeAegirClemntDps(result.sim)?.dps || 0;
        if (ui.objective === "carry_dps") {
          const dDps = Math.round(afterDps - beforeDps);
          ui.optNotice = `场上最优（${result.elapsedMs}ms）：克莱门莎木桩 DPS ${aegirFormatNum(beforeDps)} → ${aegirFormatNum(afterDps)}（${dDps >= 0 ? `+${aegirFormatNum(dDps)}` : aegirFormatNum(dDps)}），总攻 ${aegirFormatNum(afterAtk)}${result.sim.targetReport?.hasSkillful ? " · 已命中灵巧" : ""}`;
        } else {
          const delta = Math.round(afterAtk - beforeAtk);
          ui.optNotice = `场上最优（${result.elapsedMs}ms，评估 ${result.evaluations} 次）：克莱门莎总攻 ${aegirFormatNum(beforeAtk)} → ${aegirFormatNum(afterAtk)}（${delta >= 0 ? `+${aegirFormatNum(delta)}` : aegirFormatNum(delta)}）${afterDps > 0 ? ` · 木桩 DPS ${aegirFormatNum(afterDps)}` : ""}${result.sim.targetReport?.hasSkillful ? " · 已命中灵巧" : ""}`;
        }
        commitState();
        renderApp();
      } else if (action === "optimize-roster") {
        if (ui.optPending) return;
        const meta = getAegirRosterOptimizationMeta(aegirState, AEGIR_MAX_ROSTER_EXTRA_UNITS);
        if (meta.exceedsLimit) {
          const maxPool = meta.targetCount + meta.maxExtra;
          const overflow = meta.poolCount - maxPool;
          ui.optTone = "warn";
          ui.optNotice = `当前场上与整备区共 ${meta.poolCount} 人，超出 ${meta.targetCount} 人口优选上限（最多多出 ${meta.maxExtra} 名备选，即 ${maxPool} 人），不予计算。请先将 ${overflow} 名干员拖至待摆放区或移除后再试。`;
          renderApp();
          return;
        }
        if (meta.benchIndices.length === 0 && !meta.isOverPop) {
          ui.optTone = "warn";
          ui.optNotice = "整备区暂无备选干员，可直接点击「优化场上站位」。";
          renderApp();
          return;
        }

        const sourceRef = aegirState;
        const snapshot = aegirDeepClone(sourceRef);
        const beforeAtk = latestSim?.targetReport?.effectiveTotalAtk || 0;
        const beforeDps = latestSim ? (computeAegirClemntDps(latestSim)?.dps || 0) : 0;

        ui.optPending = true;
        ui.optTone = "ok";
        ui.optNotice = `正在从场上与整备区（${meta.poolCount} 选 ${meta.targetCount}）优选最优阵容…`;
        renderApp();

        window.setTimeout(() => {
          ui.optPending = false;
          if (aegirState !== sourceRef) {
            renderApp();
            return;
          }
          const result = optimizeAegirRosterLayout(snapshot, {
            objective: ui.objective,
            requireSkillful: ui.requireSkillful,
            maxExtra: AEGIR_MAX_ROSTER_EXTRA_UNITS,
          });
          if (result.status === "too_many") {
            const maxPool = result.targetCount + result.maxExtra;
            ui.optTone = "warn";
            ui.optNotice = `当前场上与整备区共 ${result.poolCount} 人，超出优选上限（${maxPool} 人），不予计算。`;
          } else if (result.improved) {
            aegirState = normalizeAegirState(result.state);
            ui.activePresetId = "";
            ui.optTone = "ok";
            const swaps = [];
            if (result.movedToBoard.length) swaps.push(`上场：${result.movedToBoard.join("、")}`);
            if (result.movedToBench.length) swaps.push(`移入整备区：${result.movedToBench.join("、")}`);
            const swapNote = swaps.length ? `（${swaps.join("；")}）` : "";
            const afterAtk = result.sim.targetReport?.effectiveTotalAtk || 0;
            const afterDps = computeAegirClemntDps(result.sim)?.dps || 0;
            if (ui.objective === "carry_dps") {
              ui.optNotice = `已从 ${result.poolCount} 人中优选 ${result.targetCount} 人上场${swapNote}。木桩 DPS ${aegirFormatNum(beforeDps)} → ${aegirFormatNum(afterDps)}，总攻 ${aegirFormatNum(afterAtk)}。`;
            } else {
              ui.optNotice = `已从 ${result.poolCount} 人中优选 ${result.targetCount} 人上场${swapNote}。克莱门莎总攻 ${aegirFormatNum(beforeAtk)} → ${aegirFormatNum(afterAtk)}${afterDps > 0 ? `，木桩 DPS ${aegirFormatNum(afterDps)}` : ""}。`;
            }
            commitState();
          } else {
            ui.optTone = "ok";
            const afterAtk = result.sim.targetReport?.effectiveTotalAtk || 0;
            const afterDps = computeAegirClemntDps(result.sim)?.dps || 0;
            ui.optNotice = `已评估 ${result.poolCount} 选 ${result.targetCount} 共 ${result.evaluatedCombinations} 种组合：克莱门莎保持总攻 ${aegirFormatNum(afterAtk)}${afterDps > 0 ? ` / 木桩 DPS ${aegirFormatNum(afterDps)}` : ""}，保留当前阵容。`;
          }
          renderApp();
        }, 0);
      } else if (action === "compare-strategies") {
        ui.comparison = compareAegirStrategies(aegirState, {
          objective: ui.objective,
          requireSkillful: ui.requireSkillful,
        });
        renderApp();
      } else if (action === "close-compare") {
        ui.comparison = null;
        renderApp();
      } else if (action === "apply-compare") {
        const idx = Number(btn.dataset.compareIdx);
        const chosen = ui.comparison?.[idx];
        if (!chosen) return;
        aegirState = normalizeAegirState(chosen.state);
        ui.activePresetId = "";
        ui.optTone = "ok";
        ui.optNotice = `已应用「${chosen.title}」：克莱门莎终态有效攻击力 ${aegirFormatNum(chosen.sim.targetReport?.effectiveTotalAtk || 0)}`;
        commitState();
        renderApp();
      } else if (action === "rotate-unit") {
        e.stopPropagation();
        const u = aegirState.units.find((x) => x.uid === btn.dataset.uid);
        if (!u) return;
        u.facing = AEGIR_CLOCKWISE[u.facing] || "right";
        ui.selectedUid = u.uid;
        ui.activePresetId = "";
        commitState();
        renderApp();
      } else if (action === "select-unit") {
        ui.selectedUid = btn.dataset.uid || "";
        renderApp();
      } else if (action === "toggle-settlement") {
        ui.showSettlement = !ui.showSettlement;
        renderApp();
      } else if (action === "toggle-carry-math") {
        ui.showCarryMath = !ui.showCarryMath;
        renderApp();
      } else if (action === "unit-quality") {
        const u = aegirState.units.find((x) => x.uid === ui.selectedUid);
        if (!u) return;
        u.quality = btn.dataset.quality === "initial" ? "initial" : "elite";
        const op = aegirGetOperator(u.opId);
        const maxLv = getMaxModuleLevel(op.tier, u.quality === "elite" ? "elite" : "normal");
        if (maxLv === 0) {
          u.moduleLevel = 0;
        } else if (AEGIR_CONFIGURABLE_SET.has(u.opId) && !u.moduleCode) {
          const def = aegirDefaultModuleFor(u.opId, u.quality);
          u.moduleCode = def.moduleCode;
          u.moduleLevel = def.moduleLevel;
        } else if (u.moduleLevel > maxLv) {
          u.moduleLevel = maxLv;
        }
        ui.activePresetId = "";
        commitState();
        renderApp();
      } else if (action === "unit-facing") {
        const u = aegirState.units.find((x) => x.uid === ui.selectedUid);
        if (!u) return;
        u.facing = Object.prototype.hasOwnProperty.call(AEGIR_DIRECTIONS, btn.dataset.facing) ? btn.dataset.facing : "right";
        ui.activePresetId = "";
        commitState();
        renderApp();
      } else if (action === "toggle-pin-pos") {
        const u = aegirState.units.find((x) => x.uid === ui.selectedUid);
        if (!u) return;
        u.pinPos = !u.pinPos;
        commitState();
        renderApp();
      } else if (action === "toggle-pin-facing") {
        const u = aegirState.units.find((x) => x.uid === ui.selectedUid);
        if (!u) return;
        u.pinFacing = !u.pinFacing;
        commitState();
        renderApp();
      } else if (action === "toggle-transfer") {
        const u = aegirState.units.find((x) => x.uid === ui.selectedUid);
        if (!u) return;
        u.equipment = aegirToggleTransfer(u.equipment, btn.dataset.bond, false);
        ui.activePresetId = "";
        commitState();
        renderApp();
      } else if (action === "unit-equip-variant") {
        const u = aegirState.units.find((x) => x.uid === ui.selectedUid);
        if (!u) return;
        const slotIdx = Number(btn.dataset.slot);
        const eqId = btn.dataset.eqId || "";
        if (!Number.isInteger(slotIdx) || !AEGIR_EQUIP_MAP.has(eqId)) return;
        const next = [u.equipment[0] || "", u.equipment[1] || ""];
        next[slotIdx] = eqId;
        u.equipment = next.filter(Boolean).slice(0, 2);
        ui.activePresetId = "";
        commitState();
        renderApp();
      } else if (action === "toggle-zone") {
        const u = aegirState.units.find((x) => x.uid === ui.selectedUid);
        if (!u) return;
        const isPlaced = u.zone === "board" && Number.isInteger(u.x) && Number.isInteger(u.y);
        if (isPlaced) {
          u.zone = "bench";
          u.x = null;
          u.y = null;
          u.pinPos = false;
        } else {
          const bm = aegirGetBoardMeta(aegirState);
          const placedUnits = aegirState.units.filter((x) => x.zone === "board" && Number.isInteger(x.x) && Number.isInteger(x.y));
          const st = aegirGetOpStats(u.opId);
          const occ = new Set(placedUnits.map((x) => `${x.x},${x.y}`));
          if (aegirState.seaborn.enabled && aegirState.seaborn.x !== null && aegirState.seaborn.y !== null) {
            occ.add(`${aegirState.seaborn.x},${aegirState.seaborn.y}`);
          }
          const slot = findFirstLegalEmptyCell(st?.position || "MELEE", bm, occ);
          if (!slot) {
            showToast("当前地图没有符合该干员地形的空部署格。");
            return;
          }
          u.zone = "board";
          u.x = slot.x;
          u.y = slot.y;
        }
        ui.activePresetId = "";
        ui.optNotice = "";
        commitState();
        renderApp();
      } else if (action === "remove-unit") {
        const targetUid = btn.dataset.uid || ui.selectedUid;
        aegirState.units = aegirState.units.filter((x) => x.uid !== targetUid);
        if (ui.selectedUid === targetUid) {
          ui.selectedUid = findClemntUid(aegirState.units) || aegirState.units[0]?.uid || "";
        }
        ui.activePresetId = "";
        ui.optNotice = "";
        commitState();
        renderApp();
      } else if (action === "set-catalog-filter") {
        ui.catalogFilter = btn.dataset.filter || "aegir";
        ui.catalogQuery = "";
        renderApp();
        const catalog = document.getElementById("operator-catalog");
        if (catalog) catalog.scrollTop = 0;
      } else if (action === "add-operator") {
        const cell = phoneView.cell;
        if (phoneView.panel) phoneView.close();
        addOperatorToLineup(btn.dataset.op, cell);
      }
    });

    // Inputs & live 0-999 sliders
    document.addEventListener("input", (e) => {
      const el = e.target;
      if (el.id === "aegir-catalog-search") {
        updateCatalogSearchInPlace(el, e.isComposing);
        return;
      }
      if (el.matches("[data-number]") && !e.isComposing) {
        commitStepperNumber(el, el.value);
        return;
      }
      if (el.dataset.range) {
        const key = el.dataset.range;
        aegirState[key] = aegirClampInt(el.value, 0, AEGIR_MAX_STACKS, 0);
        ui.activePresetId = "";
        renderApp({ skipControls: true });
        return;
      }
      if (el.dataset.num) {
        const key = el.dataset.num;
        aegirState[key] = aegirClampInt(el.value, 0, AEGIR_MAX_STACKS, 0);
        ui.activePresetId = "";
        renderApp({ skipControls: true });
      }
    });

    document.addEventListener("compositionend", (e) => {
      const el = e.target;
      if (el.id === "aegir-catalog-search") updateCatalogSearchInPlace(el, false);
      if (el.matches("[data-number]")) commitStepperNumber(el, el.value);
    });

    document.addEventListener("change", (e) => {
      const el = e.target;
      if (el.dataset.toggle) {
        const key = el.dataset.toggle;
        if (key === "requireSkillful") {
          ui.requireSkillful = el.checked;
        }
        renderApp();
      }
    });

    // Hover highlighting for devour chain paths
    document.addEventListener("pointerover", (e) => {
      const cell = e.target.closest(".aegir-cell[data-cell-uid]");
      const nextUid = cell?.dataset.cellUid || "";
      if (nextUid !== ui.hoverUid) {
        ui.hoverUid = nextUid;
        if (latestSim) drawDevourSvgOverlay(latestSim);
        const stage = document.getElementById("aegir-board-stage");
        if (stage && latestSim) {
          const victims = nextUid ? new Set(latestSim.swallowedBy.get(nextUid) || []) : null;
          for (const c of stage.querySelectorAll(".aegir-cell[data-cell-uid]")) {
            const cuid = c.dataset.cellUid;
            c.classList.toggle("is-hover-actor", Boolean(nextUid && cuid === nextUid));
            c.classList.toggle("is-hover-victim", Boolean(victims && victims.has(cuid)));
          }
        }
      }
    });

    document.addEventListener("pointerout", (e) => {
      if (!e.relatedTarget || !e.relatedTarget.closest?.(".aegir-cell[data-cell-uid]")) {
        if (ui.hoverUid) {
          ui.hoverUid = "";
          if (latestSim) drawDevourSvgOverlay(latestSim);
          const stage = document.getElementById("aegir-board-stage");
          if (stage) {
            for (const c of stage.querySelectorAll(".is-hover-actor, .is-hover-victim")) {
              c.classList.remove("is-hover-actor", "is-hover-victim");
            }
          }
        }
      }
    });

    // Keyboard shortcuts: Ctrl/Cmd+Z undo, R clockwise rotate, Arrow keys set facing
    window.addEventListener("keydown", (e) => {
      if (e.defaultPrevented || document.querySelector("dialog[open]")) return;
      const input = document.activeElement;
      if (input?.matches("[data-number]")) {
        if (e.key === "ArrowUp" || e.key === "ArrowDown") {
          e.preventDefault();
          commitStepperNumber(input, Number(input.getAttribute("aria-valuenow")) + (e.key === "ArrowUp" ? 1 : -1));
        }
        return;
      }
      if (input?.matches("input, textarea, select")) return;
      if ((e.metaKey || e.ctrlKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === "z") {
        if (undoLastChange()) e.preventDefault();
        return;
      }
      const u = aegirState.units.find((x) => x.uid === ui.selectedUid && x.zone === "board" && Number.isInteger(x.x));
      if (!u) return;
      if (e.key === "r" || e.key === "R") {
        u.facing = AEGIR_CLOCKWISE[u.facing] || "right";
        ui.activePresetId = "";
        commitState();
        renderApp();
        return;
      }
      const keyMap = { ArrowUp: "up", ArrowDown: "down", ArrowLeft: "left", ArrowRight: "right" };
      if (keyMap[e.key]) {
        e.preventDefault();
        u.facing = keyMap[e.key];
        ui.activePresetId = "";
        commitState();
        renderApp();
      }
    });

    // Preset save/delete dialog
    const presetDialog = document.getElementById("preset-dialog");
    const presetForm = presetDialog?.querySelector("form");
    document.getElementById("preset-cancel")?.addEventListener("click", () => presetDialog?.close());
    presetForm?.addEventListener("submit", (e) => {
      e.preventDefault();
      if (ui.presetDialogMode === "delete") {
        savedPresets = savedPresets.filter((p) => p.id !== ui.presetDeleteId);
        if (ui.activePresetId === ui.presetDeleteId) ui.activePresetId = "";
        persistSavedPresets();
        presetDialog.close();
        showToast("已删除自定义预设。");
        renderApp();
        return;
      }
      const name = (document.getElementById("preset-name")?.value || "").trim();
      if (!name) {
        document.getElementById("preset-error").textContent = "请输入预设名称。";
        return;
      }
      const id = `saved_${Date.now().toString(36)}`;
      savedPresets.push({ id, name, state: aegirDeepClone(aegirState) });
      ui.activePresetId = id;
      persistSavedPresets();
      presetDialog.close();
      showToast(`已保存预设「${name}」`);
      renderApp();
    });
  }

  function startAegir() {
    const root = document.getElementById("aegir-interface");
    if (root) bindCustomSelects(root, handleCustomSelectChange);
    bindToolTopbar("aegir-notice");
    window.addEventListener("resize", () => {
      if (latestSim) drawDevourSvgOverlay(latestSim);
    }, { passive: true });
    bindEvents();
    renderApp();
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", startAegir, {once:true});
  else startAegir();
}
