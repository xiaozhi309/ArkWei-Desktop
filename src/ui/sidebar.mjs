import { BATTLEFIELD_TERRAIN, getBattlefieldMap } from "./vendor/arkwei-core/maps.mjs";
import { DIRECTIONS, getBond, getEquipment, getOperator } from "./vendor/arkwei-core/engine.mjs";
import { summarizeStackConditions } from "./vendor/arkwei-core/rewards.mjs";
import { computeCellHighlights, escapeHtml as esc, operatorAvatar, rankTargets } from "./live-logic.mjs?v=2";
import { renderBondIcon } from "./bond-icon.mjs?v=2";
import { renderBondBans } from "./match-info.mjs";

const rewardGroups = {
  economy: "资金收益", equipment: "奖励装备", combatStats: "核心战斗面板", milestones: "概率与里程碑",
};

export const FACING_ICONS = {
  up: '<svg width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M8 13V3M4 7l4-4 4 4"/></svg>',
  down: '<svg width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M8 3v10M4 9l4 4 4-4"/></svg>',
  left: '<svg width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M13 8H3M7 4L3 8l4 4"/></svg>',
  right: '<svg width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 8h10M9 4l4 4-4 4"/></svg>',
};

const LAYER_TIER_BONDS = new Set(["swiftShip", "skillfulShip", "visiShip", "miraShip", "investShip", "raidShip"]);
const TIER_ROMAN = ["", "Ⅰ", "Ⅱ", "Ⅲ", "Ⅳ", "Ⅴ", "Ⅵ"];

export function button(action, label, { kind = "", value = "", attrs = "" } = {}) {
  return `<button type="button" class="btn btn-sm ${kind}" data-action="${action}" data-value="${esc(value)}" ${attrs}>${esc(label)}</button>`;
}

export function card(title, body, actions = "", classes = "") {
  return `<section class="surface-card ${classes}"><header class="card-header"><h2 class="card-title">${title}</h2><div class="card-header-actions">${actions}</div></header>${body}</section>`;
}

function liveCard(id, title, body, actions = "", classes = "") {
  const glyph = {
    stacks:"M2 6l8-4 8 4-8 4z M2 10l8 4 8-4 M2 14l8 4 8-4",
    rewards:"M3 8h14v9H3z M2 5h16v3H2z M10 5v12 M10 5C2 5 6-2 10 5C14-2 18 5 10 5",
    board:"M3 3h5v5H3z M12 3h5v5h-5z M3 12h5v5H3z M12 12h5v5h-5z",
    dps:"M1 10h4l3-7 4 14 3-7h4",
    optimizer:"M10 1v4m0 10v4M1 10h4m10 0h4 M17 10a7 7 0 1 1-14 0 7 7 0 0 1 14 0 M12 10a2 2 0 1 1-4 0 2 2 0 0 1 4 0"
  }[id];
  const open = id !== "rewards" && id !== "optimizer";
  return `<details data-live-card="${id}" class="surface-card ${classes}" ${open ? "open" : ""}>
    <summary class="card-header"><svg class="live-symbol" viewBox="0 0 20 20" aria-hidden="true"><path d="${glyph}"/></svg><span class="card-title">${title}</span><span class="card-header-actions">${actions}</span></summary>
    ${body}</details>`;
}

export function selectField(label, binding, value, options, zone = "") {
  return `<label class="field"><span class="field-label">${esc(label)}</span><select class="input" data-bind="${binding}" data-zone="${zone}">
    ${options.map(([id, name]) => `<option value="${esc(id)}" ${String(id) === String(value ?? "") ? "selected" : ""}>${esc(name)}</option>`).join("")}
  </select></label>`;
}

function resolveUnitVisuals(unit, simUnit, state) {
  const op = getOperator(unit.opId);
  const name = op?.name ?? (unit.opName || "待确认干员");
  const avatar = op ? operatorAvatar(op) : "";
  const elite = (simUnit?.battleQuality ?? unit.quality) === "elite";
  const facing = Object.hasOwn(FACING_ICONS, unit.facing) ? unit.facing : "right";
  const dirLabel = DIRECTIONS[facing]?.label ?? "右";
  const equipment = (unit.equipment ?? []).map(id => getEquipment(id)).filter(Boolean);
  const hasIso = simUnit ? simUnit.isoBonds.size > 0
    : equipment.some(item => item.copiesEquipmentBonds) && equipment.some(item => item.grantsBond);
  const bondIds = simUnit ? [...simUnit.bonds] : (op?.states[unit.quality === "initial" ? "initial" : "elite"]?.bonds ?? []);
  const bondNames = bondIds.map(bid => {
    const bName = getBond(bid)?.name || bid;
    return simUnit?.isoBonds?.has(bid) ? `${bName}·同` : bName;
  });
  const low = unit.identityStatus === "guess" && (unit.identityConfidence ?? 1) < 0.75;
  const locked = unit.identityStatus === "locked";
  const isStratTarget = Boolean(state?.strategyTargetUid && state.strategyTargetUid === unit.uid);
  const tier = op?.tier ?? unit.tier ?? "?";
  const statusText = locked ? "已锁" : low ? `${Math.round((unit.identityConfidence ?? 0) * 100)}%` : "";
  const tooltip = [
    name,
    `${tier} 阶 · ${elite ? "精锐" : "普通"}`,
    `朝${dirLabel}`,
    bondNames.length ? bondNames.join(" / ") : "无盟约",
    statusText,
    ...equipment.map(item => `${item.name}${item.quality === "advanced" ? "·进" : ""}`),
  ].filter(Boolean).join(" · ");
  return { op, name, avatar, elite, facing, dirLabel, equipment, hasIso, bondNames, low, locked, isStratTarget, tier, statusText, tooltip };
}

function renderAvatar(v, unit, { compactBoard = false, showLow = true } = {}) {
  // Compact sidebar board cells use gold/default border for elite/normal without occluding pills or confidence tags.
  const topTag = compactBoard
    ? (unit.traitDisabled
      ? '<span class="status-tag-top">停</span>'
      : v.isStratTarget
        ? '<span class="status-tag-top is-strategy">策</span>'
        : "")
    : (unit.traitDisabled
      ? '<span class="status-tag-top">停特</span>'
      : v.isStratTarget
        ? '<span class="status-tag-top is-strategy">策略</span>'
        : showLow && v.low
          ? `<span class="status-tag-top is-guess">${Math.round((unit.identityConfidence ?? 0) * 100)}%</span>`
          : v.locked
            ? '<span class="status-tag-top is-locked" title="已手动锁定">锁</span>'
            : "");
  const isoTag = v.hasIso ? `<span class="status-tag-iso">${compactBoard ? "同" : "同构"}</span>` : "";
  const qualityTag = compactBoard
    ? ""
    : `<span class="quality-pill ${v.elite ? "is-elite" : ""}">${v.elite ? "精" : "普"}</span>`;
  return `<div class="avatar-wrap ${v.elite ? "is-elite" : "is-normal"}">
    <span class="avatar-fallback" aria-hidden="true">${esc(v.name.slice(0, 1))}</span>
    ${v.avatar ? `<img class="avatar-img" src="${esc(v.avatar)}" data-fallback-src="${esc(v.op?.avatar ?? "")}" alt="" loading="lazy" draggable="false">` : ""}
    ${topTag}
    ${isoTag}
    ${qualityTag}
  </div>`;
}

function renderBoardUnit(unit, { simUnit, state, interactive, compact, portraitOnly, zoomed }) {
  const v = resolveUnitVisuals(unit, simUnit, state);
  const facingControl = interactive
    ? `<button type="button" class="facing-badge" draggable="false" data-action="rotate-unit" title="${esc(unit.facingSource)} · 当前朝${v.dirLabel}（点击顺时针旋转）" aria-label="旋转朝向">${FACING_ICONS[v.facing]}</button>`
    : `<span class="facing-badge" data-face="${v.facing}" aria-label="朝向${v.dirLabel}">${FACING_ICONS[v.facing]}</span>`;
  return `<div class="board-unit ${portraitOnly ? "is-portrait-only" : ""} ${v.elite ? "is-elite" : ""} ${!compact && v.low ? "is-low" : ""}" data-operator-tip="${esc(v.tooltip)}" aria-label="${esc(v.tooltip)}"
    ${compact && interactive ? `data-action="live-select" data-value="${esc(unit.uid)}" role="button" tabindex="0"` : ""}
    ${interactive ? `data-unit="${esc(unit.uid)}"` : ""}>
    ${facingControl}
    ${interactive && !compact && !zoomed ? `<button type="button" class="unit-more" data-action="unit-menu" title="编辑${esc(v.name)}" aria-label="编辑${esc(v.name)}">⋯</button>` : ""}
    ${renderAvatar(v, unit, { compactBoard: compact, showLow: !compact })}
    ${portraitOnly ? "" : `<div class="cell-unit-name">${esc(v.name)}</div>`}
    ${!portraitOnly && !compact ? `<div class="cell-unit-sub" title="${esc(v.bondNames.join(" / "))}">${esc(v.bondNames.join(" / ") || "无盟约")}</div>` : ""}
  </div>`;
}

function renderUnitCard(unit, { compact, simUnit, state, interactive, staticBoard, selected }) {
  const v = resolveUnitVisuals(unit, simUnit, state);
  const isBoard = unit.zone === "board";
  const equipHtml = v.equipment.length
    ? `<div class="op-equip-row">${v.equipment.map(item =>
      `<span class="op-equip-tag" title="${esc(item.name)}">${esc(item.name)}${item.quality === "advanced" ? "·进" : ""}</span>`).join("")}</div>`
    : "";
  return `<div class="op-card ${selected ? "is-selected" : ""} ${v.low ? "is-low" : ""}" title="${esc(v.tooltip)}"
    ${interactive ? `data-unit="${esc(unit.uid)}"` : ""}
    ${staticBoard && !isBoard ? `data-bench-unit="${esc(unit.uid)}" draggable="true"` : ""}>
    ${renderAvatar(v, unit, { compactBoard: false, showLow: false })}
    <div class="op-card-info">
      <div class="op-card-head">
        <span class="op-card-name">${esc(v.name)}</span>
        <span class="op-tier">${esc(v.tier)}阶</span>
        ${isBoard ? `<span class="op-facing-chip" title="朝${v.dirLabel}">${FACING_ICONS[v.facing]}</span>` : ""}
        ${v.locked ? '<span class="op-state-pill is-locked">已锁</span>' : v.low ? `<span class="op-state-pill is-warning">${Math.round((unit.identityConfidence ?? 0) * 100)}%</span>` : ""}
      </div>
      <div class="op-card-bonds" title="${esc(v.bondNames.join(" · "))}">${esc(v.bondNames.join(" · ") || "无原生盟约")}</div>
      ${equipHtml || (compact && isBoard ? '<div class="op-equip-row muted">未装备</div>' : "")}
    </div>
    ${interactive && compact ? `<button type="button" class="op-card-more roster-toggle" data-action="roster-toggle" data-value="${esc(unit.uid)}" aria-expanded="false" aria-label="编辑${esc(v.name)}">⌄</button>` : interactive ? `<button type="button" class="op-card-more" data-action="unit-menu" title="快捷修改${esc(v.name)}" aria-label="编辑${esc(v.name)}">⋯</button>` : ""}
  </div>`;
}

function renderBenchTile(unit, { simUnit, state, interactive, staticBoard, selected, compact }) {
  const v = resolveUnitVisuals(unit, simUnit, state);
  const tier = Number(v.tier) || 1;
  const roman = TIER_ROMAN[tier] ?? String(tier);
  const tag = interactive && !staticBoard ? "button" : "div";
  const attrs = [
    interactive ? `data-unit="${esc(unit.uid)}"` : "",
    interactive ? `data-drag-uid="${esc(unit.uid)}" draggable="true"` : "",
    interactive && !staticBoard ? compact ? `type="button" data-action="live-select" data-value="${esc(unit.uid)}"` : 'type="button" data-action="unit-menu"' : "",
    staticBoard ? `data-bench-unit="${esc(unit.uid)}"` : "",
  ].filter(Boolean).join(" ");
  const dragTip = interactive ? `${v.tooltip} · 可拖拽到棋盘上阵` : v.tooltip;
  return `<${tag} class="op-tile bench-op-tile ${selected ? "is-selected" : ""} ${v.elite ? "is-elite" : ""} ${!compact && v.low ? "is-low" : ""}" data-tier="${tier}" aria-label="${esc(v.name)}" title="${esc(dragTip)}" ${attrs}>
    <span class="op-tile-pic">
      ${v.avatar ? `<img class="op-tile-av" src="${esc(v.avatar)}" data-fallback-src="${esc(v.op?.avatar ?? "")}" alt="" loading="lazy" draggable="false">` : `<span class="avatar-fallback" aria-hidden="true">${esc(v.name.slice(0, 1))}</span>`}
      <span class="op-tile-tier" aria-label="${tier}阶">${roman}</span>
      ${v.elite ? '<span class="op-tile-elite" title="精锐">精</span>' : ""}
      ${v.hasIso ? '<span class="op-tile-iso" title="同构转职">同</span>' : ""}
    </span>
  </${tag}>`;
}
function renderBattlefieldTerrain(terrain, compact = false) {
  if (terrain.elevated) return `<span class="high-tile" aria-hidden="true">${compact ? "高" : terrain.label}</span>`;
  if (terrain.mark) return `<span class="terrain-mark" aria-hidden="true">${terrain.mark}</span>`;
  return "";
}

function renderBattlefieldDevices(map) {
  if (!map?.devices) return "";
  return [...map.devices].map(tile => {
    const terrain = BATTLEFIELD_TERRAIN[tile];
    if (!terrain?.label) return '<div class="battlefield-device-slot" aria-hidden="true"></div>';
    return `<div class="battlefield-device-slot" role="img" aria-label="${esc(terrain.label)}" title="${esc(terrain.label)}">
      ${renderBattlefieldTerrain(terrain, false)}
    </div>`;
  }).join("");
}

export function renderCovenantBar(sim, live) {
  if (!sim?.bondViews) return "";
  const represented = Object.values(sim.bondViews)
    .filter(bond => bond.distinctCount > 0 || live?.observedLevels?.[bond.id] != null)
    .map(bond => {
      const harmony = sim.bondViews.maniShip?.distinctCount > 0 ? bond.harmonyBonus : 0;
      const count = bond.distinctCount + harmony;
      const level = live?.observedLevels?.[bond.id];
      const active = level != null ? level > 0 : bond.id === "soloShip" ? count === 1 : count >= bond.minimum;
      return { bond, harmony, count, active };
    })
    .sort((a, b) => Number(b.active) - Number(a.active) || b.bond.distinctCount - a.bond.distinctCount);
  const more = [...new Set([...(live?.match?.coreBonds ?? []), ...(live?.match?.extraBonds ?? [])])]
    .filter(id => !represented.some(item=>item.bond.id===id))
    .map(id=>`<button class="btn btn-sm" data-action="bond-bans" data-value="${esc(id)}">${renderBondIcon(id,{size:24})}${esc(getBond(id)?.name ?? id)}</button>`).join("");
  if (!represented.length && !more) return "";
  const renderBadge = ({ bond, harmony, count, active }) => {
    const second = bond.thresholds?.[1];
    const byLayer = LAYER_TIER_BONDS.has(bond.id);
    const progress = byLayer ? (bond.initialPermanent ?? 0) : (bond.phaseCount - bond.harmonyBonus + harmony);
    const tier = live?.observedLevels?.[bond.id] ?? (active ? (second !== undefined && progress >= second ? 2 : 1) : 0);
    const ringProgress = tier === 0
      ? Math.min(1, count / Math.max(1, bond.minimum))
      : tier === 1 && !byLayer && second !== undefined && second > bond.minimum
        ? Math.min(1, progress / second)
        : 1;
    const trial = !active && bond.active && live?.observedLevels?.[bond.id] == null;
    const bonus = harmony ? ` +${harmony} 调和` : "";
    const status = active ? "已激活" : trial ? "试算开启" : "未激活";
    const tierTip = tier === 2 ? "Ⅱ阶" : status;
    const next = second !== undefined && tier === 1 ? `，Ⅱ阶 ${second} ${byLayer ? "层" : "人"}` : "";
    return `<li class="covenant-badge" ${live ? `role="button" tabindex="0" data-action="bond-bans" data-value="${esc(bond.id)}"` : ""} data-tier="${tier}" data-bond="${bond.id}"
      title="${esc(`${bond.name}：${bond.distinctCount} 人${bonus}，${tierTip}，激活门槛 ${bond.minimum} 人${next}`)}">
      ${renderBondIcon(bond.id, { size: 34, tier, active: tier > 0, progress: ringProgress, showRing: true })}
      <span class="covenant-label">
        <span>${esc(bond.name)} <strong>${bond.distinctCount}</strong>${bonus ? `<small> +${harmony}</small>` : ""}</span>
        <span class="covenant-status">${status}</span>
      </span>
    </li>`;
  };
  const activeItems = represented.filter(item => item.active);
  const inactiveItems = represented.filter(item => !item.active);
  return `<div class="covenant-bar" aria-label="阵容盟约">
    <span class="field-label">阵容盟约</span>
    <div class="covenant-rows">
      ${more && represented.length ? `<details><summary>全部盟约</summary>${more}</details>` : more}
      ${activeItems.length ? `<ul class="covenant-list is-active-row" aria-label="已激活盟约">${activeItems.map(renderBadge).join("")}</ul>` : ""}
      ${inactiveItems.length ? `<ul class="covenant-list is-inactive-row" aria-label="未激活盟约">${inactiveItems.map(renderBadge).join("")}</ul>` : ""}
    </div>
  </div>`;
}

export function renderBoard(state, {
  sim = null,
  editable = false,
  compact = false,
  selected = "",
  changed = [],
  staticBoard = false,
  bench = true,
  zoomed = false,
} = {}) {
  const map = getBattlefieldMap(state.mapId);
  const cols = map?.cols ?? state.boardCols ?? 7;
  const rows = map?.rows ?? state.boardRows ?? 4;
  const units = state.units ?? [];
  const field = units.filter(unit => unit.zone === "board");
  if (editable && !staticBoard && !units.length) {
    return '<div class="recognition-guide"><strong>等待识别阵容</strong><p>请先前往「本局 BAN 位」页面，识别地图和本局盟约。</p>本局信息识别完成后，再切回战场识别场上站位。</div>' + button('match-info','查看本局禁用');
  }
  const simUnitByUid = new Map((sim?.units ?? []).map(u => [u.uid, u]));
  const positions = new Map(field.filter(unit => Number.isInteger(unit.x) && Number.isInteger(unit.y)
    && unit.x >= 0 && unit.x < cols && unit.y >= 0 && unit.y < rows).map(unit => [`${unit.x},${unit.y}`, unit]));
  const disabled = new Set(map?.disabledCells ?? state.disabledCells ?? []);
  const changedUids = new Set(changed.map(change => change.uid));
  const { targets, sources } = computeCellHighlights(sim, selected);
  const rendered = new Set();
  const cells = [];

  for (let y = 0; y < rows; y++) {
    for (let x = 0; x < cols; x++) {
      const key = `${x},${y}`;
      const tile = map ? (BATTLEFIELD_TERRAIN[map.tiles[y][x]] ?? BATTLEFIELD_TERRAIN.r) : null;
      const unit = positions.get(key);
      if (unit) rendered.add(unit.uid);
      const usable = !disabled.has(key);
      const isSel = Boolean(unit && unit.uid === selected);
      const isTargetHl = !isSel && targets.has(key);
      const isSourceHl = !isSel && sources.has(key);
      const isChanged = Boolean(unit && changedUids.has(unit.uid));

      if (!usable && tile?.kind === "void") {
        cells.push('<div class="board-cell terrain-void" aria-hidden="true"></div>');
        continue;
      }

      const classNames = [
        "board-cell",
        tile ? `terrain-${tile.kind}` : "",
        !usable && "is-disabled-cell",
        unit && "is-occupied",
        isSel && "is-selected",
        isTargetHl && "is-target-highlight",
        isSourceHl && "is-source-highlight",
        isChanged && "is-changed",
      ].filter(Boolean).join(" ");

      const tileTitle = tile?.label ? `${tile.label} (${x + 1},${y + 1})` : `(${x + 1},${y + 1})`;
      const unitLabel = unit ? resolveUnitVisuals(unit, simUnitByUid.get(unit.uid), state).tooltip : "";
      const hitBtn = staticBoard && usable
        ? `<button class="cell-hit" type="button" data-action="static-cell" aria-pressed="${isSel}" aria-label="(${x + 1},${y + 1}) ${esc(unit ? getOperator(unit.opId)?.name ?? unit.opName : tile?.label ?? "空位")}"></button>`
        : !staticBoard && !compact && editable && unit
          ? `<button class="cell-hit" type="button" data-action="live-select" data-value="${esc(unit.uid)}" aria-pressed="${isSel}" data-operator-tip="${esc(unitLabel)}" aria-label="${esc(unitLabel)}"></button>`
          : "";

      cells.push(`<div class="${classNames}" title="${esc(tileTitle)}"
        ${staticBoard && usable ? `data-cell data-x="${x}" data-y="${y}"` : ""}
        ${!staticBoard && editable && usable ? `data-live-cell data-x="${x}" data-y="${y}"` : ""}
        ${(staticBoard || editable) && unit ? `data-drag-uid="${esc(unit.uid)}" draggable="true"` : ""}>
        ${!map ? `<span class="cell-coord">${x + 1},${y + 1}</span>` : ""}
        ${tile?.elevated && (!unit || !compact) ? renderBattlefieldTerrain(tile, compact) : ""}
        ${hitBtn}
        ${unit
          ? renderBoardUnit(unit, { simUnit: simUnitByUid.get(unit.uid), state, interactive: editable, compact, portraitOnly: !staticBoard, zoomed })
          : tile && !tile.elevated
            ? renderBattlefieldTerrain(tile, compact)
            : !map && usable
              ? '<span class="cell-empty-label">空位</span>'
              : ""}
      </div>`);
    }
  }

  const benchUnits = units.filter(unit => unit.zone === "bench")
    .sort((a, b) => (a.benchIndex ?? 0) - (b.benchIndex ?? 0));
  const unplaced = field.filter(unit => !rendered.has(unit.uid));

  const strip = (title, members, isBench) => `<div class="lineup-strip ${isBench ? "is-bench-strip" : ""} ${isBench && compact ? "is-bench-compact" : ""}" ${staticBoard && isBench ? "data-bench" : !staticBoard && editable && isBench ? "data-live-bench" : ""}>
    <div class="strip-heading">
      <strong>${title}</strong>
      ${isBench ? "" : `<span class="strip-count">${members.length}</span>`}
      ${isBench && !compact ? '<span class="bench-hint">远见、奇迹与投资人可激活 · 可拖拽上阵</span>' : ""}
      ${staticBoard && isBench ? button("static-bench", selected ? "移至整备区" : "添加干员") : ""}
    </div>
    ${isBench
      ? `<div class="bench-tile-row">${members.map(unit =>
          renderBenchTile(unit, {
            simUnit: simUnitByUid.get(unit.uid),
            state,
            interactive: editable,
            staticBoard,
            selected: selected === unit.uid,
            compact,
          })).join("") || `<span class="strip-empty">${editable ? "可拖入整备区" : "暂无干员"}</span>`}</div>`
      : `<div class="op-card-grid ${compact ? "is-compact" : ""}">${members.map(unit =>
          renderUnitCard(unit, {
            compact,            simUnit: simUnitByUid.get(unit.uid),
            state,
            interactive: editable,
            staticBoard,
            selected: selected === unit.uid,
          })).join("") || '<span class="strip-empty">暂无干员</span>'}</div>`}
  </div>`;

  const hasEdgeGates = Boolean(map && map.cols > 2 && map.tiles.every(row => "ES-".includes(row[0]) && "ES-".includes(row[map.cols - 1])));
  const gridHtml = `<div class="board-grid ${map ? `is-battlefield${hasEdgeGates ? " has-edge-gates" : ""}${map.mirrored ? " is-mirrored" : ""}` : "is-custom"}" style="--board-columns:${cols}">
    ${map && !compact ? renderBattlefieldDevices(map) : ""}
    ${cells.join("")}
  </div>`;

  const frameHtml = map
    ? `<div class="battlefield-frame ${compact ? "is-compact" : ""}">
        <div class="board-scroll">${gridHtml}</div>
        ${!compact ? `<ul class="battlefield-legend" aria-label="地形图例">
          <li><i class="terrain-ground"></i>地面</li>
          <li><i class="terrain-high"></i>高台</li>
          <li><i class="terrain-obstacle"></i>不可部署</li>
          <li><i class="terrain-goal"></i>蓝门</li>
          <li><i class="terrain-spawn"></i>红门</li>
        </ul>` : ""}
      </div>`
    : `<div class="board-scroll">${gridHtml}</div>`;

  return `<div class="board-well ${compact ? "is-compact" : ""}" data-board-zone="${staticBoard ? "static" : "live"}">
    ${editable && !staticBoard && sim?.strategy?.stackMeta?.needsTarget ? `<div class="live-strategy-target">${selectField(sim.strategy.name+" · 策略目标", "strategyTargetUid", state.strategyTargetUid,
      [["", "未指定干员"], ...units.map(u => [u.uid, (getOperator(u.opId)?.name ?? u.opId) + (u.zone === "board" ? " · ("+(u.x+1)+","+(u.y+1)+")" : " · 整备区 "+((u.benchIndex ?? 0)+1))])], "live")}</div>` : ""}
    ${editable && !staticBoard && !field.length ? '<p class="muted">尚未识别到上阵干员，请在休整期识别战场。</p>' : frameHtml}
    ${bench && (!compact || benchUnits.length > 0 || editable) ? strip("整备区", benchUnits, true) : ""}
    ${compact && editable && selected ? '<div data-editor></div>' : ""}
    ${bench && unplaced.length ? strip("未定位干员", unplaced, false) : ""}
    ${compact && editable && field.length ? `<details class="reward-group field-roster" data-details="live-roster">
      <summary>上阵干员明细<small class="muted">${field.length} 名</small></summary>
      ${strip("上阵", field, false)}
    </details>` : ""}
  </div>`;
}

export function renderStackSegments({ initial = 0, prepGain = 0, battleGain = 0 }) {
  return `${prepGain > 0 ? `<span class="bar-seg-prep" style="flex-grow:${prepGain}"></span>` : ""}${battleGain > 0 ? `<span class="bar-seg-battle" style="flex-grow:${battleGain}"></span>` : ""}${initial > 0 ? `<span class="bar-seg-initial" style="flex-grow:${initial}"></span>` : ""}`;
}

function resolveBondTier(sim, item) {
  const bond = sim.bondViews[item.bondId];
  const second = bond?.thresholds?.[1];
  const countTarget = second > 1 && second <= 9 && item.activationCount >= item.minimum ? second : item.minimum;
  const byLayer = LAYER_TIER_BONDS.has(item.bondId);
  const progress = byLayer ? item.endDisplayStacks : item.activationCount;
  const tier = item.observedLevel ?? (item.active ? (second !== undefined && progress >= second ? 2 : 1) : 0);
  const ringProgress = tier === 0
    ? Math.min(1, item.activationCount / Math.max(1, item.minimum))
    : tier === 1 && !byLayer && second !== undefined && second > item.minimum
      ? Math.min(1, item.activationCount / second)
      : 1;
  return { countTarget, tier, ringProgress };
}

function bondStatus(item, target) {
  if (item.observedLevel == null) return item.activationCount + "/" + target;
  return item.active ? "已激活" : "未激活";
}

function getSortedStacks(sim, live) {
  const observedOrder = new Map((live?.observedBonds ?? []).map((id, index) => [id, index]));
  // Include zero-layer and inactive observations omitted by the simulator.
  const summaryByBond = { ...sim.summaryByBond };
  for (const id of Object.keys(live?.observedLevels ?? {})) {
    if (summaryByBond[id]) summaryByBond[id] = { ...summaryByBond[id], active: true };
  }
  return summarizeStackConditions({ ...sim, summaryByBond })
    .map(item => {
      const level = live?.observedLevels?.[item.bondId];
      if (level == null) return item;
      const initial = live.initialStacks?.[item.bondId] ?? item.initial;
      const observed = { ...item, initial, observedLevel: level, active: level > 0 };
      if (level === 0) Object.assign(observed, { totalGain: 0, prepGain: 0, battlePerm: 0,
        battleTemp: 0, endDisplayStacks: initial, conditions: [], capped: initial >= 999 });
      return observed;
    })
    .filter(item =>
      item.observedLevel != null
      || item.active
      || item.initial > 0
      || item.totalGain > 0
      || item.activationCount > 0
      || observedOrder.has(item.bondId)
      || (live?.initialStacks && Object.hasOwn(live.initialStacks, item.bondId)))
    .sort((a, b) =>
      ((observedOrder.get(a.bondId) ?? 999) - (observedOrder.get(b.bondId) ?? 999))
      || (b.totalGain - a.totalGain)
      || Number(b.stackable) - Number(a.stackable)
      || (b.endDisplayStacks - a.endDisplayStacks)
      || Number(b.active) - Number(a.active)
      || (b.activationCount - a.activationCount));
}

export function renderStacks(sim, live, compact = false, expandedBondId = "") {
  const observedOrder = new Map((live?.observedBonds ?? []).map((id, index) => [id, index]));
  const getBattleGain = item => (item.battleGain ?? ((item.battlePerm ?? 0) + (item.battleTemp ?? 0)));
  const stacks = getSortedStacks(sim, live);

  const stackable = stacks.filter(item => item.stackable);
  const others = stacks.filter(item => !item.stackable);
  const maxBar = Math.max(1, ...stackable.map(item => Math.max(item.endDisplayStacks, item.initial + getBattleGain(item) + item.prepGain)));

  const renderStackCard = (item) => {
    const { countTarget, tier, ringProgress } = resolveBondTier(sim, item);
    const battleGain = getBattleGain(item);
    const totalShown = Math.max(0, item.initial + battleGain + item.prepGain);
    const barWidth = Math.min(100, (Math.max(item.endDisplayStacks, totalShown) / maxBar) * 100);
    const observed = observedOrder.has(item.bondId) || (live?.initialStacks && Object.hasOwn(live.initialStacks, item.bondId));
    const gainText = item.totalGain > 0 ? `+${item.totalGain}` : "+0";

    if (!item.stackable) {
      return `<article class="stack-card ${item.active ? "is-active" : observed ? "is-observed" : ""}">
        <div class="stack-card-head">
          <span class="covenant-badge" data-tier="${tier}">
            ${renderBondIcon(item.bondId, { size: 28, tier, active: item.active, progress: ringProgress, showRing: true })}
            <span class="covenant-label">
              <strong>${esc(item.name)}</strong>
              <span class="covenant-status">${bondStatus(item, countTarget)}</span>
            </span>
          </span>
          <span class="pill ${item.active ? "is-accent" : ""}">${tier === 2 ? "Ⅱ阶已激活" : item.active ? "已激活" : "未激活"}</span>
        </div>
        ${item.conditions.length ? `<div class="chip-row stack-conditions">${item.conditions.map(condition =>
          `<span class="pill" title="${esc(condition.actors.map(actor => actor.name).join("、"))}">${esc(condition.condition)}</span>`).join("")}</div>` : ""}
      </article>`;
    }

    return `<article class="stack-card ${item.active ? "is-active" : observed ? "is-observed" : ""}">
      <div class="stack-card-head">
        <span class="covenant-badge" data-tier="${tier}">
          ${renderBondIcon(item.bondId, { size: 28, tier, active: item.active, progress: ringProgress, showRing: true })}
          <span class="covenant-label">
            <strong>${esc(item.name)}</strong>
            <span class="covenant-status">${bondStatus(item, countTarget)}</span>
          </span>
        </span>
        <div class="stack-delta-group">
          <span class="stack-gain-hero ${item.totalGain > 0 ? "" : "is-zero"}">${gainText}<small>层</small></span>
          <span class="stack-range">
            <span class="muted">${item.initial}</span>
            <span class="stack-arrow">→</span>
            <strong>${item.endDisplayStacks}</strong>
          </span>
          ${item.capped ? '<span class="pill is-warning">上限 999</span>' : ""}
        </div>
      </div>
      <div class="stack-bar-wrap" title="已有 ${item.initial} 层 · 战斗 +${battleGain} · 休整 +${item.prepGain} · 结算 ${item.endDisplayStacks} 层">
        <span class="covenant-chart-track">
          <span class="covenant-chart-stack" style="width:${barWidth.toFixed(1)}%">
            ${renderStackSegments({ initial: item.initial, prepGain: item.prepGain, battleGain })}
          </span>
        </span>
      </div>
      <div class="stat-trio stack-trio">
        <div class="stat-cell">
          <div class="stat-label">战斗${item.battleTemp > 0 ? ` <small>(临${item.battleTemp})</small>` : ""}</div>
          <div class="stat-val ${battleGain > 0 ? "is-emerald" : ""}">+${battleGain}</div>
        </div>
        <div class="stat-cell">
          <div class="stat-label">休整</div>
          <div class="stat-val ${item.prepGain > 0 ? "is-amber" : ""}">+${item.prepGain}</div>
        </div>
        <div class="stat-cell">
          <div class="stat-label">回合结束</div>
          <div class="stat-val">${item.endDisplayStacks}</div>
        </div>
      </div>
      ${item.conditions.length ? `<div class="chip-row stack-conditions">${item.conditions.map(condition =>
        `<span class="pill" title="${esc(condition.actors.map(actor => actor.name).join("、"))}">${esc(condition.condition)}</span>`).join("")}</div>` : ""}
      ${item.bondId === "visiShip" && live && item.initial >= 999
        ? selectField("余数对齐", "visionCapRemainder", live.visionCapRemainder, [["", "未知区间"], ...Array.from({ length: 10 }, (_, i) => [i, i])], "live") : ""}
    </article>`;
  };

  const stackIds = new Set(stacks.map(item => item.bondId));
  const inactiveRepresented = Object.values(sim?.bondViews ?? {})
    .filter(bond => bond.distinctCount > 0 && !stackIds.has(bond.id))
    .map(bond => {
      const harmony = sim.bondViews.maniShip?.distinctCount > 0 ? bond.harmonyBonus : 0;
      const count = bond.distinctCount + harmony;
      return { bond, harmony, count };
    })
    .sort((a, b) => b.count - a.count || b.bond.distinctCount - a.bond.distinctCount);
  const moreMatchBonds = [...new Set([...(live?.match?.coreBonds ?? []), ...(live?.match?.extraBonds ?? [])])]
    .filter(id => !stackIds.has(id) && !inactiveRepresented.some(item => item.bond.id === id));

  if (compact) {
    if (!stacks.length && !inactiveRepresented.length && !moreMatchBonds.length) {
      return liveCard("stacks", "盟约层数与变化", '<p class="empty-state">当前阵容暂无激活或识别到的盟约</p>');
    }
    const selectedItem = stacks.find(item => item.bondId === expandedBondId) ?? null;
    const activeTiles = stacks.map(item => {
      const { countTarget, tier, ringProgress } = resolveBondTier(sim, item);
      const isExpanded = selectedItem?.bondId === item.bondId;
      const tip = item.stackable
        ? `${item.name}（${bondStatus(item, countTarget)}）：${item.initial} → ${item.endDisplayStacks}（+${item.totalGain} 层），点击查看明细与禁用`
        : `${item.name}：${tier === 2 ? "Ⅱ阶" : item.active ? "已激活" : "未激活"}，点击查看明细与禁用`;
      return `<button type="button" class="stack-icon-tile ${item.active ? "is-on" : "is-off"} ${isExpanded ? "is-expanded" : ""}"
        data-action="toggle-stack-detail" data-value="${esc(item.bondId)}" data-tier="${tier}"
        aria-expanded="${isExpanded}" title="${esc(tip)}">
        <span class="stack-tile-emblem-wrap">
          ${renderBondIcon(item.bondId, {
            size: 40,
            tier,
            active: item.active,
            progress: ringProgress,
            showRing: true,
            overlayCount: item.stackable ? item.initial : null,
          })}
          ${item.stackable && item.totalGain > 0 ? `<span class="stack-tile-gain">+${item.totalGain}</span>` : ""}
        </span>
        <span class="stack-tile-name">${esc(item.name)}</span>
        <span class="stack-tile-sub">${item.stackable
          ? `预计 ${item.endDisplayStacks}`
          : `${bondStatus(item, countTarget)}`}</span>
      </button>`;
    });

    const inactiveTiles = inactiveRepresented.map(({ bond, harmony, count }) => {
      const ringProgress = Math.min(1, count / Math.max(1, bond.minimum));
      const bonus = harmony ? ` +${harmony}` : "";
      const tip = `${bond.name}：${bond.distinctCount} 人${bonus}（激活门槛 ${bond.minimum} 人），点击查看本局禁用`;
      return `<button type="button" class="stack-icon-tile is-off" data-action="bond-bans" data-value="${esc(bond.id)}" data-tier="0" title="${esc(tip)}">
        <span class="stack-tile-emblem-wrap">
          ${renderBondIcon(bond.id, { size: 40, tier: 0, active: false, progress: ringProgress, showRing: true })}
        </span>
        <span class="stack-tile-name">${esc(bond.name)}</span>
        <span class="stack-tile-sub">${count}/${bond.minimum}</span>
      </button>`;
    });

    const iconRow = activeTiles.length || inactiveTiles.length
      ? `<div class="stack-icon-row" role="group" aria-label="盟约层数与本回合变化">${[...activeTiles, ...inactiveTiles].join("")}</div>`
      : "";

    const moreHtml = moreMatchBonds.length
      ? `<details class="stack-more-bonds"><summary>本局其余盟约 (${moreMatchBonds.length})</summary><div class="stack-more-list">${moreMatchBonds.map(id =>
          `<button type="button" class="btn btn-sm" data-action="bond-bans" data-value="${esc(id)}">${renderBondIcon(id, { size: 20 })}${esc(getBond(id)?.name ?? id)}</button>`).join("")}</div></details>`
      : "";

    const detailPanel = selectedItem
      ? `<div class="stack-detail-drawer">
          <details class="stack-calculation">
            <summary>${selectedItem.active ? "已激活" : "未激活"}${selectedItem.stackable ? ` · 当前 ${selectedItem.initial} 层 · 预计 ${selectedItem.endDisplayStacks} 层` : ""}</summary>
            ${renderStackCard(selectedItem)}
          </details>
          ${live ? `<section class="stack-detail-bans" aria-label="本局禁用干员">${renderBondBans(live, selectedItem.bondId)}</section>` : ""}
        </div>`
      : "";

    const activeCount = stacks.filter(item => item.active).length;
    const totalCount = stacks.length + inactiveRepresented.length;
    const pillText = `${activeCount} 激活 / ${totalCount} 盟约`;
    return liveCard("stacks", "盟约层数与变化", `${iconRow}${moreHtml}${detailPanel}`, `<span class="pill">${pillText}</span>`);
  }

  const otherBadges = [
    ...others.map(item => {
      const { countTarget, tier, ringProgress } = resolveBondTier(sim, item);
      return `<li class="covenant-badge" role="button" tabindex="0" data-action="bond-bans" data-value="${esc(item.bondId)}" data-tier="${tier}">
        ${renderBondIcon(item.bondId, { size: 26, tier, active: item.active, progress: ringProgress, showRing: true })}
        <span class="covenant-label">
          <strong>${esc(item.name)}</strong>
          <span class="covenant-status">${bondStatus(item, countTarget)}</span>
        </span>
      </li>`;
    }),
    ...inactiveRepresented.map(({ bond, count }) => {
      const ringProgress = Math.min(1, count / Math.max(1, bond.minimum));
      return `<li class="covenant-badge" role="button" tabindex="0" data-action="bond-bans" data-value="${esc(bond.id)}" data-tier="0">
        ${renderBondIcon(bond.id, { size: 26, tier: 0, active: false, progress: ringProgress, showRing: true })}
        <span class="covenant-label">
          <strong>${esc(bond.name)}</strong>
          <span class="covenant-status">${count}/${bond.minimum} · 未激活</span>
        </span>
      </li>`;
    }),
  ];
  const otherStrip = otherBadges.length
    ? `<div class="stack-other-wrap">
        <span class="stack-other-label">其他与未激活盟约</span>
        <ul class="covenant-list">${otherBadges.join("")}</ul>
      </div>`
    : "";

  const legend = stackable.length
    ? `<div class="chart-legend stack-legend">
        <span><i class="legend-swatch bar-seg-initial"></i>已有</span>
        <span><i class="legend-swatch bar-seg-battle"></i>战斗</span>
        <span><i class="legend-swatch bar-seg-prep"></i>休整</span>
      </div>`
    : "";

  const totalCount = stacks.length + inactiveRepresented.length;
  const body = totalCount
    ? `${legend}${stackable.length ? `<div class="stack-list">${stackable.map(renderStackCard).join("")}</div>` : ""}${otherStrip}`
    : '<p class="empty-state">当前阵容暂无激活或识别到的盟约</p>';

  return card("盟约层数与变化", body, totalCount ? `<span class="pill">${stacks.filter(item => item.active).length} 激活 / ${totalCount} 盟约</span>` : "");
}

function hasRoundGain(item) {
  if (!item) return false;
  if (item.amount !== undefined) {
    return item.isRangeEstimate ? (item.maxAmount ?? 0) > 0 : (item.amount ?? 0) > 0;
  }
  if (item.crossedThisRound) return true;
  if (item.deltaValue != null && item.deltaValue !== 0) return true;
  return false;
}

function rewardDetail(item) {
  const unit = item.label.includes("人") ? "人" : "层";
  const next = item.toNextTier != null ? `距下一档 ${item.toNextTier} 层`
    : item.crossedThisRound ? "本回合达成" : item.remaining > 0 ? `还差 ${item.remaining} ${unit}` : "";
  const label = item.threshold != null && unit === "层" ? `${item.label} · ${item.threshold} 层` : item.label;
  return `<div class="reward-item">
    <span><small class="muted">${esc(item.bondName)}</small><strong>${esc(label)}</strong></span>
    <span class="reward-reading">${item.amount !== undefined ? "" : `<span class="muted">${esc(item.currentText)} →</span> `}
      <b>${esc(item.endText)}</b>${item.isRangeEstimate ? ' <small class="is-warning">估算</small>' : ""}
      ${item.amount === undefined && item.deltaValue > 0 && /\d/.test(item.deltaText) ? `<small class="reward-delta">${esc(item.deltaText)}</small>` : ""}
    </span>
    ${next || item.reason || item.bondId === "miraShip" && item.label === "免费刷新概率" ? `<small class="reward-note">${esc([
      next, item.reason, item.bondId === "miraShip" && item.label === "免费刷新概率" ? "328 层达 100%" : "",
    ].filter(Boolean).join(" · "))}</small>` : ""}
  </div>`;
}

function compactRewardRow(item) {
  const isEconomy = item.source === "economy";
  const isEquip = item.source === "equipment";
  const unit = item.label.includes("人") ? "人" : "层";
  const label = item.threshold != null && unit === "层" ? `${item.label}·${item.threshold}层` : item.label;
  let valueHtml = "";
  if (item.amount !== undefined) {
    const suffix = isEconomy ? " 资金" : isEquip ? " 件" : "";
    valueHtml = `<b class="reward-val-accent">+${esc(item.endText)}${suffix}</b>${item.isRangeEstimate ? ' <small class="is-warning">估</small>' : ""}`;
  } else if (item.crossedThisRound) {
    valueHtml = `<b class="reward-val-accent">本回合达成</b>`;
  } else {
    const delta = item.deltaValue > 0 && /\d/.test(item.deltaText) ? ` <small class="reward-inline-delta">(${esc(item.deltaText)})</small>` : "";
    valueHtml = `<span class="muted">${esc(item.currentText)}→</span><b>${esc(item.endText)}</b>${delta}`;
  }
  const subNote = item.toNextTier != null ? `距下档 ${item.toNextTier} 层`
    : item.reason ? item.reason : "";
  return `<div class="reward-flat-item ${isEconomy ? "is-economy" : ""}">
    <span class="reward-flat-left">
      <span class="reward-bond-tag">${esc(item.bondName)}</span>
      <span class="reward-flat-label">${esc(label)}</span>
      ${subNote ? `<small class="reward-flat-note">${esc(subNote)}</small>` : ""}
    </span>
    <span class="reward-flat-reading">${valueHtml}</span>
  </div>`;
}

export function renderRewards(rewards, { all = false, compact = false, sim = null, live = null, collapsible = false } = {}) {
  if (compact && !all) {
    const bondOrder = new Map(sim ? getSortedStacks(sim, live).map((item, idx) => [item.bondId, idx]) : []);
    const sourceRank = { economy: 0, equipment: 1, combatStats: 2, milestones: 3 };
    const flatItems = [
      ...rewards.cards.economy,
      ...rewards.cards.equipment,
      ...rewards.cards.combatStats,
      ...rewards.cards.milestones,
    ]
      .filter(hasRoundGain)
      .sort((a, b) => {
        const ecoDiff = Number(b.source === "economy") - Number(a.source === "economy");
        if (ecoDiff !== 0) return ecoDiff;
        const bondDiff = (bondOrder.get(a.bondId) ?? 999) - (bondOrder.get(b.bondId) ?? 999);
        if (bondDiff !== 0) return bondDiff;
        return (sourceRank[a.source] ?? 9) - (sourceRank[b.source] ?? 9);
      });
    const wrap = collapsible ? liveCard.bind(null, "rewards") : card;
    return wrap("本回合收益", flatItems.length
      ? `<div class="reward-flat-list">${flatItems.map(compactRewardRow).join("")}</div>`
      : '<p class="empty-state">本回合暂无新增收益或属性增长</p>',
      `<span class="pill">R${rewards.round} · ${flatItems.length} 项</span>`);
  }

  if (all) {
    const groups = Object.values(rewards.byBond).map(bond => {
      const items = [bond.reward, ...bond.stats, ...bond.milestones].filter(hasRoundGain);
      if (!items.length) return "";
      return `<details class="reward-group" data-details="reward-${bond.bondId}" open>
        <summary>${esc(bond.name)} <small class="muted">${bond.initial} → ${bond.endDisplayStacks} 层 · ${items.length} 项增长</small></summary>
        ${items.map(rewardDetail).join("")}
      </details>`;
    }).filter(Boolean);
    return card("本回合收益", groups.length
      ? `<div class="reward-grid">${groups.join("")}</div>`
      : '<p class="empty-state">本回合暂无新增收益或属性增长</p>',
      '<span class="pill">R' + rewards.round + '</span>');
  }

  const miracleChance = item => item.bondId === "miraShip" && item.label === "免费刷新概率";
  const groups = Object.entries(rewardGroups).map(([key, label]) => {
    const rawItems = key === "milestones"
      ? [...rewards.cards.combatStats.filter(miracleChance), ...rewards.cards[key]]
      : key === "combatStats"
        ? rewards.cards[key].filter(item => !miracleChance(item))
        : rewards.cards[key];
    const items = rawItems.filter(hasRoundGain);
    if (!items.length) return "";
    const openByDefault = !compact || ["economy", "equipment"].includes(key);
    return `<details class="reward-group" data-details="reward-${key}" ${openByDefault ? "open" : ""}>
      <summary>${label}<small class="muted">${items.length} 项</small></summary>
      ${items.map(rewardDetail).join("")}
    </details>`;
  }).filter(Boolean);

  return card("本回合收益", groups.length
    ? `<div class="reward-grid ${compact ? "compact-rewards" : ""}">${groups.join("")}</div>`
    : '<p class="empty-state">本回合暂无新增收益或属性增长</p>',
    '<span class="pill">R' + rewards.round + '</span>');
}

export function renderOptimizer(sim, { target, diff, running, compact }) {
  const targets = rankTargets(sim);
  const targetName = targets.find(item => item.bondId === target)?.name ?? "";
  const board = diff && renderBoard(diff.state, {
    sim: diff.sim, compact, changed: diff.units,
  });
  let body = '<p class="empty-state">激活可叠层盟约后可寻优</p>';
  if (targetName) {
    const switches = targets.map(item => `<button type="button" class="bond-pill ${target === item.bondId ? "is-selected" : ""}"
      data-action="optimize-target" data-value="${item.bondId}" aria-pressed="${target === item.bondId}">
      ${renderBondIcon(item.bondId, { size: 18, active: target === item.bondId })}
      <span>${esc(item.name)}</span>
    </button>`).join("");
    const stratTargetName = diff?.sim?.strategy?.stackMeta?.needsTarget
      ? (getOperator(diff.state.units.find(unit => unit.uid === diff.state.strategyTargetUid)?.opId)?.name ?? "")
      : "";
    body = `<div class="opt-head-row">
        <div class="bond-pills-row" aria-label="寻优目标">${switches}</div>
        ${diff ? `<div class="optimization-score ${compact ? "is-inline" : ""}">
          <span class="opt-score-nums"><strong>${diff.optimal.totalGain >= 0 ? "+" : ""}${diff.optimal.totalGain}</strong> 层</span>
          ${stratTargetName ? `<span class="pill" title="建议策略目标">策:${esc(stratTargetName)}</span>` : ""}
        </div>` : ""}
      </div>
      ${running ? '<p class="empty-state" role="status">正在计算站位与朝向…</p>' : ""}
      ${diff ? board
        : running ? "" : '<p class="empty-state">点击一键寻优生成站位。</p>'}
    `;
  }
  const actions = [
    targetName ? button("optimize-live", running ? "寻优中…" : "一键寻优", {
      kind: "btn-soft", attrs: running ? "disabled" : "",
    }) : "",
  ].filter(Boolean).join("");
  return compact ? liveCard("optimizer", "最优站位", body, actions, "is-board-card") : card("最优站位", body, actions);
}

export function renderStandby(capture) {
  const detected = Boolean(capture?.connected);
  return card(detected ? "已连接《明日方舟》" : "等待接入游戏",
    detected
      ? `<p class="card-subtitle">已连接「${esc(capture.windowTitle ?? "明日方舟")}」，可识别开局 BAN 位、局内信息页或战场。休整期点击「识别」填入阵容。</p>
         <div class="actions standby-actions">
           ${button("match-info", "本局禁用")}
           ${button("recognize", "立即识别", { kind: "btn-primary" })}
           ${button("open-static", "打开叠层沙盒")}
         </div>`
      : `<p class="card-subtitle">先在「本局 BAN 位」页面识别地图和本局盟约，再回到战场识别站位。</p>
         <div class="actions standby-actions">
           ${button("match-info", "本局禁用")}
           ${button("open-static", "打开叠层沙盒", { kind: "btn-primary" })}
           ${button("pick-window", "手动选择游戏窗口")}
         </div>`,
    "", "standby-card");
}

export function renderLiveActions() {
  return `<div class="live-actions">${button("save-live", "保存当前阵容", { kind:"btn-soft" })}</div>`;
}

export function renderSidebar(model, dps = "") {
  if (!model.live.connected) return `<main class="sidebar-content">${renderStandby(model.capture)}</main>`;
  return `<main class="sidebar-content">
    ${renderStacks(model.sim, model.live, true, model.expandedStackBond)}
    ${renderRewards(model.rewards, { compact: true, collapsible: true, sim: model.sim, live: model.live })}
    ${liveCard("board", "阵容识别结果", renderBoard(model.board, { sim: model.sim, editable: true, compact: true, selected: model.liveSelected }),
      `<span class="pill">${model.board.units.filter(unit => unit.zone === "board").length} 上阵</span>${button("save-live","保存阵容",{kind:"btn-soft"})}`, "is-board-card")}
    ${renderOptimizer(model.sim, { target: model.target, diff: model.diff, running: model.running, compact: true })}
    ${model.live.warnings?.length ? `<p class="is-warning warning-banner">${esc(model.live.warnings.join(" · "))}</p>` : ""}
  </main>`;
}
