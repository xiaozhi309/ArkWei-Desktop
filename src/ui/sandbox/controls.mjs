const CONTROL_ICONS = {
  chevron: '<svg aria-hidden="true" width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="m4 6 4 4 4-4"/></svg>',
  search: '<svg aria-hidden="true" width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"><circle cx="6.8" cy="6.8" r="4"/><path d="m10 10 3.2 3.2"/></svg>',
  clear: '<svg aria-hidden="true" width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="m4.5 4.5 7 7m0-7-7 7"/></svg>',
  check: '<svg aria-hidden="true" width="15" height="15" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="m3.5 8 3 3 6-6"/></svg>',
};

export function escapeHtml(str) {
  return String(str ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

export function bindToolTopbar(noticeId) {
  const topbar = document.getElementById("app-topbar");
  if (!topbar) return;
  const progress = topbar.querySelector(".topbar-progress");
  const notice = document.getElementById(noticeId);
  let frame = 0;

  function sync() {
    frame = 0;
    const { scrollY, innerHeight } = window;
    const scrollable = document.documentElement.scrollHeight - innerHeight;
    const ratio = scrollable > 0 ? Math.min(1, Math.max(0, scrollY / scrollable)) : 0;
    topbar.classList.toggle("is-scrolled", scrollY > 8);
    if (progress) progress.style.transform = `scaleX(${ratio.toFixed(4)})`;
    document.body.style.setProperty("--tool-topbar-height", `${topbar.offsetHeight}px`);
    notice?.style.setProperty("--topbar-bottom", `${topbar.getBoundingClientRect().bottom}px`);
  }

  function schedule() {
    if (!frame) frame = window.requestAnimationFrame(sync);
  }

  window.addEventListener("scroll", schedule, { passive: true });
  window.addEventListener("resize", schedule, { passive: true });
  if (window.ResizeObserver) {
    const observer = new ResizeObserver(schedule);
    observer.observe(topbar);
    observer.observe(topbar.parentElement);
  }
  sync();
}

export function renderSearchField(id, label, value = "") {
  return `
    <div class="search-field">
      <span class="search-icon">${CONTROL_ICONS.search}</span>
      <input id="${id}" class="input" type="search" aria-label="${label}" placeholder="${label}"
        autocomplete="off" value="${escapeHtml(value)}" />
      <button type="button" class="search-clear" data-clear-search aria-label="清空搜索" ${value ? "" : "hidden"}>
        ${CONTROL_ICONS.clear}
      </button>
    </div>`;
}

export function renderNumberField(id, binding, value, min, max, label, disabled = false, placeholder = "") {
  return `<input id="${id}" class="input number-field" type="text" inputmode="numeric" autocomplete="off"
    role="spinbutton" aria-label="${label}" aria-valuemin="${min}" aria-valuemax="${max}"
    ${value == null ? "" : `aria-valuenow="${value}"`}
    data-number="${binding}" data-min="${min}" data-max="${max}" value="${value ?? ""}"
    ${placeholder ? `placeholder="${escapeHtml(placeholder)}"` : ""} ${disabled ? "disabled" : ""} />`;
}

export function renderStepper(id, binding, value, min, max, label, compact = false) {
  const step = (delta, symbol, disabled, verb) => `
    <button type="button" data-action="step-number" data-delta="${delta}" data-field="${id}"
      aria-label="${verb}${label}" ${disabled ? "disabled" : ""}>${symbol}</button>`;
  return `
    <div class="stepper ${compact ? "stepper-compact" : ""}">
      ${step(-1, "−", value <= min, "减少")}
      ${renderNumberField(id, binding, value, min, max, label)}
      ${step(1, "+", value >= max, "增加")}
    </div>`;
}

export function renderDisclosure(key, label, open, body) {
  return `
    <div class="disclosure" data-disclosure="${key}" data-open="${open}">
      <button type="button" id="fold-${key}" class="disclosure-trigger" data-action="toggle-disclosure"
        aria-controls="panel-${key}" aria-expanded="${open}">
        <span>${label}</span>${CONTROL_ICONS.chevron}
      </button>
      <div class="disclosure-panel" id="panel-${key}" role="region" aria-labelledby="fold-${key}" ${open ? "" : "inert"}>
        <div class="disclosure-clip"><div class="disclosure-body">${body}</div></div>
      </div>
    </div>`;
}

const customSelects = new Map();
let openSelect = null;

export function renderCustomSelect(id, label, value, options, { search = false, change = id, placeholder = "请选择", triggerContent, disabled = false } = {}) {
  const normalized = options.map(([id, label, group = "", keywords = "", icon = ""]) => ({ id, label, group, keywords, icon }));
  const selected = normalized.find((option) => option.id === String(value));
  customSelects.set(id, { options: normalized, selected, search, change });
  return `<button type="button" id="${id}" class="${triggerContent ? "select-trigger equip-slot-trigger" : "select-trigger"}" data-custom-select
    aria-label="${escapeHtml(selected ? `${label}：${selected.label}` : label)}" aria-haspopup="listbox"
    aria-expanded="false" aria-controls="control-options" ${disabled ? "disabled" : ""}>
    ${triggerContent ?? `<span>${escapeHtml(selected?.label || placeholder)}</span>${CONTROL_ICONS.chevron}`}
  </button>`;
}

export function closeCustomSelect(restoreFocus = false) {
  if (!openSelect) return;
  const { trigger, panel } = openSelect;
  openSelect = null;
  panel.remove();
  trigger.setAttribute("aria-expanded", "false");
  if (restoreFocus && trigger.isConnected) trigger.focus({ preventScroll: true });
}

function positionCustomSelect() {
  if (!openSelect) return;
  const { trigger, panel } = openSelect;
  const viewport = window.visualViewport;
  const left = viewport?.offsetLeft ?? 0;
  const top = viewport?.offsetTop ?? 0;
  const right = left + (viewport?.width ?? document.documentElement.clientWidth);
  const bottom = top + (viewport?.height ?? document.documentElement.clientHeight);
  const anchor = trigger.getBoundingClientRect();
  if (anchor.bottom <= top || anchor.top >= bottom) {
    closeCustomSelect();
    return;
  }

  const gap = 6;
  const margin = 8;
  const width = Math.min(Math.max(anchor.width, 220), right - left - margin * 2);
  const below = bottom - anchor.bottom - margin - gap;
  const above = anchor.top - top - margin - gap;
  const upwards = below < 300 && above > below;
  Object.assign(panel.style, {
    width: `${width}px`,
    left: `${Math.max(left + margin, Math.min(anchor.left, right - margin - width))}px`,
    maxHeight: `${Math.max(0, Math.min(320, upwards ? above : below))}px`,
    top: upwards ? "auto" : `${anchor.bottom + gap}px`,
    bottom: upwards ? `${document.documentElement.clientHeight - anchor.top + gap}px` : "auto",
  });
  panel.dataset.direction = upwards ? "up" : "down";
}

function markCustomOption(index, scroll = true) {
  const { list, focus, visible } = openSelect;
  openSelect.index = index;
  list.querySelector(".is-current")?.classList.remove("is-current");
  if (!visible[index]) {
    focus.removeAttribute("aria-activedescendant");
    return;
  }
  const option = list.children.length ? document.getElementById(`control-option-${index}`) : null;
  if (!option) return;
  option.classList.add("is-current");
  focus.setAttribute("aria-activedescendant", option.id);
  if (!scroll) return;
  const bounds = list.getBoundingClientRect();
  const item = option.getBoundingClientRect();
  if (item.top < bounds.top) list.scrollTop -= bounds.top - item.top;
  if (item.bottom > bounds.bottom) list.scrollTop += item.bottom - bounds.bottom;
}

function filterCustomOptions() {
  const { config, list, search } = openSelect;
  const query = (search?.value || "").trim().toLowerCase();
  const visible = config.options.filter(({ label, keywords, group }) =>
    `${label} ${keywords} ${group}`.toLowerCase().includes(query)
  );
  openSelect.visible = visible;
  const groups = new Map();
  visible.forEach((option, index) => {
    const selected = option === config.selected;
    const items = groups.get(option.group) || [];
    items.push(`<div class="select-option" id="control-option-${index}" role="option"
      data-option-index="${index}" aria-selected="${selected}">
      <span class="select-option-label">${option.icon ? `<img src="${escapeHtml(option.icon)}" alt="" width="26" height="26" loading="lazy">` : ""}${escapeHtml(option.label)}</span>${selected ? CONTROL_ICONS.check : ""}
    </div>`);
    groups.set(option.group, items);
  });
  list.innerHTML = [...groups].map(([group, items]) => group
    ? `<div role="group" aria-label="${escapeHtml(group)}"><div class="select-group" aria-hidden="true">${escapeHtml(group)}</div>${items.join("")}</div>`
    : items.join("")).join("") || '<div class="select-empty" role="status">没有匹配的选项</div>';
  list.scrollTop = 0;
  positionCustomSelect();
  if (openSelect) markCustomOption(visible.length ? Math.max(0, visible.indexOf(config.selected)) : -1);
}

export function bindCustomSelects(root, onChange) {
  function open(trigger, initialKey) {
    if (openSelect?.trigger === trigger) {
      closeCustomSelect(true);
      return;
    }
    closeCustomSelect();
    const config = customSelects.get(trigger.id);
    const panel = document.createElement("div");
    panel.className = "select-panel";
    panel.innerHTML = `
      ${config.search ? renderSearchField("control-search", "搜索选项") : ""}
      <div id="control-options" class="select-options" role="listbox" tabindex="-1"
        aria-label="${escapeHtml(trigger.getAttribute("aria-label"))}"></div>`;
    (trigger.closest("dialog[open]") ?? document.body).append(panel);
    const list = panel.querySelector(".select-options");
    const search = panel.querySelector("input");
    const focus = search || list;
    if (search) {
      search.setAttribute("role", "combobox");
      search.setAttribute("aria-expanded", "true");
      search.setAttribute("aria-autocomplete", "list");
      search.setAttribute("aria-controls", list.id);
    }
    openSelect = { config, trigger, panel, list, search, focus, visible: [], index: -1 };
    trigger.setAttribute("aria-expanded", "true");
    filterCustomOptions();
    if (!openSelect) return;
    if (initialKey === "ArrowUp" && !config.selected) markCustomOption(openSelect.visible.length - 1);
    focus.focus({ preventScroll: true });
  }

  function choose(index) {
    const { config, visible } = openSelect;
    if (!visible[index]) return;
    const { id } = visible[index];
    closeCustomSelect(true);
    if (id !== config.selected?.id) onChange(config.change, id);
  }

  root.addEventListener("click", (event) => {
    const trigger = event.target.closest("[data-custom-select]");
    if (trigger) open(trigger);
  });
  root.addEventListener("keydown", (event) => {
    const trigger = event.target.closest("[data-custom-select]");
    if (trigger && ["ArrowDown", "ArrowUp"].includes(event.key)) {
      event.preventDefault();
      event.stopPropagation();
      open(trigger, event.key);
    }
  });
  document.addEventListener("input", (event) => {
    if (openSelect && event.target === openSelect.search) {
      openSelect.panel.querySelector("[data-clear-search]").hidden = !event.target.value;
      if (!event.isComposing) filterCustomOptions();
    }
  });
  document.addEventListener("compositionend", (event) => {
    if (openSelect && event.target === openSelect.search) filterCustomOptions();
  });
  document.addEventListener("pointerdown", (event) => {
    if (openSelect && !openSelect.panel.contains(event.target) && !openSelect.trigger.contains(event.target)) {
      closeCustomSelect();
    }
  });
  document.addEventListener("click", (event) => {
    if (!openSelect?.panel.contains(event.target)) return;
    if (event.target.closest("[data-clear-search]")) {
      openSelect.search.value = "";
      openSelect.search.focus();
      openSelect.search.dispatchEvent(new Event("input", { bubbles: true }));
    }
    const option = event.target.closest("[data-option-index]");
    if (option) choose(Number(option.dataset.optionIndex));
  });
  document.addEventListener("keydown", (event) => {
    if (!openSelect || event.isComposing) return;
    const { index, visible } = openSelect;
    if (event.key === "Tab") {
      closeCustomSelect(true);
      return;
    }
    if (!["ArrowUp", "ArrowDown", "Enter", "Escape"].includes(event.key)) return;
    event.preventDefault();
    event.stopPropagation();
    if (event.key === "Escape") closeCustomSelect(true);
    if (event.key === "Enter") choose(index);
    if (visible.length && event.key === "ArrowUp") markCustomOption(Math.max(0, index - 1));
    if (visible.length && event.key === "ArrowDown") markCustomOption(Math.min(visible.length - 1, index + 1));
  });

  window.addEventListener("resize", positionCustomSelect);
  window.addEventListener("scroll", (event) => {
    if (openSelect && !openSelect.panel.contains(event.target)) positionCustomSelect();
  }, true);
  window.visualViewport?.addEventListener("resize", positionCustomSelect);
  window.visualViewport?.addEventListener("scroll", positionCustomSelect);
}
