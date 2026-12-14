import { operatorAvatar, escapeHtml } from "../live-logic.mjs";
import { renderRewards, renderStacks } from "../sidebar.mjs?v=12";
import { calculateRoundRewards } from "../vendor/arkwei-core/rewards.mjs";

export const desktop = typeof window !== "undefined" && window.parent !== window ? window.parent.arkWeiSandbox : null;
if (desktop) {
  document.documentElement.dataset.desktop = "";
  document.documentElement.dataset.theme = desktop.theme();
}

export function sandboxAvatar(id, fallback) {
  return desktop ? operatorAvatar(id) : fallback;
}

export function normalizePresets(presets, normalizeState) {
  return presets.map(preset => ({ ...preset, state: normalizeState(preset.state) }));
}

// Keep settlement visible while changing gear, without opening the full results sheet.
export function renderSidebarRewards(sim, state) {
  const rewards = calculateRoundRewards(sim, state);
  return '<div class="sidebar-settlement">' + renderRewards(rewards, {compact: true, sim, live: state}) + '</div>';
}

export function renderAegirSummary(sim, uid, dps) {
  const report = sim.finalReports.get(uid);
  const fmt = amount => Math.round(amount).toLocaleString("zh-CN");
  const row = (label, value) => '<div class="reward-flat-item"><span>' + escapeHtml(label) + '</span><b>' + escapeHtml(value) + '</b></div>';
  return `<div class="sidebar-settlement"><section class="surface-card">
    <header class="card-header"><h2 class="card-title">吞噬结算</h2><b>+${fmt(sim.totalAegirStacksGained)} 层</b></header>
    ${row("全队总攻", fmt(sim.teamTotalEffectiveAtk))}
    ${report ? row("克莱门莎 · 终态攻击", fmt(report.effectiveTotalAtk)) +
      row("自身 + 吞噬 + 鼓舞", [report.ownPanelAtk, report.devourFinalAtk, report.inspireReceived].map(fmt).join(" + ")) +
      (dps ? row("空白木桩 DPS（估算）", fmt(dps.dps)) : "")
      : '<span class="muted">部署克莱门莎后可查看木桩 DPS</span>'}
  </section></div>`;
}

export function renderDesktopResults(sim, state) {
  return `<div class="desktop-results">${renderStacks(sim)}${renderRewards(calculateRoundRewards(sim, state), { all: true })}</div>`;
}
