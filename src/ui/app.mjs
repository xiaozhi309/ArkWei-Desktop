import { liveBanIds, renderBondBans, renderMatchInfo, renderOperatorSheet } from "./match-info.mjs";
import { bindDetails, openBottomSheet } from "./detail-sheet.mjs?v=2";
import { mountEditor } from "./unit-editor.mjs";
import { createBridge, MOCK_SCENARIOS } from "./bridge.mjs";
import { createContextMenu } from "./context-menu.mjs?v=7";
import { CLOCKWISE_NEXT, elitePatch, escapeHtml as esc, optimizeLivePlacement, rankTargets, toBoardState } from "./live-logic.mjs?v=2";
import { getBattlefieldMap } from "./vendor/arkwei-core/maps.mjs";
import { getBond, getOperator, getStrategy, simulateRound } from "./vendor/arkwei-core/engine.mjs";
import { calculateRoundRewards } from "./vendor/arkwei-core/rewards.mjs";
import { button, renderSidebar, selectField } from "./sidebar.mjs?v=12";
import { blankBoard, normalizeBoard, renderUpdateStatus, renderWorkbench, STRATEGIES, TABS } from "./workbench.mjs?v=12";

const app = document.querySelector("#app");
const sheetHost = document.createElement("div");
sheetHost.id = "sheet-host";
app.after(sheetHost);
const openSheets = [];
const toast = document.querySelector("#app-notice");
const dialog = document.querySelector("#app-dialog");
const dialogBody = document.querySelector("#dialog-body");
const sandbox = document.querySelector("#sandbox-frame");
const tools = new Map([
  ["static", [sandbox, "index"]],
  ["aegir", [document.querySelector("#aegir-frame"), "aegir"]],
  ["db", [document.querySelector("#db-frame"), "db"]],
]);
const bridge = createBridge();
const previewParams = bridge.isMock ? new URLSearchParams(globalThis.location?.search ?? "") : new URLSearchParams();
const previewClean = previewParams.get("clean") === "1" || previewParams.get("clean") === "true";
if (bridge.isMock && globalThis.location?.hash?.includes("figmacapture=")) {
  const s = document.createElement("script");
  s.src = "https://mcp.figma.com/mcp/html-to-design/capture.js";
  s.async = true;
  document.head.append(s);
}
const menu = createContextMenu();
const request = (method, params) => bridge.request(method, params);
const model = {
  windowMode: "sidebar", settings: {}, live: { units: [] }, staticState: blankBoard(),
  presets: [], capture: {}, tab: "live", liveSelected: "", expandedStackBond: "", target: "", ledgerBond: "",
  windowState: { maximized: false, alwaysOnTop: false },
};
const isLiveView = () => model.tab === "live";
bindDetails(app);
let toastTimer;
let optimizeRun = 0;
let updateCheck = 0;
let staticWrites = Promise.resolve();
let settingsWrites = Promise.resolve();
let liveSignature = "", facingReady = Promise.resolve();
function scheduleFacing() { model.facingResult = null; }
let dirtyLive = false;
app.addEventListener("close", () => {
  if (dirtyLive) queueMicrotask(refreshLive);
}, true);

document.addEventListener("error", event => {
  const target = event.target;
  if (!(target instanceof HTMLImageElement) || !target.matches(".avatar-img")) return;
  const fallback = target.dataset.fallbackSrc;
  if (fallback && !target.dataset.fallbackTried) {
    target.dataset.fallbackTried = "1";
    target.src = fallback;
    return;
  }
  target.hidden = true;
}, true);

function notice(message, error = false) {
  clearTimeout(toastTimer);
  toast.innerHTML = `<div class="toast ${error ? "toast-error" : ""}">${esc(message)}</div>`;
  if (dialog.open) {
    dialog.querySelector(".dialog-status")?.remove();
    const status = document.createElement("p");
    status.className = `dialog-status ${error ? "is-danger" : ""}`;
    status.setAttribute("role", "status");
    status.textContent = message;
    dialogBody.append(status);
  }
  toastTimer = setTimeout(() => { toast.textContent = ""; }, error ? 6000 : 3200);
}

function safe(action) {
  return (...args) => {
    try { return Promise.resolve(action(...args)).catch(error => notice(error.message, true)); }
    catch (error) { return notice(error.message, true); }
  };
}

const SIDEBAR_WIDTH_KEY = "arkwei.desktop.sidebarWidth";
const SIDEBAR_MIN_WIDTH = 300;
const SIDEBAR_MAX_WIDTH = 720;
const SIDEBAR_DEFAULT_WIDTH = 352;

function clampSidebarWidth(value) {
  const max = Math.max(SIDEBAR_MIN_WIDTH, Math.min(SIDEBAR_MAX_WIDTH, window.innerWidth || SIDEBAR_MAX_WIDTH));
  const num = Number(value);
  if (!Number.isFinite(num) || num <= 0) return Math.min(SIDEBAR_DEFAULT_WIDTH, max);
  return Math.round(Math.max(SIDEBAR_MIN_WIDTH, Math.min(max, num)));
}

function loadPreviewSidebarWidth() {
  const fromParam = Number(previewParams.get("width"));
  if (Number.isFinite(fromParam) && fromParam > 0) return clampSidebarWidth(fromParam);
  try {
    const saved = Number(localStorage.getItem(SIDEBAR_WIDTH_KEY));
    if (Number.isFinite(saved) && saved > 0) return clampSidebarWidth(saved);
  } catch { /* ignore storage errors */ }
  return SIDEBAR_DEFAULT_WIDTH;
}

let previewSidebarWidth = bridge.isMock ? loadPreviewSidebarWidth() : SIDEBAR_DEFAULT_WIDTH;
let sidebarDrag = null;

function applySidebarWidth() {
  if (!bridge.isMock) return;
  previewSidebarWidth = clampSidebarWidth(previewSidebarWidth);
  document.documentElement.style.setProperty("--sidebar-width", `${previewSidebarWidth}px`);
}

const RESIZE_EDGES = ["n", "s", "w", "e", "nw", "ne", "sw", "se"];

const ICONS = {
  sidebarActive: '<svg width="15" height="15" viewBox="0 0 16 16" aria-hidden="true"><rect x="1.5" y="2.5" width="13" height="11" rx="1.5" fill="none" stroke="currentColor" stroke-width="1.4"/><rect x="10" y="3.2" width="3.8" height="9.6" rx="0.5" fill="currentColor" opacity="0.88"/><path d="M10 2.5v11" stroke="currentColor" stroke-width="1.35"/></svg>',
  workbench: '<svg width="15" height="15" viewBox="0 0 16 16" aria-hidden="true"><rect x="1.5" y="2.5" width="13" height="11" rx="1.5" fill="none" stroke="currentColor" stroke-width="1.4"/><path d="M6 2.5v11" stroke="currentColor" stroke-width="1.4"/></svg>',
  themeNight: '<svg width="14" height="14" viewBox="0 0 16 16" aria-hidden="true"><path d="M13 9.7A5.4 5.4 0 0 1 6.3 3a5.5 5.5 0 1 0 6.7 6.7Z" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round"/></svg>',
  themeClassic: '<svg width="14" height="14" viewBox="0 0 16 16" aria-hidden="true"><circle cx="8" cy="8" r="3" fill="none" stroke="currentColor" stroke-width="1.4"/><path d="M8 1.5v1.6M8 12.9v1.6M1.5 8h1.6M12.9 8h1.6M3.4 3.4l1.1 1.1M11.5 11.5l1.1 1.1M12.6 3.4l-1.1 1.1M4.5 11.5l-1.1 1.1" stroke="currentColor" stroke-width="1.3" stroke-linecap="round"/></svg>',
  pin: '<svg width="14" height="14" viewBox="0 0 16 16" aria-hidden="true"><path d="M9.8 2.4 13.6 6.2l-1.1 1.1-.8-.3-2.5 2.5.4 1.8-1 1-2.5-2.5-3.2 3.2-.7-.7 3.2-3.2L2.9 6.6l1-1 1.8.4 2.5-2.5-.3-.8 1.9-.3Z" fill="none" stroke="currentColor" stroke-width="1.25" stroke-linejoin="round"/></svg>',
  pinFill: '<svg width="14" height="14" viewBox="0 0 16 16" aria-hidden="true"><path d="M9.8 2.4 13.6 6.2l-1.1 1.1-.8-.3-2.5 2.5.4 1.8-1 1-2.5-2.5-3.2 3.2-.7-.7 3.2-3.2L2.9 6.6l1-1 1.8.4 2.5-2.5-.3-.8 1.9-.3Z" fill="currentColor" stroke="currentColor" stroke-width="1" stroke-linejoin="round"/></svg>',
  minimize: '<svg width="13" height="13" viewBox="0 0 16 16" aria-hidden="true"><path d="M3 8.5h10" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/></svg>',
  maximize: '<svg width="13" height="13" viewBox="0 0 16 16" aria-hidden="true"><rect x="3" y="3" width="10" height="10" rx="1" fill="none" stroke="currentColor" stroke-width="1.4"/></svg>',
  restore: '<svg width="13" height="13" viewBox="0 0 16 16" aria-hidden="true"><rect x="2.8" y="5" width="8.2" height="8.2" rx="1" fill="none" stroke="currentColor" stroke-width="1.35"/><path d="M5 5V3.5a.8.8 0 0 1 .8-.8h6.7a.8.8 0 0 1 .8.8v6.7a.8.8 0 0 1-.8.8H11" fill="none" stroke="currentColor" stroke-width="1.35"/></svg>',
  close: '<svg width="13" height="13" viewBox="0 0 16 16" aria-hidden="true"><path d="M3.5 3.5 12.5 12.5M12.5 3.5 3.5 12.5" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/></svg>',
};

function renderStrategy(live, strategy) {
  const label = `<small>策略${live.strategyLocked ? " · 锁定" : ""}</small><strong>${esc(strategy?.name ?? "—")}</strong>`;
  const options = [["auto", "自动识别"], ...STRATEGIES];
  const selected = live.strategyLocked ? (live.strategyId ?? "") : "auto";
  if (!live.connected) return `<span>${label}</span>`;
  return `<details class="strategy-dropdown">
    <summary class="strip-strategy" title="${esc(strategy?.description ?? "选择开局策略")}" aria-label="选择开局策略">${label}<i aria-hidden="true"></i></summary>
    <div class="strategy-options" role="group" aria-label="开局策略">${options.map(([id, name]) =>
      button("choose-live-strategy", name, { value: id, attrs: `aria-pressed="${id === selected}"` })).join("")}</div>
  </details>`;
}

function renderHeader() {
  const live = model.live;
  const sidebar = model.windowMode === "sidebar";
  const connected = Boolean(model.capture?.connected);
  const connLabel = connected ? "已连接" : "未连接";
  const strategy = getStrategy(live.strategyId);
  const maximized = Boolean(model.windowState?.maximized);
  const connTip = connected
    ? `${model.capture?.message ?? "已连接游戏窗口"}${model.capture?.windowTitle ? ` · ${model.capture.windowTitle}` : ""}（点击可手动切换）`
    : "未识别到《明日方舟》游戏窗口，正在自动监测（点击可手动选择）";
  const infoReady = live.mapId && (live.match?.coreBonds?.length || live.match?.extraBonds?.length || live.match?.fullBonds?.length);
  const readState = (page, done) => `<div class="${done ? "ready" : ""}">${page} ${done ? "已识别" : "待识别"}</div>`;
  const recognitionButtons = `
    ${button("recognize", "识别", { attrs: `title="识别开局禁用（BAN 位）、局内信息或战场 · ${esc(model.settings.hotkeys?.recognizeNow)}"` })}
    <div class="read-status" role="status">${readState("本局信息", infoReady)}${readState("战场画面", live.battlefieldRecognized)}</div>`;
  const activeEdges = !sidebar ? RESIZE_EDGES : ["w", "e"];
  const resizeHandles = activeEdges.map(edge =>
    `<div class="resize-edge edge-${edge}${sidebar ? " is-sidebar-edge" : ""}" data-resize-edge="${edge}"${sidebar ? ' title="拖动调整侧栏宽度"' : ""}></div>`).join("");
  return `${resizeHandles}<header class="topbar">
    <div class="window-titlebar">
      <div class="titlebar-brand">
        <img class="titlebar-logo" src="./assets/equipment/isomorphism.webp" alt="" draggable="false">
        <span class="titlebar-title">ArkWei</span>
        <span class="build-version" title="${esc(model.appInfo?.version)}">v${esc((sidebar ? model.appInfo?.version?.replace("-preview.", "-p") : model.appInfo?.version) ?? "—")}</span>
        <span class="titlebar-sub">卫戍协议·规程</span>
      </div>
      <span class="titlebar-spacer"></span>
      <button type="button" class="capture-pill titlebar-conn ${connected ? "is-connected" : "is-disconnected"}" data-action="pick-window" title="${esc(connTip)}"><i></i><span>${connLabel}</span></button>
      <div class="titlebar-controls">
        ${sidebar ? `<button class="wbtn dock-control" data-action="toggle-dock" title="${model.settings.freeSidebar ? "自由拖动中，点击贴靠游戏" : "自动贴靠中，点击自由拖动"}">${model.settings.freeSidebar ? "自由" : "贴靠"}</button>` : ""}
        <button type="button" class="wbtn ${sidebar ? "is-active" : ""}" data-action="${sidebar ? "expand" : "collapse"}" title="${sidebar ? "侧边栏模式已激活 · 点击展开宽屏工作台 (Alt+W)" : "切换至游戏侧边栏 (Alt+W)"}" aria-label="${sidebar ? "展开工作台" : "收起侧栏"}" aria-pressed="${sidebar}">${sidebar ? ICONS.sidebarActive : ICONS.workbench}</button>
        <button type="button" class="wbtn" data-action="window-minimize" title="最小化" aria-label="最小化">${ICONS.minimize}</button>
        ${!sidebar ? `<button type="button" class="wbtn" data-action="window-maximize" title="${maximized ? "还原窗口" : "最大化"}" aria-label="${maximized ? "还原" : "最大化"}">${maximized ? ICONS.restore : ICONS.maximize}</button>` : ""}
        <button type="button" class="wbtn wbtn-close" data-action="window-close" title="关闭" aria-label="关闭">${ICONS.close}</button>
      </div>
    </div>
    <div class="topbar-inner">
      ${model.tab === "live" ? `<div class="live-strip">
        <span><small>回合</small><strong class="metric-num">${live.connected && live.roundSource !== "unknown" ? `R${live.round}` : "–"}</strong></span>
        <span><small>资金</small><strong class="metric-num">${live.funds ?? "–"}</strong></span>
        <span><small>地图</small><strong>${esc(getBattlefieldMap(live.mapId)?.name ?? "—")}</strong></span>
        ${renderStrategy(live, strategy)}
        ${recognitionButtons}
      </div>` : ""}
      ${sidebar ? `<nav class="tool-tabs" aria-label="侧栏工具">
        ${[["live","实况"],["static","叠层沙盒"],["aegir","阿戈尔"],["db","数据库"]].map(([id,name]) =>
          button("tab",name,{value:id,attrs:model.tab===id?'aria-current="page"':""})).join("")}
      </nav>` : `<nav class="workbench-tabs" aria-label="工作台">
        ${TABS.filter(([id])=>id!=="settings").map(([id, label]) => button("tab", label, { value: id, kind: model.tab === id ? "btn-soft" : "topbar-ghost",
          attrs: model.tab === id ? 'aria-current="page"' : "" })).join("")}
      </nav>`}
      ${["static","aegir"].includes(model.tab) ? `<div class="formation-link">
        <span role="status">${live.units.length ? `R${live.round} · ${live.units.length} 人` : "录入阵容"}</span>
        ${recognitionButtons}
        ${live.units.length ? button("copy-formation","载入实况",{kind:"btn-soft"}) : ""}
      </div>` : ""}
      ${bridge.isMock && !previewClean ? `<div class="preview-controls"><span class="preview-label">浏览器预览</span>
        ${selectField("场景", "scenario", model.scenario, MOCK_SCENARIOS, "mock")}
        ${button(sidebar ? "expand" : "collapse", sidebar ? "工作台宽屏" : "侧栏 352px", { kind: "topbar-ghost" })}
      </div>` : ""}
    </div>
  </header>`;
}

function applyTheme() {
  const theme = model.settings.theme === "classic" ? "classic" : "night";
  document.documentElement.dataset.theme = theme;
  document.querySelector('meta[name="theme-color"]').content = theme === "night" ? "#0b0c0d" : "#edf1eb";
}

const operatorTooltip = document.createElement("div");
operatorTooltip.className = "operator-tooltip";
operatorTooltip.setAttribute("aria-hidden", "true");
operatorTooltip.hidden = true;

function showOperatorTooltip(event) {
  const operator = event.target.closest("[data-operator-tip]");
  if (operator && operator.closest("[data-value]")?.dataset.value === model.liveSelected) return;
  if (!operator || event.relatedTarget instanceof Node && operator.contains(event.relatedTarget)) return;
  (dialog.open ? dialog : document.body).append(operatorTooltip);
  operatorTooltip.textContent = operator.dataset.operatorTip;
  operatorTooltip.hidden = false;
  const rect = operator.getBoundingClientRect();
  const { offsetWidth: width, offsetHeight: height } = operatorTooltip;
  const left = Math.max(8, Math.min(innerWidth - width - 8, rect.left + (rect.width - width) / 2));
  const top = rect.top - height - 6;
  operatorTooltip.style.left = `${left}px`;
  operatorTooltip.style.top = `${top > 8 ? top : rect.bottom + 6}px`;
}

function hideOperatorTooltip(event) {
  const operator = event.target.closest("[data-operator-tip]");
  if (operator && !(event.relatedTarget instanceof Node && operator.contains(event.relatedTarget))) operatorTooltip.hidden = true;
}

document.addEventListener("pointerover", showOperatorTooltip);
document.addEventListener("focusin", showOperatorTooltip);
document.addEventListener("pointerout", hideOperatorTooltip);
document.addEventListener("focusout", hideOperatorTooltip);
window.addEventListener("scroll", () => { operatorTooltip.hidden = true; }, true);

function toggleRosterEditor(button) {
  const grid = button.closest(".op-card-grid");
  const previous = grid.querySelector(".roster-toggle[aria-expanded=true]");
  previous?.setAttribute("aria-expanded", "false");
  grid.querySelector(".roster-editor")?.remove();
  const unit = model.live.units.find(item => item.uid === button.dataset.value);
  if (!unit || previous === button) return;
  const editor = document.createElement("div");
  editor.className = "roster-editor";
  button.closest(".op-card").after(editor);
  button.setAttribute("aria-expanded", "true");
  const active = Object.values(model.sim.bondViews).filter(b => b.active).map(b => b.id);
  mountEditor(editor, unit, change => change ? patchUnit({unit}, change) : button.click(), {live:true, active});
  editor.scrollIntoView({block:"nearest"});
}

function renderSoftwareBar() {
  const pinned = model.windowState?.alwaysOnTop ?? model.settings.alwaysOnTop;
  const classic = model.settings.theme === "classic";
  return `<footer class="software-bar" aria-label="软件工具">
    <button data-action="pick-window">${ICONS.workbench}窗口</button>
    <button data-action="window-pin" aria-pressed="${!!pinned}">${pinned ? ICONS.pinFill : ICONS.pin}置顶</button>
    <button data-action="theme">${classic ? ICONS.themeNight : ICONS.themeClassic}主题</button>
    <button data-action="tab" data-value="settings" aria-pressed="${model.tab==="settings"}"><svg width="15" height="15" viewBox="0 0 16 16" fill="none" stroke="currentColor"><path d="M1 5h3m4 0h7M1 11h7m4 0h3"/><circle cx="6" cy="5" r="2"/><circle cx="10" cy="11" r="2"/></svg>设置</button>
  </footer>`;
}

function render() {
  const roster = app.querySelector(".field-roster .detail-sheet[open]");
  const rosterUid = roster?.querySelector(".roster-toggle[aria-expanded=true]")?.dataset.value;
  const rosterScroll = roster?.scrollTop;
  operatorTooltip.hidden = true;
  applyTheme();
  app.dataset.mode = model.windowMode;
  app.dataset.mock = String(bridge.isMock);
  applySidebarWidth();
  const focused = document.activeElement;
  const focusKey = focused?.dataset.bind;
  const focusZone = focused?.dataset.zone;
  const focusAction = focused?.dataset.action;
  const focusValue = focused?.dataset.value;

  app.dataset.tool = model.tab;
  for (const group of app.querySelectorAll("[data-live-card]")) {
    cardStates.set(group.dataset.liveCard, group.open);
  }
  const sidebar = model.windowMode === "sidebar";
  const dps = "";
  const expanded = [...app.querySelectorAll("[data-preserve][open]")].map(el => el.dataset.preserve);
  const closed = [...app.querySelectorAll("details[data-details]:not([open])")].map(el => el.dataset.details);
  app.innerHTML = renderHeader() + (tools.has(model.tab) ? "" : sidebar && model.tab==="live" ? renderSidebar(model,dps) : renderWorkbench(model,dps)) + renderSoftwareBar();
  for (const el of app.querySelectorAll("[data-preserve]")) el.open = expanded.includes(el.dataset.preserve);
  for (const group of app.querySelectorAll("[data-live-card]")) {
    group.open = cardStates.get(group.dataset.liveCard) ?? group.open;
  }
  const editor = app.querySelector("[data-editor]");
  const unit = model.live.units.find(item => item.uid === model.liveSelected);
  if (editor && unit) {
    const active = Object.values(model.sim.bondViews).filter(b => b.active).map(b => b.id);
    mountEditor(editor, unit, change => change ? patchUnit({unit}, change) : actions["live-select"](unit.uid), {live:true,active});
  }
  app.querySelectorAll("details[data-details]").forEach(group => group.open = !sidebar && !closed.includes(group.dataset.details));
  if (roster) {
    app.querySelector(".field-roster summary")?.click();
    const current = [...app.querySelectorAll(".roster-toggle")].find(button => button.dataset.value === rosterUid);
    if (current) toggleRosterEditor(current);
    const sheet = app.querySelector(".field-roster .detail-sheet");
    if (sheet) sheet.scrollTop = rosterScroll;
  }
  const drawer = app.querySelector(".stack-detail-drawer");
  if (drawer) {
    const id = model.expandedStackBond;
    const existing = openSheets.find(e => e.kind === "stack" && e.id === id);
    drawer.remove();
    if (existing) {
      if (existing.html !== drawer.outerHTML) {
        existing.html = drawer.outerHTML;
        if (existing.body.querySelector(".stack-calculation[open]")) drawer.querySelector(".stack-calculation").open = true;
        existing.body.replaceChildren(drawer);
      }
    } else {
      const entry = { kind: "stack", id, html: drawer.outerHTML };
      Object.assign(entry, openBottomSheet(sheetHost, getBond(id)?.name + " · 本局禁用", drawer.outerHTML, {
        className: "bond-ban-sheet",
        onClose() {
          const index = openSheets.indexOf(entry);
          if (index >= 0) openSheets.splice(index, 1);
          if (model.expandedStackBond !== id) return;
          model.expandedStackBond = "";
          render();
          app.querySelector(`[data-action="toggle-stack-detail"][data-value="${id}"]`)?.focus({preventScroll:true});
        }
      }));
      openSheets.push(entry);
    }
  }
  const next = focusKey ? [...app.querySelectorAll("[data-bind]")].find(node => node.dataset.bind === focusKey && node.dataset.zone === focusZone)
    : focusAction ? [...app.querySelectorAll("[data-action]")].find(node => node.dataset.action === focusAction && node.dataset.value === focusValue) : null;
  next?.focus({ preventScroll: true });
  const bar = app.querySelector(".topbar");
  bar.classList.toggle("is-scrolled", window.scrollY > 6);
  document.documentElement.style.setProperty("--topbar-bottom", `${bar.getBoundingClientRect().bottom}px`);
  for (const [tab, [frame, page]] of tools) {
    frame.hidden = tab !== model.tab;
    if (!frame.hidden && !frame.hasAttribute("src")) frame.src = `./sandbox/${page}.html?v=7`;
    frame.contentDocument?.documentElement?.setAttribute("data-theme", document.documentElement.dataset.theme);
  }
  syncDbCovenants();
}


window.addEventListener("scroll", () => app.querySelector(".topbar")?.classList.toggle("is-scrolled", window.scrollY > 6), { passive: true });

function syncDbCovenants() {
  tools.get("db")?.[0]?.contentWindow?.updateLiveCovenants?.();
}

function syncOpenSheets() {
  for (const entry of openSheets) {
    if (!entry.sheet.isConnected || entry.kind === "stack") continue;
    entry.body.innerHTML = entry.kind === "bond"
      ? renderBondBans(model.live, entry.id)
      : renderOperatorSheet(entry.id, model.live, { quality: entry.quality });
  }
}

function closeOpenSheets() {
  model.expandedStackBond = "";
  for (const entry of [...openSheets]) entry.sheet.close();
}

function openBondSheet(id) {
  const existing = openSheets.find(e => e.kind === "bond" && e.id === id);
  if (existing) {
    existing.body.innerHTML = renderBondBans(model.live, id);
    return;
  }
  const title = `${model.sim?.bondViews?.[id]?.name ?? getBond(id)?.name ?? "本局禁用"} · 本局禁用`;
  const entry = { kind: "bond", id };
  const { sheet, body } = openBottomSheet(sheetHost, title, renderBondBans(model.live, id), {
    className: "bond-ban-sheet",
    onClose: () => {
      const idx = openSheets.indexOf(entry);
      if (idx >= 0) openSheets.splice(idx, 1);
    },
  });
  entry.sheet = sheet;
  entry.body = body;
  openSheets.push(entry);
}

function openOperatorSheet(id, quality = "elite") {
  const op = getOperator(id);
  const title = op?.name ?? "干员详情";
  const entry = { kind: "op", id, quality };
  const { sheet, body } = openBottomSheet(sheetHost, title, renderOperatorSheet(id, model.live, { quality }), {
    className: "op-detail-sheet",
    onClose: () => {
      const idx = openSheets.indexOf(entry);
      if (idx >= 0) openSheets.splice(idx, 1);
    },
    onMount: (_, container) => {
      container.addEventListener("click", event => {
        const btn = event.target.closest("[data-sheet-quality]");
        if (!btn) return;
        entry.quality = btn.dataset.sheetQuality;
        container.innerHTML = renderOperatorSheet(id, model.live, { quality: entry.quality });
      });
    },
  });
  entry.sheet = sheet;
  entry.body = body;
  openSheets.push(entry);
}

function syncLive(live, force = false) {
  if (!live) return;
  if (live.matchId && live.matchId !== model.live?.matchId) {
    closeOpenSheets();
    model.manualTarget = model.fish = "";
    model.previous = {};
    model.dpsSettings = {};
    if (dialog.open && dialogBody.querySelector("[data-dps-field], [data-match-id]")) dialog.close();
    model.target = "";
    model.expandedStackBond = "";
    force = true;
  }
  model.live = live;
  if (!live.units.some(unit => unit.uid === model.liveSelected)) model.liveSelected = "";
  const board = toBoardState({ ...live, units: live.units ?? [] });
  const signature = JSON.stringify({
    boss: board.match?.bossId, map: board.mapId, round: board.round, strategy: board.strategyId, strategyTarget: board.strategyTargetUid,
    stacks: board.initialStacks, remainder: board.visionCapRemainder,
    units: board.units.filter(unit => unit.zone === "board").map(unit =>
      [unit.uid, unit.opId, unit.x, unit.y, unit.quality, unit.facingLocked, unit.facingLocked ? unit.facing : null, unit.equipment, unit.traitDisabled]),
  });
  if (!force && signature === liveSignature && model.facingResult) {
    for (const u of live.units) {
      const prev = model.previous?.[u.uid];
      if (prev) Object.assign(u,{facing:prev.facing,facingSource:prev.facingSource});
    }
  }
  model.board = toBoardState(live);
  if (force || signature !== liveSignature) {
    liveSignature = signature;
    if (!live.units.some(u=>u.uid===model.fish && u.zone==="board")) model.fish="";
    scheduleFacing(board);
    ++optimizeRun;
    model.diff = null;
    model.running = false;
    model.sim = simulateRound(board);
    model.rewards = calculateRoundRewards(model.sim, live);
    const ranks = rankTargets(model.sim);
    if (!ranks.some(item => item.bondId === model.target)) model.target = ranks[0]?.bondId ?? "";
  }
  syncDbCovenants();
  syncOpenSheets();
}

function refreshLive() {
  if (!isLiveView()) return;
  if (app.querySelector(".detail-sheet[open], .strategy-dropdown[open]") || menu.isOpen || dialog.open || app.contains(document.activeElement) && document.activeElement.matches("input, select")) {
    dirtyLive = true;
    return;
  }
  dirtyLive = false;
  render();
}

async function optimizeLive(target = model.target) {
  if (!model.live.connected || !target) return;
  model.target = target;
  model.diff = null;
  model.running = true;
  const run = ++optimizeRun;
  try {
    await facingReady;
    if (run !== optimizeRun) return;
    const snapshot = structuredClone(model.live);
    render();
    await new Promise(resolve => setTimeout(resolve, 35));
    if (run !== optimizeRun) return;
    model.diff = optimizeLivePlacement(snapshot, target);
    model.running = false;
    if (isLiveView()) render();
  } catch (error) {
    model.diff = null;
    model.running = false;
    if (isLiveView()) render();
    throw error;
  }
}

async function goMode(mode, tab) {
  if (tab) model.tab = tab;

  const result = await request("setWindowMode", { mode });
  model.windowMode = result.windowMode;
  render();
  window.scrollTo(0, 0);
}

function persistStatic(board) {
  const staticState = normalizeBoard(board);
  const writing = staticWrites.catch(() => {}).then(async () => {
    await request("saveStaticState", { staticState });
    model.staticState = staticState;
    model.hasStaticState = true;
  });
  staticWrites = writing;
  return writing;
}

window.arkWeiSandbox = {
  openBond: id => actions["bond-bans"](id),
  openOperator: id => actions["op-detail"](id),
  bannedOpIds: () => liveBanIds(model.live?.match),
  liveStrategyId: () => model.live?.strategyId ?? null,
  async openStack(hash) {
    if (!/^#(addOp|strategy)=/.test(hash)) return;
    actions.tab("static");
    await readyFrame(sandbox);
    sandbox.contentWindow.arkWeiWeb.fromDatabase(hash);
  },
  theme: () => document.documentElement.dataset.theme,
  initial: () => structuredClone({ state: model.hasStaticState ? model.staticState : null, presets: model.presets }),
  saveState: board => persistStatic(board),
  async savePreset(preset) {
    model.presets = (await request("savePreset", { preset })).presets;
    return structuredClone(model.presets);
  },
  async deletePreset(id) {
    model.presets = (await request("deletePreset", { id })).presets;
    return structuredClone(model.presets);
  },
};

function setNested(state, binding, value) {
  const [name, key] = binding.split(".");
  return key ? { ...state, [name]: { ...state[name], [key]: value } } : { ...state, [name]: value };
}

function saveSettings(edit) {
  const writing = settingsWrites.catch(() => {}).then(async () => {
    const settings = typeof edit === "function" ? edit(model.settings) : edit;
    const result = await request("saveSettings", { settings });
    model.settings = result.settings;
    render();
  });
  settingsWrites = writing;
  return writing;
}

async function saveMatchInfo(edit) {
  const matchId = dialogBody.querySelector("[data-match-id]").dataset.matchId;
  syncLive((await request("setLiveMeta", { matchId, ...edit })).liveState);
  dirtyLive = true;
  openDialog("本局禁用", renderMatchInfo(model.live));
}

function openDialog(title, html) {
  menu.close();
  dialog.classList.remove("is-board-zoom");
  document.querySelector("#dialog-title").textContent = title;
  dialogBody.innerHTML = html;
  if (!dialog.open) dialog.showModal();
}

async function pickWindow() {
  openDialog("选择游戏窗口", '<p class="empty-state">正在查找窗口…</p>');
  const { windows } = await request("listCandidateWindows");
  if (!dialog.open || document.querySelector("#dialog-title").textContent !== "选择游戏窗口") return;
  dialogBody.innerHTML = `<div class="actions">
    <button class="btn btn-sm btn-soft" data-dialog-action="auto-window">自动查找</button>
    <button class="btn btn-sm" data-dialog-action="refresh-windows">刷新</button>
  </div>${windows.length ? `<div class="window-list">${windows.map(window =>
    `<button class="select-option" data-dialog-action="choose-window" data-value="${esc(window.hwnd)}">
      <strong>${esc(window.title)}</strong><small class="muted">${esc(window.processName)} · ${window.width} × ${window.height}${window.isSelected ? " · 已选择" : ""}</small>
    </button>`).join("")}</div>` : '<p class="empty-state">当前没有候选游戏窗口</p>'}`;
}

function locateUnit(element) {
  const cell = element.closest(".board-cell");
  const chip = element.closest("[data-unit]") ?? cell?.querySelector("[data-unit]");
  if (!chip) return null;
  const unit = model.live.units.find(item => item.uid === chip.dataset.unit);
  return unit ? { chip, unit } : null;
}

async function patchUnit({ unit }, patch) {
  const result = await request("updateLiveUnit", { uid: unit.uid, ...patch });
  syncLive(result.liveState);
  render();
}

function nextFreeBenchIndex() {
  return Math.max(-1, ...model.live.units.filter(u => u.zone === "bench").map(u => Number(u.benchIndex ?? -1))) + 1;
}

async function moveLiveUnitToCell(uid, x, y) {
  const dragged = model.live.units.find(item => item.uid === uid);
  if (!dragged) return;
  if (dragged.zone === "board" && dragged.x === x && dragged.y === y) return;
  const occupant = model.live.units.find(item => item.zone === "board" && item.x === x && item.y === y && item.uid !== uid);
  let result;
  if (!occupant) {
    result = await request("updateLiveUnit", { uid, zone: "board", x, y });
  } else {
    const prevZone = dragged.zone;
    const prevX = dragged.x;
    const prevY = dragged.y;
    await request("updateLiveUnit", { uid: occupant.uid, zone: "bench", benchIndex: nextFreeBenchIndex() });
    result = await request("updateLiveUnit", { uid, zone: "board", x, y });
    if (prevZone === "board" && Number.isInteger(prevX) && Number.isInteger(prevY)) {
      result = await request("updateLiveUnit", { uid: occupant.uid, zone: "board", x: prevX, y: prevY });
    }
  }
  syncLive(result.liveState, true);
  model.liveSelected = uid;
  render();
}

async function moveLiveUnitToBench(uid) {
  const dragged = model.live.units.find(item => item.uid === uid);
  if (!dragged || dragged.zone === "bench") return;
  const result = await request("updateLiveUnit", { uid, zone: "bench", benchIndex: nextFreeBenchIndex() });
  syncLive(result.liveState, true);
  model.liveSelected = uid;
  render();
}

function openUnitMenu(element) {
  const match = locateUnit(element);
  if (!match) return;
  const { chip, unit } = match;
  const anchor = chip.querySelector(".unit-more, .op-card-more")
    ?? chip.closest(".board-cell")?.querySelector(".cell-hit") ?? chip;
  const activeIds = Object.values(model.sim.bondViews).filter(bond => bond.active).map(bond => bond.id);
  menu.open({
    unit, activeIds, anchor, onNotice: notice,
    onPatch: patch => patchUnit(match, patch),
  });
}

function finishRecognition({ success, message }) {
  if (!success) return notice(message || "未能识别，请检查游戏窗口", true);
  showRecognizedBoard(model.live.units.length ? "已识别阵容，点击干员可校对" : "已识别本局信息");
}

function showRecognizedBoard(message) {
  if (dialog.open) dialog.close();
  actions.tab("live");
  notice(message);
}

async function recognize() {
  const before = model.live.lastRecognizedAt;
  const { liveState, captureStatus } = await request("triggerRecognition");
  syncLive(liveState);
  model.capture = captureStatus ?? model.capture;
  finishRecognition({
    success: liveState.connected && before !== liveState.lastRecognizedAt,
    message: model.capture?.message,
  });
}

const screenshot = document.querySelector("#screenshot");
const importScreenshot = safe(async (file, supplement=false) => {
  if (!file) return;
  if (!/^image\/(png|jpeg|bmp|webp)$/.test(file.type)) throw new Error("请使用 PNG、JPG、BMP 或 WebP 截图");
  if (file.size > 16 * 1024 * 1024) throw new Error("请选择 16 MB 以内的截图");
  notice("正在本地识别截图…");
  const base64 = await new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result.split(",")[1]);
    reader.onerror = () => reject(new Error("无法读取截图"));
    reader.readAsDataURL(file);
  });
  const { liveState } = await request("recognizeImage", { base64, supplement });
  syncLive(liveState, true);
  model.liveSelected = "";
  showRecognizedBoard(supplement ? "已补录本局信息" : "截图已独立导入");
});
for (const [tab, [frame]] of tools) {
  frame.addEventListener("load", () => {

    if (tab === "db") {
      syncDbCovenants();
      frame.contentDocument.addEventListener("click",event=>{
        const control=event.target.closest("[data-live-bond]");
        if (control) openBondSheet(control.dataset.liveBond);
      });
    }
  });
}

let lastUnitClick;
async function readyFrame(frame) {
  if (frame.contentWindow?.loadLiveDps || frame.contentWindow?.loadFormation || frame.contentWindow?.arkWeiWeb) return;
  await new Promise(resolve => frame.addEventListener("load", resolve, { once: true }));
}
let quickResults;
app.addEventListener("change",safe(event=>{
  const field = event.target.dataset.dpsField;
  if (!field) return;
  const [key,...rest]=field.split(":");
  const uid=rest.join(":");
  const settings=model.dpsSettings;
  const value=event.target.value;
  const entry = event.target.closest(".lineup-entry")?.dataset.preserve;
  if (uid && key === "potential") {
    void (quickResults.rows.find(row => row.unit.uid === uid)?.operatorKey, Number(value));
  } else if (uid && ["growth","module","moduleLevel"].includes(key)) {
    const opId = model.board.units.find(u=>u.uid===uid)?.opId;
    const training = settings.training ??= {};
    if (training[uid]?.opId !== opId) training[uid] = {opId};
    training[uid][key] = key === "module" ? value : Number(value);
    if (key === "module") delete training[uid].moduleLevel;
  } else if (uid) {
    const group=settings[key] ??= {};
    if (key==="disabled") group[uid]=!event.target.checked;
    else if (value==="") delete group[uid];
    else group[uid]=Math.max(0,Math.min(999,Number(value)));
  } else if (event.target.type==="checkbox") settings[key]=event.target.checked;
  else {
    settings[key]=["round","condition"].includes(key) ? Number(value)||undefined : value;
    if (key!=="condition") settings.condition=0;
  }
  render();
  [...app.querySelectorAll("[data-dps-field]")].find(el => el.dataset.dpsField === field && el.closest(".lineup-entry")?.dataset.preserve === entry)?.focus({preventScroll:true});
}));
const cardStates = new Map();
const actions = {
  "toggle-terminal": id => {
    const excluded = model.dpsSettings.excluded ??= {};
    if (excluded[id]) delete excluded[id];
    else excluded[id] = quickResults.rows.find(row => row.unit.opId === id).unit.name;
    render();
  },
  "toggle-dock": () => saveSettings(settings => ({...settings, freeSidebar: !settings.freeSidebar})),
  "quick-dps": async () => {
    const revision=facingReady;
    await revision;
    if (revision!==facingReady || !isLiveView()) return;
    if (model.windowMode === "sidebar") {
      model.editDps = true;
      app.querySelector('[data-live-card="dps"]')?.setAttribute("open", "");
      render();
    }
    app.querySelector('[data-live-card="dps"], .terminal-panel')?.scrollIntoView({block:"start"});
  },
  "reset-training": uid => {
    void (quickResults.rows.find(row => row.unit.uid === uid)?.operatorKey, 6);
    delete model.dpsSettings.training?.[uid];
    delete model.dpsSettings.skills?.[uid];
    render();
  },
  "dps-summary": () => { model.editDps = false; render(); },
  "open-dps": async value => {
    const [i,j]=value.split(":");
    const draft=structuredClone(quickResults.rows[i].results[j].draft);
    actions.tab("dps");
    const [frame]=tools.get("dps");
    await readyFrame(frame);
    frame.contentWindow.loadLiveDps(draft);
  },
  "supplement-image": () => {
    const input=document.createElement("input");
    input.type="file";
    input.accept=screenshot.accept;
    input.onchange=()=>importScreenshot(input.files[0],true);
    input.click();
  },
  async "copy-formation"() {
    const tab = model.tab;
    const [frame] = tools.get(tab);
    const raw = structuredClone(model.board);
    await readyFrame(frame);
    if (tab !== model.tab) return;
    const stacks = raw.initialStacks ?? {};
    const count = tab === "aegir"
      ? frame.contentWindow.loadFormation({ ...raw, ...Object.fromEntries(
          ["egir","skillful","stead","deput","raid","kjerag","victoria"].map(id => [id+"Stacks", stacks[id+"Ship"] ?? 0])) })
      : frame.contentWindow.arkWeiWeb.loadFormation(raw);
    const label = app.querySelector(".formation-link span");
    const skipped = raw.units.length - count;
    label.textContent = "载入 " + count + " 人" + (skipped ? " · 跳过 " + skipped : " · 可撤销");
    setTimeout(() => { label.textContent = "R" + model.live.round + " · " + model.live.units.length + " 人"; }, 4200);
  },
  theme: () => saveSettings(settings => ({ ...settings, theme: settings.theme === "classic" ? "night" : "classic" })),
  expand: () => goMode("workbench", model.tab),
  collapse: () => goMode("sidebar"),
  "window-minimize": () => request("windowCommand", { command: "minimize" }),
  "window-maximize": () => request("windowCommand", { command: model.windowState?.maximized ? "restore" : "maximize" }),
  "window-close": () => request("windowCommand", { command: "close" }),
  "window-pin": async () => {
    const res = await request("windowCommand", { command: "togglePin" });
    model.windowState = { ...model.windowState, alwaysOnTop: Boolean(res?.alwaysOnTop) };
    model.settings.alwaysOnTop = model.windowState.alwaysOnTop;
    render();
  },
  "auto-window-lock": async () => {
    const result = await request("selectGameWindow", { autoDetect: true });
    model.capture = result.captureStatus ?? model.capture;
    syncLive(result.liveState);
    render();
    notice("已恢复自动监测《明日方舟》窗口");
  },
  "open-static": () => actions.tab("static"),

  tab(value) { closeOpenSheets(); model.tab = value; menu.close(); render(); window.scrollTo(0, 0); },
  recognize,
  "pick-window": pickWindow,
  "optimize-live": () => { app.querySelector('[data-live-card="optimizer"]')?.setAttribute("open", ""); return optimizeLive(); },
  "auto-face": () => actions["face-target"](""),
  "face-target": value => {
    model.manualTarget = value;
    model.target = value || rankTargets(model.sim)[0]?.bondId || "";
    syncLive(model.live,true);
    render();
  },
  fish: uid => { model.fish = model.fish === uid ? "" : uid; syncLive(model.live,true); render(); },
  "unlock-face": uid => patchUnit({unit:{uid}}, {facingLocked:false}),
  "optimize-target": value => { actions["face-target"](value); return optimizeLive(value); },
  "roster-toggle": (_, control) => toggleRosterEditor(control),
  "unit-menu": (_, control) => openUnitMenu(control),
  "rotate-unit": (_, control, event) => {
    event?.stopPropagation();
    const match = locateUnit(control);
    if (!match) return;
    const nextFacing = CLOCKWISE_NEXT[match.unit.facing] ?? "right";
    return patchUnit(match, { facing: nextFacing });
  },
  "live-select": (value, control, event) => {
    if (control?.closest(".is-compact") && model.windowMode === "sidebar") {
      const now = performance.now();
      if (event.detail && lastUnitClick?.uid === value && now - lastUnitClick.at < 350) {
        lastUnitClick = null;
        return handleUnitDblClick(event);
      }
      lastUnitClick = event.detail ? { uid: value, at: now } : null;
      model.liveSelected = value;
      render();
      app.querySelector("[data-editor]")?.scrollIntoView({block:"nearest"});
      return;
    }
    model.liveSelected = model.liveSelected === value ? "" : value;
    render();
  },
  "toggle-stack-detail": (value) => {
    model.expandedStackBond = model.expandedStackBond === value ? "" : value;
    render();
  },
  async "choose-live-strategy"(value, control) {
    control.closest("details").open = false;
    const next = value === "auto" ? { strategyLocked: false } : { strategyId: value || null, strategyLocked: true };
    syncLive((await request("setLiveMeta", next)).liveState);
    render();
    app.querySelector(".strategy-dropdown > summary")?.focus({ preventScroll: true });
  },
  "bond-bans": id => openBondSheet(id),
  "op-detail": id => openOperatorSheet(id),
  "edit-slot": value => { actions["match-info"](); dialogBody.querySelector("#ban-slot").value=value; },
  "edit-ban": id => {
    actions["edit-slot"](String(model.live.match?.slots.findIndex(s=>s.opId===id) ?? -1));
    dialogBody.querySelector("#ban-op").value=id;
  },
  "match-info": () => openDialog("本局禁用", renderMatchInfo(model.live)),
  "remove-ban": async () => {
    const index=Number(dialogBody.querySelector("#ban-slot").value);
    const slot=model.live.match?.slots[index];
    if (!slot) throw Error("请先选择要撤销的禁用位");
    await saveMatchInfo({banEdit:slot,removeBan:true});
  },
  "save-ban": async () => {
    const slots = model.live.match?.slots ?? [];
    const index = Number(dialogBody.querySelector("#ban-slot").value);
    const current = slots[index];
    const opId = dialogBody.querySelector("#ban-op").value || null;
    const banEdit = { group: current?.group ?? "manual", slot: current?.slot ?? (1+Math.max(-1,...slots.filter(s=>s.group==="manual").map(s=>s.slot))), opId };
    await saveMatchInfo({ banEdit });
  },
  "ban-status": () => saveMatchInfo({ banComplete: model.live.match?.status !== "complete" }),
  "new-match": () => openDialog("开始新对局", `<p>会清空当前棋盘、本局禁用、首领和叠层。</p>${button("confirm-new-match", "清空并开始")}`),
  "confirm-new-match": async () => {
    syncLive((await request("newMatch")).liveState, true);
    dialog.close();
    render();
  },
  "save-live": async () => {
    await facingReady;
    const state = normalizeBoard(toBoardState(model.live));
    const stamp = new Intl.DateTimeFormat("sv-SE", {
      timeZone: "Asia/Shanghai", dateStyle: "short", timeStyle: "medium",
    }).format(new Date());
    const name = `${stamp} · R${state.round}`;
    const presets = await window.arkWeiSandbox.savePreset({ name, state });
    sandbox.contentWindow?.arkWeiWeb?.setPresets(presets);
    notice(`已保存预设「${name}」`);
  },
  async "check-update"() {
    const token = ++updateCheck;
    await settingsWrites.catch(() => {});
    const channel = model.settings.updateSettings?.channel ?? "github";
    const result = await request("checkUpdate", { channel });
    if (token !== updateCheck) return;
    model.updateResult = result;
    model.updateProgress = null;
    render();
  },
  "confirm-update": () => { dialog.close(); return actions["install-update"](); },
  async "install-update"() {
    if (model.updateBusy) return;
    model.updateBusy = true;
    render();
    try {
      const { started, message } = await request("downloadAndApplyUpdate", { channel: model.settings.updateSettings?.channel ?? "github" });
      if (!started) model.updateBusy = false;
      notice(message ?? "更新请求已发送", !started);
    } catch (error) {
      model.updateBusy = false;
      model.updateProgress = { stage: "error", percent: 0, message: error.message };
      throw error;
    } finally { render(); }
  },
};

app.addEventListener("pointerdown", event => {
  const handle = event.target.closest("[data-resize-edge]");
  const edge = handle?.dataset.resizeEdge;
  if (!edge || event.button !== 0) return;
  event.preventDefault();
  if (bridge.isMock && model.windowMode === "sidebar" && (edge === "w" || edge === "e")) {
    sidebarDrag = {
      edge,
      pointerId: event.pointerId,
      startX: event.clientX,
      startWidth: app.getBoundingClientRect().width,
      handle,
    };
    handle.classList.add("is-dragging");
    document.body.classList.add("is-resizing-sidebar");
    handle.setPointerCapture?.(event.pointerId);
    return;
  }
  request("resizeWindow", { edge }).catch(() => {});
});

window.addEventListener("pointermove", event => {
  if (!sidebarDrag || event.pointerId !== sidebarDrag.pointerId) return;
  const delta = sidebarDrag.edge === "w"
    ? sidebarDrag.startX - event.clientX
    : event.clientX - sidebarDrag.startX;
  previewSidebarWidth = clampSidebarWidth(sidebarDrag.startWidth + delta);
  document.documentElement.style.setProperty("--sidebar-width", `${previewSidebarWidth}px`);
});

function stopSidebarDrag(event) {
  if (!sidebarDrag || (event && event.pointerId !== sidebarDrag.pointerId)) return;
  sidebarDrag.handle.classList.remove("is-dragging");
  document.body.classList.remove("is-resizing-sidebar");
  try { localStorage.setItem(SIDEBAR_WIDTH_KEY, String(previewSidebarWidth)); } catch { /* ignore */ }
  sidebarDrag = null;
}

window.addEventListener("pointerup", stopSidebarDrag);
window.addEventListener("pointercancel", stopSidebarDrag);
window.addEventListener("resize", () => { if (bridge.isMock && model.windowMode === "sidebar") applySidebarWidth(); });

document.addEventListener("pointerdown", event => {
  if (!event.target.closest(".strategy-dropdown")) app.querySelector(".strategy-dropdown[open]")?.removeAttribute("open");
});
document.addEventListener("keydown", event => {
  const dropdown = app.querySelector(".strategy-dropdown[open]");
  if (event.key !== "Escape" || !dropdown) return;
  event.preventDefault();
  dropdown.open = false;
  dropdown.querySelector("summary").focus();
});
app.addEventListener("click", safe(event => {
  const control = event.target.closest("[data-action]");
  if (control) return actions[control.dataset.action]?.(control.dataset.value, control, event);
}));
sheetHost.addEventListener("click", safe(event => {
  const control = event.target.closest("[data-action]");
  if (control) return actions[control.dataset.action]?.(control.dataset.value, control, event);
}));
sheetHost.addEventListener("contextmenu", event => {
  const tile = event.target.closest(".op-tile[data-op-id]");
  if (!tile) return;
  event.preventDefault();
  actions["edit-ban"](tile.dataset.opId);
});

function handleUnitContextMenu(event) {
  if (!locateUnit(event.target)) return;
  event.preventDefault();
  openUnitMenu(event.target);
}
function handleUnitDblClick(event) {
  if (event.target.closest("[data-action=unit-menu], [data-action=rotate-unit]")) return;
  const match = locateUnit(event.target);
  if (!match) return;
  event.preventDefault();
  return patchUnit(match, elitePatch(match.unit));
}
app.addEventListener("keydown",event=>{
  if (event.target.matches('[role="button"][data-action="live-select"], [role="button"][data-action="bond-bans"]') && ["Enter"," "].includes(event.key)) {
    event.preventDefault();
    event.target.click();
  }
});
app.addEventListener("contextmenu", event => {
  const tile = event.target.closest(".op-tile[data-op-id]");
  if (tile) {
    event.preventDefault();
    actions["edit-ban"](tile.dataset.opId);
    return;
  }
  if (!event.target.closest(".field-roster")) handleUnitContextMenu(event);
});
app.addEventListener("dblclick", safe(event => {
  if (!event.target.closest(".field-roster, .is-compact [data-action=live-select]")) return handleUnitDblClick(event);
}));
dialog.addEventListener("contextmenu", handleUnitContextMenu);
dialog.addEventListener("dblclick", safe(handleUnitDblClick));

let liveDragUid = "";
function clearDragMarks(root) {
  root.querySelectorAll(".is-dragging, .is-drag-over, .is-drag-swap").forEach(el => {
    el.classList.remove("is-dragging", "is-drag-over", "is-drag-swap");
  });
}
function bindLiveDrag(root) {
  root.addEventListener("dragstart", event => {
    const source = event.target.closest("[data-drag-uid]");
    if (!source) return;
    liveDragUid = source.dataset.dragUid;
    if (!liveDragUid) return;
    event.dataTransfer.effectAllowed = "move";
    event.dataTransfer.setData("text/plain", liveDragUid);
    source.classList.add("is-dragging");
  });
  root.addEventListener("dragover", event => {
    if (!liveDragUid) return;
    const cell = event.target.closest("[data-live-cell]");
    const bench = !cell && event.target.closest("[data-live-bench]");
    if (!cell && !bench) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = "move";
    root.querySelectorAll(".is-drag-over, .is-drag-swap").forEach(el => {
      if (el !== (cell || bench)) el.classList.remove("is-drag-over", "is-drag-swap");
    });
    if (cell) {
      const occupied = cell.classList.contains("is-occupied") && cell.dataset.dragUid !== liveDragUid;
      cell.classList.toggle("is-drag-swap", occupied);
      cell.classList.toggle("is-drag-over", !occupied);
    } else if (bench) {
      bench.classList.add("is-drag-over");
    }
  });
  root.addEventListener("dragleave", event => {
    const target = event.target.closest("[data-live-cell], [data-live-bench]");
    if (target && !(event.relatedTarget instanceof Node && target.contains(event.relatedTarget))) {
      target.classList.remove("is-drag-over", "is-drag-swap");
    }
  });
  root.addEventListener("drop", safe(async event => {
    const uid = liveDragUid || event.dataTransfer?.getData("text/plain");
    if (!uid || !model.live.units.some(u => u.uid === uid)) return;
    const cell = event.target.closest("[data-live-cell]");
    const bench = !cell && event.target.closest("[data-live-bench]");
    if (!cell && !bench) return;
    event.preventDefault();
    liveDragUid = "";
    clearDragMarks(root);
    if (cell) return moveLiveUnitToCell(uid, Number(cell.dataset.x), Number(cell.dataset.y));
    if (bench) return moveLiveUnitToBench(uid);
  }));
  root.addEventListener("dragend", () => {
    liveDragUid = "";
    clearDragMarks(root);
  });
}
bindLiveDrag(app);
bindLiveDrag(dialog);
app.addEventListener("change", safe(async event => {
  const input = event.target;
  const { bind, zone } = input.dataset;
  if (!bind || zone === "hotkeys") return;
  let value = input.value;
  if (input.type === "checkbox") value = input.checked;
  if (input.type === "number") {
    const current = bind.split(".").reduce((state, key) => state?.[key], model.settings);
    value = value === "" ? current ?? Number(input.min) : Math.min(Number(input.max), Math.max(Number(input.min), Math.trunc(Number(value))));
  }
  if (bind === "visionCapRemainder") value = value === "" ? null : Number(value);
  if (bind === "strategyId") value = value || null;
  if (bind === "capJumpMode" || bind === "globalEvents.includePrep") value = value === "true";
  if (zone === "mock") {
    model.scenario = value;
    model.target = "";
    model.expandedStackBond = "";
    const result = await request("setMockScenario", { scenario: value });
    model.capture = result.captureStatus;
    syncLive(result.liveState, true);
    render();
    if (isLiveView() && model.target) await optimizeLive();
  } else if (zone === "live") {
    if (bind === "ledgerBond") model.ledgerBond = value;
    else syncLive((await request("setLiveMeta", { [bind]: value })).liveState);
    render();
  } else if (zone === "settings") {
    if (bind === "captureMode" || bind === "hideYellowBorder") {
      const mode = bind === "captureMode" ? value : model.settings.captureMode ?? "auto";
      const hideYellowBorder = bind === "hideYellowBorder" ? value : model.settings.hideYellowBorder;
      model.settings = (await request("setCaptureMode", { mode, hideYellowBorder })).settings;
      render();
    } else {
      if (bind.startsWith("updateSettings.")) {
        updateCheck++;
        model.updateResult = null;
      }
      if (input.type === "url" && value && !input.validity.valid) throw new Error("请输入有效的代理 URL");
      await saveSettings(settings => setNested(settings, bind, value));
    }
  }
}));

app.addEventListener("submit", safe(async event => {
  if (event.target.id !== "hotkey-form") return;
  event.preventDefault();
  const hotkeys = Object.fromEntries([...event.target.querySelectorAll("[data-bind]")].map(input =>
    [input.dataset.bind, input.value.trim().replace(/\s*\+\s*/g, "+")]));
  if (Object.values(hotkeys).some(value => !/^(?:(?:Alt|Ctrl|Shift|Win)\+)+(?:[A-Z0-9]|F(?:[1-9]|1[0-2]))$/i.test(value))) {
    throw new Error("请输入带修饰键的快捷键，例如 Alt+R");
  }
  if (new Set(Object.values(hotkeys).map(key => key.toLowerCase())).size !== 3) throw new Error("快捷键不能重复");
  await saveSettings(settings => ({ ...settings, hotkeys }));
  notice("已保存快捷键");
}));

dialog.addEventListener("click", safe(async event => {
  const actionBtn = event.target.closest("[data-action]");
  if (actionBtn) return actions[actionBtn.dataset.action]?.(actionBtn.dataset.value, actionBtn, event);
  const control = event.target.closest("[data-dialog-action]");
  if (!control) return;
  const { dialogAction, value } = control.dataset;
  if (dialogAction === "close") dialog.close();
  if (dialogAction === "refresh-windows") return pickWindow();
  if (dialogAction === "auto-window" || dialogAction === "choose-window") {
    const result = await request("selectGameWindow", dialogAction === "auto-window" ? { autoDetect: true } : { hwnd: value });
    model.capture = result.captureStatus ?? model.capture;
    syncLive(result.liveState);
    dialog.close();
    render();
    notice("已切换窗口，点击识别可读取阵容");
    return;
  }
}));
dialog.addEventListener("close", () => {
  menu.close();
  if (dirtyLive) refreshLive();
});
app.addEventListener("focusout", () => { if (dirtyLive) setTimeout(() => { if (dirtyLive) refreshLive(); }, 0); });

const hotkeyActions = {
  toggleSidebar: () => model.windowMode === "sidebar" && bridge.isMock ? goMode("workbench") : goMode("sidebar"),
  toggleWorkbench: () => model.windowMode === "workbench" ? actions.collapse() : actions.expand(),
  recognizeNow: recognize,
};
window.addEventListener("keydown", safe(event => {
  if (!bridge.isMock || event.isComposing || event.repeat || event.target.matches("input, textarea, select")) return;
  const keys = [event.altKey && "alt", event.ctrlKey && "ctrl", event.shiftKey && "shift", event.metaKey && "win"].filter(Boolean);
  const physical = event.code.match(/^(?:Key|Digit)([A-Z0-9])$/)?.[1] ?? event.key;
  const shortcut = [...keys, physical.toLowerCase()].sort().join("+");
  const action = Object.entries(model.settings.hotkeys ?? {}).find(([, value]) => value.toLowerCase().split("+").sort().join("+") === shortcut)?.[0];
  if (action) {
    event.preventDefault();
    return hotkeyActions[action]?.();
  }
}));

async function initialize() {
  const initial = await request("getInitialState");
  const requestedTab = previewParams.get("tab");
  Object.assign(model, {
    settings: initial.settings ?? {}, windowMode: initial.windowMode ?? "sidebar", staticState: normalizeBoard(initial.staticState ?? blankBoard()),
    hasStaticState: initial.hasStaticState ?? Boolean(initial.staticState),
    capture: initial.captureStatus, presets: initial.presets ?? [], appInfo: initial.appInfo,
    windowState: initial.windowState ?? { maximized: false, alwaysOnTop: Boolean(initial.settings?.alwaysOnTop) },
    scenario: initial.scenario ?? "r10",
    ...(TABS.some(([id]) => id === requestedTab) ? { tab: requestedTab } : {}),
  });
  syncLive(initial.liveState ?? { connected: false, units: [] }, true);
  bridge.on("liveStateUpdated", live => { syncLive(live); refreshLive(); });
  bridge.on("captureStatusChanged", capture => { model.capture = capture; refreshLive(); });
  bridge.on("windowModeChanged", ({ windowMode }) => {
    if (model.windowMode === windowMode) return;
    model.windowMode = windowMode;

    render();
  });
  bridge.on("windowStateChanged", windowState => {
    if (windowState.freeSidebar != null) model.settings.freeSidebar = windowState.freeSidebar;
    if (windowState.sidebarWidth != null) model.settings.sidebarWidth = windowState.sidebarWidth;
    model.windowState = { ...model.windowState, ...windowState };
    render();
  });
  bridge.on("updateProgress", payload => {
    model.updateProgress = payload;
    if (/error|fail|complete|finish|cancel|installed/i.test(payload.stage)) {
      model.updateBusy = false;
      if (model.tab === "settings") render();
      return;
    }
    const status = document.querySelector("#update-status");
    if (status) status.innerHTML = renderUpdateStatus(model);
  });
  bridge.on("recognitionFinished", finishRecognition);
  bridge.on("hotkeyTriggered", ({ action }) => {
    if (bridge.isMock) safe(() => hotkeyActions[action]?.())();
  });
  render();
  if (!bridge.isMock) {
    const token = ++updateCheck;
    const channel = model.settings.updateSettings?.channel ?? "github";
    request("checkUpdate", {channel}).then(result => {
      if (token !== updateCheck || !result.available || model.updateBusy) return;
      model.updateResult = result;
      const prompt = () => {
        if (token !== updateCheck || model.updateBusy) return;
        if (dialog.open) return dialog.addEventListener("close", prompt, {once:true});
        openDialog("发现新版本 " + result.latestVersion,
          '<p>下载并校验更新包后，应用将退出并自动安装。请先保存当前工作。</p>' +
          '<button class="btn btn-sm" data-dialog-action="close">稍后</button> ' +
          button("confirm-update", "立即更新", {kind:"btn-primary"}));
      };
      prompt();
    }).catch(error => console.warn("启动更新检查失败", error));
  }
  if (bridge.isMock && isLiveView() && model.target) await safe(() => optimizeLive())();
}

function start() {
  initialize().catch(error => {
    app.innerHTML = `<p class="empty-state loading-state is-danger">工作台加载失败 · ${esc(error.message)}</p>
      <button type="button" class="btn btn-sm" id="retry-start">重新加载</button>`;
    app.querySelector("#retry-start").addEventListener("click", start, { once: true });
  });
}

start();
