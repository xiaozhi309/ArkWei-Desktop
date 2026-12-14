import { showDetail } from "../detail-sheet.mjs";

// Only the outer document adds history entries. A frame keeps its real URL
// for sharing and for the existing hash-based configuration readers.
export function setToolUrl(url, push = false) {
  url = new URL(url, location.href).href;
  const host = window.frameElement?.toolHost;
  if (push && !host) history.pushState(null, "", url);
  else history.replaceState(history.state, "", url);
  host?.sync(location.href, push);
}

export function openTool(url) {
  if (!window.frameElement?.toolHost?.open(new URL(url, location.href))) location.assign(url);
}

// Phone layout is opt-in. Each embedded tool owns its view state across redraws.
const phoneQuery = "(max-width: 720px), (max-width: 940px) and (max-height: 540px) and (pointer: coarse)";
export function phoneButton(label, click, cls = "") {
  const button = document.createElement("button");
  button.type = "button";
  button.className = "phone-btn " + cls;
  button.textContent = label;
  button.addEventListener("click", click);
  return button;
}

export function phoneRow(cls, ...nodes) {
  const row = document.createElement("div");
  row.className = "phone-row " + cls;
  row.append(...nodes);
  return row;
}

function phoneHeader(bar, getDoc) {
  const menu = bar.querySelector(".topbar-inner");
  const title = phoneButton("", toggle, "phone-title");
  const more = phoneButton("•••", toggle);
  more.setAttribute("aria-label", "更多操作");
  const share = phoneButton("分享", () => bar.querySelector('[data-action="share-config"]')?.click());
  const strip = phoneRow("phone-strip", title, share, more);
  const help = phoneRow("phone-help", ...["常见问题","问题反馈"].map((name, i) =>
    phoneButton(name, () => {
      close();
      getDoc()?.getElementById(i ? "feedback-open" : "faq-open")?.click();
    })));
  function close() {
    bar.classList.remove("phone-expanded");
    title.setAttribute("aria-expanded","false");
    more.setAttribute("aria-expanded","false");
  }
  function toggle() {
    if (bar.classList.contains("phone-expanded")) return close();
    bar.classList.add("phone-expanded");
    title.setAttribute("aria-expanded","true");
    more.setAttribute("aria-expanded","true");
  }
  function sync() {
    title.textContent = (bar.querySelector('[aria-current="page"]')?.textContent || "构想预演") + " ▾";
    share.hidden = !bar.querySelector('[data-action="share-config"]');
    close();
  }
  menu.addEventListener("click", e => { if (e.target.closest("a,[data-action]")) close(); });
  document.addEventListener("keydown", e => { if (e.key === "Escape") close(); });
  window.addEventListener("blur", close);
  const mq = matchMedia(phoneQuery);
  function refresh() {
    if (mq.matches) {
      bar.classList.add("phone-header");
      bar.prepend(strip);
      menu.append(help);
      sync();
    } else {
      strip.remove();
      help.remove();
      bar.classList.remove("phone-header","phone-expanded");
    }
  }
  mq.addListener(refresh);
  refresh();
  return sync;
}

export const phoneView = {
  panel: "", cell: null, moving: "", zoom: false, tab: "lineup",
  bind(render) {
    if (this.media) return this.media.matches;
    this.media = matchMedia(phoneQuery);
    const update = () => {
      document.body.classList.toggle("phone", this.media.matches);
      this.close();
      this.zoom = false;
      this.drag = false;
      const footer = document.querySelector(".reference-footer");
      if (!footer) return;
      footer.querySelector(".phone-sources")?.remove();
      if (this.media.matches) {
        const sources = phoneButton(footer.querySelector("h2")?.textContent + " ▾", () => {
          sources.setAttribute("aria-expanded", footer.classList.toggle("phone-expanded"));
        }, "phone-sources");
        sources.setAttribute("aria-expanded", footer.classList.contains("phone-expanded"));
        footer.prepend(sources);
      } else footer.classList.remove("phone-expanded");
    };
    this.media.addListener(() => { update(); render(); });
    update();
    document.addEventListener("keydown", e => {
      if (e.key === "Escape" && this.panel && !document.querySelector("dialog[open],.select-panel")) this.close();
    });
    return this.media.matches;
  },
  close() {
    document.querySelector(".phone-open")?.classList.remove("phone-open");
    this.resize?.disconnect();
    this.cover?.remove();
    this.cover = null;
    if (this.opener?.isConnected) this.opener.focus({ preventScroll: true });
    this.opener = null;
    this.last = null;
    this.lastScroll = 0;
    document.body.classList.remove("phone-locked","phone-moving");
    this.panel = "";
    this.cell = null;
    this.moving = "";
  },
  open(selector, name) {
    this.close();
    this.panel = selector;
    this.opener = document.activeElement;
    const done = phoneButton("完成", () => this.close(), "phone-accent");
    this.cover = phoneRow("phone-cover", phoneRow("phone-sheet-title", name, done));
    this.cover.addEventListener("click", e => { if (e.target === this.cover) this.close(); });
    document.body.append(this.cover);
    document.body.classList.add("phone-locked");
    this.restore();
    done.focus({preventScroll:true});
  },
  restore() {
    if (!this.panel) return;
    const panel = document.querySelector(this.panel);
    if (!panel) return this.close();
    panel.classList.add("phone-open");
    const syncHeight = () => {
      if (this.cover && panel.isConnected) {
        this.cover.style.setProperty("--panel-height", panel.offsetHeight + "px");
      }
    };
    syncHeight();
    requestAnimationFrame(syncHeight);
    if (panel !== this.last) {
      panel.scrollTop = this.lastScroll;
      panel.addEventListener("scroll", () => { this.lastScroll = panel.scrollTop; });
      this.resize?.disconnect();
      this.resize = new ResizeObserver(syncHeight);
      this.resize.observe(panel);
      this.last = panel;
    }
  },
  sheet(label, selector, name = label) {
    return phoneButton(label, () => this.open(selector, name));
  },
  results(selector, value, ...actions) {
    const detail = this.sheet(value + "  ›", selector, "计算明细");
    detail.classList.add("phone-value");
    return phoneRow("phone-dock", detail, ...actions);
  },
  tapCell(el, x, y, move) {
    if (!this.media?.matches || !el.hasAttribute("data-drop-cell")) return false;
    if (this.moving) {
      const uid = this.moving;
      this.close();
      move(uid, "board", x, y);
      return true;
    }
    if (el.dataset.dragUid || el.classList.contains("is-seaborn-solo")) return false;
    this.open(".picker-panel", "部署至 (" + (x+1) + ", " + (y+1) + ")");
    this.cell = {x,y};
    return true;
  },
  board(render, move, round, redraw) {
    if (!this.bind(render)) return;
    const board = document.querySelector(".board-card");
    const find = s => board.querySelector(s);
    const grid = find(".board-grid");
    const cols = Number(grid.style.getPropertyValue("--board-columns"));
    if (cols > 4) board.classList.add("phone-dense");
    const current = document.querySelector(".preset-chip.is-active");
    const preset = current?.textContent.replace(current.querySelector(".aegir-preset-badge")?.textContent || "", "").trim() || "自定义阵容";
    const settings = this.sheet(preset + " ▾", ".settings-card", "阵容与设置");

    const well = find(".board-well");
    const options = phoneButton(this.tools ? "收起 ▴" : "棋盘 ▾", () => {
      board.classList.toggle("phone-tools");
      this.tools = board.classList.contains("phone-tools");
      options.textContent = this.tools ? "收起 ▴" : "棋盘 ▾";
      redraw?.();
    });
    board.classList.toggle("phone-tools", !!this.tools);
    board.prepend(phoneRow("phone-context", settings, this.sheet(round ? "第 " + round + " 回合 · 设置" : "模拟设置", ".settings-card")));
    const pop = find(".pop-badge");
    const toolbar = find(".board-toolbar");
    const drag = phoneButton(this.drag ? "停止拖动" : "拖动排阵", () => {
      this.drag = !this.drag;
      board.classList.toggle("phone-drag", this.drag);
      drag.setAttribute("aria-pressed", this.drag);
      drag.textContent = this.drag ? "停止拖动" : "拖动排阵";
    });
    board.classList.toggle("phone-drag", !!this.drag);
    drag.setAttribute("aria-pressed", !!this.drag);
    toolbar.append(drag);
    const zoom = phoneButton(this.zoom ? "总览" : "放大", () => {
      this.zoom = !this.zoom;
      board.classList.toggle("phone-zoom", this.zoom);
      zoom.textContent = this.zoom ? "总览" : "放大";
      redraw?.();
    });
    board.classList.toggle("phone-zoom", this.zoom);
    const undo = find('[data-action="undo-board"]');
    const row = phoneRow("phone-map", options, pop.cloneNode(true), zoom, phoneButton("撤销", () => undo.click()));
    row.lastChild.disabled = undo.disabled;
    well.before(row);
    const add = this.sheet("＋ 添加干员", ".picker-panel", "加入整备区");

    const bonds = find(".covenant-bar");
    const more = phoneButton("全部盟约", () => {
      showDetail(document.body, "全部盟约", [bonds.cloneNode(true)]);
    });
    if (bonds) well.after(bonds);
    else more.hidden = true;
    for (const strip of well.querySelectorAll(".bench-section")) {
      if (!strip.querySelector("[data-drag-uid]")) strip.classList.add("phone-empty");
    }
    const strip = well.querySelector(".bench-section");
    const quick = phoneRow("phone-quick", add, more);
    if (!well.querySelector(".bench-section [data-drag-uid]")) quick.prepend("整备区");
    if (strip) strip.before(quick);
    else well.append(quick);
    const selected = find(".board-cell.is-selected, .unit-chip.is-selected");
    const unit = selected?.closest("[data-drag-uid]");
    if (unit) {
      const uid = unit.dataset.dragUid;
      const name = unit.querySelector(".cell-unit-name")?.textContent || selected.textContent.trim();
      const configure = this.sheet(name + " · 配置 ›", ".col-inspector", "干员配置");
      const actions = phoneRow("phone-unit", configure);
      const rotate = unit.querySelector(".facing-badge");

      actions.append(phoneButton("移位", () => {
        this.moving = uid;
        document.body.classList.add("phone-moving");
      }));
      if (rotate) actions.append(phoneButton("撤回", () => move(uid, "bench")));
      quick.before(actions);
    }
    if (this.moving) this.close();
    const gain = document.querySelector(".hero-plus-num")?.textContent.trim();
    const atk = document.querySelector(".aegir-kpi-number")?.textContent;
    const bond = document.querySelector(".activation-line span")?.textContent.match(/「(.+?)」/)?.[1];
    const label = gain ? (bond || "本回合") + " " + gain + " 层" : atk ? "攻击 " + atk : "计算明细";
    const detailBtn = this.sheet("明细", ".col-results", "计算明细");
    detailBtn.classList.add("phone-accent");
    const dock = this.results(".col-results", label, detailBtn);
    board.append(dock, phoneRow("phone-cancel", "点选目标格移动或互换", phoneButton("取消", () => this.close())));
    this.restore();
  }
};

export function initToolShell() {
  const bar = document.getElementById("app-topbar");
  if (!bar) return false;
  if (!/^https?:$/.test(location.protocol)) {
    phoneHeader(bar, () => document);
    return false;
  }
  if (window !== window.top) {
    if (window.frameElement?.toolHost) {
      document.body.classList.add("tool-content");
      bar.querySelector("#visit-counter")?.remove();
      if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", () => window.frameElement?.toolHost.ready()); else setTimeout(() => window.frameElement?.toolHost.ready(), 0);
    }
    return false;
  }

  const nav = bar.querySelector(".ark-mode-nav");
  const links = [...nav.querySelectorAll("a")];
  const tools = new Map(links.map(link => [link.pathname, link]));
  const directory = new URL("./", location.href).pathname;
  const key = url => url.pathname === directory ? directory + "index.html" : url.pathname;
  if (!tools.has(key(location))) return false;

  const viewport = document.createElement("div");
  viewport.className = "tool-viewport";
  const status = document.createElement("div");
  status.className = "tool-loading";
  status.setAttribute("role", "status");
  viewport.append(status);
  document.body.className = "tool-shell";
  document.body.replaceChildren(bar, viewport);

  const frames = new Map();
  let active;
  const syncPhone = phoneHeader(bar, () => active?.frame.contentDocument);
  function syncTheme() {
    for (const { frame } of frames.values()) {
      const root = frame.contentDocument?.documentElement;
      if (root) root.dataset.theme = document.documentElement.dataset.theme;
    }
  }
  new MutationObserver(syncTheme).observe(document.documentElement, {
    attributes: true, attributeFilter: ["data-theme"],
  });

  function updateBar() {
    const { frame, ready } = active;
    const doc = frame.contentDocument;
    const source = ready && doc?.getElementById("app-topbar");
    status.hidden = !!source;
    const label = frame.title;
    status.textContent = ready ? "工具加载失败，请刷新重试" : `正在加载${label}…`;
    document.title = source ? doc.title : `构想预演 · ${label}`;
    bar.querySelector(".brand-meta").textContent = source
      ? source.querySelector(".brand-meta").textContent : `卫戍协议·规程 · ${label}`;
    bar.querySelector(".topbar-actions")?.remove();
    const actions = source && source.querySelector(".topbar-actions");
    if (actions) {
      const copy = actions.cloneNode(true);
      copy.addEventListener("click", event => {
        const button = event.target.closest("[data-action]");
        if (button) actions.querySelector(`[data-action="${button.dataset.action}"]`)?.click();
      });
      bar.querySelector(".topbar-utilities").before(copy);
    }
    syncPhone();
    syncTheme();
    syncProgress();
  }

  function syncProgress() {
    const source = active.frame.contentDocument?.getElementById("app-topbar");
    bar.classList.toggle("is-scrolled", !!source?.classList.contains("is-scrolled"));
    bar.querySelector(".topbar-progress").style.transform =
      source?.querySelector(".topbar-progress").style.transform || "scaleX(0)";
  }

  function follow(event) {
    const link = event.target.closest("a[href]");
    if (!link || event.defaultPrevented || event.button || event.metaKey || event.ctrlKey ||
        event.shiftKey || event.altKey || link.target || link.hasAttribute("download")) return;
    const url = new URL(link.href);
    if (url.origin !== location.origin || !tools.has(key(url))) return;
    if (event.currentTarget !== nav && key(url) === key(active.url)) return;
    event.preventDefault();
    show(url, event.currentTarget === nav ? "tab" : "link");
  }

  function createTool(url) {
    const frame = document.createElement("iframe");
    frame.title = tools.get(key(url)).textContent;
    const entry = { frame, url, ready: false };
    frames.set(key(url), entry);
    frame.toolHost = {
      sync(href, push) {
        entry.url = new URL(href);
        if (entry === active) history[push ? "pushState" : "replaceState"](null, "", href);
      },
      open(target) {
        if (entry !== active || target.origin !== location.origin || !tools.has(key(target))) return false;
        show(target, "link");
        return true;
      },
    };
    frame.toolHost.ready = () => {
      if (entry.ready) return;
      entry.ready = true;
      const doc = frame.contentDocument;
      doc?.addEventListener("click", follow);
      const source = doc?.getElementById("app-topbar");
      if (source) {
        new MutationObserver(() => {
          if (entry === active) syncProgress();
        }).observe(source, { attributes: true, subtree: true, attributeFilter: ["class", "style"] });
      }
      if (entry === active) updateBar();
    };
    frame.addEventListener("load", () => {
      frame.toolHost.ready();
      const doc = frame.contentDocument;
      const root = doc?.querySelector('[id$="-interface"]');
      if (!root || root.querySelector(".board-card, .db-curator, .surface-card")) return;
      const error = doc.createElement("p");
      error.className = "warn-banner";
      error.setAttribute("role", "alert");
      error.textContent = "工具未能启动，请刷新页面或尝试更新浏览器。";
      root.prepend(error);
    }, { once: true });
    frame.src = url.href;
    viewport.append(frame);
    return entry;
  }

  function show(url, mode) {
    const path = key(url);
    let entry = frames.get(path);
    if (mode === "tab") {
      if (entry) url = entry.url;
      else if (active?.ready) {
        const target = [...active.frame.contentDocument.querySelectorAll(".ark-mode-nav a")]
          .find(link => link.pathname === path);
        if (target?.hash) url = new URL(target.href);
      }
    }
    if (mode !== "history" && location.href !== url.href) history.pushState(null, "", url);
    if (active && active !== entry) active.frame.hidden = true;
    // A new explicit configuration can arrive while a tool is still loading.
    if (entry && entry.url.href !== url.href && (!entry.ready || entry.url.search !== url.search)) {
      entry.frame.remove();
      entry = null;
    }
    active = entry || createTool(url);
    active.frame.hidden = false;
    for (const link of links) {
      if (link.pathname === path) link.setAttribute("aria-current", "page");
      else link.removeAttribute("aria-current");
    }
    if (entry && (entry.url.href !== url.href || (mode === "link" && url.hash && !url.hash.startsWith("#cfg=")))) {
      const win = entry.frame.contentWindow;
      const oldURL = entry.url.href;
      entry.url = url;
      win.history.replaceState(null, "", url);
      win.dispatchEvent(new win.HashChangeEvent("hashchange", { oldURL, newURL: url.href }));
    }
    updateBar();
  }

  nav.addEventListener("click", follow);
  window.addEventListener("popstate", () => show(new URL(location.href), "history"));
  show(new URL(location.href), "history");
  return true;
}
