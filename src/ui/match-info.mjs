import { excludedByBonds } from "./sandbox/bond-filter.mjs";

export function inferredBanIds(match = {}) {
  if (match.status === "complete" || !match.incompleteBonds?.length) return [];
  const banned = new Set(match.incompleteBonds);
  const rejected = new Set(match.rejectedIds ?? []);
  return Object.entries(DB_OPERATORS).filter(([id, op]) =>
    !rejected.has(id) && excludedByBonds(op.bonds.normal, banned)).map(([id]) => id);
}

export function liveBanIds(match = {}) {
  const confirmed = (match.slots ?? []).filter(s => s.opId && !s.suggested).map(s => s.opId);
  return [...new Set([...confirmed, ...inferredBanIds(match)])];
}

import { GAME_DATA } from "./vendor/arkwei-core/data.mjs";
import { getBond, getOperator } from "./vendor/arkwei-core/engine.mjs";
import { escapeHtml as esc } from "./live-logic.mjs";
import { button } from "./sidebar.mjs";

export function renderMatchInfo({ match = {}, matchId = "" }) {
  const { slots = [], status = "unread", coreBonds = [], extraBonds = [] } = match;
  const bonds = [...new Set([...coreBonds, ...extraBonds])];
  const confirmed = new Set(slots.filter(s => s.opId && !s.suggested).map(s => s.opId));
  const pending = slots.filter(s => !s.opId || s.suggested).length;
  const complete = status === "complete" && !pending;
  const inferred = inferredBanIds(match).filter(id => !confirmed.has(id));
  const summary = inferred.length ? `盟约筛除 ${inferred.length} 人 · 已确认 ${confirmed.size} 人` : status === "unread" && !slots.length ? "尚未识别本局禁用"
    : "已确认 " + confirmed.size + " 人 · " + (complete ? "已读完整" : pending + " 格待确认，列表尚未读完");
  return `<div data-match-id="${esc(matchId)}">
    <strong>${summary}</strong>
    ${bonds.length ? `<details><summary>本局盟约 · ${bonds.length}</summary>${bonds.map(id => esc(getBond(id)?.name ?? id)).join("、")}</details>` : ""}
    ${match.incompleteBonds?.length ? `<p>阵容不完整 · ${match.incompleteBonds.map(id => esc(getBond(id)?.name ?? id)).join("、")}</p>` : ""}
    ${inferred.length ? `<details><summary>按盟约筛除 · ${inferred.length}</summary><div class="ban-grid">${inferred.map(id=>getOperator(id)).filter(Boolean).map(op=>renderOpTile(op,{banned:true})).join("")}</div></details>` : ""}
    ${confirmed.size ? `<p>已禁用 · ${[...confirmed].map(id => esc(getOperator(id)?.name ?? id)).join("、")}</p>` : ""}
    ${pending ? `<p>待确认 · ${slots.filter(s => s.suggested || !s.opId).map(s => s.suggested ? esc(getOperator(s.opId)?.name ?? s.opId) + "（推测）" : "？").join("、")}</p>` : ""}
    <label>禁用位 <select id="ban-slot">
      <option value="-1">新增禁用位</option>
      ${slots.map((s, i) => `<option value="${i}">${i + 1} · ${esc(getOperator(s.opId)?.name ?? s.opId ?? "待确认")}${s.suggested ? "（推测）" : s.manual ? "（手动）" : ""}</option>`).join("")}
    </select></label>
    <label>更正为 <select id="ban-op"><option value="">？ 待确认</option>
      ${GAME_DATA.operators.map(op => `<option value="${esc(op.id)}">${esc(op.name)}</option>`).join("")}
    </select></label>
    <div class="actions standby-actions">
      ${button("save-ban", "保存禁用位", { kind: "btn-primary" })}
      ${slots.length ? button("remove-ban","撤销选中位") : ""}
      ${button("ban-status", complete ? "改为未读完" : "确认已读完整", { attrs: pending ? "disabled" : "" })}
      ${button("supplement-image","截图补录")}
      ${button("new-match", "新对局")}
    </div></div>`;
}

import { DB_BONDS_EXTRA, DB_META, DB_OPERATORS, RANGE_SHAPES } from "./sandbox/dbData.mjs";
import { computeRegulationStats, OP_STATS } from "./sandbox/opStats.mjs";
import { operatorAvatar } from "./live-logic.mjs";
import { renderBondIcon } from "./bond-icon.mjs?v=2";

const TIER_ROMAN = ["", "Ⅰ", "Ⅱ", "Ⅲ", "Ⅳ", "Ⅴ", "Ⅵ"];
const POSITION_LABELS = { MELEE: "近战位", RANGED: "远程位" };
const SOURCE_LABELS = { preset: "固定预设", slot: "编队槽位", diy: "自选干员", special: "特殊干员" };
const STAT_ITEMS = [
  ["hp", "生命"], ["atk", "攻击"], ["def", "防御"], ["res", "法抗"],
  ["block", "阻挡"], ["interval", "间隔", "秒"], ["cost", "费用"], ["redeploy", "再部署", "秒"],
];
const BAN_MARK_SVG = '<svg viewBox="0 0 16 16" aria-hidden="true"><circle cx="11" cy="5" r="3.1" fill="none" stroke="currentColor" stroke-width="1.35"/><path d="M8.8 7.2 13.2 2.8" stroke="currentColor" stroke-width="1.35"/></svg>';

function renderOpTile(op, { banned = false } = {}) {
  const tier = op.tier ?? 1;
  const roman = TIER_ROMAN[tier] ?? String(tier);
  const tip = `${op.name} · ${roman}阶${banned ? " · 本局已禁用" : ""}（点击查看详情，右键校正禁用）`;
  return `<button type="button" class="op-tile${banned ? " is-banned" : ""}" data-tier="${tier}" data-action="op-detail" data-value="${esc(op.id)}" data-op-id="${esc(op.id)}" title="${esc(tip)}">
    <span class="op-tile-pic">
      <img class="op-tile-av" src="${operatorAvatar(op)}" alt="" loading="lazy" draggable="false">
      <span class="op-tile-tier" aria-label="${tier}阶">${roman}</span>
      ${banned ? `<span class="op-tile-ban" aria-label="禁用">${BAN_MARK_SVG}</span>` : ""}
    </span>
    <span class="op-tile-name">${esc(op.name)}</span>
  </button>`;
}

function renderPendingSlotTile(slot, index) {
  const op = slot.opId ? getOperator(slot.opId) : null;
  const label = op?.name ?? "待确认";
  const tier = op?.tier ?? slot.tier ?? 0;
  const roman = TIER_ROMAN[tier] ?? "";
  const tip = op ? `${op.name}（推测禁用，点击确认）` : "未识别禁用位，点击选择干员";
  return `<button type="button" class="op-tile is-pending" ${tier ? `data-tier="${tier}"` : ""} data-action="edit-slot" data-value="${index}" title="${esc(tip)}">
    <span class="op-tile-pic">
      ${op ? `<img class="op-tile-av" src="${operatorAvatar(op)}" alt="" loading="lazy" draggable="false">` : '<span class="op-tile-q-placeholder" aria-hidden="true">？</span>'}
      ${roman ? `<span class="op-tile-tier" aria-label="${tier}阶">${roman}</span>` : ""}
      <span class="op-tile-q" aria-hidden="true">?</span>
    </span>
    <span class="op-tile-name">${esc(label)}</span>
  </button>`;
}

function renderRangeSvg(rangeKey) {
  const points = RANGE_SHAPES[rangeKey];
  if (!points) return "";
  const minX = Math.min(0, ...points.map(([x]) => x));
  const maxX = Math.max(0, ...points.map(([x]) => x));
  const minY = Math.min(0, ...points.map(([, y]) => y));
  const maxY = Math.max(0, ...points.map(([, y]) => y));
  const size = 14;
  const w = (maxX - minX + 1) * size;
  const h = (maxY - minY + 1) * size;
  const cells = new Set(points.map(([x, y]) => `${x},${y}`));
  const rects = [];
  for (let y = minY; y <= maxY; y++) {
    for (let x = minX; x <= maxX; x++) {
      const kind = !x && !y ? "self" : cells.has(`${x},${y}`) ? "attack" : "empty";
      rects.push(`<rect class="op-range-${kind}" x="${(x - minX) * size + 1}" y="${(y - minY) * size + 1}" width="12" height="12" rx="1.5"/>`);
    }
  }
  return `<svg class="op-range-grid" role="img" aria-label="攻击范围 ${esc(rangeKey)}" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}">${rects.join("")}</svg>`;
}

export function renderOperatorSheet(opId, live, { quality = "elite" } = {}) {
  const coreOp = getOperator(opId);
  const dbOp = DB_OPERATORS[opId];
  if (!coreOp && !dbOp) return '<p class="empty-state">未收录该干员档案</p>';
  const op = { ...coreOp, ...dbOp };
  const statMeta = OP_STATS[opId];
  const tier = op.tier ?? 1;
  const roman = TIER_ROMAN[tier] ?? String(tier);
  const q = quality === "normal" ? "normal" : "elite";
  const slots = live?.match?.slots ?? [];
  const isBanned = slots.some(slot => slot.opId === opId && !slot.suggested);
  const inferred = !isBanned && inferredBanIds(live?.match).includes(opId);
  const bondIds = op.bonds?.[q] ?? coreOp?.states?.[q === "normal" ? "initial" : "elite"]?.bonds ?? [];
  const stats = statMeta ? computeRegulationStats(opId, { quality: q }) : null;
  const tierRule = DB_META.rules?.tiers?.[tier]?.[q];
  const skillRank = tierRule?.skillRank ?? (q === "elite" ? 7 : 4);
  const traits = op.prtsTraits ?? {};
  const sameTrait = traits.normal === traits.elite;

  const bondChips = bondIds.map(bid => {
    const b = DB_BONDS_EXTRA[bid] ?? getBond(bid);
    if (!b) return "";
    return `<button type="button" class="op-sheet-bond" data-action="bond-bans" data-value="${esc(bid)}" title="查看${esc(b.name)}本局禁用">
      ${renderBondIcon(bid, { size: 18, active: true })}<span>${esc(b.name)}</span>
    </button>`;
  }).join("");

  const traitHtml = sameTrait
    ? `<div class="op-sheet-trait"><span class="op-sheet-lv">普通 / 精锐</span><p>${esc(traits.elite ?? "无卫戍特质")}</p></div>`
    : `<div class="op-sheet-trait${q === "normal" ? " is-current" : ""}"><span class="op-sheet-lv">普通</span><p>${esc(traits.normal ?? "无卫戍特质")}</p></div>
       <div class="op-sheet-trait is-elite${q === "elite" ? " is-current" : ""}"><span class="op-sheet-lv is-elite">精锐</span><p>${esc(traits.elite ?? "无卫戍特质")}</p></div>`;

  const statsHtml = stats ? `<section class="op-sheet-section">
    <div class="op-sheet-sec-head">
      <h3>数值面板</h3>
      <span class="muted">精${tierRule?.phase ?? 2} Lv${stats.final.level}</span>
    </div>
    <div class="op-sheet-stats-row">
      <dl class="op-sheet-stats">${STAT_ITEMS.map(([key, label, unit = ""]) =>
        `<div><dt>${label}</dt><dd>${Number(stats.final[key].toFixed(2))}${unit}</dd></div>`).join("")}</dl>
      ${op.range?.[q] ? `<div class="op-sheet-range">${renderRangeSvg(op.range[q])}</div>` : ""}
    </div>
  </section>` : "";

  const talentsHtml = op.talents?.length ? `<section class="op-sheet-section">
    <h3>天赋</h3>
    <ul class="op-sheet-list">${op.talents.map(t => {
      const levels = t.levels.filter(({ condition }) => !/模组|[A-Z]{2,}-/.test(condition));
      const lv = levels.at(-1) ?? t.levels.at(-1);
      return lv ? `<li><strong>${esc(lv.name || t.label)}</strong><small class="muted"> · ${esc(lv.condition)}</small><p>${esc(lv.description)}</p></li>` : "";
    }).join("")}</ul>
  </section>` : "";

  const skillsHtml = op.skills?.length ? `<section class="op-sheet-section">
    <div class="op-sheet-sec-head"><h3>技能</h3><span class="muted">Rank ${skillRank}</span></div>
    <ul class="op-sheet-list">${op.skills.map(s => {
      const r = s.ranks?.[skillRank] ?? Object.values(s.ranks ?? {})[0];
      if (!r) return "";
      const meta = [r.spType ?? s.spType, r.triggerType ?? s.triggerType, `初始 ${r.initSp ?? "—"} / 消耗 ${r.spCost ?? "—"}`, r.duration ? `持续 ${r.duration}s` : ""].filter(Boolean).join(" · ");
      return `<li><strong>${s.index}. ${esc(s.name)}</strong><div class="op-sheet-skill-meta">${esc(meta)}</div><p>${esc(r.description)}</p></li>`;
    }).join("")}</ul>
  </section>` : "";

  const modulesHtml = op.modules?.length ? `<section class="op-sheet-section">
    <h3>可用模组</h3>
    <ul class="op-sheet-list">${op.modules.map(m => `<li><strong>${esc(m.code)} · ${esc(m.name)}</strong>${m.traitUpdate || m.trait ? `<p>${esc(m.traitUpdate || m.trait)}</p>` : ""}</li>`).join("")}</ul>
  </section>` : "";

  return `<div class="op-sheet" data-op-sheet="${esc(opId)}" data-tier="${tier}">
    <div class="op-sheet-hero">
      <div class="op-sheet-pic${isBanned ? " is-banned" : ""}" data-tier="${tier}">
        <img src="${operatorAvatar(op)}" alt="" draggable="false">
        <span class="op-tile-tier">${roman}</span>
        ${isBanned ? `<span class="op-tile-ban" aria-label="禁用">${BAN_MARK_SVG}</span>` : ""}
      </div>
      <div class="op-sheet-meta">
        <div class="op-sheet-name-row">
          <strong>${esc(op.name)}</strong>
          ${statMeta ? `<span class="pill">${statMeta.stars}★</span>` : ""}
          ${op.isChartered ? '<span class="pill">特许</span>' : op.sourceType === "special" ? '<span class="pill">特殊</span>' : ""}
          ${isBanned ? '<span class="op-sheet-ban-tag">本局禁用</span>' : inferred ? '<span class="op-sheet-ban-tag">盟约筛除</span>' : ""}
        </div>
        <div class="op-sheet-sub">${esc([op.profession, op.branch, POSITION_LABELS[statMeta?.position], SOURCE_LABELS[op.sourceType]].filter(Boolean).join(" · "))}</div>
        ${bondChips ? `<div class="op-sheet-bonds">${bondChips}</div>` : ""}
      </div>
    </div>
    <div class="op-sheet-toolbar">
      <div class="op-sheet-seg" role="group" aria-label="干员状态">
        <button type="button" class="${q === "normal" ? "is-active" : ""}" data-sheet-quality="normal" aria-pressed="${q === "normal"}">普通</button>
        <button type="button" class="${q === "elite" ? "is-active" : ""}" data-sheet-quality="elite" aria-pressed="${q === "elite"}">精锐</button>
      </div>
      ${button("edit-ban", isBanned ? "修改禁用位" : "标记本局禁用", { value: opId })}
    </div>
    <section class="op-sheet-section">
      <h3>卫戍特质</h3>
      <div class="op-sheet-traits">${traitHtml}</div>
    </section>
    ${statsHtml}
    ${talentsHtml}
    ${skillsHtml}
    ${modulesHtml}
  </div>`;
}

export function renderBondBans(live, id) {
  const bond = DB_BONDS_EXTRA[id] ?? Object.values(DB_BONDS_EXTRA).find(b => b.id === id);
  const match = live?.match ?? {};
  const members = GAME_DATA.operators
    .filter(op => id === "suntShip" || bond?.operatorIds.includes(op.id))
    .sort((a, b) => (a.tier ?? 0) - (b.tier ?? 0));
  const slots = match.slots ?? [];
  const banned = new Set(slots.filter(s => s.opId && !s.suggested).map(s => s.opId));
  const pending = slots.filter(s => (s.group === id || s.group === "manual" || s.group === "unknown") && (!s.opId || s.suggested));
  const confirmed = members.filter(op => banned.has(op.id));
  const inferred = new Set(inferredBanIds(match));
  const excluded = members.filter(op => !banned.has(op.id) && inferred.has(op.id));
  const remaining = members.filter(op => !banned.has(op.id) && !inferred.has(op.id));
  const complete = match.status === "complete";
  const summary = !complete && match.incompleteBonds?.length
    ? `可选 ${remaining.length} · 盟约筛除 ${excluded.length} · 已确认 ${confirmed.length} 人`
    : !match.status || match.status === "unread" ? "尚未识别本局禁用"
    : complete && !confirmed.length ? "本盟约无人被禁用"
    : "已确认 " + confirmed.length + " 人" + (complete ? " · 已读完整" : " · " + pending.length + " 格待确认，列表尚未读完");
  const grid = (ops, opts) => `<div class="ban-grid">${ops.map(op => renderOpTile(op, opts)).join("")}</div>`;
  return `<p class="ban-summary">${summary}</p>
    ${excluded.length ? `<h3 class="ban-section-head is-banned">按盟约筛除<b>${excluded.length}</b></h3>${grid(excluded, { banned: true })}` : ""}
    ${confirmed.length ? `<h3 class="ban-section-head is-banned">已禁用<b>${confirmed.length}</b></h3>${grid(confirmed, { banned: true })}` : ""}
    ${pending.length ? `<h3 class="ban-section-head is-pending">待确认<b>${pending.length}</b></h3><div class="ban-grid">${pending.map(s => renderPendingSlotTile(s, slots.indexOf(s))).join("")}</div>` : ""}
    <h3 class="ban-section-head">${match.incompleteBonds?.length ? "筛选后可选" : complete ? "未禁用" : "其余成员"}<b>${remaining.length}</b></h3>${grid(remaining)}
    <div class="actions ban-actions">${button("recognize", "补充识别")}${button("match-info", "手动校正")}</div>`;
}
