export function openBottomSheet(host, title, html, { onClose, className = "", onMount } = {}) {
  const sheet = document.createElement("dialog");
  sheet.className = `detail-sheet ${className}`.trim();
  sheet.setAttribute("aria-label", title);
  const header = document.createElement("header");
  const heading = document.createElement("span");
  heading.className = "detail-sheet-title";
  heading.textContent = title;
  const done = document.createElement("button");
  done.type = "button";
  done.textContent = "完成";
  done.onclick = () => sheet.close();
  header.append(heading, done);
  const body = document.createElement("div");
  body.className = "detail-sheet-body";
  body.innerHTML = html;
  sheet.append(header, body);
  host.append(sheet);
  sheet.addEventListener("click", event => {
    if (event.target === sheet) sheet.close();
  });
  sheet.onclose = () => {
    if (sheet.isConnected) sheet.remove();
    onClose?.();
  };
  onMount?.(sheet, body);
  sheet.showModal();
  return { sheet, body, heading };
}

export function showDetail(host, title, nodes, onClose) {
  const sheet = document.createElement("dialog");
  sheet.className = "detail-sheet";
  sheet.setAttribute("aria-label", title);
  const header = document.createElement("header");
  const done = document.createElement("button");
  done.type = "button";
  done.textContent = "完成";
  done.onclick = () => sheet.close();
  header.append(title, done);
  const body = document.createElement("div");
  body.append(...nodes);
  sheet.append(header, body);
  host.append(sheet);
  sheet.addEventListener("click", event => {
    if (event.target === sheet) sheet.close();
  });
  sheet.onclose = () => {
    if (!sheet.isConnected) return;
    sheet.replaceWith(...body.childNodes);
    onClose?.();
  };
  sheet.showModal();
}

export function bindDetails(root) {
  root.addEventListener("click", event => {
    const summary = event.target.closest("details.reward-group > summary, details.aegir-hit-details > summary");
    if (!summary || summary.closest(".live-workspace")) return;
    event.preventDefault();
    const group = summary.parentElement;
    group.open = true;
    showDetail(group, summary.textContent.trim(), [...group.children].slice(1), () => group.open = false);
  });
}
