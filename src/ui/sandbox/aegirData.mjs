import { GAME_DATA } from "../vendor/arkwei-core/data.mjs";
import { CULTIVATE_PRESETS, OP_STATS, getMaxModuleLevel } from "./opStats.mjs";

export const AEGIR_ISOMORPHISM_ID = "chess_item_6_03_e_a";
export const AEGIR_BLADE_NORMAL_ID = "chess_item_3_06_e_a";
export const AEGIR_BLADE_ELITE_ID = "chess_item_3_06_e_b";
export const AEGIR_SKILLFUL_GLOVES_NORMAL_ID = "chess_item_2_10_e_a";
export const AEGIR_SKILLFUL_GLOVES_ELITE_ID = "chess_item_2_10_e_b";

export const AEGIR_SKADI2_ID = "char_1012_skadi2";
export const AEGIR_CETSYR_ID = "char_4134_cetsyr";
export const AEGIR_CLEMNT_ID = "char_4231_clemnt";
export const AEGIR_GHOST2_ID = "char_1023_ghost2";
export const AEGIR_ULPIA_ID = "char_4145_ulpia";
export const AEGIR_UDFLOW_ID = "char_4137_udflow";
export const AEGIR_MIZUKI_ID = "char_437_mizuki";
export const AEGIR_GLADY_ID = "char_474_glady";
export const AEGIR_SKADI_ID = "char_263_skadi";
export const AEGIR_CUTTLE_ID = "char_218_cuttle";
export const AEGIR_GHOST_ID = "char_143_ghost";

export const AEGIR_MAX_POPULATION = 9;
export const AEGIR_DEFAULT_POPULATION = 8;
export const AEGIR_MAX_ROSTER_EXTRA_UNITS = 4;
export const AEGIR_MAX_STACKS = 999;
export const AEGIR_DEVOUR_DAMAGE = 5000;
export const AEGIR_SIX_TRIGGERS = 3;
export const AEGIR_BARD_RADIUS = 2;
export function aegirSeabornDistance(x, y, unit) {
  return Math.max(Math.abs(x - unit.x), Math.abs(y - unit.y));
}
export const AEGIR_SEABORN_ICON = "./assets/seaborn.png";

export const AEGIR_DIRECTIONS = {
  up: { dx: 0, dy: -1, label: "上", arrow: "↑" },
  right: { dx: 1, dy: 0, label: "右", arrow: "→" },
  down: { dx: 0, dy: 1, label: "下", arrow: "↓" },
  left: { dx: -1, dy: 0, label: "左", arrow: "←" },
};

export const AEGIR_CLOCKWISE = {
  up: "right",
  right: "down",
  down: "left",
  left: "up",
};

export const AEGIR_CULTIVATE_OPTIONS = [
  { id: "e0_1", label: "精0 (×1.00)", short: "精0", ...CULTIVATE_PRESETS.e0_1 },
  { id: "e1_1", label: "精1 (攻防+5%)", short: "精1", ...CULTIVATE_PRESETS.e1_1 },
  { id: "e2_1", label: "精2 Lv1 (攻+10% 血+5%)", short: "精2·1", ...CULTIVATE_PRESETS.e2_1 },
  { id: "e2_60", label: "精2 Lv60 (全+10%)", short: "精2·60", ...CULTIVATE_PRESETS.e2_60 },
];

export const AEGIR_CORE_IDS = [
  AEGIR_CLEMNT_ID,
  AEGIR_SKADI2_ID,
  AEGIR_ULPIA_ID,
  AEGIR_GLADY_ID,
  AEGIR_MIZUKI_ID,
  AEGIR_GHOST2_ID,
  AEGIR_SKADI_ID,
  AEGIR_UDFLOW_ID,
  AEGIR_CUTTLE_ID,
  AEGIR_GHOST_ID,
];

export const AEGIR_CORE_SET = new Set(AEGIR_CORE_IDS);
export const AEGIR_BARD_SET = new Set([AEGIR_SKADI2_ID, AEGIR_CETSYR_ID]);
export const AEGIR_CONFIGURABLE_SET = new Set([...AEGIR_CORE_IDS, AEGIR_CETSYR_ID]);

export const AEGIR_OPERATOR_META = {
  [AEGIR_GHOST_ID]: {
    role: "低阶叠层 / 高攻速群攻",
    summary: "部署时阿戈尔层数 +1/+2；攻速快且群攻，前期常用小鱼王。",
    defaultModule: "CEN-X",
  },
  [AEGIR_CUTTLE_ID]: {
    role: "远程高攻鱼粮",
    summary: "可落高台的 2 阶高白值狙击，击倒敌我叠加阿戈尔/助力层数。",
    defaultModule: "DEA-X",
  },
  [AEGIR_UDFLOW_ID]: {
    role: "周边 4 格攻速拐",
    summary: "部署时每 20/10 层阿戈尔，自身及周围 4 格干员攻速 +1（持续 30s）。",
    auraType: "aspd4",
    divisorNormal: 20,
    divisorElite: 10,
    defaultModule: "SPT-X",
  },
  [AEGIR_SKADI_ID]: {
    role: "高白值鱼粮 / 叠层",
    summary: "3 阶高攻高血近卫，部署时阿戈尔层数 +4/+8，极适合作为被吞噬鱼粮。",
    defaultModule: "DRE-X",
  },
  [AEGIR_GHOST2_ID]: {
    role: "替身保活 / 周围 8 格回技",
    summary: "受致命吞噬伤害时切替身而非被击倒，不占复活/换人名额，并使周围 8 格阿戈尔回 5/10 技力。",
    hasSubstitute: true,
    spNormal: 5,
    spElite: 10,
    defaultModule: "PUM-X",
  },
  [AEGIR_MIZUKI_ID]: {
    role: "阿戈尔+灵巧双户口",
    summary: "自带【阿戈尔 + 灵巧】双盟约，在场即可为核心提供 4 格/8 格灵巧攻速光环。",
    defaultModule: "AMB-Y",
  },
  [AEGIR_GLADY_ID]: {
    role: "休整发牌 / 阿戈尔成员",
    summary: "休整期获取低阶阿戈尔，配合【猎人战法】策略可将 6 阿戈尔复活转为整备区换人。",
    defaultModule: "HOK-X",
  },
  [AEGIR_ULPIA_ID]: {
    role: "顶级白值鱼粮 / 4 格攻%拐",
    summary: "超高纯白值攻血；部署时每 20/10 层阿戈尔，自身及周围 4 格攻击力 +1%（持续 30s）。",
    auraType: "atkPct4",
    divisorNormal: 20,
    divisorElite: 10,
    defaultModule: "CRU-Y",
  },
  [AEGIR_SKADI2_ID]: {
    role: "鼓舞核心（含海嗣）",
    summary: "S2 (30%/45%) / S3 (65%/80%) 本体菱形 13 格，海嗣周围 8 格；鼓舞基数含吞噬攻但仅额外计入六维盟约加攻；与魔王/其他红蒂鼓舞不叠加，取最高值。",
    inspireRatios: {
      s2: { initial: 0.30, elite: 0.45, label: "S2 永续" },
      s3: { initial: 0.65, elite: 0.80, label: "S3 爆发" },
    },
    defaultModule: "BAR-X",
  },
  [AEGIR_CETSYR_ID]: {
    role: "调和鼓舞（与红蒂不叠加）",
    summary: "S2 提供 13 格攻击力鼓舞，S3 提供 21 格最大生命值鼓舞（普通 65% / 精锐 80%）。同类取最高，吟游者不受鼓舞。自带调和，可参与阿戈尔吞噬。",
    inspireRatios: {
      s2: { initial: 0.65, elite: 0.80, label: "S2 明日渺远不及" },
      s3: { initial: 0.65, elite: 0.80, label: "S3 编织重构现世" },
    },
    defaultModule: "BAR-X",
  },
  [AEGIR_CLEMNT_ID]: {
    role: "默认主 C 核心",
    summary: "6 阶阿戈尔主 C；战斗开始时每 20/10 层使全场敌人侵蚀损伤冷却恢复速度 +1%。",
    defaultModule: null,
  },
};

export const AEGIR_PITH_ID = "char_616_pithst";
export const AEGIR_STRATEGIES = [
  {
    id: "",
    name: "无策略",
    short: "默认 6 阿戈尔复活",
    description: "6 名不同【阿戈尔】在场时，前 3 名首次被击倒的【阿戈尔】干员立刻原地复活（不再二次吞噬）。",
  },
  {
    id: "band_egir",
    name: "猎人战法（歌蕾蒂娅）",
    short: "6 阿戈尔改为整备区换人",
    description: "6 名不同【阿戈尔】在场时，前 3 名首次被击倒的【阿戈尔】干员改为从整备区最右侧召唤可部署至当前位置的【阿戈尔】干员。",
  },
  {
    id: "band_clementia",
    name: "崇高牺牲（克莱门莎）",
    short: "阿戈尔阵亡额外叠层",
    description: "【阿戈尔】干员被击倒时，使已激活的【阿戈尔】盟约额外叠加等同于该干员等阶的层数。",
  },
  {
    id: "band_pith",
    name: "优等生（Pith）",
    short: "赠送调和干员",
    description: "获得一名盟约·辅助干员。上场后核心盟约人数 +1，多名调和只补一次，均享受已激活核心盟约效果。",
  },
];

export const AEGIR_STRATEGY_MAP = new Map(AEGIR_STRATEGIES.map((s) => [s.id, s]));
export const AEGIR_OP_MAP = new Map(GAME_DATA.operators.map((op) => [op.id, op]));
export const AEGIR_BOND_MAP = new Map(GAME_DATA.bonds.map((b) => [b.id, b]));
export const AEGIR_EQUIP_MAP = new Map(GAME_DATA.equipment.map((eq) => [eq.id, eq]));

// Map bondId -> default transfer equipment ids
export const AEGIR_BOND_GRANT_EQUIPS = (() => {
  const map = new Map();
  for (const eq of GAME_DATA.equipment) {
    if (!eq.grantsBond) continue;
    const entry = map.get(eq.grantsBond) || { normal: null, elite: null, all: [] };
    entry.all.push(eq.id);
    if (eq.id.endsWith("_e_a") && !entry.normal) entry.normal = eq.id;
    if (eq.id.endsWith("_e_b") && !entry.elite) entry.elite = eq.id;
    map.set(eq.grantsBond, entry);
  }
  return map;
})();

// Curated Aegir-relevant equipment list for fast selection in inspector
export const AEGIR_CURATED_EQUIPS = [
  // Transfer / Aegir / Skillful
  { id: "chess_item_3_06_e_a", group: "转职 / 核心", tag: "阿戈尔 · 攻+40% 速-10" },
  { id: "chess_item_3_06_e_b", group: "转职 / 核心", tag: "阿戈尔(进) · 攻+60% 速-10" },
  { id: "chess_item_2_10_e_a", group: "转职 / 核心", tag: "灵巧 · 渐进攻速" },
  { id: "chess_item_2_10_e_b", group: "转职 / 核心", tag: "灵巧(进) · 渐进攻速" },
  // HP / Survival / Intentional-Death
  { id: "chess_item_5_05_e_a", group: "生命 / 保活", tag: "血+60%" },
  { id: "chess_item_6_12_e_a", group: "生命 / 保活", tag: "血+60% 攻+50%" },
  { id: "chess_item_4_02_e_a", group: "生命 / 保活", tag: "血+40%" },
  { id: "chess_item_4_02_e_b", group: "生命 / 保活", tag: "血+60%" },
  { id: "chess_item_3_05_e_a", group: "生命 / 保活", tag: "血+25%(前空+15%)" },
  { id: "chess_item_3_05_e_b", group: "生命 / 保活", tag: "血+45%(前空+25%)" },
  { id: "chess_item_1_07_e_a", group: "生命 / 保活", tag: "血+15% 阻-1" },
  { id: "chess_item_1_07_e_b", group: "生命 / 保活", tag: "血+25% 阻-1" },
  { id: "chess_item_2_01_e_a", group: "生命 / 保活", tag: "血-30%（主动献祭）" },
  // ATK / ASPD
  { id: "chess_item_6_01_e_a", group: "攻击 / 攻速", tag: "攻+50%" },
  { id: "chess_item_6_09_e_a", group: "攻击 / 攻速", tag: "攻+30% 速+30" },
  { id: "chess_item_6_10_e_a", group: "攻击 / 攻速", tag: "攻+30% 速+30" },
  { id: "chess_item_1_05_e_a", group: "攻击 / 攻速", tag: "攻+40%" },
  { id: "chess_item_1_05_e_b", group: "攻击 / 攻速", tag: "攻+60%" },
  { id: "chess_item_1_01_e_a", group: "攻击 / 攻速", tag: "攻+15%" },
  { id: "chess_item_1_01_e_b", group: "攻击 / 攻速", tag: "攻+25%" },
  { id: "chess_item_3_01_e_a", group: "攻击 / 攻速", tag: "自速+15 两侧+10" },
  { id: "chess_item_3_01_e_b", group: "攻击 / 攻速", tag: "自速+25 两侧+15" },
  { id: "chess_item_5_01_e_a", group: "攻击 / 攻速", tag: "攻+30%" },
  { id: "chess_item_5_01_e_b", group: "攻击 / 攻速", tag: "攻+50%" },
  { id: "chess_item_3_12_e_a", group: "攻击 / 攻速", tag: "阻+1 攻+20%" },
  { id: "chess_item_5_11_e_a", group: "攻击 / 攻速", tag: "阻+2" },
];

export function aegirGetOperator(opId) {
  return AEGIR_OP_MAP.get(opId) || null;
}

export function aegirGetOpStats(opId) {
  return Object.prototype.hasOwnProperty.call(OP_STATS, opId) ? OP_STATS[opId] : null;
}

export function aegirGetEquipment(eqId) {
  return AEGIR_EQUIP_MAP.get(eqId) || null;
}

export function aegirGetBond(bondId) {
  return AEGIR_BOND_MAP.get(bondId) || null;
}

export function aegirGetEquipStats(eqId, { frontEmpty = false, activeBondCount = 0 } = {}) {
  const eq = AEGIR_EQUIP_MAP.get(eqId);
  if (!eq || !Array.isArray(eq.effects)) {
    return { atkPct: 0, hpPct: 0, defPct: 0, aspd: 0, block: 0, sideAspd: 0 };
  }
  let atkPct = 0;
  let hpPct = 0;
  let defPct = 0;
  let aspd = 0;
  let block = 0;
  let sideAspd = 0;

  for (const eff of eq.effects) {
    const p = eff.params || {};
    const k = p.key || "";
    if (k === "attr_common_global_buff") {
      if (typeof p.def === "number") defPct += p.def;
      if (typeof p.atk === "number") atkPct += p.atk;
      if (typeof p.max_hp === "number") hpPct += p.max_hp;
      if (typeof p.attack_speed === "number") aspd += p.attack_speed;
      if (typeof p.block_cnt === "number") block += p.block_cnt;
    } else if (k === "act1autochess_equip_acarm044_global_buff") {
      // 加速维式重锤：攻速 +30
      if (typeof p.attack_speed === "number") aspd += p.attack_speed;
    } else if (k === "act1autochess_equip_acarm049_global_buff") {
      // 歌利亚头盔
      hpPct += (p.init_max_hp || 0) + (frontEmpty ? (p.ex_max_hp || 0) : 0);
    } else if (k === "act1autochess_equip_acarm056_global_buff") {
      // 不屈弹射器
      if (typeof p.max_hp === "number") hpPct += p.max_hp;
    } else if (k === "act3autochess_equip_acarm127_global_buff") {
      // 雪祀之衣
      if (typeof p.block_cnt === "number") block += p.block_cnt;
    } else if (k === "act3autochess_equip_acarm138_global_buff") {
      // 乌萨斯呼吸器（初始1层）
      if (typeof p.block_cnt_cell === "number") block += p.block_cnt_cell;
      if (typeof p.atk_cell === "number") atkPct += p.atk_cell;
    } else if (k === "act3autochess_equip_acarm141_global_buff") {
      // 佣兵名牌：每有一种激活的盟约，攻/血 +6%/+12%（最多8次）
      const layers = Math.min(p.max_layer || 8, Math.max(0, activeBondCount));
      if (typeof p.atk === "number") atkPct += p.atk * layers;
      if (typeof p.hp === "number") hpPct += p.hp * layers;
    } else if (k === "act3autochess_equip_acarm147_global_buff") {
      // 不退者力场 / 卫护系统
      if (typeof p.block_cnt === "number") block += p.block_cnt;
    } else if (k === "act3autochess_equip_acarm153_global_buff") {
      // 汲取者之心 / 汲取者之镰
      if (typeof p.atk === "number") atkPct += p.atk;
      if (typeof p.attack_speed === "number") aspd += p.attack_speed;
    } else if (k === "act2autochess_equip_acarm121_ability") {
      // 叙拉古正装：左右两侧友方攻速
      if (typeof p.attack_speed === "number") sideAspd += p.attack_speed;
    }
  }
  return { atkPct, hpPct, defPct, aspd, block, sideAspd };
}

export function aegirEquipLabel(eqId) {
  const eq = AEGIR_EQUIP_MAP.get(eqId);
  if (!eq) return eqId;
  const suffix = eqId.endsWith("_e_b") ? "(进)" : eq.tier < 5 && eqId.endsWith("_e_a") ? "(普)" : "";
  return `${eq.name}${suffix}`;
}

const AEGIR_CURATED_TAG_MAP = new Map(AEGIR_CURATED_EQUIPS.map((c) => [c.id, c.tag]));
const AEGIR_FEATURED_EQUIP_IDS = [
  AEGIR_ISOMORPHISM_ID,
  "chess_item_3_02_e_b",
  "chess_item_3_02_e_a",
  "chess_item_6_08_e_a",
  "chess_item_6_12_e_a",
  "chess_item_3_06_e_b",
  "chess_item_3_06_e_a",
  "chess_item_2_10_e_b",
  "chess_item_2_10_e_a",
];
const AEGIR_TIER_NAMES = {
  6: "Ⅵ阶装备",
  5: "Ⅴ阶装备",
  4: "Ⅳ阶装备",
  3: "Ⅲ阶装备",
  2: "Ⅱ阶装备",
  1: "Ⅰ阶装备",
};

function aegirShortEquipDesc(eq) {
  if (!eq) return "";
  if (eq.id === AEGIR_ISOMORPHISM_ID) return "配信物转职";
  if (AEGIR_CURATED_TAG_MAP.has(eq.id)) return AEGIR_CURATED_TAG_MAP.get(eq.id);
  const raw = String(eq.description || "").replace(/\s+/g, " ").trim();
  if (!raw) return eq.grantsBond ? `转职：${AEGIR_BOND_MAP.get(eq.grantsBond)?.name || eq.grantsBond}` : "";
  const firstClause = raw.split(/[；。\n]/)[0].trim();
  const compact = firstClause.length > 22 ? `${firstClause.slice(0, 22)}…` : firstClause;
  return compact;
}

let _cachedAllEquipOptions = null;

const AEGIR_EQUIP_ICON_FILES = {
  chess_item_1_01: "victoria_hammer.webp",
  chess_item_1_02: "stead_shield.webp",
  chess_item_1_03: "chess_item_1_03_e_a.webp",
  chess_item_1_04: "chess_item_1_04_e_a.webp",
  chess_item_1_05: "originium_solvent.webp",
  chess_item_1_06: "iridescent_drink.webp",
  chess_item_1_07: "snow_robe.webp",
  chess_item_2_01: "indom_launcher.webp",
  chess_item_2_02: "chess_item_2_02_e_a.webp",
  chess_item_2_03: "victoria_tremble.webp",
  chess_item_2_04: "sargon_tea.webp",
  chess_item_2_05: "chess_item_2_05_e_a.webp",
  chess_item_2_06: "chess_item_2_06_e_a.webp",
  chess_item_2_07: "chess_item_2_07_e_a.webp",
  chess_item_2_08: "recommendation_letter.webp",
  chess_item_2_09: "doc_medkit.webp",
  chess_item_2_10: "skillful_gloves.webp",
  chess_item_3_01: "siracusa_suit.webp",
  chess_item_3_02: "preci_scope.webp",
  chess_item_3_03: "yan_dagger.webp",
  chess_item_3_04: "swift_rations.webp",
  chess_item_3_05: "goliath_helmet.webp",
  chess_item_3_06: "egir_blade.webp",
  chess_item_3_07: "arcane_circle.webp",
  chess_item_3_08: "victoria_sturdy.webp",
  chess_item_3_09: "victoria_haste.webp",
  chess_item_3_10: "raid_grenade.webp",
  chess_item_3_11: "chess_item_3_11_e_a.webp",
  chess_item_3_12: "ursus_respirator.webp",
  chess_item_3_13: "multipurpose_supplement.webp",
  chess_item_3_14: "iberia_blade.webp",
  chess_item_3_15: "chess_item_3_15_e_a.webp",
  chess_item_3_16: "retainer_shield.webp",
  chess_item_4_01: "chess_item_4_01_e_a.webp",
  chess_item_4_02: "buzzer.webp",
  chess_item_4_03: "camouflage.webp",
  chess_item_4_04: "kaz_flag.webp",
  chess_item_4_05: "victoria_burn.webp",
  chess_item_4_07: "shield_drone.webp",
  chess_item_4_08: "m3_armor.webp",
  chess_item_4_09: "lethania_drum.webp",
  chess_item_4_10: "kjerag_ice.webp",
  chess_item_4_11: "pocket_watch.webp",
  chess_item_4_12: "expeller_baton.webp",
  chess_item_4_13: "kinetic_hand_crossbow.webp",
  chess_item_4_14: "drainer_beak.webp",
  chess_item_4_15: "chess_item_4_15_e_a.webp",
  chess_item_5_01: "dual_arm.webp",
  chess_item_5_02: "chess_item_5_02_e_a.webp",
  chess_item_5_03: "chess_item_5_03_e_a.webp",
  chess_item_5_04: "doctor_projection.webp",
  chess_item_5_05: "pegasus_helm.webp",
  chess_item_5_06: "chess_item_5_06_e_a.webp",
  chess_item_5_07: "victoria_electric.webp",
  chess_item_5_08: "mercenary_tag.webp",
  chess_item_5_09: "chess_item_5_09_e_a.webp",
  chess_item_5_10: "bottled_reaction.webp",
  chess_item_5_11: "retainer_field.webp",
  chess_item_5_12: "expeller_gas.webp",
  chess_item_6_01: "pegasus_lance.webp",
  chess_item_6_02: "chess_item_6_02_e_a.webp",
  chess_item_6_03: "isomorphism.webp",
  chess_item_6_05: "expeller_gear.webp",
  chess_item_6_06: "retainer_system.webp",
  chess_item_6_07: "kinetic_accelerator.webp",
  chess_item_6_08: "kinetic_crossbow.webp",
  chess_item_6_09: "drainer_heart.webp",
  chess_item_6_10: "drainer_scythe.webp",
  chess_item_6_11: "victoria_ultimate.webp",
  chess_item_6_12: "pegasus_glory.webp",
};

export function aegirEquipIcon(eqId) {
  if (!eqId) return "";
  const base = String(eqId).replace(/_e_[ab]$/, "");
  const file = AEGIR_EQUIP_ICON_FILES[base];
  return file ? `./assets/equipment/${file}` : "";
}

export function aegirEquipVariantPair(eqId) {
  if (!eqId) return null;
  const base = String(eqId).replace(/_e_[ab]$/, "");
  const baseId = `${base}_e_a`;
  const advancedId = `${base}_e_b`;
  if (AEGIR_EQUIP_MAP.has(baseId) && AEGIR_EQUIP_MAP.has(advancedId)) {
    return { baseId, advancedId };
  }
  return null;
}

export function aegirEquipShortDesc(eqId) {
  return aegirShortEquipDesc(AEGIR_EQUIP_MAP.get(eqId));
}

export function aegirBuildAllEquipmentOptions() {
  if (_cachedAllEquipOptions) return _cachedAllEquipOptions;
  const featuredSet = new Set(AEGIR_FEATURED_EQUIP_IDS);
  const toOption = (eq, group) => {
    const label = aegirEquipLabel(eq.id);
    const bondName = eq.grantsBond ? (AEGIR_BOND_MAP.get(eq.grantsBond)?.name || "") : "";
    const search = `${label} ${eq.name} ${bondName} ${eq.description || ""} ${eq.tier}阶`;
    const icon = aegirEquipIcon(eq.id);
    return [eq.id, label, group, search, icon];
  };

  const opts = [["", "无装备", ""]];
  for (const id of AEGIR_FEATURED_EQUIP_IDS) {
    const eq = AEGIR_EQUIP_MAP.get(id);
    if (eq) opts.push(toOption(eq, "转职 / 常用输出"));
  }
  const rest = GAME_DATA.equipment
    .filter((eq) => !featuredSet.has(eq.id))
    .slice()
    .sort((a, b) => (b.tier - a.tier) || a.name.localeCompare(b.name, "zh-CN") || a.id.localeCompare(b.id));
  for (const eq of rest) {
    const group = AEGIR_TIER_NAMES[eq.tier] || `${eq.tier}阶装备`;
    opts.push(toOption(eq, group));
  }
  _cachedAllEquipOptions = opts;
  return opts;
}

export function aegirToggleTransfer(equipmentList, bondId, eliteEquip = false) {
  const cur = Array.isArray(equipmentList) ? [...equipmentList] : [];
  const grantInfo = AEGIR_BOND_GRANT_EQUIPS.get(bondId);
  if (!grantInfo) return cur;

  const hasIso = cur.includes(AEGIR_ISOMORPHISM_ID);
  const existingGrantIdx = cur.findIndex((id) => AEGIR_EQUIP_MAP.get(id)?.grantsBond === bondId);
  if (hasIso && existingGrantIdx >= 0) {
    // Remove transfer
    return cur.filter((id) => id !== AEGIR_ISOMORPHISM_ID && id !== cur[existingGrantIdx]);
  }
  const chosenGrant = (eliteEquip && grantInfo.elite) || grantInfo.normal || grantInfo.all[0];
  return [AEGIR_ISOMORPHISM_ID, chosenGrant];
}

export function aegirDefaultModuleFor(opId, quality = "elite") {
  const op = aegirGetOperator(opId);
  const st = aegirGetOpStats(opId);
  if (!op || !st) return { moduleCode: null, moduleLevel: 0 };
  const maxLv = getMaxModuleLevel(op.tier, quality === "elite" ? "elite" : "normal");
  if (maxLv <= 0 || !st.mods.length) return { moduleCode: null, moduleLevel: 0 };
  const preferred = AEGIR_OPERATOR_META[opId]?.defaultModule;
  const mod = (preferred && st.mods.find((m) => m.code === preferred)) || st.mods[0];
  return { moduleCode: mod.code, moduleLevel: maxLv };
}

export function aegirCreateUnit(opId, overrides = {}) {
  const op = aegirGetOperator(opId);
  if (!op) return null;
  const quality = overrides.quality === "initial" ? "initial" : "elite";
  const isConfigurable = AEGIR_CONFIGURABLE_SET.has(opId);
  const defMod = isConfigurable ? aegirDefaultModuleFor(opId, quality) : { moduleCode: null, moduleLevel: 0 };
  return {
    uid: overrides.uid || `u_${opId}_${Math.random().toString(36).slice(2, 7)}`,
    opId,
    quality,
    zone: overrides.zone === "bench" ? "bench" : "board",
    x: Number.isInteger(overrides.x) ? overrides.x : null,
    y: Number.isInteger(overrides.y) ? overrides.y : null,
    facing: Object.prototype.hasOwnProperty.call(AEGIR_DIRECTIONS, overrides.facing) ? overrides.facing : "right",
    cultivate: Object.prototype.hasOwnProperty.call(CULTIVATE_PRESETS, overrides.cultivate) ? overrides.cultivate : "e2_60",
    potential: Number.isInteger(overrides.potential) ? Math.max(1, Math.min(6, overrides.potential)) : 1,
    moduleCode: overrides.moduleCode !== undefined ? overrides.moduleCode : defMod.moduleCode,
    moduleLevel: Number.isInteger(overrides.moduleLevel) ? overrides.moduleLevel : defMod.moduleLevel,
    equipment: Array.isArray(overrides.equipment) ? overrides.equipment.filter((id) => AEGIR_EQUIP_MAP.has(id)).slice(0, 2) : [],
    pinPos: Boolean(overrides.pinPos),
    pinFacing: Boolean(overrides.pinFacing),
    traitAtkScale: typeof overrides.traitAtkScale === "number" && overrides.traitAtkScale > 0 ? overrides.traitAtkScale : 1,
  };
}

export function aegirGetHighAtkFeeders() {
  return GAME_DATA.operators
    .filter((op) => !AEGIR_CORE_SET.has(op.id) && OP_STATS[op.id])
    .map((op) => ({
      op,
      eliteAtk: OP_STATS[op.id].elite.atk,
      normalAtk: OP_STATS[op.id].normal.atk,
    }))
    .sort((a, b) => b.eliteAtk - a.eliteAtk);
}
