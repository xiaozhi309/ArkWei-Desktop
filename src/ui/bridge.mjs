import { GAME_DATA } from "./vendor/arkwei-core/data.mjs";
import { getOperator, getEquipment, toggleUnitIsomorphismBond } from "./vendor/arkwei-core/engine.mjs";
import { PRESETS } from "./vendor/arkwei-core/presets.mjs";
import { identityPatch, toggleEquipment, toBoardState } from "./live-logic.mjs";

export const MOCK_SCENARIOS = [
  ["r10", "R10 · 远见 + 灵巧"],
  ["r14", "R14 · 远见高叠层"],
  ["cap", "R14 · 999 满层接管"],
  ["rewards", "R12 · 重锤 / 不融冰 / 精准 / 奇迹"],
  ["standby", "待命 · 未检测到游戏窗口"],
];

const STORAGE_KEY = "arkwei.desktop.preview.v1";
const RECOMMENDATION = "chess_item_2_08_e_b";
const MOCK_WINDOWS = [{ hwnd: "1001", title: "明日方舟 · 卫戍协议", processName: "Arknights", width: 1600, height: 900 }];
const copy = structuredClone;
const makeId = () => globalThis.crypto?.randomUUID?.() ?? `ui-${Date.now()}-${Math.random().toString(36).slice(2)}`;

export function mockScenario(id) {
  const mixed = id === "rewards";
  const connected = id !== "standby";
  const round = mixed ? 12 : id === "r10" ? 10 : connected ? 14 : 1;
  const names = mixed
    ? ["哈洛德", "雪猎", "耶拉", "维娜·维多利亚", "水灯心", "空弦", "云迹", "远牙", "凛御银灰", "澄闪"]
    : ["空弦", "渡桥", "逻各斯", "华法琳", "仇白", "帕拉斯", "妮芙", "阿米娅（医疗）"];
  const positions = [[1, 0], [5, 1], [4, 3], [1, 3], [5, 2], [3, 2], [3, 0], [6, 1], [6, 0]];
  if (round === 14) positions[2] = [2, 3];
  const count = mixed ? 9 : 7;
  const units = connected ? names.map((name, i) => {
    const op = GAME_DATA.operators.find(candidate => candidate.name === name);
    const [x, y] = i < count ? positions[i] : [null, null];
    return {
      uid: `${id}-${i}`, opId: op.id, opName: op.name, tier: op.tier,
      zone: i < count ? "board" : "bench", x, y, benchIndex: i < count ? null : i - count,
      facing: i % 2 && !(round === 14 && i === 3) ? "left" : "right", quality: "elite", eliteLocked: false,
      equipment: i < (mixed ? 5 : 3) ? [RECOMMENDATION] : [],
      equipmentLocked: false, traitDisabled: false,
      identityConfidence: i === 1 || i === 4 ? 0.62 : 0.98,
      identityStatus: i === 1 || i === 4 ? "guess" : "sure", sourceTag: "mock",
    };
  }) : [];
  return {
    connected, battlefieldRecognized: connected, inPrepPhase: connected, mapId: connected ? "10" : null, rawMapCode: connected ? "m10" : null,
    round, funds: connected ? 27 : null, strategyId: connected ? "band_limit" : null, strategyLocked: false,
    initialStacks: mixed ? { victoriaShip: 23, kjeragShip: 98, preciShip: 50, miraShip: 96 }
      : connected ? { visiShip: id === "cap" ? 999 : id === "r14" ? 147 : 77, skillfulShip: 32 } : {},
    observedBonds: mixed ? ["victoriaShip", "kjeragShip", "preciShip", "miraShip"]
      : connected ? ["visiShip", "skillfulShip"] : [],
    visionCapRemainder: null, units, lastRecognizedAt: null, warnings: [],
  };
}

function defaultSettings() {
  return {
    windowMode: "sidebar", theme: "night", captureMode: "wgc", hideYellowBorder: false, recognitionMode: "normal",
    alwaysOnTop: false,
    hotkeys: { toggleSidebar: "Alt+Q", toggleWorkbench: "Alt+W", recognizeNow: "Alt+R" },
    updateSettings: { channel: "github", gitHubProxyUrl: "", gitHubToken: "", mirrorChyanRid: "", mirrorChyanCdk: "" },
  };
}

function subscribe(listeners, event, callback) {
  const handlers = listeners.get(event) ?? new Set();
  handlers.add(callback);
  listeners.set(event, handlers);
  return () => handlers.delete(callback);
}

export function createWebViewBridge(webview, { timeoutMs = 30000 } = {}) {
  const pending = new Map();
  const listeners = new Map();
  webview.addEventListener("message", ({ data }) => {
    let message;
    try { message = typeof data === "string" ? JSON.parse(data) : data; } catch { return; }
    if (!message) return;
    if (message.event) {
      for (const callback of listeners.get(message.event) ?? []) callback(message.payload);
      return;
    }
    const response = pending.get(message.id);
    if (!response) return;
    pending.delete(message.id);
    clearTimeout(response.timer);
    if (message.ok) response.resolve(message.result);
    else response.reject(Object.assign(new Error(message.error?.message ?? "宿主请求失败"), { code: message.error?.code }));
  });
  return {
    isMock: false,
    on: (event, callback) => subscribe(listeners, event, callback),
    request(method, params = {}) {
      return new Promise((resolve, reject) => {
        const id = makeId();
        const timer = setTimeout(() => {
          pending.delete(id);
          reject(new Error(`宿主响应超时（${method}）`));
        }, method === "downloadAndApplyUpdate" ? Math.max(timeoutMs, 900000) : timeoutMs);
        pending.set(id, { resolve, reject, timer });
        try { webview.postMessage(JSON.stringify({ id, method, params })); }
        catch (error) {
          clearTimeout(timer);
          pending.delete(id);
          reject(error);
        }
      });
    },
  };
}

export function createMockBridge({ storage, schedule = setTimeout, overrides = null } = {}) {
  try { storage ??= globalThis.localStorage; } catch { /* private browsing */ }
  let saved;
  try { saved = JSON.parse(storage?.getItem(STORAGE_KEY)); } catch { /* unreadable preview state */ }
  const listeners = new Map();
  const baseSettings = defaultSettings();
  const mergedSettings = {
    ...baseSettings,
    ...saved?.settings,
    ...(overrides?.theme ? { theme: overrides.theme } : {}),
    ...(overrides?.windowMode ? { windowMode: overrides.windowMode } : {}),
  };
  const scenario = overrides?.scenario ?? saved?.scenario ?? "r10";
  const workspace = {
    presets: [], replays: [],
    staticState: copy(PRESETS[0].state), windowMode: "sidebar",
    ...saved,
    settings: mergedSettings,
    windowMode: overrides?.windowMode ?? saved?.windowMode ?? "sidebar",
    scenario,
    appInfo: { version: "0.1.0-preview", name: "ArkWei Desktop", isMock: true },
  };
  workspace.liveState = overrides?.scenario ? mockScenario(scenario) : (workspace.liveState ?? mockScenario(scenario));
  let selectedHwnd = overrides?.scenario
    ? (workspace.liveState.connected ? "1001" : null)
    : (saved?.selectedHwnd ?? (workspace.liveState.connected ? "1001" : null));
  let updateRunning = false;
  let maximized = false;
  let alwaysOnTop = Boolean(workspace.settings.alwaysOnTop);
  const emit = (event, payload) => {
    for (const callback of listeners.get(event) ?? []) callback(copy(payload));
  };
  function persist() {
    try { storage?.setItem(STORAGE_KEY, JSON.stringify({ ...workspace, selectedHwnd })); } catch { /* keep session state */ }
  }
  function captureStatus() {
    const connected = Boolean(selectedHwnd);
    return {
      connected, hwnd: selectedHwnd, mode: "wgc",
      windowTitle: connected ? MOCK_WINDOWS[0].title : null, autoDetected: true,
      lastCapturedAt: workspace.liveState.lastRecognizedAt,
      message: connected ? "浏览器模拟自动锁定" : "未监测到明日方舟窗口",
    };
  }
  function setLive(liveState, captureChanged = false) {
    workspace.liveState = liveState;
    persist();
    emit("liveStateUpdated", liveState);
    const status = captureStatus();
    if (captureChanged) emit("captureStatusChanged", status);
    return { liveState, captureStatus: status };
  }
  function recognize() {
    return setLive({
      ...workspace.liveState,
      connected: Boolean(selectedHwnd),
      lastRecognizedAt: selectedHwnd ? new Date().toISOString() : null,
    }, true);
  }
  function applySettings(patch) {
    const current = workspace.settings;
    workspace.settings = {
      ...current, ...patch,
      hotkeys: { ...current.hotkeys, ...patch.hotkeys },
      updateSettings: { ...current.updateSettings, ...patch.updateSettings },
    };
    persist();
    return { settings: workspace.settings };
  }
  function switchScenario(scenario) {
    if (!MOCK_SCENARIOS.some(([id]) => id === scenario)) throw new Error("未知预览场景");
    workspace.scenario = scenario;
    const liveState = mockScenario(scenario);
    selectedHwnd = liveState.connected ? "1001" : null;
    return setLive(liveState, true);
  }
  function changeRecord(key, id, item) {
    const list = workspace[key];
    const index = list.findIndex(record => record.id === id);
    if (index < 0 && item) list.unshift(item);
    else if (index >= 0 && item) list[index] = item;
    else if (index >= 0) list.splice(index, 1);
    persist();
    return { [key]: list };
  }
  const record = (item, fallbackName) => ({
    ...copy(item), id: item.id || makeId(), name: item.name || fallbackName,
    createdAt: item.createdAt || new Date().toISOString(),
  });
  function updateUnit(params) {
    const unit = workspace.liveState.units.find(item => item.uid === params.uid);
    if (!unit) throw new Error("干员已离开当前阵容");
    const next = { ...unit };
    if (params.opId != null) Object.assign(next, identityPatch(params.opId));
    for (const key of ["quality", "facing", "traitDisabled", "zone", "x", "y", "benchIndex"]) {
      if (Object.hasOwn(params, key)) next[key] = params[key];
    }
    if (params.facing) next.facingLocked = true;
    if (params.facingLocked != null) next.facingLocked = params.facingLocked;
    if (params.quality != null) next.eliteLocked = true;
    if (params.locked != null) next.identityStatus = params.locked ? "locked" : "guess";
    if (Array.isArray(params.equipment)) next.equipment = [...params.equipment];
    if (params.convertBondId != null) next.equipment = toggleUnitIsomorphismBond(next, params.convertBondId);
    if (params.toggleEquipId != null) next.equipment = toggleEquipment(next, params.toggleEquipId);
    if (["equipment", "convertBondId", "toggleEquipId"].some(key => Object.hasOwn(params, key))) next.equipmentLocked = true;
    if (next.zone === "bench") {
      Object.assign(next, { x: null, y: null });
      if (next.benchIndex == null) {
        const used = new Set(workspace.liveState.units.filter(u => u !== unit && u.zone === "bench").map(u => u.benchIndex));
        let idx = 0;
        while (used.has(idx)) idx++;
        next.benchIndex = idx;
      }
    } else if (next.zone === "board") {
      next.benchIndex = null;
    }
    delete next.locked;
    return setLive({ ...workspace.liveState, units: workspace.liveState.units.map(item => item === unit ? next : item) });
  }
  function checkUpdate({ channel = workspace.settings.updateSettings.channel }) {
    const result = {
      available: true, currentVersion: workspace.appInfo.version, latestVersion: "0.1.1-preview",
      releaseNotes: "浏览器预览更新 · 模拟下载与安装进度", assets: [], channel,
    };
    if (channel === "mirrorchyan" && !workspace.settings.updateSettings.mirrorChyanRid?.trim()) {
      return { ...result, available: false, errorCode: "rid_missing", errorMessage: "请先配置 Mirror酱 rid。" };
    }
    return result;
  }
  const methods = {
    getInitialState: () => ({ ...workspace, captureStatus: captureStatus(), windowState: { maximized, alwaysOnTop } }),
    setWindowMode({ mode }) {
      if (mode !== "sidebar" && mode !== "workbench") throw new Error("未知窗口模式");
      workspace.windowMode = mode;
      workspace.settings.windowMode = mode;
      if (mode === "sidebar") maximized = false;
      persist();
      const payload = { windowMode: mode };
      emit("windowModeChanged", payload);
      emit("windowStateChanged", { maximized, alwaysOnTop });
      return payload;
    },
    windowCommand({ command }) {
      if (command === "maximize") maximized = true;
      else if (command === "restore") maximized = false;
      else if (command === "togglePin") {
        alwaysOnTop = !alwaysOnTop;
        applySettings({ alwaysOnTop });
      }
      const state = { ok: true, maximized, alwaysOnTop };
      emit("windowStateChanged", { maximized, alwaysOnTop });
      return state;
    },
    resizeWindow: () => ({ ok: true }),
    setBoardZoom: () => ({ ok: true }),
    triggerRecognition: recognize,
    recognizeImage() { throw new Error("浏览器预览未连接识别引擎，请在 Windows 桌面端导入截图"); },
    setCaptureMode({ mode, hideYellowBorder = workspace.settings.hideYellowBorder }) {
      if (!["auto", "wgc"].includes(mode)) throw new Error("未知捕获模式");
      const result = applySettings({ captureMode: mode, hideYellowBorder });
      emit("captureStatusChanged", captureStatus());
      return result;
    },
    listCandidateWindows: () => ({ windows: MOCK_WINDOWS.map(item => ({ ...item, isSelected: item.hwnd === selectedHwnd })) }),
    selectGameWindow({ hwnd, autoDetect }) {
      if (autoDetect && workspace.scenario === "standby") return { captureStatus: captureStatus() };
      if (!autoDetect && !MOCK_WINDOWS.some(item => item.hwnd === hwnd)) throw new Error("游戏窗口已关闭");
      return switchScenario(workspace.scenario === "standby" ? "r10" : workspace.scenario);
    },
    updateLiveUnit: updateUnit,
    newMatch: () => setLive({ ...mockScenario("standby"), matchId: crypto.randomUUID() }),
    setLiveMeta(params) {
      const live = { ...workspace.liveState };
      if (params.banEdit || params.banComplete != null) {
        const slots = copy(live.match?.slots ?? []);
        const edit = params.banEdit;
        if (edit) {
          const i = slots.findIndex(s => s.group === edit.group && s.slot === edit.slot);
          if (params.removeBan && i>=0) slots.splice(i,1);
          else slots[i < 0 ? slots.length : i] = { ...edit, manual: true };
        }
        const complete = params.banComplete ?? (live.match?.status === "complete" && !!edit?.opId);
        live.match = { ...live.match, slots, status: complete ? "complete" : "partial" };
      }
      if ("strategyId" in params && params.strategyId !== live.strategyId) live.strategyTargetUid = "";
      for (const key of ["mapId", "round", "funds", "strategyId", "strategyTargetUid", "strategyLocked", "initialStacks", "visionCapRemainder"]) {
        if (Object.hasOwn(params, key)) live[key] = copy(params[key]);
      }
      return setLive(live);
    },
    resetLiveLocks() {
      const recognition = mockScenario(workspace.scenario);
      return setLive({
        ...workspace.liveState, strategyLocked: false,
        units: workspace.liveState.units.map(unit => {
          const original = recognition.units.find(item => item.uid === unit.uid);
          const op = getOperator(unit.opId);
          return {
            ...unit, facingLocked: false, eliteLocked: false, equipmentLocked: false,
            identityStatus: unit.identityStatus === "locked" ? original?.identityStatus ?? "guess" : unit.identityStatus,
            identityConfidence: unit.identityStatus === "locked" ? original?.identityConfidence ?? 0 : unit.identityConfidence,
            ...(original && unit.identityStatus === "locked" ? { opId: original.opId, opName: original.opName, tier: original.tier } : {}),
            equipment: unit.equipment.filter(id => getEquipment(id)),
            opName: original && unit.identityStatus === "locked" ? original.opName : op?.name ?? unit.opName,
          };
        }),
      });
    },
    saveLiveToStatic({ name, alsoSaveReplay }) {
      if (!workspace.liveState.connected) throw new Error("当前没有实况可以转存");
      const { mapId, round, funds, strategyId, strategyTargetUid, initialStacks, visionCapRemainder, units } = toBoardState(workspace.liveState);
      workspace.staticState = { name, mapId, round, funds, strategyId, strategyTargetUid, initialStacks, visionCapRemainder, units };
      let replay;
      if (alsoSaveReplay) {
        replay = record({ name, state: workspace.staticState }, `实况 · R${round}`);
        changeRecord("replays", replay.id, replay);
      }
      persist();
      return { staticState: workspace.staticState, replay };
    },
    saveStaticState({ staticState }) {
      workspace.staticState = copy(staticState);
      persist();
      return { ok: true };
    },
    savePreset({ preset }) {
      const item = record(preset, "未命名预设");
      return changeRecord("presets", item.id, item);
    },
    deletePreset: ({ id }) => changeRecord("presets", id),
    saveReplay({ replay }) {
      const item = record(replay, "未命名复盘");
      return changeRecord("replays", item.id, item);
    },
    deleteReplay: ({ id }) => changeRecord("replays", id),
    saveSettings: ({ settings }) => applySettings(settings),
    checkUpdate,
    downloadAndApplyUpdate(params) {
      const result = checkUpdate(params);
      if (!result.available) throw new Error(result.errorMessage ?? "暂无更新");
      if (updateRunning) return { started: false, message: "更新已在进行中" };
      updateRunning = true;
      const steps = [[0, "downloading", "开始下载"], [45, "downloading", "正在下载"], [90, "verifying", "校验安装包"], [100, "completed", "浏览器模拟安装完成"]];
      steps.forEach(([percent, stage, message], index) => schedule(() => {
        if (percent === 100) updateRunning = false;
        emit("updateProgress", { stage, percent, message });
      }, index * 340));
      return { started: true, message: "正在模拟下载更新" };
    },
    openExternalUrl({ url }) {
      const target = new URL(url);
      if (target.protocol !== "https:") throw new Error("仅支持 HTTPS 链接");
      globalThis.open?.(target.href, "_blank", "noopener,noreferrer");
      return { ok: true };
    },
    setMockScenario: ({ scenario }) => switchScenario(scenario),
  };
  return {
    isMock: true,
    on: (event, callback) => subscribe(listeners, event, callback),
    async request(method, params = {}) {
      if (!Object.hasOwn(methods, method)) throw new Error(`未知方法：${method}`);
      return copy(methods[method](copy(params)));
    },
  };
}

export function createBridge(browser = globalThis.window) {
  const webview = browser?.chrome?.webview;
  if (typeof webview?.postMessage === "function") return createWebViewBridge(webview);
  const params = new URLSearchParams(browser?.location?.search ?? "");
  const overrides = {};
  const mode = params.get("mode");
  if (mode === "sidebar" || mode === "workbench") overrides.windowMode = mode;
  const theme = params.get("theme");
  if (theme === "night" || theme === "classic") overrides.theme = theme;
  const scenario = params.get("scenario");
  if (MOCK_SCENARIOS.some(([id]) => id === scenario)) overrides.scenario = scenario;
  const stateless = Object.keys(overrides).length > 0 || params.has("tab") || params.has("clean");
  return createMockBridge({
    storage: stateless ? { getItem: () => null, setItem: () => {} } : undefined,
    overrides: Object.keys(overrides).length > 0 ? overrides : null,
  });
}
