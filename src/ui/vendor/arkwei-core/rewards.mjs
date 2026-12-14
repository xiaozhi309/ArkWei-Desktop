import { GAME_DATA } from "./data.mjs";
import { EVENT_LABELS, MAX_COVENANT_STACKS } from "./engine.mjs";

const formatNumber = new Intl.NumberFormat("zh-CN", { maximumFractionDigits: 6 });
const formatters = {
  percent: (value) => `${formatNumber.format(value * 100)}%`,
  scale: (value) => `${formatNumber.format(value)} 倍`,
  seconds: (value) => `${formatNumber.format(value)} 秒`,
  flag: (value) => value ? "已生效" : "未生效",
  count: (value) => formatNumber.format(value),
};

function card(bond, source, label, currentValue, endValue, unit = "count") {
  const format = formatters[unit];
  const deltaValue = endValue - currentValue;
  return {
    bondId: bond.id,
    bondName: bond.name,
    source,
    label,
    summary: `${label}：${format(endValue)}`,
    currentText: format(currentValue),
    endText: format(endValue),
    deltaText: unit === "flag"
      ? (deltaValue ? format(endValue) : "无变化")
      : `${deltaValue > 0 ? "+" : deltaValue < 0 ? "−" : ""}${format(Math.abs(deltaValue))}`,
    currentValue,
    endValue,
    deltaValue,
    toNextTier: null,
    isRangeEstimate: false,
  };
}

function indexLedger(ledger) {
  const rowsByBond = new Map();
  for (const entry of ledger) {
    for (const id of entry.appliedBonds) {
      if (!rowsByBond.has(id)) rowsByBond.set(id, []);
      rowsByBond.get(id).push(entry);
    }
  }
  return rowsByBond;
}

function stackSummary(simResult, bond, rows) {
  const { active, activationCount, initial, prepGain, battlePerm, battleTemp, totalGain, cumulative } =
    simResult.summaryByBond[bond.id];
  let rawPrepPermanent = 0;
  let rawBattlePermanent = 0;
  let capped = false;
  for (const entry of rows) {
    if (entry.phase === "battle") rawBattlePermanent += entry.permanent ?? 0;
    else rawPrepPermanent += entry.permanent ?? 0;
    if (entry.cappedGains?.[bond.id]) capped = true;
  }
  return {
    bondId: bond.id,
    name: bond.name,
    category: bond.category,
    active,
    activationCount,
    minimum: bond.minimum,
    stackable: bond.stackable,
    initial,
    prepGain,
    battlePerm,
    battleTemp,
    totalGain,
    endDisplayStacks: cumulative,
    endRawPermanent: initial + rawPrepPermanent + rawBattlePermanent,
    rawPrepPermanent,
    rawBattlePermanent,
    capped: bond.stackable && (capped || cumulative >= MAX_COVENANT_STACKS),
  };
}

function tier(start, end, step) {
  return {
    triggers: Math.floor(end / step) - Math.floor(start / step),
    toNextTier: step - (end % step),
  };
}

function tierCard(bond, source, label, effect, { triggers, toNextTier, minTriggers = triggers, maxTriggers = triggers }) {
  const { layer: step, count } = effect;
  const isRangeEstimate = triggers === null;
  const amount = isRangeEstimate ? null : triggers * count;
  const minAmount = minTriggers * count;
  const maxAmount = maxTriggers * count;
  const result = card(bond, source, label, 0, amount ?? minAmount);
  if (isRangeEstimate) {
    const value = minAmount === maxAmount ? String(minAmount) : `${minAmount}–${maxAmount}`;
    Object.assign(result, {
      endText: value,
      deltaText: `+${value}`,
      summary: `${label}：${value}（估算）`,
      endValue: null,
      deltaValue: null,
    });
  }
  return { ...result, step, triggers, amount, minTriggers, maxTriggers, minAmount, maxAmount, toNextTier, isRangeEstimate };
}

function visionReward(bond, stacks, round, remainder) {
  const { params } = bond.effects.find((effect) => effect.key === "bond_layer_gain_coin");
  const step = params.layer;
  // A convert row records permanent credit after battle and debits the original temporary stacks.
  const eligibleRawGain = round >= 15 ? 0 : stacks.rawPrepPermanent + (round === 14 ? 0 : stacks.rawBattlePermanent);
  let progress;
  let nextRemainder = null;
  if (round >= 15) {
    progress = { triggers: 0, toNextTier: null };
  } else if (stacks.initial >= MAX_COVENANT_STACKS) {
    if (Number.isInteger(remainder) && remainder >= 0 && remainder < step) {
      nextRemainder = (remainder + eligibleRawGain) % step;
      progress = tier(remainder, remainder + eligibleRawGain, step);
    } else {
      progress = {
        triggers: null,
        toNextTier: null,
        minTriggers: Math.floor(eligibleRawGain / step),
        maxTriggers: Math.floor((step - 1 + eligibleRawGain) / step),
      };
    }
  } else {
    const end = stacks.initial + eligibleRawGain;
    progress = tier(stacks.initial, end, step);
    nextRemainder = end % step;
  }
  const result = tierCard(bond, "economy", "资金", params, progress);
  const reason = round >= 15 ? "第 15 回合收官，不计远见发钱"
    : round === 14 ? "第 14 回合仅非战斗永久层数计入资金" : null;
  return {
    ...result,
    summary: reason ? `${result.summary}（${reason}）` : result.summary,
    eligibleRawGain,
    gold: result.amount,
    minGold: result.minAmount,
    maxGold: result.maxAmount,
    nextRemainder,
    reason,
  };
}

function covenantStats(bond, stacks, phaseCount, endPermanent) {
  const stats = [];
  const milestones = [];
  const params = Object.assign({}, ...bond.effects.map((effect) => effect.params));
  // The two Investor rows use the same parameter names for distinct tiers.
  const [firstEffect, secondEffect] = bond.effects;
  const powerCount = params.power_bond_char_cnt ?? params.ex_char_cnt;
  const powered = stacks.active && phaseCount >= powerCount;
  const start = stacks.initial;
  const end = stacks.endDisplayStacks;

  function stat(label, value, unit, enabled = stacks.active, endStacks = end) {
    const result = card(bond, "combatStats", label, enabled ? value(start) : 0, enabled ? value(endStacks) : 0, unit);
    if (!enabled) {
      result.currentText = result.endText = "未生效";
      result.summary = `${label}：未生效`;
    }
    stats.push(result);
  }

  function fixed(label, value, unit, enabled = stacks.active) {
    stat(label, () => value, unit, enabled);
  }

  function linear(label, base, per, unit, enabled = stacks.active, min = -Infinity, max = Infinity) {
    stat(label, (layers) => Math.max(min, Math.min(max, params[base] + params[per] * layers)), unit, enabled);
  }

  function milestone(label, threshold, endStacks = end, enabled = stacks.active) {
    const alreadyReached = enabled && start >= threshold;
    const reached = enabled && endStacks >= threshold;
    milestones.push({
      ...card(bond, "milestones", label, Number(alreadyReached), Number(reached), "flag"),
      threshold,
      reached,
      crossedThisRound: reached && !alreadyReached,
      remaining: Math.max(0, threshold - endStacks),
    });
  }

  if (powerCount !== undefined) {
    milestones.push({
      ...card(bond, "milestones", `${powerCount} 人强化`, Number(powered), Number(powered), "flag"),
      threshold: powerCount,
      reached: powered,
      crossedThisRound: false,
      remaining: Math.max(0, powerCount - phaseCount),
    });
  }

  switch (bond.id) {
    case "yanShip":
      linear("攻击力", "atk_base", "atk_per_stack", "percent");
      linear("随机元素损伤倍率", "ex_atk_scale_base", "ex_atk_scale_per_stack", "scale", powered, 0, params.ex_atk_scale_max);
      linear("敌人元素损伤恢复速度", "ep_break_recover_speed_base", "ep_break_recover_speed_per_stack", "percent", powered, 0, params.ep_break_recover_speed_max);
      break;
    case "sargonShip": {
      const slow = "act3autochess_bond_eff_sargon_power[tile_buff][slow]";
      const damage = "act3autochess_bond_eff_sargon_power[tile_buff][mag_damage]";
      const skillDamage = "act3autochess_bond_eff_sargon_power[tile_buff][mag_damage_2]";
      fixed("每层攻击速度", params.base_attack_speed);
      fixed("攻速加成叠加上限", params.max_buff_stack_cnt);
      linear("攻速加成持续时间", "base_time", "time_per_stack", "seconds");
      linear("流沙迟钝", `${slow}.slow_base`, `${slow}.slow_per_stack`, "percent", powered, 0, params[`${slow}.slow_max`]);
      linear("流沙法术伤害", `${damage}.magic_damage_base`, `${damage}.magic_damage_per_stack`, "count", powered, 0, params[`${damage}.magic_damage_max`]);
      linear("技能期间流沙每秒法术伤害", `${skillDamage}.magic_damage_base`, `${skillDamage}.magic_damage_per_stack`, "count", powered, 0, params[`${skillDamage}.magic_damage_max`]);
      fixed("流沙伤害间隔", params[`${damage}.interval`], "seconds", powered);
      fixed("流沙束缚时间", params[`${damage}.unmovable_duration`], "seconds", powered);
      break;
    }
    case "victoriaShip":
      linear("携带装备时伤害倍率", "base_damage_scale", "damage_scale_per_stack", "scale");
      fixed("每件装备攻击力", params.atk_normal_equip, "percent", powered);
      fixed("每件进阶装备额外攻击力", params.atk_golden_equip, "percent", powered);
      break;
    case "kjeragShip":
      fixed("伤害倍率", params.base_damage_scale, "scale");
      linear("对寒冷或冻结敌人额外伤害倍率", "base_ex_damage_scale", "ex_damage_scale_per_stack", "scale");
      linear("寒风持续时间", "bond_eff_kjerag[storm].base_time", "bond_eff_kjerag[storm].time_per_stack", "seconds", powered);
      fixed("寒风间隔", params["bond_eff_kjerag[storm].interval"], "seconds", powered);
      break;
    case "egirShip":
      linear("生命值", "base_max_hp", "max_hp_per_stack", "percent");
      fixed("吞噬物理伤害", params.damage_value);
      fixed("可首次复活的干员数", params.max_free_respawn_cnt, "count", powered);
      break;
    case "siracusaShip":
      linear("部署后攻击速度", "base_attack_speed", "attack_speed_per_stack", "count");
      linear("部署后攻速加成持续时间", "base_duration", "duration_per_stack", "seconds");
      linear("部署后隐匿时间", "base_duration", "duration_per_stack", "seconds", powered);
      linear("攻击附带真实伤害", "base_damage", "damage_per_stack", "count", powered);
      fixed("真实伤害触发概率", params.prob, "percent", powered);
      fixed("解除隐匿后触发窗口", params.end_duration, "seconds", powered);
      fixed("恐惧持续时间", params.fear, "seconds", powered);
      break;
    case "kazimierzShip":
      fixed("每次部署攻击力", params.atk_when_born, "percent");
      linear("部署攻击力加成上限", "base_max_atk_when_born", "max_atk_when_born_per_stack", "percent");
      linear("附加真实伤害倍率", "ex_atk_scale_base", "ex_atk_scale_per_stack", "scale", powered, 0, params.ex_atk_scale_max);
      fixed("附加伤害触发窗口", params.ex_damage_duration, "seconds", powered);
      fixed("替补召援", 1, "flag", powered);
      break;
    case "ursusShip":
      linear("攻击力", "atk_base", "atk_per_stack", "percent");
      linear("生命值", "hp_base", "hp_per_stack", "percent");
      fixed("击倒获得临时层数", powered ? params["temp_bond_stack_cnt[power]"] : params.temp_bond_stack_cnt);
      linear("伤害转为生命流失的比例", "damage_one_minus_base", "damage_one_minus_per_stack", "percent", powered, 0, params.damage_one_minus_max);
      fixed("生命流失持续时间", params.bleed_duration, "seconds", powered);
      linear("阻挡时每秒法术伤害倍率", "atk_scale_base", "atk_scale_per_stack", "scale", powered);
      break;
    case "iberiaShip":
      stat("每层持续法术伤害倍率", (layers) => (params.dot_atk_scale_base + params.dot_atk_scale_per_stack * layers) * (powered ? 2 : 1), "scale");
      fixed("持续伤害时间", params.dot_duration, "seconds");
      linear("伤害弹射概率", "prob_base", "prob_per_stack", "percent", powered, 0, 1);
      fixed("弹射法术伤害倍率", params.atk_scale, "scale", powered);
      fixed("弹射半径", params.range_radius, "count", powered);
      fixed("每层移速降低", params["act3autochess_bond_eff_iberia[enemy][speed].move_speed"], "percent", powered);
      fixed("移速降低叠层上限", params["act3autochess_bond_eff_iberia[enemy][speed].max_stack_cnt"], "count", powered);
      fixed("移速降低持续时间", params["act3autochess_bond_eff_iberia[enemy][speed].speed_duration"], "seconds", powered);
      break;
    case "lethaniaShip":
      linear("攻击力", "atk_base", "atk_per_stack", "percent");
      fixed("召唤物上限", powered ? params.summon_cnt_max_2 : params.summon_cnt_max_1);
      linear("召唤概率", "summon_prob_base", "summon_prob_per_stack", "percent", stacks.active, 0, params.summon_prob_max);
      linear("召唤一个乐部的概率", "big_prob_base", "big_prob_per_stack", "percent", powered, 0, params.big_prob_max);
      fixed("友军倒地召唤", 1, "flag", powered);
      break;
    case "preciShip":
      linear("攻击力", "base_atk", "atk_per_stack", "percent");
      fixed("与所有远程干员共享", 1, "flag", powered);
      fixed("防御力穿透", params.power_def_penetrate, "percent", powered);
      fixed("法术抗性穿透", params.power_magic_resist_penetrate, "percent", powered);
      break;
    case "swiftShip":
      linear("技能结束回复技力概率", "base_prob", "prob_per_stack", "percent", stacks.active, 0, 1);
      fixed("迅捷干员回复技力", params.normal_sp);
      stat("全体额外回复技力", (layers) => layers >= params.power_bond_stack_cnt ? params.power_sp : 0);
      milestone("全体额外回复技力", params.power_bond_stack_cnt);
      break;
    case "skillfulShip":
      linear("攻击速度", "base_attack_speed", "attack_speed_per_stack", "count");
      stat("覆盖周围格数", (layers) => layers >= params.power_bond_stack_cnt ? 8 : 4);
      milestone("扩展至周围八格", params.power_bond_stack_cnt);
      break;
    case "steadShip":
      linear("生命值", "base_max_hp", "max_hp_per_stack", "percent");
      fixed("替队友承担伤害", params.damage_resistance, "percent", powered);
      linear("反击法术伤害", "base_damage_value", "damage_value_per_stack", "count", powered);
      fixed("反击间隔", params.cd_duration, "seconds", powered);
      fixed("脆弱幅度", params.damage_scale - 1, "percent", powered);
      fixed("脆弱持续时间", params["weak[limit]"], "seconds", powered);
      break;
    case "deputShip": {
      const { count, layer, more_layer } = secondEffect.params;
      linear("防御力", "base_def", "def_per_stack", "percent");
      fixed("再部署时间变化", params.respawn_time, "percent");
      fixed("休整期结束为已激活盟约加层", phaseCount >= count ? more_layer : layer);
      const reached = stacks.active && phaseCount >= count;
      milestones.push({
        ...card(bond, "milestones", `${count} 人助力强化`, Number(reached), Number(reached), "flag"),
        threshold: count, reached, crossedThisRound: false, remaining: Math.max(0, count - phaseCount),
      });
      break;
    }
    case "visiShip": {
      const { layer_list, discount } = secondEffect.params;
      const thresholds = layer_list.split(",").map(Number);
      stat("永久购买折扣", (layers) => thresholds.filter((threshold) => layers >= threshold).length * discount, "count", true, endPermanent);
      for (const threshold of thresholds) milestone("永久购买折扣", threshold, endPermanent, true);
      break;
    }
    case "miraShip":
      stat("免费刷新概率", (layers) => Math.min(1, params.baseprob + params.prob * layers), "percent", stacks.active, endPermanent);
      milestone("刷新保证出现同阶干员", params.layer, endPermanent);
      break;
    case "investShip":
      stat("获得类特质触发次数", (layers) => layers >= secondEffect.params.layer ? secondEffect.params.count : firstEffect.params.count, "count", stacks.active, endPermanent);
      milestone("获得类特质触发三次", secondEffect.params.layer, endPermanent);
      break;
    case "raidShip":
      linear("突袭攻击力", "base_atk", "atk_per_stack", "percent");
      linear("突袭生命值", "base_max_hp", "max_hp_per_stack", "percent");
      fixed("未攻击触发时间", params.no_attack_duration, "seconds");
      stat("全体攻击速度", (layers) => layers >= params.power_bond_stack_cnt ? params.power_attack_speed : 0);
      milestone("全体攻击速度加成", params.power_bond_stack_cnt);
      break;
    case "indomShip":
      linear("倒地再部署概率", "base_prob", "prob_per_stack", "percent", stacks.active, 0, 1);
      fixed("倒地为全体回复技力", params.sp, "count", powered);
      break;
    case "maniShip":
      fixed("核心盟约激活人数加成", params.count);
      fixed("共享活跃核心盟约效果", 1, "flag");
      break;
    case "emptyShip":
      fixed("物理和法术减伤", params.damage_resistance, "percent");
      fixed("协防干员伤害倍率", params.damage_scale_normal, "scale");
      fixed("精锐协防干员伤害倍率", params.damage_scale_extra, "scale");
      break;
    case "soloShip":
      fixed("攻击力", params.atk, "percent");
      fixed("生命值", params.max_hp, "percent");
      fixed("初始技力", params.sp);
      break;
    case "suntShip":
      fixed("精锐攻击力", params.power_atk, "percent", stacks.active && phaseCount >= params.power_char_cnt);
      fixed("精锐技力消耗倍率", params.sp_ratio, "scale", powered);
      break;
    case "docShip":
      linear("每秒治疗倍率", "heal_base", "heal_per_stack", "scale");
      linear("每秒元素损伤回复倍率", "ep_heal_base", "ep_heal_per_stack", "scale");
      linear("庇护", "damage_res_base", "damage_res_per_stack", "percent", powered);
      break;
    case "arcaneShip":
      linear("附加法术伤害倍率", "atk_base", "atk_per_stack", "scale");
      fixed("每次受伤法术抗性变化", params.magic_res_add, "count", powered);
      linear("法术抗性降低上限", "magic_res_max_base", "magic_res_max_per_stack", "count", powered, params.magic_res_max_min);
      fixed("范围内敌人隐匿失效", 1, "flag", powered);
      break;
  }
  return { stats, milestones };
}

export function calculateRoundRewards(simResult, { round = simResult.round, visionCapRemainder = null } = {}) {
  const cards = { economy: [], equipment: [], combatStats: [], milestones: [] };
  const byBond = {};
  const rowsByBond = indexLedger(simResult.ledger);
  for (const bond of GAME_DATA.bonds) {
    const stacks = stackSummary(simResult, bond, rowsByBond.get(bond.id) ?? []);
    const endPermanent = Math.min(MAX_COVENANT_STACKS, stacks.endRawPermanent);
    const { phaseCount } = simResult.bondViews[bond.id];
    const { stats, milestones } = covenantStats(bond, stacks, phaseCount, endPermanent);
    const equip = bond.effects.find((effect) => effect.key === "bond_layer_added_reward_equip");
    let reward = null;
    if (bond.id === "visiShip") {
      reward = visionReward(bond, stacks, round, visionCapRemainder);
    } else if (equip) {
      const label = bond.id === "victoriaShip" ? "维式重锤" : "谢拉格不融冰";
      reward = tierCard(bond, "equipment", label, equip.params, tier(stacks.initial, endPermanent, equip.params.layer));
    }
    byBond[bond.id] = { ...stacks, phaseCount, endPermanent, stats, milestones, reward };
    if (stacks.active || stacks.initial || stacks.totalGain || rowsByBond.has(bond.id)) {
      cards.combatStats.push(...stats);
      cards.milestones.push(...milestones);
      if (reward) cards[reward.source].push(reward);
    }
  }
  return { round, maxCovenantStacks: MAX_COVENANT_STACKS, byBond, cards };
}

const conditionLabels = {
  ...EVENT_LABELS,
  kills: "击倒敌人",
  start: "战斗开始",
  refresh: "刷新商店",
  prepEnd: "休整结束",
  convert: "战后临时转固定",
};

function ledgerEvent(entry) {
  if (entry.eventKey) return entry.eventKey;
  if (entry.phase === "convert") return "convert";
  if (entry.stageLabel === "乌萨斯击倒(临时)") return "kills";
  if (entry.stageLabel === "策略·崇高牺牲") return "falls";
  if (entry.stageLabel === "盟约·吞噬") return "start";
  if (entry.stageLabel === "刷新商店") return "refresh";
  if (entry.stageLabel.includes("休整结束")) return "prepEnd";
  if (entry.stageLabel.includes("获得")) return "gain";
  return null;
}

function summarizeConditions(rows) {
  const groups = new Map();
  for (const entry of rows) {
    const { phase, stageLabel, uses, reqRawEvents } = entry;
    const eventKey = ledgerEvent(entry);
    const eventLabel = conditionLabels[eventKey] ?? stageLabel;
    const acquisitionCount = eventKey === "gain" ? Number(entry.formulaText?.match(/触发 (\d+) 次/)?.[1] ?? uses) : null;
    const requiredCount = reqRawEvents ?? (eventKey === "gain" ? acquisitionCount
      : entry.eventKey && eventKey !== "start" ? null : uses ?? null);
    const key = JSON.stringify([phase, eventKey, eventLabel, requiredCount]);
    if (!groups.has(key)) {
      const unit = eventKey === "kills" ? "个" : "次";
      const condition = requiredCount === null || eventKey === "start"
        ? eventLabel : `${eventLabel} ≥ ${requiredCount} ${unit}`;
      groups.set(key, { phase, eventKey, eventLabel, requiredCount, condition, actors: [] });
    }
    const actors = groups.get(key).actors;
    const uid = entry.carrierUid ?? entry.actorUid;
    const name = entry.carrierName ?? entry.actorName;
    if (name && !actors.some((actor) => actor.uid === uid && actor.name === name)) actors.push({ uid, name });
  }
  return [...groups.values()];
}

export function summarizeStackConditions(simResult) {
  const rowsByBond = indexLedger(simResult.ledger);
  return GAME_DATA.bonds.flatMap((bond) => {
    const rows = rowsByBond.get(bond.id) ?? [];
    const stacks = stackSummary(simResult, bond, rows);
    return stacks.active || stacks.initial || stacks.totalGain || rows.length
      ? [{ ...stacks, conditions: summarizeConditions(rows) }]
      : [];
  });
}
