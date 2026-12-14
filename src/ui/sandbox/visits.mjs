const VISITOR_ID_KEY = "arkwei_visitor_id_v1";
const LOCAL_VISITS_KEY = "arkwei_local_visits_v1";

const VISIT_ICONS = {
  pv: `<svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="M1.5 8s2.4-4.2 6.5-4.2S14.5 8 14.5 8s-2.4 4.2-6.5 4.2S1.5 8 1.5 8Z"/><circle cx="8" cy="8" r="1.9"/></svg>`,
  uv: `<svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><circle cx="6.2" cy="5.2" r="2.2"/><path d="M2.2 13a4 4 0 0 1 8 0"/><circle cx="11.2" cy="5.8" r="1.7"/><path d="M10.8 13h3a2.8 2.8 0 0 0-2.6-3.1"/></svg>`,
};

function getOrCreateVisitorId() {
  try {
    const storage = window.localStorage;
    const existing = storage?.getItem(VISITOR_ID_KEY);
    if (existing && /^[A-Za-z0-9._:-]{8,128}$/.test(existing)) return existing;
    const generated =
      globalThis.crypto?.randomUUID?.() ??
      `v_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 12)}`;
    storage?.setItem(VISITOR_ID_KEY, generated);
    return generated;
  } catch {
    return "";
  }
}

export function recordLocalVisit(storage) {
  let pv = 0;
  let uv = 1;
  try {
    const raw = storage?.getItem(LOCAL_VISITS_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Number.isInteger(parsed?.pv) && parsed.pv >= 0) pv = parsed.pv;
      if (Number.isInteger(parsed?.uv) && parsed.uv >= 1) uv = parsed.uv;
    }
    pv += 1;
    storage?.setItem(LOCAL_VISITS_KEY, JSON.stringify({ pv, uv }));
  } catch {
    pv = 1;
    uv = 1;
  }
  return { pv, uv };
}

export function formatVisitNumber(value) {
  return Number.isInteger(value) && value >= 0 ? value.toLocaleString("zh-CN") : "--";
}

export function parseVisitStats(payload) {
  const { pv, uv } = payload ?? {};
  if (!Number.isSafeInteger(pv) || pv < 0 || !Number.isSafeInteger(uv) || uv < 0) {
    throw new Error("Invalid visit statistics payload");
  }
  return { pv, uv };
}

export function bindVisits() {
  const button = document.getElementById("visit-counter");
  if (!button) return;
  const endpoint = document.querySelector('meta[name="arkwei-visits-endpoint"]')?.content?.trim();
  const iconEl = button.querySelector(".visit-pill-icon");
  const labelEl = button.querySelector(".visit-pill-label");
  const valueEl = button.querySelector(".visit-pill-value");
  let stats = endpoint ? null : recordLocalVisit(window.localStorage);
  let mode = "pv";
  let status = endpoint ? "loading" : "ready";

  function render() {
    const isUv = mode === "uv";
    const formatted = formatVisitNumber(stats?.[mode]);
    button.dataset.state = status;
    button.dataset.metric = mode;
    button.setAttribute("aria-pressed", String(isUv));
    if (iconEl) iconEl.innerHTML = isUv ? VISIT_ICONS.uv : VISIT_ICONS.pv;
    if (labelEl) labelEl.textContent = isUv ? "访客" : "访问";
    if (valueEl) valueEl.textContent = formatted;
    let summary;
    if (status === "loading") {
      summary = "正在获取访问统计…";
    } else if (status === "error") {
      summary = "访问统计暂不可用，点击重试";
    } else {
      const prefix = endpoint ? "" : "本地预览计数 · ";
      summary = isUv
        ? `${prefix}独立访客数 (UV) ${formatted}，点击切换总访问量 (PV)`
        : `${prefix}总访问量 (PV) ${formatted}，点击切换独立访客数 (UV)`;
    }
    button.title = summary;
    button.setAttribute("aria-label", summary);
  }

  async function reportVisit() {
    status = "loading";
    render();
    try {
      const visitorId = getOrCreateVisitorId();
      const response = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(visitorId ? { visitorId } : {}),
        signal: AbortSignal.timeout(8000),
      });
      if (!response.ok) throw new Error(`Visits HTTP ${response.status}`);
      stats = parseVisitStats(await response.json());
      status = "ready";
    } catch {
      status = "error";
    }
    render();
  }

  button.addEventListener("click", () => {
    if (status === "error") {
      void reportVisit();
      return;
    }
    if (status !== "ready") return;
    mode = mode === "pv" ? "uv" : "pv";
    render();
  });
  if (endpoint) void reportVisit();
  else render();
}
