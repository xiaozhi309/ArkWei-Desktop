import { excludedByBonds } from "./bond-filter.mjs";
import { renderBondIcon } from "../bond-icon.mjs";
import { sandboxAvatar } from "./desktop.mjs";
import { phoneView, phoneButton, phoneRow, setToolUrl } from "./toolShell.mjs";
import { GAME_DATA } from "../vendor/arkwei-core/data.mjs";
import { OP_STATS, CULTIVATE_PRESETS, computeRegulationStats, getMaxModuleLevel } from "./opStats.mjs";
import {
  DB_META, RANGE_SHAPES, DB_OPERATORS, DB_BONDS_EXTRA, DB_EQUIPMENT_META, DB_STRATEGIES_EXTRA,
} from "./dbData.mjs";
import { bindCustomSelects, closeCustomSelect, escapeHtml, renderCustomSelect, renderSearchField, bindToolTopbar } from "./controls.mjs";
import { sendStackDbRequest } from "./config.mjs";

const DB_HALLS = {
  op: "干员陈列室",
  equip: "装备藏品柜",
  bond: "盟约徽章厅",
  strategy: "策略档案廊",
};
const DB_TIERS = ["Ⅰ", "Ⅱ", "Ⅲ", "Ⅳ", "Ⅴ", "Ⅵ"];
const DB_QUALITY = [["normal", "普通"], ["elite", "精锐"]];
const DB_SORT_OPTIONS = {
  op: [
    ["tier-asc", "等阶升序"], ["tier-desc", "等阶降序"], ["atk-desc", "攻击力降序"],
    ["hp-desc", "生命值降序"], ["block-desc", "阻挡数降序"],
  ],
  strategy: [["default", "默认"], ["hp-desc", "目标生命降序"], ["hp-asc", "目标生命升序"]],
};
const DB_MAX_BOND_LAYERS = 999;
const DB_SOURCE_LABELS = { preset: "固定预设", slot: "编队槽位", diy: "自选干员", special: "特殊干员" };
const DB_POSITION_LABELS = { MELEE: "近战位", RANGED: "远程位" };
const DB_BOND_CATEGORIES = { core: "核心盟约", extra: "附加盟约", special: "特殊盟约" };
const DB_STRATEGY_CATEGORIES = { general: "泛用型策略", bond: "盟约相关策略" };
const DB_COMMANDS = { passive: "被动效果", click: "主动点击", drag: "主动拖拽", upgrade: "升级/变换" };
const DB_EQUIPMENT_CATEGORIES = ["常驻装备", "消耗品", "盟约转职信物", "组合装备"];
const DB_EQUIPMENT_TAGS = ["攻击力", "攻击速度", "增伤破防", "生命生存", "技力回转", "经济刷新", "复活再部署"];
const DB_CULTIVATE_LABELS = { e0_1: "精0 Lv1", e1_1: "精1 Lv1", e2_1: "精2 Lv1", e2_60: "精2 Lv60" };
const DB_STAT_LABELS = {
  hp: "生命", atk: "攻击", def: "防御", res: "法抗", block: "阻挡", interval: "攻击间隔",
  cost: "费用", redeploy: "再部署", aspd: "攻击速度",
};
const DB_PRTS_RECORDS = `${DB_META.source}/PRTS盟约记录`;
const DB_PRTS_HALLS = {
  equip: `${DB_PRTS_RECORDS}/装备数据库`,
  bond: `${DB_PRTS_RECORDS}/盟约报告`,
  strategy: `${DB_PRTS_RECORDS}/策略报告`,
};

const dbOperators = GAME_DATA.operators.map((operator) => ({
  ...operator,
  ...DB_OPERATORS[operator.id],
  position: OP_STATS[operator.id].position,
}));
const dbCollections = {
  op: dbOperators,
  equip: Object.values(DB_EQUIPMENT_META),
  bond: Object.values(DB_BONDS_EXTRA),
  strategy: Object.values(DB_STRATEGIES_EXTRA),
};
const dbBannableBonds = dbCollections.bond.filter(({ category }) => category !== "special");
const dbBannableBondIds = new Set(dbBannableBonds.map(({ id }) => id));
const dbOperatorById = new Map(dbOperators.map((operator) => [operator.id, operator]));
const dbEquipmentByVariant = new Map(dbCollections.equip.flatMap((item) =>
  [item.baseId, item.advancedId].filter(Boolean).map((id) => [id, item])));
const dbBondMembers = new Map(dbCollections.bond.map((bond) => [
  bond.id,
  (bond.id === "suntShip" ? dbOperators : bond.operatorIds.map((id) => dbOperatorById.get(id))).filter(Boolean),
]));
const DB_STRATEGY_OPERATOR_VARIANTS = {
  band_amiya: "char_1037_amiya3",
  band_fang: "char_1036_fang2",
  band_jesica: "char_1034_jesca2",
  band_mech: "char_618_acrbot",
};
const dbStrategyOperators = new Map(dbCollections.strategy.map((strategy) => [
  strategy.id,
  dbOperators.filter((operator) => operator.name === strategy.initiator ||
    operator.id === DB_STRATEGY_OPERATOR_VARIANTS[strategy.id]),
]));

export function parseDbHash(hash = "") {
  const match = /^#?(op|equip|bond|strategy)=([^&]+)$/.exec(String(hash));
  if (!match) return null;
  try {
    const id = decodeURIComponent(match[2]);
    return id.trim() ? { type: match[1], id } : null;
  } catch {
    return null;
  }
}

export function formatDbHash(type, id) {
  if (type && typeof type === "object") ({ type, id } = type);
  return Object.prototype.hasOwnProperty.call(DB_HALLS, type) && typeof id === "string" && id.trim()
    ? `#${type}=${encodeURIComponent(id)}`
    : "";
}

function dbNormalizeSearch(value) {
  return String(value ?? "").normalize("NFKC").toLowerCase().trim();
}

function dbNamesForBonds(ids) {
  return ids.map((id) => DB_BONDS_EXTRA[id]?.name);
}

function dbEquipmentCategory(item) {
  if (item.combined) return "组合装备";
  if (item.consumable) return "消耗品";
  if (item.grantsBond || item.copiesEquipmentBonds) return "盟约转职信物";
  return "常驻装备";
}

const dbEquipmentMechanisms = (item) => [
  item.advancedId && "可进阶",
  item.noMerge && "不可合并进阶",
  item.mergeNew && "可合成新装备",
].filter(Boolean);

const dbEquipmentAliases = {
  chess_item_6_05_e_a: ["驱逐装置"],
  chess_item_6_06_e_a: ["侍从系统"],
  chess_item_6_08_e_a: ["动能弩"],
  chess_item_6_10_e_a: ["汲血镰"],
  chess_item_6_12_e_a: ["飞马荣光"],
};

const dbSearchFields = new Map([
  ...dbOperators.map((op) => [op, [
    op.name, op.id, op.charId, op.aliases, op.id === "char_618_acrbot" && "大丑", op.profession, op.branch, op.traitCategory, op.prtsTraits,
    DB_POSITION_LABELS[op.position], DB_SOURCE_LABELS[op.sourceType], op.isChartered && "特许干员",
    dbNamesForBonds([...op.bonds.normal, ...op.bonds.elite]), op.skills, op.talents, op.modules,
  ]]),
  ...dbCollections.equip.map((item) => [item, [
    item.name, item.family, item.advancedId, dbEquipmentAliases[item.family],
    item.baseEffect, item.advancedEffect, item.flavorText, item.remarks, item.tags,
    dbEquipmentCategory(item), dbEquipmentMechanisms(item), DB_BONDS_EXTRA[item.grantsBond]?.name,
  ]]),
  ...dbCollections.bond.map((bond) => [bond, [
    bond.name, bond.id, bond.description, bond.remarks, bond.variantText, DB_BOND_CATEGORIES[bond.category],
  ]]),
  ...dbCollections.strategy.map((strategy) => [strategy, [
    strategy.title, strategy.initiator, strategy.id, strategy.id === "band_mech" && "大丑", strategy.description, strategy.remarks, strategy.variantText,
    strategy.unlockCondition, strategy.commandUnlock, DB_BONDS_EXTRA[strategy.relatedBondId]?.name,
    DB_STRATEGY_CATEGORIES[strategy.category], DB_COMMANDS[strategy.commandType],
  ]]),
].map(([item, fields]) => [item, dbNormalizeSearch(JSON.stringify(fields))]));

function dbSearchMatches(item, words) {
  const fields = dbSearchFields.get(item);
  return words.every((word) => fields.includes(word));
}

function dbSearchWords(query) {
  return dbNormalizeSearch(query).split(/\s+/).filter(Boolean);
}

function dbFilterValues(value) {
  return value == null || value === "" || value === "all" ? [] : [value].flat().map(String);
}

function dbIncludesFilter(value, filter) {
  const selected = dbFilterValues(filter);
  return !selected.length || selected.includes(String(value));
}

function dbAnyFilter(values, filter) {
  const selected = dbFilterValues(filter);
  return !selected.length || selected.some((value) => values.includes(value));
}

export function filterOperators({
  query, tiers, bonds, bannedBonds, professions, positions, sources, charteredOnly = false,
  sort = "tier-asc", quality = "normal",
} = {}) {
  const words = dbSearchWords(query);
  const selectedBonds = dbFilterValues(bonds);
  const banned = new Set(dbFilterValues(bannedBonds).filter((id) => dbBannableBondIds.has(id)));
  const state = quality === "elite" ? "elite" : "normal";
  const operators = dbOperators.filter((op) => {
    const affiliations = op.bonds[state];
    if (excludedByBonds(affiliations, banned)) return false;
    return dbIncludesFilter(op.tier, tiers) && dbIncludesFilter(op.profession, professions) &&
      dbIncludesFilter(op.position, positions) && dbIncludesFilter(op.sourceType, sources) &&
      (!charteredOnly || op.isChartered) && selectedBonds.every((id) => affiliations.includes(id)) &&
      dbSearchMatches(op, words);
  });
  const score = { "atk-desc": "atk", "hp-desc": "hp", "block-desc": "block" }[sort];
  if (score) {
    const values = new Map(operators.map(({ id }) => [id, computeRegulationStats(id, { quality: state }).final[score]]));
    return operators.sort((a, b) => values.get(b.id) - values.get(a.id) || a.tier - b.tier);
  }
  return operators.sort((a, b) => sort === "tier-desc" ? b.tier - a.tier : a.tier - b.tier);
}

export function filterEquipment({ query, tiers, categories, mechanisms, tags } = {}) {
  const words = dbSearchWords(query);
  return dbCollections.equip.filter((item) => (
    dbIncludesFilter(item.tier, tiers) && dbIncludesFilter(dbEquipmentCategory(item), categories) &&
    dbAnyFilter(dbEquipmentMechanisms(item), mechanisms) && dbAnyFilter(item.tags, tags) &&
    dbSearchMatches(item, words)
  ));
}

export function filterBonds({ query, category, stackableOnly = false } = {}) {
  const words = dbSearchWords(query);
  return dbCollections.bond.filter((bond) => (
    dbIncludesFilter(bond.category, category) && (!stackableOnly || bond.stackable) && dbSearchMatches(bond, words)
  ));
}

export function filterStrategies({ query, category, bonds, commands, sort = "default" } = {}) {
  const words = dbSearchWords(query);
  const strategies = dbCollections.strategy.filter((strategy) => (
    dbIncludesFilter(strategy.category, category) && dbIncludesFilter(strategy.relatedBondId, bonds) &&
    dbAnyFilter([strategy.commandType, ...strategy.commands.map(({ type }) => type)], commands) &&
    dbSearchMatches(strategy, words)
  ));
  if (sort === "hp-desc") return strategies.sort((a, b) => b.hp - a.hp);
  if (sort === "hp-asc") return strategies.sort((a, b) => a.hp - b.hp);
  return strategies;
}

// Display descriptors follow the authoritative sandbox parameter order and use the engine's fraction units.
const DB_BOND_METRICS = {
  yanShip: [["攻击力", "+%", 100], ["6 人 · 元素损伤恢复速度", "+%", 100, "ep_break_recover_speed_max"]],
  sargonShip: [
    ["攻速加成持续", " 秒"], ["6 人 · 流沙迟钝", "%", 100],
    ["6 人 · 每 5 秒流沙法伤", " 点", 1, "act3autochess_bond_eff_sargon_power[tile_buff][mag_damage].magic_damage_max"],
    ["6 人 · 技能期间每秒流沙法伤", " 点", 1, "act3autochess_bond_eff_sargon_power[tile_buff][mag_damage_2].magic_damage_max"],
  ],
  victoriaShip: [["携带装备时伤害倍率", "%", 100]],
  kjeragShip: [["对寒冷／冻结敌人的伤害倍率", "%", 100], ["6 人 · 寒风持续", " 秒"]],
  egirShip: [["生命值", "+%", 100]],
  siracusaShip: [["攻速", "+"], ["攻速加成及 6 人隐匿持续", " 秒"], ["6 人 · 触发真实伤害", " 点"]],
  kazimierzShip: [["部署触发的累计攻击力上限", "+%", 100]],
  ursusShip: [
    ["攻击力", "+%", 100], ["生命值", "+%", 100], ["6 人 · 伤害转为生命流失", "%", 100],
    ["6 人 · 每秒阻挡法伤（攻击力倍率）", "%", 100],
  ],
  iberiaShip: [["每层持续法伤（攻击力倍率）", "%", 100]],
  lethaniaShip: [["攻击力", "+%", 100], ["6 人 · 召唤乐部概率", "%", 100]],
  preciShip: [["攻击力", "+%", 100]],
  swiftShip: [["技能结束回复技力概率", "%", 100]],
  skillfulShip: [["攻速", "+"]],
  steadShip: [["生命值", "+%", 100], ["3 人 · 反击法术伤害", " 点"]],
  deputShip: [["防御力", "+%", 100]],
  visiShip: [],
  miraShip: [["免费刷新概率", "%", 100]],
  investShip: [],
  raidShip: [["再部署期间攻击力及生命值", "+%", 100]],
  indomShip: [["倒地重新部署概率", "%", 100]],
  docShip: [["每秒生命回复（攻击力倍率）", "%", 100], ["每秒元素损伤回复（攻击力倍率）", "%", 100], ["3 人 · 庇护", "%", 100]],
  arcaneShip: [["附加法伤（攻击力倍率）", "%", 100], ["3 人 · 法术抗性最大改变量", "", 1, "magic_res_max_min"]],
};

function dbRoundNumber(value) {
  return Number(value.toFixed(6));
}

export function computeBondSandbox(bondId, layers = 0) {
  const bond = Object.prototype.hasOwnProperty.call(DB_BONDS_EXTRA, bondId) ? DB_BONDS_EXTRA[bondId] : null;
  if (!bond?.stackable) return null;
  const requested = Number(layers);
  const count = Number.isFinite(requested) ? Math.min(Number.MAX_SAFE_INTEGER, Math.max(0, Math.trunc(requested))) : 0;
  const { effects, parameters, thresholds } = bond.sandbox;
  const values = Object.assign({}, ...effects.map(({ params }) => params));
  const metrics = [];
  const milestones = [];

  function addMetric(label, raw, unit = "", scale = 1) {
    const value = dbRoundNumber(raw * scale);
    const prefix = unit.startsWith("+") ? "+" : "";
    const text = `${label} ${prefix}${value}${unit.slice(prefix.length)}`;
    metrics.push({ label, value, text });
    return value;
  }

  function milestone(threshold, text) {
    milestones.push({ threshold, reached: count >= threshold, text });
  }

  DB_BOND_METRICS[bondId].forEach(([label, unit, scale, capKey], index) => {
    const { descParamBase, descParamPerStack, descParamMax } = parameters[index];
    const perLayer = values[descParamPerStack];
    const raw = values[descParamBase] + count * perLayer;
    const cap = capKey ? values[capKey] : descParamMax;
    const bounded = cap ? (perLayer < 0 ? Math.max(raw, cap) : Math.min(raw, cap)) : raw;
    addMetric(label, bounded, unit, scale);
  });

  switch (bondId) {
    case "sargonShip":
      addMetric("6 人 · 技能期间流沙迟钝", metrics[1].value * 2, "%");
      break;
    case "victoriaShip":
    case "kjeragShip":
      addMetric(bondId === "victoriaShip" ? "累计维式重锤" : "累计谢拉格不融冰",
        Math.floor(count / values.layer) * values.count, " 件");
      break;
    case "iberiaShip":
      addMetric("6 人 · 每层持续法伤（攻击力倍率）", metrics[0].value * 2, "%");
      break;
    case "swiftShip":
      milestone(values.power_bond_stack_cnt, `所有干员技能结束时有 ${metrics[0].value}% 概率额外回复 ${values.power_sp} 技力`);
      break;
    case "skillfulShip":
      milestone(values.power_bond_stack_cnt, `生效范围升级为周围 8 格 · 攻速 +${metrics[0].value}`);
      addMetric("生效范围", count >= values.power_bond_stack_cnt ? 8 : 4, " 格");
      break;
    case "visiShip":
      addMetric("累计资金奖励", Math.floor(count / values.layer) * values.count);
      addMetric("永久购入折扣", thresholds.filter((level) => count >= level).length * values.discount, " 资金");
      thresholds.forEach((threshold, index) => milestone(threshold, `购买【远见】干员永久减免 ${index + 1} 资金`));
      break;
    case "miraShip": {
      milestone(values.layer, "刷新必定出现至少一名等同于调度中心等级的干员");
      const { descParamBase, descParamPerStack, descParamMax } = parameters[0];
      const fullChance = Math.ceil(dbRoundNumber((descParamMax - values[descParamBase]) / values[descParamPerStack]));
      milestone(fullChance, "免费刷新概率达到 100%");
      break;
    }
    case "investShip": {
      const ranks = effects.map(({ params }) => params);
      addMetric("获得时特质触发次数", ranks.filter(({ layer }) => count >= layer).slice(-1)[0].count, " 次");
      milestone(ranks[1].layer, "获得时特质每次触发 3 次");
      break;
    }
    case "raidShip":
      milestone(values.power_bond_stack_cnt, `所有干员攻速 +${values.power_attack_speed}`);
      break;
  }
  return { id: bondId, layers: count, metrics, milestones };
}

export function renderRangeGridHtml(range) {
  if (!Object.prototype.hasOwnProperty.call(RANGE_SHAPES, range)) return '<p class="db-muted">暂无攻击范围记录</p>';
  const points = RANGE_SHAPES[range];
  const minX = Math.min(0, ...points.map(([x]) => x));
  const maxX = Math.max(0, ...points.map(([x]) => x));
  const minY = Math.min(0, ...points.map(([, y]) => y));
  const maxY = Math.max(0, ...points.map(([, y]) => y));
  const size = 18;
  const width = (maxX - minX + 1) * size;
  const height = (maxY - minY + 1) * size;
  const cells = new Set(points.map(([x, y]) => `${x},${y}`));
  const tiles = [];
  for (let y = minY; y <= maxY; y++) {
    for (let x = minX; x <= maxX; x++) {
      const kind = !x && !y ? "self" : cells.has(`${x},${y}`) ? "attack" : "empty";
      tiles.push(`<rect class="db-range-${kind}" x="${(x - minX) * size + 1}" y="${(y - minY) * size + 1}" width="16" height="16" rx="2"/>`);
    }
  }
  return `<svg class="db-range-grid" role="img" aria-label="攻击范围 ${escapeHtml(range)}，包含干员自身格"
    viewBox="0 0 ${width} ${height}" width="${width}" height="${height}">${tiles.join("")}</svg>`;
}

const DB_FILTERS = { op: filterOperators, equip: filterEquipment, bond: filterBonds, strategy: filterStrategies };

function dbItemId(item) {
  return item.id ?? item.family;
}

function dbItemTitle(type, item) {
  return type === "strategy" ? `【${item.title}】` : item.name;
}

function dbImage(src, fallback, className = "", lazy = true) {
  return `<span class="db-image ${className}" aria-hidden="true">
    <span class="db-image-fallback">${escapeHtml(fallback)}</span>
    ${src ? `<img data-db-image src="${escapeHtml(src)}" alt="" ${lazy ? 'loading="lazy"' : ""} decoding="async" draggable="false" />` : ""}
  </span>`;
}

function dbAvatar(operator, className, lazy) {
  return dbImage(sandboxAvatar(operator.id), operator.name.replace(/^[“【]/, "").slice(0, 2), className, lazy);
}

function dbEmblem(id, className) {
  const size = className === "db-stage-image" ? 56 : className === "db-link-image" ? 24 : 16;
  return renderBondIcon(id, { size, active: true, showRing: true });
}

function dbChip(text, tone = "") {
  return `<span class="db-chip ${tone}">${escapeHtml(text)}</span>`;
}

function dbTier(tier) {
  return `<span class="db-tier" aria-label="${tier} 阶">${DB_TIERS[tier - 1]}</span>`;
}

function dbShowcase(image, labels, tags = "") {
  return `<div class="db-stage">
    <div class="db-stage-labels">${labels}</div>
    ${image}
    ${tags ? `<div class="db-stage-tags">${tags}</div>` : ""}
  </div>`;
}

function dbEntryLink(type, item, inner, className) {
  return `<a class="${className}" href="${formatDbHash(type, dbItemId(item))}" aria-haspopup="dialog" data-db-entry>${inner}</a>`;
}

function dbCard(type, item, { stage, body, tier = "", advanced = false }) {
  const link = dbEntryLink(type, item, escapeHtml(dbItemTitle(type, item)), "db-card-link");
  return `<article class="db-card db-card-${type}${advanced ? " is-advanced" : ""}" ${tier ? `data-tier="${tier}"` : ""}>
    ${stage}
    <div class="db-card-label"><h3>${link}</h3>${body}</div>
  </article>`;
}

function dbOperatorBonds(operator, quality) {
  return `<ul class="db-emblems" aria-label="所属盟约">
    ${operator.bonds[quality].map((id) => `<li title="${escapeHtml(DB_BONDS_EXTRA[id].name)}">
      ${dbEmblem(id, "db-emblem-small")}<span>${escapeHtml(DB_BONDS_EXTRA[id].name)}</span>
    </li>`).join("")}
  </ul>`;
}

function getLiveBannedSet() {
  return new Set(window.parent?.arkWeiSandbox?.bannedOpIds?.() ?? []);
}

function getLiveStrategyId() {
  return window.parent?.arkWeiSandbox?.liveStrategyId?.() ?? null;
}

const DB_EQUIP_SHORT_CAT = {
  "常驻装备": "常驻",
  "消耗品": "消耗品",
  "盟约转职信物": "转职信物",
  "组合装备": "组合",
};

function saBondGlyph(id) {
  const core = DB_BONDS_EXTRA[id]?.category === "core";
  const name = DB_BONDS_EXTRA[id]?.name ?? id;
  return `<span class="sa-bd" title="${escapeHtml(name)}"><span class="sa-bd-glyph${core ? " is-core" : ""}" style="--src:url('./assets/covenants/${id}.webp')"></span></span>`;
}

function dbOperatorCard(operator, { quality, bannedSet, sort }) {
  const banned = bannedSet?.has(operator.id);
  const bondIds = operator.bonds[quality];
  const statKey = { "atk-desc": ["攻", "atk"], "hp-desc": ["血", "hp"], "block-desc": ["阻", "block"] }[sort];
  const statBadge = statKey
    ? `<span class="sa-op-stat">${statKey[0]} ${computeRegulationStats(operator.id, { quality }).final[statKey[1]]}</span>`
    : "";
  const tip = `${operator.name} · ${DB_TIERS[operator.tier - 1]}阶 · ${operator.profession}·${operator.branch}${bondIds.length ? ` · ${dbNamesForBonds(bondIds).join("/")}` : ""}${banned ? " · 本局禁用" : ""}`;
  return `<a class="sa-op-card${banned ? " is-banned" : ""}" href="${formatDbHash("op", operator.id)}" data-tier="${operator.tier}" aria-haspopup="dialog" data-db-entry title="${escapeHtml(tip)}">
    <span class="sa-op-pic">${dbAvatar(operator, "sa-op-img")}</span>
    <span class="sa-tier-badge sa-op-tier" aria-label="${operator.tier}阶">${DB_TIERS[operator.tier - 1]}</span>
    ${statBadge}
    ${banned ? '<span class="sa-op-ban">BANNED</span>' : ""}
    <span class="sa-op-foot">
      <span class="sa-op-bonds">${bondIds.map(saBondGlyph).join("")}</span>
      <span class="sa-op-name">${escapeHtml(operator.name)}</span>
    </span>
  </a>`;
}

function dbEquipmentEffects(item, advanced) {
  const effect = (label, text, selected) => `<div class="db-effect-line" ${selected ? 'data-selected="true"' : ""}>
    <dt>【${label}】</dt><dd>${escapeHtml(text)}</dd>
  </div>`;
  return `<dl class="db-effects${advanced ? " db-equipment-advanced" : ""}">
    ${effect("基础", item.baseEffect, !advanced)}
    ${item.advancedId ? effect("进阶", item.advancedEffect, advanced) : ""}
  </dl>`;
}

function dbFlavor(item) {
  return item.flavorText ? `<blockquote class="db-flavor">${escapeHtml(item.flavorText)}</blockquote>` : "";
}

function dbEquipmentToggle(item, advanced) {
  return item.advancedId ? `<button type="button" class="db-equip-switch" data-db-upgrade="${item.family}"
      aria-pressed="${advanced}" aria-label="${escapeHtml(item.name)}进阶预览">
      <span data-active="${!advanced}">基础</span><span aria-hidden="true">⇄</span><span data-active="${advanced}">进阶</span>
    </button>` : "";
}

function dbEquipmentLabels(item) {
  return dbTier(item.tier) + (item.price != null ? dbChip(`售价 ${item.price}`) : "");
}

function dbEquipmentTags(item) {
  return [
    item.noMerge && dbChip("不可合并"),
    (item.mergeNew || item.combined) && dbChip(item.combined ? "组合装备" : "可合成", "db-chip-gold"),
    item.grantsBond && `<span class="db-chip db-chip-emblem" title="${escapeHtml(DB_BONDS_EXTRA[item.grantsBond].name)}">
      ${dbEmblem(item.grantsBond, "db-emblem-small")}${escapeHtml(DB_BONDS_EXTRA[item.grantsBond].name)}</span>`,
  ].filter(Boolean).join("");
}

function dbEquipmentCard(item, { previews }) {
  const advanced = previews.has(item.family);
  const category = dbEquipmentCategory(item);
  const shortCat = DB_EQUIP_SHORT_CAT[category] ?? category;
  const badge = item.combined
    ? '<span class="sa-eq-tag is-gold">组合</span>'
    : item.grantsBond
      ? `<span class="sa-eq-bond">${saBondGlyph(item.grantsBond)}</span>`
      : item.advancedId
        ? '<span class="sa-eq-tag">可进阶</span>'
        : "";
  const tip = `${item.name} · ${DB_TIERS[item.tier - 1]}阶 · ${category}${item.baseEffect ? ` · ${item.baseEffect}` : ""}`;
  return `<a class="sa-eq-card${advanced ? " is-advanced" : ""}" href="${formatDbHash("equip", item.family)}" data-tier="${item.tier}" aria-haspopup="dialog" data-db-entry title="${escapeHtml(tip)}">
    <span class="sa-tier-badge sa-eq-tier" aria-label="${item.tier}阶">${DB_TIERS[item.tier - 1]}</span>
    ${badge}
    ${dbImage(item.icon, "装", "sa-eq-img")}
    <span class="sa-eq-name">${escapeHtml(item.name)}</span>
    <span class="sa-eq-cat">${escapeHtml(shortCat)}</span>
  </a>`;
}

function dbBondThreshold(bond) {
  const { minimum, sandbox } = bond;
  if (bond.id === "visiShip") return `${minimum} 人 · ${sandbox.thresholds.join(" / ")} 层`;
  if (sandbox.thresholdType === "STACK_COUNT") {
    return `${minimum} 人 / ${sandbox.thresholds.slice(-1)[0]} 层`;
  }
  const thresholds = sandbox.thresholds.filter((level) => level > 0);
  return `${(thresholds.length ? thresholds : [minimum]).join(" / ")} 人`;
}

function dbBondCard(bond, { bannedSet }) {
  const members = dbBondMembers.get(bond.id);
  const hasBanned = bannedSet?.size && members.some((op) => bannedSet.has(op.id));
  const tip = `${bond.name} · ${DB_BOND_CATEGORIES[bond.category]} · ${dbBondThreshold(bond)} · ${members.length} 名干员`;
  return `<a class="sa-bond-card${hasBanned ? " has-banned" : ""}" href="${formatDbHash("bond", bond.id)}" aria-haspopup="dialog" data-db-entry title="${escapeHtml(tip)}">
    ${renderBondIcon(bond.id, { size: 38, active: true, showRing: true })}
    <span class="sa-bond-name">${escapeHtml(bond.name)}</span>
    <span class="sa-bond-meta">${escapeHtml(dbBondThreshold(bond))}</span>
    <span class="sa-bond-sub">${members.length} 人${bond.stackable ? " · 可叠" : ""}${hasBanned ? ' <em class="sa-bond-ban">有禁</em>' : ""}</span>
  </a>`;
}

function dbCommandBadges(strategy) {
  const labels = new Set([strategy.commandType, ...strategy.commands.map(({ type }) => type)]);
  return [...labels].map((type) => dbChip(DB_COMMANDS[type])).join("");
}

function dbStrategyCard(strategy, { liveStrategyId }) {
  const isCurrent = liveStrategyId && strategy.id === liveStrategyId;
  const tip = `【${strategy.title}】${strategy.initiator} · HP ${strategy.hp} · ${strategy.description}`;
  return `<a class="sa-strat-card${isCurrent ? " is-current" : ""}" href="${formatDbHash("strategy", strategy.id)}" aria-haspopup="dialog" data-db-entry title="${escapeHtml(tip)}">
    <span class="sa-strat-pic">
      ${dbImage(strategy.portrait, strategy.initiator.slice(0, 2), "sa-strat-img")}
      ${isCurrent ? '<span class="sa-strat-now">本局</span>' : ""}
      ${strategy.relatedBondId ? `<span class="sa-strat-cov">${saBondGlyph(strategy.relatedBondId)}</span>` : ""}
    </span>
    <span class="sa-strat-name">${escapeHtml(strategy.title)}</span>
    <span class="sa-strat-sub">${escapeHtml(strategy.initiator)}</span>
  </a>`;
}

function renderSaGallery(hall, items, state) {
  const tierHeader = (tier, count) => `<div class="sa-ghead" data-tier="${tier}">
    <span class="sa-tier-badge">${DB_TIERS[tier - 1]}</span>
    <span class="sa-ghead-label">Tier ${DB_TIERS[tier - 1]}</span>
    <i></i>
    <em>${count}</em>
  </div>`;
  const catHeader = (label, count) => `<div class="sa-gh"><i></i><span>${escapeHtml(label)}</span><i></i><em>${count}</em></div>`;

  if (hall === "op") {
    const sort = state.sort || "tier-asc";
    if (sort === "tier-asc" || sort === "tier-desc") {
      const order = sort === "tier-desc" ? [6, 5, 4, 3, 2, 1] : [1, 2, 3, 4, 5, 6];
      return order.map((t) => {
        const group = items.filter((op) => op.tier === t);
        return group.length ? `${tierHeader(t, group.length)}<div class="sa-grid sa-op-grid">${group.map((op) => dbOperatorCard(op, state)).join("")}</div>` : "";
      }).join("");
    }
    return `<div class="sa-grid sa-op-grid">${items.map((op) => dbOperatorCard(op, state)).join("")}</div>`;
  }
  if (hall === "equip") {
    return [1, 2, 3, 4, 5, 6].map((t) => {
      const group = items.filter((item) => item.tier === t);
      return group.length ? `${tierHeader(t, group.length)}<div class="sa-grid sa-eq-grid">${group.map((item) => dbEquipmentCard(item, state)).join("")}</div>` : "";
    }).join("");
  }
  if (hall === "bond") {
    return Object.entries(DB_BOND_CATEGORIES).map(([cat, label]) => {
      const group = items.filter((bond) => bond.category === cat);
      return group.length ? `${catHeader(label, group.length)}<div class="sa-grid sa-bond-grid">${group.map((bond) => dbBondCard(bond, state)).join("")}</div>` : "";
    }).join("");
  }
  if (hall === "strategy") {
    return Object.entries(DB_STRATEGY_CATEGORIES).map(([cat, label]) => {
      const group = items.filter((strategy) => strategy.category === cat);
      return group.length ? `${catHeader(label, group.length)}<div class="sa-grid sa-strat-grid">${group.map((strategy) => dbStrategyCard(strategy, state)).join("")}</div>` : "";
    }).join("");
  }
  return items.map((item) => DB_CARDS[hall](item, state)).join("");
}

const DB_CARDS = { op: dbOperatorCard, equip: dbEquipmentCard, bond: dbBondCard, strategy: dbStrategyCard };

function dbToggleButton(field, value, label, active, image = "") {
  return `<button type="button" class="filter-tab db-filter-chip${active ? " is-active" : ""}" data-db-filter="${field}" data-value="${escapeHtml(value)}"
    aria-pressed="${active}">${image}${escapeHtml(label)}</button>`;
}

function dbFilterRow(label, controls) {
  return `<div class="db-filter-row" role="group" aria-label="${label}">
    <span class="db-filter-label" aria-hidden="true">${label}</span>
    <div class="db-filter-options">${controls}</div>
  </div>`;
}

function dbDetailSelect(field, value, options, label, disabled = false) {
  return renderCustomSelect(`db-detail-${field}`, label, value,
    options.map(([id, text]) => [String(id), text]), { change: field, disabled });
}

function dbSegments(field, value, options, label, detail = false) {
  const name = detail ? "detail-button" : "segment";
  return `<div class="segmented db-segmented" role="group" aria-label="${label}">
    ${options.map(([id, text, count]) => `<button type="button" data-db-${name}="${field}" data-value="${id}"
      class="${String(id) === String(value) ? "is-active" : ""}"
      aria-pressed="${String(id) === String(value)}">${field === "quality" && id === "elite"
        ? '<img class="db-elite-icon" src="./assets/covenants/suntShip.webp" alt="">' : ""}${escapeHtml(text)}${count == null
        ? "" : `<span class="db-segment-count">（${count}）</span>`}</button>`).join("")}
  </div>`;
}

function dbFlag(field, label, value) {
  return `<label class="db-check"><input type="checkbox" data-db-flag="${field}" ${value ? "checked" : ""} />${label}</label>`;
}

function dbRenderFilters(hall, filters, quality) {
  const all = ["", "全部"];
  const list = (field, options, reset = all) => [reset, ...options].map(([value, label, image]) => {
    const selected = filters[field] ?? [];
    const active = value === "" ? !selected.length : selected.includes(String(value));
    return dbToggleButton(field, value, label, active, image);
  }).join("");
  const labels = (items) => items.map((name) => [name, name]);
  const bondOptions = (bonds) => bonds.map(({ id, name }) => [id, name, dbEmblem(id, "db-emblem-small")]);
  const tierRow = () => dbFilterRow("等阶", list("tiers", DB_TIERS.map((tier, index) => [index + 1, tier])));
  const numbered = (entries, items) => Object.entries(entries).map(([value, label]) =>
    [value, label, items.filter((item) => item.category === value).length]);

  switch (hall) {
    case "op":
      return dbFilterRow("卡片状态", dbSegments("quality", quality, DB_QUALITY, "卡片预览状态")) +
        tierRow() +
        dbFilterRow("盟约交集", list("bonds", bondOptions(dbCollections.bond))) +
        dbFilterRow("Ban 盟约", list("bannedBonds", bondOptions(dbBannableBonds), ["", "无禁用"])) +
        dbFilterRow("职业", list("professions", labels(["先锋", "近卫", "重装", "狙击", "术师", "医疗", "辅助", "特种"]))) +
        dbFilterRow("部署位", list("positions", Object.entries(DB_POSITION_LABELS))) +
        dbFilterRow("阵容来源", list("sources", Object.entries(DB_SOURCE_LABELS)) +
          dbFlag("charteredOnly", "仅看特许干员", filters.charteredOnly));
    case "equip":
      return tierRow() +
        dbFilterRow("藏品类别", list("categories", labels(DB_EQUIPMENT_CATEGORIES))) +
        dbFilterRow("强化机制", list("mechanisms", labels(["可进阶", "不可合并进阶", "可合成新装备"]))) +
        dbFilterRow("功能词条", list("tags", labels(DB_EQUIPMENT_TAGS)));
    case "bond":
      return dbFilterRow("盟约分类", dbSegments("category", filters.category || "",
        [all, ...numbered(DB_BOND_CATEGORIES, dbCollections.bond)], "盟约分类"));
    case "strategy":
      return dbFilterRow("阵营归属", dbSegments("category", filters.category || "",
        [all, ...numbered(DB_STRATEGY_CATEGORIES, dbCollections.strategy)], "阵营归属")) +
        (filters.category === "bond" ? dbFilterRow("关联盟约",
          list("bonds", bondOptions(dbCollections.bond.filter((item) => item.category === "core")))) : "") +
        dbFilterRow("指令形态", list("commands", Object.entries(DB_COMMANDS)));
  }
}

function dbResultCount(type, results) {
  return type === "equip"
    ? results.reduce((sum, item) => sum + (item.advancedId ? 2 : 1), 0)
    : results.length;
}

function dbPanel(title, body, actions = "") {
  return `<section class="db-panel"><header class="db-panel-heading"><h3>${title}</h3>${actions}</header>${body}</section>`;
}

function dbText(content, className = "") {
  return `<p class="db-prose ${className}">${escapeHtml(content)}</p>`;
}

function dbRemarks(remarks) {
  return remarks.length ? dbPanel("PRTS 机制注记",
    `<ul class="db-remarks">${remarks.map((remark) => `<li>${escapeHtml(remark)}</li>`).join("")}</ul>`) : "";
}

function dbDetailStage(image, labels, caption, tier = "") {
  return `<div class="db-detail-stage" ${tier ? `data-tier="${tier}"` : ""}>
    ${dbShowcase(image, labels)}
    <p class="db-stage-caption">${escapeHtml(caption)}</p>
  </div>`;
}

function dbStatsPanel(operator, settings) {
  const stats = computeRegulationStats(operator.id, settings);
  const hasSpeedBonus = stats.pot.aspd || stats.mod.aspd;
  const sign = (value) => `${value > 0 ? "+" : ""}${value}`;
  const cells = Object.entries(DB_STAT_LABELS).filter(([key]) => key !== "aspd" || hasSpeedBonus)
    .map(([key, label]) => {
      const unit = ["interval", "redeploy"].includes(key) ? " 秒" : "";
      const base = `基础 ${dbRoundNumber(stats.bare[key])}`;
      const changes = [
        stats.pot[key] && `潜能 ${sign(stats.pot[key])}`,
        stats.mod[key] && `模组 ${sign(stats.mod[key])}`,
        stats.cultivate[key] !== undefined && stats.cultivate[key] !== 1 && `练度 ×${stats.cultivate[key]}`,
      ].filter(Boolean);
      return `<div class="db-stat"><dt>${label}</dt><dd>${dbRoundNumber(stats.final[key])}${unit}</dd>
        <small>${base}${changes.map((change) => `<span>${change}</span>`).join("")}</small></div>`;
    }).join("");
  const { phase } = DB_META.rules.tiers[operator.tier][settings.quality];
  return `<p class="db-stat-level">精${phase} Lv${stats.final.level} · 信赖 0%</p><dl class="db-stats">${cells}</dl>`;
}

function dbDetailField(label, control) {
  return `<div class="db-detail-field"><span>${label}</span>${control}</div>`;
}

function dbModuleLevels(operator, settings) {
  const limit = settings.moduleCode ? getMaxModuleLevel(operator.tier, settings.quality) : 0;
  return Array.from({ length: limit + 1 }, (_, level) => [level, level ? `${level} 级` : "0 级"]);
}

function dbOperatorControls(operator, settings) {
  const isNormal = settings.quality !== "elite";
  return `<div class="db-detail-controls">
    ${dbSegments("quality", settings.quality, DB_QUALITY, "干员状态", true)}
    <div class="db-detail-fields">
      ${dbDetailField("自持有练度", dbDetailSelect("cultivate", settings.cultivate,
        Object.keys(CULTIVATE_PRESETS).map((key) => [key, DB_CULTIVATE_LABELS[key]]), "自持有练度"))}
      ${dbDetailField("潜能", dbDetailSelect("potential", settings.potential,
        Array.from({ length: 6 }, (_, i) => [i + 1, `${i + 1} 潜`]), "潜能"))}
      ${dbDetailField("模组", dbDetailSelect("moduleCode", settings.moduleCode ?? "",
        [["", "未装配"], ...operator.modules.map(({ code, name }) => [code, `${code} · ${name}`])],
        "模组", isNormal || !operator.modules.length))}
      ${dbDetailField("模组等级", dbDetailSelect("moduleLevel", settings.moduleLevel,
        dbModuleLevels(operator, settings), "模组等级", isNormal || !settings.moduleCode))}
    </div>
  </div>`;
}

function dbRangeSection(operator, quality) {
  return `<div class="db-range">
    ${renderRangeGridHtml(operator.range[quality])}
    <div class="db-range-key"><span>自身</span><span>攻击格</span></div>
  </div>`;
}

function dbOperatorTraits(operator, quality) {
  return `<div class="db-trait-compare">${DB_QUALITY.map(([value, label]) =>
    `<div class="db-rule" data-current="${quality === value}">
      <h4>${label}</h4>
      ${dbText(operator.prtsTraits[value] ?? "无卫戍特质")}
    </div>`).join("")}</div>`;
}

function dbOperatorTalents(operator) {
  if (!operator.talents.length) return dbText("暂无天赋记录", "db-muted");
  return `<ul class="db-dossier-list">${operator.talents.map((talent) => {
    const levels = talent.levels.filter(({ condition }) => !/模组|[A-Z]{2,}-/.test(condition));
    return `<li>
      <h4>${escapeHtml(levels[0]?.name || talent.levels[0]?.name || talent.label)}</h4>
      ${levels.map((level) => `<div class="db-talent-level">
        ${dbChip(level.condition)}${dbText(level.description)}
        ${level.potential ? dbText(`潜能${talent.potentialRank ? ` ${talent.potentialRank}` : "强化"} · ${level.potential.description}`, "db-bonus") : ""}
      </div>`).join("")}
      ${talent.remarks.map((remark) => dbText(`※ ${remark}`, "db-muted")).join("")}
    </li>`;
  }).join("")}</ul>`;
}

function dbOperatorSkills(operator, rank) {
  if (!operator.skills.length) return dbText("暂无技能记录", "db-muted");
  return `<ul class="db-dossier-list">${operator.skills.map((skill) => {
    const stats = skill.ranks[rank];
    return `<li>
      <h4>${skill.index}. ${escapeHtml(skill.name)}</h4>
      <div class="db-card-badges">
        ${[stats.spType ?? skill.spType, stats.triggerType ?? skill.triggerType,
          `初始 ${stats.initSp ?? "—"} / 消耗 ${stats.spCost ?? "—"}`,
          stats.duration ? `持续 ${stats.duration} 秒` : "持续 —",
        ].filter(Boolean).map((value) => dbChip(value)).join("")}
      </div>
      ${dbText(stats.description)}
    </li>`;
  }).join("")}</ul>`;
}

function dbOperatorModules(operator) {
  if (!operator.modules.length) return dbText("暂无专属模组", "db-muted");
  return `<ul class="db-dossier-list">${operator.modules.map((module) => `<li>
    <h4>${dbChip(module.code)} ${escapeHtml(module.name)}</h4>
    <ul class="db-module-stages">${[1, 2, 3].map((stage) => {
      const increments = Object.entries(module[`stage${stage}`]).filter(([, value]) => value)
        .map(([key, value]) => `${DB_STAT_LABELS[key] ?? key} ${value > 0 ? "+" : ""}${value}`);
      return `<li><strong>${stage} 级</strong> ${escapeHtml(increments.join(" · ") || "无白值变化")}</li>`;
    }).join("")}</ul>
    ${module.traitUpdate || module.trait ? dbText(`特性 · ${module.traitUpdate || module.trait}`) : ""}
    ${module.talentUpdates.map(({ stage, description, potential }) =>
      dbText(`${stage} 级 · ${description}`) + (potential ? dbText(`潜能强化 · ${potential}`, "db-bonus") : "")).join("")}
  </li>`).join("")}</ul>`;
}

function dbOperatorDetail(operator, settings) {
  const stars = OP_STATS[operator.id].stars;
  return `<div class="db-detail-column">
    ${dbDetailStage(dbAvatar(operator, "db-stage-image", false), dbTier(operator.tier) + dbChip(`${stars}★`),
      `${operator.profession} · ${operator.branch} · ${DB_POSITION_LABELS[operator.position]}`, operator.tier)}
    ${dbPanel("攻击范围", `<div id="db-detail-range">${dbRangeSection(operator, settings.quality)}</div>`)}
    ${dbPanel("数值面板", dbOperatorControls(operator, settings) +
      `<div id="db-detail-stats" aria-live="polite">${dbStatsPanel(operator, settings)}</div>`)}
  </div>
  <div class="db-detail-column">
    ${dbPanel("卫戍特质", `<p class="db-muted">${escapeHtml(DB_SOURCE_LABELS[operator.sourceType])}${operator.isChartered ? " · 特许干员" : ""}</p>
      <div id="db-detail-emblems">${dbOperatorBonds(operator, settings.quality)}</div>
      <div id="db-detail-traits">${dbOperatorTraits(operator, settings.quality)}</div>`,
      operator.traitCategory ? dbChip(operator.traitCategory) : "")}
    ${dbPanel("天赋", dbOperatorTalents(operator))}
    ${dbPanel("技能", `<div id="db-detail-skills">${dbOperatorSkills(operator, settings.rank)}</div>`,
      dbSegments("rank", settings.rank, [[4, "Rank 4"], [7, "Rank 7"]], "技能等级", true))}
    ${dbPanel("可用模组", dbOperatorModules(operator))}
  </div>`;
}

function dbRelatedLink(type, item, annotation = "") {
  const image = type === "op" ? dbAvatar(item, "db-link-image") :
    type === "bond" ? dbEmblem(item.id, "db-link-image") :
      type === "equip" ? dbImage(item.icon, "装", "db-link-image") :
        dbImage(item.portrait, item.initiator.slice(0, 2), "db-link-image");
  return dbEntryLink(type, item, `${image}<span><strong>${escapeHtml(dbItemTitle(type, item))}</strong>
    ${annotation ? `<small>${escapeHtml(annotation)}</small>` : ""}</span>`, "db-related-link");
}

function dbRelatedPanel(title, links) {
  return links.length ? dbPanel(title, `<div class="db-related-grid">${links.join("")}</div>`) : "";
}

function dbRecipe(item) {
  const products = item.recipe ? [item] : item.combinesInto.map((id) => DB_EQUIPMENT_META[id]);
  if (!products.length) return "";
  return dbPanel("合成图谱", products.map((product) => {
    const [first, second] = product.recipe.map((id) => DB_EQUIPMENT_META[id]);
    return `<div class="db-recipe">
      ${dbRelatedLink("equip", first, "配件 A")}
      <span class="db-recipe-symbol" aria-label="加">＋</span>
      ${dbRelatedLink("equip", second, "配件 B")}
      <span class="db-recipe-symbol" aria-label="合成为">→</span>
      ${dbRelatedLink("equip", product, "组合藏品")}
    </div>`;
  }).join(""));
}

function dbEquipmentDetail(item, advanced) {
  const related = DB_BONDS_EXTRA[item.grantsBond];
  return `<div class="db-detail-column">
    ${dbDetailStage(dbImage(item.icon, "装", "db-stage-image", false), dbEquipmentLabels(item),
      dbEquipmentCategory(item), item.tier)}
    ${dbFlavor(item)}
  </div>
  <div class="db-detail-column">
    ${dbPanel("藏品效果", `<div class="db-card-badges">${dbEquipmentTags(item)}${item.tags.map((tag) => dbChip(tag)).join("")}</div>
      <div id="db-detail-effects">${dbEquipmentEffects(item, advanced)}</div>`, dbEquipmentToggle(item, advanced))}
    ${dbRecipe(item)}
    ${related ? dbRelatedPanel("转职盟约", [dbRelatedLink("bond", related, "查看盟约徽章")]) : ""}
    ${dbRemarks(item.remarks)}
  </div>`;
}

function dbSandboxResult(result) {
  return `<ul class="db-sandbox-metrics">
    ${result.metrics.map(({ text }) => `<li>${escapeHtml(text)}</li>`).join("")}
    </ul>
    ${result.milestones.length ? `<ul class="db-milestones">
      ${result.milestones.map(({ threshold, reached, text }) => `<li data-reached="${reached}">
        <span>${threshold} 层 · ${reached ? "已达成" : "未达成"}</span>${escapeHtml(text)}</li>`).join("")}
    </ul>` : ""}`;
}

function dbBondWall(bond) {
  const members = [...dbBondMembers.get(bond.id)].sort((a, b) => a.tier - b.tier);
  if (!members.length) return "";
  const banned = getLiveBannedSet();
  return `<div class="ban-grid db-op-tile-wall">${members.map((operator) => {
    const isBanned = banned.has(operator.id);
    const roman = DB_TIERS[operator.tier - 1] ?? String(operator.tier);
    return `<a class="op-tile${isBanned ? " is-banned" : ""}" href="${formatDbHash("op", operator.id)}" data-tier="${operator.tier}" aria-haspopup="dialog" data-db-entry title="${escapeHtml(`${operator.name} · ${roman}阶${isBanned ? " · 本局禁用" : ""}`)}">
      <span class="op-tile-pic">
        <img class="op-tile-av" src="${escapeHtml(sandboxAvatar(operator.id))}" alt="" loading="lazy" draggable="false">
        <span class="op-tile-tier" aria-label="${operator.tier}阶">${roman}</span>
        ${isBanned ? '<span class="op-tile-ban" aria-label="禁用"><svg viewBox="0 0 16 16" aria-hidden="true"><circle cx="11" cy="5" r="3.1" fill="none" stroke="currentColor" stroke-width="1.35"/><path d="M8.8 7.2 13.2 2.8" stroke="currentColor" stroke-width="1.35"/></svg></span>' : ""}
      </span>
      <span class="op-tile-name">${escapeHtml(operator.name)}</span>
    </a>`;
  }).join("")}</div>`;
}

const DB_BOND_INSERT = '<div class="db-detail-column">';
function dbBondDetail(bond, layers) {
  const equipment = dbCollections.equip.filter((item) => item.grantsBond === bond.id);
  const strategies = dbCollections.strategy.filter((item) => item.relatedBondId === bond.id);
  return `<div class="db-detail-column">
    ${dbDetailStage(dbEmblem(bond.id, "db-stage-image"), dbChip(dbBondThreshold(bond)),
      DB_BOND_CATEGORIES[bond.category])}
    ${bond.stackable ? dbPanel("层数沙盘", `<div class="db-sandbox-controls">
      <label for="db-layer-range">盟约层数</label>
      <input id="db-layer-range" type="range" min="0" max="${DB_MAX_BOND_LAYERS}" value="${layers}" />
      <input class="input" id="db-layer-number" type="number" min="0" max="${DB_MAX_BOND_LAYERS}" step="1" inputmode="numeric" value="${layers}" aria-label="手动输入盟约层数" />
    </div><div id="db-sandbox-result" aria-live="polite">${dbSandboxResult(computeBondSandbox(bond.id, layers))}</div>`) : ""}
  </div>
  <div class="db-detail-column">
    ${dbPanel("盟约效果", dbText(bond.description))}
    ${bond.variantText.length ? dbPanel("变体效果", `<div class="db-variant">${bond.variantText.map((text) => dbText(text)).join("")}</div>`) : ""}
    ${dbRemarks(bond.remarks)}
    ${dbRelatedPanel("关联转职信物", equipment.map((item) => dbRelatedLink("equip", item)))}
    ${dbRelatedPanel("盟约专属策略", strategies.map((item) => dbRelatedLink("strategy", item, item.initiator)))}
    ${dbPanel("所属干员", (bond.id === "suntShip" ? dbText("适用于所有精锐状态的干员", "db-muted") : "") +
      (dbBondWall(bond) || dbText("暂无所属干员", "db-muted")))}
  </div>`;
}

function dbStrategyDetail(strategy) {
  const related = DB_BONDS_EXTRA[strategy.relatedBondId];
  const variant = strategy.variantText;
  const unlocks = [...new Set([strategy.unlockCondition, ...strategy.commandUnlock].filter(Boolean))];
  const main = variant ? strategy.description.replace(variant, "").trim() : strategy.description;
  return `<div class="db-detail-column">
    ${dbDetailStage(dbImage(strategy.portrait, strategy.initiator.slice(0, 2), "db-stage-image", false),
      dbChip(`HP ${strategy.hp}`, "db-chip-mint"), `${strategy.initiator} · ${DB_STRATEGY_CATEGORIES[strategy.category]}`)}
    ${dbRelatedPanel("关联档案", [
      ...(related ? [dbRelatedLink("bond", related)] : []),
      ...dbStrategyOperators.get(strategy.id).map((op) => dbRelatedLink("op", op)),
    ])}
  </div>
  <div class="db-detail-column">
    ${dbPanel("指令机制", `<div class="db-card-badges">${dbCommandBadges(strategy)}</div>${dbText(main)}`)}
    ${variant ? dbPanel("变体替换条款", dbText(variant, "db-variant")) : ""}
    ${strategy.commandChanges.length ? dbPanel("升级与变换", strategy.commandChanges.map((text) => dbText(text)).join("")) : ""}
    ${dbPanel("解锁条件", unlocks.length ? unlocks.map((text) => dbText(text)).join("") : dbText("无额外解锁条件", "db-muted"))}
    ${dbRemarks(strategy.remarks)}
  </div>`;
}

function dbCalculatorLink(page, key, id, label) {
  return `<a class="btn btn-sm db-action-link" href="./${page}.html#${key}=${encodeURIComponent(id)}"${page === "index" ? " data-db-stack-link" : ""}>${label}</a>`;
}

function dbDetailActions(type, item, inline) {
  const links = [`<a class="btn btn-sm db-action-link" href="${escapeHtml(item.prtsUrl ?? DB_PRTS_HALLS[type])}"
    target="_blank" rel="noopener noreferrer">${type === "op" ? "前往 PRTS 词条" : "查阅 PRTS"}</a>`];
  links.push('<button type="button" class="btn btn-sm" data-db-copy>复制藏品链接</button>');
  if (!inline && type === "op") {
    links.push(dbCalculatorLink("index", "addOp", item.id, "加入叠层阵容"),
      dbCalculatorLink("aegir", "addOp", item.id, "加入阿戈尔计算器"));
  }
  if (!inline && type === "strategy") {
    links.push(dbCalculatorLink("index", "strategy", item.id, "以此策略打开叠层页"));
    if (item.relatedBondId === "egirShip") links.push(dbCalculatorLink("aegir", "strategy", item.id, "以此策略打开阿戈尔计算器"));
  }
  return links.join("");
}

function dbSetPressed(button, value) {
  const active = button.dataset.value === String(value);
  button.setAttribute("aria-pressed", String(active));
  button.classList.toggle("is-active", active);
}

function dbUpgradePreview(root, dialog, item, advanced) {
  const buttons = [root?.querySelector(`[data-db-upgrade="${item.family}"]`),
    dialog.querySelector(`[data-db-upgrade="${item.family}"]`)].filter(Boolean);
  for (const button of buttons) {
    button.setAttribute("aria-pressed", String(advanced));
    button.firstElementChild.dataset.active = String(!advanced);
    button.lastElementChild.dataset.active = String(advanced);
    const card = button.closest(".db-card");
    if (card) {
      card.classList.toggle("is-advanced", advanced);
      card.querySelector(".db-effects").outerHTML = dbEquipmentEffects(item, advanced);
    } else {
      dialog.querySelector(".db-detail-stage").classList.toggle("is-advanced", advanced);
      dialog.querySelector("#db-detail-effects").innerHTML = dbEquipmentEffects(item, advanced);
    }
  }
}

async function dbCopyLink(dialog, shareUrl) {
  const status = dialog.querySelector("#db-detail-status");
  const text = shareUrl();
  const title = dialog.querySelector("#db-detail-title");
  const origin = document.activeElement;
  const announce = (message) => {
    if (!dialog.open || shareUrl() !== text) return;
    status.textContent = message;
    if (!message) return;
    status.scrollIntoView({ block: "nearest" });
  };
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    if (!dialog.open || shareUrl() !== text) return;
    const input = document.createElement("input");
    input.className = "clipboard-buffer";
    input.value = text;
    input.readOnly = true;
    dialog.append(input);
    input.select();
    let copied = false;
    try {
      copied = document.execCommand("copy");
    } catch {
      // The visible link below remains available for manual copying.
    }
    input.remove();
    if (!copied) {
      announce("请选择并复制此链接");
      const manual = document.createElement("input");
      manual.className = "input db-copy-input";
      manual.setAttribute("aria-label", "藏品链接");
      manual.value = text;
      manual.readOnly = true;
      status.append(manual);
      manual.focus();
      manual.select();
      return;
    }
    (origin?.isConnected ? origin : title).focus({ preventScroll: true });
  }
  announce("已复制藏品链接");
}

function dbActiveItem(route) {
  if (!route) return null;
  if (route.type === "op") return dbOperatorById.get(route.id);
  if (route.type === "equip") return dbEquipmentByVariant.get(route.id);
  const records = route.type === "bond" ? DB_BONDS_EXTRA : DB_STRATEGIES_EXTRA;
  return Object.prototype.hasOwnProperty.call(records, route.id) ? records[route.id] : null;
}

function dbTrackImages(surface) {
  surface.addEventListener("load", ({ target }) => {
    if (target.matches?.("img[data-db-image]")) target.parentElement.dataset.image = "ready";
  }, true);
  surface.addEventListener("error", ({ target }) => {
    if (target.matches?.("img[data-db-image]")) target.parentElement.dataset.image = "missing";
  }, true);
}

function dbHandleEntry(event, navigate) {
  const target = event.target.closest("[data-db-entry], [data-db-stack-link]");
  if (!target || event.defaultPrevented || event.button ||
    event.metaKey || event.ctrlKey || event.altKey || event.shiftKey) return false;
  if (target.hasAttribute("data-db-stack-link")) { event.preventDefault(); parent.arkWeiSandbox.openStack(target.hash); }
  else {
    event.preventDefault();
    navigate(parseDbHash(target.hash), target);
  }
  return true;
}

function dbCreateDetail(dialog, {
  navigate, step, inline = false,
  upgrade = (item, advanced) => dbUpgradePreview(null, dialog, item, advanced),
}) {
  dialog.innerHTML = `
      <div class="db-dialog-shell">
        <header class="db-dialog-header">
          <div>
            <p class="db-dialog-hall" id="db-detail-hall"></p>
            <h2 id="db-detail-title" tabindex="-1"></h2>
          </div>
          <div class="db-dialog-nav">
            ${step ? `<button type="button" class="btn btn-sm" data-db-step="-1" aria-label="上一件藏品" title="上一件（←）">←</button>
            <button type="button" class="btn btn-sm" data-db-step="1" aria-label="下一件藏品" title="下一件（→）">→</button>` : ""}
            <button type="button" class="btn btn-sm" data-db-close>关闭</button>
          </div>
        </header>
        <div class="db-dialog-scroll">
          <div id="db-detail-content" class="db-detail-content"></div>
          <footer id="db-detail-actions" class="db-detail-actions"></footer>
          <p id="db-detail-status" class="db-detail-status" role="status"></p>
        </div>
      </div>`;
  const title = dialog.querySelector("#db-detail-title");
  const scroll = dialog.querySelector(".db-dialog-scroll");
  const content = dialog.querySelector("#db-detail-content");
  const actions = dialog.querySelector("#db-detail-actions");
  const status = dialog.querySelector("#db-detail-status");
  let entry;
  let settings;
  let type;
  const shareUrl = () => inline
    ? new URL(`./db.html${formatDbHash(type, dbItemId(entry))}`, "https://arkwei.yinkuns7.top/").href
    : "https://arkwei.yinkuns7.top/db.html" + window.location.hash;

  function open(hall, item, { quality = "elite", advanced = false } = {}) {
    if (dialog.contains(document.activeElement)) closeCustomSelect();
    dialog.dataset.detailType = hall;
    type = hall;
    entry = item;
    settings = {};
    let body;
    switch (type) {
      case "op":
        settings = {
          quality, cultivate: "e2_60", potential: 1, moduleCode: null, moduleLevel: 0,
          rank: DB_META.rules.tiers[item.tier][quality].skillRank,
        };
        body = dbOperatorDetail(item, settings);
        break;
      case "equip":
        body = dbEquipmentDetail(item, advanced);
        break;
      case "bond":
        settings.layers = 0;
        body = dbBondDetail(item, settings.layers);
        if (window.parent?.arkWeiSandbox?.openBond)
          body = body.replace(DB_BOND_INSERT, DB_BOND_INSERT + `<button type="button" class="btn btn-sm" data-live-bond="${escapeHtml(item.id)}">查看本局禁用</button>`);
        break;
      case "strategy":
        body = dbStrategyDetail(item);
        break;
    }
    dialog.querySelector("#db-detail-hall").textContent = DB_HALLS[type];
    title.textContent = dbItemTitle(type, item);
    content.innerHTML = body;
    if (inline) {
      for (const link of content.querySelectorAll("[data-db-entry]")) link.href = `./db.html${link.hash}`;
    }
    actions.innerHTML = dbDetailActions(type, item, inline);
    status.textContent = "";
    if (type === "equip" && advanced) content.querySelector(".db-detail-stage").classList.add("is-advanced");
    if (!dialog.open) dialog.showModal();
    scroll.scrollTop = 0;
    title.focus({ preventScroll: true });
  }

  function updateOpDetail(field, value) {
    const operator = entry;
    settings[field] = value;
    if (field === "quality") {
      settings.rank = DB_META.rules.tiers[operator.tier][value].skillRank;
      if (value === "normal") {
        settings.moduleCode = null;
        settings.moduleLevel = 0;
      }
      dialog.querySelectorAll('[data-db-detail-button="quality"]').forEach((button) => dbSetPressed(button, value));
      dialog.querySelector("#db-detail-range").innerHTML = dbRangeSection(operator, value);
      dialog.querySelector("#db-detail-traits").innerHTML = dbOperatorTraits(operator, value);
      dialog.querySelector("#db-detail-emblems").innerHTML = dbOperatorBonds(operator, value);
    }
    if (field === "rank" || field === "quality") {
      dialog.querySelectorAll('[data-db-detail-button="rank"]').forEach((button) => dbSetPressed(button, settings.rank));
      dialog.querySelector("#db-detail-skills").innerHTML = dbOperatorSkills(operator, settings.rank);
    }
    if (field === "rank") return;

    if (field === "moduleCode") settings.moduleLevel = value ? 1 : 0;
    const controls = dialog.querySelector(".db-detail-controls");
    const focusId = document.activeElement?.id;
    controls.outerHTML = dbOperatorControls(operator, settings);
    if (focusId) dialog.querySelector(`[id="${CSS.escape(focusId)}"]`)?.focus({ preventScroll: true });
    else if (field === "quality") dialog.querySelector('[data-db-detail-button="quality"][aria-pressed="true"]')?.focus({ preventScroll: true });
    dialog.querySelector("#db-detail-stats").innerHTML = dbStatsPanel(operator, settings);
  }

  function updateLayers(input) {
    const number = dialog.querySelector("#db-layer-number");
    const range = dialog.querySelector("#db-layer-range");
    if (input === number && input.validity.badInput) return;
    const result = computeBondSandbox(entry.id, Math.min(DB_MAX_BOND_LAYERS, Number(input.value)));
    const { layers } = result;
    settings.layers = layers;
    if (input !== number) number.value = String(layers);
    if (input !== range) range.value = String(layers);
    dialog.querySelector("#db-sandbox-result").innerHTML = dbSandboxResult(result);
  }

  dbTrackImages(dialog);
  bindCustomSelects(dialog, (field, value) => {
    updateOpDetail(field, field === "potential" || field === "moduleLevel" ? Number(value) : value);
  });
  dialog.addEventListener("close", () => {
    if (dialog.querySelector(".select-panel")) closeCustomSelect();
  });
  dialog.addEventListener("click", (event) => {
    if (event.target === dialog) dialog.close();
    if (dbHandleEntry(event, navigate)) return;
    const button = event.target.closest("button");
    if (!button) return;
    if (button.hasAttribute("data-db-close")) dialog.close();
    if (button.hasAttribute("data-db-step")) step?.(Number(button.dataset.dbStep));
    if (button.hasAttribute("data-db-upgrade")) upgrade(entry, button.getAttribute("aria-pressed") !== "true");
    if (button.hasAttribute("data-db-copy")) dbCopyLink(dialog, shareUrl);
    if (button.hasAttribute("data-db-detail-button")) {
      const { dbDetailButton, value } = button.dataset;
      updateOpDetail(dbDetailButton, dbDetailButton === "rank" ? Number(value) : value);
    }
  });
  dialog.addEventListener("input", ({ target }) => {
    if (target.id === "db-layer-range" || target.id === "db-layer-number") updateLayers(target);
  });
  dialog.addEventListener("change", ({ target }) => {
    if (target.id === "db-layer-number") target.value = String(settings.layers);
  });
  dialog.addEventListener("keydown", (event) => {
    if (!step || event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey ||
      event.target.closest("input, textarea, select, [role=listbox], [contenteditable]")) return;
    const offset = event.key === "ArrowLeft" ? -1 : event.key === "ArrowRight" ? 1 : 0;
    if (offset) {
      event.preventDefault();
      step(offset);
    }
  });
  return { open, upgrade };
}

function dbBindReferences() {
  let detail;
  let opener;
  function show(route, { quality, fromSimulator } = {}) {
    const item = dbActiveItem(route);
    if (!item) return false;
    detail.open(route.type, item, {
      quality,
      advanced: Boolean(item.advancedId && (!fromSimulator || route.id === item.advancedId)),
    });
    return true;
  }
  window.openArkWeiDbReference = (hash, trigger) => {
    const route = parseDbHash(hash);
    if (!route) return false;
    if (!detail) {
      const dialog = document.createElement("dialog");
      dialog.id = "db-detail-dialog";
      dialog.className = "db-detail-dialog";
      dialog.setAttribute("aria-labelledby", "db-detail-title");
      document.body.append(dialog);
      detail = dbCreateDetail(dialog, { inline: true, navigate: (route) => show(route) });
      dialog.addEventListener("close", () => opener?.focus({ preventScroll: true }));
    }
    opener = trigger;
    return show(route, { quality: trigger.dataset.quality || "elite", fromSimulator: true });
  };
}

function dbInit() {
  const root = document.getElementById("db-interface");
  const dialog = document.getElementById("db-detail-dialog");
  if (!root || !dialog) {
    if (document.getElementById("app-interface") || document.getElementById("aegir-interface")) dbBindReferences();
    return;
  }
  const notice = document.getElementById("db-notice");
  const hallFilters = { op: {}, equip: {}, bond: {}, strategy: {} };
  const state = {
    hall: "op", quality: "elite", query: "", route: null,
    previews: new Set(dbCollections.equip.filter((item) => item.advancedId).map((item) => item.family)),
  };
  let results;
  let opener = null;
  let notification;

  root.innerHTML = `<section class="surface-card db-curator" aria-labelledby="db-curator-title">
    <div class="db-curator-heading">
      <h2 id="db-curator-title">规程藏品馆</h2>
      <div class="db-search">${renderSearchField("db-search", "搜索名称、别名、技能或效果")}</div>
    </div>
    <nav class="db-halls" aria-label="数据库分类">
      ${Object.entries(DB_HALLS).map(([key, name]) => `<button type="button" class="db-hall"
        data-db-hall="${key}" aria-controls="db-hall-panel" aria-pressed="${key === state.hall}">
        <span>${name}</span><b data-db-count="${key}"></b></button>`).join("")}
    </nav>
  </section>
  <section id="db-hall-panel" aria-labelledby="db-hall-heading">
    <div id="db-filters" class="surface-card db-filters"></div>
    <div class="db-gallery-header">
      <div class="db-gallery-heading">
        <h2 id="db-hall-heading"></h2>
        <button type="button" class="btn btn-sm" id="db-sort" title="点击切换排序" hidden></button>
      </div>
      <p id="db-result-count" role="status" aria-live="polite"></p>
    </div>
    <div id="db-gallery" class="db-gallery"></div>
  </section>`;

  const filterPanel = root.querySelector("#db-filters");
  const gallery = root.querySelector("#db-gallery");
  const search = root.querySelector("#db-search");
  const searchClear = root.querySelector("[data-clear-search]");
  const sortButton = root.querySelector("#db-sort");

  let lastLiveKey = "";
  function updateLiveCovenants() {
    const liveKey = JSON.stringify([window.parent?.arkWeiSandbox?.bannedOpIds?.() ?? [], getLiveStrategyId()]);
    if (results && liveKey !== lastLiveKey) {
      lastLiveKey = liveKey;
      renderResults();
    } else {
      lastLiveKey = liveKey;
    }
  }
  window.updateLiveCovenants = updateLiveCovenants;

  function showNotice(message) {
    clearTimeout(notification);
    const toast = document.createElement("p");
    toast.className = "toast";
    toast.textContent = message;
    notice.replaceChildren(toast);
    notification = setTimeout(() => notice.replaceChildren(), 4500);
  }

  function renderFilters() {
    filterPanel.innerHTML = dbRenderFilters(state.hall, hallFilters[state.hall], state.quality);
  }

  function stepItem(offset) {
    const items = results[state.hall];
    const index = items.findIndex((item) => dbItemId(item) === state.route?.id);
    if (index === -1) return offset < 0 ? items.slice(-1)[0] : items[0];
    return items[index + offset];
  }

  function renderSteps() {
    stepButtons.forEach((button) => {
      const entry = stepItem(Number(button.dataset.dbStep));
      button.disabled = !entry;
      button.title = entry ? dbItemTitle(state.hall, entry) : "已到达展厅筛选结果边缘";
    });
  }

  function phoneFilters() {
    root.querySelector(".phone-filter")?.remove();
    if (!phoneView.bind(phoneFilters)) return;
    const entries = Object.entries(hallFilters[state.hall]);
    const count = entries.filter(([key, value]) => key !== "sort" && (Array.isArray(value) ? value.length : value)).length;
    const filter = phoneView.sheet(count ? "筛选 · " + count : "筛选", "#db-filters", "筛选条件");
    const reset = phoneButton("重置", () => {
      hallFilters[state.hall] = {};
      renderFilters();
      renderResults();
    });
    filterPanel.before(phoneRow("phone-filter", filter, reset));
    phoneView.restore();
  }

  function renderResults() {
    phoneFilters();
    results = Object.fromEntries(Object.entries(DB_FILTERS).map(([type, filter]) => [type, filter({
      ...hallFilters[type], query: state.query, quality: state.quality,
    })]));
    for (const [type, items] of Object.entries(results)) {
      const tab = root.querySelector(`[data-db-hall="${type}"]`);
      tab.setAttribute("aria-pressed", String(type === state.hall));
      tab.querySelector("[data-db-count]").textContent = dbResultCount(type, items);
    }
    const current = results[state.hall];
    root.querySelector("#db-hall-heading").textContent = DB_HALLS[state.hall];
    root.querySelector("#db-result-count").textContent = `${dbResultCount(state.hall, current)} 条记录`;
    const sorts = DB_SORT_OPTIONS[state.hall];
    sortButton.hidden = !sorts;
    if (sorts) {
      const [, label] = sorts.find(([id]) => id === hallFilters[state.hall].sort) ?? sorts[0];
      sortButton.textContent = label;
      sortButton.setAttribute("aria-label", `切换排序，当前为${label}`);
    }
    const renderState = {
      ...state,
      sort: hallFilters[state.hall].sort,
      bannedSet: getLiveBannedSet(),
      liveStrategyId: getLiveStrategyId(),
    };
    gallery.innerHTML = current.length
      ? renderSaGallery(state.hall, current, renderState)
      : `<div class="surface-card db-empty"><p>当前展厅没有匹配的藏品</p>
          <button type="button" class="btn btn-sm" data-db-reset>清空搜索和本厅筛选</button></div>`;
    if (state.route) renderSteps();
  }

  function setHall(type) {
    if (state.hall === type) return;
    state.hall = type;
    renderFilters();
    renderResults();
  }

  function setSearch(query) {
    if (state.query === query) return;
    state.query = query;
    searchClear.hidden = !query;
    renderResults();
  }

  function syncRoute() {
    const requested = parseDbHash(window.location.hash);
    const item = requested && dbActiveItem(requested);
    if (!item) {
      if (dialog.open) dialog.close();
      state.route = null;
      if (requested) showNotice("此链接指向的藏品未收录");
      return;
    }
    const route = { type: requested.type, id: dbItemId(item) };
    const canonicalHash = formatDbHash(route);
    if (window.location.hash !== canonicalHash) {
      if (requested.type === "equip" && item.advancedId === requested.id) detail.upgrade(item, true);
      setToolUrl(canonicalHash);
    }
    if (dialog.open && state.route?.type === route.type && state.route.id === route.id) {
      return;
    }
    state.route = route;
    setHall(route.type);
    detail.open(route.type, item, {
      quality: state.quality, advanced: state.previews.has(item.family),
    });
    renderSteps();
  }

  function navigate(route) {
    const hash = formatDbHash(route);
    if (window.location.hash !== hash) setToolUrl(hash, true);
    syncRoute();
  }

  function step(offset) {
    const item = stepItem(offset);
    if (item) navigate({ type: state.hall, id: dbItemId(item) });
  }

  function updateFilter(button) {
    const field = button.dataset.dbFilter;
    const { value } = button.dataset;
    const filters = hallFilters[state.hall];
    const current = filters[field] ?? [];
    filters[field] = !value ? [] : current.includes(value)
      ? current.filter((entry) => entry !== value) : [...current, value];
    filterPanel.querySelectorAll(`[data-db-filter="${field}"]`).forEach((entry) => {
      const active = entry.dataset.value ? filters[field].includes(entry.dataset.value) : !filters[field].length;
      entry.setAttribute("aria-pressed", String(active));
      entry.classList.toggle("is-active", active);
    });
    renderResults();
  }

  function updateSegment(button) {
    const field = button.dataset.dbSegment;
    const { value } = button.dataset;
    if (field === "quality") {
      state.quality = value;
      filterPanel.querySelectorAll('[data-db-segment="quality"]').forEach((entry) => dbSetPressed(entry, value));
    } else {
      const filters = hallFilters[state.hall];
      filters[field] = value;
      if (state.hall === "strategy" && value !== "bond") filters.bonds = [];
      renderFilters();
      filterPanel.querySelector(`[data-db-segment="${field}"][aria-pressed="true"]`)?.focus({ preventScroll: true });
    }
    renderResults();
  }

  const detail = dbCreateDetail(dialog, {
    navigate,
    step,
    upgrade(item, advanced) {
      if (advanced) state.previews.add(item.family);
      else state.previews.delete(item.family);
      dbUpgradePreview(root, dialog, item, advanced);
    },
  });
  const stepButtons = [...dialog.querySelectorAll("[data-db-step]")];

  dbTrackImages(root);
  root.addEventListener("click", (event) => {
    if (dbHandleEntry(event, (route, target) => {
      if (!dialog.open) opener = target;
      navigate(route);
    })) return;
    const toggle = event.target.closest("[data-db-upgrade]");
    if (toggle) {
      const item = DB_EQUIPMENT_META[toggle.dataset.dbUpgrade];
      detail.upgrade(item, !state.previews.has(item.family));
    }
  });

  search.addEventListener("input", () => setSearch(search.value));
  searchClear.addEventListener("click", () => {
    search.value = "";
    setSearch("");
    search.focus();
  });
  sortButton.addEventListener("click", () => {
    const sorts = DB_SORT_OPTIONS[state.hall];
    if (!sorts) return;
    const filters = hallFilters[state.hall];
    const current = sorts.findIndex(([id]) => id === (filters.sort ?? sorts[0][0]));
    filters.sort = sorts[(current + 1) % sorts.length][0];
    renderResults();
  });
  root.addEventListener("click", (event) => {
    const button = event.target.closest("button");
    if (!button) return;
    if (button.hasAttribute("data-db-hall")) setHall(button.dataset.dbHall);
    if (button.hasAttribute("data-db-filter")) updateFilter(button);
    if (button.hasAttribute("data-db-segment")) updateSegment(button);
    if (button.hasAttribute("data-db-reset")) {
      hallFilters[state.hall] = {};
      search.value = "";
      state.query = "";
      searchClear.hidden = true;
      renderFilters();
      renderResults();
      search.focus({ preventScroll: true });
    }
  });
  filterPanel.addEventListener("change", ({ target }) => {
    if (!target.hasAttribute("data-db-flag")) return;
    hallFilters[state.hall][target.dataset.dbFlag] = target.checked;
    renderResults();
  });
  dialog.addEventListener("close", () => {
    if (dialog.open) return;
    if (state.route && formatDbHash(state.route) === window.location.hash) {
      setToolUrl(window.location.pathname + window.location.search);
    }
    state.route = null;
    const focus = opener?.isConnected ? opener : root.querySelector(`[data-db-hall="${state.hall}"]`);
    focus?.focus({ preventScroll: true });
    opener = null;
  });

  window.addEventListener("hashchange", syncRoute);
  window.addEventListener("popstate", syncRoute);
  renderFilters();
  renderResults();
  updateLiveCovenants();
  syncRoute();
  bindToolTopbar("db-notice");
}

if (typeof document !== "undefined") {
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", dbInit, { once: true });
  else dbInit();
}
