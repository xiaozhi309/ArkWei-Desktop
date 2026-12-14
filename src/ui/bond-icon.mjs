import { escapeHtml as esc } from "./live-logic.mjs?v=2";

const RING_RADIUS = 45;
const RING_CIRCUMFERENCE = 2 * Math.PI * RING_RADIUS;
const COVENANT_BASE = typeof globalThis.location !== "undefined"
  ? new URL("./assets/covenants/", import.meta.url).href
  : "./assets/covenants/";

function clamp01(value) {
  const num = Number(value);
  if (!Number.isFinite(num)) return 0;
  return Math.max(0, Math.min(1, num));
}

function renderRingSvg({ tier = 0, active = false, progress = null, showTicks = true }) {
  const isOn = active || tier > 0;
  const hasTier2 = tier >= 2;
  const hasTier1 = tier === 1 || (tier === 0 && isOn);
  const gapDeg = hasTier2 ? 36 : 24;
  const arcLen = RING_CIRCUMFERENCE * ((360 - gapDeg) / 360);
  const startAngle = -90 + gapDeg / 2;
  const fillRatio = progress == null ? (isOn ? 1 : 0) : clamp01(progress);
  const fillLen = arcLen * fillRatio;

  const ticks = !showTicks ? "" : hasTier2
    ? '<rect x="43.4" y="1" width="4.4" height="15" rx="1.6" class="bond-tick" /><rect x="52.2" y="1" width="4.4" height="15" rx="1.6" class="bond-tick" />'
    : hasTier1
      ? '<rect x="47.6" y="1" width="4.8" height="15" rx="1.8" class="bond-tick" />'
      : "";

  return `<svg class="bond-ring" viewBox="0 0 100 100" aria-hidden="true">
    <circle cx="50" cy="50" r="${RING_RADIUS}" class="bond-ring-track"
      stroke-dasharray="${arcLen.toFixed(2)} ${RING_CIRCUMFERENCE.toFixed(2)}"
      transform="rotate(${startAngle.toFixed(1)} 50 50)" />
    ${fillLen > 0.5 ? `<circle cx="50" cy="50" r="${RING_RADIUS}" class="bond-ring-fill"
      stroke-dasharray="${fillLen.toFixed(2)} ${RING_CIRCUMFERENCE.toFixed(2)}"
      transform="rotate(${startAngle.toFixed(1)} 50 50)" />` : ""}
    ${ticks}
  </svg>`;
}

/**
 * Render a StrongholdAssistant-style circular covenant icon with optional game-HUD outer ring,
 * top I/II tier bars, and bottom-rim stack count.
 */
export function renderBondIcon(bondId, {
  size = 34,
  tier = 0,
  active = false,
  progress = null,
  showRing = false,
  showTicks = true,
  overlayCount = null,
  className = "",
} = {}) {
  const isOn = Boolean(active || tier > 0);
  const resolvedTier = tier > 0 ? tier : isOn ? 1 : 0;
  const hasCount = overlayCount !== null && overlayCount !== undefined && overlayCount !== "";
  const classes = [
    "bond-icon",
    isOn ? "is-on" : "is-off",
    showRing ? "has-ring" : "",
    hasCount ? "has-count" : "",
    className,
  ].filter(Boolean).join(" ");

  return `<span class="${classes}" data-tier="${resolvedTier}" style="--s:${size}px">
    <span class="bond-disc">
      ${showRing ? renderRingSvg({ tier: resolvedTier, active: isOn, progress, showTicks }) : ""}
      <span class="bond-glyph" style="--src:url('${COVENANT_BASE}${esc(bondId)}.webp')"></span>
      ${hasCount ? `<span class="bond-count">${esc(overlayCount)}</span>` : ""}
    </span>
  </span>`;
}
