// 웹 · 관리자 공통 화면 도우미. 원본은 apps/shared/js — 앱 폴더의 js/shared는 복사본이다.
// 화면에 보이는 값은 모두 서버에서 받은 것만 쓴다. 받기 전 · 빈 목록 · 실패 · 준비 중 상태를 같은 모양으로 그린다.
// 화면 문구는 i18n/strings.csv 테이블에서 t("키")로 꺼낸다(js/shared/i18n.js).
import { t } from "./i18n.js";

/** HTML에 넣을 글자를 안전하게 바꾼다. */
export function esc(v) {
  return String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
}

/** 템플릿 문자열 태그 — `${}` 값은 자동으로 이스케이프한다. 이미 만든 HTML은 raw()로 감싼다. */
export function html(strings, ...values) {
  let out = "";
  strings.forEach((s, i) => {
    out += s;
    if (i < values.length) out += toHtml(values[i]);
  });
  return raw(out);
}
function toHtml(v) {
  if (v == null || v === false) return "";
  if (Array.isArray(v)) return v.map(toHtml).join("");
  if (v instanceof Raw) return v.s;
  return esc(v);
}
class Raw {
  constructor(s) {
    this.s = s;
  }
  toString() {
    return this.s;
  }
}
export function raw(s) {
  return new Raw(String(s));
}

export function won(n) {
  if (n == null || Number.isNaN(Number(n))) return "—";
  return t("common.won", { n: Number(n).toLocaleString("ko-KR") });
}
/** 큰 가격 표시: 숫자만 숫자 글씨체(.won)로 */
export const wonHtml = (n) => raw(won(n).replace(/[\d,]+/, '<span class="won">$&</span>'));

/** 날짜 · 시각은 보는 사람의 기기 시간대와 상관없이 한국 시간(KST, UTC+9)으로 보여 준다 */
export function dateText(iso, withTime = false) {
  if (!iso) return "—";
  const t = Date.parse(iso);
  if (Number.isNaN(t)) return String(iso);
  const d = new Date(t + 9 * 3600_000);
  const p = (n) => String(n).padStart(2, "0");
  const day = `${d.getUTCFullYear()}.${p(d.getUTCMonth() + 1)}.${p(d.getUTCDate())}`;
  return withTime ? `${day} ${p(d.getUTCHours())}:${p(d.getUTCMinutes())}` : day;
}

export function msText(ms) {
  if (ms == null) return "";
  const s = Math.floor(ms / 1000);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

export function bytesText(n) {
  if (n == null) return "";
  if (n >= 1024 ** 3) return `${(n / 1024 ** 3).toFixed(1)}GB`;
  if (n >= 1024 ** 2) return `${(n / 1024 ** 2).toFixed(1)}MB`;
  return `${Math.max(1, Math.round(n / 1024))}KB`;
}

/** 받기 전 · 빈 목록 · 실패 · 준비 중 화면 조각. */
export const state = {
  loading: (text = t("common.loading")) => html`<div class="state loading" role="status"><span class="spin" aria-hidden="true"></span>${text}</div>`,
  empty: (title, sub = "", action = "") => html`<div class="state empty"><b>${title}</b>${sub ? html`<p>${sub}</p>` : ""}${action}</div>`,
  error: (err) => {
    if (err?.code === "api.not_ready") {
      return html`<div class="state ready"><b>${t("common.not_ready")}</b><p>${err.message}</p></div>`;
    }
    if (err?.code === "config.missing_base_url") {
      return html`<div class="state error"><b>${t("common.no_server")}</b><p>${t("common.no_server_sub")}</p></div>`;
    }
    // 없는 것(지워졌거나 주소가 틀림) · 볼 권한 없음은 다시 시도해도 같으니 돌아갈 곳을 준다
    if (err?.status === 404 || err?.status === 403) {
      return html`<div class="state empty"><b>${err.status === 404 ? t("common.not_found") : t("common.forbidden")}</b><p>${err.status === 404 ? t("common.not_found_sub") : err.message ?? ""}</p><a class="b sm" href="${globalThis.location?.pathname?.startsWith("/admin") ? "/admin/" : "/"}" data-home>${t("common.go_home")}</a></div>`;
    }
    return html`<div class="state error"><b>${t("common.load_failed")}</b><p>${err?.message ?? t("common.try_later")}</p><button type="button" class="b sm" data-retry>${t("common.retry")}</button></div>`;
  },
};

/**
 * el 안에 load()의 결과를 그린다. 받는 동안은 로딩, 실패하면 오류(다시 시도 버튼),
 * render가 빈 값을 돌려주면 아무것도 그리지 않는다.
 * @returns {Promise<unknown>} load 결과(실패하면 undefined)
 */
export async function view(el, load, render, { loadingText } = {}) {
  // 다시 불러올 때(탭 · 분야 바꾸기) 지금 높이를 잡아 둬서 목록이 줄었다 늘며 아래가 꿈틀하지 않게 한다
  const keep = el.offsetHeight;
  if (keep) el.style.minHeight = `${keep}px`;
  el.innerHTML = String(state.loading(loadingText));
  try {
    const data = await load();
    const out = render(data);
    if (out != null) el.innerHTML = String(out);
    return data;
  } catch (err) {
    el.innerHTML = String(state.error(err));
    el.querySelector("[data-retry]")?.addEventListener("click", () => view(el, load, render, { loadingText }));
    return undefined;
  } finally {
    if (keep) el.style.minHeight = "";
  }
}

/** 버튼을 누르는 동안 막고, 실패하면 오류를 알린다. */
export async function busy(btn, fn) {
  if (btn?.disabled) return undefined;
  if (btn) btn.disabled = true;
  try {
    return await fn();
  } catch (err) {
    toast(err?.message ?? t("common.failed"));
    return undefined;
  } finally {
    if (btn) btn.disabled = false;
  }
}

let toastTimer;
export function toast(message) {
  let t = document.getElementById("toast");
  if (!t) {
    t = document.createElement("div");
    t.id = "toast";
    t.setAttribute("role", "status");
    t.setAttribute("aria-live", "polite");
    document.body.append(t);
  }
  t.textContent = message;
  t.classList.add("on");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove("on"), 2600);
}

/** 확인 창. 확인을 누르면 true, 입력 칸이 있으면 그 값들을 돌려준다. 닫으면 null. */
/** 받침에 맞는 목적격 조사(을/를). 뒤에 붙은 괄호 설명은 빼고, 한글이 아니면 '을(를)' */
export function eulReul(label) {
  const word = String(label).replace(/\s*\([^()]*\)\s*$/, "") || label;
  const c = String(word).trim().slice(-1).charCodeAt(0);
  if (!(c >= 0xac00 && c <= 0xd7a3)) return `${word}을(를)`;
  return `${word}${(c - 0xac00) % 28 ? "을" : "를"}`;
}

/**
 * 확인 창. fields가 있으면 입력값 객체를, 없으면 true를, 닫으면 null을 돌려준다.
 * validate(values)가 글자를 돌려주면(비동기도 됨) 창을 닫지 않고 그 안내를 보여 준다 — 입력한 값이 그대로 남는다.
 */
export function confirmDialog({ title, body = "", fields = [], ok = t("common.ok"), cancel = t("common.close"), danger = false, validate = null }) {
  return new Promise((resolve) => {
    const ov = document.createElement("div");
    ov.className = "dialog-ov";
    ov.innerHTML = String(html`<div class="dialog" role="dialog" aria-modal="true" aria-label="${title}">
      <button type="button" class="xbtn" data-x aria-label="${t("common.close")}" hidden></button><h3>${title}</h3>${body ? html`<p class="sub">${raw(body)}</p>` : ""}
      ${fields.map(
        (f) => html`<label class="lab${f.label ? "" : " nl"}">${f.label}${f.required ? " *" : ""}
          ${f.type === "textarea"
            ? html`<textarea class="inp" data-k="${f.key}" placeholder="${f.placeholder ?? ""}">${f.value ?? ""}</textarea>`
            : f.type === "select"
              ? html`<select class="inp" data-k="${f.key}">${f.options.map((o) => html`<option value="${o[0]}"${o[0] === f.value ? raw(" selected") : ""}>${o[1]}</option>`)}</select>`
              : f.type === "file"
                ? html`<input class="inp" data-k="${f.key}" type="file" accept="${f.accept ?? ""}">`
                : f.type === "checkbox"
                  ? html`<span style="display:flex;gap:8px;align-items:flex-start;margin-top:6px"><input data-k="${f.key}" type="checkbox"${f.value ? raw(" checked") : ""} style="margin-top:3px"><small class="note">${f.text ?? ""}</small></span>`
                : html`<input class="inp" data-k="${f.key}" type="${f.type ?? "text"}" value="${f.value ?? ""}" placeholder="${f.placeholder ?? ""}"${f.readonly ? raw(" readonly") : ""}>`}
        </label>`,
      )}
      <p class="err" data-err></p>
      <div class="acts">${cancel ? html`<button type="button" class="b" data-x>${cancel}</button>` : ""}<button type="button" class="b ${danger ? "rd" : "dk"}" data-ok>${ok}</button></div>
    </div>`);
    const onKey = (e) => {
      // Esc로 닫는다(QA M-8)
      if (e.key === "Escape") close(null);
    };
    const close = (v) => {
      document.removeEventListener("keydown", onKey);
      ov.remove();
      resolve(v);
    };
    document.addEventListener("keydown", onKey);
    ov.addEventListener("click", async (e) => {
      if (e.target === ov || e.target.closest("[data-x]")) close(null);
      const okBtn = e.target.closest("[data-ok]");
      if (okBtn && !okBtn.disabled) {
        const errEl = ov.querySelector("[data-err]");
        errEl.textContent = "";
        const values = {};
        for (const f of fields) {
          const input = ov.querySelector(`[data-k="${f.key}"]`);
          if (f.type === "file") {
            values[f.key] = [...(input.files ?? [])];
            continue;
          }
          if (f.type === "checkbox") {
            if (f.required && !input.checked) {
              errEl.textContent = t("common.need_check", { label: f.label });
              return;
            }
            values[f.key] = input.checked;
            continue;
          }
          const v = input.value.trim();
          if (f.required && !v) {
            errEl.textContent = t(f.type === "select" ? "common.need_pick" : "common.need_input", { label: f.label, label_obj: eulReul(f.label) });
            return;
          }
          values[f.key] = f.type === "number" ? (v === "" ? null : Number(v)) : v;
        }
        if (validate) {
          okBtn.disabled = true;
          let msg = null;
          try {
            msg = await validate(values);
          } catch (err) {
            msg = err?.message ?? t("common.save_failed");
          }
          okBtn.disabled = false;
          if (msg) {
            errEl.textContent = msg;
            return;
          }
        }
        close(fields.length ? values : true);
      }
    });
    document.body.append(ov);
    ov.querySelector("[data-k], [data-ok]")?.focus();
  });
}
