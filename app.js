"use strict";
/* Mon cycle — appli de suivi personnelle.
   Toutes les données restent dans le stockage local du téléphone (localStorage).
   Aucune donnée n'est envoyée sur Internet. */

// ======================= Référentiels =======================
const SYMS = [
  ["acne", "Acné", "Acné"], ["cephalee", "Céphalée", "Céphalée"], ["crampes_uterines", "Crampes utérines", "Crampes"],
  ["douleurs_pelviennes", "Douleurs pelviennes", "Pelviennes"], ["migraine", "Migraine", "Migraine"],
  ["pilosite", "Pilosité", "Pilosité"], ["proctalgie_fugace", "Proctalgie fugace", "Proctalgie"],
  ["tension_mammaire", "Tension mammaire", "Tension m."]
];
const SYMKEYS = SYMS.map(s => s[0]);
const MOODS = { calme: "#cbdfbd", fatiguée: "#e3dfae", irritable: "#d9826b", joyeuse: "#d4e09b", motivée: "#f19c79", neutre: "#dcd6c4", sensible: "#f5c6ae", triste: "#a9bfa0" };
const GLAIRES = [["sec", "sèche"], ["humide", "humide"], ["mouillée", "mouillée"]];
const LV = ["Pas de symptôme", "Très léger", "Léger", "Modéré", "Fort", "Très fort"];
const LVB = ["Pas de saignement", "Léger", "Moyen", "Abondant"];
const MNAMES = ["janvier", "février", "mars", "avril", "mai", "juin", "juillet", "août", "septembre", "octobre", "novembre", "décembre"];
const MSHORT = ["janv.", "févr.", "mars", "avr.", "mai", "juin", "juil.", "août", "sept.", "oct.", "nov.", "déc."];
const WDAYS = ["dimanche", "lundi", "mardi", "mercredi", "jeudi", "vendredi", "samedi"];
const CYCOL = ["#f19c79", "#7f9c6e", "#a44a3f", "#c3a63a", "#d9826b", "#6b2c25"];
const CSV_COLS = ["date", "sexe", ...SYMKEYS, "humeurs", "glaire", "saignement", "temperature_basale", "a_verifier", "test_ovulation"];
// Correspondances des anciens noms (septembre 2026) vers les noms actuels
const COL_ALIASES = { crampes: "crampes_uterines", maux_de_tete: "cephalee" };
const MOOD_ALIASES = { "irritée": "irritable", "énergique": "motivée" };
const GLAIRE_ALIASES = { "sèche": "sec", "seche": "sec", "mouillee": "mouillée" };

const $ = id => document.getElementById(id);
const CAP = s => s ? s[0].toUpperCase() + s.slice(1) : s;
const fmtT = t => t.toFixed(1).replace(".", ",");
const esc = s => String(s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

// ======================= Dates (sans fuseau horaire) =======================
const pad = n => String(n).padStart(2, "0");
const isoOf = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const todayISO = () => isoOf(new Date());
const toUTC = iso => Date.UTC(+iso.slice(0, 4), +iso.slice(5, 7) - 1, +iso.slice(8, 10));
const addDays = (iso, n) => { const d = new Date(toUTC(iso) + n * 864e5); return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`; };
const diffDays = (a, b) => Math.round((toUTC(b) - toUTC(a)) / 864e5);
const ym = iso => iso.slice(0, 7);
const dayNum = iso => +iso.slice(8, 10);
const monthLabel = key => `${CAP(MNAMES[+key.slice(5, 7) - 1])} ${key.slice(0, 4)}`;
const shortDate = iso => `${dayNum(iso)} ${MSHORT[+iso.slice(5, 7) - 1]}`;
const daysInMonth = key => new Date(+key.slice(0, 4), +key.slice(5, 7), 0).getDate();
const addMonths = (key, n) => { const d = new Date(+key.slice(0, 4), +key.slice(5, 7) - 1 + n, 1); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}`; };

// ======================= Stockage =======================
const STORE = "moncycle.v1";
let db = load();
function load() {
  try {
    const raw = localStorage.getItem(STORE);
    if (raw) { const d = JSON.parse(raw); if (d && d.days) return d; }
  } catch (e) { console.error(e); }
  return { v: 1, days: {}, lastBackup: null };
}
let savedTimer;
function save() {
  try { localStorage.setItem(STORE, JSON.stringify(db)); }
  catch (e) { toast("⚠️ Impossible d'enregistrer : stockage plein ou bloqué."); return; }
  const s = $("saved"); s.style.opacity = 1; s.textContent = "✓ Enregistré sur ton téléphone";
  clearTimeout(savedTimer); savedTimer = setTimeout(() => s.style.opacity = .55, 1200);
  derived = null;
}
if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});

function emptyDay() { return { s: {}, n: {}, m: [], g: null, t: null, x: false, o: false, note: "" }; }
function getDay(iso) { return db.days[iso]; }
function editDay(iso) { if (!db.days[iso]) db.days[iso] = emptyDay(); return db.days[iso]; }
function isEmpty(r) { return !r || (!Object.keys(r.s).length && !Object.keys(r.n).length && !r.m.length && !r.g && r.t == null && !r.x && !r.o && !r.note); }
function cleanup(iso) { if (isEmpty(db.days[iso])) delete db.days[iso]; }
const bleed = iso => (db.days[iso] && db.days[iso].s.saignement) || 0;
const symVal = (r, k) => (r.u && r.u.includes(k)) ? null : (r.s[k] || 0);

// ======================= Calculs : cycles et prévisions =======================
let derived = null;
function derive() {
  if (derived) return derived;
  const dates = Object.keys(db.days).sort();
  const today = todayISO();
  // Début de cycle : un jour avec saignement précédé d'un jour sans saignement
  const starts = dates.filter(d => bleed(d) > 0 && !bleed(addDays(d, -1)));
  const cycles = starts.map((start, k) => {
    const next = starts[k + 1];
    const end = next ? addDays(next, -1) : (dates[dates.length - 1] > today ? dates[dates.length - 1] : today);
    let reg = 0; while (bleed(addDays(start, reg)) > 0) reg++;
    return { n: k + 1, start, end, done: !!next, len: diffDays(start, end) + 1, reg };
  });
  const done = cycles.filter(c => c.done).slice(-6);
  const avg = done.length ? Math.round(done.reduce((a, c) => a + c.len, 0) / done.length) : 28;
  // Règles terminées : le cycle est fini, ou un jour sans saignement est déjà passé
  cycles.forEach(c => c.regDone = c.done || addDays(c.start, c.reg) < today);
  const regs = cycles.filter(c => c.regDone);
  const avgRegExact = regs.length ? regs.reduce((a, c) => a + c.reg, 0) / regs.length : null;
  const avgReg = avgRegExact ? Math.round(avgRegExact) : 5;
  const last = cycles[cycles.length - 1] || null;
  const nextStart = last ? addDays(last.start, avg) : null;
  derived = { dates, cycles, avg, avgReg, avgRegExact, last, nextStart, hasAvg: done.length > 0 };
  return derived;
}
function cycleOf(iso) {
  const { cycles } = derive();
  for (let i = cycles.length - 1; i >= 0; i--) if (cycles[i].start <= iso) return (iso <= cycles[i].end || !cycles[i].done) ? cycles[i] : null;
  return null;
}
// Fenêtre fertile estimée : du jour (L-19) au jour (L-14) du cycle
function isFertile(iso) {
  const { avg, nextStart } = derive();
  const c = cycleOf(iso);
  if (c) {
    const L = c.done ? c.len : avg, cd = diffDays(c.start, iso) + 1;
    if (c.done || iso < nextStart) return !bleed(iso) && cd >= L - 19 && cd <= L - 14;
  }
  if (nextStart && iso >= nextStart) { const cd = diffDays(nextStart, iso) + 1; return cd >= avg - 19 && cd <= avg - 14; }
  return false;
}
function isPredictedPeriod(iso) {
  const { nextStart, avgReg } = derive();
  // Seulement pour une date future : si les règles sont en retard, on n'invente pas de nouvelle date
  if (!nextStart || nextStart <= todayISO() || iso <= todayISO() || bleed(iso)) return false;
  return iso >= nextStart && iso < addDays(nextStart, avgReg);
}

// ======================= Écran Jour =======================
let cur = todayISO();
const DROP = f => `<svg class="drop" viewBox="0 0 18 24" aria-hidden="true"><path d="M9 1.5C9 1.5 2 10 2 15a7 7 0 0 0 14 0C16 10 9 1.5 9 1.5z" fill="${f}" stroke="#6b2c25" stroke-width="1.6"/></svg>`;
const GICON = {
  sec: '<svg viewBox="0 0 26 26" aria-hidden="true"><circle cx="13" cy="13" r="9" fill="none" stroke="#6b2c25" stroke-width="1.8" stroke-dasharray="3 3"/></svg>',
  humide: '<svg viewBox="0 0 26 26" aria-hidden="true"><path d="M7 17a6 6 0 0 0 12 0z" fill="#cbdfbd"/><path d="M13 3C13 3 6 12 6 16a7 7 0 0 0 14 0C20 12 13 3 13 3z" fill="none" stroke="#6b2c25" stroke-width="1.8"/></svg>',
  "mouillée": '<svg viewBox="0 0 26 26" aria-hidden="true"><path d="M13 3C13 3 6 12 6 16a7 7 0 0 0 14 0C20 12 13 3 13 3z" fill="#a9bfa0" stroke="#6b2c25" stroke-width="1.8"/></svg>'
};
function dayRec() { return getDay(cur) || emptyDay(); }

function renderDay() {
  const today = todayISO(), d = new Date(toUTC(cur));
  $("dNum").textContent = dayNum(cur);
  const rel = cur === today ? "Aujourd'hui" : cur === addDays(today, -1) ? "Hier" : CAP(WDAYS[d.getUTCDay()]);
  $("dWeek").textContent = rel;
  $("dMonth").textContent = `${rel === CAP(WDAYS[d.getUTCDay()]) ? "" : WDAYS[d.getUTCDay()] + " · "}${MNAMES[d.getUTCMonth()]} ${d.getUTCFullYear()}`;
  $("dNext").disabled = cur >= today;
  $("dToday").hidden = cur === today;
  const r = dayRec();
  for (const [id, k] of [["heart", "x"], ["ovu", "o"]]) { $(id).classList.toggle("on", !!r[k]); $(id).setAttribute("aria-pressed", !!r[k]); }
  renderPills(); renderSyms(r); renderMoods(r); renderGlaire(r); renderTemp(r);
  const ta = $("dayNote"); if (document.activeElement !== ta) ta.value = r.note || "";
}
function renderPills() {
  const { avg, nextStart, hasAvg } = derive(), c = cycleOf(cur), p = [];
  if (c && (c.done || cur < addDays(c.start, avg + 30))) p.push(`<span class="pill salmon">Jour ${diffDays(c.start, cur) + 1} du cycle</span>`);
  if (isFertile(cur)) p.push(`<span class="pill sage">Fenêtre fertile estimée</span>`);
  if (cur === todayISO() && nextStart) {
    const dd = diffDays(cur, nextStart);
    if (dd > 0) p.push(`<span class="pill">Règles prévues ≈ ${shortDate(nextStart)}${hasAvg ? "" : " (estimation par défaut)"}</span>`);
    else if (!bleed(cur) && dd < 0) p.push(`<span class="pill">Règles attendues depuis ≈ ${-dd} j</span>`);
  }
  $("dPills").innerHTML = p.join("");
}
function renderSyms(r) {
  const b = r.s.saignement || 0;
  let h = `<button class="sym blood ${b ? "set" : ""}" data-k="saignement" aria-label="Saignement : ${LVB[b]}"><span class="n">Saignement</span><span class="drops">${[1, 2, 3].map(i => DROP(i <= b ? "#a44a3f" : "none")).join("")}</span>${r.n.saignement ? '<span class="note-dot"></span>' : ""}</button>`;
  for (const [k, n] of SYMS) {
    const v = r.s[k] || 0;
    h += `<button class="sym ${v ? "set" : ""}" data-k="${k}" aria-label="${n} : ${LV[v]}"><span class="n">${n}</span><span class="lv">${[1, 2, 3, 4, 5].map(i => `<i class="${i <= v ? "f" : ""}"></i>`).join("")}</span>${r.n[k] ? '<span class="note-dot"></span>' : ""}</button>`;
  }
  $("symGrid").innerHTML = h;
}
function renderMoods(r) {
  $("moodTags").innerHTML = Object.entries(MOODS).map(([m, c]) => {
    const on = r.m.includes(m);
    return `<button class="tag ${on ? "on" : ""}" data-m="${m}" style="${on ? `background:${c}` : ""}" aria-pressed="${on}"><i style="background:${c}"></i>${m}</button>`;
  }).join("");
}
function renderGlaire(r) {
  $("glaire").innerHTML = GLAIRES.map(([v, l]) => `<button class="segb ${r.g === v ? "on" : ""}" data-g="${v}" aria-pressed="${r.g === v}">${GICON[v]}${l}</button>`).join("");
}
function lastTemp(before) {
  const ds = Object.keys(db.days).filter(d => d < before && db.days[d].t != null).sort();
  return ds.length ? db.days[ds[ds.length - 1]].t : 36.4;
}
let tDraft = null;
function renderTemp(r) {
  const on = r.t != null, v = on ? r.t : (tDraft != null ? tDraft : lastTemp(cur));
  $("tv").textContent = fmtT(v);
  $("tempBox").classList.toggle("off", !on);
  $("tstate").innerHTML = on ? `Notée ✓ <button class="tskip" id="tclear">Effacer</button>` : `Pas mesurée · touche la valeur pour la garder, ou ajuste avec − / +`;
}
function setTemp(v) { const r = editDay(cur); r.t = Math.round(v * 10) / 10; tDraft = null; save(); renderTemp(r); }

$("symGrid").addEventListener("click", e => { const b = e.target.closest(".sym"); if (b) openSheet(b.dataset.k); });
$("moodTags").addEventListener("click", e => {
  const b = e.target.closest(".tag"); if (!b) return;
  const r = editDay(cur), m = b.dataset.m;
  r.m = r.m.includes(m) ? r.m.filter(x => x !== m) : [...r.m, m];
  cleanup(cur); save(); renderMoods(dayRec());
});
$("glaire").addEventListener("click", e => {
  const b = e.target.closest(".segb"); if (!b) return;
  const r = editDay(cur); r.g = r.g === b.dataset.g ? null : b.dataset.g;
  cleanup(cur); save(); renderGlaire(dayRec());
});
$("tminus").onclick = () => { const r = dayRec(); setTemp((r.t != null ? r.t : (tDraft ?? lastTemp(cur))) - 0.1); };
$("tplus").onclick = () => { const r = dayRec(); setTemp((r.t != null ? r.t : (tDraft ?? lastTemp(cur))) + 0.1); };
$("tval").onclick = () => { const r = dayRec(); if (r.t == null) setTemp(tDraft ?? lastTemp(cur)); };
$("tstate").addEventListener("click", e => { if (e.target.id === "tclear") { const r = editDay(cur); r.t = null; cleanup(cur); save(); renderTemp(dayRec()); } });
for (const [id, k] of [["heart", "x"], ["ovu", "o"]]) $(id).onclick = () => {
  const r = editDay(cur); r[k] = !r[k]; cleanup(cur); save(); renderDay();
};
$("dayNote").addEventListener("input", e => { const r = editDay(cur); r.note = e.target.value; cleanup(cur); save(); });
$("dPrev").onclick = () => goDay(addDays(cur, -1));
$("dNext").onclick = () => { if (cur < todayISO()) goDay(addDays(cur, 1)); };
$("dToday").onclick = () => goDay(todayISO());
function goDay(iso) { cur = iso; tDraft = null; renderDay(); $("s-today").scrollTop = 0; }

// Panneau symptôme
let sk = null, sv = 0;
function openSheet(k) {
  sk = k; const r = dayRec(); sv = r.s[k] || 0;
  $("shTitle").textContent = k === "saignement" ? "Saignement" : SYMS.find(s => s[0] === k)[1];
  $("shNote").value = r.n[k] || "";
  drawGauge(); $("sheet").classList.add("on"); $("veil").classList.add("on");
}
function drawGauge() {
  const bl = sk === "saignement", max = bl ? 3 : 5;
  $("gauge").className = "gauge" + (bl ? "" : " sage");
  let h = `<button class="zero" data-v="0" aria-label="Aucun">0</button>`;
  for (let i = 1; i <= max; i++) h += `<button data-v="${i}" class="${i <= sv ? "f" : ""}" style="height:${40 + i * (bl ? 16 : 10)}px" aria-label="Niveau ${i}">${i}</button>`;
  $("gauge").innerHTML = h; $("shLv").textContent = (bl ? LVB : LV)[sv];
}
$("gauge").addEventListener("click", e => { const b = e.target.closest("button"); if (!b) return; sv = +b.dataset.v; drawGauge(); });
function closeSheet() {
  const r = editDay(cur);
  if (sv) r.s[sk] = sv; else delete r.s[sk];
  if (r.u) r.u = r.u.filter(x => x !== sk);
  const n = $("shNote").value.trim(); if (n) r.n[sk] = n; else delete r.n[sk];
  cleanup(cur); save();
  $("sheet").classList.remove("on"); $("veil").classList.remove("on");
  renderDay();
}
$("shOk").onclick = closeSheet; $("veil").onclick = closeSheet;

// ======================= Calendrier =======================
let calKey = ym(todayISO());
const HSVG = '<svg class="hh" viewBox="0 0 24 24" aria-hidden="true"><path fill="#6b2c25" d="M12 20.5s-7.5-4.6-7.5-10.2A4.3 4.3 0 0 1 12 7.6a4.3 4.3 0 0 1 7.5 2.7c0 5.6-7.5 10.2-7.5 10.2z"/></svg>';
const OSVG = '<svg class="oo" viewBox="0 0 24 24" fill="none" stroke="#6b2c25" stroke-width="2.4" aria-hidden="true"><rect x="8.5" y="1.8" width="7" height="20.4" rx="2.5"/><path d="M10.8 10.6h2.4M10.8 13.9h2.4"/></svg>';
function calRange() {
  const { dates } = derive(), t = ym(todayISO());
  return [dates.length && ym(dates[0]) < t ? ym(dates[0]) : t, addMonths(t, 2)];
}
function renderCal() {
  const [min, max] = calRange(); if (calKey < min) calKey = min; if (calKey > max) calKey = max;
  const n = daysInMonth(calKey), first = new Date(+calKey.slice(0, 4), +calKey.slice(5, 7) - 1, 1), off = (first.getDay() + 6) % 7, today = todayISO();
  let h = ["L", "M", "M", "J", "V", "S", "D"].map(w => `<div class="wd">${w}</div>`).join("");
  for (let i = 0; i < off; i++) h += `<div class="cd pad"></div>`;
  for (let d = 1; d <= n; d++) {
    const iso = `${calKey}-${pad(d)}`, r = getDay(iso); let cls = "cd", inner = d, lab = `${d} ${MNAMES[+calKey.slice(5, 7) - 1]}`;
    if (bleed(iso)) { cls += " reg"; lab += ", règles"; }
    else if (isFertile(iso)) { cls += iso > today ? " predfert" : " fert"; lab += ", fenêtre fertile estimée"; }
    if (isPredictedPeriod(iso)) { cls += " pred"; lab += ", règles prévues"; }
    if (iso === today) cls += " today";
    if (iso > today) cls += " future";
    if (r) {
      if (r.m.length) inner += `<span class="mood" style="background:${r.m.length > 1 ? `linear-gradient(90deg,${MOODS[r.m[0]]} 50%,${MOODS[r.m[1]]} 50%)` : MOODS[r.m[0]]}"></span>`;
      if (r.x) { inner += HSVG; lab += ", rapport"; }
      if (r.o) { inner += OSVG; lab += ", test d'ovulation positif"; }
    }
    h += `<button class="${cls}" data-d="${iso}" aria-label="${lab}" ${iso > today ? "disabled" : ""}>${inner}</button>`;
  }
  $("cal").innerHTML = h;
  $("mName").textContent = monthLabel(calKey).replace(" " + calKey.slice(0, 4), calKey.slice(0, 4) === today.slice(0, 4) ? "" : " " + calKey.slice(0, 4));
  $("prevM").disabled = calKey <= min; $("nextM").disabled = calKey >= max;
  const { nextStart, avg, hasAvg, cycles } = derive();
  $("predCard").innerHTML = nextStart ? `<h2>Prochaines règles</h2>
    <p style="margin:0;font-weight:700">Vers le <b>${shortDate(nextStart)}</b> ${hasAvg ? `(cycles moyens de ${avg} jours)` : "(durée par défaut de 28 jours, en attendant un cycle complet)"}.</p>
    <p class="disc">Estimation calculée sur tes ${Math.min(cycles.filter(c => c.done).length, 6) || ""} derniers cycles, pas un avis médical. Touche un jour pour le compléter.</p>`
    : `<h2>Prochaines règles</h2><p style="margin:0;font-weight:700">Note un premier jour de saignement pour obtenir une estimation.</p>`;
}
$("prevM").onclick = () => { calKey = addMonths(calKey, -1); renderCal(); };
$("nextM").onclick = () => { calKey = addMonths(calKey, 1); renderCal(); };
$("cal").addEventListener("click", e => { const b = e.target.closest(".cd[data-d]"); if (!b || b.disabled) return; goDay(b.dataset.d); showTab("s-today"); });

// ======================= Sélecteurs de période =======================
function monthsWithData() { return [...new Set(derive().dates.map(ym))]; }
function picker(el, opts, sel, cb) {
  if (!opts.some(o => o[0] === sel)) sel = opts.length ? opts[opts.length - 1][0] : null;
  el.innerHTML = opts.map(([v, l]) => `<button class="pk ${v === sel ? "on" : ""}" data-v="${v}">${l}</button>`).join("");
  el.onclick = e => { const b = e.target.closest(".pk"); if (!b) return; cb(b.dataset.v); };
  return sel;
}
function pickerLabel(key) { const t = todayISO().slice(0, 4); return CAP(MSHORT[+key.slice(5, 7) - 1]) + (key.slice(0, 4) === t ? "" : " " + key.slice(2, 4)); }

// ======================= Humeurs =======================
let moodKey = null;
function moodCounts(recs) { const c = {}; Object.keys(MOODS).forEach(m => c[m] = 0); recs.forEach(r => r.m.forEach(m => { if (m in c) c[m]++; })); return c; }
function moodBar(counts, w = 320, h = 26, y = 0, x0 = 0) {
  const tot = Object.values(counts).reduce((a, b) => a + b, 0); if (!tot) return `<text x="${x0}" y="${y + 17}" font-size="12" font-weight="700" fill="#a44a3f">Aucune humeur notée</text>`;
  let x = x0, s = "";
  Object.entries(counts).forEach(([m, v]) => {
    if (!v) return; const ww = v / tot * w;
    s += `<rect x="${x}" y="${y}" width="${Math.max(ww - 2, 1)}" height="${h}" rx="6" fill="${MOODS[m]}" stroke="#6b2c25" stroke-width="1"><title>${m} : ${v}</title></rect>`;
    if (ww > 30) s += `<text x="${x + ww / 2 - 1}" y="${y + h / 2 + 4}" text-anchor="middle" font-size="11" font-weight="800" fill="#6b2c25">${Math.round(v / tot * 100)}%</text>`;
    x += ww;
  });
  return s;
}
const moodLegend = () => `<div class="tags" style="margin-top:10px;gap:6px">${Object.entries(MOODS).map(([m, c]) => `<span class="tag static"><i style="background:${c}"></i>${m}</span>`).join("")}</div>`;
const SHAPES = [
  "M0,-38 C-15,-70 -13,-118 0,-140 C13,-118 15,-70 0,-38Z",
  "M0,-40 C-22,-62 -20,-112 0,-134 C20,-112 22,-62 0,-40Z",
  "M0,-42 C-7,-80 -6,-120 0,-142 C6,-120 7,-80 0,-42Z"
];
function renderMoodScreen() {
  const months = monthsWithData();
  moodKey = picker($("moodPick"), months.map(k => [k, pickerLabel(k)]), moodKey, k => { moodKey = k; renderMoodScreen(); });
  if (!moodKey) { $("moodBody").innerHTML = `<p class="empty-msg">Tes humeurs apparaîtront ici dès ta première saisie.</p>`; return; }
  const n = daysInMonth(moodKey), mi = +moodKey.slice(5, 7), shape = SHAPES[mi % 3], sun = mi % 3 === 2;
  let defs = "", h = "";
  const recs = [];
  for (let d = 1; d <= n; d++) {
    const iso = `${moodKey}-${pad(d)}`, r = getDay(iso), a = (d - 1) / n * 360; let fill = "#efeccb", dash = 'stroke-dasharray="3 3"';
    if (r) recs.push(r);
    if (r && r.m.length > 1) { defs += `<linearGradient id="g${d}" x1="0" x2="1"><stop offset="50%" stop-color="${MOODS[r.m[0]]}"/><stop offset="50%" stop-color="${MOODS[r.m[1]]}"/></linearGradient>`; fill = `url(#g${d})`; dash = ""; }
    else if (r && r.m.length) { fill = MOODS[r.m[0]]; dash = ""; }
    h += `<g transform="rotate(${a})"><path d="${shape}" fill="${fill}" stroke="#6b2c25" stroke-width="1.4" ${dash}/><text x="0" y="-116" text-anchor="middle" font-size="10" font-weight="800" fill="#6b2c25" transform="rotate(${-a} 0 -116)" dy="3.5">${d}</text></g>`;
  }
  h += `<circle r="${sun ? 44 : 40}" fill="${sun ? "#d4e09b" : "#f6f4d2"}" stroke="#6b2c25" stroke-width="1.6"/><text text-anchor="middle" y="7" font-family="Fascinate, Georgia, serif" font-size="18" fill="#a44a3f">${MSHORT[mi - 1]}</text>`;
  const c = moodCounts(recs);
  $("moodBody").innerHTML = `<svg viewBox="-160 -160 320 320" style="width:100%;margin-top:4px" role="img" aria-label="Humeurs de ${monthLabel(moodKey)}, un pétale par jour"><defs>${defs}</defs>${h}</svg>
    <section class="card" style="margin-top:4px"><h2>${CAP(MNAMES[mi - 1])} en un coup d'œil</h2>
    <svg viewBox="0 0 320 26" style="width:100%">${moodBar(c)}</svg>
    <div class="tags" style="margin-top:10px;gap:6px">${Object.entries(c).sort((a, b) => b[1] - a[1]).map(([m, v]) => `<span class="tag static"><i style="background:${MOODS[m]}"></i>${m} · ${v} j</span>`).join("")}</div></section>`;
}

// ======================= Bilan =======================
let statKey = "global";
function tempChart(series, { xmax, bands = [], xlabels }) {
  const x0 = 32, x1 = 322, y0 = 140, y1 = 14;
  const all = series.flatMap(s => s.pts.filter(p => p.t != null).map(p => p.t));
  const tmin = Math.min(36.0, ...all.map(t => Math.floor(t * 5) / 5)), tmax = Math.max(36.8, ...all.map(t => Math.ceil(t * 5) / 5));
  const X = d => x0 + (d - 1) * (x1 - x0) / Math.max(xmax - 1, 1), Y = t => y0 - (t - tmin) / (tmax - tmin) * (y0 - y1);
  let s = "";
  bands.forEach(([a, b, c, o]) => s += `<rect x="${X(a) - 4}" y="${y1}" width="${X(b) - X(a) + 8}" height="${y0 - y1}" fill="${c}" opacity="${o}" rx="6"/>`);
  for (let t = Math.ceil(tmin * 5) / 5; t <= tmax + 1e-9; t += 0.2) s += `<line x1="${x0}" x2="${x1}" y1="${Y(t)}" y2="${Y(t)}" stroke="#a44a3f" stroke-opacity=".18" stroke-dasharray="3 4"/><text x="0" y="${Y(t) + 4}" font-size="10" font-weight="700" fill="#a44a3f">${fmtT(t)}</text>`;
  series.forEach(({ pts, col }) => {
    let seg = [], segs = []; pts.forEach(p => { if (p.t == null) { if (seg.length) segs.push(seg); seg = []; } else seg.push(p); }); if (seg.length) segs.push(seg);
    segs.forEach(sg => s += `<polyline fill="none" stroke="${col}" stroke-width="2.2" stroke-linejoin="round" points="${sg.map(p => X(p.x) + "," + Y(p.t)).join(" ")}"/>`);
    pts.forEach(p => { if (p.t != null) s += `<circle cx="${X(p.x)}" cy="${Y(p.t)}" r="3" fill="#fbfae8" stroke="${col}" stroke-width="1.6"><title>${fmtT(p.t)} °C</title></circle>`; });
  });
  xlabels.forEach(([d, l]) => s += `<text x="${X(d)}" y="158" text-anchor="middle" font-size="10" font-weight="700" fill="#a44a3f">${l}</text>`);
  return `<svg viewBox="0 0 330 165" style="width:100%" role="img" aria-label="Courbe de température">${s}</svg>`;
}
function ranges(n, pred) { const out = []; let a = null; for (let d = 1; d <= n + 1; d++) { const ok = d <= n && pred(d); if (ok && a === null) a = d; if (!ok && a !== null) { out.push([a, d - 1]); a = null; } } return out; }

function monthView(key) {
  const n = daysInMonth(key), today = todayISO(), last = key === ym(today) ? dayNum(today) : n;
  const isos = Array.from({ length: n }, (_, i) => `${key}-${pad(i + 1)}`), recs = isos.map(getDay);
  const got = recs.filter(Boolean);
  const reg = isos.filter(d => bleed(d)).length, sx = got.filter(r => r.x).length, ov = got.filter(r => r.o).length;
  const symd = got.filter(r => SYMKEYS.some(k => r.s[k] > 0)).length;
  const ts = got.filter(r => r.t != null), tavg = ts.length ? fmtT(ts.reduce((a, r) => a + r.t, 0) / ts.length) : "—";
  const bands = [...ranges(n, d => bleed(isos[d - 1])).map(([a, b]) => [a, b, "#f19c79", .35]), ...ranges(last, d => isFertile(isos[d - 1])).map(([a, b]) => [a, b, "#cbdfbd", .75])];
  let heat = ""; const cw = (330 - 80) / n;
  SYMS.forEach(([k, , sh], j) => {
    heat += `<text x="0" y="${j * 17 + 12}" font-size="10" font-weight="700" fill="#a44a3f">${sh}</text>`;
    recs.forEach((r, i) => {
      const v = r ? symVal(r, k) : 0;
      heat += v == null ? `<rect x="${80 + i * cw}" y="${j * 17 + 5}" width="${cw - 1.5}" height="7" rx="2" fill="none" stroke="#a44a3f" stroke-opacity=".25" stroke-dasharray="2 2"/>`
        : `<rect x="${80 + i * cw}" y="${j * 17 + 2}" width="${cw - 1.5}" height="13" rx="3" fill="#a44a3f" opacity="${v ? .2 + v * .16 : .06}"><title>${shortDate(isos[i])} : ${v}/5</title></rect>`;
    });
  });
  const untracked = got.some(r => r.u && r.u.length);
  return `
  <div class="stats">
    <div class="stat"><b>${reg}</b><span>jours de règles</span></div>
    <div class="stat"><b>${symd}</b><span>jours avec symptômes</span></div>
    <div class="stat"><b>${sx}</b><span>rapports</span></div>
    <div class="stat"><b class="sm">${tavg}</b><span>temp. moyenne</span></div>
  </div>
  ${ov ? `<p class="disc" style="font-weight:700">Test d'ovulation positif : ${ov} jour${ov > 1 ? "s" : ""}.</p>` : ""}
  <section class="card"><h2>Température</h2>
    ${ts.length < 3 ? `<p class="hint" style="margin:0">Peu de mesures ce mois-ci (${ts.length}).</p>` : ""}
    ${tempChart([{ pts: recs.map((r, i) => ({ x: i + 1, t: r ? r.t : null })), col: "#a44a3f" }], { xmax: n, bands, xlabels: [[1, "1"], [8, "8"], [15, "15"], [22, "22"], [n, String(n)]] })}
    <div class="keys"><span><i style="background:#f19c79"></i>règles</span><span><i style="background:#cbdfbd"></i>fenêtre fertile estimée</span></div>
  </section>
  <section class="card"><h2>Symptômes</h2><svg viewBox="0 0 330 140" style="width:100%" role="img" aria-label="Intensité des symptômes par jour">${heat}</svg>
    ${untracked ? '<p class="disc">Pointillés : symptôme pas encore suivi à cette période.</p>' : ""}</section>
  <section class="card"><h2>Humeurs</h2><svg viewBox="0 0 320 26" style="width:100%">${moodBar(moodCounts(got))}</svg>${moodLegend()}</section>`;
}

function globalView() {
  const { cycles, avg, hasAvg, avgRegExact } = derive();
  if (!cycles.length) return `<p class="empty-msg">La vue globale apparaîtra dès que tu auras noté un premier jour de règles.</p>`;
  const cs = cycles.slice(-6);
  const recsOf = c => Array.from({ length: c.len }, (_, i) => getDay(addDays(c.start, i)));
  const maxL = Math.max(...cs.map(c => c.len), avg);
  const bars = cs.map(c => `<div>Cycle ${c.n}<br><span style="font-size:11px">${shortDate(c.start)}</span></div>
    <div class="bar"><div class="rg" style="width:${c.reg / maxL * 100}%"></div><div class="rest" style="left:${c.reg / maxL * 100}%;width:${(c.len - c.reg) / maxL * 100}%;${c.done ? "" : "background:repeating-linear-gradient(45deg,#cbdfbd 0 6px,#fbfae8 6px 10px)"}"></div>
    <em>${c.done ? c.len + " j" : "en cours · " + c.len + " j"}</em></div>`).join("");
  const series = cs.map((c, k) => ({ col: CYCOL[k % CYCOL.length], pts: recsOf(c).map((r, i) => ({ x: i + 1, t: r ? r.t : null })) }));
  const xmax = Math.max(...cs.map(c => c.len));
  const symRows = SYMS.map(([k, , sh]) => `<tr><td>${sh}</td>${cs.map(c => {
    const rs = recsOf(c).filter(Boolean), tracked = rs.filter(r => symVal(r, k) != null), v = tracked.filter(r => symVal(r, k) > 0).length;
    if (!tracked.length) return `<td>—</td>`;
    const p = v / tracked.length; return `<td>${v ? `<span class="dotv" style="width:${6 + p * 26}px;height:${6 + p * 26}px;opacity:${Math.min(1, .35 + p)}"></span> ` : ""}<span style="font-size:11px">${v} j</span></td>`;
  }).join("")}</tr>`).join("");
  const moodRows = cs.map((c, k) => `<text x="0" y="${k * 34 + 17}" font-size="11" font-weight="800" fill="#a44a3f">C${c.n}</text>${moodBar(moodCounts(recsOf(c).filter(Boolean)), 290, 24, k * 34, 34)}`).join("");
  const allTemps = derive().dates.filter(d => db.days[d].t != null).length;
  return `
  <div class="stats">
    <div class="stat"><b>${hasAvg ? avg : "—"}</b><span>jours / cycle en moyenne</span></div>
    <div class="stat"><b>${avgRegExact ? fmtT(avgRegExact).replace(",0", "") : "—"}</b><span>jours de règles en moy.</span></div>
    <div class="stat"><b>${cycles.length}</b><span>cycles suivis</span></div>
    <div class="stat"><b>${allTemps}</b><span>mesures de temp.</span></div>
  </div>
  <section class="card"><h2>Durée des cycles</h2><div class="cyc">${bars}</div>
    <div class="keys"><span><i style="background:#f19c79"></i>règles</span><span><i style="background:#cbdfbd"></i>reste du cycle</span></div></section>
  <section class="card"><h2>Température par cycle</h2>
    <p class="hint">Les cycles superposés, alignés sur leur 1er jour.</p>
    ${tempChart(series, { xmax, xlabels: [1, 8, 15, 22, 29, 36].filter(d => d <= xmax).map(d => [d, "J" + d]) })}
    <div class="keys">${cs.map((c, k) => `<span><i style="background:${CYCOL[k % CYCOL.length]}"></i>cycle ${c.n}</span>`).join("")}</div></section>
  <section class="card"><h2>Symptômes par cycle</h2>
    <table class="cmp"><tr><th></th>${cs.map(c => `<th>C${c.n}</th>`).join("")}</tr>${symRows}</table>
    <p class="disc">Nombre de jours avec le symptôme. — : pas encore suivi.</p></section>
  <section class="card"><h2>Humeurs par cycle</h2><svg viewBox="0 0 330 ${cs.length * 34}" style="width:100%">${moodRows}</svg>${moodLegend()}</section>`;
}
function renderStats() {
  const months = monthsWithData();
  statKey = picker($("statPick"), [...months.map(k => [k, pickerLabel(k)]), ["global", "Global"]], statKey, k => { statKey = k; renderStats(); });
  $("statBody").innerHTML = statKey === "global" ? globalView() : monthView(statKey);
  $("bExport").textContent = statKey === "global" ? "Exporter tout (CSV)" : `Exporter ${MSHORT[+statKey.slice(5, 7) - 1]} (CSV)`;
  const nb = Object.keys(db.days).length, lb = db.lastBackup;
  $("dataInfo").innerHTML = `${nb} jour${nb > 1 ? "s" : ""} enregistré${nb > 1 ? "s" : ""} sur ce téléphone. Dernière sauvegarde : ${lb ? shortDate(lb.slice(0, 10)) + " " + lb.slice(0, 4) : "jamais"}.<br>Tout reste sur ton iPhone. La sauvegarde est un fichier à ranger dans Fichiers ou iCloud Drive.`;
  $("backupWarn").innerHTML = nb && (!lb || diffDays(lb.slice(0, 10), todayISO()) > 14) ? `<div class="warn">Pense à sauvegarder : si l'appli est supprimée, ses données le sont aussi.</div>` : "";
}

// ======================= CSV : lecture et écriture =======================
function parseCSV(text) {
  text = text.replace(/^﻿/, "");
  const rows = []; let row = [], f = "", q = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (q) { if (ch === '"') { if (text[i + 1] === '"') { f += '"'; i++; } else q = false; } else f += ch; }
    else if (ch === '"') q = true;
    else if (ch === ",") { row.push(f); f = ""; }
    else if (ch === "\n" || ch === "\r") { if (ch === "\r" && text[i + 1] === "\n") i++; row.push(f); rows.push(row); row = []; f = ""; }
    else f += ch;
  }
  if (f !== "" || row.length) { row.push(f); rows.push(row); }
  return rows.filter(r => r.some(c => c.trim() !== ""));
}
const csvCell = v => { v = v == null ? "" : String(v); return /[",\n\r]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v; };

// Transforme une ligne CSV (ancien ou nouveau format) en jour de l'appli
function rowToDay(obj) {
  const r = emptyDay();
  r.x = (obj.sexe || "").trim().toLowerCase() === "oui";
  r.o = (obj.test_ovulation || "").trim().toLowerCase() === "oui";
  const untracked = [];
  for (const k of SYMKEYS) {
    if (!(k in obj)) { untracked.push(k); continue; }
    const v = parseInt(obj[k], 10); if (v > 0) r.s[k] = Math.min(v, 5);
  }
  if (untracked.length) r.u = untracked;
  const b = parseInt(obj.saignement, 10); if (b > 0) r.s.saignement = Math.min(b, 3);
  r.m = (obj.humeurs || "").split(/[;|]/).map(s => s.trim().toLowerCase()).filter(Boolean).map(m => MOOD_ALIASES[m] || m).filter(m => m in MOODS);
  r.m = [...new Set(r.m)];
  const g = (obj.glaire || "").trim().toLowerCase(); r.g = g ? (GLAIRE_ALIASES[g] || g) : null;
  if (r.g && !GLAIRES.some(x => x[0] === r.g)) r.g = null;
  const t = parseFloat((obj.temperature_basale || "").replace(",", ".")); r.t = isFinite(t) && t > 30 && t < 45 ? Math.round(t * 10) / 10 : null;
  r.note = (obj.a_verifier || "").trim();
  return r;
}
function importCSVText(text) {
  const rows = parseCSV(text); if (rows.length < 2) return { added: 0, kept: 0, bad: 0 };
  const head = rows[0].map(h => { h = h.trim().toLowerCase(); return COL_ALIASES[h] || h; });
  if (!head.includes("date")) throw new Error("colonne « date » introuvable");
  let added = 0, kept = 0, bad = 0;
  for (const cells of rows.slice(1)) {
    const obj = {}; head.forEach((h, i) => obj[h] = cells[i] ?? "");
    const d = (obj.date || "").trim();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) { bad++; continue; }
    if (db.days[d] && !isEmpty(db.days[d])) { kept++; continue; }
    const r = rowToDay(obj); if (!isEmpty(r) || r.u) { db.days[d] = r; added++; }
  }
  return { added, kept, bad };
}
function dayToRow(iso, r) {
  const notes = [r.note, ...Object.entries(r.n).map(([k, v]) => `${k === "saignement" ? "saignement" : SYMS.find(s => s[0] === k)[1].toLowerCase()} : ${v}`)].filter(Boolean).join(" ; ");
  return [iso, r.x ? "oui" : "non", ...SYMKEYS.map(k => { const v = symVal(r, k); return v == null ? "" : v; }),
    r.m.join(";"), r.g || "", r.s.saignement || 0, r.t != null ? r.t.toFixed(1) : "", notes, r.o ? "oui" : "non"];
}
function exportCSV(prefix) {
  const ds = Object.keys(db.days).filter(d => !prefix || d.startsWith(prefix)).sort();
  return [CSV_COLS.join(","), ...ds.map(d => dayToRow(d, db.days[d]).map(csvCell).join(","))].join("\n") + "\n";
}

// ======================= Fichiers : partager, importer =======================
async function deliver(name, text, type) {
  const file = new File([text], name, { type });
  if (navigator.canShare && navigator.canShare({ files: [file] })) {
    try { await navigator.share({ files: [file], title: name }); return true; }
    catch (e) { if (e.name === "AbortError") return false; }
  }
  const url = URL.createObjectURL(file), a = document.createElement("a");
  a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000); return true;
}
$("bExport").onclick = async () => {
  const prefix = statKey === "global" ? "" : statKey;
  if (!Object.keys(db.days).some(d => d.startsWith(prefix))) return toast("Rien à exporter pour cette période.");
  const ok = await deliver(prefix ? `donnees_${prefix}.csv` : `donnees_tout_${todayISO()}.csv`, exportCSV(prefix), "text/csv");
  if (ok) toast("Export prêt ✓");
};
$("bBackup").onclick = async () => {
  const stamp = new Date().toISOString();
  const ok = await deliver(`moncycle_sauvegarde_${todayISO()}.json`, JSON.stringify({ app: "moncycle", v: 1, exportedAt: stamp, days: db.days }, null, 1), "application/json");
  if (ok) { db.lastBackup = stamp; save(); renderStats(); toast("Sauvegarde prête ✓ Range-la dans Fichiers ou iCloud Drive."); }
};
$("bRestore").onclick = () => $("fRestore").click();
$("bImport").onclick = () => $("fImport").click();
$("fRestore").onchange = async e => {
  const f = e.target.files[0]; e.target.value = ""; if (!f) return;
  try {
    const data = JSON.parse(await f.text());
    if (!data || data.app !== "moncycle" || typeof data.days !== "object") throw new Error("format");
    const n = Object.keys(data.days).length;
    if (!confirm(`Remplacer toutes les données de l'appli par cette sauvegarde (${n} jours) ? Les données actuelles seront effacées.`)) return;
    db.days = data.days; save(); refreshAll(); toast(`Sauvegarde restaurée : ${n} jours ✓`);
  } catch (err) { toast("Ce fichier n'est pas une sauvegarde de Mon cycle."); }
};
$("fImport").onchange = async e => {
  const files = [...e.target.files]; e.target.value = ""; if (!files.length) return;
  let tot = { added: 0, kept: 0, bad: 0 }, errs = [];
  for (const f of files) {
    try { const r = importCSVText(await f.text()); for (const k in tot) tot[k] += r[k]; }
    catch (err) { errs.push(f.name); }
  }
  save(); refreshAll();
  toast(`${tot.added} jours importés` + (tot.kept ? `, ${tot.kept} déjà saisis gardés` : "") + (tot.bad ? `, ${tot.bad} lignes ignorées` : "") + (errs.length ? `. Illisible : ${errs.join(", ")}` : "") + ".");
};

// ======================= Navigation =======================
let toastTimer;
function toast(msg) { const t = $("toast"); t.textContent = msg; t.classList.add("on"); clearTimeout(toastTimer); toastTimer = setTimeout(() => t.classList.remove("on"), 3500); }
function showTab(id) {
  document.querySelectorAll(".tab").forEach(x => x.classList.toggle("on", x.dataset.s === id));
  document.querySelectorAll(".screen").forEach(s => s.classList.toggle("on", s.id === id));
  if (id === "s-today") renderDay();
  if (id === "s-cal") renderCal();
  if (id === "s-mood") renderMoodScreen();
  if (id === "s-stats") renderStats();
}
document.querySelectorAll(".tab").forEach(t => t.onclick = () => showTab(t.dataset.s));
function refreshAll() { derived = null; const on = document.querySelector(".screen.on").id; showTab(on); }
// Si l'appli reste ouverte après minuit, on revient au bon jour
document.addEventListener("visibilitychange", () => { if (!document.hidden) { derived = null; if (cur > todayISO()) cur = todayISO(); refreshAll(); } });

renderDay();
if ("serviceWorker" in navigator && location.protocol !== "file:") navigator.serviceWorker.register("sw.js").catch(() => {});

// Accès pour les tests automatisés (aucun effet sur l'utilisation)
window.__moncycle = { importCSVText, exportCSV, derive, get db() { return db; }, save, refreshAll };
