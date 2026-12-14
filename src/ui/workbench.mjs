import { GAME_DATA } from "./vendor/arkwei-core/data.mjs";
import { BATTLEFIELD_MAPS, getBattlefieldMap } from "./vendor/arkwei-core/maps.mjs";
import { getBondLedgerBreakdown, getOperator } from "./vendor/arkwei-core/engine.mjs";
import { ARROWS, escapeHtml as esc, STACKABLE_BONDS } from "./live-logic.mjs?v=2";
import { button, card, renderBoard, renderLiveActions, renderOptimizer, renderRewards, renderStacks, renderStandby, selectField } from "./sidebar.mjs?v=12";

export const TABS = [["live", "动态实况"], ["static", "叠层沙盒"], ["aegir", "阿戈尔"], ["db", "规程数据库"], ["settings", "设置与更新"]];
const BOARDS = [["", "自定义棋盘"], ...BATTLEFIELD_MAPS.map(map => [map.id, map.name])];
const LEGACY_MAP_IDS = {
  "01": "03", "02": "04", "03": "05", "04": "06", "05": "07", "06": "08",
  "09": "09", "10": "10", "11": "11", "12": "12",
};
export const STRATEGIES = [["", "无开局策略"], ...GAME_DATA.strategies.map(strategy => [strategy.id, strategy.name])];

export function blankBoard() {
  return { mapId: null, round: 1, maxPopulation: 9, boardCols: 7, boardRows: 4,
    targetBond: "skillfulShip", strategyId: null, strategyTargetUid: "", initialStacks: {}, units: [] };
}

export function normalizeBoard(board) {
  const input = board?.state ?? board?.staticState ?? board;
  if (!input || typeof input !== "object" || !Array.isArray(input.units)) throw new Error("配置缺少阵容数据");
  const limit = (value, min, max, fallback) =>
    Number.isFinite(Number(value)) && value != null ? Math.max(min, Math.min(max, Math.trunc(Number(value)))) : fallback;
  const result = {
    ...blankBoard(), ...structuredClone(input),
    mapId: getBattlefieldMap(input.mapId)?.id ?? null,
    round: limit(input.round, 1, 15, 1),
    maxPopulation: limit(input.maxPopulation, 1, 9, 9),
    boardCols: limit(input.boardCols, 2, 8, 7),
    boardRows: limit(input.boardRows, 2, 8, 4),
    initialStacks: Object.fromEntries(STACKABLE_BONDS.filter(bond => input.initialStacks?.[bond.id] != null)
      .map(bond => [bond.id, limit(input.initialStacks[bond.id], 0, 999, 0)])),
    targetBond: STACKABLE_BONDS.some(bond => bond.id === input.targetBond) ? input.targetBond : "skillfulShip",
    strategyId: GAME_DATA.strategies.some(strategy => strategy.id === input.strategyId) ? input.strategyId : null,
    strategyTargetUid: input.strategyTargetUid ?? "",
    manualActiveBonds: Array.isArray(input.manualActiveBonds)
      ? input.manualActiveBonds.filter(id => GAME_DATA.bonds.some(bond => bond.id === id)) : [],
    visionCapRemainder: input.visionCapRemainder == null ? null : limit(input.visionCapRemainder, 0, 9, null),
    disabledCells: Array.isArray(input.disabledCells) ? input.disabledCells.filter(cell => /^\d+,\d+$/.test(cell)) : [],
  };
  const uids = new Set();
  const occupied = new Set();
  const map = getBattlefieldMap(result.mapId);
  const blocked = new Set(map?.disabledCells ?? result.disabledCells);
  result.units = input.units.map((unit, index) => {
    if (!unit || typeof unit !== "object") throw new Error("配置中的干员数据无效");
    let uid = typeof unit.uid === "string" && unit.uid ? unit.uid : `unit-${index}`;
    while (uids.has(uid)) uid += "-1";
    uids.add(uid);
    const op = getOperator(unit.opId);
    const zone = unit.zone === "bench" ? "bench" : "board";
    const x = unit.x === null || unit.x === "" ? NaN : Number(unit.x);
    const y = unit.y === null || unit.y === "" ? NaN : Number(unit.y);
    const cell = `${x},${y}`;
    const placed = zone === "board" && Number.isInteger(x) && Number.isInteger(y) && x >= 0 && y >= 0
      && x < (map?.cols ?? result.boardCols) && y < (map?.rows ?? result.boardRows)
      && !blocked.has(cell) && !occupied.has(cell);
    if (placed) occupied.add(cell);
    return {
      ...structuredClone(unit), uid, zone, opId: String(unit.opId ?? ""), opName: op?.name ?? String(unit.opName ?? ""),
      tier: op?.tier ?? limit(unit.tier, 0, 6, 0),
      x: placed ? x : null,
      y: placed ? y : null,
      facing: Object.hasOwn(ARROWS, unit.facing) ? unit.facing : "right",
      quality: unit.quality === "initial" ? "initial" : "elite",
      equipment: Array.isArray(unit.equipment) ? unit.equipment.filter(id => GAME_DATA.equipment.some(item => item.id === id)) : [],
      traitDisabled: Boolean(unit.traitDisabled),
    };
  });
  if (!uids.has(result.strategyTargetUid)) result.strategyTargetUid = "";
  return result;
}

export function readBoardFile(file) {
  if (file?.version === 2 || file?.version == null) return normalizeBoard(file);
  if (file.version !== 1 || !Array.isArray(file.state?.units)) throw new Error("不支持的配置版本");
  const state = structuredClone(file.state);
  const map = getBattlefieldMap(LEGACY_MAP_IDS[state.mapId]);
  if (map) {
    state.mapId = map.id;
    for (const unit of state.units) {
      if (unit?.zone !== "board") continue;
      if (unit.y != null) unit.y = map.rows - 1 - Number(unit.y);
      if (unit.facing === "up" || unit.facing === "down") unit.facing = unit.facing === "up" ? "down" : "up";
    }
  }
  return normalizeBoard(state);
}

function inputField(label, binding, value, { type = "number", min, max, zone = "static", placeholder = "" } = {}) {
  return `<label class="field"><span class="field-label">${esc(label)}</span>
    <input class="input" data-bind="${binding}" data-zone="${zone}" type="${type}"
      value="${esc(value)}" ${min == null ? "" : `min="${min}"`} ${max == null ? "" : `max="${max}"`}
      placeholder="${esc(placeholder)}" autocomplete="off">
  </label>`;
}

function checkbox(label, binding, checked) {
  return `<label class="check-field"><input type="checkbox" data-bind="${binding}" data-zone="settings" ${checked ? "checked" : ""}> ${esc(label)}</label>`;
}

function renderLedger(sim, target, zone) {
  const bonds = GAME_DATA.bonds.map(bond => [bond.id, bond.name]);
  const rows = getBondLedgerBreakdown(sim, target);
  return card("本回合叠层明细", `${selectField("明细盟约", "ledgerBond", target, bonds, zone)}
    ${rows.length ? `<div class="ledger-list">${rows.map(row => {
      const targetDiff = row.receiverName && row.receiverName !== row.actorName ? ` → ${row.receiverName}` : "";
      const actorLabel = row.actorName ?? row.carrierName ?? "盟约";
      const qualityText = row.actorQuality ? `（${row.actorQuality}）` : "";
      const totalGain = row.totalGain ?? ((row.permanent ?? 0) + (row.temporary ?? 0));
      return `<div class="ledger-item">
        <div class="ledger-main">
          <div class="ledger-title">${esc(actorLabel)}${esc(qualityText)} · ${esc(row.stageLabel + targetDiff)}</div>
          <div class="ledger-formula">${esc(row.formulaText)}</div>
        </div>
        <div class="ledger-gain ${row.phase === "prep" ? "is-prep" : ""}">+${totalGain}</div>
      </div>`;
    }).join("")}</div>` : '<div class="empty-ledger">当前盟约无叠层记录</div>'}`);
}

function renderLive(model, dps) {
  if (!model.live.connected) return `<main class="workbench-content">${renderStandby(model.capture)}</main>`;
  const { board, sim, target, diff, running, live } = model;
  return `<main class="workbench-content live-workspace">
    <div class="compare-boards">
      ${card("实况阵容", renderLiveActions() + renderBoard(board, { sim, editable: true, selected: model.liveSelected })
        + (live.warnings?.length ? `<p class="is-warning warning-banner">${esc(live.warnings.join(" · "))}</p>` : ""),
        `<span class="muted">${esc(getBattlefieldMap(live.mapId)?.name ?? "地图待识别")} · ${board.units.filter(u => u.zone==="board").length} 人上阵</span>`)}
      ${renderOptimizer(sim, { target, diff, running })}
    </div>
    <div class="analysis-columns">
      <div class="workbench-stack">
        ${renderLedger(sim, model.ledgerBond || target || "visiShip", "live")}
      </div>
      <div class="workbench-stack">
        ${renderStacks(sim, live)}
        ${renderRewards(model.rewards)}
      </div>
    </div>
  </main>`;
}

function renderSettings(model) {
  const settings = model.settings;
  const update = settings.updateSettings ?? {};
  const channel = update.channel ?? "github";
  const hotkeys = settings.hotkeys ?? {};
  return `<main class="workbench-content">
    <div class="workbench-columns">
      <div class="workbench-stack">
        ${card("游戏捕获", `<div class="form-grid">
          ${selectField("识别方式", "recognitionMode", settings.recognitionMode ?? "normal", [["manual","手动识别"],["normal","自动 · 普通（2 秒）"],["fast","自动 · 高性能（1 秒）"]], "settings")}
        </div>
        <div class="actions window-settings">
          <span class="pill ${model.capture?.connected ? "is-accent" : ""}">${model.capture?.connected ? (model.capture?.autoDetected !== false ? "已自动锁定" : "已手动锁定") : "自动监测中"}</span>
          <span class="muted">${esc(model.capture?.windowTitle ?? "等待监测到《明日方舟》窗口")}</span>
          ${button("auto-window-lock", "恢复自动监测", { kind: "btn-soft" })}
          ${button("pick-window", "手动选择窗口")}
        </div>`)}
        ${card("全局快捷键", `<form id="hotkey-form" class="form-grid">
          ${inputField("显示 / 隐藏侧栏", "toggleSidebar", hotkeys.toggleSidebar ?? "Alt+Q", { zone: "hotkeys", type: "text" })}
          ${inputField("切换宽屏工作台", "toggleWorkbench", hotkeys.toggleWorkbench ?? "Alt+W", { zone: "hotkeys", type: "text" })}
          ${inputField("立即识别", "recognizeNow", hotkeys.recognizeNow ?? "Alt+R", { zone: "hotkeys", type: "text" })}
          <button type="submit" class="btn btn-sm btn-soft">保存快捷键</button>
        </form>`)}
      </div>
      ${card("设置与更新", `<div class="form-grid">
        ${selectField("更新渠道", "updateSettings.channel", channel, [["github", "GitHub Releases"], ["mirrorchyan", "Mirror酱"]], "settings")}
        ${channel === "github"
          ? inputField("GitHub 代理 URL", "updateSettings.gitHubProxyUrl", update.gitHubProxyUrl, { type: "url", zone: "settings", placeholder: "https://…" })
            + inputField("GitHub Token（可选）", "updateSettings.gitHubToken", update.gitHubToken, { type: "password", zone: "settings" })
          : inputField("Mirror酱 rid", "updateSettings.mirrorChyanRid", update.mirrorChyanRid, { type: "text", zone: "settings", placeholder: "资源 ID 待公布" })
            + inputField("Mirror酱 CDK", "updateSettings.mirrorChyanCdk", update.mirrorChyanCdk, { type: "password", zone: "settings" })}
      </div>
      ${channel === "mirrorchyan" && !update.mirrorChyanRid ? '<p class="is-warning">rid 默认留空，取得正式资源 ID 后即可使用 Mirror酱。</p>' : ""}
      <div class="actions">${button("check-update", "检查更新")}
        ${button("install-update", "下载并安装更新", { kind: "btn-primary", attrs: model.updateBusy || !model.updateResult?.available ? "disabled" : "" })}</div>
      <div id="update-status" aria-live="polite">${renderUpdateStatus(model)}</div>
      <p class="board-hint">设置、静态棋盘、预设与复盘保存在 <code>%AppData%&#92;ArkWeiDesktop&#92;</code>。</p>`,
      `<span class="pill">${esc(model.appInfo?.version ?? "")}</span>`)}
    </div>
  </main>`;
}

export function renderUpdateStatus(model) {
  const result = model.updateResult;
  const progress = model.updateProgress;
  return `${result ? `<p class="${result.errorMessage ? "is-danger" : ""}">${esc(result.errorMessage || (result.available ? `发现新版本 ${result.latestVersion}` : "当前已是最新版本"))}</p>
    ${result.releaseNotes ? `<p class="muted release-notes">${esc(result.releaseNotes)}</p>` : ""}` : ""}
    ${progress ? `<progress max="100" value="${Math.min(100, Math.max(0, Number(progress.percent) || 0))}"></progress>
      <p class="${/error|fail/i.test(progress.stage) ? "is-danger" : "muted"}">${esc(progress.message ?? progress.stage)}</p>` : ""}`;
}

export function renderMapGallery(selected) {
  return `<div class="battlefield-gallery">${BOARDS.map(([id, name]) => {
    const map = getBattlefieldMap(id);
    return `<button class="map-card" type="button" data-dialog-action="choose-map" data-value="${id}" aria-pressed="${(selected ?? "") === id}">
      ${map ? `<img src="./assets/battlefields/${map.preview}.webp" alt="" loading="lazy">` : '<span class="map-placeholder">＋</span>'}
      <strong>${name}</strong></button>`;
  }).join("")}</div>`;
}

export function renderWorkbench(model, dps = "") {
  return ({ live: renderLive, static: () => "", settings: renderSettings })[model.tab](model, dps);
}
