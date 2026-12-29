import { initializeApp } from "https://www.gstatic.com/firebasejs/10.12.4/firebase-app.js";
import { getAuth, GoogleAuthProvider, signInWithPopup, onAuthStateChanged, signOut } from "https://www.gstatic.com/firebasejs/10.12.4/firebase-auth.js";
import {
  getFirestore, collection, doc, onSnapshot, setDoc, deleteDoc, writeBatch, deleteField,
} from "https://www.gstatic.com/firebasejs/10.12.4/firebase-firestore.js";
import { firebaseConfig } from "./config.js";

// =====================================================================
// Firebase i stan
// =====================================================================

const fb = initializeApp(firebaseConfig);
const auth = getAuth(fb);
const db = getFirestore(fb);

const COLS = ["reminders", "vehicles", "categories", "fuel", "settlements", "expenses", "allowances", "allowancePlans", "parts", "repairs", "attachments", "importSkip"];
const state = { uid: null, vehicleId: localStorage.getItem("vehicleId"), view: "dashboard", data: {}, ui: {} };
COLS.forEach((c) => (state.data[c] = []));
let unsub = [];

const userCol = (name) => collection(db, "users", state.uid, name);
const userDoc = (name, id) => doc(db, "users", state.uid, name, id);
const newId = () => doc(userCol("ids")).id;

onAuthStateChanged(auth, (user) => {
  unsub.forEach((u) => u());
  unsub = [];
  if (!user) {
    state.uid = null;
    show("login");
    return;
  }
  state.uid = user.uid;
  $("#userEmail").textContent = user.email || "";
  show("app");
  COLS.forEach((name) => {
    unsub.push(onSnapshot(userCol(name), (snap) => {
      state.data[name] = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
      if (name === "repairs") state.data.repairs.forEach((r) => { r.kind = kindOf(r); });
      if (name === "parts" || name === "repairs") syncOwnParts();
      scheduleRender();
    }, (err) => console.warn(name, err)));
  });
});

$("#loginBtn").onclick = async () => {
  $("#loginError").textContent = "";
  try { await signInWithPopup(auth, new GoogleAuthProvider()); }
  catch (e) { $("#loginError").textContent = "Logowanie nie powiodło się: " + e.message; }
};
$("#logoutBtn").onclick = () => signOut(auth);
$("#vehicleSelect").onchange = (e) => { state.vehicleId = e.target.value; localStorage.setItem("vehicleId", state.vehicleId); render(); };

function show(which) {
  $("#login").classList.toggle("hidden", which !== "login");
  $("#app").classList.toggle("hidden", which !== "app");
}

// =====================================================================
// Pomocnicze
// =====================================================================

function $(s) { return document.querySelector(s); }

/** Tworzy element DOM; tekst zawsze przez textContent (bez wstrzykiwania HTML). */
function h(tag, attrs = {}, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v === null || v === undefined || v === false) continue;
    if (k.startsWith("on")) el.addEventListener(k.slice(2).toLowerCase(), v);
    else if (k === "class") el.className = v;
    else if (k === "value") el.value = v;
    else if (k === "checked") el.checked = !!v;
    else if (k === "style") el.style.cssText = v;
    else el.setAttribute(k, v === true ? "" : v);
  }
  for (const c of children.flat(Infinity)) {
    if (c === null || c === undefined || c === false) continue;
    el.append(c instanceof Node ? c : document.createTextNode(String(c)));
  }
  return el;
}

const moneyFmt = new Intl.NumberFormat("pl-PL", { style: "currency", currency: "PLN" });
const numFmt = (d) => new Intl.NumberFormat("pl-PL", { minimumFractionDigits: d, maximumFractionDigits: d });
const money = (v) => moneyFmt.format(v || 0);
const num = (v, d = 2) => numFmt(d).format(v || 0);
const DAY = 86400000;
const fmtDate = (ms) => { if (!ms && ms !== 0) return ""; const s = new Date(ms).toISOString().slice(0, 10); return `${s.slice(8, 10)}.${s.slice(5, 7)}.${s.slice(0, 4)}`; };
const isoDate = (ms) => new Date(ms || todayMs()).toISOString().slice(0, 10);
const parseIso = (s) => { const [y, m, d] = s.split("-").map(Number); return Date.UTC(y, m - 1, d); };
function todayMs() { const n = new Date(); return Date.UTC(n.getFullYear(), n.getMonth(), n.getDate()); }
const monthKey = (ms) => new Date(ms).toISOString().slice(0, 7);
const MONTHS = ["styczeń", "luty", "marzec", "kwiecień", "maj", "czerwiec", "lipiec", "sierpień", "wrzesień", "październik", "listopad", "grudzień"];
const monthLabel = (k) => { const [y, m] = k.split("-"); const n = MONTHS[Number(m) - 1] || k; return n[0].toUpperCase() + n.slice(1) + " " + y; };
const parseNum = (s) => { if (s === null || s === undefined) return null; const v = Number(String(s).replace(/[\s\u00a0\u202f]/g, "").replace(",", ".")); return Number.isFinite(v) && String(s).trim() !== "" ? v : null; };
const plain = (v, d = 2) => (v === null || v === undefined ? "" : Number(v).toFixed(d).replace(".", ","));
const PL_MAP = { ą: "a", ć: "c", ę: "e", ł: "l", ń: "n", ó: "o", ś: "s", ź: "z", ż: "z" };
const slug = (t) => t.toLowerCase().split("").map((c) => PL_MAP[c] || c).join("").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
const prevMonthKey = () => { const n = new Date(); const d = new Date(Date.UTC(n.getFullYear(), n.getMonth() - 1, 1)); return d.toISOString().slice(0, 7); };
const addMonth = (k, n = 1) => { const [y, m] = k.split("-").map(Number); return new Date(Date.UTC(y, m - 1 + n, 1)).toISOString().slice(0, 7); };
const log = (tag) => (e) => { console.warn(tag, e); toast("Błąd zapisu: " + e.message); };

function toast(msg) {
  const t = h("div", { style: "position:fixed;bottom:20px;left:50%;transform:translateX(-50%);background:#1b2230;color:#fff;padding:10px 16px;border-radius:8px;z-index:20" }, msg);
  document.body.append(t);
  setTimeout(() => t.remove(), 3500);
}

// Dane bieżącego pojazdu
const V = () => state.data.vehicles.find((v) => v.id === state.vehicleId) || state.data.vehicles.filter((v) => v.active !== false)[0] || state.data.vehicles[0];
const forVehicle = (name) => { const v = V(); return v ? state.data[name].filter((x) => x.vehicleId === v.id) : []; };
const catById = () => Object.fromEntries(state.data.categories.map((c) => [c.id, c]));
function catPath(id) {
  const m = catById(); const c = m[id]; if (!c) return "bez kategorii";
  const p = c.parentId ? m[c.parentId] : null; return p ? `${p.name} › ${c.name}` : c.name;
}
const topCat = (id) => { const m = catById(); const c = m[id]; if (!c) return "Inne"; return c.parentId ? (m[c.parentId]?.name || c.name) : c.name; };
function categoryOptions(selected, groups = null) {
  const cats = state.data.categories.filter((c) => c.active !== false || c.id === selected);
  const parents = cats.filter((c) => !c.parentId && (!groups || groups.includes(c.id))).sort((a, b) => (a.order || 0) - (b.order || 0));
  const opts = [];
  for (const p of parents) {
    opts.push(h("option", { value: p.id, selected: p.id === selected }, p.name));
    cats.filter((c) => c.parentId === p.id).sort((a, b) => (a.order || 0) - (b.order || 0))
      .forEach((c) => opts.push(h("option", { value: c.id, selected: c.id === selected }, "\u00a0\u00a0\u00a0" + c.name)));
  }
  return opts;
}

const repairTotal = (r) => (r.items || []).reduce((s, i) => s + (Number(i.quantity) || 0) * (Number(i.unitPrice) || 0), 0);
/** Rozbicie naprawy: robocizna, części (warsztatowe + własne), materiały. */
const repairSplit = (r) => {
  const by = (...t) => (r.items || []).filter((i) => t.includes(i.type)).reduce((s, i) => s + (Number(i.quantity) || 0) * (Number(i.unitPrice) || 0), 0);
  return { labor: by("labor"), parts: by("part", "own"), material: by("material"), other: 0 };
};
/** Rodzaje prac przy aucie – jak w życiu. */
const KIND_LABEL = { service: "Eksploatacja / serwis", repair: "Naprawa", upgrade: "Ulepszenie", tires: "Opony" };
const KIND_SHORT = { service: "Eksploatacja", repair: "Naprawy", upgrade: "Ulepszenia", tires: "Opony" };
const KIND_HINT = {
  service: "Wszystko działa i ma tak zostać: olej, filtry, klocki, tarcze, świece, przegląd.",
  repair: "Coś nie działa albo działa nieprawidłowo.",
  upgrade: "Lepiej niż fabrycznie, bez związku z awarią: np. oświetlenie, podgrzewane fotele.",
  tires: "Zakup opon, wymiana sezonowa, wyważanie, przechowanie.",
};
const KIND_GROUPS = { service: ["eksploatacja", "serwis-okresowy"], repair: ["naprawy"], upgrade: ["akcesoria-i-doposazenie"], tires: ["opony"] };
const kindOfGroup = (g) => Object.keys(KIND_GROUPS).find((k) => KIND_GROUPS[k].includes(g)) || null;
/** Rodzaj pracy: wybrany wprost albo wynikający z kategorii (starsze wpisy miały tylko kategorię). */
const kindOf = (r) => (r.kind && r.kind !== "repair" ? r.kind : kindOfGroup((r.categoryId || "").split("--")[0]) || "repair");
/** Pozycja „Moja część” z ceną zakupu. */
const ownItem = (p) => { const q = Number(p.quantity) || 1; return { type: "own", name: p.name, partNumber: p.partNumber || "", quantity: q, unitPrice: (Number(p.price) || 0) / q, partId: p.id }; };
const ITEM_LABEL = { labor: "Robocizna", part: "Część", material: "Materiał", own: "Moja część" };
const REFUND_LABEL = { none: "koszt prywatny", pending: "do rozliczenia", submitted: "faktura oddana", refunded: "zwrot otrzymany" };

function consumption(fuels) {
  const sorted = fuels.filter((f) => f.odometer > 0).sort((a, b) => a.odometer - b.odometer || a.date - b.date);
  const per = {}; let last = null; let liters = 0; let tl = 0; let td = 0;
  for (const f of sorted) {
    if (last === null) { if (f.fullTank !== false) last = f.odometer; continue; }
    liters += f.liters || 0;
    if (f.fullTank !== false) {
      const dist = f.odometer - last;
      if (dist > 0) { per[f.id] = liters * 100 / dist; tl += liters; td += dist; }
      last = f.odometer; liters = 0;
    }
  }
  return { per, avg: td > 0 ? tl * 100 / td : null, distance: td };
}

function planFor(month) {
  return state.data.allowancePlans.filter((p) => month >= p.fromMonth && (!p.toMonth || month <= p.toMonth))
    .sort((a, b) => (b.fromMonth > a.fromMonth ? 1 : -1))[0];
}
function dueMonths() {
  const last = prevMonthKey(); const set = new Set();
  for (const p of state.data.allowancePlans) {
    if (!p.fromMonth) continue;
    for (let m = p.fromMonth; m <= last && (!p.toMonth || m <= p.toMonth); m = addMonth(m)) set.add(m);
  }
  return [...set].sort().reverse();
}
function overdueMonths() {
  const by = Object.fromEntries(state.data.allowances.map((a) => [a.id, a]));
  return dueMonths().filter((m) => !(by[m] && (by[m].received || by[m].notApplicable)));
}

// =====================================================================
// Render
// =====================================================================

const VIEWS = [
  ["dashboard", "Pulpit"], ["journal", "Dziennik"], ["repairs", "Prace przy aucie"], ["parts", "Części"],
  ["fuel", "Tankowania"], ["refunds", "Zwroty"], ["allowance", "Ryczałt"], ["reminders", "Przypomnienia"], ["stats", "Statystyki"], ["settings", "Ustawienia"],
];

let renderPending = false;
function scheduleRender() {
  // Nie przerywamy pisania w polu – odświeżenie po opuszczeniu pola.
  const a = document.activeElement;
  if (a && $("#main").contains(a) && ["INPUT", "TEXTAREA"].includes(a.tagName)) {
    if (!renderPending) { renderPending = true; a.addEventListener("blur", () => { renderPending = false; render(); }, { once: true }); }
    return;
  }
  render();
}

const charts = [];
function render() {
  if (!state.uid) return;
  charts.splice(0).forEach((c) => c.destroy());
  // Pojazdy
  const sel = $("#vehicleSelect");
  const v = V();
  sel.replaceChildren(...state.data.vehicles.map((x) => h("option", { value: x.id, selected: v && x.id === v.id }, x.name || "Pojazd")));
  // Menu
  const badges = {
    repairs: forVehicle("repairs").filter((r) => r.draft).length,
    refunds: forVehicle("fuel").filter((f) => f.refundStatus === "pending").length,
    allowance: overdueMonths().length,
    reminders: reminderList().filter((x) => x.info.state === "overdue" || x.info.state === "soon").length,
  };
  $("#nav").replaceChildren(...VIEWS.map(([id, label]) => h("a", {
    class: state.view === id ? "active" : "", onclick: () => { state.view = id; if (id === "dashboard") state.pigShown = false; render(); },
  }, label, badges[id] ? h("span", { class: "badge" }, badges[id]) : null)));
  const main = $("#main");
  const scroll = main.scrollTop;
  if (!v && !["allowance", "settings"].includes(state.view)) {
    main.replaceChildren(h("h1", {}, "Brak pojazdu"), h("p", {}, "Dodaj pojazd w aplikacji na telefonie (Więcej → Pojazdy)."));
    return;
  }
  const fn = { dashboard: viewDashboard, journal: viewJournal, expenses: viewExpenses, repairs: viewRepairs, parts: viewParts, fuel: viewFuel, refunds: viewRefunds, allowance: viewAllowance, reminders: viewReminders, stats: viewStats, settings: viewSettings }[state.view];
  main.replaceChildren(...[].concat(fn()).filter((x) => x != null && x !== false));
  main.scrollTop = scroll;
}

// =====================================================================
// Sortowanie i wyszukiwanie w tabelach
// =====================================================================

/** Sortowanie: kolumny { label, sort: (r) => wartość, num? }. Stan w state.ui.sort[id]. */
function sortRows(id, rows, cols, defCol = 0, defDir = -1) {
  const st = ((state.ui.sort ||= {})[id] ||= { col: defCol, dir: defDir });
  const col = cols[st.col];
  if (!col || !col.sort) return rows;
  const val = (r) => { const v = col.sort(r); return v === null || v === undefined || v === "" ? null : v; };
  return [...rows].sort((a, b) => {
    const x = val(a), y = val(b);
    if (x === null && y === null) return 0;
    if (x === null) return 1;
    if (y === null) return -1;
    const c = typeof x === "number" && typeof y === "number" ? x - y : String(x).localeCompare(String(y), "pl", { numeric: true });
    return c * st.dir;
  });
}
function sortHead(id, cols, first = null, defCol = 0, defDir = -1) {
  const st = ((state.ui.sort ||= {})[id] ||= { col: defCol, dir: defDir });
  return h("thead", {}, h("tr", {}, first, cols.map((c, i) => h("th", {
    class: (c.num ? "num " : "") + (c.sort ? "sortable" : ""),
    onclick: c.sort ? () => { if (st.col === i) st.dir = -st.dir; else { st.col = i; st.dir = c.num || c.date ? -1 : 1; } render(); } : null,
  }, c.label, c.sort && st.col === i ? (st.dir > 0 ? " ▲" : " ▼") : ""))));
}
/** Pole wyszukiwania działające w trakcie pisania (zachowuje kursor po odświeżeniu). */
function searchBox(id, placeholder) {
  const ui = ((state.ui.search ||= {})[id] ||= { q: "" });
  if (ui.refocus) {
    ui.refocus = false;
    setTimeout(() => { const el = document.getElementById("search-" + id); if (el) { el.focus(); el.setSelectionRange(ui.caret ?? el.value.length, ui.caret ?? el.value.length); } });
  }
  return h("input", { id: "search-" + id, type: "search", placeholder, value: ui.q, style: "min-width:260px",
    oninput: (e) => { ui.q = e.target.value; ui.caret = e.target.selectionStart; clearTimeout(ui.timer); ui.timer = setTimeout(() => { ui.refocus = true; render(); }, 200); } });
}
function searchFilter(id, rows, textFn) {
  const q = (((state.ui.search ||= {})[id] ||= { q: "" }).q || "").toLowerCase();
  const words = q.split(/\s+/).filter(Boolean);
  if (!words.length) return rows;
  return rows.filter((r) => { const t = textFn(r).toLowerCase(); return words.every((w) => t.includes(w) || t.includes(w.replace(".", ","))); });
}

// =====================================================================
// Modal
// =====================================================================

function modal(title, body, actions, opts = {}) {
  const back = h("div", { class: "modal-back", onclick: (e) => { if (e.target === back) close(); } });
  const close = () => { back.remove(); opts.onClose?.(); };
  const box = h("div", { class: "modal" + (opts.wide ? " wide" : "") }, h("h2", {}, title), body, h("div", { class: "actions" }, actions(close)));
  back.append(box);
  $("#modalRoot").append(back);
  const first = box.querySelector("input, select, textarea");
  if (first) first.focus();
  return close;
}
const field = (label, input) => [h("label", {}, label), input];
const confirmDialog = (title, text, onOk) => modal(title, h("p", {}, text), (close) => [
  h("button", { class: "btn", onclick: close }, "Anuluj"),
  h("button", { class: "btn primary", onclick: () => { onOk(); close(); } }, "Potwierdź"),
]);

// =====================================================================
// Koszty – wspólne zestawienie wszystkich wydatków pojazdu
// =====================================================================

/** Rodzaj kosztu – jak w życiu. Koszt utrzymania to wszystko poza ulepszeniami, zakupem i finansowaniem. */
const CLASS_LABEL = { fuel: "Paliwo", service: "Eksploatacja i serwis", repairs: "Naprawy", tires: "Opony", insurance: "Ubezpieczenie",
  fees: "Opłaty i drogi", care: "Myjnia i kosmetyka", other: "Inne", upgrades: "Ulepszenia", purchase: "Zakup i finansowanie" };
const CLASS_COLOR = { fuel: "#e8453c", service: "#3d3d3d", repairs: "#f19a94", tires: "#6b6b6b", insurance: "#b02a22",
  fees: "#f5c6c2", care: "#9fd3b0", other: "#d9d9d9", upgrades: "#9a9a9a", purchase: "#cfcfcf" };
const UPKEEP = ["fuel", "service", "repairs", "tires", "insurance", "fees", "care", "other"];
const GROUP_CLASS = { "paliwo": "fuel", "eksploatacja": "service", "serwis-okresowy": "service", "naprawy": "repairs", "opony": "tires",
  "ubezpieczenie": "insurance", "oplaty": "fees", "drogi": "fees", "myjnia-i-kosmetyka": "care",
  "akcesoria-i-doposazenie": "upgrades", "zakup-i-sprzedaz-pojazdu": "purchase", "finansowanie": "purchase" };
function costClass(categoryId, fallback = "other") {
  const m = catById(); const c = m[categoryId];
  const top = c ? (c.parentId || c.id) : (categoryId || "").split("--")[0];
  return GROUP_CLASS[top] || fallback;
}
const KIND_CLASS = { service: "service", repair: "repairs", upgrade: "upgrades", tires: "tires" };

/** Lista pozycji kosztowych: paliwo, wydatki, naprawy, części (bez zwróconych). */
function costEntries() {
  const out = [];
  forVehicle("fuel").forEach((f) => out.push({ date: f.date, amount: f.total || 0, group: "Paliwo", cls: "fuel", kind: "fuel" }));
  forVehicle("expenses").forEach((e) => out.push({ date: e.date, amount: e.amount || 0, group: topCat(e.categoryId), cls: costClass(e.categoryId), kind: "expense", split: { labor: 0, parts: 0, material: 0, other: e.amount || 0 } }));
  const repairs = forVehicle("repairs");
  const repairIds = new Set(repairs.map((r) => r.id));
  repairs.forEach((r) => out.push({ date: r.date, amount: repairTotal(r), group: CLASS_LABEL[KIND_CLASS[kindOf(r)]],
    cls: KIND_CLASS[kindOf(r)], kind: "repair", split: repairSplit(r) }));
  // Część zamontowana w naprawie liczy się w tej naprawie, nie w dniu zakupu.
  forVehicle("parts").filter((p) => p.status !== "returned" && !(p.repairId && repairIds.has(p.repairId)))
    .forEach((p) => out.push({ date: p.date, amount: p.price || 0, group: topCat(p.categoryId), cls: costClass(p.categoryId), kind: "part", split: { labor: 0, parts: p.price || 0, material: 0, other: 0 } }));
  return out;
}

/** Kluczowe dane za okres [from, to) w ms (null = cały okres). */
const splitText = (s) => [["robocizna", s.labor], ["części", s.parts], ["materiały", s.material], ["inne wydatki", s.other]]
  .filter(([, v]) => v > 0.004).map(([l, v]) => `${l} ${money(v)}`).join(" · ");

/** Naprawa to kontener: ilość i cena własnej części zawsze jak w jej zakupie (też dla starszych wpisów z ceną 0). */
let syncTimer = null;
function syncOwnParts() {
  clearTimeout(syncTimer);
  syncTimer = setTimeout(() => {
    const parts = Object.fromEntries(state.data.parts.map((p) => [p.id, p]));
    const b = writeBatch(db); let n = 0;
    state.data.repairs.forEach((r) => {
      let changed = false;
      const items = (r.items || []).map((i) => {
        const p = i.type === "own" && i.partId && parts[i.partId];
        if (!p) return i;
        const o = ownItem(p);
        if (Math.abs((i.quantity || 0) - o.quantity) > 1e-6 || Math.abs((i.unitPrice || 0) - o.unitPrice) > 0.004) { changed = true; return { ...i, quantity: o.quantity, unitPrice: o.unitPrice }; }
        return i;
      });
      if (changed) { b.set(userDoc("repairs", r.id), repairData({ ...r, items })); n++; }
    });
    if (n) b.commit().catch(log("syncOwnParts"));
  }, 1500);
}

function keyStats(from, to) {
  const inP = (ms) => ms != null && (from == null || ms >= from) && (to == null || ms < to);
  const costs = costEntries().filter((c) => inP(c.date));
  const sum = (cls) => costs.filter((c) => c.cls === cls).reduce((s, c) => s + c.amount, 0);
  const fuels = forVehicle("fuel").filter((f) => inP(f.date));
  const odoPoints = [...forVehicle("fuel").map((f) => [f.date, f.odometer]), ...forVehicle("repairs").map((r) => [r.date, r.odometer])].filter(([, o]) => o > 0);
  const inside = odoPoints.filter(([d]) => inP(d)).map(([, o]) => o);
  const before = odoPoints.filter(([d]) => from != null && d < from).map(([, o]) => o);
  const start = before.length ? Math.max(...before) : inside.length ? Math.min(...inside) : null;
  const km = inside.length && start != null ? Math.max(...inside) - start : 0;
  const refunds = forVehicle("settlements").filter((s) => s.refunded && inP(s.refundDate)).reduce((s, x) => s + (x.refundAmount ?? x.total), 0);
  const allowance = state.data.allowances.filter((a) => a.received && inP(parseIso(a.id + "-01"))).reduce((s, a) => s + (a.amount || 0), 0);
  const split = (cls) => costs.filter((c) => c.cls === cls && c.split).reduce((a, c) => ({ labor: a.labor + c.split.labor, parts: a.parts + c.split.parts, material: a.material + c.split.material, other: a.other + c.split.other }), { labor: 0, parts: 0, material: 0, other: 0 });
  const by = Object.fromEntries(Object.keys(CLASS_LABEL).map((k) => [k, sum(k)]));
  const splits = Object.fromEntries(Object.keys(CLASS_LABEL).map((k) => [k, split(k)]));
  const fuel = by.fuel, repairs = by.repairs, upgrades = by.upgrades, purchase = by.purchase;
  const operating = UPKEEP.reduce((a, k) => a + by[k], 0);
  const income = refunds + allowance;
  const cons = consumption(fuels);
  return {
    by, splits, fuel, repairs, upgrades, purchase, operating, refunds, allowance, income, km,
    liters: fuels.reduce((s, f) => s + (f.liters || 0), 0), consumption: cons.avg,
    fuelPer100: km ? fuel * 100 / km : null, operatingPer100: km ? operating * 100 / km : null,
    balanceOperating: income - operating, balanceAll: income - Object.values(by).reduce((a, v) => a + v, 0),
  };
}

// =====================================================================
// Pulpit
// =====================================================================

function viewDashboard() {
  const v = V();
  const thisMonth = monthKey(todayMs());
  const year = thisMonth.slice(0, 4);
  const costs = costEntries();
  const monthSum = costs.filter((c) => monthKey(c.date) === thisMonth).reduce((s, c) => s + c.amount, 0);
  const yearCosts = costs.filter((c) => monthKey(c.date).startsWith(year));
  const yearSum = yearCosts.reduce((s, c) => s + c.amount, 0);
  const fuels = forVehicle("fuel");
  const cons = consumption(fuels);
  const lastOdo = Math.max(0, ...fuels.map((f) => f.odometer || 0), ...forVehicle("repairs").map((r) => r.odometer || 0));
  const pending = fuels.filter((f) => f.refundStatus === "pending");
  const waiting = forVehicle("settlements").filter((s) => !s.refunded);
  const drafts = forVehicle("repairs").filter((r) => r.draft);
  const stock = forVehicle("parts").filter((p) => p.status === "stock");
  const overdue = overdueMonths();

  const todo = [];
  if (drafts.length) todo.push(h("li", {}, h("button", { class: "link", onclick: () => { state.view = "repairs"; render(); } }, `Naprawy do uzupełnienia: ${drafts.length}`)));
  if (pending.length) todo.push(h("li", {}, h("button", { class: "link", onclick: () => { state.view = "refunds"; render(); } }, `Faktury za paliwo do oddania: ${pending.length} (${money(pending.reduce((s, f) => s + f.total, 0))})`)));
  if (waiting.length) todo.push(h("li", {}, `Oddane faktury czekają na zwrot: ${money(waiting.reduce((s, x) => s + x.total, 0))}`));
  if (overdue.length) todo.push(h("li", {}, h("button", { class: "link", onclick: () => { state.view = "allowance"; render(); } }, `Ryczałt do pobrania: ${overdue.map(monthLabel).join(", ")}`)));
  reminderList().filter((x) => x.info.state === "overdue" || x.info.state === "soon").forEach((x) => todo.push(h("li", {},
    h("button", { class: "link", onclick: () => { state.view = "reminders"; render(); } }, `${x.r.title}: ${x.info.text}`))));
  if (stock.length) todo.push(h("li", {}, h("button", { class: "link", onclick: () => { state.view = "parts"; render(); } }, `Części na stanie (niezamontowane): ${stock.length}`)));

  const chartCanvas = h("canvas");
  const box = h("div", { class: "chart-box" }, chartCanvas);
  setTimeout(() => {
    const months = []; for (let i = 11; i >= 0; i--) months.push(addMonth(thisMonth, -i));
    const groups = ["Paliwo", "Pozostałe"];
    const data = groups.map((g) => months.map((m) => costs.filter((c) => monthKey(c.date) === m && (g === "Paliwo" ? c.group === "Paliwo" : c.group !== "Paliwo")).reduce((s, c) => s + c.amount, 0)));
    charts.push(new Chart(chartCanvas, {
      type: "bar",
      data: { labels: months.map((m) => MONTHS[Number(m.slice(5)) - 1].slice(0, 3)), datasets: groups.map((g, i) => ({ label: g, data: data[i], backgroundColor: i ? "#9a9a9a" : "#e8453c", stack: "s" })) },
      options: { maintainAspectRatio: false, plugins: { legend: { position: "bottom" } }, scales: { y: { ticks: { callback: (x) => num(x, 0) + " zł" } } } },
    }));
  });

  const monthOf = (m) => costs.filter((c) => monthKey(c.date) === m).reduce((s, c) => s + c.amount, 0);
  const prevMonths = []; for (let i = 1; i <= 11; i++) prevMonths.push(monthOf(addMonth(thisMonth, -i)));
  const firstCard = card(monthLabel(thisMonth), money(monthSum), "koszty w tym miesiącu");
  firstCard.classList.add("has-pig");
  pigMoodNow = pigMood(monthSum, prevMonths);
  firstCard.append(pigMascot(pigMoodNow, pigNotes(lastOdo)));

  return [
    h("h1", {}, v.name || "Pulpit"),
    h("div", { class: "cards pig-cards" },
      firstCard,
      card(`Rok ${year}`, money(yearSum), "koszty od początku roku"),
      card("Przebieg", lastOdo ? num(lastOdo, 0) + " km" : "—", "ostatni zapisany"),
      card("Spalanie", cons.avg ? num(cons.avg) + " l/100" : "—", cons.distance ? `na ${num(cons.distance, 0)} km` : ""),
    ),
    h("div", { class: "grid2" },
      h("div", { class: "panel" }, h("h2", {}, "Do zrobienia"), todo.length ? h("ul", {}, todo) : h("p", { class: "muted" }, "Wszystko załatwione.")),
      h("div", { class: "panel" }, h("h2", {}, "Koszty – ostatnie 12 miesięcy"), box),
    ),
  ];
}

// =====================================================================
// Maskotka – świnka zerka zza karty kosztów miesiąca
// =====================================================================
const PIG_LINES = {
  happy: ["Tak trzymać, skarbonka oddycha!", "Taniej niż zwykle. Brawo!", "Chrum! Jest dobrze.", "Portfel mówi: dziękuję.", "Spokojny miesiąc. Oby tak dalej."],
  worried: ["Bywało gorzej. Chyba.", "Każda naprawa to inwestycja w spokój.", "Ja też zamykam oczy…", "Spokojnie, {car} jest tego warte!", "Głęboki wdech. Chrum."],
  shocked: ["Rekord miesiąca… oddychaj!", "Skarbonka bez dna, mówiłam!", "Za to jaki komfort jazdy!", "Najdroższy miesiąc. Ale już za nami.", "Chrum?! Tyle?"],
};

const PIG_TALK = "auto.pigTalk";
const pigTalk = () => { const v = Number(ls(PIG_TALK)); return ls(PIG_TALK) === "" ? 2 : (Number.isFinite(v) ? v : 2); };
const carName = () => (V() && V().name) || "auto";
let pigMoodNow = "happy";

/** Reakcja świnki po zapisie – wyskakuje w prawym górnym rogu. */
function pigSay(text) {
  if (pigTalk() < 1) return;
  if (Array.isArray(text)) text = text[Math.floor(Math.random() * text.length)];
  document.querySelectorAll(".pig-toast").forEach((x) => x.remove());
  const bubble = h("div", { class: "pig-bubble on" }, text);
  const face = h("button", { class: "pig", "aria-label": "Zamknij" });
  face.innerHTML = pigSvg(pigMoodNow, true);
  const t = h("div", { class: "pig-toast" }, bubble, face);
  face.addEventListener("click", () => t.remove());
  document.body.append(t);
  setTimeout(() => t.classList.add("on"), 20);
  setTimeout(() => { t.classList.remove("on"); setTimeout(() => t.remove(), 300); }, 4800);
}

function pigFuel(entry) {
  const others = forVehicle("fuel");
  const c = consumption([...others, entry]).per[entry.id];
  const avg = consumption(others).avg;
  const car = carName();
  if (c == null) pigSay(`Zatankowane! ${num(entry.liters)} l i jedziemy dalej.`);
  else if (!avg) pigSay(`${num(c)} l/100 km. Zapamiętam na przyszłość!`);
  else if (c <= avg * 0.95) pigSay(`${num(c)} l/100 – ${car} dziś łaskawe!`);
  else if (c >= avg * 1.1) pigSay(`Ciężka noga? ${num(c)} l/100…`);
  else pigSay(`${num(c)} l/100 – w normie. Chrum!`);
}

const pigInvoices = (n) => n === 1 ? "1 fakturę" : (n % 10 >= 2 && n % 10 <= 4 && !(n % 100 >= 12 && n % 100 <= 14)) ? `${n} faktury` : `${n} faktur`;

/** Sprawy do załatwienia i okazje – świnka mówi o nich najpierw. */
function pigNotes(odo) {
  const notes = [];
  const v = V() || {};
  const today = new Date(todayMs());
  const days = (ms) => Math.round((ms - todayMs()) / DAY);
  const over = overdueMonths();
  if (over.length) notes.push(`Pracodawca coś Ci wisi – pobierz ryczałt za ${monthLabel(over[0]).toLowerCase()}!`);
  const pending = forVehicle("fuel").filter((f) => f.refundStatus === "pending");
  if (pending.length) notes.push(`Masz ${pigInvoices(pending.length)} w kieszeni. Oddaj, zanim się zgubią!`);
  if (v.insuranceUntil) { const d = days(v.insuranceUntil); if (d < 0) notes.push("OC wygasło! Nie wyjeżdżaj bez polisy."); else if (d <= 30) notes.push(`OC kończy się za ${d} dni – czas porównać oferty!`); }
  if (v.inspectionUntil) { const d = days(v.inspectionUntil); if (d < 0) notes.push("Przegląd techniczny po terminie! Szybko na stację."); else if (d <= 30) notes.push(`Przegląd techniczny za ${d} dni. Umówić się?`); }
  reminderList().forEach((x) => {
    if (x.info.state === "overdue") notes.push(`${x.r.title}: ${x.info.text}! Nie odkładaj tego.`);
    else if (x.info.state === "soon") notes.push(`Zbliża się: ${x.r.title} (${x.info.text}). Umówić się?`);
  });
  if (odo >= 10000 && odo % 10000 < 1000) notes.push(`${num(Math.floor(odo / 10000) * 10000, 0)} km! Gratulacje dla ${carName()}.`);
  const m = today.getUTCMonth() + 1, d = today.getUTCDate();
  if (m === 12 && d >= 20 && d <= 26) notes.push("Wesołych Świąt! Niech Mikołaj nie przyniesie rachunku z warsztatu.");
  else if ((m === 12 && d === 31) || (m === 1 && d <= 3)) notes.push("Szczęśliwego Nowego Roku! Oby tańszego w serwisie.");
  else if ((m === 10 && d >= 15) || (m === 11 && d <= 15)) notes.push("Czas na zimówki! Poniżej 7°C letnie już nie trzymają.");
  else if ((m === 3 && d >= 25) || m === 4) notes.push("Czas na letnie opony! Zimówki zasłużyły na odpoczynek.");
  return notes;
}

function pigMood(current, previous) {
  const past = previous.filter((x) => x > 0);
  if (current <= 0 || !past.length) return "happy";
  if (current > Math.max(...past)) return "shocked";
  return current > (past.reduce((a, b) => a + b, 0) / past.length) * 1.2 ? "worried" : "happy";
}

function pigHeadSvg(face) {
  const R = "#E8453C", RD = "#C62F28", K = "#2B2B2B";
  return `<path d="M24 34 L28 4 L50 24 Z" fill="${R}"/><path d="M29 26 L31 12 L42 22 Z" fill="${RD}"/>
<path d="M96 34 L92 4 L70 24 Z" fill="${R}"/><path d="M91 26 L89 12 L78 22 Z" fill="${RD}"/>
<ellipse cx="60" cy="54" rx="42" ry="35" fill="${R}"/><rect x="50" y="22" width="20" height="4.5" rx="2.2" fill="${K}"/>
<circle cx="31" cy="66" r="7" fill="#F7B5B0" opacity=".7"/><circle cx="89" cy="66" r="7" fill="#F7B5B0" opacity=".7"/>
<circle cx="44" cy="46" r="10" fill="#fff"/><circle cx="76" cy="46" r="10" fill="#fff"/>
<circle cx="44" cy="49" r="5" fill="${K}"/><circle cx="76" cy="49" r="5" fill="${K}"/>
<circle cx="45.6" cy="47.4" r="1.6" fill="#fff"/><circle cx="77.6" cy="47.4" r="1.6" fill="#fff"/>
<ellipse cx="60" cy="68" rx="16" ry="11" fill="#F4A29C"/><ellipse cx="54" cy="68" rx="2.6" ry="3.6" fill="${RD}"/><ellipse cx="66" cy="68" rx="2.6" ry="3.6" fill="${RD}"/>
${face}`;
}

function pigSvg(mood, full = false) {
  const R = "#E8453C", K = "#2B2B2B", T = "#8EC9F0";
  let face = "";
  if (mood === "happy") face = `<path d="M50 81 Q60 90 70 81" fill="none" stroke="${K}" stroke-width="2.8" stroke-linecap="round"/>`;
  else if (mood === "worried") face = `<path d="M34 33 L50 37 M86 33 L70 37" stroke="${K}" stroke-width="2.8" stroke-linecap="round"/><path d="M52 85 Q60 80 68 85" fill="none" stroke="${K}" stroke-width="2.8" stroke-linecap="round"/><path d="M103 28 Q109 38 103 42 Q97 38 103 28 Z" fill="${T}"/>`;
  else face = `<path d="M34 30 Q44 24 52 30 M68 30 Q76 24 86 30" fill="none" stroke="${K}" stroke-width="2.8" stroke-linecap="round"/><ellipse cx="60" cy="85" rx="5" ry="6" fill="${K}"/><path d="M37 56 Q35 66 38 72 M83 56 Q85 66 82 72" fill="none" stroke="${T}" stroke-width="3" stroke-linecap="round"/>`;
  if (full) return `<svg viewBox="0 0 120 92" width="60" height="46" aria-hidden="true">${pigHeadSvg(face)}</svg>`;
  const hoof = (x) => `<rect x="${x}" y="80" width="22" height="13" rx="6" fill="${R}"/><rect x="${x}" y="88" width="22" height="5" rx="2.5" fill="${K}"/>`;
  return `<svg viewBox="0 0 120 96" width="84" height="67" aria-hidden="true">
<defs><clipPath id="pigClip"><rect x="0" y="0" width="120" height="83.3"/></clipPath></defs>
<g clip-path="url(#pigClip)">${pigHeadSvg(face)}</g>${hoof(22)}${hoof(76)}</svg>`;
}

function pigMascot(mood, notes) {
  const car = carName();
  const quips = PIG_LINES[mood].map((x) => x.replace("{car}", car)).sort(() => Math.random() - 0.5);
  const pool = [...notes, ...quips];
  const talk = pigTalk();
  let idx = -1;
  let timer = null;
  const bubble = h("div", { class: "pig-bubble" });
  const pig = h("button", { class: "pig", title: "Chrum!", "aria-label": "Maskotka – pokaż tekst" });
  pig.innerHTML = pigSvg(mood);
  const show = (text) => {
    bubble.textContent = text;
    bubble.classList.add("on");
    clearTimeout(timer);
    timer = setTimeout(() => bubble.classList.remove("on"), 5500);
  };
  pig.addEventListener("click", () => { idx = (idx + 1) % pool.length; show(pool[idx]); });
  const first = notes[0] || (talk >= 2 ? quips[0] : null);
  // Dane spływają kilkoma porcjami – dymek pokazujemy po ostatnim odświeżeniu, raz na wejście na pulpit.
  clearTimeout(state.pigTimer);
  if (first && talk >= 1 && !state.pigShown) {
    state.pigTimer = setTimeout(() => { state.pigShown = true; idx = pool.indexOf(first); show(first); }, 900);
  }
  return h("div", { class: "pig-wrap" }, bubble, pig);
}

function card(label, value, sub) {
  return h("div", { class: "card" }, h("div", { class: "label" }, label), h("div", { class: "value" }, value), sub ? h("div", { class: "sub" }, sub) : null);
}

// =====================================================================
// Wydatki – z porządkowaniem zbiorczym
// =====================================================================

function viewExpenses() {
  const ui = (state.ui.expenses ||= { year: "", cat: "", selected: new Set() });
  const all = forVehicle("expenses");
  const years = [...new Set(all.map((e) => monthKey(e.date).slice(0, 4)))].sort().reverse();
  const cols = [
    { label: "Data", sort: (e) => e.date, date: true }, { label: "Kategoria", sort: (e) => catPath(e.categoryId) },
    { label: "Opis", sort: (e) => e.notes || "" }, { label: "Sprzedawca", sort: (e) => e.vendor || "" }, { label: "Kwota", sort: (e) => e.amount, num: true },
  ];
  const filtered = searchFilter("expenses", all, (e) => `${e.notes} ${e.vendor} ${catPath(e.categoryId)} ${fmtDate(e.date)} ${plain(e.amount)} ${money(e.amount)}`);
  const list = filtered
    .filter((e) => !ui.year || monthKey(e.date).startsWith(ui.year))
    .filter((e) => !ui.cat || e.categoryId === ui.cat || catById()[e.categoryId]?.parentId === ui.cat)
  ;
  const sorted = sortRows("expenses", list, cols);
  // zaznaczenie tylko w obrębie widocznych
  for (const id of [...ui.selected]) if (!list.some((e) => e.id === id)) ui.selected.delete(id);
  const selected = list.filter((e) => ui.selected.has(e.id));

  const toolbar = h("div", { class: "toolbar" },
    h("select", { onchange: (e) => { ui.year = e.target.value; render(); } },
      h("option", { value: "" }, "Wszystkie lata"), years.map((y) => h("option", { value: y, selected: y === ui.year }, y))),
    h("select", { onchange: (e) => { ui.cat = e.target.value; render(); } },
      h("option", { value: "" }, "Wszystkie kategorie"), categoryOptions(ui.cat)),
    searchBox("expenses", "Szukaj: opis, sprzedawca, kategoria, kwota…"),
    h("span", { class: "spacer" }),
    h("span", { class: "muted" }, `${list.length} pozycji · ${money(list.reduce((s, e) => s + e.amount, 0))}`),
    h("button", { class: "btn primary", onclick: () => expenseModal({ vehicleId: V().id, date: todayMs(), categoryId: "", amount: null }) }, "+ Wydatek"),
    h("button", { class: "btn", onclick: () => orderModal() }, "+ Zakupy z paragonu / zamówienia"),
  );

  const bulk = selected.length ? h("div", { class: "toolbar panel", style: "padding:10px" },
    h("b", {}, `Zaznaczone: ${selected.length} · ${money(selected.reduce((s, e) => s + e.amount, 0))}`),
    h("select", { onchange: (e) => { if (e.target.value) bulkCategory(selected, e.target.value); } },
      h("option", { value: "" }, "Zmień kategorię na…"), categoryOptions("")),
    h("button", { class: "btn", onclick: () => moveToPartsModal(selected) }, "Przenieś do części"),
    h("button", { class: "btn", onclick: () => moveToRepairModal(selected) }, "Przenieś do prac"),
    h("button", { class: "btn danger", onclick: () => confirmDialog("Usunąć wydatki?", `Usunąć ${selected.length} pozycji? Tej operacji nie można cofnąć.`, () => bulkDelete(selected)) }, "Usuń"),
    h("button", { class: "link", onclick: () => { ui.selected.clear(); render(); } }, "Odznacz"),
  ) : null;

  const allChecked = list.length > 0 && selected.length === list.length;
  const table = h("div", { class: "table-wrap" }, h("table", {},
    sortHead("expenses", cols, h("th", {}, h("input", { type: "checkbox", checked: allChecked, onchange: (e) => { if (e.target.checked) list.forEach((x) => ui.selected.add(x.id)); else ui.selected.clear(); render(); } }))),
    h("tbody", {}, sorted.map((e) => h("tr", { class: "clickable" + (ui.selected.has(e.id) ? " selected" : "") },
      h("td", { onclick: (ev) => ev.stopPropagation() }, h("input", { type: "checkbox", checked: ui.selected.has(e.id), onchange: (ev) => { ev.target.checked ? ui.selected.add(e.id) : ui.selected.delete(e.id); render(); } })),
      h("td", { onclick: () => expenseModal(e) }, fmtDate(e.date)),
      h("td", { onclick: (ev) => ev.stopPropagation() }, h("select", { onchange: (ev) => saveExpense({ ...e, categoryId: ev.target.value }) }, categoryOptions(e.categoryId))),
      h("td", { onclick: () => expenseModal(e) }, e.notes || ""),
      h("td", { onclick: () => expenseModal(e) }, e.vendor || ""),
      h("td", { class: "num", onclick: () => expenseModal(e) }, money(e.amount)),
    ))),
  ));
  return [h("h1", {}, "Wydatki"), toolbar, bulk, list.length ? table : h("div", { class: "empty" }, "Brak wydatków.")];
}

function expenseData(e) {
  return { vehicleId: e.vehicleId, date: e.date, odometer: e.odometer ?? null, categoryId: e.categoryId || "", amount: e.amount || 0, vendor: e.vendor || "", notes: e.notes || "" };
}
function saveExpense(e) {
  const id = e.id || newId();
  if (!e.id) pigSay(["Zapisane. Skarbonka zabolała, ale auto wdzięczne.", "Odnotowane! Chrum.", "Wydatek w zeszycie. Głowa do góry!"]);
  setDoc(userDoc("expenses", id), expenseData(e)).catch(log("expense"));
}
function bulkCategory(list, categoryId) {
  const b = writeBatch(db);
  list.forEach((e) => b.update(userDoc("expenses", e.id), { categoryId }));
  b.commit().catch(log("bulkCategory"));
  toast(`Zmieniono kategorię ${list.length} pozycji.`);
}
function bulkDelete(list) {
  const b = writeBatch(db);
  list.forEach((e) => b.delete(userDoc("expenses", e.id)));
  b.commit().catch(log("bulkDelete"));
  state.ui.expenses.selected.clear();
}

function expenseModal(e) {
  const date = h("input", { type: "date", value: isoDate(e.date) });
  const cat = h("select", {}, h("option", { value: "" }, "— wybierz —"), categoryOptions(e.categoryId));
  const amount = h("input", { value: plain(e.amount), inputmode: "decimal" });
  const vendor = h("input", { value: e.vendor || "" });
  const odo = h("input", { value: e.odometer ?? "", inputmode: "numeric" });
  const notes = h("input", { value: e.notes || "" });
  modal(e.id ? "Wydatek" : "Nowy wydatek", h("div", { class: "form" },
    field("Data", date), field("Kategoria", cat), field("Kwota (zł)", amount), field("Sprzedawca", vendor), field("Przebieg", odo), field("Opis", notes),
  ), (close) => [
    e.id ? h("button", { class: "btn danger left", onclick: () => { close(); confirmDialog("Usunąć wydatek?", "Tej operacji nie można cofnąć.", () => deleteDoc(userDoc("expenses", e.id)).catch(log("del"))); } }, "Usuń") : null,
    h("button", { class: "btn", onclick: close }, "Anuluj"),
    h("button", { class: "btn primary", onclick: () => {
      const a = parseNum(amount.value);
      if (a === null || !cat.value) { toast("Podaj kwotę i kategorię."); return; }
      saveExpense({ ...e, date: parseIso(date.value), categoryId: cat.value, amount: a, vendor: vendor.value.trim(), odometer: parseNum(odo.value), notes: notes.value.trim() });
      close();
    } }, "Zapisz"),
  ]);
}

function markSkip(b, e, to) {
  if (String(e.id).startsWith("fuelio-")) b.set(userDoc("importSkip", e.id), { movedTo: to });
}

function moveToPartsModal(list) {
  const installed = h("input", { type: "checkbox", checked: true });
  modal("Przenieś do części", h("div", {},
    h("p", {}, `Każdy z ${list.length} wydatków stanie się zakupem części z tą samą datą, kwotą, opisem i kategorią.`),
    h("label", {}, installed, " Części już zamontowane"),
  ), (close) => [
    h("button", { class: "btn", onclick: close }, "Anuluj"),
    h("button", { class: "btn primary", onclick: () => {
      const b = writeBatch(db);
      list.forEach((e) => {
        b.set(userDoc("parts", newId()), {
          vehicleId: e.vehicleId, date: e.date, name: e.notes || e.vendor || "Część", partNumber: "", quantity: 1,
          price: e.amount || 0, vendor: e.vendor || "", categoryId: e.categoryId || "", status: installed.checked ? "installed" : "stock", repairId: null, notes: "",
        });
        b.delete(userDoc("expenses", e.id));
        markSkip(b, e, "part");
      });
      b.commit().then(() => toast(`Przeniesiono ${list.length} pozycji do części.`)).catch(log("toParts"));
      state.ui.expenses.selected.clear();
      close();
    } }, "Przenieś"),
  ]);
}

function guessType(text) {
  const t = (text || "").toLowerCase();
  if (/robociz|montaż|montaz|wymian|usług|uslug|diagnost/.test(t)) return "labor";
  if (/olej|płyn|plyn|smar|środek|srodek/.test(t)) return "material";
  return "part";
}

function moveToRepairModal(list) {
  const repairs = forVehicle("repairs").sort((a, b) => b.date - a.date);
  const target = h("select", {}, h("option", { value: "" }, "Nowa praca"), repairs.map((r) => h("option", { value: r.id }, repairLabel(r))));
  const first = [...list].sort((a, b) => a.date - b.date)[0];
  const desc = h("input", { value: first.notes || "" });
  const workshop = h("input", { value: first.vendor || "" });
  const workGroups = Object.values(KIND_GROUPS).flat();
  const cat = h("select", {}, categoryOptions(workGroups.includes((first.categoryId || "").split("--")[0]) ? first.categoryId : "naprawy", workGroups));
  const rows = list.map((e) => ({ e, type: h("select", {}, Object.entries(ITEM_LABEL).filter(([k]) => k !== "own").map(([k, l]) => h("option", { value: k, selected: k === guessType(e.notes) }, l))) }));
  modal("Przenieś do prac przy aucie", h("div", {},
    h("div", { class: "form" }, field("Praca", target), field("Opis (nowa)", desc), field("Warsztat (nowa)", workshop), field("Kategoria (nowa) – wyznacza rodzaj", cat)),
    h("table", { style: "margin-top:12px" }, h("tbody", {}, rows.map((r) => h("tr", {}, h("td", {}, fmtDate(r.e.date)), h("td", {}, r.e.notes || ""), h("td", { class: "num" }, money(r.e.amount)), h("td", {}, r.type))))),
  ), (close) => [
    h("button", { class: "btn", onclick: close }, "Anuluj"),
    h("button", { class: "btn primary", onclick: () => {
      const items = rows.map((r) => ({ type: r.type.value, name: r.e.notes || r.e.vendor || ITEM_LABEL[r.type.value], partNumber: "", quantity: 1, unitPrice: r.e.amount || 0, partId: null }));
      const existing = repairs.find((r) => r.id === target.value);
      const id = existing ? existing.id : newId();
      const repair = existing ? { ...existing, items: [...(existing.items || []), ...items] } : {
        vehicleId: first.vehicleId, date: first.date, odometer: list.map((e) => e.odometer).find((o) => o) ?? null, doneBySelf: false,
        workshop: workshop.value.trim(), categoryId: cat.value, description: desc.value.trim(), faultCodes: "", draft: true, items, notes: "",
      };
      const b = writeBatch(db);
      b.set(userDoc("repairs", id), repairData(repair));
      list.forEach((e) => { b.delete(userDoc("expenses", e.id)); markSkip(b, e, "repair"); });
      b.commit().then(() => toast(`Przeniesiono ${list.length} pozycji do prac przy aucie.`)).catch(log("toRepair"));
      state.ui.expenses.selected.clear();
      close();
    } }, "Przenieś"),
  ]);
}

// =====================================================================
// Naprawy
// =====================================================================

function repairData(r) {
  const items = (r.items || []).map((i) => ({ type: i.type, name: i.name || "", partNumber: i.partNumber || "", quantity: Number(i.quantity) || 0, unitPrice: Number(i.unitPrice) || 0, partId: i.partId || null }));
  return {
    vehicleId: r.vehicleId, date: r.date, odometer: r.odometer ?? null, doneBySelf: !!r.doneBySelf, workshop: r.workshop || "",
    categoryId: r.categoryId || "", description: r.description || "", faultCodes: r.faultCodes || "", draft: !!r.draft,
    items, total: repairTotal({ items }), notes: r.notes || "", kind: kindOf(r), warranty: !!r.warranty && kindOf(r) === "service" && !r.doneBySelf,
  };
}

function saveRepair(r, prev) {
  const id = r.id || newId();
  if (!r.id) pigSay(["Praca zapisana. Auto wdzięczne, portfel mniej.", "Zrobione i zapisane. Jedziemy dalej!"]);
  const now = new Set((r.items || []).map((i) => i.partId).filter(Boolean));
  const before = new Set(((prev && prev.items) || []).map((i) => i.partId).filter(Boolean));
  const b = writeBatch(db);
  b.set(userDoc("repairs", id), repairData(r));
  now.forEach((p) => b.update(userDoc("parts", p), { status: "installed", repairId: id }));
  before.forEach((p) => { if (!now.has(p)) b.update(userDoc("parts", p), { status: "stock", repairId: deleteField() }); });
  b.commit().then(() => toast("Zapisano naprawę.")).catch(log("saveRepair"));
  return id;
}

function deleteRepair(r) {
  const b = writeBatch(db);
  b.delete(userDoc("repairs", r.id));
  (r.items || []).filter((i) => i.partId).forEach((i) => b.update(userDoc("parts", i.partId), { status: "stock", repairId: deleteField() }));
  b.commit().catch(log("deleteRepair"));
}

function viewRepairs() {
  const ui = (state.ui.repairs ||= { id: null, draft: null });
  const allRepairs = forVehicle("repairs");
  const repairs = allRepairs.filter((r) => !ui.kind || r.kind === ui.kind).sort((a, b) => (b.draft ? 1 : 0) - (a.draft ? 1 : 0) || b.date - a.date);
  if (ui.id && !ui.draft) {
    const r = repairs.find((x) => x.id === ui.id);
    ui.draft = r ? structuredClone(r) : null;
  }
  const openRepair = (r) => { ui.id = r.id; ui.draft = structuredClone(r); render(); };
  const list = h("div", { class: "panel", style: "padding:0" },
    h("div", { style: "padding:12px" }, h("button", { class: "btn primary", onclick: () => {
      ui.id = null;
      const kind = ui.kind || "service";
      ui.draft = { vehicleId: V().id, date: todayMs(), categoryId: KIND_GROUPS[kind][0], items: [], draft: false, doneBySelf: false, kind };
      render();
    } }, "+ Nowa praca")),
    repairs.length ? repairs.map((r) => h("div", { class: "list-item" + (ui.draft && ui.draft.id === r.id ? " active" : ""), onclick: () => openRepair(r) },
      h("div", { class: "t" }, r.description || catPath(r.categoryId)),
      h("div", { class: "muted" }, `${fmtDate(r.date)} · ${r.doneBySelf ? "sam" : (r.workshop || "warsztat")} · ${money(repairTotal(r))}`),
      h("span", { class: "chip" + (r.kind === "repair" ? " accent" : "") }, KIND_LABEL[r.kind].toLowerCase() + (r.warranty ? " · ASO" : "")),
      r.draft ? h("span", { class: "chip warn" }, "do uzupełnienia") : null,
    )) : h("div", { class: "empty" }, "Brak prac w tym widoku."),
  );
  return [h("h1", {}, "Prace przy aucie"),
    h("div", { class: "toolbar" }, [["", "Wszystkie"], ...Object.entries(KIND_SHORT)].map(([k, l]) => {
      const n = k ? allRepairs.filter((r) => r.kind === k).length : allRepairs.length;
      return h("button", { class: "btn" + ((ui.kind || "") === k ? " primary" : ""), onclick: () => { ui.kind = k; render(); } }, `${l} (${n})`);
    })),
    ...(ui.kind ? [h("p", { class: "muted" }, KIND_HINT[ui.kind])] : []),
    h("div", { class: "split" }, list, ui.draft ? repairEditor(ui) : h("div", { class: "panel empty" }, "Wybierz pracę z listy albo dodaj nową."))];
}

function repairEditor(ui) {
  const d = ui.draft;
  const original = d.id ? state.data.repairs.find((r) => r.id === d.id) : null;
  const inp = (key, attrs = {}) => h("input", { value: d[key] ?? "", oninput: (e) => { d[key] = e.target.value; }, ...attrs });
  const totals = h("div", {});
  const refreshTotals = () => {
    const sp = repairSplit(d);
    totals.replaceChildren(
      h("b", {}, `Koszt: ${money(repairTotal(d))}`),
      h("span", { class: "muted" }, `  ·  robocizna ${money(sp.labor)} · części ${money(sp.parts)} · materiały ${money(sp.material)}`),
    );
  };
  refreshTotals();
  const parts = forVehicle("parts");
  const repairIds = new Set(state.data.repairs.map((r) => r.id));
  const stock = parts.filter((p) => (p.status === "stock" || (p.status === "installed" && !(p.repairId && repairIds.has(p.repairId))) || (d.id && p.repairId === d.id)) && !(d.items || []).some((i) => i.partId === p.id));

  const itemRow = (it, idx) => {
    const own = it.type === "own";
    const part = own ? parts.find((p) => p.id === it.partId) : null;
    const set = (k, parse) => (e) => { it[k] = parse ? parseNum(e.target.value) ?? 0 : e.target.value; refreshTotals(); };
    return h("tr", {},
      h("td", {}, own ? "Moja część" : h("select", { onchange: (e) => { it.type = e.target.value; refreshTotals(); } },
        ["labor", "part", "material"].map((t) => h("option", { value: t, selected: t === it.type }, ITEM_LABEL[t])))),
      h("td", {}, own ? h("span", {}, it.name, h("div", { class: "muted" }, part ? `kupiona ${fmtDate(part.date)} za ${money(part.price)}` : "")) : h("input", { value: it.name || "", oninput: set("name") })),
      h("td", {}, own ? (it.partNumber || "") : h("input", { value: it.partNumber || "", oninput: set("partNumber") })),
      h("td", { class: "num", style: "width:80px" }, h("input", { value: plain(it.quantity, Number(it.quantity) % 1 ? 2 : 0), oninput: set("quantity", true), style: "text-align:right" })),
      h("td", { class: "num", style: "width:110px" }, own ? money(it.unitPrice || 0) : h("input", { value: plain(it.unitPrice), oninput: set("unitPrice", true), style: "text-align:right" })),
      h("td", {}, h("button", { class: "link bad", onclick: () => { d.items.splice(idx, 1); render(); } }, "✕")),
    );
  };
  const addItem = (type) => { d.items = d.items || []; d.items.push({ type, name: "", partNumber: "", quantity: 1, unitPrice: 0 }); render(); };
  const ownSelect = h("select", {}, h("option", { value: "" }, "— część z magazynu lub zamontowana bez naprawy —"), stock.map((p) => h("option", { value: p.id }, `${p.name} · ${fmtDate(p.date)} · ${money(p.price)}`)));
  const attachments = d.id ? state.data.attachments.filter((a) => a.ownerId === d.id) : [];

  return h("div", { class: "panel" },
    h("div", { class: "form" },
      field("Rodzaj", h("select", { onchange: (e) => { d.kind = e.target.value;
        if (!KIND_GROUPS[d.kind].includes((d.categoryId || "").split("--")[0])) d.categoryId = KIND_GROUPS[d.kind][0];
        render(); } }, Object.entries(KIND_LABEL).map(([v, l]) => h("option", { value: v, selected: (d.kind || "repair") === v }, l)))),
      field("Data", h("input", { type: "date", value: isoDate(d.date), onchange: (e) => { d.date = parseIso(e.target.value); } })),
      field("Przebieg (km)", h("input", { value: d.odometer ?? "", oninput: (e) => { d.odometer = parseNum(e.target.value); } })),
      field("Wykonał", h("select", { onchange: (e) => { d.doneBySelf = e.target.value === "self"; render(); } },
        h("option", { value: "shop", selected: !d.doneBySelf }, "Warsztat"), h("option", { value: "self", selected: d.doneBySelf }, "Sam"))),
      d.doneBySelf ? null : field("Warsztat", inp("workshop")),
      field("Kategoria", h("select", { onchange: (e) => { d.categoryId = e.target.value; } }, categoryOptions(d.categoryId, KIND_GROUPS[d.kind || "repair"]))),
      d.kind === "service" && !d.doneBySelf ? field("ASO", h("label", {}, h("input", { type: "checkbox", checked: !!d.warranty, onchange: (e) => { d.warranty = e.target.checked; } }), " serwis w ASO (gwarancyjny)")) : null,
      field("Opis", inp("description")),
      field("Kody OBD", inp("faultCodes")),
      field("Notatka", inp("notes")),
      field("Status", h("label", {}, h("input", { type: "checkbox", checked: d.draft, onchange: (e) => { d.draft = e.target.checked; } }), " do uzupełnienia (szkic)")),
    ),
    h("h2", { style: "margin-top:18px" }, "Pozycje"),
    h("table", {},
      h("thead", {}, h("tr", {}, h("th", {}, "Rodzaj"), h("th", {}, "Nazwa"), h("th", {}, "Nr kat."), h("th", { class: "num" }, "Ilość"), h("th", { class: "num" }, "Cena jedn. brutto"), h("th", {}))),
      h("tbody", {}, (d.items || []).map(itemRow)),
    ),
    h("div", { class: "toolbar", style: "margin-top:10px" },
      h("button", { class: "btn", onclick: () => addItem("labor") }, "+ Robocizna"),
      h("button", { class: "btn", onclick: () => addItem("part") }, "+ Część"),
      h("button", { class: "btn", onclick: () => addItem("material") }, "+ Materiał"),
      stock.length ? [ownSelect, h("button", { class: "btn", onclick: () => {
        const p = stock.find((x) => x.id === ownSelect.value); if (!p) return;
        d.items = d.items || []; d.items.push(ownItem(p)); render();
      } }, "+ Moja część")] : null,
    ),
    totals,
    h("p", { class: "muted" }, "Własne części wchodzą do kosztu z ceną zakupu."),
    attachments.length ? [h("h2", {}, "Załączniki"), h("ul", {}, attachments.map((a) => h("li", {}, a.driveLink
      ? h("a", { href: a.driveLink, target: "_blank", rel: "noopener" }, `${a.kind === "report" ? "Raport z warsztatu" : "Załącznik"} (${a.fileName || "plik"})`)
      : h("span", { class: "muted" }, `${a.fileName || "plik"} – tylko na telefonie (jeszcze nie na Dysku)`))))] : null,
    h("div", { class: "toolbar", style: "margin-top:16px" },
      d.id ? h("button", { class: "btn danger", onclick: () => confirmDialog("Usunąć naprawę?", "Własne części wrócą do magazynu jako niezamontowane.", () => { deleteRepair(d); state.ui.repairs = { id: null, draft: null }; render(); }) }, "Usuń") : null,
      h("span", { class: "spacer" }),
      h("button", { class: "btn", onclick: () => { state.ui.repairs = { id: null, draft: null }; render(); } }, "Zamknij"),
      h("button", { class: "btn primary", onclick: () => {
        const bad = (d.items || []).some((i) => !String(i.name || "").trim());
        if (bad) { toast("Każda pozycja musi mieć nazwę."); return; }
        const id = saveRepair(d, original);
        state.ui.repairs = { id, draft: null };
      } }, "Zapisz"),
    ),
  );
}

// =====================================================================
// Części
// =====================================================================

function partStatusText(p, repairs) {
  if (p.repairId && repairs[p.repairId]) { const r = repairs[p.repairId]; return `zamontowana ${fmtDate(r.date)}`; }
  if (p.status === "used") return "zużyta" + (p.usedDate ? ` ${fmtDate(p.usedDate)}` : "");
  if (p.status === "installed") return "zamontowana";
  if (p.status === "returned") return "zwrócona";
  const q = p.quantity ?? 1;
  return q !== 1 ? `na stanie: ${plain(q, q % 1 ? 2 : 0)}` : "na stanie";
}

/**
 * „Zużyj” bez zakładania pracy (dolewka płynu, oleju): zużyta ilość → status „zużyta”,
 * reszta zostaje na półce jako osobna pozycja z proporcjonalną ceną.
 */
function usePartModal(p) {
  const total = p.quantity ?? 1;
  const whole = total % 1 === 0;
  const qty = h("input", { value: total > 1 ? "1" : plain(total, whole ? 0 : 2) });
  const date = h("input", { type: "date", value: isoDate(todayMs()) });
  const note = h("input", { placeholder: "np. dolewka 0,5 l" });
  const info = h("p", { class: "muted" });
  const upd = () => {
    const q = parseNum(qty.value);
    info.textContent = q && q > 0 && q < total
      ? `Na półce zostanie ${plain(total - q, 2)} za ${money((p.price || 0) / total * (total - q))}. Koszt był już policzony w dniu zakupu.`
      : "Koszt był już policzony w dniu zakupu – nic się nie zdubluje.";
  };
  qty.addEventListener("input", upd); upd();
  modal(`Zużyj: ${p.name}`, h("div", {},
    h("p", { class: "muted" }, `Na stanie: ${plain(total, whole ? 0 : 2)} · ${money(p.price || 0)}`),
    h("div", { class: "form" }, field(`Zużyto (z ${plain(total, whole ? 0 : 2)})`, qty), field("Data", date), field("Notatka", note)), info,
  ), (close) => [
    h("button", { class: "btn", onclick: close }, "Anuluj"),
    h("button", { class: "btn primary", onclick: () => {
      const q = Math.min(parseNum(qty.value) || 0, total);
      if (q <= 0) return toast("Podaj ilość.");
      const usedDate = parseIso(date.value) || todayMs();
      const notes = [p.notes, note.value.trim() ? `zużyto: ${note.value.trim()}` : ""].filter(Boolean).join(" · ");
      const b = writeBatch(db);
      const { id, ...data } = p;
      if (q >= total - 1e-6) {
        b.set(userDoc("parts", id), { ...data, status: "used", usedDate, notes });
      } else {
        const usedPrice = Math.round((p.price || 0) / total * q * 100) / 100;
        b.set(userDoc("parts", id), { ...data, quantity: q, price: usedPrice, status: "used", usedDate, notes });
        b.set(userDoc("parts", newId()), { ...data, quantity: total - q, price: Math.round(((p.price || 0) - usedPrice) * 100) / 100,
          status: "stock", notes: [p.notes, "Reszta z zakupu"].filter(Boolean).join(" · ") });
      }
      b.commit().then(() => toast(q >= total ? "Zużyte do końca." : `Na półce zostało ${plain(total - q, 2)}.`)).catch(log("usePart"));
      close();
    } }, "Zużyj"),
  ]);
}
const repairLabel = (r) => `${fmtDate(r.date)} · ${KIND_SHORT[r.kind || "repair"].toLowerCase()} · ${r.description || r.workshop || "bez opisu"}`;

/** Przypina części do naprawy (lub odpina, gdy repairId puste); aktualizuje pozycje napraw i status części. */
function assignParts(parts, repairId, statusIfNone = null) {
  const repairs = Object.fromEntries(state.data.repairs.map((r) => [r.id, structuredClone(r)]));
  const touched = new Set();
  const b = writeBatch(db);
  for (const p of parts) {
    if (p.repairId && p.repairId !== repairId && repairs[p.repairId]) {
      repairs[p.repairId].items = (repairs[p.repairId].items || []).filter((i) => i.partId !== p.id);
      touched.add(p.repairId);
    }
    if (repairId && repairs[repairId] && !(repairs[repairId].items || []).some((i) => i.partId === p.id)) {
      repairs[repairId].items = [...(repairs[repairId].items || []), ownItem(p)];
      touched.add(repairId);
    }
    b.update(userDoc("parts", p.id), repairId ? { status: "installed", repairId } : { status: statusIfNone || p.status || "stock", repairId: deleteField() });
  }
  touched.forEach((id) => b.set(userDoc("repairs", id), repairData(repairs[id])));
  return b.commit().catch(log("assignParts"));
}

function viewParts() {
  const ui = (state.ui.parts ||= { selected: new Set(), status: "" });
  const all = forVehicle("parts");
  const repairs = Object.fromEntries(forVehicle("repairs").map((r) => [r.id, r]));
  const cols = [
    { label: "Data zakupu", sort: (p) => p.date, date: true }, { label: "Nazwa", sort: (p) => p.name || "" }, { label: "Nr kat.", sort: (p) => p.partNumber || "" },
    { label: "Kategoria", sort: (p) => catPath(p.categoryId) }, { label: "Sprzedawca", sort: (p) => p.vendor || "" },
    { label: "Status", sort: (p) => partStatusText(p, repairs) }, { label: "Naprawa", sort: (p) => (p.repairId && repairs[p.repairId] ? repairs[p.repairId].date : null), date: true },
    { label: "Kwota", sort: (p) => p.price, num: true },
  ];
  const statusOk = (p) => !ui.status || (ui.status === "unassigned" ? p.status === "installed" && !(p.repairId && repairs[p.repairId]) : p.status === ui.status);
  const list = searchFilter("parts", all.filter(statusOk), (p) => `${p.name} ${p.partNumber} ${p.vendor} ${p.notes} ${catPath(p.categoryId)} ${fmtDate(p.date)} ${plain(p.price)} ${p.repairId && repairs[p.repairId] ? repairLabel(repairs[p.repairId]) : ""}`);
  for (const id of [...ui.selected]) if (!list.some((p) => p.id === id)) ui.selected.delete(id);
  const selected = list.filter((p) => ui.selected.has(p.id));
  const sorted = sortRows("parts", list, cols);
  const repairOptions = () => Object.values(repairs).sort((a, b) => b.date - a.date).map((r) => h("option", { value: r.id }, repairLabel(r)));
  const unassigned = all.filter((p) => p.status === "installed" && !(p.repairId && repairs[p.repairId])).length;

  return [
    h("h1", {}, "Części"),
    h("div", { class: "toolbar" },
      searchBox("parts", "Szukaj: nazwa, nr kat., sprzedawca, naprawa…"),
      h("select", { onchange: (e) => { ui.status = e.target.value; render(); } },
        [["", "Wszystkie"], ["stock", "Na stanie"], ["installed", "Zamontowane"], ["unassigned", `Zamontowane bez naprawy (${unassigned})`], ["used", "Zużyte"], ["returned", "Zwrócone"]]
          .map(([v, l]) => h("option", { value: v, selected: ui.status === v }, l))),
      h("span", { class: "spacer" }),
      h("span", { class: "muted" }, `${list.length} pozycji · ${money(list.filter((p) => p.status !== "returned").reduce((s, p) => s + (p.price || 0), 0))}`),
      h("button", { class: "btn primary", onclick: () => partModal({ vehicleId: V().id, date: todayMs(), quantity: 1, categoryId: "eksploatacja", status: "stock" }) }, "+ Zakup części"),
      h("button", { class: "btn", onclick: () => orderModal() }, "+ Zakupy z paragonu / zamówienia")),
    selected.length ? h("div", { class: "toolbar panel", style: "padding:10px" },
      h("b", {}, `Zaznaczone: ${selected.length} · ${money(selected.reduce((s, p) => s + (p.price || 0), 0))}`),
      h("select", { onchange: (e) => { if (e.target.value) { assignParts(selected, e.target.value).then(() => toast(`Przypisano ${selected.length} części do naprawy.`)); ui.selected.clear(); } } },
        h("option", { value: "" }, "Przypisz do pracy…"), repairOptions()),
      h("button", { class: "btn", onclick: () => { assignParts(selected, null, "installed"); ui.selected.clear(); } }, "Odepnij od pracy"),
      h("button", { class: "link", onclick: () => { ui.selected.clear(); render(); } }, "Odznacz"),
    ) : null,
    list.length ? h("div", { class: "table-wrap" }, h("table", {},
      sortHead("parts", cols, h("th", {}, h("input", { type: "checkbox", checked: list.length > 0 && selected.length === list.length,
        onchange: (e) => { if (e.target.checked) list.forEach((x) => ui.selected.add(x.id)); else ui.selected.clear(); render(); } }))),
      h("tbody", {}, sorted.map((p) => h("tr", { class: "clickable" + (ui.selected.has(p.id) ? " selected" : ""), onclick: () => partModal(p) },
        h("td", { onclick: (ev) => ev.stopPropagation() }, h("input", { type: "checkbox", checked: ui.selected.has(p.id), onchange: (ev) => { ev.target.checked ? ui.selected.add(p.id) : ui.selected.delete(p.id); render(); } })),
        h("td", {}, fmtDate(p.date)), h("td", {}, p.name), h("td", {}, p.partNumber || ""), h("td", {}, catPath(p.categoryId)), h("td", {}, p.vendor || ""),
        h("td", {}, h("span", { class: "chip" + (p.status === "stock" ? " accent" : "") }, partStatusText(p, repairs)),
          p.status === "stock" ? h("button", { class: "link", style: "margin-left:8px", onclick: (ev) => { ev.stopPropagation(); usePartModal(p); } }, "Zużyj") : null),
        h("td", {}, p.repairId && repairs[p.repairId] ? h("button", { class: "link", onclick: (ev) => { ev.stopPropagation(); state.view = "repairs"; state.ui.repairs = { id: p.repairId, draft: null }; render(); } }, repairLabel(repairs[p.repairId])) : h("span", { class: "muted" }, "—")),
        h("td", { class: "num" }, money(p.price)),
      ))))) : h("div", { class: "empty" }, "Brak części."),
  ];
}

function partModal(p) {
  const repairs = forVehicle("repairs").sort((a, b) => b.date - a.date);
  const date = h("input", { type: "date", value: isoDate(p.date) });
  const name = h("input", { value: p.name || "" });
  const nr = h("input", { value: p.partNumber || "" });
  const qty = h("input", { value: plain(p.quantity ?? 1, (p.quantity ?? 1) % 1 ? 2 : 0) });
  const price = h("input", { value: p.id ? plain(p.price) : "" });
  const vendor = h("input", { value: p.vendor || "" });
  const cat = h("select", {}, categoryOptions(p.categoryId));
  const status = h("select", {}, [["stock", "Na stanie"], ["installed", "Zamontowana"], ["used", "Zużyta"], ["returned", "Zwrócona"]].map(([v, l]) => h("option", { value: v, selected: (p.status || "stock") === v }, l)));
  const repairSel = h("select", {}, h("option", { value: "" }, "— nie przypisana —"), repairs.map((r) => h("option", { value: r.id, selected: r.id === p.repairId }, repairLabel(r))));
  modal(p.id ? "Część" : "Zakup części", h("div", {}, h("div", { class: "form" },
    field("Data zakupu", date), field("Nazwa", name), field("Nr katalogowy", nr), field("Ilość", qty), field("Kwota razem (zł)", price),
    field("Sprzedawca", vendor), field("Kategoria", cat), field("Status", status), field("Zamontowana w", repairSel)),
    h("p", { class: "muted" }, "Wybór naprawy lub ulepszenia dopisuje część do jej pozycji jako „Moja część” – jej cena wchodzi do kosztu."),
  ), (close) => [
    p.id ? h("button", { class: "btn danger left", onclick: () => { close(); confirmDialog("Usunąć zakup?", "Jeśli część jest w naprawie, zostanie z niej usunięta.", () => {
      if (p.repairId) assignParts([p], null); deleteDoc(userDoc("parts", p.id)).catch(log("delPart")); }); } }, "Usuń") : null,
    h("button", { class: "btn", onclick: close }, "Anuluj"),
    h("button", { class: "btn primary", onclick: async () => {
      const pr = parseNum(price.value); const q = parseNum(qty.value);
      if (pr === null || q === null || !name.value.trim()) { toast("Podaj nazwę, ilość i kwotę."); return; }
      const id = p.id || newId();
      const saved = { ...p, id, vehicleId: p.vehicleId, date: parseIso(date.value), name: name.value.trim(), partNumber: nr.value.trim(), quantity: q, price: pr,
        vendor: vendor.value.trim(), categoryId: cat.value, status: repairSel.value ? "installed" : status.value, repairId: p.repairId || null, notes: p.notes || "" };
      const { id: _omit, ...data } = saved;
      await setDoc(userDoc("parts", id), data).catch(log("part"));
      if (!p.id) pigSay("Część na półce. Czeka na swój moment.");
      if ((repairSel.value || null) !== (p.repairId || null)) await assignParts([saved], repairSel.value || null, status.value === "stock" ? "stock" : status.value);
      close();
    } }, "Zapisz"),
  ]);
}

// =====================================================================
// Tankowania
// =====================================================================

function viewFuel() {
  const fuels = forVehicle("fuel").sort((a, b) => b.date - a.date || b.odometer - a.odometer);
  const cons = consumption(fuels);
  const ui = (state.ui.fuel ||= { year: "" });
  const years = [...new Set(fuels.map((f) => monthKey(f.date).slice(0, 4)))].sort().reverse();
  const cover = (f) => (f.refundStatus === "none" || !f.refundStatus ? "prywatnie" : "pracodawca · " + REFUND_LABEL[f.refundStatus]);
  const cols = [
    { label: "Data", sort: (f) => f.date, date: true }, { label: "Przebieg", sort: (f) => f.odometer, num: true }, { label: "Litry", sort: (f) => f.liters, num: true },
    { label: "Cena/l", sort: (f) => f.pricePerLiter, num: true }, { label: "Kwota", sort: (f) => f.total, num: true }, { label: "l/100 km", sort: (f) => cons.per[f.id] ?? null, num: true },
    { label: "Do pełna", sort: (f) => (f.fullTank === false ? "nie" : "tak") }, { label: "Koszt pokrywa / zwrot", sort: cover }, { label: "Stacja", sort: (f) => f.station || "" },
  ];
  const list = searchFilter("fuel", fuels.filter((f) => !ui.year || monthKey(f.date).startsWith(ui.year)),
    (f) => `${fmtDate(f.date)} ${f.station} ${f.notes} ${cover(f)} ${plain(f.total)} ${plain(f.liters)}`);
  const sortedFuel = sortRows("fuel", list, cols);
  return [
    h("h1", {}, "Tankowania"),
    h("div", { class: "toolbar" },
      h("select", { onchange: (e) => { ui.year = e.target.value; render(); } }, h("option", { value: "" }, "Wszystkie lata"), years.map((y) => h("option", { value: y, selected: y === ui.year }, y))),
      searchBox("fuel", "Szukaj: data, stacja, kwota, status…"),
      h("span", { class: "muted" }, `${list.length} tankowań · ${num(list.reduce((s, f) => s + (f.liters || 0), 0))} l · ${money(list.reduce((s, f) => s + (f.total || 0), 0))}`),
      cons.avg ? h("span", { class: "muted" }, ` · średnio ${num(cons.avg)} l/100 km`) : null,
      h("span", { class: "spacer" }),
      h("button", { class: "btn primary", onclick: () => fuelModal({ vehicleId: V().id, date: todayMs(), fullTank: true, refundStatus: "pending", payer: "me" }) }, "+ Tankowanie"),
    ),
    list.length ? h("div", { class: "table-wrap" }, h("table", {},
      sortHead("fuel", cols),
      h("tbody", {}, sortedFuel.map((f) => h("tr", { class: "clickable", onclick: () => fuelModal(f) },
        h("td", {}, fmtDate(f.date)), h("td", { class: "num" }, num(f.odometer, 0)), h("td", { class: "num" }, num(f.liters)), h("td", { class: "num" }, num(f.pricePerLiter, 2)),
        h("td", { class: "num" }, money(f.total)), h("td", { class: "num" + (cons.per[f.id] && cons.avg && cons.per[f.id] <= cons.avg ? " ok" : ""), style: "font-weight:600" }, cons.per[f.id] ? num(cons.per[f.id]) : ""), h("td", {}, f.fullTank === false ? "nie" : "tak"),
        h("td", {}, h("span", { class: "chip" + (f.refundStatus === "pending" ? " accent" : "") }, cover(f))),
        h("td", {}, f.station || ""),
      ))))) : h("div", { class: "empty" }, "Brak tankowań."),
  ];
}

function fuelModal(f) {
  const date = h("input", { type: "date", value: isoDate(f.date) });
  const odo = h("input", { value: f.odometer || "" });
  const liters = h("input", { value: f.id ? plain(f.liters) : "" });
  const price = h("input", { value: f.id ? plain(f.pricePerLiter, 3) : "" });
  const total = h("input", { value: f.id ? plain(f.total) : "" });
  const full = h("input", { type: "checkbox", checked: f.fullTank !== false });
  const covers = h("select", {}, h("option", { value: "employer", selected: f.refundStatus !== "none" }, "Pracodawca (zwrot za fakturę)"), h("option", { value: "me", selected: f.refundStatus === "none" }, "Ja (prywatnie)"));
  const station = h("input", { value: f.station || "" });
  const notes = h("input", { value: f.notes || "" });
  modal(f.id ? "Tankowanie" : "Nowe tankowanie", h("div", { class: "form" },
    field("Data", date), field("Przebieg (km)", odo), field("Litry", liters), field("Cena za litr", price), field("Kwota (zł)", total),
    field("Do pełna", full), field("Koszt pokrywa", covers), field("Stacja", station), field("Notatka", notes),
    f.id && f.refundStatus !== "none" ? field("Status zwrotu", h("span", {}, REFUND_LABEL[f.refundStatus] || "")) : null,
  ), (close) => [
    f.id ? h("button", { class: "btn danger left", onclick: () => { close(); confirmDialog("Usunąć tankowanie?", "Tej operacji nie można cofnąć.", () => deleteDoc(userDoc("fuel", f.id)).catch(log("delFuel"))); } }, "Usuń") : null,
    h("button", { class: "btn", onclick: close }, "Anuluj"),
    h("button", { class: "btn primary", onclick: () => {
      let l = parseNum(liters.value), p = parseNum(price.value), t = parseNum(total.value);
      if (l === null && p && t) l = t / p;
      if (p === null && l && t) p = t / l;
      if (t === null && l && p) t = l * p;
      const o = parseNum(odo.value);
      if (!l || !p || !t || !o) { toast("Podaj przebieg i dwie z trzech wartości: litry, cena, kwota."); return; }
      const keep = f.refundStatus === "submitted" || f.refundStatus === "refunded";
      const status = covers.value === "me" ? "none" : keep ? f.refundStatus : "pending";
      if (!f.id) pigFuel({ id: "__nowe", odometer: Math.round(o), liters: l, fullTank: full.checked, date: parseIso(date.value) });
      setDoc(userDoc("fuel", f.id || newId()), {
        vehicleId: f.vehicleId, date: parseIso(date.value), odometer: Math.round(o), liters: l, pricePerLiter: p, total: t,
        fullTank: full.checked, fuelType: f.fuelType || "", station: station.value.trim(), payer: "me",
        refundStatus: status, settlementId: status === f.refundStatus ? (f.settlementId || null) : null, notes: notes.value.trim(),
      }).catch(log("fuel"));
      close();
    } }, "Zapisz"),
  ]);
}

// =====================================================================
// Zwroty za paliwo
// =====================================================================

function viewRefunds() {
  const ui = (state.ui.refunds ||= { selected: null });
  const fuels = forVehicle("fuel");
  const pending = fuels.filter((f) => f.refundStatus === "pending").sort((a, b) => a.date - b.date);
  if (!ui.selected) ui.selected = new Set(pending.map((f) => f.id));
  const settlements = forVehicle("settlements").sort((a, b) => b.submittedDate - a.submittedDate);
  const chosen = pending.filter((f) => ui.selected.has(f.id));
  const date = h("input", { type: "date", value: isoDate(todayMs()) });
  const note = h("input", { placeholder: "Notatka, np. wyjazd" });
  const setCols = [
    { label: "Oddane", sort: (x) => x.submittedDate, date: true }, { label: "Faktur", sort: (x) => (x.fuelIds || []).length, num: true },
    { label: "Notatka", sort: (x) => x.note || "" }, { label: "Kwota", sort: (x) => x.total, num: true },
    { label: "Zwrot", sort: (x) => (x.refunded ? x.refundDate : null), date: true }, { label: "" },
  ];
  const refundedSum = settlements.filter((s) => s.refunded).reduce((s, x) => s + (x.refundAmount ?? x.total), 0);

  return [
    h("h1", {}, "Zwroty za paliwo"),
    h("div", { class: "cards" },
      card("Do oddania", money(pending.reduce((s, f) => s + f.total, 0)), `${pending.length} faktur`),
      card("Czeka na zwrot", money(settlements.filter((s) => !s.refunded).reduce((s, x) => s + x.total, 0)), "faktury oddane"),
      card("Zwrócono łącznie", money(refundedSum), `${settlements.filter((s) => s.refunded).length} rozliczeń`),
    ),
    pending.length ? h("div", { class: "panel" },
      h("h2", {}, "Oddaję faktury"),
      h("table", {}, h("tbody", {}, pending.map((f) => h("tr", {},
        h("td", { style: "width:30px" }, h("input", { type: "checkbox", checked: ui.selected.has(f.id), onchange: (e) => { e.target.checked ? ui.selected.add(f.id) : ui.selected.delete(f.id); render(); } })),
        h("td", {}, fmtDate(f.date)), h("td", {}, `${num(f.liters)} l`), h("td", {}, f.station || ""), h("td", { class: "num" }, money(f.total)))))),
      h("div", { class: "toolbar", style: "margin-top:10px" }, "Data oddania:", date, note, h("span", { class: "spacer" }),
        h("b", {}, money(chosen.reduce((s, f) => s + f.total, 0))),
        h("button", { class: "btn primary", disabled: !chosen.length, onclick: () => {
          const id = newId(); const b = writeBatch(db);
          b.set(userDoc("settlements", id), { vehicleId: V().id, submittedDate: parseIso(date.value), note: note.value.trim(), fuelIds: chosen.map((f) => f.id),
            total: chosen.reduce((s, f) => s + f.total, 0), refunded: false, refundDate: null, refundAmount: null });
          chosen.forEach((f) => b.update(userDoc("fuel", f.id), { refundStatus: "submitted", settlementId: id }));
          b.commit().catch(log("settlement")); ui.selected = null;
        } }, "Zapisz rozliczenie")),
    ) : null,
    h("div", { class: "panel" }, h("h2", {}, "Rozliczenia"),
      settlements.length ? h("table", {},
        sortHead("settlements", setCols),
        h("tbody", {}, sortRows("settlements", settlements, setCols).map((s) => h("tr", {},
          h("td", {}, fmtDate(s.submittedDate)), h("td", {}, (s.fuelIds || []).length), h("td", {}, s.note || ""), h("td", { class: "num" }, money(s.total)),
          h("td", {}, s.refunded ? h("span", { class: "ok" }, `${fmtDate(s.refundDate)} · ${money(s.refundAmount ?? s.total)}`) : h("span", { class: "chip accent" }, "czeka")),
          h("td", {}, s.refunded ? null : h("button", { class: "btn", onclick: () => refundModal(s) }, "Zwrot otrzymany")),
        )))) : h("p", { class: "muted" }, "Brak rozliczeń."),
    ),
  ];
}

function refundModal(s) {
  const date = h("input", { type: "date", value: isoDate(todayMs()) });
  const amount = h("input", { value: plain(s.total) });
  modal("Zwrot otrzymany", h("div", { class: "form" }, field("Data zwrotu", date), field("Kwota (zł)", amount)), (close) => [
    h("button", { class: "btn", onclick: close }, "Anuluj"),
    h("button", { class: "btn primary", onclick: () => {
      const a = parseNum(amount.value); if (a === null) return;
      const b = writeBatch(db);
      b.update(userDoc("settlements", s.id), { refunded: true, refundDate: parseIso(date.value), refundAmount: a });
      (s.fuelIds || []).forEach((id) => { if (state.data.fuel.some((f) => f.id === id)) b.update(userDoc("fuel", id), { refundStatus: "refunded" }); });
      b.commit().catch(log("refund")); close();
      pigSay("Zwrot za paliwo wpadł. Skarbonka się uśmiecha!");
    } }, "Zapisz"),
  ]);
}

// =====================================================================
// Ryczałt
// =====================================================================

function viewAllowance() {
  const by = Object.fromEntries(state.data.allowances.map((a) => [a.id, a]));
  const months = [...new Set([...dueMonths(), ...state.data.allowances.map((a) => a.id)])].sort().reverse();
  const overdue = overdueMonths();
  const plans = [...state.data.allowancePlans].sort((a, b) => (b.fromMonth > a.fromMonth ? 1 : -1));
  return [
    h("h1", {}, "Ryczałt"),
    h("div", { class: "grid2" },
      h("div", { class: "panel" }, h("h2", {}, "Plan ryczałtu"),
        plans.length ? h("table", {}, h("tbody", {}, plans.map((p) => h("tr", { class: "clickable", onclick: () => planModal(p) },
          h("td", {}, `${monthLabel(p.fromMonth)} – ${p.toMonth ? monthLabel(p.toMonth) : "bez końca"}`),
          h("td", { class: "muted" }, p.note || ""), h("td", { class: "num" }, money(p.amount) + "/mies."))))) : h("p", { class: "muted" }, "Brak okresów – przypomnienia działają tylko w zaplanowanych miesiącach."),
        h("button", { class: "btn", style: "margin-top:10px", onclick: () => planModal({ fromMonth: monthKey(todayMs()), amount: 1000 }) }, "+ Okres"),
      ),
      h("div", { class: "cards", style: "align-content:start" },
        card("Do pobrania", overdue.length ? money(overdue.reduce((s, m) => s + (planFor(m)?.amount || 0), 0)) : "0 zł", overdue.map(monthLabel).join(", ") || "wszystko pobrane"),
        card(`Pobrano w ${new Date().getFullYear()}`, money(state.data.allowances.filter((a) => a.received && a.id.startsWith(String(new Date().getFullYear()))).reduce((s, a) => s + (a.amount || 0), 0)), ""),
      ),
    ),
    h("div", { class: "table-wrap" }, h("table", {},
      sortHead("allowance", [{ label: "Miesiąc", sort: (m) => m, date: true }, { label: "Stan" }, { label: "Kwota", num: true }, { label: "Notatka" }, { label: "" }]),
      h("tbody", {}, sortRows("allowance", months, [{ sort: (m) => m }]).map((m) => {
        const a = by[m]; const plan = planFor(m);
        const stan = a?.notApplicable ? h("span", { class: "muted" }, "nie przysługuje") : a?.received ? h("span", { class: "ok" }, "pobrany " + fmtDate(a.receivedDate)) : plan ? h("span", { class: "chip accent" }, "do pobrania") : h("span", { class: "muted" }, "poza planem");
        return h("tr", {},
          h("td", {}, monthLabel(m)), h("td", {}, stan), h("td", { class: "num" }, a?.notApplicable ? "—" : money(a?.received ? a.amount : plan?.amount)),
          h("td", { class: "muted" }, a?.note || ""),
          h("td", {}, a?.received || a?.notApplicable
            ? h("button", { class: "link", onclick: () => deleteDoc(userDoc("allowances", m)).catch(log("allow")) }, "cofnij")
            : [h("button", { class: "btn", onclick: () => allowanceModal(m, plan) }, "Pobrany"), " ",
               h("button", { class: "link", onclick: () => setDoc(userDoc("allowances", m), { amount: 0, received: false, receivedDate: null, note: "", notApplicable: true }).catch(log("allow")) }, "nie przysługuje")]),
        );
      })),
    )),
  ];
}

function allowanceModal(m, plan) {
  const date = h("input", { type: "date", value: isoDate(todayMs()) });
  const amount = h("input", { value: plain(plan?.amount ?? 0) });
  const note = h("input", {});
  modal(`Ryczałt: ${monthLabel(m)}`, h("div", { class: "form" }, field("Data pobrania", date), field("Kwota (zł)", amount), field("Notatka", note)), (close) => [
    h("button", { class: "btn", onclick: close }, "Anuluj"),
    h("button", { class: "btn primary", onclick: () => {
      const a = parseNum(amount.value); if (a === null) return;
      setDoc(userDoc("allowances", m), { amount: a, received: true, receivedDate: parseIso(date.value), note: note.value.trim(), notApplicable: false }).catch(log("allow"));
      pigSay(["Chrum! Coś wpadło do skarbonki!", "Wpływ! Skarbonka się uśmiecha."]);
      close();
    } }, "Zapisz"),
  ]);
}

function planModal(p) {
  const from = h("input", { type: "month", value: p.fromMonth || monthKey(todayMs()) });
  const hasEnd = h("input", { type: "checkbox", checked: !!p.toMonth });
  const to = h("input", { type: "month", value: p.toMonth || p.fromMonth || monthKey(todayMs()) });
  const amount = h("input", { value: plain(p.amount ?? 1000) });
  const note = h("input", { value: p.note || "" });
  modal(p.id ? "Okres ryczałtu" : "Nowy okres ryczałtu", h("div", {},
    h("div", { class: "form" }, field("Od miesiąca", from), field("Okres zakończony", hasEnd), field("Do miesiąca", to), field("Kwota miesięczna", amount), field("Notatka", note)),
    h("p", { class: "muted" }, "Zmiana stawki: zakończ obecny okres i dodaj nowy. Zmiana pracy: ustaw koniec okresu – przypomnienia ustaną."),
  ), (close) => [
    p.id ? h("button", { class: "btn danger left", onclick: () => { close(); deleteDoc(userDoc("allowancePlans", p.id)).catch(log("plan")); } }, "Usuń") : null,
    h("button", { class: "btn", onclick: close }, "Anuluj"),
    h("button", { class: "btn primary", onclick: () => {
      const a = parseNum(amount.value); if (a === null || !from.value) return;
      if (hasEnd.checked && to.value < from.value) { toast("Koniec przed początkiem okresu."); return; }
      setDoc(userDoc("allowancePlans", p.id || newId()), { fromMonth: from.value, toMonth: hasEnd.checked ? to.value : null, amount: a, note: note.value.trim() }).catch(log("plan"));
      close();
    } }, "Zapisz"),
  ]);
}

// =====================================================================
// Statystyki
// =====================================================================

const PALETTE = ["#e8453c", "#3d3d3d", "#f19a94", "#8a8a8a", "#b8322b", "#c9c9c9", "#6b6b6b", "#f6c2be", "#2b2b2b", "#e07a5f", "#a3a3a3", "#7a1f1a"];

function viewStats() {
  const ui = (state.ui.stats ||= { year: String(new Date().getFullYear()) });
  const costsAll = costEntries();
  const years = [...new Set(costsAll.map((c) => monthKey(c.date).slice(0, 4)))].sort().reverse();
  const inYear = (ms) => !ui.year || monthKey(ms).startsWith(ui.year);
  const costs = costsAll.filter((c) => inYear(c.date));
  const gross = costs.reduce((s, c) => s + c.amount, 0);
  const refunds = forVehicle("settlements").filter((s) => s.refunded && inYear(s.refundDate)).reduce((s, x) => s + (x.refundAmount ?? x.total), 0);
  const allowance = state.data.allowances.filter((a) => a.received && (!ui.year || a.id.startsWith(ui.year))).reduce((s, a) => s + (a.amount || 0), 0);
  const own = gross - refunds - allowance;
  const ks = ui.year ? keyStats(Date.UTC(Number(ui.year), 0, 1), Date.UTC(Number(ui.year) + 1, 0, 1)) : keyStats(null, null);
  const fuels = forVehicle("fuel").filter((f) => inYear(f.date));
  const odos = [...fuels.map((f) => f.odometer), ...forVehicle("repairs").filter((r) => inYear(r.date)).map((r) => r.odometer)].filter((x) => x > 0);
  const km = odos.length > 1 ? Math.max(...odos) - Math.min(...odos) : 0;
  const cons = consumption(fuels);
  const selfRepairs = forVehicle("repairs").filter((r) => r.doneBySelf && inYear(r.date)).length;

  const groups = {};
  costs.forEach((c) => { groups[c.group] = (groups[c.group] || 0) + c.amount; });
  const groupNames = Object.keys(groups).sort((a, b) => groups[b] - groups[a]);
  const months = ui.year ? Array.from({ length: 12 }, (_, i) => `${ui.year}-${String(i + 1).padStart(2, "0")}`) : [...new Set(costs.map((c) => monthKey(c.date)))].sort();

  const catCols = [{ label: "Kategoria", sort: (g) => g }, { label: "Kwota", sort: (g) => groups[g], num: true }, { label: "Udział", sort: (g) => groups[g], num: true }];
  const c1 = h("canvas"), c2 = h("canvas"), c3 = h("canvas");
  setTimeout(() => {
    charts.push(new Chart(c1, {
      type: "bar",
      data: { labels: months.map((m) => ui.year ? MONTHS[Number(m.slice(5)) - 1].slice(0, 3) : m),
        datasets: Object.keys(CLASS_LABEL).map((k) => ({ label: CLASS_LABEL[k], stack: "s", backgroundColor: CLASS_COLOR[k],
          data: months.map((m) => costs.filter((c) => c.cls === k && monthKey(c.date) === m).reduce((s, c) => s + c.amount, 0)) })) },
      options: { maintainAspectRatio: false, plugins: { legend: { position: "bottom" } }, scales: { x: { stacked: true }, y: { stacked: true, ticks: { callback: (x) => num(x, 0) + " zł" } } } },
    }));
    charts.push(new Chart(c2, {
      type: "doughnut",
      data: { labels: groupNames, datasets: [{ data: groupNames.map((g) => groups[g]), backgroundColor: groupNames.map((_, i) => PALETTE[i % PALETTE.length]) }] },
      options: { maintainAspectRatio: false, plugins: { legend: { position: "right" }, tooltip: { callbacks: { label: (ctx) => `${ctx.label}: ${money(ctx.raw)}` } } } },
    }));
    const sorted = [...fuels].sort((a, b) => a.date - b.date);
    charts.push(new Chart(c3, {
      type: "line",
      data: { labels: sorted.map((f) => fmtDate(f.date)), datasets: [
        { label: "Spalanie l/100 km", data: sorted.map((f) => cons.per[f.id] ?? null), borderColor: "#e8453c", spanGaps: true, yAxisID: "y" },
        { label: "Cena zł/l", data: sorted.map((f) => f.pricePerLiter), borderColor: "#3d3d3d", yAxisID: "y1" },
      ] },
      options: { maintainAspectRatio: false, plugins: { legend: { position: "bottom" } }, scales: { y: { position: "left" }, y1: { position: "right", grid: { drawOnChartArea: false } } } },
    }));
  });

  return [
    h("h1", {}, "Statystyki"),
    h("div", { class: "toolbar" }, h("select", { onchange: (e) => { ui.year = e.target.value; render(); } },
      h("option", { value: "" }, "Cały okres"), years.map((y) => h("option", { value: y, selected: y === ui.year }, y)))),
    h("h2", {}, "Kluczowe dane"),
    h("div", { class: "cards" },
      card("Koszt utrzymania", money(ks.operating), "wszystko poza ulepszeniami, zakupem i finansowaniem"),
      card("Paliwo", money(ks.fuel), `${num(ks.liters, 0)} l`),
      ...["service", "repairs", "tires", "insurance", "fees", "care", "other"]
        .filter((k) => k === "service" || k === "repairs" || ks.by[k] > 0.004)
        .map((k) => card(CLASS_LABEL[k], money(ks.by[k]), [splitText(ks.splits[k]), k === "repairs" && selfRepairs ? `samodzielnych: ${selfRepairs}` : ""].filter(Boolean).join(" · "))),
      card("Ulepszenia", money(ks.upgrades), splitText(ks.splits.upgrades) || "poza utrzymaniem"),
      card("Zakup i finansowanie", money(ks.purchase), "poza utrzymaniem"),
      card("Przejechane", ks.km ? num(ks.km, 0) + " km" : "—", ks.consumption ? `średnio ${num(ks.consumption)} l/100 km` : ""),
      card("Paliwo na 100 km", ks.fuelPer100 != null ? money(ks.fuelPer100) : "—", "tylko paliwo"),
      card("Utrzymanie na 100 km", ks.operatingPer100 != null ? money(ks.operatingPer100) : "—", "cały koszt utrzymania"),
      card("Przychody z auta", money(ks.income), `zwroty ${money(ks.refunds)} · ryczałt ${money(ks.allowance)}`),
      card("Bilans utrzymania", money(ks.balanceOperating), ks.balanceOperating >= 0 ? "auto na siebie zarabia" : "dopłacasz do utrzymania"),
      card("Bilans z ulepszeniami", money(ks.balanceAll), "po odjęciu ulepszeń i zakupu"),
    ),
    h("div", { class: "panel" }, h("h2", {}, "Koszty w miesiącach"), h("div", { class: "chart-box" }, c1)),
    h("div", { class: "grid2" },
      h("div", { class: "panel" }, h("h2", {}, "Podział kosztów"), h("div", { class: "chart-box" }, c2)),
      h("div", { class: "panel" }, h("h2", {}, "Spalanie i cena paliwa"), h("div", { class: "chart-box" }, c3)),
    ),
    h("div", { class: "panel" }, h("h2", {}, "Według kategorii"), h("table", {},
      sortHead("statcats", catCols, null, 1, -1),
      h("tbody", {}, sortRows("statcats", groupNames, catCols, 1, -1).map((g) => h("tr", {}, h("td", {}, g), h("td", { class: "num" }, money(groups[g])), h("td", { class: "num muted" }, gross ? num(groups[g] * 100 / gross, 1) + " %" : ""))),
    ))),
  ];
}


// =====================================================================
// Przypomnienia serwisowe
// =====================================================================

function addMonthsMs(ms, n) { const d = new Date(ms); return Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + n, d.getUTCDate()); }
const nextDateOf = (r) => r.dueDate ?? (r.lastDate != null && r.intervalMonths != null ? addMonthsMs(r.lastDate, r.intervalMonths) : null);
const nextOdoOf = (r) => r.dueOdometer ?? (r.lastOdometer != null && r.intervalKm != null ? r.lastOdometer + r.intervalKm : null);
function currentOdo() {
  const v = V();
  const all = [...forVehicle("fuel").map((f) => f.odometer), ...forVehicle("repairs").map((r) => r.odometer), v?.initialOdometer].filter((x) => x > 0);
  return all.length ? Math.max(...all) : null;
}
function kmPerDay() {
  const from = todayMs() - 365 * DAY;
  const f = forVehicle("fuel").filter((x) => x.date >= from && x.odometer > 0).sort((a, b) => a.date - b.date);
  if (f.length < 2) return null;
  const days = (f[f.length - 1].date - f[0].date) / DAY;
  return days > 0 ? (f[f.length - 1].odometer - f[0].odometer) / days : null;
}
function reminderInfo(r, odo) {
  const nd = nextDateOf(r); const no = nextOdoOf(r);
  const days = nd != null ? Math.round((nd - todayMs()) / DAY) : null;
  const km = no != null && odo != null ? no - odo : null;
  let st = "ok";
  if (days == null && km == null) st = "unknown";
  else if ((days != null && days < 0) || (km != null && km < 0)) st = "overdue";
  else if ((days != null && days <= (r.warnDays ?? 14)) || (km != null && km <= (r.warnKm ?? 500))) st = "soon";
  const parts = [];
  if (days != null) parts.push(days < 0 ? `${-days} dni po terminie` : days === 0 ? "dziś" : `za ${days} dni`);
  if (km != null) parts.push(km < 0 ? `${num(-km, 0)} km po terminie` : `za ${num(km, 0)} km`);
  const perDay = kmPerDay();
  const est = nd ?? (no != null && odo != null && perDay ? todayMs() + Math.max(0, Math.round((no - odo) / perDay)) * DAY : null);
  return { state: st, text: parts.join(" · ") || "brak terminu", nextDate: nd, nextOdo: no, est };
}
function reminderList() {
  const odo = currentOdo();
  const order = { overdue: 0, soon: 1, ok: 2, unknown: 3 };
  return forVehicle("reminders").filter((r) => r.active !== false).map((r) => ({ r, info: reminderInfo(r, odo) }))
    .sort((a, b) => order[a.info.state] - order[b.info.state] || (a.info.est ?? 9e15) - (b.info.est ?? 9e15));
}
function calendarUrl(r, ms) {
  const d = isoDate(ms).replace(/-/g, ""); const n = isoDate(ms + DAY).replace(/-/g, "");
  return `https://calendar.google.com/calendar/render?action=TEMPLATE&text=${encodeURIComponent(r.title + " – " + (V()?.name || ""))}&dates=${d}/${n}&details=${encodeURIComponent("Przypomnienie z aplikacji AUTO")}`;
}
function reminderData(r) {
  const out = {
    vehicleId: r.vehicleId, title: r.title, intervalKm: r.intervalKm ?? null, intervalMonths: r.intervalMonths ?? null,
    lastDate: r.lastDate ?? null, lastOdometer: r.lastOdometer ?? null, dueDate: r.dueDate ?? null, dueOdometer: r.dueOdometer ?? null,
    warnDays: r.warnDays ?? 14, warnKm: r.warnKm ?? 500, email: r.email ?? true, active: r.active ?? true, note: r.note || "",
  };
  out.nextDate = nextDateOf(out); out.nextOdometer = nextOdoOf(out);
  return out;
}

function viewReminders() {
  const odo = currentOdo();
  const all = forVehicle("reminders");
  const active = reminderList();
  const inactive = all.filter((r) => r.active === false);
  const cls = { overdue: "bad", soon: "accent", ok: "muted", unknown: "muted" };
  const ord = { overdue: 0, soon: 1, ok: 2, unknown: 3 };
  const remCols = [
    { label: "Czynność", sort: (x) => x.r.title }, { label: "Stan", sort: (x) => ord[x.info.state] * 1e13 + (x.info.est ?? 9e12) },
    { label: "Termin", sort: (x) => x.info.nextDate ?? x.info.est ?? null, date: true }, { label: "Przy przebiegu", sort: (x) => x.info.nextOdo ?? null, num: true },
    { label: "Interwał" }, { label: "" },
  ];
  const row = ({ r, info }) => h("tr", { class: "clickable", onclick: () => reminderModal(r) },
    h("td", {}, h("b", {}, r.title), r.note ? h("div", { class: "muted" }, r.note) : null),
    h("td", { class: cls[info.state] }, info.text),
    h("td", {}, info.nextDate ? fmtDate(info.nextDate) : info.est ? "ok. " + fmtDate(info.est) : "—"),
    h("td", { class: "num" }, info.nextOdo ? num(info.nextOdo, 0) + " km" : "—"),
    h("td", { class: "muted" }, [r.intervalKm ? `co ${num(r.intervalKm, 0)} km` : null, r.intervalMonths ? `co ${r.intervalMonths} mies.` : null].filter(Boolean).join(" / ")),
    h("td", { onclick: (e) => e.stopPropagation() },
      h("button", { class: "btn", onclick: () => doneModal(r, odo) }, "Wykonano"), " ",
      info.est ? h("a", { class: "link", href: calendarUrl(r, info.est), target: "_blank", rel: "noopener" }, "Do kalendarza") : null),
  );
  return [
    h("h1", {}, "Przypomnienia serwisowe"),
    h("div", { class: "toolbar" },
      searchBox("reminders", "Szukaj przypomnienia…"),
      h("span", { class: "muted" }, `Bieżący przebieg: ${odo ? num(odo, 0) + " km" : "brak danych"}`),
      h("span", { class: "spacer" }),
      h("button", { class: "btn primary", onclick: () => reminderModal({ vehicleId: V().id, warnDays: 14, warnKm: 500, active: true }) }, "+ Przypomnienie")),
    active.length ? h("div", { class: "table-wrap" }, h("table", {},
      sortHead("reminders", remCols, null, 1, 1),
      h("tbody", {}, sortRows("reminders", searchFilter("reminders", active, (x) => `${x.r.title} ${x.r.note} ${x.info.text}`), remCols, 1, 1).map(row)))) : h("div", { class: "empty" }, "Brak aktywnych przypomnień."),
    inactive.length ? h("div", { class: "panel", style: "margin-top:16px" }, h("h2", {}, "Wyłączone"),
      inactive.map((r) => h("div", { class: "list-item", onclick: () => reminderModal(r) }, r.title))) : null,
  ];
}

const TEMPLATES = [
  ["Wymiana oleju silnikowego", 10000, 12], ["Przegląd techniczny", null, 12], ["Ubezpieczenie OC/AC", null, 12],
  ["Wymiana filtra kabinowego", 15000, 12], ["Płyn hamulcowy", null, 24], ["Olej w skrzyni biegów", 60000, null],
  ["Rozrząd", 120000, 60], ["Wymiana opon (sezon)", null, 6],
];

function reminderModal(r) {
  const tpl = h("select", {}, h("option", { value: "" }, "— szablon —"), TEMPLATES.map((t, i) => h("option", { value: i }, t[0])));
  const title = h("input", { value: r.title || "" });
  const km = h("input", { value: r.intervalKm ?? "" });
  const months = h("input", { value: r.intervalMonths ?? "" });
  const lastDate = h("input", { type: "date", value: r.lastDate != null ? isoDate(r.lastDate) : "" });
  const lastOdo = h("input", { value: r.lastOdometer ?? "" });
  const dueDate = h("input", { type: "date", value: r.dueDate != null ? isoDate(r.dueDate) : "" });
  const dueOdo = h("input", { value: r.dueOdometer ?? "" });
  const warnDays = h("input", { value: r.warnDays ?? 14 });
  const warnKm = h("input", { value: r.warnKm ?? 500 });
  const active = h("input", { type: "checkbox", checked: r.active !== false });
  const note = h("input", { value: r.note || "" });
  tpl.onchange = () => { const t = TEMPLATES[tpl.value]; if (!t) return; title.value = t[0]; km.value = t[1] ?? ""; months.value = t[2] ?? ""; };
  modal(r.id ? "Przypomnienie" : "Nowe przypomnienie", h("div", {},
    r.id ? null : h("div", { style: "margin-bottom:10px" }, tpl),
    h("div", { class: "form" },
      field("Nazwa", title), field("Co ile km", km), field("Co ile miesięcy", months),
      field("Ostatnio (data)", lastDate), field("Ostatnio (km)", lastOdo),
      field("Konkretny termin", dueDate), field("lub przy km", dueOdo),
      field("Uprzedź (dni)", warnDays), field("Uprzedź (km)", warnKm),
      r.id ? field("Aktywne", active) : null, field("Notatka", note)),
    h("p", { class: "muted" }, "Termin liczy się od ostatniego wykonania + interwał, albo z konkretnego terminu (np. koniec polisy)."),
  ), (close) => [
    r.id ? h("button", { class: "btn danger left", onclick: () => { close(); confirmDialog("Usunąć przypomnienie?", "Tej operacji nie można cofnąć.", () => deleteDoc(userDoc("reminders", r.id)).catch(log("rem"))); } }, "Usuń") : null,
    h("button", { class: "btn", onclick: close }, "Anuluj"),
    h("button", { class: "btn primary", onclick: () => {
      if (!title.value.trim()) { toast("Podaj nazwę."); return; }
      setDoc(userDoc("reminders", r.id || newId()), reminderData({ ...r, title: title.value.trim(), intervalKm: parseNum(km.value), intervalMonths: parseNum(months.value),
        lastDate: lastDate.value ? parseIso(lastDate.value) : null, lastOdometer: parseNum(lastOdo.value),
        dueDate: dueDate.value ? parseIso(dueDate.value) : null, dueOdometer: parseNum(dueOdo.value),
        warnDays: parseNum(warnDays.value) ?? 14, warnKm: parseNum(warnKm.value) ?? 500, active: r.id ? active.checked : true, note: note.value.trim() })).catch(log("rem"));
      close();
    } }, "Zapisz"),
  ]);
}

function doneModal(r, odo) {
  const date = h("input", { type: "date", value: isoDate(todayMs()) });
  const km = h("input", { value: odo ?? "" });
  const repeating = r.intervalKm != null || r.intervalMonths != null;
  modal(`Wykonano: ${r.title}`, h("div", {}, h("div", { class: "form" }, field("Data", date), field("Przebieg (km)", km)),
    h("p", { class: "muted" }, repeating ? "Następny termin policzy się od tej daty i przebiegu." : "Przypomnienie jednorazowe – zostanie wyłączone.")),
  (close) => [
    h("button", { class: "btn", onclick: close }, "Anuluj"),
    h("button", { class: "btn primary", onclick: () => {
      setDoc(userDoc("reminders", r.id), reminderData({ ...r, lastDate: parseIso(date.value), lastOdometer: parseNum(km.value), dueDate: null, dueOdometer: null, active: repeating })).catch(log("done"));
      close();
    } }, "Zapisz"),
  ]);
}


// =====================================================================
// Zakupy z kilkoma pozycjami: zrzut zamówienia / zdjęcie paragonu → AI → części i wydatki
// =====================================================================
const AI_KEY = "auto.anthropicKey";
const AI_MODEL = "claude-sonnet-5-5";
const GEMINI_KEY = "auto.geminiKey";
const GEMINI_MODEL_KEY = "auto.geminiModel";
const PROVIDER_KEY = "auto.aiProvider";
const ls = (k) => { try { return localStorage.getItem(k) || ""; } catch { return ""; } };
const lsSet = (k, v) => { try { localStorage.setItem(k, v); return true; } catch { return false; } };
const aiKey = () => ls(AI_KEY);
const aiProvider = () => ls(PROVIDER_KEY) || (!aiKey() && ls(GEMINI_KEY) ? "gemini" : (aiKey() ? "claude" : "gemini"));
const geminiModel = () => ls(GEMINI_MODEL_KEY) || "gemini-flash-latest";
const hasAiKey = () => (aiProvider() === "gemini" ? !!ls(GEMINI_KEY) : !!aiKey());

function orderPrompt() {
  const m = catById();
  const list = state.data.categories.filter((c) => c.parentId && c.active !== false)
    .map((c) => `${c.id} = ${m[c.parentId]?.name || ""} › ${c.name}`).join("\n");
  return `To jest zrzut ekranu zamówienia lub koszyka ze sklepu, albo zdjęcie paragonu lub faktury za rzeczy do samochodu.
Odczytaj wszystkie pozycje i zwróć WYŁĄCZNIE obiekt JSON (bez komentarza, bez \`\`\`):
{"date":"RRRR-MM-DD lub null","vendor":"sprzedawca/sklep (kilku: oddziel przecinkiem)",
"items":[{"name":"nazwa po polsku, z marką","partNumber":"numer katalogowy lub pusty","quantity":ilość,
"total":kwota brutto za całą pozycję w zł,"categoryId":"id kategorii z listy","part":true lub false}]}
Zasady:
- total to cena za wszystkie sztuki danej pozycji (np. 2 × 207 zł = 414).
- part = true dla części i materiałów do montażu lub wymiany (filtry, oleje, uszczelki, klocki, żarówki, wycieraczki);
  part = false dla rzeczy zużywanych od razu lub niemontowanych (kosmetyki, płyn do spryskiwaczy, zapach, usługi).
- Koszt dostawy, jeśli jest podany i niezerowy, dodaj jako osobną pozycję "Dostawa" z part = false.
- Nie wymyślaj pozycji ani cen, których nie widać.
Dostępne kategorie (id = nazwa):
${list}`;
}

/** Obraz zmniejszony (dłuższy bok ≤ 2400 px) i zakodowany jako JPEG base64. */
async function imageToBase64(file) {
  if (file.type === "application/pdf") {
    const buf = new Uint8Array(await file.arrayBuffer());
    let bin = ""; buf.forEach((b) => { bin += String.fromCharCode(b); });
    return { data: btoa(bin), mime: "application/pdf" };
  }
  const bmp = await createImageBitmap(file);
  const scale = Math.min(1, 2400 / Math.max(bmp.width, bmp.height));
  const c = document.createElement("canvas");
  c.width = Math.round(bmp.width * scale); c.height = Math.round(bmp.height * scale);
  c.getContext("2d").drawImage(bmp, 0, 0, c.width, c.height);
  return { data: c.toDataURL("image/jpeg", 0.88).split(",")[1], mime: "image/jpeg" };
}

/** Wysyła obraz/PDF z poleceniem do wybranego dostawcy i zwraca tekst odpowiedzi. */
async function askAi(data, mime, prompt) {
  if (aiProvider() === "gemini") {
    const key = ls(GEMINI_KEY);
    if (!key) throw new Error("Brak klucza Gemini – wpisz go w Ustawieniach.");
    const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(geminiModel())}:generateContent`, {
      method: "POST",
      headers: { "x-goog-api-key": key, "content-type": "application/json" },
      body: JSON.stringify({
        contents: [{ role: "user", parts: [{ inline_data: { mime_type: mime, data } }, { text: prompt }] }],
        generationConfig: { responseMimeType: "application/json", temperature: 0 },
      }),
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(`Odczyt Gemini: błąd ${res.status} ${json?.error?.message || ""}`);
    return (json.candidates?.[0]?.content?.parts || []).map((p) => p.text || "").join("");
  }
  const key = aiKey();
  if (!key) throw new Error("Brak klucza Claude – wpisz go w Ustawieniach.");
  const block = { type: mime === "application/pdf" ? "document" : "image", source: { type: "base64", media_type: mime, data } };
  const res = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: { "x-api-key": key, "anthropic-version": "2023-06-01", "content-type": "application/json",
      "anthropic-dangerous-direct-browser-access": "true" },
    body: JSON.stringify({ model: AI_MODEL, max_tokens: 4000, messages: [{ role: "user", content: [block, { type: "text", text: prompt }] }] }),
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`Odczyt AI: błąd ${res.status} ${json?.error?.message || ""}`);
  return (json.content || []).filter((c) => c.type === "text").map((c) => c.text).join("");
}

async function readOrder(file) {
  if (!hasAiKey()) throw new Error("Brak klucza AI – wpisz go w Ustawieniach.");
  const { data, mime } = await imageToBase64(file);
  const text = await askAi(data, mime, orderPrompt());
  return parseOrder(text);
}

function parseOrder(text) {
  const a = text.indexOf("{"), b = text.lastIndexOf("}");
  if (a < 0 || b <= a) throw new Error("Odczyt AI: brak danych w odpowiedzi.");
  const o = JSON.parse(text.slice(a, b + 1));
  const known = new Set(state.data.categories.map((c) => c.id));
  return {
    date: /^\d{4}-\d{2}-\d{2}/.test(o.date || "") ? o.date.slice(0, 10) : null,
    vendor: o.vendor && o.vendor !== "null" ? o.vendor : "",
    items: (o.items || []).map((i) => ({
      name: i.name || "", partNumber: i.partNumber && i.partNumber !== "null" ? i.partNumber : "",
      quantity: Number(i.quantity) > 0 ? Number(i.quantity) : 1, total: Number(i.total) || 0,
      categoryId: known.has(i.categoryId) ? i.categoryId : "eksploatacja", part: i.part !== false,
    })),
  };
}

function orderModal() {
  const date = h("input", { type: "date", value: isoDate(todayMs()) });
  const vendor = h("input", { placeholder: "np. Moto-Zbud (Allegro)" });
  const status = h("p", { class: "muted" }, "Wklej zrzut (Ctrl+V), przeciągnij plik albo wybierz go z dysku.");
  const tbody = h("tbody", {});
  const sumEl = h("b", {}, money(0));
  const fileInput = h("input", { type: "file", accept: "image/*,application/pdf", style: "display:none", onchange: (e) => e.target.files[0] && load(e.target.files[0]) });
  let closeOrder = null;
  const keyBox = hasAiKey() ? null : h("p", { class: "error" }, "Brak klucza AI. ",
    h("a", { href: "#", onclick: (e) => { e.preventDefault(); closeOrder?.(); state.view = "settings"; render(); } }, "Przejdź do Ustawień"),
    " – pozycje możesz też wpisać ręcznie.");

  const sum = () => { let t = 0; tbody.querySelectorAll("tr").forEach((tr) => { t += parseNum(tr._total.value) || 0; }); sumEl.textContent = money(t); };
  const addRow = (it = {}) => {
    const tr = h("tr", {});
    tr._name = h("input", { value: it.name || "", placeholder: "Nazwa" });
    tr._nr = h("input", { value: it.partNumber || "", placeholder: "Nr kat.", style: "width:110px" });
    tr._qty = h("input", { value: plain(it.quantity ?? 1, Number.isInteger(it.quantity ?? 1) ? 0 : 2), inputmode: "decimal", style: "width:60px" });
    tr._total = h("input", { value: it.total ? plain(it.total) : "", inputmode: "decimal", style: "width:90px", oninput: sum });
    tr._cat = h("select", {}, categoryOptions(it.categoryId || "eksploatacja"));
    tr._kind = h("select", {}, h("option", { value: "part", selected: it.part !== false }, "Część (magazyn)"), h("option", { value: "expense", selected: it.part === false }, "Wydatek"));
    tr.append(...[tr._name, tr._nr, tr._qty, tr._total, tr._cat, tr._kind].map((x) => h("td", {}, x)),
      h("td", {}, h("button", { class: "btn", title: "Usuń", onclick: () => { tr.remove(); sum(); } }, "✕")));
    tbody.append(tr); sum();
  };
  const load = async (file) => {
    status.textContent = "Odczytuję pozycje…"; status.className = "muted";
    try {
      const d = await readOrder(file);
      if (d.date) date.value = d.date;
      if (d.vendor && !vendor.value) vendor.value = d.vendor;
      [...tbody.querySelectorAll("tr")].forEach((tr) => { if (!tr._name.value.trim() && !tr._total.value.trim()) tr.remove(); });
      d.items.forEach(addRow);
      if (!tbody.children.length) addRow();
      status.textContent = d.items.length ? `Odczytano ${d.items.length} poz. Sprawdź kategorie i kwoty, potem zapisz.` : "Nie znaleziono pozycji – dodaj je ręcznie.";
      status.className = d.items.length ? "ok" : "muted";
    } catch (err) { status.textContent = err.message || String(err); status.className = "error"; }
  };
  const onPaste = (e) => {
    const f = [...(e.clipboardData?.items || [])].find((i) => i.type.startsWith("image/"))?.getAsFile();
    if (f) { e.preventDefault(); load(f); }
  };
  document.addEventListener("paste", onPaste);
  addRow();

  const drop = h("div", { class: "dropzone",
    ondragover: (e) => { e.preventDefault(); },
    ondrop: (e) => { e.preventDefault(); const f = e.dataTransfer.files[0]; if (f) load(f); } },
    h("button", { class: "btn primary", onclick: () => fileInput.click() }, "Wybierz zrzut / zdjęcie / PDF"), " albo wklej Ctrl+V", fileInput);

  closeOrder = modal("Zakupy z paragonu lub zamówienia", h("div", {},
    drop, status, keyBox,
    h("div", { class: "form" }, field("Data zakupu", date), field("Sprzedawca / sklep", vendor)),
    h("div", { class: "table-wrap" }, h("table", { class: "order" },
      h("thead", {}, h("tr", {}, ["Nazwa", "Nr kat.", "Ilość", "Kwota razem", "Kategoria", "Zapisz jako", ""].map((t) => h("th", {}, t)))), tbody)),
    h("p", {}, h("button", { class: "btn", onclick: () => addRow() }, "+ Dodaj pozycję"), "  Razem: ", sumEl),
    h("p", { class: "muted" }, "Część trafia do magazynu – przy montażu przypiszesz ją do pracy. Wydatek to rzecz zużyta od razu."),
  ), (close) => [
    h("button", { class: "btn", onclick: close }, "Anuluj"),
    h("button", { class: "btn primary", onclick: async () => {
      const rows = [...tbody.querySelectorAll("tr")].filter((tr) => tr._name.value.trim() || tr._total.value.trim());
      if (!rows.length) { toast("Brak pozycji."); return; }
      if (rows.some((tr) => !tr._name.value.trim() || parseNum(tr._total.value) === null)) { toast("Każda pozycja musi mieć nazwę i kwotę."); return; }
      const b = writeBatch(db); const d = parseIso(date.value); const v = vendor.value.trim();
      rows.forEach((tr) => {
        const total = parseNum(tr._total.value); const qty = parseNum(tr._qty.value) || 1;
        if (tr._kind.value === "part") {
          b.set(userDoc("parts", newId()), { vehicleId: V().id, date: d, name: tr._name.value.trim(), partNumber: tr._nr.value.trim(),
            quantity: qty, price: total, vendor: v, categoryId: tr._cat.value, status: "stock", repairId: null, notes: "" });
        } else {
          const note = [tr._name.value.trim() + (qty !== 1 ? ` × ${plain(qty, 0)}` : ""), tr._nr.value.trim()].filter(Boolean).join(" · ");
          b.set(userDoc("expenses", newId()), expenseData({ vehicleId: V().id, date: d, categoryId: tr._cat.value, amount: total, vendor: v, odometer: null, notes: note }));
        }
      });
      await b.commit().then(() => toast(`Zapisano ${rows.length} poz.`)).catch(log("order"));
       pigSay("Zakupy rozpakowane i zapisane. Chrum!");
      close();
    } }, "Zapisz wszystko"),
  ], { wide: true, onClose: () => document.removeEventListener("paste", onPaste) });
}

// =====================================================================
// Ustawienia
// =====================================================================
function viewSettings() {
  const provSel = h("select", {}, [["gemini", "Google Gemini (darmowy klucz)"], ["claude", "Claude (Anthropic)"]]
    .map(([v, l]) => h("option", { value: v, selected: aiProvider() === v }, l)));
  const gKey = h("input", { type: "password", placeholder: "AIza…", value: ls(GEMINI_KEY), autocomplete: "off" });
  const gModel = h("input", { value: geminiModel() });
  const cKey = h("input", { type: "password", placeholder: "sk-ant-…", value: aiKey(), autocomplete: "off" });
  const save = () => {
    const ok = lsSet(PROVIDER_KEY, provSel.value) && lsSet(GEMINI_KEY, gKey.value.trim())
      && lsSet(GEMINI_MODEL_KEY, gModel.value.trim() || "gemini-flash-latest") && lsSet(AI_KEY, cKey.value.trim());
    toast(ok ? "Zapisano ustawienia AI." : "Nie udało się zapisać.");
  };
  const talkSel = h("select", { onchange: (ev) => { lsSet(PIG_TALK, ev.target.value); toast("Zapisano."); } },
    [["2", "Dużo – wszystko, także żarty o kosztach"], ["1", "Mało – reakcje na zapisy i ważne sprawy"], ["0", "Wcale – tylko po kliknięciu"]]
      .map(([v, l]) => h("option", { value: v, selected: String(pigTalk()) === v }, l)));
  return [h("h1", {}, "Ustawienia"),
    h("div", { class: "card" }, h("h2", {}, "Świnka gada"), h("div", { class: "form" }, field("Ile mówi", talkSel))),
    h("div", { class: "card" },
      h("h2", {}, "Odczyt przez AI"),
      h("p", { class: "muted" }, "Zrzuty zamówień, paragony i faktury odczytuje wybrany model. Klucze zostają tylko w tej przeglądarce – w telefonie ustawia się je osobno (Więcej → Ustawienia)."),
      h("div", { class: "form" },
        field("Dostawca", provSel),
        field("Klucz Gemini", gKey), field("Model Gemini", gModel),
        field("Klucz Claude", cKey)),
      h("p", { class: "muted" }, "Darmowy klucz Gemini: aistudio.google.com/apikey. Na darmowym poziomie Google może wykorzystywać przesłane obrazy do ulepszania usług. Klucz Claude: platform.claude.com/settings/keys (płatne doładowanie)."),
      h("button", { class: "btn primary", onclick: save }, "Zapisz")),
  ];
}

// =====================================================================
// Dziennik – wszystko, za co i kiedy zapłaciłem, w jednej osi czasu
// =====================================================================
const JOURNAL_FILTERS = [["", "Wszystko"], ["expense", "Wydatki"], ["work", "Prace"], ["part", "Części"], ["fuel", "Paliwo"], ["income", "Wpływy"]];
const PART_STATUS_LABEL = { stock: "na półce", installed: "zamontowana", returned: "zwrócona" };

/** Pozycje dziennika: kwota = ile wtedy wyszło z kieszeni (części z półki liczą się w dniu zakupu). */
function journalEntries() {
  const out = [];
  forVehicle("expenses").forEach((e) => out.push({ type: "expense", typeLabel: "Wydatek", date: e.date, amount: e.amount || 0,
    title: e.notes || catPath(e.categoryId) || "Wydatek", sub: [catPath(e.categoryId), e.vendor].filter(Boolean).join(" · "), note: "",
    open: () => expenseModal(e) }));
  forVehicle("repairs").forEach((r) => {
    const own = (r.items || []).filter((i) => i.type === "own").reduce((s, i) => s + (Number(i.quantity) || 0) * (Number(i.unitPrice) || 0), 0);
    const total = repairTotal(r);
    out.push({ type: "work", typeLabel: KIND_LABEL[r.kind] || "Naprawa", date: r.date, amount: total - own,
      title: r.description || KIND_LABEL[r.kind] || "Praca", sub: r.doneBySelf ? "samodzielnie" : (r.workshop || "warsztat"),
      note: own > 0.004 ? `w tym części z półki ${money(own)} (kupione wcześniej) · koszt pracy ${money(total)}` : (r.draft ? "do uzupełnienia" : ""),
      open: () => { state.view = "repairs"; state.ui.repairs = { ...(state.ui.repairs || {}), kind: "", id: r.id, draft: null }; render(); } });
  });
  forVehicle("parts").forEach((p) => out.push({ type: "part", typeLabel: "Część", date: p.date,
    amount: p.status === "returned" ? 0 : (p.price || 0),
    title: p.name + (p.quantity && p.quantity !== 1 ? ` × ${plain(p.quantity, Number.isInteger(p.quantity) ? 0 : 2)}` : ""),
    sub: [p.partNumber, p.vendor].filter(Boolean).join(" · "), note: PART_STATUS_LABEL[p.status] || "", open: () => partModal(p) }));
  forVehicle("fuel").forEach((f) => out.push({ type: "fuel", typeLabel: "Tankowanie", date: f.date, amount: f.total || 0,
    title: `Tankowanie ${plain(f.liters)} l`, sub: [f.station, `${plain(f.odometer, 0)} km`].filter(Boolean).join(" · "),
    note: REFUND_LABEL[f.refundStatus] || "", open: () => fuelModal(f) }));
  // Wpływy: ryczałt (pobrany) i zwroty za paliwo (otrzymane).
  state.data.allowances.filter((a) => a.received && !a.notApplicable).forEach((a) => out.push({ type: "income", income: true, typeLabel: "Ryczałt",
    date: a.receivedDate || parseIso(a.id + "-01"), amount: a.amount || 0, title: `Ryczałt za ${monthLabel(a.id).toLowerCase()}`, sub: a.note || "", note: "",
    open: () => { state.view = "allowance"; render(); } }));
  forVehicle("settlements").filter((x) => x.refunded).forEach((x) => out.push({ type: "income", income: true, typeLabel: "Zwrot za paliwo",
    date: x.refundDate || x.submittedDate, amount: x.refundAmount ?? x.total ?? 0,
    title: `Zwrot za paliwo (${fakturWord((x.fuelIds || []).length)})`,
    sub: x.note || "", note: x.submittedDate ? `faktury oddane ${fmtDate(x.submittedDate)}` : "",
    open: () => { state.view = "refunds"; render(); } }));
  return out;
}

function viewJournal() {
  const ui = (state.ui.journal ||= { filter: "", year: "" });
  const chips = h("div", { class: "toolbar" }, JOURNAL_FILTERS.map(([k, l]) =>
    h("button", { class: "btn" + (ui.filter === k ? " primary" : ""), onclick: () => { ui.filter = k; render(); } }, l)));
  // Same wydatki: pełny widok z zaznaczaniem, zmianą kategorii i przenoszeniem.
  if (ui.filter === "expense") { const v = viewExpenses(); v[0] = h("h1", {}, "Dziennik"); v.splice(1, 0, chips); return v; }

  const all = journalEntries().filter((e) => !ui.filter || e.type === ui.filter);
  const years = [...new Set(all.map((e) => monthKey(e.date).slice(0, 4)))].sort().reverse();
  const cols = [
    { label: "Data", sort: (e) => e.date, date: true }, { label: "Rodzaj", sort: (e) => e.typeLabel },
    { label: "Opis", sort: (e) => e.title }, { label: "Kwota", sort: (e) => e.amount, num: true },
  ];
  const list = searchFilter("journal", all, (e) => `${e.title} ${e.sub} ${e.note} ${e.typeLabel} ${fmtDate(e.date)} ${plain(e.amount)}`)
    .filter((e) => !ui.year || monthKey(e.date).startsWith(ui.year));
  const sorted = sortRows("journal", list, cols);
  const byDate = (state.ui.sort.journal || {}).col === 0;
  const monthSums = {};
  const monthIn = {};
  list.forEach((e) => { const m = monthKey(e.date); if (e.income) monthIn[m] = (monthIn[m] || 0) + e.amount; else monthSums[m] = (monthSums[m] || 0) + e.amount; });
  const signed = (e) => (e.income ? "+" : "") + money(e.amount);

  const rows = [];
  let lastMonth = null;
  sorted.forEach((e) => {
    const m = monthKey(e.date);
    if (byDate && m !== lastMonth) {
      lastMonth = m;
      rows.push(h("tr", { class: "month-row" }, h("td", { colspan: 3 }, monthLabel(m),
        monthIn[m] ? h("span", { class: "ok", style: "margin-left:12px;font-weight:600" }, `wpływy +${money(monthIn[m])}`) : null),
        h("td", { class: "num" }, money(monthSums[m] || 0))));
    }
    rows.push(h("tr", { class: "clickable", onclick: e.open },
      h("td", {}, fmtDate(e.date)),
      h("td", {}, h("span", { class: "chip" + (e.type === "work" ? " accent" : e.income ? " income" : "") }, e.typeLabel)),
      h("td", {}, h("div", {}, e.title), e.sub || e.note ? h("div", { class: "muted small" }, [e.sub, e.note].filter(Boolean).join(" · ")) : null),
      h("td", { class: "num" + (e.income ? " ok" : "") }, signed(e))));
  });

  return [h("h1", {}, "Dziennik"), chips,
    h("div", { class: "toolbar" },
      h("select", { onchange: (e) => { ui.year = e.target.value; render(); } },
        h("option", { value: "" }, "Wszystkie lata"), years.map((y) => h("option", { value: y, selected: y === ui.year }, y))),
      searchBox("journal", "Szukaj: opis, sklep, warsztat, kwota…"),
      h("span", { class: "spacer" }),
      h("span", { class: "muted" }, `${list.length} pozycji · wydano ${money(list.filter((e) => !e.income).reduce((s, e) => s + e.amount, 0))} · wpływy +${money(list.filter((e) => e.income).reduce((s, e) => s + e.amount, 0))}`),
      h("button", { class: "btn primary", onclick: () => expenseModal({ vehicleId: V().id, date: todayMs(), categoryId: "", amount: null }) }, "+ Wydatek"),
      h("button", { class: "btn", onclick: () => orderModal() }, "+ Zakupy z paragonu / zamówienia")),
    h("p", { class: "muted" }, "Kwoty pokazują, ile i kiedy zapłaciłeś. Części z półki liczą się w dniu zakupu, a praca, w której je zamontowano, pokazuje tylko to, co dopłaciłeś wtedy."),
    list.length ? h("div", { class: "table-wrap" }, h("table", {}, sortHead("journal", cols), h("tbody", {}, rows))) : h("div", { class: "empty" }, "Brak pozycji."),
  ];
}

/** 1 faktura, 2–4 faktury, 5+ faktur (z wyjątkiem 12–14). */
function fakturWord(n) {
  const w = n === 1 ? "faktura" : (n % 10 >= 2 && n % 10 <= 4 && (n % 100 < 12 || n % 100 > 14)) ? "faktury" : "faktur";
  return `${n} ${w}`;
}
