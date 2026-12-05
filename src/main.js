import { TelegramClient, Api } from "telegram";
import { StringSession } from "telegram/sessions";
import { NewMessage } from "telegram/events";
import { CustomFile } from "telegram/client/uploads";
import "./style.css";

/* ───────── хранилище и настройки ───────── */

const LS = { session: "gg_session", api: "gg_api", prefs: "gg_prefs" };
const ACCENTS = [
  { c: "#39ff88", out: "#eaff5a", name: "зелёный" },
  { c: "#ffb000", out: "#fff1c2", name: "янтарный" },
  { c: "#5ce1ff", out: "#ffffff", name: "голубой" },
  { c: "#e8e8e8", out: "#ffd84d", name: "белый" },
];
const prefs = Object.assign({ accent: "#39ff88", scan: true }, readJSON(LS.prefs));

function readJSON(key) {
  try { return JSON.parse(localStorage.getItem(key) || "null") || {}; } catch { return {}; }
}
function savePrefs() { localStorage.setItem(LS.prefs, JSON.stringify(prefs)); applyPrefs(); }
function applyPrefs() {
  const a = ACCENTS.find((x) => x.c === prefs.accent) || ACCENTS[0];
  document.documentElement.style.setProperty("--acc", a.c);
  document.documentElement.style.setProperty("--out", a.out);
  document.body.classList.toggle("noscan", !prefs.scan);
}
function getApi() {
  const envId = Number(import.meta.env.VITE_API_ID), envHash = import.meta.env.VITE_API_HASH;
  if (envId && envHash) return { id: envId, hash: envHash };
  const s = readJSON(LS.api);
  return s.id && s.hash ? s : null;
}

/* ───────── утилиты ───────── */

const $app = document.getElementById("app");
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const linkify = (s) => esc(s).replace(/\bhttps?:\/\/[^\s<]+/g, (u) => `<a href="${u}" target="_blank" rel="noopener noreferrer">${u}</a>`);
const pad = (n) => String(n).padStart(2, "0");
const WD = ["вс", "пн", "вт", "ср", "чт", "пт", "сб"];
const MON = ["янв", "фев", "мар", "апр", "мая", "июн", "июл", "авг", "сен", "окт", "ноя", "дек"];

function hhmm(unix) { const d = new Date(unix * 1000); return `${pad(d.getHours())}:${pad(d.getMinutes())}`; }
function shortDate(unix) {
  if (!unix) return "";
  const d = new Date(unix * 1000), now = new Date();
  if (d.toDateString() === now.toDateString()) return hhmm(unix);
  if (now - d < 6 * 864e5) return WD[d.getDay()];
  return `${pad(d.getDate())}.${pad(d.getMonth() + 1)}`;
}
function dayLabel(unix) {
  const d = new Date(unix * 1000), now = new Date();
  if (d.toDateString() === now.toDateString()) return "сегодня";
  if (d.toDateString() === new Date(now - 864e5).toDateString()) return "вчера";
  return `${d.getDate()} ${MON[d.getMonth()]}${d.getFullYear() !== now.getFullYear() ? " " + d.getFullYear() : ""}`;
}
function toast(text, ms = 2600) {
  const el = document.createElement("div");
  el.className = "toast g";
  el.textContent = text;
  document.body.appendChild(el);
  setTimeout(() => el.remove(), ms);
}
function nameOf(ent) {
  if (!ent) return "?";
  if (ent.title) return ent.title;
  return [ent.firstName, ent.lastName].filter(Boolean).join(" ") || ent.username || "удалённый";
}
function mediaLabel(m) {
  if (m.photo) return "[фото]";
  if (m.sticker) return "[стикер]";
  if (m.voice) return "[голосовое]";
  if (m.videoNote) return "[кружок]";
  if (m.gif) return "[gif]";
  if (m.video) return "[видео]";
  if (m.audio) return "[аудио]";
  if (m.document) return `[файл ${m.file?.name || ""}]`.replace(" ]", "]");
  if (m.geo || m.venue) return "[место]";
  if (m.poll) return "[опрос]";
  if (m.contact) return "[контакт]";
  if (m.action) return "[служебное]";
  return m.media ? "[медиа]" : "";
}
function preview(m) {
  if (!m) return "";
  const body = m.message || mediaLabel(m);
  return (m.out ? "ты: " : "") + body.replace(/\s+/g, " ");
}

// iOS: при открытой клавиатуре подгоняем высоту под видимую область
if (window.visualViewport) {
  const fit = () => {
    document.documentElement.style.setProperty("--app-h", `${window.visualViewport.height}px`);
    window.scrollTo(0, 0);
  };
  window.visualViewport.addEventListener("resize", fit);
  fit();
}

/* ───────── состояние ───────── */

const st = {
  client: null, me: null, dialogs: [], filter: "all", query: "",
  screen: "boot", chat: null, msgs: [], loadingOlder: false, noMore: false,
};

/* ───────── экран: первая настройка (api_id / api_hash) ───────── */

const LOGO = `╔══════════════════════════╗
║  ▓▓▓  G L A S S G R A M  ║
║  ▓▓▓  ────────────────── ║
║  ▓▓▓  v0.1 · mobile tty  ║
╚══════════════════════════╝`;

function showSetup() {
  st.screen = "setup";
  $app.innerHTML = `
  <div class="screen scroll">
    <pre class="logo" aria-hidden="true">${LOGO}</pre>
    <h1 class="title">&gt; setup --api<span class="cursor"></span></h1>
    <p class="note">Нужны api_id и api_hash твоего приложения. Получить: my.telegram.org → API development tools. Это делается один раз, ключи хранятся только на этом устройстве.</p>
    <form class="panel g" id="f">
      <label class="field"><span class="label">API_ID</span><input name="id" inputmode="numeric" autocomplete="off" placeholder="1234567" required></label>
      <div class="sep"></div>
      <label class="field"><span class="label">API_HASH</span><input name="hash" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="0123456789abcdef…" required></label>
    </form>
    <button class="primary" form="f">[ СОХРАНИТЬ ⏎ ]</button>
  </div>`;
  $app.querySelector("#f").addEventListener("submit", (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
    const id = Number(String(fd.get("id")).trim()), hash = String(fd.get("hash")).trim();
    if (!id || !/^[0-9a-f]{32}$/i.test(hash)) return toast("api_id — число, api_hash — 32 символа 0-9a-f");
    localStorage.setItem(LS.api, JSON.stringify({ id, hash }));
    boot();
  });
}

/* ───────── экран: вход ───────── */

const bootLines = [];
function logLine(kind, text) {
  bootLines.push({ kind, text });
  const el = document.getElementById("bootlog");
  if (el) el.innerHTML = renderBootLog();
}
function renderBootLog() {
  return bootLines.slice(-6).map((l, i, a) => {
    const tag = l.kind === "ok" ? "[ ok ]" : l.kind === "err" ? "[fail]" : "[ .. ]";
    const cur = i === a.length - 1 && l.kind === "wait" ? '<span class="cursor"></span>' : "";
    return `<div><span class="${l.kind}">${tag}</span> ${esc(l.text)}${cur}</div>`;
  }).join("");
}

function showAuthShell() {
  st.screen = "auth";
  $app.innerHTML = `
  <div class="screen scroll">
    <pre class="logo" aria-hidden="true">${LOGO}</pre>
    <h1 class="title" id="authTitle">&gt; auth</h1>
    <div class="bootlog" id="bootlog">${renderBootLog()}</div>
    <div id="authForm"></div>
  </div>`;
}

// Спрашивает у пользователя телефон / код / пароль и возвращает Promise с ответом
function ask(kind, hint) {
  if (st.screen !== "auth") showAuthShell();
  const cfg = {
    phone: { cmd: "auth --phone", label: "НОМЕР ТЕЛЕФОНА", type: "tel", ph: "+7 999 123-45-67", ac: "tel", wait: "ожидание номера телефона",
      note: "Номер уходит напрямую на серверы Telegram, приложение его никуда не отправляет." },
    code: { cmd: "auth --code", label: "КОД ИЗ TELEGRAM", type: "text", ph: "12345", ac: "one-time-code", wait: "код отправлен, ждём ввод",
      note: "Код пришёл в Telegram на другом твоём устройстве или по SMS. Никому его не сообщай." },
    password: { cmd: "auth --2fa", label: "ОБЛАЧНЫЙ ПАРОЛЬ", type: "password", ph: hint ? `подсказка: ${hint}` : "пароль", ac: "current-password", wait: "включена двухэтапная проверка",
      note: "Пароль двухэтапной проверки, который ты задавал в настройках Telegram." },
  }[kind];
  logLine("wait", cfg.wait);
  document.getElementById("authTitle").innerHTML = `&gt; ${cfg.cmd}`;
  const box = document.getElementById("authForm");
  box.innerHTML = `
    <form class="panel g" id="af" style="margin-top:6px">
      <label class="field"><span class="label">${cfg.label}</span>
        <input name="v" type="${cfg.type}" autocomplete="${cfg.ac}" ${kind === "code" ? 'inputmode="numeric"' : ""} placeholder="${esc(cfg.ph)}" required></label>
    </form>
    <p class="note" style="margin:12px 0">${cfg.note}</p>
    <button class="primary" form="af">[ ДАЛЕЕ ⏎ ]</button>`;
  const input = box.querySelector("input");
  setTimeout(() => input.focus(), 50);
  return new Promise((resolve) => {
    box.querySelector("form").addEventListener("submit", (e) => {
      e.preventDefault();
      const v = input.value.trim();
      if (!v) return;
      box.querySelector("button").disabled = true;
      bootLines[bootLines.length - 1].kind = "ok";
      logLine("wait", kind === "phone" ? "отправляем код" : "проверяем");
      resolve(kind === "phone" ? v.replace(/[^\d+]/g, "") : v);
    }, { once: true });
  });
}

const ERR = {
  PHONE_NUMBER_INVALID: "неверный номер", PHONE_CODE_INVALID: "неверный код", PHONE_CODE_EXPIRED: "код устарел, запроси новый",
  PASSWORD_HASH_INVALID: "неверный пароль", FLOOD: "слишком много попыток, подожди", API_ID_INVALID: "неверные api_id / api_hash",
};
function errText(e) {
  const m = String(e?.errorMessage || e?.message || e);
  const key = Object.keys(ERR).find((k) => m.includes(k));
  return key ? ERR[key] : m;
}

/* ───────── запуск ───────── */

async function boot() {
  applyPrefs();
  const api = getApi();
  if (!api) return showSetup();

  bootLines.length = 0;
  showAuthShell();
  logLine("ok", "gramjs загружен");
  logLine("wait", "соединение с сервером");

  st.client = new TelegramClient(new StringSession(localStorage.getItem(LS.session) || ""), api.id, api.hash, {
    connectionRetries: 5, useWSS: true,
    deviceModel: "GlassGram Web", systemVersion: navigator.platform || "web", appVersion: "0.1",
    langCode: "ru", systemLangCode: "ru",
  });
  st.client.setLogLevel("error");

  try {
    await st.client.connect();
  } catch (e) {
    bootLines[bootLines.length - 1].kind = "err";
    logLine("err", "нет связи: " + errText(e));
    return;
  }
  bootLines[bootLines.length - 1].kind = "ok";
  logLine("ok", "шифрование MTProto 2.0");

  if (!(await st.client.checkAuthorization())) {
    try {
      await st.client.start({
        phoneNumber: () => ask("phone"),
        phoneCode: () => ask("code"),
        password: (hint) => ask("password", hint),
        onError: (e) => {
          const t = errText(e);
          logLine("err", t);
          if (t === ERR.API_ID_INVALID) { localStorage.removeItem(LS.api); setTimeout(showSetup, 1500); return true; }
          return false; // false: спросить ещё раз
        },
      });
    } catch (e) {
      logLine("err", errText(e));
      return;
    }
  }
  localStorage.setItem(LS.session, st.client.session.save());
  logLine("ok", "вход выполнен, загружаем чаты");

  st.me = await st.client.getMe();
  await loadDialogs();
  st.client.addEventHandler(onNewMessage, new NewMessage({}));
  showList();
}

/* ───────── данные ───────── */

async function loadDialogs() {
  const ds = await st.client.getDialogs({ limit: 100 });
  st.dialogs = ds.map((d) => ({
    id: d.id.toString(),
    entity: d.entity,
    title: d.title || d.name || nameOf(d.entity),
    unread: d.unreadCount || 0,
    date: d.date || d.message?.date || 0,
    last: preview(d.message),
    type: d.isUser ? "dm" : d.isGroup ? "groups" : "channels",
    pinned: !!d.pinned,
  }));
}

let reloadTimer = 0;
async function onNewMessage(ev) {
  const m = ev.message;
  const cid = String(m.chatId ?? "");
  const d = st.dialogs.find((x) => x.id === cid);
  const open = st.screen === "chat" && st.chat?.id === cid;

  if (d) {
    d.last = preview(m);
    d.date = m.date;
    if (!m.out && !open) d.unread++;
    if (!d.pinned) { st.dialogs.splice(st.dialogs.indexOf(d), 1); st.dialogs.splice(st.dialogs.filter((x) => x.pinned).length, 0, d); }
  } else {
    clearTimeout(reloadTimer);
    reloadTimer = setTimeout(async () => { await loadDialogs(); if (st.screen === "list") renderRows(); }, 800);
  }

  if (open) {
    if (!st.msgs.some((x) => x.id === m.id)) {
      try { await m.getSender(); } catch {}
      st.msgs.push(m);
      renderLog(true);
      st.client.markAsRead(st.chat.entity).catch(() => {});
    }
  } else if (st.screen === "list") {
    renderRows();
  }
}

/* ───────── экран: список чатов ───────── */

function visibleDialogs() {
  const q = st.query.toLowerCase();
  return st.dialogs.filter((d) => (st.filter === "all" || d.type === st.filter) && (!q || d.title.toLowerCase().includes(q)));
}

function showList() {
  st.screen = "list";
  st.chat = null;
  const unread = st.dialogs.reduce((n, d) => n + (d.unread ? 1 : 0), 0);
  $app.innerHTML = `
  <div class="screen">
    <div class="head">
      <span class="meta" style="flex:1">glassgram v0.1 · ${st.dialogs.length} чатов · ${unread} new</span>
      <button class="btn g" id="cfg">[cfg]</button>
    </div>
    <h1 class="title">&gt; chats --${st.filter}<span class="cursor"></span></h1>
    <div class="chips" id="chips">
      ${["all", "dm", "groups", "channels"].map((f) => `<button class="chip g ${f === st.filter ? "on" : ""}" data-f="${f}">--${f}</button>`).join("")}
    </div>
    <div class="scroll table g" id="rows"></div>
    <form class="cmd g" id="cmd">
      <span style="font-weight:800">$</span>
      <input id="cmdIn" aria-label="Команда или поиск" placeholder="open аня · find текст" autocomplete="off" autocapitalize="off" spellcheck="false" value="${esc(st.query)}">
      <span class="meta">⏎</span>
    </form>
  </div>`;
  renderRows();

  $app.querySelector("#cfg").onclick = showSettings;
  $app.querySelector("#chips").onclick = (e) => {
    const f = e.target.closest("[data-f]")?.dataset.f;
    if (f) { st.filter = f; showList(); }
  };
  $app.querySelector("#rows").onclick = (e) => {
    const id = e.target.closest("[data-id]")?.dataset.id;
    const d = st.dialogs.find((x) => x.id === id);
    if (d) openChat(d);
  };
  const input = $app.querySelector("#cmdIn");
  input.oninput = () => {
    const v = input.value.trim();
    if (!/^(open|find|cfg)\b/.test(v)) { st.query = v; renderRows(); }
  };
  $app.querySelector("#cmd").onsubmit = (e) => {
    e.preventDefault();
    const v = input.value.trim();
    const [cmd, ...rest] = v.split(/\s+/);
    const arg = rest.join(" ").toLowerCase();
    if (cmd === "cfg") return showSettings();
    if (cmd === "open" && arg) {
      const d = st.dialogs.find((x) => x.title.toLowerCase().includes(arg));
      return d ? openChat(d) : toast(`чат «${arg}» не найден`);
    }
    st.query = cmd === "find" ? arg : v;
    renderRows();
    input.blur();
  };
}

function renderRows() {
  const el = document.getElementById("rows");
  if (!el) return;
  const list = visibleDialogs();
  el.innerHTML = `<div class="thead"><span style="width:40px">NEW</span><span style="flex:1">ЧАТ</span><span>ВРЕМЯ</span></div>` +
    (list.length ? list.map((d) => `
      <button class="row" data-id="${d.id}">
        <div class="l1"><span class="new ${d.unread ? "hot" : "cold"}">${d.unread ? "+" + (d.unread > 99 ? "99" : d.unread) : d.pinned ? "^^" : "··"}</span><span class="name">${esc(d.title)}</span><span class="time">${shortDate(d.date)}</span></div>
        <div class="l2">└ ${esc(d.last) || "&nbsp;"}</div>
      </button>`).join("") : `<div class="sys" style="padding:16px 0">ничего не найдено</div>`);
}

/* ───────── экран: переписка ───────── */

function statusOf(d) {
  const e = d.entity;
  if (d.type !== "dm") {
    const n = e?.participantsCount;
    return (d.type === "channels" ? "канал" : "группа") + (n ? ` · ${n} участн.` : "");
  }
  if (e?.bot) return "бот";
  const s = e?.status?.className;
  if (s === "UserStatusOnline") return "в сети";
  if (s === "UserStatusRecently") return "был(а) недавно";
  if (s === "UserStatusOffline") return "был(а) " + shortDate(e.status.wasOnline);
  return "личный чат";
}

async function openChat(d) {
  st.screen = "chat";
  st.chat = d;
  st.msgs = [];
  st.noMore = false;
  $app.innerHTML = `
  <div class="screen">
    <div class="head">
      <button class="btn g" id="back" aria-label="Назад к чатам">[← q]</button>
      <div style="flex:1;min-width:0">
        <h1 class="title" style="font-size:18px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">&gt; open ${esc(d.title.toLowerCase())}</h1>
        <div class="meta">${esc(statusOf(d))}</div>
      </div>
    </div>
    <div class="scroll" id="scroller"><div class="log" id="log"><div class="sys">[ .. ] загрузка истории<span class="cursor"></span></div></div></div>
    <div class="chips">
      <button class="chip g" data-cmd="photo">/фото</button>
      <button class="chip g" data-cmd="file">/файл</button>
      <button class="chip g" data-cmd="top">/наверх</button>
    </div>
    <form class="composer" id="send">
      <label class="cmd g" style="flex:1;min-width:0">
        <span style="font-weight:800;flex:none;max-width:40%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;text-transform:lowercase">${esc(d.title.split(" ")[0])} $</span>
        <input id="msgIn" aria-label="Сообщение" placeholder="сообщение" autocomplete="off">
      </label>
      <button class="send" aria-label="Отправить">⏎</button>
    </form>
    <input type="file" id="fileIn" hidden>
  </div>`;

  $app.querySelector("#back").onclick = () => showList();
  const scroller = $app.querySelector("#scroller");
  scroller.addEventListener("scroll", () => { if (scroller.scrollTop < 60) loadOlder(); });
  scroller.onclick = onLogClick;

  const fileIn = $app.querySelector("#fileIn");
  $app.querySelector(".chips").onclick = (e) => {
    const c = e.target.closest("[data-cmd]")?.dataset.cmd;
    if (c === "top") return loadOlder(true);
    if (c) { fileIn.accept = c === "photo" ? "image/*" : ""; fileIn.dataset.kind = c; fileIn.click(); }
  };
  fileIn.onchange = () => { const f = fileIn.files[0]; fileIn.value = ""; if (f) sendFile(f, fileIn.dataset.kind); };

  const input = $app.querySelector("#msgIn");
  $app.querySelector("#send").onsubmit = async (e) => {
    e.preventDefault();
    const text = input.value.trim();
    if (!text) return;
    input.value = "";
    try {
      const m = await st.client.sendMessage(d.entity, { message: text });
      if (m && !st.msgs.some((x) => x.id === m.id)) { st.msgs.push(m); renderLog(true); }
    } catch (err) {
      input.value = text;
      toast("не отправилось: " + errText(err));
    }
  };

  try {
    const ms = await st.client.getMessages(d.entity, { limit: 50 });
    if (st.chat !== d) return;
    st.msgs = [...ms].reverse();
    st.noMore = ms.length < 50;
    renderLog(true, true);
    d.unread = 0;
    st.client.markAsRead(d.entity).catch(() => {});
  } catch (err) {
    document.getElementById("log").innerHTML = `<div class="sys"><span style="color:var(--danger)">[fail]</span> ${esc(errText(err))}</div>`;
  }
}

async function loadOlder(force) {
  if (st.loadingOlder || st.noMore || !st.msgs.length || !st.chat) return;
  st.loadingOlder = true;
  const d = st.chat, scroller = document.getElementById("scroller");
  const prevH = scroller.scrollHeight;
  try {
    const ms = await st.client.getMessages(d.entity, { limit: 50, offsetId: st.msgs[0].id });
    if (st.chat !== d) return;
    if (ms.length < 50) st.noMore = true;
    st.msgs = [...ms].reverse().concat(st.msgs);
    renderLog(false);
    scroller.scrollTop = force ? 0 : scroller.scrollHeight - prevH;
  } catch (err) {
    toast(errText(err));
  } finally {
    st.loadingOlder = false;
  }
}

function senderLabel(m) {
  if (m.out) return "ты";
  if (st.chat.type === "dm") return st.chat.title.split(" ")[0];
  if (st.chat.type === "channels" && !m.sender) return "канал";
  return nameOf(m.sender).split(" ")[0];
}

function renderLog(stick, force) {
  const log = document.getElementById("log"), scroller = document.getElementById("scroller");
  if (!log) return;
  const atBottom = scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight < 120;
  let lastDay = "", html = st.noMore ? `<div class="day">──── начало переписки ────</div>` : "";
  for (const m of st.msgs) {
    const day = dayLabel(m.date);
    if (day !== lastDay) { html += `<div class="day">──────── ${day} ────────</div>`; lastDay = day; }
    if (m.action) { html += `<div class="sys" style="text-align:center">* ${esc(actionText(m))}</div>`; continue; }
    const media = mediaLabel(m);
    const mediaBlock = m.media && !m.webPreview && media ? `
      <button class="media g" data-mid="${m.id}">
        <div class="bar"><span>${esc(media)}</span><span style="font-weight:800">▸ open</span></div>
      </button>` : "";
    html += `<div class="msg ${m.out ? "out" : ""}">
      <span class="t">${hhmm(m.date)}</span>
      <span class="w">${esc(senderLabel(m))}&gt;</span>
      <span class="x">${m.message ? linkify(m.message) : ""}${mediaBlock}</span>
    </div>`;
  }
  log.innerHTML = html || `<div class="sys">сообщений пока нет</div>`;
  if (force || (stick && atBottom)) scroller.scrollTop = scroller.scrollHeight;
}

function actionText(m) {
  const n = m.action?.className || "";
  if (n.includes("ChatAddUser")) return "кто-то вступил в чат";
  if (n.includes("ChatDeleteUser")) return "кто-то вышел из чата";
  if (n.includes("PinMessage")) return "сообщение закреплено";
  if (n.includes("PhoneCall")) return "звонок";
  if (n.includes("ChatEditTitle")) return "название изменено";
  return "служебное сообщение";
}

async function onLogClick(e) {
  const btn = e.target.closest("[data-mid]");
  if (!btn || btn.dataset.busy) return;
  const m = st.msgs.find((x) => String(x.id) === btn.dataset.mid);
  if (!m) return;
  btn.dataset.busy = "1";
  btn.querySelector(".bar span:last-child").textContent = "[ .. ]";
  try {
    const buf = await st.client.downloadMedia(m, {});
    const mime = m.document?.mimeType || (m.photo ? "image/jpeg" : "application/octet-stream");
    const url = URL.createObjectURL(new Blob([buf], { type: mime }));
    let inner;
    if (mime.startsWith("image/")) inner = `<img src="${url}" alt="">`;
    else if (mime.startsWith("video/")) inner = `<video src="${url}" controls playsinline></video>`;
    else if (mime.startsWith("audio/") || m.voice) inner = `<audio src="${url}" controls style="width:100%;margin-top:8px"></audio>`;
    else inner = `<a href="${url}" download="${esc(m.file?.name || "file")}" style="display:block;margin-top:8px">▸ сохранить ${esc(m.file?.name || "файл")}</a>`;
    btn.outerHTML = `<div class="media g"><div class="bar"><span>${esc(mediaLabel(m))}</span></div>${inner}</div>`;
  } catch (err) {
    delete btn.dataset.busy;
    btn.querySelector(".bar span:last-child").textContent = "[fail]";
    toast("не скачалось: " + errText(err));
  }
}

async function sendFile(f, kind) {
  const d = st.chat;
  const log = document.getElementById("log");
  const line = document.createElement("div");
  line.className = "sys";
  line.textContent = `[ .. ] загрузка ${f.name}`;
  log?.appendChild(line);
  try {
    const buf = Buffer.from(await f.arrayBuffer());
    const m = await st.client.sendFile(d.entity, {
      file: new CustomFile(f.name, f.size, "", buf),
      forceDocument: kind === "file",
      workers: 2,
    });
    line.remove();
    if (st.chat === d && m && !st.msgs.some((x) => x.id === m.id)) { st.msgs.push(m); renderLog(true, true); }
  } catch (err) {
    line.textContent = `[fail] ${f.name}: ${errText(err)}`;
  }
}

/* ───────── экран: настройки ───────── */

async function showSettings() {
  st.screen = "settings";
  const me = st.me || {};
  const phone = me.phone ? `+${me.phone.slice(0, 1)} *** ***-**-${me.phone.slice(-2)}` : "";
  $app.innerHTML = `
  <div class="screen">
    <div class="head">
      <button class="btn g" id="back" aria-label="Назад к чатам">[← q]</button>
      <h1 class="title">&gt; config</h1>
    </div>
    <div class="scroll">
      <div class="panel g" style="flex-direction:row;align-items:center">
        <span style="width:48px;height:48px;border-radius:10px;border:1px solid var(--acc);display:flex;align-items:center;justify-content:center;font-size:20px;font-weight:800;flex:none">${esc(nameOf(me).slice(0, 1).toUpperCase())}</span>
        <div style="min-width:0;font-size:13px;line-height:1.5">
          <div style="font-size:15px;font-weight:800">${esc(me.username ? "@" + me.username : nameOf(me))}</div>
          <div style="color:var(--soft)">${esc(phone)}</div>
        </div>
      </div>

      <div class="label" style="margin-top:18px">## ВИД</div>
      <div class="kv"><span>акцент</span><span style="display:flex;gap:8px" id="acc">
        ${ACCENTS.map((a) => `<button class="sw ${a.c === prefs.accent ? "on" : ""}" style="background:${a.c}" data-c="${a.c}" aria-label="${a.name}"></button>`).join("")}
      </span></div>
      <div class="kv"><span>развёртка</span><button id="scan" style="font-weight:800;padding:8px 0">[${prefs.scan ? " вкл " : "выкл"}]</button></div>
      <div class="kv"><span>шрифт</span><span class="v">jetbrains mono</span></div>

      <div class="label" style="margin-top:18px">## АККАУНТ</div>
      <div class="kv"><span>активные сессии</span><span class="v" id="sess">…</span></div>
      <div class="kv"><span>чатов загружено</span><span class="v">${st.dialogs.length}</span></div>
      <div class="kv"><span>api_id</span><span class="v">${esc(getApi()?.id)}</span></div>
      <div class="kv"><span>сбросить api ключи</span><button id="resetApi" class="v" style="padding:8px 0">[reset]</button></div>

      <div class="panel g" style="margin-top:16px;font-size:13px;flex-direction:row;gap:6px">предпросмотр: <b>аня&gt;</b> привет! <span style="color:var(--out)">ты&gt; хай</span></div>
    </div>
    <button class="danger" id="logout">$ logout</button>
  </div>`;

  $app.querySelector("#back").onclick = () => showList();
  $app.querySelector("#acc").onclick = (e) => {
    const c = e.target.closest("[data-c]")?.dataset.c;
    if (c) { prefs.accent = c; savePrefs(); showSettings(); }
  };
  $app.querySelector("#scan").onclick = () => { prefs.scan = !prefs.scan; savePrefs(); showSettings(); };
  $app.querySelector("#resetApi").onclick = () => {
    if (!confirm("Сбросить api_id и api_hash? Понадобится ввести их заново.")) return;
    localStorage.removeItem(LS.api);
    location.reload();
  };
  $app.querySelector("#logout").onclick = async () => {
    if (!confirm("Выйти из аккаунта на этом устройстве?")) return;
    try { await st.client.invoke(new Api.auth.LogOut()); } catch {}
    localStorage.removeItem(LS.session);
    location.reload();
  };

  try {
    const r = await st.client.invoke(new Api.account.GetAuthorizations());
    const el = document.getElementById("sess");
    if (el) el.textContent = String(r.authorizations.length);
  } catch {
    const el = document.getElementById("sess");
    if (el) el.textContent = "—";
  }
}

boot().catch((e) => {
  console.error(e);
  logLine("err", errText(e));
});
