import {
  DIRECTIONS, MAX_ROUND, MAX_POPULATION, MAX_COVENANT_STACKS, clampInteger,
  getOperator, getBond, getEquipment, getStrategy,
} from "../vendor/arkwei-core/engine.mjs";
import { getBattlefieldMap } from "../vendor/arkwei-core/maps.mjs";

const CONFIG_VERSION = 2;
const LOCAL_CONFIG_KEY = "arknights_sp_regulation_stack_calc_v1";
const SHARED_CONFIG_KEY = "arknights_sp_regulation_shared_v1";
const STACK_DB_REQUEST_KEY = "arkwei_db_stack_request";
export const SAVED_PRESETS_KEY = "arknights_sp_regulation_saved_presets_v1";
const LEGACY_MAP_IDS = {
  "01": "03", "02": "04", "03": "05", "04": "06", "05": "07", "06": "08",
  "09": "09", "10": "10", "11": "11", "12": "12",
};
const MIRRORED_FACING = { up: "down", down: "up" };

const EVENT_LIMITS = {
  casts: 999, sleepStun: 999, deploy: 999, kills: 999, nearKills: 999, element: 999,
  freeze: 999, fear: 999, nearDeploy: 999, falls: 999, switches: 999, gearHits: 999,
  gain: 99, refreshes: 99, obtained: 99, spent: 999, priorGains: 9999, survivors: 999,
};

function configRecord(value) {
  return value && typeof value === "object" && !Array.isArray(value) ? value : {};
}

function configBoolean(value, fallback = false) {
  if (value === true || value === "true") return true;
  if (value === false || value === "false") return false;
  return fallback;
}

function normalizeEvents(value) {
  const events = configRecord(value);
  const normalized = {};
  for (const [key, max] of Object.entries(EVENT_LIMITS)) {
    const count = clampInteger(events[key], 0, max, null);
    if (count !== null) normalized[key] = count;
  }
  const level = clampInteger(events.shopLevel, 0, 6, null);
  if (level !== null) normalized.shopLevel = level;
  for (const key of ["includePrep", "includeNextPrepConvert"]) {
    const flag = configBoolean(events[key], null);
    if (flag !== null) normalized[key] = flag;
  }
  return normalized;
}

function boardCoordinate(value, size) {
  const coord = typeof value === "string" && value.trim() ? Number(value) : value;
  return Number.isInteger(coord) && coord >= 0 && coord < size ? coord : null;
}

export function normalizeState(raw) {
  if (!Array.isArray(raw?.units)) throw new Error("Invalid configuration");

  const rules = configRecord(raw.rules);
  const map = getBattlefieldMap(raw.mapId);
  const boardCols = map?.cols ?? clampInteger(raw.boardCols, 2, 8, 3);
  const boardRows = map?.rows ?? clampInteger(raw.boardRows, 2, 8, 3);
  const disabledCells = Array.isArray(raw.disabledCells) ? raw.disabledCells : [];
  const manualActiveBonds = Array.isArray(raw.manualActiveBonds) ? raw.manualActiveBonds : [];
  const usedUids = new Set();
  const occupied = new Set();
  const disabled = new Set(map?.disabledCells ??
    disabledCells.filter((key) => typeof key === "string" && /^[0-7],[0-7]$/.test(key)));
  const units = [];
  for (const unit of raw.units) {
    if (!getOperator(unit?.opId)) continue;
    let uid = typeof unit.uid === "string" && unit.uid ? unit.uid : `unit_${units.length + 1}`;
    while (usedUids.has(uid)) uid += "_";
    usedUids.add(uid);

    const zone = unit.zone === "bench" ? "bench" : "board";
    const x = boardCoordinate(unit.x, boardCols);
    const y = boardCoordinate(unit.y, boardRows);
    const cell = `${x},${y}`;
    const hasPosition = zone === "board" && x !== null && y !== null && !disabled.has(cell) && !occupied.has(cell);
    if (hasPosition) occupied.add(cell);

    const salePrice = clampInteger(unit.salePrice, 0, 999, null);
    units.push({
      uid,
      opId: unit.opId,
      quality: unit.quality === "initial" ? "initial" : "elite",
      traitDisabled: configBoolean(unit.traitDisabled),
      zone,
      x: hasPosition ? x : null,
      y: hasPosition ? y : null,
      facing: Object.prototype.hasOwnProperty.call(DIRECTIONS, unit.facing) ? unit.facing : "right",
      equipment: Array.isArray(unit.equipment) ? unit.equipment.filter((id) => getEquipment(id)) : [],
      customEvents: normalizeEvents(unit.customEvents),
      ...(salePrice === null ? {} : { salePrice }),
    });
  }

  return {
    ...(raw.visionCapRemainder == null ? {} : { visionCapRemainder: clampInteger(raw.visionCapRemainder, 0, 9, null) }),
    ...(raw.funds == null ? {} : { funds: clampInteger(raw.funds, 0, 99999, null) }),
    round: clampInteger(raw.round, 1, MAX_ROUND, 14),
    maxPopulation: clampInteger(raw.maxPopulation, 1, MAX_POPULATION, MAX_POPULATION),
    boardCols,
    boardRows,
    mapId: map?.id || "",
    disabledCells: [...disabled],
    targetBond: getBond(raw.targetBond)?.stackable ? raw.targetBond : "skillfulShip",
    strategyId: getStrategy(raw.strategyId) ? raw.strategyId : "",
    strategyTargetUid: usedUids.has(raw.strategyTargetUid) ? raw.strategyTargetUid : "",
    bondActivationMode: ["manual", "force_active"].includes(raw.bondActivationMode) ? raw.bondActivationMode : "auto",
    manualActiveBonds: [...new Set(manualActiveBonds.filter((id) => getBond(id)))],
    initialStacks: Object.fromEntries(
      Object.entries(configRecord(raw.initialStacks))
        .filter(([key]) => getBond(key))
        .map(([key, value]) => [key, clampInteger(value, 0, MAX_COVENANT_STACKS, 0)])
    ),
    capJumpMode: configBoolean(raw.capJumpMode, true),
    globalEvents: normalizeEvents(raw.globalEvents),
    rules: {
      rounding: ["floor", "round"].includes(rules.rounding) ? rules.rounding : "ceil",
      capOrder: rules.capOrder === "add_first" ? "add_first" : "mult_first",
      duplicateGrantRule: ["per_copy", "highest_only"].includes(rules.duplicateGrantRule) ? rules.duplicateGrantRule : "by_tier",
      stackCapBoosts: configBoolean(rules.stackCapBoosts, true),
    },
    units,
  };
}

export function configEnvelope(state) {
  return { version: CONFIG_VERSION, state: normalizeState(state) };
}

function migrateLegacyBoard(state) {
  const map = getBattlefieldMap(LEGACY_MAP_IDS[state?.mapId]);
  if (!map || !Array.isArray(state.units)) return state;

  // The old battlefield rows were stored bottom to top. Mirror facings along with positions.
  const units = state.units.map((unit) => {
    if (!unit || unit.zone === "bench") return unit;
    const y = boardCoordinate(unit.y, map.rows);
    return { ...unit, y: y === null ? null : map.rows - 1 - y, facing: MIRRORED_FACING[unit.facing] ?? unit.facing };
  });
  return { ...state, mapId: map.id, units };
}

export function readConfiguration(parsed) {
  if (Object.prototype.hasOwnProperty.call(configRecord(parsed), "version")) {
    if (parsed.version === CONFIG_VERSION) return normalizeState(parsed.state);
    if (parsed.version === 1) return normalizeState(migrateLegacyBoard(parsed.state));
    throw new Error("Unsupported configuration version");
  }
  return normalizeState(migrateLegacyBoard(parsed));
}

export function encodeShareConfig(state) {
  const bytes = new TextEncoder().encode(JSON.stringify(configEnvelope(state)));
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export function decodeShareConfig(token) {
  if (!/^[A-Za-z0-9_-]+$/.test(token)) throw new Error("Invalid share link");
  const binary = atob(token.replace(/-/g, "+").replace(/_/g, "/"));
  const bytes = Uint8Array.from(binary, (character) => character.charCodeAt(0));
  return readConfiguration(JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes)));
}

function readWorkspace(storage, key) {
  const saved = storage?.getItem(key);
  if (!saved) return null;
  const parsed = JSON.parse(saved);
  return { state: readConfiguration(parsed), view: parsed.view };
}

function writeWorkspace(storage, key, state, view) {
  storage.setItem(key, JSON.stringify({ ...configEnvelope(state), view }));
}

export function readLocalWorkspace(storage) {
  return readWorkspace(storage, LOCAL_CONFIG_KEY);
}

export function readLocalConfig(storage) {
  return readLocalWorkspace(storage)?.state ?? null;
}

export function writeLocalConfig(storage, state, view) {
  writeWorkspace(storage, LOCAL_CONFIG_KEY, state, view);
}

export function sendStackDbRequest(hash) {
  try {
    window.localStorage.setItem(STACK_DB_REQUEST_KEY, JSON.stringify({ hash, expiresAt: Date.now() + 30_000 }));
  } catch {
    // The link also carries the action if storage is unavailable.
  }
}

export function takeStackDbRequest() {
  try {
    const storage = window.localStorage;
    const saved = storage.getItem(STACK_DB_REQUEST_KEY);
    if (saved === null) return "";
    storage.removeItem(STACK_DB_REQUEST_KEY);
    const { hash, expiresAt } = JSON.parse(saved);
    return typeof hash === "string" && expiresAt > Date.now() ? hash : "";
  } catch {
    return "";
  }
}

export function readSharedWorkspace(storage, token) {
  return readWorkspace(storage, `${SHARED_CONFIG_KEY}:${token}`);
}

export function readSharedSession(storage, token) {
  return readSharedWorkspace(storage, token)?.state ?? null;
}

export function writeSharedSession(storage, token, state, view) {
  writeWorkspace(storage, `${SHARED_CONFIG_KEY}:${token}`, state, view);
}

export function clearSharedSession(storage, token) {
  storage?.removeItem(`${SHARED_CONFIG_KEY}:${token}`);
}

export function readSavedPresets(storage) {
  const entries = JSON.parse(storage.getItem(SAVED_PRESETS_KEY) || "[]");
  if (!Array.isArray(entries)) return [];
  return entries.flatMap((entry) => {
    if (typeof entry?.id !== "string" || !entry.id.startsWith("user-") ||
      typeof entry.name !== "string" || !entry.name.trim()) return [];
    try {
      return [{ id: entry.id, name: entry.name, state: readConfiguration(entry.config) }];
    } catch (_) {
      return [];
    }
  });
}

export function writeSavedPresets(storage, presets) {
  storage.setItem(SAVED_PRESETS_KEY, JSON.stringify(presets.map(({ id, name, state }) => ({
    id, name, config: configEnvelope(state),
  }))));
}

