import { GAME_DATA } from "./vendor/arkwei-core/data.mjs";
import { getOperator, getEquipment, getBond } from "./vendor/arkwei-core/engine.mjs";
import { ARROWS, buildUnitOptions, escapeHtml as esc, identityPatch } from "./live-logic.mjs";
import { createOperatorPicker } from "./context-menu.mjs";
import { aegirEquipIcon, aegirToggleTransfer } from "./sandbox/aegirData.mjs";

const gear = GAME_DATA.equipment.filter(item => !item.consumable);
const icon = id => {
  const src = aegirEquipIcon(id);
  return src ? `<img src="${esc(src)}" alt="" loading="lazy">` : "";
};
const label = item => esc(item.name) + (item.quality === "advanced" ? "·进" : "");
const key = (action, text, active = false, title = "") =>
  `<button type="button" data-quick="${esc(action)}" aria-pressed="${active}" title="${esc(title)}">${text}</button>`;

export function mountEditor(container, unit, patch, { live = false, aegir = false, active = [], toggleInspector } = {}) {
  const op = getOperator(unit.opId);
  const equipment = unit.equipment || [];
  const slots = aegir ? 2 : op?.states[unit.quality]?.slots ?? 2;
  const quality = unit.quality === "elite";
  const extra = live ? key("identity", "纠偏") : key("more", "详细配置");
  const field = unit.zone !== "bench";
  const controls = Object.entries(ARROWS).map(([id,arrow]) =>
    key("face:"+id, arrow, unit.facing === id, "朝"+({up:"上",down:"下",left:"左",right:"右"})[id])).join("");
  const box = document.createElement("div");
  box.className = live ? "quick-unit qu-live" : "quick-unit";
  box.innerHTML = `<div class="qu-line"><strong>${esc(op?.name || "待确认")}</strong>
    ${live ? `<button type="button" data-quick="elite" class="quality-toggle" role="switch" aria-label="精锐品质" aria-checked="${quality}"><span>普通</span><span>精锐</span></button>` : key("elite", quality ? "精锐" : "普通", quality, "切换精锐 / 普通")}
    ${live ? "" : aegir ? key("pin",unit.pinFacing?"已锁朝向":"锁朝向",unit.pinFacing) :
      key("trait",unit.traitDisabled ? "特质已停" : "特质开",!unit.traitDisabled)}
    ${extra}${live ? key("close","收起") : ""}</div>
    <div class="qu-line">${field?`<div class="qu-directions">${controls}</div>`:"整备区"}
    ${slots >= 2 ? key("bond",live ? "转职" : "一步转职",false,"一步转职") : ""}</div>
    <div class="qu-slots" style="grid-template-columns:repeat(${Math.min(2, Math.max(1,slots,equipment.length))},minmax(0,1fr))">${Array.from({length:Math.max(slots,equipment.length)}, (_,i)=>{
      const item=getEquipment(equipment[i]);
      return key("slot:"+i, item ? icon(item.id)+"<span>"+label(item)+"</span>" : (live && field ? "＋" : "＋ 装备 ")+(i+1),false,item?.name||"选择装备 "+(i+1));
    }).join("")}</div><div class="qu-options" hidden></div>`;
  container.replaceChildren(box);
  const area=box.querySelector(".qu-options");
  let opened = "", slot;
  function showGear() {
    area.innerHTML = `<div class="qu-line"><input type="search" placeholder="搜索装备 / 盟约" aria-label="搜索装备">
      ${equipment[slot] ? key("remove","卸下") : ""}</div><div class="qu-items"></div>`;
    const search = area.querySelector("input");
    const filter = () => {
      const q = search.value.trim();
      area.querySelector(".qu-items").innerHTML = gear.filter(item =>
        [label(item),getBond(item.grantsBond)?.name].some(text=>text?.includes(q)))
        .map(item => key("equip:"+item.id, icon(item.id)+"<span>"+label(item)+"</span>",equipment[slot]===item.id,item.description))
        .join("") || "未找到装备";
    };
    search.addEventListener("input",filter);
    filter();
    search.focus({preventScroll:true});
  }
  const update = change => Promise.resolve(patch(change)).catch(err => {
    area.hidden=false; area.textContent=err.message;
  });
  box.addEventListener("click", event=>{
    const trigger=event.target.closest("[data-quick]");
    if (!trigger) return;
    const command=trigger.dataset.quick;
    const [action,id]=command.split(":");
    if (action==="face") return update({facing:id});
    if (action==="elite") return update({quality:quality?"initial":"elite"});
    if (action==="trait") return update({traitDisabled:!unit.traitDisabled});
    if (action==="pin") return update({pinFacing:!unit.pinFacing});
    if (action==="close") return update(null);
    if (action==="equip" || action==="remove") {
      const next=equipment.slice();
      next.splice(slot,1,...(id?[id]:[]));
      return update({equipment:next});
    }
    const converts=buildUnitOptions(unit,active).converts;
    if (action==="convert") return update({equipment:aegir ? aegirToggleTransfer(equipment, id) : converts.find(b=>b.id===id).equipment});
    if (action==="more") return toggleInspector();
    opened = command===opened?"":command;
    area.hidden=!opened;
    for (const b of box.querySelectorAll('[data-quick^="slot:"],[data-quick="identity"],[data-quick="bond"]'))
      b.setAttribute("aria-pressed",String(b.dataset.quick===opened));
    if (!opened) return;
    if (action==="slot") {slot=Number(id);showGear();}
    if (action==="bond") area.innerHTML = `<small>占用两个装备槽，再点同一盟约可取消</small><div class="qu-bonds">${converts.map(b=>
      key("convert:"+b.id,b.name,b.selected)).join("")}</div>`;
    if (action==="identity") area.replaceChildren(createOperatorPicker({
      currentId:unit.opId,onSelect:id=>update(identityPatch(id)),
    }));
    area.scrollIntoView({block:"nearest"});
  });
}

// Keep ArkWei's full inspector for specialist inputs. The board stays visible for common edits.
export function mountToolEditor(state, ui, commit, render, aegir=false) {
  const board=document.querySelector(".board-card");
  for (const mark of board?.querySelectorAll(".facing-badge") || []) {
    const u=state.units.find(item=>item.uid===mark.dataset.uid);
    if (u && document.body.classList.contains("phone")) mark.dataset.face=u.facing;
  }
  const unit=state.units.find(u=>u.uid===ui.selectedUid);
  if (ui.desktopInspectorUid !== unit?.uid) ui.desktopInspectorUid = "";
  if (!board || !unit || !document.body.classList.contains("phone")) return;
  const bar=board.querySelector(".phone-unit");
  const container=document.createElement("div");
  const anchor=bar || board.querySelector(".phone-quick");
  if (!anchor) return;
  if (bar) bar.firstElementChild?.remove();
  anchor.before(container);
  const inspector = document.querySelector(".col-inspector");
  function displayInspector() {
    const expanded = ui.desktopInspectorUid === unit.uid;
    inspector?.classList.toggle("expanded-inspector", expanded);
    container.querySelector('[data-quick="more"]').setAttribute("aria-pressed", String(expanded));
  }
  function toggleInspector() {
    ui.desktopInspectorUid = ui.desktopInspectorUid ? "" : unit.uid;
    displayInspector();
    if (ui.desktopInspectorUid) inspector?.scrollIntoView({block:"start"});
    else board.scrollIntoView({block:"start"});
  }
  if (inspector) {
    const back = document.createElement("button");
    back.type = "button";
    back.className = "btn btn-sm back-to-board";
    back.textContent = "↑ 返回棋盘";
    back.onclick = toggleInspector;
    inspector.prepend(back);
  }
  mountEditor(container,unit,change=>{
    Object.assign(unit,change);
    ui.activePresetId="";
    if(aegir){ui.optNotice="";ui.comparison=null;}
    else ui.optMessage="";
    commit();
    render();
  },{aegir, toggleInspector});
  displayInspector();
  if (bar) {
    // Reuse the game's move and bench handlers without another row below the editor.
    container.querySelector(".qu-line:nth-child(2)").append(...bar.children);
    bar.remove();
  }
}
