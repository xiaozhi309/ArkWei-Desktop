import { bindDetails } from "./detail-sheet.mjs";
import { GAME_DATA } from "./vendor/arkwei-core/data.mjs";
import { getBond, getEquipment, getOperator } from "./vendor/arkwei-core/engine.mjs";
import { ARROWS, buildUnitOptions, elitePatch, escapeHtml as esc, identityPatch, operatorAvatar, toggleEquipment } from "./live-logic.mjs";
import { renderBondIcon } from "./bond-icon.mjs?v=2";

const OPERATORS = [...GAME_DATA.operators].sort((a, b) => a.tier - b.tier || a.name.localeCompare(b.name, "zh-CN"));
const DIRECTION_NAMES = { up: "上", down: "下", left: "左", right: "右" };
const equipmentName = item => `${item.name}${item.quality === "advanced" ? " · 进" : " · 普"}`;

export function createOperatorPicker({ label = "搜索干员", currentId, onSelect }) {
  const root = document.createElement("div");
  root.className = "operator-picker";
  root.innerHTML = `<input type="search" class="input" aria-label="${esc(label)}" placeholder="${esc(label)}" autocomplete="off">
    <div class="operator-options" role="group" aria-label="干员搜索结果"></div>`;
  const search = root.querySelector("input");
  const results = root.querySelector(".operator-options");
  function filter() {
    const query = search.value.trim().toLowerCase();
    const matches = OPERATORS.filter(op =>
      [op.name, op.id, op.profession, ...(op.aliases ?? [])].some(value => String(value).toLowerCase().includes(query)));
    results.innerHTML = matches.map(op => {
      const bondText = (op.states?.elite?.bonds ?? []).map(bid => getBond(bid)?.name || bid).join(" · ");
      return `<button type="button" class="op-card-btn" data-op="${esc(op.id)}" aria-pressed="${currentId === op.id}">
        <span class="catalog-avatar">
          <span class="avatar-fallback" aria-hidden="true">${esc(op.name.slice(0, 1))}</span>
          <img class="avatar-img" src="${esc(operatorAvatar(op))}" data-fallback-src="${esc(op.avatar ?? "")}" alt="" loading="lazy" draggable="false">
        </span>
        <span class="op-card-info">
          <span class="op-card-name">${esc(op.name)} <span class="op-tier">${op.tier}阶</span></span>
          <span class="op-card-bonds">${esc(bondText || op.profession || "无原生盟约")}</span>
        </span>
      </button>`;
    }).join("") || '<p class="empty-state" role="status">没有匹配的干员</p>';
    results.scrollTop = 0;
  }
  search.addEventListener("input", event => { if (!event.isComposing) filter(); });
  search.addEventListener("compositionend", filter);
  search.addEventListener("keydown", event => {
    if (event.isComposing || !["ArrowDown", "Enter"].includes(event.key)) return;
    event.preventDefault();
    const first = results.querySelector("button");
    if (event.key === "Enter") first?.click();
    else first?.focus();
  });
  results.addEventListener("keydown", event => {
    if (event.key === "ArrowDown") event.target.nextElementSibling?.focus();
    else if (event.key === "ArrowUp") (event.target.previousElementSibling ?? search).focus();
    else return;
    event.preventDefault();
  });
  results.addEventListener("click", event => {
    const button = event.target.closest("[data-op]");
    if (button) onSelect(button.dataset.op);
  });
  filter();
  return root;
}

export function createContextMenu() {
  let panel;
  let trigger;
  function close(focus = false) {
    panel?.close();
    panel?.remove();
    panel = null;
    if (focus && trigger?.isConnected) trigger.focus({ preventScroll: true });
    trigger = null;
  }

  document.addEventListener("pointerdown", event => {
    if (panel && !panel.contains(event.target)) close();
  });
  document.addEventListener("keydown", event => {
    if (event.key === "Escape" && panel && !panel.querySelector(".detail-sheet[open]")) {
      event.preventDefault();
      close(true);
    }
  });
  window.addEventListener("resize", () => close());
  window.addEventListener("scroll", event => {
    if (panel && !panel.contains(event.target)) close();
  }, true);

  function open({ unit, activeIds, anchor, isStatic, onPatch, onRemove, onNotice }) {
    close();
    trigger = anchor;
    const options = buildUnitOptions(unit, activeIds);
    const op = getOperator(unit.opId);
    const current = unit.equipment ?? [];
    const slots = op?.states[unit.quality]?.slots ?? 2;
    const action = (key, label, value = "", selected = false, disabled = false) =>
      `<button type="button" class="btn btn-sm ${selected ? "btn-soft" : ""}" data-edit="${key}" data-value="${esc(value)}"
        ${selected ? 'aria-pressed="true"' : ""} ${disabled ? "disabled" : ""}>${esc(label)}</button>`;
    panel = document.createElement("dialog");
    bindDetails(panel);
    panel.className = "unit-menu surface-card";
    panel.setAttribute("role", "dialog");
    panel.setAttribute("aria-label", "干员快捷修正");
    panel.innerHTML = `<header class="menu-heading"><strong>${esc(op?.name ?? unit.opName ?? "待确认干员")}</strong>${action("close", "关闭")}</header>
      <div class="menu-section"><span class="field-label">朝向</span><div class="actions">${Object.entries(ARROWS).map(([id, arrow]) =>
        action("facing", `${arrow} ${DIRECTION_NAMES[id]}`, id, id === unit.facing)).join("")}</div></div>
      <div class="actions">
        ${action("elite", unit.quality === "elite" ? "切换普通" : "切换精锐")}
        ${isStatic ? action("trait", unit.traitDisabled ? "启用特质" : "停用特质") : ""}
        ${action("identity", "身份纠偏")}
        ${isStatic ? action("remove", "移除干员") : ""}
      </div>
      <div class="menu-section"><span class="field-label">一步转职 · 变形同构体</span>
        <div class="actions menu-options">${options.converts.map(item => `<button type="button"
          class="bond-pill ${item.active || item.selected ? "is-selected" : ""}" data-edit="convert" data-value="${item.id}"
          aria-pressed="${item.selected}" ${slots < 2 ? "disabled" : ""}>${renderBondIcon(item.id, { size: 18, active: item.active || item.selected })}
          <span>${esc(item.name)}${item.selected ? " ✓" : ""}</span></button>`).join("") || '<small class="muted">该干员暂无可用转职</small>'}</div>
      </div>
      <details class="reward-group menu-section"><summary>常用叠层装备<small class="muted">${current.length}/${slots}</small></summary>
        <div class="actions menu-options">${options.equipment.map(item =>
          action("equipment", equipmentName(item), item.id, current.includes(item.id), current.length >= slots && !current.includes(item.id))).join("")}</div>
      </details>
      ${isStatic ? `<details class="reward-group"><summary>全部装备</summary>
        <div class="actions">${current.map(id => action("equipment", `移除 ${getEquipment(id)?.name ?? id}`, id, true)).join("")}</div>
        <label class="field"><span class="field-label">添加装备</span><select class="input" data-equipment-edit ${current.length >= slots ? "disabled" : ""}>
          <option value="">选择装备</option>${GAME_DATA.equipment.filter(item => !item.consumable && !current.includes(item.id))
            .map(item => `<option value="${esc(item.id)}">${esc(equipmentName(item))}</option>`).join("")}</select></label></details>` : ""}
      <div data-picker></div>`;
    const hostContainer = document.querySelector("#app-dialog[open]") ?? document.body;
    hostContainer.append(panel);
    panel.addEventListener("cancel", event => { event.preventDefault(); close(true); });
    panel.addEventListener("click", event => {
      if (event.target !== panel) return;
      const rect = panel.getBoundingClientRect();
      if (event.clientY < rect.top || event.clientY > rect.bottom || event.clientX < rect.left || event.clientX > rect.right) close(true);
    });
    panel.showModal();
    panel.querySelector("button").focus({ preventScroll: true });

    function patch(update) {
      close(true);
      Promise.resolve(onPatch(update)).catch(error => onNotice(error.message, true));
    }
    const equip = id => {
      const equipment = toggleEquipment(unit, id);
      if (equipment === current) return onNotice("装备栏已满", true);
      patch({ equipment, equipmentLocked: true });
    };
    panel.addEventListener("change", event => {
      if (event.target.matches("[data-equipment-edit]") && event.target.value) equip(event.target.value);
    });
    panel.addEventListener("click", event => {
      const selected = event.target.closest("[data-edit]");
      if (!selected) return;
      const { edit, value } = selected.dataset;
      if (edit === "identity") {
        const picker = createOperatorPicker({
          label: "搜索全部干员以纠正身份", currentId: unit.opId, onSelect: id => patch(identityPatch(id)),
        });
        panel.replaceChildren(picker, selected);
        selected.dataset.edit = "close";
        selected.textContent = "关闭";
        picker.querySelector("input").focus();
      } else if (edit === "close") close(true);
      else if (edit === "remove") {
        close();
        Promise.resolve(onRemove()).catch(error => onNotice(error.message, true));
      } else if (edit === "elite") patch(elitePatch(unit));
      else if (edit === "trait") patch({ traitDisabled: !unit.traitDisabled });
      else if (edit === "facing") patch({ facing: value });
      else if (edit === "equipment") equip(value);
      else if (edit === "convert") patch({ equipment: options.converts.find(item => item.id === value).equipment, equipmentLocked: true });
    });
  }
  return { open, close, get isOpen() { return Boolean(panel); } };
}
