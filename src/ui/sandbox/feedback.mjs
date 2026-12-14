const FEEDBACK_PREFIX = "arkwei_feedback_v1:";
const FEEDBACK_LIMIT = 10000;

export function bindFeedback() {
  const trigger = document.getElementById("feedback-open");
  const dialog = document.getElementById("feedback-dialog");
  const form = dialog.querySelector("form");
  const field = document.getElementById("feedback-text");
  const count = document.getElementById("feedback-count");
  const status = document.getElementById("feedback-status");
  const submit = form.querySelector('button[type="submit"]');
  const endpoint = document.querySelector('meta[name="arkwei-feedback-endpoint"]')?.content;
  const historyCount = document.getElementById("feedback-history-count");
  const history = document.getElementById("feedback-history");
  const formatter = new Intl.DateTimeFormat("zh-CN", { dateStyle: "medium", timeStyle: "short" });
  let pending;
  if (endpoint) {
    document.getElementById("feedback-info").textContent =
      "反馈会发送给计算器维护者。当前浏览器也会保留提交记录。";
  }

  function refreshHistory() {
    history.replaceChildren();
    try {
      const storage = window.localStorage;
      const records = Object.keys(storage).filter((key) => key.startsWith(FEEDBACK_PREFIX))
        .flatMap((key) => {
          try {
            const item = JSON.parse(storage.getItem(key));
            return typeof item?.content === "string" && Number.isFinite(Date.parse(item.createdAt)) ? [item] : [];
          } catch {
            return [];
          }
        })
        .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));

      const rows = records.map(({ content, createdAt }) => {
        const item = document.createElement("li");
        const time = document.createElement("time");
        const message = document.createElement("p");
        time.dateTime = createdAt;
        time.textContent = formatter.format(new Date(createdAt));
        message.textContent = content;
        item.append(time, message);
        return item;
      });
      history.replaceChildren(...rows);
      historyCount.textContent = `本机记录（${rows.length}）`;
    } catch {
      historyCount.textContent = "本机记录暂不可读";
    }
  }

  function updateCount() {
    const length = [...field.value].length;
    count.textContent = `${length.toLocaleString("zh-CN")} / 10,000 字`;
    count.classList.toggle("is-over", length > FEEDBACK_LIMIT);
    return length;
  }

  trigger.addEventListener("click", () => {
    if (!submit.disabled) status.textContent = "";
    refreshHistory();
    updateCount();
    dialog.showModal();
  });
  dialog.querySelector("[data-close-feedback]").addEventListener("click", () => dialog.close());
  field.addEventListener("input", () => {
    updateCount();
    status.textContent = "";
  });
  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (submit.disabled) return;
    const content = field.value.trim();
    if (!content || updateCount() > FEEDBACK_LIMIT) {
      status.textContent = content ? "请将反馈缩短至 10,000 字以内。" : "请填写反馈内容。";
      field.focus();
      return;
    }

    let createdAt = new Date().toISOString();
    let id = globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(36).slice(2)}`;
    if (endpoint) {
      if (pending?.content !== content) pending = { content, id };
      submit.disabled = true;
      field.readOnly = true;
      status.textContent = "正在提交反馈…";
      try {
        const response = await fetch(endpoint, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(pending),
          signal: AbortSignal.timeout(12000),
        });
        if (response.status === 429) {
          status.textContent = "反馈提交过于频繁，请稍后重试。";
          return;
        }
        if (!response.ok) throw new Error("Feedback submission failed");
        const receipt = await response.json();
        if (receipt.id !== pending.id || !Number.isFinite(Date.parse(receipt.createdAt))) {
          throw new Error("Invalid feedback receipt");
        }
        ({ id, createdAt } = receipt);
        pending = undefined;
      } catch {
        status.textContent = "暂时无法提交，内容已保留，请稍后重试。";
        return;
      } finally {
        submit.disabled = false;
        field.readOnly = false;
      }
    }

    let savedLocally = false;
    try {
      window.localStorage.setItem(`${FEEDBACK_PREFIX}${id}`, JSON.stringify({ content, createdAt }));
      savedLocally = true;
    } catch {
      if (!endpoint) {
        status.textContent = "当前无法写入本机存储，反馈内容仍保留在输入框。";
        return;
      }
    }
    field.value = "";
    updateCount();
    refreshHistory();
    status.textContent = endpoint
      ? (savedLocally ? "反馈已提交。" : "反馈已提交，本机记录暂不可写入。")
      : "已保存到当前浏览器。";
  });
}
