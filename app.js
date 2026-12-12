'use strict';
/* Mnemonika — inglizcha so'zlarni kalit so'z usuli (keyword method),
   qaramasdan eslash (retrieval practice) va FSRS oraliqli takrorlash bilan yodlash. */

const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const app = $('#app');
const MIN = 60e3, HOUR = 3600e3, DAY = 86400e3;
const SEC_NEW = 60, SEC_REV = 9;          // bitta yangi so'z ~60 s, bitta takrorlash ~9 s
const BATCH = 5;

/* ---------------- Telegram ---------------- */
const tg = (window.Telegram && window.Telegram.WebApp) || null;
const inTG = !!(tg && tg.initData);
if (inTG) { try { tg.ready(); tg.expand(); } catch (e) {} }
const cloudOK = inTG && tg.CloudStorage && tg.isVersionAtLeast && tg.isVersionAtLeast('6.9');
/* Ruxsat ro'yxati (access.js). Telegram ichida begona foydalanuvchiga qulf ekrani. */
const APP_VER = 9;
function readTgUser() {
  if (!inTG) return null;
  if (tg.initDataUnsafe && tg.initDataUnsafe.user && tg.initDataUnsafe.user.id) return tg.initDataUnsafe.user;
  try { const u = new URLSearchParams(tg.initData).get('user'); return u ? JSON.parse(u) : null; } catch (e) { return null; }
}
const tgUser = readTgUser();
const ALLOWED = (window.ALLOWED_IDS || []).map(Number);
const LOCKED = ALLOWED.length > 0 && inTG && !(tgUser && ALLOWED.includes(Number(tgUser.id)));

function haptic(t) {
  try {
    if (inTG && tg.HapticFeedback) {
      if (t === 'ok') tg.HapticFeedback.notificationOccurred('success');
      else if (t === 'bad') tg.HapticFeedback.notificationOccurred('error');
      else tg.HapticFeedback.impactOccurred('light');
    } else if (t === 'bad' && navigator.vibrate) navigator.vibrate(40);
  } catch (e) {}
}
function openLink(url) { if (inTG) tg.openLink(url); else window.open(url, '_blank', 'noopener'); }
function confirmBox(msg) {
  return new Promise(res => {
    if (inTG && tg.showConfirm && tg.isVersionAtLeast('6.2')) tg.showConfirm(msg, ok => res(!!ok));
    else res(window.confirm(msg));
  });
}
function toast(msg, ms = 2200) {
  const t = document.createElement('div'); t.className = 'toast'; t.textContent = msg;
  document.body.appendChild(t); setTimeout(() => t.remove(), ms);
}
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmtStory = s => esc(s).replace(/\*([^*]+)\*/g, '<b>$1</b>');
const shuffle = a => { a = a.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };

/* ---------------- So'zlar ---------------- */
function parseWords() {
  const lines = (window.WP || []).join('\n').split('\n');
  const out = [], seen = new Set();
  for (const raw of lines) {
    const l = raw.trim();
    if (!l || l.startsWith('#')) continue;
    const p = l.split('|').map(x => x.trim());
    if (p.length < 3) continue;
    let id = p[0].toLowerCase();
    while (seen.has(id)) id += '+';
    seen.add(id);
    out.push({ id, en: p[0], pron: p[1] || '', uz: p[2] || '', kw: p[3] || '', story: p[4] || '', ex: p[5] || '', n: out.length + 1 });
  }
  return out;
}
const PACK = parseWords();
/* Chastota tartibi (words/rank.js, NGSL 1.2 + NGSL-Spoken 1.2). Avval jonli nutqda ko'p uchraydigan so'zlar. */
const WRANK = window.WRANK || {};
const LEMMA = { children: 'child', parents: 'parent', teeth: 'tooth' };
const rankOf = w => { const k = w.en.split('/')[0].trim().toLowerCase(); return WRANK[k] ?? WRANK[LEMMA[k]] ?? 5000; };
const rankLabel = w => { const r = rankOf(w); return r < 1000 ? `jonli nutqdagi eng kerakli 721 so'zdan #${r}` : r < 5000 ? `NGSL #${r - 1000}` : 'NGSL ro\'yxatidan tashqari (mavzu so\'zi)'; };
const PACK_ORDER = PACK.slice().sort((a, b) => rankOf(a) - rankOf(b) || a.n - b.n);
let WMAP = new Map();
function rebuildMap() { WMAP = new Map(); PACK.forEach(w => WMAP.set(w.id, w)); (S.custom || []).forEach(w => WMAP.set(w.id, w)); }
const word = id => WMAP.get(id);
const enMain = w => w.en.split('/')[0].trim();
const kwOf = w => (S.mine[w.id] && S.mine[w.id].kw) || w.kw;
const storyOf = w => (S.mine[w.id] && S.mine[w.id].story) || w.story;
const isFunc = w => !kwOf(w) || kwOf(w) === '—' || kwOf(w) === '-';

/* ---------------- Vaqt ---------------- */
const dayKey = (t = Date.now()) => { const d = new Date(t - 4 * HOUR); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const dayStart = (t = Date.now()) => { const d = new Date(t - 4 * HOUR); d.setHours(0, 0, 0, 0); return d.getTime() + 4 * HOUR; };
const endOfDay = (t = Date.now()) => dayStart(t) + DAY;
const dueInDays = (n, t = Date.now()) => endOfDay(t) + (n - 1) * DAY + 1000;
const dayIndex = () => Math.floor((dayStart() - dayStart(S.startTs)) / DAY) + 1;
function fmtIv(ms) {
  if (ms < HOUR) return Math.max(1, Math.round(ms / MIN)) + ' daq';
  const d = Math.round(ms / DAY);
  if (d < 1) return 'bugun';
  if (d < 31) return d + ' kun';
  if (d < 365) return (d / 30).toFixed(d < 60 ? 1 : 0).replace('.0', '') + ' oy';
  return (d / 365).toFixed(1).replace('.0', '') + ' yil';
}

/* ---------------- Holat (saqlash) ---------------- */
const KEY = 'mnemo_state_v1';
function defaultState() {
  return {
    v: 1, updated: 0, startTs: Date.now(), onboarded: false,
    settings: { budget: 35, maxNew: 25, ramp: true, mode: 'auto', tts: true, autoSpeak: true, rate: 0.9, human: true, voice: '', ygAccent: 'us', ygAuto: false },
    cards: {}, known: {}, custom: [], mine: {}, log: {},
  };
}
function load() {
  try {
    const s = JSON.parse(localStorage.getItem(KEY));
    if (s && s.cards) { const d = defaultState(); return { ...d, ...s, settings: { ...d.settings, ...(s.settings || {}) } }; }
  } catch (e) {}
  return defaultState();
}
let S = load();
rebuildMap();
let cloudTimer = null;
function save() {
  S.updated = Date.now();
  try { localStorage.setItem(KEY, JSON.stringify(S)); } catch (e) { toast('Saqlab bo\'lmadi: xotira to\'lgan bo\'lishi mumkin'); }
  // Bulut hali tekshirilmagan bo'lsa (masalan internetsiz ochilgan), bulutdagi progress ustidan yozmaymiz
  if (cloudOK && cloudChecked) { clearTimeout(cloudTimer); cloudTimer = setTimeout(cloudSave, 2500); }
}
function todayLog() { const k = dayKey(); return S.log[k] || (S.log[k] = { n: 0, r: 0, ok: 0, t: 0, k: 0 }); }

/* Telegram CloudStorage: holatni 4000 belgili bo'laklarga bo'lib saqlaymiz (qurilmalar o'rtasida sinxron) */
function cloudSave() {
  try {
    const str = JSON.stringify(S), parts = [];
    for (let i = 0; i < str.length; i += 4000) parts.push(str.slice(i, i + 4000));
    parts.forEach((p, i) => tg.CloudStorage.setItem('s' + i, p));
    tg.CloudStorage.setItem('meta', JSON.stringify({ n: parts.length, updated: S.updated }));
  } catch (e) {}
}
let cloudChecked = false;
function cloudLoad(attempt = 0) {
  if (!cloudOK) return;
  tg.CloudStorage.getItem('meta', (err, v) => {
    if (err) { if (attempt < 20) setTimeout(() => cloudLoad(attempt + 1), 15000); return; } // internet kelguncha qayta urinamiz
    const markChecked = () => { cloudChecked = true; save(); };
    if (!v) return markChecked();                       // bulut bo'sh: birinchi marta
    let meta; try { meta = JSON.parse(v); } catch (e) { return markChecked(); }
    const localEmpty = !Object.keys(S.cards).length;
    if (!meta.n || (!localEmpty && meta.updated <= (S.updated || 0))) return markChecked();
    const keys = Array.from({ length: meta.n }, (_, i) => 's' + i);
    tg.CloudStorage.getItems(keys, (err2, vals) => {
      if (err2 || !vals) { if (attempt < 20) setTimeout(() => cloudLoad(attempt + 1), 15000); return; }
      try {
        const s = JSON.parse(keys.map(k => vals[k] || '').join(''));
        if (s && s.cards) {
          const d = defaultState();
          S = { ...d, ...s, settings: { ...d.settings, ...(s.settings || {}) } };
          localStorage.setItem(KEY, JSON.stringify(S));
          rebuildMap();
          if (!sess) route(curTab);
          toast('Telegram bulutidan tiklandi ☁️');
        }
      } catch (e) { return; }   // buzuq nusxa: bulutga yozishni ochmaymiz
      cloudChecked = true;
    });
  });
}

/* ---------------- FSRS-5 (ochiq algoritm, standart parametrlar) ---------------- */
const W = [0.40255, 1.18385, 3.173, 15.69105, 7.1949, 0.5345, 1.4604, 0.0046, 1.54575, 0.1192, 1.01925, 1.9395, 0.11, 0.29605, 2.2698, 0.2315, 2.9898, 0.51655, 0.6621];
const DECAY = -0.5, FACTOR = 19 / 81, RET = 0.9;
const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
const Rf = (t, s) => Math.pow(1 + FACTOR * t / s, DECAY);
const ivDays = s => clamp(Math.round(s / FACTOR * (Math.pow(RET, 1 / DECAY) - 1)), 1, 36500);
const D0 = g => clamp(W[4] - Math.exp(W[5] * (g - 1)) + 1, 1, 10);
const S0 = g => Math.max(0.1, W[g - 1]);
function nextD(d, g) { const d1 = d + (-W[6] * (g - 3)) * (10 - d) / 9; return clamp(W[7] * D0(4) + (1 - W[7]) * d1, 1, 10); }
function sRecall(d, s, r, g) { const hard = g === 2 ? W[15] : 1, easy = g === 4 ? W[16] : 1; return s * (1 + Math.exp(W[8]) * (11 - d) * Math.pow(s, -W[9]) * (Math.exp(W[10] * (1 - r)) - 1) * hard * easy); }
function sForget(d, s, r) { return Math.min(s, W[11] * Math.pow(d, -W[12]) * (Math.pow(s + 1, W[13]) - 1) * Math.exp(W[14] * (1 - r))); }
const sShort = (s, g) => s * Math.exp(W[17] * (g - 3 + W[18]));
function fuzz(iv) { if (iv < 3) return iv; const f = Math.max(1, Math.round(iv * 0.05)); return iv + Math.floor(Math.random() * (2 * f + 1)) - f; }

/* card = {s,d,last,reps,lapses,due,c,rl} ; rl=1 — unutilgan, qayta o'rganilmoqda */
function applyRating(c, g, now = Date.now(), noFuzz = false) {
  const elapsed = (now - c.last) / DAY;
  if (elapsed < 0.5) { c.s = sShort(c.s, g); }
  else { const r = Rf(elapsed, c.s); c.s = g === 1 ? sForget(c.d, c.s, r) : sRecall(c.d, c.s, r, g); }
  c.s = Math.max(0.1, c.s);
  c.d = nextD(c.d, g);
  c.last = now; c.reps = (c.reps || 0) + 1;
  if (g === 1) { c.lapses = (c.lapses || 0) + 1; c.rl = 1; c.due = now + 10 * MIN; }
  else {
    let iv = ivDays(c.s);
    if (c.rl) { iv = Math.min(iv, g === 4 ? 3 : 1); c.rl = 0; }
    if (!noFuzz) iv = fuzz(iv);
    c.due = dueInDays(iv, now);
  }
  return c;
}
function previewIv(c, g) { const x = applyRating({ ...c }, g, Date.now(), true); return fmtIv(x.due - Date.now()); }
function newCard(g, days, now = Date.now()) { return { s: S0(g), d: D0(g), last: now, reps: 1, lapses: 0, due: dueInDays(days, now), c: now }; }
function mastery(c) { if (!c) return 0; if (c.s >= 21) return 3; if (c.s >= 4) return 2; return 1; }
/* WaniKani uslubidagi o'sish bosqichlari (barqarorlik kunlarida) */
const STAGES = [
  { n: "Urug'", e: '🌱', min: 0 }, { n: 'Nihol', e: '🌿', min: 4 },
  { n: 'Daraxt', e: '🌳', min: 21 }, { n: 'Ildiz otgan', e: '🏆', min: 90 },
];
function stageOf(c) { let s = STAGES[0]; for (const x of STAGES) if (c && c.s >= x.min) s = x; return s; }
const LEECH = 4; // 4 marta unutilgan so'z — kalitni yangilash kerak

/* ---------------- Reja ---------------- */
function isLearned(id) { return !!S.cards[id + '|r']; }
function nextNewWords(n, exclude = new Set()) {
  const out = [];
  const pool = [...(S.custom || []), ...PACK_ORDER];
  for (const w of pool) {
    if (out.length >= n) break;
    if (isLearned(w.id) || S.known[w.id] || exclude.has(w.id)) continue;
    out.push(w);
  }
  return out;
}
function dueKeys() {
  const eod = endOfDay();
  return Object.keys(S.cards).filter(k => S.cards[k].due <= eod && word(k.slice(0, k.lastIndexOf('|')))).sort((a, b) => S.cards[a].due - S.cards[b].due);
}
function rampMax() { if (!S.settings.ramp) return S.settings.maxNew; const d = dayIndex(); return d <= 7 ? 10 : d <= 14 ? 15 : S.settings.maxNew; }
function todayPlan() {
  const due = dueKeys(), L = todayLog();
  const budget = S.settings.budget * 60, revSec = due.length * SEC_REV;
  const byTime = Math.floor((budget - (L.t || 0) - revSec) / SEC_NEW);
  const cap = Math.min(rampMax(), S.settings.maxNew) - (L.n || 0);
  let newCount = Math.max(0, Math.min(cap, byTime));
  newCount = Math.min(newCount, nextNewWords(newCount).length);
  return { due, newCount, minutes: Math.max(1, Math.round((revSec + newCount * SEC_NEW) / 60)) };
}
function ownMode(w) {
  if (isFunc(w) || String(w.id).startsWith('c:')) return false;
  const m = S.settings.mode;
  if (m === 'own') return true;
  if (m === 'given') return false;
  const d = dayIndex();
  if (d >= 29) return w.n % 2 === 0;
  if (d >= 15) return w.n % 3 === 0;
  return false;
}

/* ---------------- Ovoz ----------------
   1) So'z: haqiqiy inson yozuvi (Free Dictionary API — Wiktionary/Wikimedia yozuvlari, AQSh talaffuzi birinchi)
   2) Gap yoki yozuv topilmasa: qurilmadagi eng tabiiy ovoz (Natural/Neural/Google)
   3) Real nutq: YouGlish (YouTube kliplari) */
const ttsOK = 'speechSynthesis' in window && typeof SpeechSynthesisUtterance !== 'undefined';
let voice = null, voiceList = [];
function voiceScore(v) {
  let s = 0;
  if (/natural|neural|online|premium|enhanced/i.test(v.name)) s += 4;
  if (/google/i.test(v.name)) s += 2;
  if (/aria|jenny|guy|ava|andrew|emma|brian|samantha|michelle/i.test(v.name)) s += 2;
  if (/en[-_]US/i.test(v.lang)) s += 1;
  return s;
}
function pickVoice() {
  if (!ttsOK) return;
  voiceList = speechSynthesis.getVoices().filter(v => /^en/i.test(v.lang)).sort((a, b) => voiceScore(b) - voiceScore(a));
  voice = voiceList.find(v => v.name === S.settings.voice) || voiceList[0] || null;
}
if (ttsOK) { pickVoice(); speechSynthesis.onvoiceschanged = pickVoice; }
function speak(text) {
  if (!ttsOK || !S.settings.tts || !text) return;
  try {
    if (curAudio) curAudio.pause();
    speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(text);
    u.lang = voice ? voice.lang : 'en-US'; if (voice) u.voice = voice; u.rate = S.settings.rate;
    speechSynthesis.speak(u);
  } catch (e) {}
}
const AKEY = 'mnemo_audio_v1';
let AUD = {}; try { AUD = JSON.parse(localStorage.getItem(AKEY)) || {}; } catch (e) {}
let curAudio = null;
async function audioUrl(text) {
  const q = String(text).toLowerCase().trim();
  if (!/^[a-z][a-z'-]*$/.test(q)) return '';            // faqat bitta so'z
  if (q in AUD) return AUD[q];
  try {
    const r = await fetch('https://api.dictionaryapi.dev/api/v2/entries/en/' + encodeURIComponent(q));
    if (!r.ok) { if (r.status === 404) { AUD[q] = ''; localStorage.setItem(AKEY, JSON.stringify(AUD)); } return ''; }
    const urls = [];
    (await r.json()).forEach(e => (e.phonetics || []).forEach(p => p.audio && urls.push(p.audio)));
    const url = urls.find(u => /-us\.mp3$/i.test(u)) || urls.find(u => /-uk\.mp3$/i.test(u)) || urls[0] || '';
    AUD[q] = url; localStorage.setItem(AKEY, JSON.stringify(AUD));
    return url;
  } catch (e) { return ''; }
}
async function sayWord(text) {
  if (!S.settings.tts || !text) return;
  if (S.settings.human) {
    const url = await audioUrl(text);
    if (url) {
      try {
        if (ttsOK) speechSynthesis.cancel();
        if (curAudio) curAudio.pause();
        curAudio = new Audio(url); curAudio.playbackRate = Math.max(0.7, S.settings.rate);
        await curAudio.play();
        return;
      } catch (e) {}
    }
  }
  speak(text);
}
const prefetchAudio = ws => { if (S.settings.human) ws.forEach(w => audioUrl(enMain(w))); };
const canSpeak = () => S.settings.tts && (ttsOK || S.settings.human);
const spBtn = text => canSpeak() ? `<button class="iconbtn" data-word="${esc(text)}" aria-label="Talaffuz">🔊</button>` : '';
const spSent = text => ttsOK && S.settings.tts ? `<button class="iconbtn" data-say="${esc(text)}" aria-label="Gapni eshitish">🔊</button>` : '';
const ygBtn = text => `<button class="btn ghost small" data-yg="${esc(text)}">🎬 YouGlish: real nutqda</button>`;
document.addEventListener('click', e => {
  const b = e.target.closest('[data-say],[data-word],[data-yg]');
  if (!b) return;
  e.preventDefault();
  if (b.dataset.word) sayWord(b.dataset.word);
  else if (b.dataset.say) speak(b.dataset.say);
  else if (b.dataset.yg) openYouglish(b.dataset.yg);
});

/* YouGlish widget (rasmiy JS API: youglish.com/api/doc/js-api). Shaxsiy, notijorat foydalanish; "Powered by YouGlish.com" ko'rinib turadi. */
let ygLoad = null;
function loadYG() {
  if (window.YG && window.YG.Widget) return Promise.resolve();
  if (ygLoad) return ygLoad;
  ygLoad = new Promise((res, rej) => {
    window.onYouglishAPIReady = () => res();
    const s = document.createElement('script');
    s.src = 'https://youglish.com/public/emb/widget.js'; s.async = true; s.charset = 'utf-8';
    s.onerror = () => { ygLoad = null; rej(new Error('load')); };
    document.head.appendChild(s);
    setTimeout(() => { if (!(window.YG && window.YG.Widget)) { ygLoad = null; rej(new Error('timeout')); } }, 15000);
  });
  return ygLoad;
}
const ygPage = (text) => `https://youglish.com/pronounce/${encodeURIComponent(text)}/english/${S.settings.ygAccent === 'all' ? '' : S.settings.ygAccent}`;
async function openYouglish(text) {
  if (curAudio) curAudio.pause();
  if (ttsOK) speechSynthesis.cancel();
  const old = $('.sheet.yg'); if (old) old.remove();
  const el = sheet(`<div class="row between"><b>🎬 "${esc(text)}": real nutqda</b><button class="btn ghost small" id="ygc">Yopish ✕</button></div>
    <div id="ygw" style="margin-top:10px;min-height:220px"><p class="muted small">YouGlish yuklanmoqda…</p></div>
    <div class="row wrap" style="margin-top:10px;gap:8px">
      <button class="btn soft small" id="ygp">◀ Oldingi</button><button class="btn soft small" id="ygr">↻ Qayta</button>
      <button class="btn soft small" id="ygs">🐢 Sekin</button><button class="btn soft small" id="ygn">Keyingi ▶</button></div>
    <p class="small muted" style="margin-bottom:0">Har klipni 2–3 marta eshiting va ovoz chiqarib takrorlang (shadowing). Powered by <a href="#" data-link="https://youglish.com">YouGlish.com</a>, videolar YouTube'dan. <a href="#" id="ygo">Brauzerda ochish</a></p>`);
  el.classList.add('yg');
  const close = () => { try { wdg && wdg.pause(); } catch (e) {} el.remove(); };
  el.onclick = e => { if (e.target === el) close(); };
  $('#ygc', el).onclick = close;
  $('#ygo', el).onclick = e => { e.preventDefault(); openLink(ygPage(text)); };
  $$('[data-link]', el).forEach(a => a.onclick = e => { e.preventDefault(); openLink(a.dataset.link); });
  let wdg = null, slow = false;
  try {
    await loadYG();
    if (!el.isConnected) return;
    $('#ygw', el).innerHTML = '';
    wdg = new YG.Widget('ygw', {
      components: 4 + 8 + 64,   // sarlavha + subtitr + boshqaruv tugmalari
      autoStart: 1, captionSize: 22,
      events: { onFetchDone: ev => { if (ev.totalResult === 0) $('#ygw', el).innerHTML = '<p class="muted">Bu so\'z uchun klip topilmadi.</p>'; } },
    });
    if (S.settings.ygAccent === 'all') wdg.fetch(text, 'english'); else wdg.fetch(text, 'english', S.settings.ygAccent);
    $('#ygp', el).onclick = () => wdg.previous();
    $('#ygn', el).onclick = () => wdg.next();
    $('#ygr', el).onclick = () => wdg.replay();
    $('#ygs', el).onclick = () => { slow = !slow; wdg.setSpeed(slow ? 0.75 : 1); $('#ygs', el).textContent = slow ? '🐇 Oddiy' : '🐢 Sekin'; };
  } catch (e) {
    $('#ygw', el).innerHTML = `<p class="muted">YouGlish yuklanmadi (internet yoki bu oyna cheklovi). <a href="#" id="ygo2">YouGlish'ni brauzerda ochish</a></p>`;
    $('#ygo2', el).onclick = ev => { ev.preventDefault(); openLink(ygPage(text)); };
  }
}

/* ---------------- Yo'naltirish ---------------- */
let curTab = 'home';
let sess = null;
let keyHandler = null;
$$('#tabs button').forEach(b => b.addEventListener('click', () => { haptic(); route(b.dataset.tab); }));
function route(tab) {
  curTab = tab; sess = null; keyHandler = null;
  document.body.classList.remove('in-session');
  $$('#tabs button').forEach(b => b.classList.toggle('on', b.dataset.tab === tab));
  if (inTG && tg.BackButton) tg.BackButton.hide();
  ({ home: renderHome, words: renderWords, science: renderScience, settings: renderSettings })[tab]();
  window.scrollTo(0, 0);
}
document.addEventListener('keydown', e => {
  if (!keyHandler) return;
  if (e.target.matches('input,textarea') && e.key !== 'Enter') return;
  keyHandler(e);
});

/* ---------------- Bosh sahifa ---------------- */
/* Seriya + muzlatish (Duolingo g'oyasi): har 7 faol kunga 1 ta ❄️ (maks. 2), o'tkazib yuborilgan kunni yopadi */
function streakInfo() {
  const active = k => S.log[k] && (S.log[k].n || S.log[k].r);
  const keys = Object.keys(S.log).filter(active).sort();
  if (!keys.length) return { n: 0, f: 0 };
  const today = dayKey();
  const fmt = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  const [y, m, dd] = keys[0].split('-').map(Number);
  const d = new Date(y, m - 1, dd, 12);
  let n = 0, f = 0, run = 0;
  for (let k = fmt(d); k <= today; d.setDate(d.getDate() + 1), k = fmt(d)) {
    if (active(k)) { n++; run++; if (run % 7 === 0 && f < 2) f++; }
    else if (k === today) { /* kun hali tugamagan */ }
    else if (f > 0) f--;
    else { n = 0; run = 0; }
  }
  return { n, f };
}
function retention7() {
  let r = 0, ok = 0;
  for (let i = 0; i < 7; i++) { const L = S.log[dayKey(Date.now() - i * DAY)]; if (L) { r += L.r || 0; ok += L.ok || 0; } }
  return r ? Math.round(ok / r * 100) : null;
}
function renderHome() {
  if (!S.onboarded) return renderOnboarding(0);
  const plan = todayPlan(), L = todayLog();
  const rKeys = Object.keys(S.cards).filter(k => k.endsWith('|r'));
  const learned = rKeys.length;
  const strong = rKeys.filter(k => S.cards[k].s >= 21).length;
  const stCount = STAGES.map(s => rKeys.filter(k => stageOf(S.cards[k]) === s).length);
  const knownN = Object.keys(S.known).length;
  const ret = retention7();
  const d = dayIndex();
  const sk = streakInfo();
  const goal = 450, pct = Math.min(100, Math.round(learned / goal * 100));
  const done = !plan.due.length && !plan.newCount;
  const bars = [];
  for (let i = 6; i >= 0; i--) { const k = dayKey(Date.now() - i * DAY); const x = S.log[k]; bars.push({ n: x ? x.n : 0, lab: k.slice(8) }); }
  const mx = Math.max(5, ...bars.map(b => b.n));
  app.innerHTML = `
    <div class="row between"><div><h1>Mnemonika</h1><div class="muted small">${d}-kun · 🔥 ${sk.n} kunlik seriya${sk.f ? ` · ❄️ ${sk.f}` : ''}</div></div>
    <div class="muted small" style="text-align:right">Bugun<br><b style="color:var(--text)">${Math.round((L.t || 0) / 60)} / ${S.settings.budget} daq</b></div></div>
    <div class="card">
      ${done ? `<h3 style="margin-top:0">Bugungi reja bajarildi ✅</h3>
        <p class="muted">Bugun ${L.n} ta yangi so'z, ${L.r} ta takrorlash. Ertaga takrorlash: <b>${countDueTomorrow()}</b> ta.</p>
        <button class="btn soft" id="more">Yana ${BATCH} ta yangi so'z</button>`
      : `<div class="row between"><h3 style="margin:0">Bugungi mashg'ulot</h3><span class="muted small">~${plan.minutes} daq</span></div>
        <p class="muted" style="margin:8px 0 14px">🔁 Takrorlash: <b style="color:var(--text)">${plan.due.length}</b> &nbsp;·&nbsp; ✨ Yangi so'z: <b style="color:var(--text)">${plan.newCount}</b></p>
        <button class="btn" id="go">Boshlash</button>
        ${plan.due.length ? `<button class="btn ghost small" id="quick" style="width:100%;margin-top:8px">⚡ Vaqtim kam: 5 daqiqa (faqat takrorlash)</button>` : ''}
        ${plan.newCount === 0 && plan.due.length ? `<p class="small muted" style="margin-bottom:0">Bugun vaqt takrorlashga ketadi, bu normal: takrorlash eslab qolishning asosiy qismi.</p>` : ''}`}
    </div>
    ${learned ? `<button class="btn ghost" id="practice" style="margin-bottom:4px">🔁 Hozir takrorlab ko'rish (jadvalga ta'sir qilmaydi)</button>` : ''}
    ${learned ? `<div class="card"><b>O'sish bosqichlari</b>
      <div class="row between" style="margin-top:10px;text-align:center">${STAGES.map((s, i) => `<div class="grow"><div style="font-size:22px">${s.e}</div><b>${stCount[i]}</b><div class="small muted">${s.n}</div></div>`).join('')}</div>
      <div class="small muted" style="margin-top:8px">🌱 &lt;4 kun · 🌿 4–21 · 🌳 21–90 · 🏆 90+ kun eslab qolish kuchi</div></div>` : ''}
    <div class="stats">
      <div class="stat"><b>${learned}</b><span>o'rganilgan so'z</span></div>
      <div class="stat"><b>${strong}</b><span>mustahkam (21+ kun)</span></div>
      <div class="stat"><b>${ret === null ? '—' : ret + '%'}</b><span>7 kunlik eslash</span></div>
      <div class="stat"><b>${knownN}</b><span>oldindan bilganlarim</span></div>
    </div>
    <div class="card">
      <div class="row between"><b>1-oy maqsadi: ${goal} so'z</b><span class="muted small">${pct}%</span></div>
      <div class="bar" style="margin-top:8px"><i style="width:${pct}%"></i></div>
      <div class="chart">${bars.map(b => `<div><i style="height:${Math.round(b.n / mx * 100)}%"></i><small>${b.lab}</small></div>`).join('')}</div>
      <div class="small muted" style="margin-top:6px">Oxirgi 7 kunda o'rganilgan yangi so'zlar</div>
    </div>
    <p class="small muted center">Bir so'zga: <b>tovush → kalit → bitta kadr → qaramasdan eslash</b></p>`;
  // So'zlar tugashi haqida ogohlantirish
  const left = nextNewWords(40).length;
  if (left < 40) {
    app.insertAdjacentHTML('afterbegin', `<div class="card" style="border:1.5px solid var(--easy)"><b>📦 Yangi so'zlar tugayapti: ${left} ta qoldi</b>
      <p class="small muted" style="margin:6px 0 0">Keyingi so'z to'plamini so'rang yoki Lug'at → "+ So'z qo'shish" orqali o'zingiz qo'shing.</p></div>`);
  }
  // Zaxira eslatmasi: 20+ so'z bo'lsa va oxirgi nusxadan 7 kun o'tgan bo'lsa
  if (learned >= 20 && Date.now() - (S.lastBackup || S.startTs) > 7 * DAY) {
    app.insertAdjacentHTML('afterbegin', `<div class="card" style="border:1.5px solid var(--hard)"><b>💾 Zaxira nusxa vaqti keldi</b>
      <p class="small muted" style="margin:6px 0 10px">${learned} ta so'z o'rgandingiz. Brauzer xotirasi tozalansa, nusxasiz progress yo'qoladi${cloudOK ? ' (Telegram bulutida nusxa bor, lekin qo\'shimcha nusxa zarar qilmaydi)' : ''}.</p>
      <button class="btn soft small" id="bk">Sozlamalar → Zaxira nusxa</button></div>`);
    $('#bk').onclick = () => route('settings');
  }
  const go = $('#go'); if (go) go.onclick = () => startSession(0);
  const qk = $('#quick'); if (qk) qk.onclick = () => startSession(0, true);
  const pr = $('#practice'); if (pr) pr.onclick = () => startSession(0, false, true);
  const more = $('#more'); if (more) more.onclick = () => startSession(BATCH);
}
function countDueTomorrow() { const t = endOfDay() + DAY; return Object.values(S.cards).filter(c => c.due <= t).length; }

/* ---------------- Tanishuv ---------------- */
const ONB = [
  { t: 'Assalomu alaykum!', b: `Bu ilova inglizcha so'zlarni <b>ilmiy tekshirilgan 4 ta usul</b> bilan yodlatadi:<br><br>1) <b>Kalit so'z</b>: inglizcha tovushga o'xshash o'zbekcha so'z<br>2) <b>Bitta kadr</b>: kalit va ma'no bitta g'alati sahnada<br>3) <b>Qaramasdan eslash</b>: o'zingizni tekshirish<br>4) <b>Oraliqli takrorlash</b>: unutishdan oldin qaytarish` },
  { t: 'Misol: pillow — yostiq', b: `Inglizcha <b>pillow</b> [PI-lou] → o'zbekcha <b>PALOV</b>ga o'xshaydi.<br><br>Sahna: <i>yostiqni yirtdingiz, ichidan issiq palov to'kilib ketdi.</i><br><br>Endi "pillow"ni eshitsangiz → palov → yorilgan yostiq → <b>yostiq</b>. Kalit faqat boshida kerak, keyin so'z o'zi esda qoladi.` },
  { t: 'Sahnani kuchli qiling', b: `Esda yaxshi qoladigan sahna: <b>katta, harakatli, kulgili, g'alati yoki jirkanch</b>, ichida <b>o'zingiz</b> bor.<br><br>Har so'zga 5 soniya ko'zingizni yumib, sahnani <b>ko'ring</b>. Inglizcha so'zni <b>ovoz chiqarib</b> ayting: bu ham xotirani kuchaytiradi.` },
  { t: 'Kuniga 30–40 daqiqa', b: `Ilova vaqtingizga qarab rejani o'zi tuzadi: avval takrorlash, qolgan vaqtga yangi so'zlar.<br><br>1-hafta: kuniga ~10 so'z (texnikani o'rganasiz), 2-hafta: ~15, keyin ~20. 15-kundan boshlab ba'zi so'zlarga kalitni <b>o'zingiz</b> topasiz: bu mahorat keyin boshqa tillarda ham ishlaydi.<br><br>Takrorlashda halol baho bering: <b>Bilmadim / Qiyin / Esladim / Oson</b>.` },
];
function renderOnboarding(i) {
  const s = ONB[i];
  app.innerHTML = `<div class="card" style="margin-top:24px">
    <div class="muted small">${i + 1} / ${ONB.length}</div><h1 style="margin:8px 0 12px">${s.t}</h1><div>${s.b}</div></div>
    <button class="btn" id="nx">${i < ONB.length - 1 ? 'Keyingi' : 'Boshladik'}</button>
    ${i > 0 ? '<button class="btn ghost" id="bk" style="margin-top:10px">Orqaga</button>' : ''}`;
  $('#nx').onclick = () => { if (i < ONB.length - 1) renderOnboarding(i + 1); else { S.onboarded = true; S.startTs = S.startTs || Date.now(); save(); renderHome(); } };
  const bk = $('#bk'); if (bk) bk.onclick = () => renderOnboarding(i - 1);
}

/* ---------------- Mashg'ulot ---------------- */
function startSession(extraNew, quick = false, practice = false) {
  const plan = todayPlan(), L = todayLog();
  // To'planib qolgan takrorlash vaqt chegarasidan oshmasin (eng kechikkanlari birinchi)
  const maxRev = quick ? 30 : Math.max(20, Math.floor((S.settings.budget * 60 - (L.t || 0)) / SEC_REV));
  // Mashq rejimi: o'rganilgan kartalarni hozir ko'rsatadi, jadvalga ta'sir qilmaydi
  const due = practice
    ? shuffle(Object.keys(S.cards).filter(k => word(k.slice(0, k.lastIndexOf('|'))))).slice(0, 20)
    : plan.due.slice(0, maxRev);
  sess = {
    practice,
    queue: due.map(k => ({ k, nb: 0 })),
    newLeft: quick || practice ? 0 : plan.newCount + extraNew,
    batch: null, undo: null,
    st: { rev: 0, ok: 0, nw: 0, kn: 0 },
    t0: Date.now(), last: Date.now(), totalRev: due.length,
  };
  document.body.classList.add('in-session');
  if (inTG && tg.BackButton) { tg.BackButton.show(); tg.BackButton.onClick(exitSession); }
  nextStep();
}
function tick() {
  const now = Date.now(), L = todayLog();
  L.t = (L.t || 0) + Math.min(90, Math.round((now - sess.last) / 1000));
  sess.last = now;
}
function exitSession() {
  if (inTG && tg.BackButton) { tg.BackButton.offClick(exitSession); tg.BackButton.hide(); }
  if (sess) { tick(); save(); }
  if (ttsOK) speechSynthesis.cancel();
  route('home');
}
function topbar(extra = '') {
  const revLeft = sess.queue.length;
  const totalPlan = sess.totalRev + sess.st.nw + sess.newLeft + (sess.batch ? sess.batch.words.length : 0);
  const doneN = sess.st.rev + sess.st.nw;
  const pct = totalPlan ? Math.min(100, Math.round(doneN / Math.max(totalPlan, 1) * 100)) : 0;
  return `<div class="topbar"><button class="iconbtn" id="x" aria-label="Chiqish">✕</button><div class="bar"><i style="width:${pct}%"></i></div>${sess.undo ? '<button class="iconbtn" id="undo" aria-label="Oxirgi bahoni bekor qilish" title="Oxirgi bahoni bekor qilish">↶</button>' : ''}</div>
    <div class="counts">🔁 ${revLeft} takrorlash &nbsp;·&nbsp; ✨ ${sess.newLeft + (sess.batch ? sess.batch.words.length : 0)} yangi ${extra}</div>`;
}
function bindTop() {
  const x = $('#x'); if (x) x.onclick = exitSession;
  const u = $('#undo'); if (u) u.onclick = undoLast;
}
/* Anki g'oyasi: oxirgi bahoni bekor qilish */
function undoLast() {
  const u = sess && sess.undo; if (!u) return;
  S.cards[u.key] = JSON.parse(u.card);
  S.log[u.day] = JSON.parse(u.log);
  sess.queue = JSON.parse(u.q);
  sess.st = u.st;
  sess.undo = null;
  save(); haptic();
  renderReview(u.key);
}

function nextStep() {
  keyHandler = null;
  if (sess.batch) return batchStep();
  const now = Date.now();
  const idx = sess.queue.findIndex(q => q.nb <= now);
  if (idx === -1 && sess.queue.length && sess.newLeft > 0) return startBatch();
  if (sess.queue.length) { const [it] = sess.queue.splice(idx === -1 ? 0 : idx, 1); return renderReview(it.k); }
  if (sess.newLeft > 0) return startBatch();
  finishSession();
}
function startBatch() {
  const ws = nextNewWords(Math.min(BATCH, sess.newLeft));
  if (!ws.length) { sess.newLeft = 0; return nextStep(); }
  sess.newLeft -= ws.length;
  sess.undo = null;
  sess.batch = { words: ws.map(w => w.id), i: 0, stage: 'learn', res: {}, q: [] };
  ws.forEach(w => sess.batch.res[w.id] = { a: 0, b: 0, h: 0 });
  prefetchAudio(ws);
  batchStep();
}
function batchStep() {
  const b = sess.batch;
  if (!b.words.length) { sess.batch = null; return nextStep(); }
  if (b.stage === 'learn') { if (b.i < b.words.length) return renderLearn(); b.stage = 'quizA'; b.q = shuffle(b.words); }
  if (b.stage === 'quizA') { if (b.q.length) return renderQuizA(); b.stage = 'quizB'; b.q = shuffle(b.words); }
  if (b.stage === 'quizB') { if (b.q.length) return renderQuizB(); }
  // jadvalga qo'yish
  const now = Date.now();
  for (const id of b.words) {
    const r = b.res[id];
    const gR = r.a ? (r.a > 1 ? 1 : 2) : 3;
    const gP = r.b ? (r.b > 1 ? 1 : 2) : (r.h ? 2 : 3);
    S.cards[id + '|r'] = newCard(gR, 1, now);
    S.cards[id + '|p'] = newCard(gP, 2, now);
  }
  todayLog().n += b.words.length;
  sess.st.nw += b.words.length;
  sess.batch = null;
  tick(); save();
  nextStep();
}

/* --- yangi so'zni o'rganish --- */
function renderLearn() {
  const b = sess.batch, w = word(b.words[b.i]);
  const own = ownMode(w);
  const func = isFunc(w);
  const [exEn, exUz] = (w.ex || '').split(' — ');
  app.innerHTML = topbar() + `
    <div class="card">
      <div class="row between"><span class="tag">Yangi so'z ${b.i + 1}/${b.words.length}</span>
        <button class="btn ghost small" id="know">Bilaman ✓</button></div>
      <div class="row" style="margin-top:12px"><div class="grow"><div class="word">${esc(w.en)}</div>${w.pron ? `<div class="pron">[${esc(w.pron)}]</div>` : ''}</div>${spBtn(enMain(w))}</div>
      <div class="meaning">${esc(w.uz)}</div>
      <div style="margin-top:8px">${ygBtn(enMain(w))}</div>
      <div id="kwbox">${own ? ownBox(w) : givenBox(w, func)}</div>
      ${w.ex ? `<div class="ex"><div class="t">${esc(exEn)}${exUz ? `<i>${esc(exUz)}</i>` : ''}</div>${spSent(exEn)}</div>` : ''}
      <div id="tim"></div>
    </div>
    <div id="act"></div>`;
  bindTop();
  if (S.settings.autoSpeak) setTimeout(() => sayWord(enMain(w)), 250);
  if (S.settings.ygAuto) setTimeout(() => { if (sess && sess.batch && $('#know')) openYouglish(enMain(w)); }, 1800);
  $('#know').onclick = () => knowCheck(w);
  if (own) bindOwn(w); else startTimer(w, func ? 3 : 5);
}
function givenBox(w, func) {
  if (func) return `<div class="kw"><div class="lab">Yordamchi so'z</div><p>${fmtStory(storyOf(w) || 'Bu so\'zga kalit kerak emas: misol orqali eslab qoling.')}</p></div>`;
  return `<div class="kw"><div class="lab">🔑 Kalit so'z</div><div class="key">${esc(kwOf(w))}</div><p>${fmtStory(storyOf(w))}</p>
    <div class="small muted" style="margin-top:8px">Ko'zni yuming: sahnani <b>harakatda</b> ko'ring, <b>ovozini</b> eshiting, <b>his qiling</b> (og'riq, kulgi, qo'rquv). So'zni ovoz chiqarib ayting.</div>
    <a href="#" class="small" id="mykw">✏️ O'z kalitimni yozaman</a></div>`;
}
function ownBox(w) {
  return `<div class="kw"><div class="lab">🧠 Kalitni o'zingiz toping</div>
    <ol class="small" style="margin:4px 0 10px;padding-left:18px"><li>So'zni eshiting va ovoz chiqarib ayting.</li><li>Tovushiga o'xshash o'zbekcha so'z toping (to'liq qofiya shart emas).</li><li>Kalit va ma'noni <b>bitta kadrda</b> uchrashtiring.</li></ol>
    <input class="field" id="okw" placeholder="Kalit so'z (masalan: palov)" autocomplete="off">
    <textarea class="field" id="ost" style="margin-top:8px" placeholder="Kalit ma'noga TO'QNASHSIN: harakat → oqibat → his. Masalan: tuxum tushib, boshingizda sindi!"></textarea>
    <button class="btn soft" id="cmp" style="margin-top:10px">Taklif bilan solishtirish</button>
    <div id="sugg"></div></div>`;
}
function bindOwn(w) {
  const mk = $('#cmp');
  mk.onclick = () => {
    $('#sugg').innerHTML = `<div style="margin-top:12px;border-top:1px solid var(--line);padding-top:10px"><div class="lab small muted">TAKLIF</div><div class="key">${esc(w.kw)}</div><p>${fmtStory(w.story)}</p>
      <div class="row"><button class="btn small" id="keepMine">O'zimnikini saqlayman</button><button class="btn ghost small" id="takeSug">Taklifni olaman</button></div></div>`;
    $('#keepMine').onclick = () => {
      const k = $('#okw').value.trim(), st = $('#ost').value.trim();
      if (!k) { toast('Avval kalit so\'zni yozing'); return; }
      S.mine[w.id] = { kw: k, story: st || k }; save(); startTimer(w, 3, true);
    };
    $('#takeSug').onclick = () => { delete S.mine[w.id]; save(); startTimer(w, 4, true); };
    mk.remove();
  };
}
function startTimer(w, secs, ownDone) {
  const mykw = $('#mykw');
  if (mykw) mykw.onclick = (e) => {
    e.preventDefault();
    $('#kwbox').innerHTML = `<div class="kw"><div class="lab">✏️ Sizning kalitingiz</div>
      <input class="field" id="okw" value="${esc(kwOf(w))}"><textarea class="field" id="ost" style="margin-top:8px">${esc(storyOf(w))}</textarea>
      <button class="btn soft" id="svk" style="margin-top:8px">Saqlash</button></div>`;
    $('#svk').onclick = () => { const k = $('#okw').value.trim(); if (!k) return; S.mine[w.id] = { kw: k, story: $('#ost').value.trim() || k }; save(); $('#kwbox').innerHTML = givenBox(w, false); toast('Saqlandi'); startTimer(w, 0); };
  };
  const act = $('#act');
  act.innerHTML = `<button class="btn" id="nxt" ${secs ? 'disabled' : ''}>${secs ? 'Tasavvur qiling…' : 'Tasavvur qildim →'}</button>`;
  $('#tim').innerHTML = secs ? '<div class="timer"><i></i></div>' : '';
  const bar = $('#tim .timer i');
  if (bar) { requestAnimationFrame(() => { bar.style.transitionDuration = secs + 's'; bar.style.width = '100%'; }); }
  const btn = $('#nxt');
  const enable = () => { btn.disabled = false; btn.textContent = 'Tasavvur qildim →'; };
  if (secs) setTimeout(enable, secs * 1000);
  btn.onclick = () => { if (btn.disabled) return; haptic(); tick(); sess.batch.i++; batchStep(); };
  keyHandler = e => { if ((e.key === 'Enter' || e.key === ' ') && !btn.disabled && !e.target.matches('input,textarea')) { e.preventDefault(); btn.click(); } };
}
function distractors(w, field, n = 3) {
  const pool = shuffle([...PACK, ...(S.custom || [])].filter(x => x.id !== w.id && x[field] !== w[field]));
  const out = []; const seen = new Set([w[field]]);
  for (const x of pool) { if (out.length >= n) break; if (!seen.has(x[field])) { seen.add(x[field]); out.push(x[field]); } }
  return out;
}
function knowCheck(w) {
  const opts = shuffle([w.uz, ...distractors(w, 'uz')]);
  $('#kwbox').innerHTML = `<div class="kw"><div class="lab">Tekshiramiz: ma'nosi qaysi?</div><div class="opts" id="kopts">${opts.map(o => `<button class="opt" data-o="${esc(o)}">${esc(o)}</button>`).join('')}</div></div>`;
  $('.meaning').style.visibility = 'hidden';
  $('#act').innerHTML = ''; $('#tim').innerHTML = '';
  $$('#kopts .opt').forEach(btn => btn.onclick = () => {
    const ok = btn.dataset.o === w.uz;
    btn.classList.add(ok ? 'ok' : 'bad');
    if (!ok) $$('#kopts .opt').find(x => x.dataset.o === w.uz).classList.add('ok');
    haptic(ok ? 'ok' : 'bad');
    setTimeout(() => {
      if (ok) {
        const now = Date.now();
        S.known[w.id] = 1;
        const r = newCard(3, 1, now); r.s = 20; r.d = 3; r.due = dueInDays(7 + Math.floor(Math.random() * 7), now);
        const p = newCard(3, 1, now); p.s = 6; p.d = 4; p.due = dueInDays(2 + Math.floor(Math.random() * 3), now);
        S.cards[w.id + '|r'] = r; S.cards[w.id + '|p'] = p;
        todayLog().k++; sess.st.kn++;
        const b = sess.batch;
        b.words.splice(b.i, 1); delete b.res[w.id];
        const rep = nextNewWords(1, new Set(b.words))[0];
        if (rep) { b.words.push(rep.id); b.res[rep.id] = { a: 0, b: 0, h: 0 }; }
        tick(); save(); toast('Zo\'r! Bu so\'z keyinroq bir tekshiriladi.');
        batchStep();
      } else { toast('Unda o\'rganamiz 🙂'); renderLearn(); }
    }, ok ? 600 : 1200);
  });
}

/* --- tezkor test A: inglizcha → o'zbekcha (variantlar) --- */
function renderQuizA() {
  const b = sess.batch, id = b.q[0], w = word(id);
  const opts = shuffle([w.uz, ...distractors(w, 'uz')]);
  app.innerHTML = topbar() + `
    <div class="card"><span class="tag">Tekshiruv 1: ma'nosini toping</span>
      <div class="front" style="min-height:130px"><div class="word">${esc(w.en)}</div>${spBtn(enMain(w))}</div>
      <div class="opts">${opts.map((o, i) => `<button class="opt" data-o="${esc(o)}"><span class="muted small">${i + 1}</span>&nbsp; ${esc(o)}</button>`).join('')}</div>
      <div id="fb"></div></div>`;
  bindTop();
  if (S.settings.autoSpeak) setTimeout(() => sayWord(enMain(w)), 200);
  let answered = false;
  const choose = btn => {
    if (answered) return; answered = true;
    const ok = btn.dataset.o === w.uz;
    btn.classList.add(ok ? 'ok' : 'bad');
    haptic(ok ? 'ok' : 'bad');
    b.q.shift();
    if (ok) { tick(); setTimeout(batchStep, 650); return; }
    b.res[id].a++; b.q.push(id);
    $$('.opt').find(x => x.dataset.o === w.uz).classList.add('ok');
    $('#fb').innerHTML = isFunc(w) ? '' : `<div class="kw"><div class="lab">Eslang</div><div class="key">${esc(kwOf(w))}</div><p>${fmtStory(storyOf(w))}</p></div>`;
    $('#fb').insertAdjacentHTML('beforeend', '<button class="btn" id="cont" style="margin-top:12px">Davom</button>');
    $('#cont').onclick = () => { tick(); batchStep(); };
    keyHandler = e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); $('#cont').click(); } };
  };
  $$('.opt').forEach(btn => btn.onclick = () => choose(btn));
  keyHandler = e => { const n = +e.key; if (n >= 1 && n <= 4) { const btn = $$('.opt')[n - 1]; if (btn) choose(btn); } };
}

/* --- tezkor test B: o'zbekcha → inglizcha (yozib/aytib) --- */
function normEn(s) { return String(s).toLowerCase().replace(/[’`]/g, "'").replace(/[.,!?;:"()]/g, '').replace(/^(to|a|an|the)\s+/, '').replace(/\s+/g, ' ').trim(); }
function lev(a, b) { const m = a.length, n = b.length; const d = Array.from({ length: m + 1 }, (_, i) => [i]); for (let j = 1; j <= n; j++) d[0][j] = j; for (let i = 1; i <= m; i++) for (let j = 1; j <= n; j++) d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)); return d[m][n]; }
function checkEn(input, w) {
  const x = normEn(input); if (!x) return 'empty';
  const alts = w.en.split('/').map(normEn);
  if (alts.includes(x)) return 'ok';
  if (alts.some(a => a.length >= 5 && lev(a, x) <= 1)) return 'close';
  return 'bad';
}
function renderQuizB() {
  const b = sess.batch, id = b.q[0], w = word(id);
  app.innerHTML = topbar() + `
    <div class="card"><span class="tag">Tekshiruv 2: inglizchasini eslang</span>
      <div class="front" style="min-height:110px"><div class="meaning" style="margin:0">${esc(w.uz)}</div><div class="small muted" style="margin-top:6px">Avval ovoz chiqarib ayting, keyin yozing</div></div>
      <input class="field answer" id="ans" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="inglizcha…">
      <div id="hint"></div><div id="fb"></div>
      <div class="row" style="margin-top:12px" id="btns">
        ${isFunc(w) ? '' : '<button class="btn ghost small" id="hb">💡 Kalit</button>'}
        <button class="btn ghost small" id="idk">Bilmayman</button>
        <button class="btn small grow" id="chk">Tekshirish</button></div></div>`;
  bindTop();
  const inp = $('#ans'); setTimeout(() => inp.focus(), 50);
  const hb = $('#hb');
  if (hb) hb.onclick = () => { b.res[id].h = 1; $('#hint').innerHTML = `<div class="kw"><div class="key">${esc(kwOf(w))}</div><p>${fmtStory(storyOf(w))}</p></div>`; hb.remove(); inp.focus(); };
  let done = false;
  const finish = (verdict) => {
    if (done) return; done = true;
    b.q.shift();
    const ok = verdict === 'ok' || verdict === 'close';
    if (!ok) { b.res[id].b++; b.q.push(id); }
    haptic(ok ? 'ok' : 'bad');
    sayWord(enMain(w));
    $('#btns').remove(); inp.disabled = true;
    $('#fb').innerHTML = `<div class="verdict ${ok ? 'ok' : 'bad'} center">${verdict === 'ok' ? '✓ To\'g\'ri!' : verdict === 'close' ? '✓ Deyarli, imloga qarang:' : '✗ To\'g\'ri javob:'}</div>
      <div class="center"><div class="word" style="font-size:32px">${esc(w.en)}</div>${w.pron ? `<div class="pron">[${esc(w.pron)}]</div>` : ''}</div>
      ${ok ? '' : `<p class="small muted center">Ovoz chiqarib 2 marta ayting: <b>${esc(enMain(w))}</b></p>`}
      <button class="btn" id="cont" style="margin-top:12px">Davom</button>`;
    const cont = $('#cont');
    let gone = false;
    cont.onclick = () => { if (gone) return; gone = true; tick(); batchStep(); };
    keyHandler = e => { if (e.key === 'Enter') { e.preventDefault(); cont.click(); } };
    if (verdict === 'ok') setTimeout(() => { if (cont.isConnected) cont.click(); }, 1100);
  };
  $('#chk').onclick = () => { const v = checkEn(inp.value, w); if (v === 'empty') { inp.focus(); return; } finish(v); };
  $('#idk').onclick = () => finish('bad');
  keyHandler = e => { if (e.key === 'Enter') { e.preventDefault(); $('#chk').click(); } };
}

/* --- takrorlash kartasi --- */
function renderReview(key) {
  const c = S.cards[key], id = key.slice(0, key.lastIndexOf('|')), dir = key.slice(-1), w = word(id);
  if (!c || !w) return nextStep();
  const [exEn, exUz] = (w.ex || '').split(' — ');
  // Lingvist/Clozemaster g'oyasi: mustahkam so'zni gap ichida (bo'sh joy) tekshirish
  const reW = exEn ? new RegExp('\\b' + enMain(w).replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\b', 'i') : null;
  const cloze = dir === 'p' && c.s >= 7 && reW && reW.test(exEn);
  const inputHtml = `<input class="field answer" id="ans" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="inglizcha… (ixtiyoriy)">`;
  const front = dir === 'r'
    ? `<div class="front"><div class="word">${esc(w.en)}</div>${w.pron ? `<div class="pron">[${esc(w.pron)}]</div>` : ''}<div style="margin-top:10px">${spBtn(enMain(w))}</div></div>`
    : cloze
      ? `<div class="front" style="min-height:130px"><div class="meaning" style="margin:0;font-size:21px">${esc(exEn).replace(reW, '<b style="color:var(--accent)">______</b>')}</div>
         ${exUz ? `<div class="small muted" style="margin-top:6px">${esc(exUz)}</div>` : ''}<div class="small muted" style="margin-top:4px">(${esc(w.uz)})</div></div>${inputHtml}`
      : `<div class="front" style="min-height:120px"><div class="meaning" style="margin:0">${esc(w.uz)}</div><div class="small muted" style="margin-top:6px">Inglizchasini ovoz chiqarib ayting (yozish ixtiyoriy)</div></div>${inputHtml}`;
  app.innerHTML = topbar() + `
    <div class="card"><span class="tag">${dir === 'r' ? 'Takrorlash: ma\'nosi?' : cloze ? 'Gapni to\'ldiring' : 'Takrorlash: inglizchasi?'}</span>${c.rl ? ' <span class="tag warn">qayta</span>' : ''}${sess.practice ? ' <span class="tag warn">mashq: jadvalga ta\'sir qilmaydi</span>' : ''} <span class="small muted">${stageOf(c).e}</span>
      ${front}<div id="back"></div></div>
    <div id="act"><button class="btn" id="show">Javobni ko'rsatish</button></div>`;
  bindTop();
  if (dir === 'r' && S.settings.autoSpeak) setTimeout(() => sayWord(enMain(w)), 200);
  const inp = $('#ans'); if (inp) setTimeout(() => inp.focus(), 50);
  const reveal = () => {
    let verdictHtml = '', suggest = 0;
    if (inp) {
      inp.disabled = true;
      const v = inp.value.trim() ? checkEn(inp.value, w) : null;
      if (v === 'ok') verdictHtml = '<div class="verdict ok center">✓ To\'g\'ri yozdingiz</div>';
      else if (v === 'close') verdictHtml = '<div class="verdict ok center">✓ Deyarli to\'g\'ri, imloga qarang</div>';
      else if (v === 'bad') { verdictHtml = '<div class="verdict bad center">✗ Boshqacha yozilgan</div>'; suggest = 1; }
      sayWord(enMain(w));
    }
    $('#back').innerHTML = `<div style="border-top:1px solid var(--line);margin-top:14px;padding-top:14px">${verdictHtml}
      ${dir === 'p' ? `<div class="row"><div class="grow"><div class="word" style="font-size:32px">${esc(w.en)}</div>${w.pron ? `<div class="pron">[${esc(w.pron)}]</div>` : ''}</div>${spBtn(enMain(w))}</div>` : `<div class="meaning">${esc(w.uz)}</div>`}
      ${isFunc(w) ? '' : (c.lapses >= LEECH
        ? `<div class="kw" style="border:1.5px solid var(--again)"><div class="lab">🩸 Qiyin so'z: ${c.lapses} marta unutildi</div>
           <p class="small" style="margin:0 0 8px">Bu kalit ishlamayapti. Yangisini toping: kattaroq, g'alatiroq, ichida o'zingiz bo'lgan sahna.</p>
           <input class="field" id="lk" value="${esc(kwOf(w))}"><textarea class="field" id="ls" style="margin-top:6px">${esc(storyOf(w))}</textarea>
           <button class="btn soft small" id="lsv" style="margin-top:6px">Yangi kalitni saqlash</button></div>`
        : `<div class="kw"><div class="lab">🔑 ${esc(kwOf(w))}</div><p style="margin:0">${fmtStory(storyOf(w))}</p></div>`)}
      ${w.ex ? `<div class="ex"><div class="t">${esc(exEn)}${exUz ? `<i>${esc(exUz)}</i>` : ''}</div>${spSent(exEn)}</div>` : ''}
      <div style="margin-top:10px">${ygBtn(enMain(w))}</div></div>`;
    const lsv = $('#lsv');
    if (lsv) lsv.onclick = () => { const k = $('#lk').value.trim(); if (!k) return; S.mine[w.id] = { kw: k, story: $('#ls').value.trim() || k }; save(); toast('Yangi kalit saqlandi'); lsv.remove(); };
    const labels = ['Bilmadim', 'Qiyin', 'Esladim', 'Oson'];
    $('#act').innerHTML = `<div class="rates">${[1, 2, 3, 4].map(g => `<button class="rate g${g} ${suggest && g === 1 ? 'suggest' : ''}" data-g="${g}">${labels[g - 1]}<small>${previewIv(c, g)}</small></button>`).join('')}</div>
      <p class="small muted center" style="margin:8px 0 0">Halol baholang: algoritm shunga qarab keyingi kunni tanlaydi.</p>`;
    $$('.rate').forEach(btn => btn.onclick = () => rate(key, +btn.dataset.g));
    keyHandler = e => { const n = +e.key; if (n >= 1 && n <= 4) rate(key, n); };
  };
  $('#show').onclick = reveal;
  keyHandler = e => { if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); reveal(); } };
}
function rate(key, g) {
  const c = S.cards[key]; if (!c) return nextStep();
  if (sess.practice) {               // mashq: hech narsa saqlanmaydi
    sess.st.rev++; if (g >= 2) sess.st.ok++;
    if (g === 1) sess.queue.splice(Math.min(sess.queue.length, 3), 0, { k: key, nb: 0 });
    haptic(g === 1 ? 'bad' : 'light');
    return nextStep();
  }
  const wasRelearn = !!c.rl;
  const L = todayLog();
  sess.undo = { key, card: JSON.stringify(c), day: dayKey(), log: JSON.stringify(L), q: JSON.stringify(sess.queue), st: { ...sess.st } };
  applyRating(c, g);
  if (!wasRelearn) { L.r++; if (g >= 2) L.ok++; sess.st.rev++; if (g >= 2) sess.st.ok++; }
  if (g === 1) { sess.queue.splice(Math.min(sess.queue.length, 4), 0, { k: key, nb: Date.now() + 60e3 }); }
  haptic(g === 1 ? 'bad' : 'light');
  tick(); save();
  nextStep();
}
function finishSession() {
  tick(); save();
  const st = sess.st, mins = Math.max(1, Math.round((Date.now() - sess.t0) / 60000));
  const acc = st.rev ? Math.round(st.ok / st.rev * 100) : null;
  document.body.classList.remove('in-session');
  if (inTG && tg.BackButton) { tg.BackButton.offClick(exitSession); tg.BackButton.hide(); }
  keyHandler = null;
  const msg = acc === null ? 'Birinchi qadamlar eng muhimi.' : acc >= 85 ? 'Ajoyib natija: xotira mustahkamlanmoqda.' : acc >= 70 ? 'Yaxshi. Qiyin so\'zlarning sahnasini kuchaytiring.' : 'Unutish normal holat: bu so\'zlar tezroq qaytadi.';
  app.innerHTML = `<div class="card center" style="margin-top:24px"><div style="font-size:48px">🎉</div><h1>Mashg'ulot tugadi</h1>
    <p class="muted">${msg}</p>
    <div class="stats" style="text-align:left">
      <div class="stat"><b>${st.nw}</b><span>yangi so'z</span></div>
      <div class="stat"><b>${st.rev}</b><span>takrorlash</span></div>
      <div class="stat"><b>${acc === null ? '—' : acc + '%'}</b><span>to'g'ri eslash</span></div>
      <div class="stat"><b>${mins} daq</b><span>sarflandi</span></div>
    </div>
    ${st.kn ? `<p class="small muted">${st.kn} ta so'zni oldindan bilar ekansiz 👍</p>` : ''}
    <p class="small muted">Ertaga takrorlash: <b>${countDueTomorrow()}</b> ta</p></div>
    <button class="btn" id="home">Bosh sahifa</button>
    <button class="btn ghost" id="more" style="margin-top:10px">Yana ${BATCH} ta yangi so'z</button>`;
  sess = null;
  $('#home').onclick = () => route('home');
  $('#more').onclick = () => startSession(BATCH);
}

/* ---------------- Lug'at ---------------- */
let wFilter = 'learned', wQuery = '';
function renderWords() {
  const learned = PACK.concat(S.custom || []).filter(w => isLearned(w.id) && !S.known[w.id]);
  const queue = nextNewWords(100000);
  const known = PACK.concat(S.custom || []).filter(w => S.known[w.id]);
  const custom = S.custom || [];
  const lists = { learned, queue, known, custom };
  const q = wQuery.toLowerCase();
  let items = lists[wFilter].filter(w => !q || w.en.toLowerCase().includes(q) || w.uz.toLowerCase().includes(q));
  if (wFilter === 'learned') items.sort((a, b) => S.cards[b.id + '|r'].c - S.cards[a.id + '|r'].c);
  const shown = items.slice(0, 300);
  app.innerHTML = `<div class="row between"><h1>Lug'at</h1><button class="btn small" id="add">+ So'z qo'shish</button></div>
    <div style="margin:10px 0">
      ${[['learned', `O'rganilgan (${learned.length})`], ['queue', `Navbatda (${queue.length})`], ['known', `Bilganlarim (${known.length})`], ['custom', `Mening so'zlarim (${custom.length})`]]
        .map(([k, l]) => `<span class="chip ${wFilter === k ? 'on' : ''}" data-f="${k}">${l}</span>`).join('')}</div>
    <input class="field" id="q" placeholder="Qidirish (inglizcha yoki o'zbekcha)" value="${esc(wQuery)}">
    <div class="card list" style="padding:4px 12px">${shown.length ? shown.map(w => {
      const c = S.cards[w.id + '|r'];
      return `<div class="it" data-id="${esc(w.id)}"><span class="dot m${mastery(c)}"></span><div class="grow"><b>${esc(w.en)}</b> — ${esc(w.uz)}<div class="small muted">${isFunc(w) ? '' : '🔑 ' + esc(kwOf(w))}</div></div>${c ? `<span class="small muted">${fmtIv(Math.max(0, c.due - Date.now()))}</span>` : ''}</div>`;
    }).join('') : '<p class="muted center">Hozircha bo\'sh</p>'}</div>
    ${items.length > 300 ? `<p class="small muted center">Birinchi 300 tasi ko'rsatildi, qidiruvdan foydalaning</p>` : ''}
    <div class="row" style="margin-top:6px"><span class="small muted grow">🟠 yangi · 🟢 o'rganilmoqda · 🔵 mustahkam</span>
    ${wFilter === 'learned' && learned.length ? '<button class="btn ghost small" id="pr">🖨 Chop etish</button>' : ''}</div>`;
  $$('.chip').forEach(ch => ch.onclick = () => { wFilter = ch.dataset.f; renderWords(); });
  const qi = $('#q');
  qi.oninput = () => { wQuery = qi.value; const pos = qi.selectionStart; renderWords(); const n = $('#q'); n.focus(); n.setSelectionRange(pos, pos); };
  $$('.it').forEach(it => it.onclick = () => wordSheet(it.dataset.id));
  $('#add').onclick = addWordSheet;
  const pr = $('#pr'); if (pr) pr.onclick = () => printList(learned);
}
function sheet(html) {
  const el = document.createElement('div'); el.className = 'sheet';
  el.innerHTML = `<div class="in">${html}</div>`;
  el.onclick = e => { if (e.target === el) el.remove(); };
  document.body.appendChild(el);
  return el;
}
function wordSheet(id) {
  const w = word(id); if (!w) return;
  const cr = S.cards[id + '|r'], cp = S.cards[id + '|p'];
  const [exEn, exUz] = (w.ex || '').split(' — ');
  const el = sheet(`
    <div class="row"><div class="grow"><div class="word" style="font-size:32px">${esc(w.en)}</div>${w.pron ? `<div class="pron">[${esc(w.pron)}]</div>` : ''}</div>${spBtn(enMain(w))}</div>
    <div class="meaning">${esc(w.uz)}</div>
    ${String(id).startsWith('c:') ? '' : `<div class="small muted" style="margin-top:4px">📊 ${rankLabel(w)}</div>`}
    <div style="margin-top:8px">${ygBtn(enMain(w))}</div>
    ${isFunc(w) ? `<div class="kw"><p style="margin:0">${fmtStory(storyOf(w))}</p></div>` : `<div class="kw"><div class="lab">🔑 Kalit</div><div class="key">${esc(kwOf(w))}</div><p>${fmtStory(storyOf(w))}</p>${S.mine[id] ? '<div class="small muted">(sizning kalitingiz)</div>' : ''}</div>`}
    ${w.ex ? `<div class="ex"><div class="t">${esc(exEn)}${exUz ? `<i>${esc(exUz)}</i>` : ''}</div>${spSent(exEn)}</div>` : ''}
    ${cr ? `<table class="t" style="margin-top:14px"><tr><th></th><th>Inglizcha→o'zbekcha</th><th>O'zbekcha→inglizcha</th></tr>
      <tr><td>Keyingi</td><td>${fmtIv(Math.max(0, cr.due - Date.now()))}</td><td>${cp ? fmtIv(Math.max(0, cp.due - Date.now())) : '—'}</td></tr>
      <tr><td>Barqarorlik</td><td>${cr.s.toFixed(1)} kun</td><td>${cp ? cp.s.toFixed(1) + ' kun' : '—'}</td></tr>
      <tr><td>Unutilgan</td><td>${cr.lapses || 0} marta</td><td>${cp ? (cp.lapses || 0) + ' marta' : '—'}</td></tr></table>` : ''}
    <div id="ed"></div>
    <div class="row wrap" style="margin-top:14px">
      ${isFunc(w) ? '' : '<button class="btn soft small" id="ek">✏️ Kalitni o\'zgartirish</button>'}
      ${cr ? '<button class="btn ghost small" id="rs">↺ Qayta o\'rganish</button>' : '<button class="btn ghost small" id="kn">Bilaman deb belgilash</button>'}
      ${String(id).startsWith('c:') ? '<button class="btn ghost small" id="del" style="color:var(--again)">O\'chirish</button>' : ''}
      <button class="btn small" id="cl">Yopish</button></div>`);
  $('#cl', el).onclick = () => el.remove();
  const ek = $('#ek', el);
  if (ek) ek.onclick = () => {
    $('#ed', el).innerHTML = `<label class="set">Kalit so'z</label><input class="field" id="k1" value="${esc(kwOf(w))}">
      <label class="set">Sahna</label><textarea class="field" id="k2">${esc(storyOf(w))}</textarea>
      <div class="row" style="margin-top:8px"><button class="btn small" id="k3">Saqlash</button>${S.mine[id] ? '<button class="btn ghost small" id="k4">Asl taklifga qaytarish</button>' : ''}</div>`;
    $('#k3', el).onclick = () => { const k = $('#k1', el).value.trim(); if (!k) return; S.mine[id] = { kw: k, story: $('#k2', el).value.trim() || k }; save(); el.remove(); toast('Saqlandi'); route('words'); };
    const k4 = $('#k4', el); if (k4) k4.onclick = () => { delete S.mine[id]; save(); el.remove(); route('words'); };
  };
  const rs = $('#rs', el);
  if (rs) rs.onclick = async () => { if (!(await confirmBox(`"${w.en}" qayta o'rganish navbatiga qo'yilsinmi?`))) return; delete S.cards[id + '|r']; delete S.cards[id + '|p']; delete S.known[id]; save(); el.remove(); route('words'); };
  const kn = $('#kn', el);
  if (kn) kn.onclick = () => { const now = Date.now(); S.known[id] = 1; const r = newCard(3, 10, now); r.s = 20; const p = newCard(3, 3, now); p.s = 6; S.cards[id + '|r'] = r; S.cards[id + '|p'] = p; save(); el.remove(); toast('Belgilandi: keyinroq bir tekshiriladi'); route('words'); };
  const del = $('#del', el);
  if (del) del.onclick = async () => { if (!(await confirmBox(`"${w.en}" butunlay o'chirilsinmi?`))) return; S.custom = S.custom.filter(x => x.id !== id); delete S.cards[id + '|r']; delete S.cards[id + '|p']; delete S.mine[id]; save(); rebuildMap(); el.remove(); route('words'); };
}
function addWordSheet() {
  const el = sheet(`<h2 style="margin-top:0">Yangi so'z qo'shish</h2>
    <p class="small muted">Video yoki kitobda uchragan so'z. Kalitni o'zingiz topasiz: bu boshqa tillar uchun eng kerakli mashq.</p>
    <label class="set">Inglizcha *</label><input class="field" id="a1" autocapitalize="off" placeholder="masalan: kettle">
    <label class="set">Ma'nosi (o'zbekcha) *</label><input class="field" id="a2" placeholder="choynak">
    <label class="set">Talaffuzi</label><input class="field" id="a3" placeholder="KE-təl">
    <label class="set">Kalit so'z</label><input class="field" id="a4" placeholder="katta">
    <label class="set">Sahna: harakat → oqibat → his</label><textarea class="field" id="a5" placeholder="KATTA choynak qaynab, qopqog'i otilib peshonangizga urildi!"></textarea>
    <label class="set">Misol gap</label><input class="field" id="a6" placeholder="The kettle is hot. — Choynak issiq.">
    <div class="row" style="margin-top:14px"><button class="btn" id="ok">Qo'shish</button><button class="btn ghost" id="no">Bekor</button></div>`);
  $('#no', el).onclick = () => el.remove();
  $('#ok', el).onclick = () => {
    const en = $('#a1', el).value.trim(), uz = $('#a2', el).value.trim();
    if (!en || !uz) { toast('Inglizcha so\'z va ma\'nosi kerak'); return; }
    if ([...WMAP.values()].some(x => normEn(x.en) === normEn(en))) { toast('Bu so\'z allaqachon bor'); return; }
    const kw = $('#a4', el).value.trim();
    S.custom.unshift({ id: 'c:' + Date.now(), en, uz, pron: $('#a3', el).value.trim(), kw: kw || '—', story: $('#a5', el).value.trim() || (kw ? kw : 'Misol orqali eslab qoling.'), ex: $('#a6', el).value.trim(), n: 0 });
    rebuildMap(); save(); el.remove(); toast('Qo\'shildi: keyingi mashg\'ulotda birinchi chiqadi'); wFilter = 'custom'; route('words');
  };
}
function printList(list) {
  $('#print').innerHTML = `<h2>Mnemonika: o'rganilgan so'zlar (${list.length})</h2><table><tr><th>#</th><th>English</th><th>Talaffuz</th><th>O'zbekcha</th><th>Kalit / sahna</th></tr>
    ${list.map((w, i) => `<tr><td>${i + 1}</td><td><b>${esc(w.en)}</b></td><td>${esc(w.pron)}</td><td>${esc(w.uz)}</td><td>${isFunc(w) ? '' : `<b>${esc(kwOf(w))}</b>: `}${fmtStory(storyOf(w))}</td></tr>`).join('')}</table>`;
  window.print();
}

/* ---------------- Ilm ---------------- */
const SRC = {
  atk: 'https://escholarship.org/uc/item/5gb7g0zc',
  wang: 'https://stars.library.ucf.edu/facultybib1990/601',
  dun: 'https://www.aft.org/ae/fall2013/dunlosky',
  karp: 'https://www.brucehayes.org/Teaching/papers/2008_Roediger_Karpicke_Science.pdf',
  miy: 'https://link.springer.com/10.3758/s13421-019-00936-2',
  dres: 'https://pmc.ncbi.nlm.nih.gov/articles/PMC5439266',
  bah: 'https://digitalcommons.fiu.edu/psychology_fac/50',
  nation: 'https://www.wgtn.ac.nz/__data/assets/pdf_file/0018/1626120/2006-How-large-a-vocab.pdf',
  schmitt: 'https://www.lextutor.ca/cover/papers/schmitt_cobb_etal_2015.pdf',
  fsrs: 'https://docs.ankiweb.net/faqs/what-spaced-repetition-algorithm',
  bench: 'https://expertium.github.io/Benchmark.html',
  ngsl: 'https://www.newgeneralservicelist.com/new-general-service-list',
};
const L_ = (k, t) => `<a href="#" data-link="${SRC[k]}">${t}</a>`;
function renderScience() {
  const learned = Object.keys(S.cards).filter(k => k.endsWith('|r')).length;
  app.innerHTML = `<h1>Nega bu usul ishlaydi</h1>
  <div class="card sci">
    <h3 style="margin-top:0">Tizim 4 ta tekshirilgan usuldan iborat</h3>
    <ol>
      <li><b>Kalit so'z usuli</b> <span class="tag">kuchli dalil</span><br>Stenford, 1975: 120 ta ruscha so'z. Kalit so'z ishlatgan guruh <b>72%</b>, oddiy yodlagan guruh <b>46%</b> esladi. ${L_('atk', 'Atkinson & Raugh')}</li>
      <li><b>Qaramasdan eslash</b> (o'zini tekshirish) <span class="tag">eng kuchli dalil</span><br>40 ta suahilicha so'z: takroriy tekshirilganlar 1 haftadan keyin <b>~80%</b> esladi, faqat qayta o'qiganlar ancha kam. ${L_('karp', 'Karpicke & Roediger, Science 2008')}</li>
      <li><b>Oraliqli takrorlash</b> <span class="tag">eng kuchli dalil</span><br>Yuzlab tajribalarda tasdiqlangan. 9 yillik tadqiqotda uzoq oraliqlar bilan takrorlangan xorijiy so'zlar yillab saqlangan. ${L_('bah', 'Bahrick 1993')}. Ilova <b>FSRS</b> algoritmidan foydalanadi (Anki'da ham bor), u millionlab takrorlash tarixida sinalgan. ${L_('fsrs', 'Anki hujjati')} · ${L_('bench', 'benchmark')}</li>
      <li><b>Ovoz chiqarib aytish va ikki tomonlama tekshirish</b><br>Ovoz chiqarib aytilgan so'z jim o'qilgandan yaxshiroq esda qoladi. O'zbekcha→inglizcha eslash gapirish uchun kerak.</li>
    </ol>
    <h3>Halol ogohlantirish ⚠️</h3>
    <p>Kalit so'z <b>yolg'iz o'zi</b> yetarli emas. Tadqiqotlarda kalit bilan yodlangan so'zlar vaqt o'tishi bilan <b>tezroq unutilgan</b> ${L_('wang', '(Wang, Thomas & Ouellette 1992)')}. Shuning uchun katta sharhda kalit usuli "past foydali" deb baholangan, test va oraliqli takrorlash esa "yuqori foydali" ${L_('dun', '(Dunlosky va boshq. 2013)')}.</p>
    <p><b>Yechim</b>: kalit so'zni darhol tekshiruv va oraliqli takrorlash bilan birga ishlatish. Kalit orqali eslash oddiy eslashdan samaraliroq chiqqan; 1 haftalik testda kalit + eslash kombinatsiyasi yolg'iz kalitdan yaxshiroq bo'lgan (natijalar aralash). ${L_('miy', 'Miyatsu & McDaniel 2019')}. Bu ilova aynan shu kombinatsiya.</p>
    <h3>Mnemonika mahorat sifatida o'rgatiladi</h3>
    <p>Mnemonikani oldin bilmagan odamlar 6 hafta (40 × 30 daqiqa) xotira saroyi usulini mashq qilgach, so'z eslash sezilarli oshgan va miya tarmoqlari xotira chempionlarinikiga o'xshab qolgan. ${L_('dres', 'Dresler va boshq., Neuron 2017')}. Mahorat <b>haqiqiy material ustida</b> o'sadi, shuning uchun "6 oy faqat mnemonika" emas, birinchi kundan haqiqiy so'zlar.</p>
  </div>
  <div class="card sci">
    <h3 style="margin-top:0">1-oyda nima kutiladi (kuniga 30–40 daqiqa)</h3>
    <table class="t"><tr><th>Davr</th><th>Yangi so'z/kun</th><th>His</th></tr>
      <tr><td>1-hafta</td><td>~10</td><td>Sekin: bir so'zga 1–1.5 daq, kalit topish qiyin. Bu normal.</td></tr>
      <tr><td>2-hafta</td><td>~15</td><td>Kalitlar tezroq keladi, takrorlash ko'payadi.</td></tr>
      <tr><td>3–4-hafta</td><td>~15–20</td><td>Ba'zi kalitlarni o'zingiz topasiz. Takrorlash vaqtning yarmini oladi.</td></tr></table>
    <p><b>30 kun oxirida</b>: ~400–500 yangi so'z (+ oldindan bilgan 100–200 ta). Inglizcha→o'zbekcha eslash ~85–90%, o'zbekcha→inglizcha biroz pastroq.</p>
    <p>Hozir sizda: <b>${learned}</b> so'z.</p>
    <h3>Nega kuniga 30–50 emas?</h3>
    <p>Har bir yangi so'z keyingi oyda ~7 marta takrorlanadi (2 yo'nalish × 3–4 marta). Kuniga <b>20</b> yangi so'z → bir oydan keyin kuniga ~140 takrorlash (~20 daq) + yangilarga ~20 daq = <b>~40 daq</b>.<br>
    Kuniga <b>50</b> so'z → ~350 takrorlash + yangilar = <b>~1.5–2 soat</b>. 30–40 daqiqada barqaror 50 ta bo'lmaydi; buni hisob ko'rsatadi, iroda emas.</p>
    <p>Lekin <b>6 oyda ~3000 so'z</b> real. 2000–3000 so'z oilasi oddiy og'zaki nutqning ~95% ini qamraydi (tushunish uchun minimal chegara) ${L_('schmitt', '(Schmitt va boshq. 2015)')}; to'liq erkin tushunish uchun 6–9 ming kerak ${L_('nation', '(Nation 2006)')}.</p>
    <h3>"Kuniga 1000 so'z" haqida</h3>
    <p>Bunday da'vo uchun ilmiy maqola topilmadi. Musobaqa rekordlari (masalan, 5 daqiqada 57 so'z) <b>darhol</b> eslash, uzoq muddatli xotira emas. Kuniga 1000 yangi so'zning o'zi bir oydan keyin kuniga ~7000 takrorlash degani (~17 soat). Mnemonika kodlashni tezlashtiradi, lekin takrorlash vaqtini yo'q qilmaydi.</p>
  </div>
  <div class="card sci">
    <h3 style="margin-top:0">Turdiyevning 7 qadami va ilova</h3>
    <ol>
      <li>Ma'noni aniqlash → so'z kartasi, misol gap</li>
      <li>Tovushga ilgak → 🔑 kalit so'z</li>
      <li>Kuchli obraz → sahna + 5 soniya tasavvur</li>
      <li>Qaramasdan eslash → Tekshiruv 1 va takrorlash</li>
      <li>Ikki tomonlama → Tekshiruv 2 (o'zbekcha→inglizcha)</li>
      <li>Oraliqli takrorlash → FSRS (qat'iy 1-3-7-14-30 jadval o'rniga har so'zga alohida)</li>
      <li>Gapda ishlatish → misol gaplar, 🔊 eshitish, o'z so'zlaringiz</li>
    </ol>
    <p class="small muted">Bu 7 qadam ilmga mos. Oshirib aytilgan joylari raqamlarda: "6–7 takrorlash = 10–15 yil" va "kuniga 1000+ so'z" tadqiqotlarda tasdiqlanmagan.</p>
  </div>
  <div class="card sci">
    <h3 style="margin-top:0">Kuchli sahna formulasi</h3>
    <p>Har bir sahna 4 qoidaga qurilgan:</p>
    <p>1) <b>Kalit va ma'no to'qnashadi</b>: ular yonma-yon turmaydi, biri ikkinchisiga ta'sir qiladi. Bir-biriga ta'sir qilayotgan tasvirlar alohida tasvirlarga qaraganda ancha yaxshi eslanadi (Bower, 1970).<br>
    2) <b>Harakat → oqibat</b>: nimadir sodir bo'ladi va natija beradi (tuxum tushadi → sinadi).<br>
    3) <b>His-tuyg'u</b>: og'riq, kulgi, qo'rquv, hid, ovoz. Hayajon xotirani mustahkamlaydi (McGaugh, 2004), kulgili narsa yaxshiroq eslanadi (Schmidt, 1994).<br>
    4) <b>Siz sahnaning ichidasiz</b>: o'zingizga bog'langan narsa yaxshiroq eslanadi (Symons va Johnson, 1997).</p>
    <p class="small muted">Halol cheklov: g'alati yoki kulgili sahna faqat oddiylari orasida ajralib tursa foyda beradi (McDaniel va Einstein, 1986). Asosiy kuchni baribir qaramasdan eslash va takrorlash beradi. O'z sahnangiz kuchliroq tuyulsa, "✏️ O'z kalitimni yozaman" orqali almashtiring.</p>
  </div>
  <div class="card sci">
    <h3 style="margin-top:0">So'zlar qaysi tartibda va nega</h3>
    <p>Yangi so'zlar <b>chastota</b> bo'yicha beriladi: avval tayyorlanmagan jonli nutqning ~90% ini qamraydigan 721 so'z (<b>NGSL-Spoken 1.2</b>), keyin oddiy matnlarning ~92% ini qamraydigan 2809 so'z (<b>NGSL 1.2</b>, 2023). Har so'z oynasida uning o'rni ko'rsatilgan.</p>
    <p class="small muted">Manba: Browne, C., Culligan, B., Phillips, J. <i>The New General Service List</i> va <i>NGSL-Spoken</i>, ${L_('ngsl', 'newgeneralservicelist.com')}, CC BY-SA 4.0. Tarjimalar, talaffuz yozuvlari va kalit so'zlar shu ilova uchun yozilgan.</p>
  </div>
  <div class="card sci">
    <h3 style="margin-top:0">Mashhur ilovalardan nima olindi</h3>
    <ul>
      <li><b>Anki</b>: FSRS algoritmi, halol 4 baholi tizim, oxirgi bahoni bekor qilish ↶.</li>
      <li><b>WaniKani</b> (mnemonikaga qurilgan eng mashhur ilova): 5 talik dars → darhol test, o'sish bosqichlari 🌱🌿🌳🏆, ko'p unutilgan "zuluk" so'zlarga kalitni yangilash taklifi.</li>
      <li><b>Duolingo</b>: kunlik seriya 🔥, muzlatish ❄️ (har 7 kunga 1 ta, o'tkazib yuborilgan kunni yopadi), band kunlar uchun 5 daqiqalik mashg'ulot.</li>
      <li><b>Lingvist / Clozemaster</b>: mustahkam so'zlar gap ichida bo'sh joy bilan tekshiriladi (kontekst uzoq eslashga yordam beradi).</li>
      <li><b>Memrise</b>: o'zingiz yaratgan kalitlar ("mem") asosiy kalit o'rniga ishlatiladi.</li>
      <li><b>Quizlet</b>: osondan qiyinga: avval variant tanlash, keyin o'zi yozish.</li>
      <li><b>YouGlish</b>: har so'z yonidagi 🎬 tugmasi shu so'z ishlatilgan YouTube kliplarini ilova ichida ochadi (qo'lda qidirish shart emas).</li>
      <li><b>Talaffuz</b>: so'zlar lug'atdagi haqiqiy odam yozuvi bilan (Wiktionary yozuvlari, AQSh), yozuv topilmasa qurilmadagi eng tabiiy ovoz bilan.</li>
    </ul>
    <p class="small muted">Ataylab olinmaganlar: XP, ligalar, yurakchalar. Ular ilovada ko'proq vaqt o'tkazishga undaydi, so'zni ko'proq eslab qolishga emas.</p>
  </div>`;
  $$('[data-link]').forEach(a => a.onclick = e => { e.preventDefault(); openLink(a.dataset.link); });
}

/* ---------------- Sozlamalar ---------------- */
function renderSettings() {
  const st = S.settings;
  const est = n => Math.round(n * (SEC_NEW + 7 * SEC_REV) / 60);
  app.innerHTML = `<h1>Sozlamalar</h1>
  <div class="card">
    <label class="set" style="margin-top:0">Kunlik vaqt: <span id="bv">${st.budget}</span> daqiqa</label>
    <input type="range" id="budget" min="10" max="120" step="5" value="${st.budget}">
    <label class="set">Kuniga maksimum yangi so'z: <span id="nv">${st.maxNew}</span></label>
    <input type="range" id="maxNew" min="5" max="50" step="1" value="${st.maxNew}">
    <p class="small muted" id="est">1 oydan keyin bu taxminan kuniga <b>${est(st.maxNew)} daqiqa</b> talab qiladi (yangi + takrorlash). Ilova baribir vaqt chegarangizdan oshirmaydi.</p>
    <div class="switch"><span>Birinchi 2 hafta sekin boshlash (10 → 15)</span><input type="checkbox" id="ramp" ${st.ramp ? 'checked' : ''}></div>
    <label class="set">Kalit so'z rejimi</label>
    <select class="field" id="mode">
      <option value="auto" ${st.mode === 'auto' ? 'selected' : ''}>Avto: 2 hafta tayyor, keyin asta-sekin o'zim (tavsiya)</option>
      <option value="given" ${st.mode === 'given' ? 'selected' : ''}>Doim tayyor kalit</option>
      <option value="own" ${st.mode === 'own' ? 'selected' : ''}>Doim o'zim topaman</option>
    </select>
  </div>
  <div class="card">
    <h3 style="margin-top:0">Talaffuz</h3>
    <div class="switch"><span>Talaffuzni eshittirish</span><input type="checkbox" id="tts" ${st.tts ? 'checked' : ''}></div>
    <div class="switch"><span>Yangi so'z va takrorlashda avtomatik</span><input type="checkbox" id="auto" ${st.autoSpeak ? 'checked' : ''}></div>
    <div class="switch"><span>So'zni <b>haqiqiy odam ovozi</b>da (lug'at yozuvi, AQSh)</span><input type="checkbox" id="human" ${st.human ? 'checked' : ''}></div>
    <label class="set">Tezlik: <span id="rv">${st.rate}</span></label><input type="range" id="rate" min="0.6" max="1.2" step="0.05" value="${st.rate}">
    ${ttsOK && voiceList.length ? `<label class="set">Gaplar uchun ovoz (yuqoridagilar eng tabiiy)</label>
      <select class="field" id="voice">${voiceList.map(v => `<option value="${esc(v.name)}" ${voice && v.name === voice.name ? 'selected' : ''}>${voiceScore(v) >= 4 ? '⭐ ' : ''}${esc(v.name)} (${esc(v.lang)})</option>`).join('')}</select>`
      : `<p class="small muted">Bu oynada brauzer ovozlari yo'q: so'zlar lug'atdagi odam ovozida, gaplar esa ovozsiz. Gaplarni eshitish uchun ilovani Chrome yoki Edge'da oching.</p>`}
    <div class="row wrap" style="margin-top:10px"><button class="btn soft small" id="testw">🔊 So'z: "beautiful"</button>${ttsOK ? '<button class="btn soft small" id="test">🔊 Gap</button>' : ''}</div>
    <p class="small muted">Eng tabiiy ovozlar: kompyuterda Microsoft Edge'dagi "Natural" ovozlar, telefonda Google ovozlari.</p>
    <h3>YouGlish (real nutqda)</h3>
    <label class="set" style="margin-top:4px">Aksent</label>
    <select class="field" id="ygAccent">
      <option value="us" ${st.ygAccent === 'us' ? 'selected' : ''}>Amerika (US)</option>
      <option value="uk" ${st.ygAccent === 'uk' ? 'selected' : ''}>Britaniya (UK)</option>
      <option value="all" ${st.ygAccent === 'all' ? 'selected' : ''}>Hammasi</option>
    </select>
    <div class="switch"><span>Har yangi so'zda YouGlish'ni avtomatik ochish</span><input type="checkbox" id="ygAuto" ${st.ygAuto ? 'checked' : ''}></div>
    <p class="small muted">O'chiq bo'lsa, har so'z yonidagi 🎬 tugmasi bilan ochiladi. Avtomatik rejim internetni ko'proq sarflaydi.</p>
  </div>
  <div class="card">
    <h3 style="margin-top:0">Zaxira nusxa</h3>
    <p class="small muted">Ma'lumotlar shu qurilmada saqlanadi${cloudOK ? ' va Telegram bulutiga avtomatik sinxronlanadi ☁️' : ''}. Boshqa qurilmaga o'tkazish yoki zaxira uchun:</p>
    <div class="row wrap"><button class="btn soft small" id="exf">⬇️ Faylga saqlash</button><button class="btn soft small" id="exc">📋 Matn sifatida nusxalash</button></div>
    <div class="row wrap" style="margin-top:8px"><button class="btn ghost small" id="imf">⬆️ Fayldan tiklash</button><button class="btn ghost small" id="imt">📥 Matndan tiklash</button></div>
    <input type="file" id="file" accept=".json,application/json" style="display:none">
  </div>
  <div class="card">
    <h3 style="margin-top:0">Ma'lumot</h3>
    <p class="small">Telegram ID: ${tgUser ? `<b id="tgid">${esc(tgUser.id)}</b> <button class="btn soft small" id="cpid" style="display:inline-block;width:auto;padding:4px 10px">📋 Nusxalash</button>` : `<span class="muted">${inTG ? 'Telegram bermadi — botdagi menyu tugmasi orqali oching' : 'faqat Telegram ichida ko\'rinadi'}</span>`}</p>
    <p class="small muted">Versiya: ${APP_VER}</p>
    <p class="small muted">So'z to'plami: ${PACK.length} ta eng ko'p ishlatiladigan so'z. Boshlangan sana: ${new Date(S.startTs).toLocaleDateString()}.<br>Klaviatura: Space = javob, 1–4 = baho, Enter = tekshirish.</p>
    <button class="btn ghost small" id="intro">Kirish qo'llanmasini qayta ko'rish</button>
    <button class="btn danger small" id="reset" style="margin-left:6px">Hammasini o'chirish</button>
  </div>`;
  const bind = (id, fn) => { const el = $('#' + id); if (el) el.oninput = el.onchange = () => { fn(el); save(); }; };
  bind('budget', el => { st.budget = +el.value; $('#bv').textContent = el.value; });
  bind('maxNew', el => { st.maxNew = +el.value; $('#nv').textContent = el.value; $('#est').innerHTML = `1 oydan keyin bu taxminan kuniga <b>${est(st.maxNew)} daqiqa</b> talab qiladi (yangi + takrorlash). Ilova baribir vaqt chegarangizdan oshirmaydi.`; });
  bind('ramp', el => st.ramp = el.checked);
  bind('mode', el => st.mode = el.value);
  bind('tts', el => st.tts = el.checked);
  bind('auto', el => st.autoSpeak = el.checked);
  bind('rate', el => { st.rate = +el.value; $('#rv').textContent = el.value; });
  bind('human', el => st.human = el.checked);
  bind('voice', el => { st.voice = el.value; pickVoice(); });
  bind('ygAccent', el => st.ygAccent = el.value);
  bind('ygAuto', el => st.ygAuto = el.checked);
  const test = $('#test'); if (test) test.onclick = () => speak('Hello! Remember: practice makes perfect.');
  $('#testw').onclick = () => sayWord('beautiful');
  if ($('#cpid')) $('#cpid').onclick = async () => {
    const t = String(tgUser.id);
    try { await navigator.clipboard.writeText(t); } catch (e) { const ta = document.createElement('textarea'); ta.value = t; document.body.appendChild(ta); ta.select(); document.execCommand('copy'); ta.remove(); }
    toast('ID nusxalandi');
  };
  $('#exf').onclick = () => {
    S.lastBackup = Date.now(); save();
    const blob = new Blob([JSON.stringify(S)], { type: 'application/json' });
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = `mnemonika-${dayKey()}.json`; document.body.appendChild(a); a.click(); a.remove();
  };
  $('#exc').onclick = async () => {
    S.lastBackup = Date.now(); save();
    const txt = JSON.stringify(S);
    try { await navigator.clipboard.writeText(txt); toast('Nusxalandi: Telegram "Saved Messages"ga joylab qo\'ying'); }
    catch (e) { const ta = document.createElement('textarea'); ta.value = txt; document.body.appendChild(ta); ta.select(); document.execCommand('copy'); ta.remove(); toast('Nusxalandi'); }
  };
  $('#imf').onclick = () => $('#file').click();
  $('#file').onchange = async e => { const f = e.target.files[0]; if (!f) return; importState(await f.text()); };
  $('#imt').onclick = () => {
    const el = sheet(`<h3 style="margin-top:0">Matndan tiklash</h3><textarea class="field" id="it" style="min-height:160px" placeholder="Nusxalangan matnni shu yerga joylang"></textarea>
      <div class="row" style="margin-top:10px"><button class="btn" id="go">Tiklash</button><button class="btn ghost" id="no">Bekor</button></div>`);
    $('#no', el).onclick = () => el.remove();
    $('#go', el).onclick = () => { importState($('#it', el).value); el.remove(); };
  };
  $('#intro').onclick = () => { S.onboarded = false; save(); route('home'); };
  $('#reset').onclick = async () => {
    if (!(await confirmBox('Barcha progress o\'chiriladi. Avval zaxira nusxa olganmisiz?'))) return;
    if (!(await confirmBox('Rostdan ham hammasini o\'chiraymi? Buni qaytarib bo\'lmaydi.'))) return;
    S = defaultState(); save(); rebuildMap(); route('home');
  };
}
async function importState(txt) {
  try {
    const s = JSON.parse(txt);
    if (!s || !s.cards || !s.settings) throw 0;
    const n = Object.keys(s.cards).filter(k => k.endsWith('|r')).length;
    if (!(await confirmBox(`Nusxada ${n} ta so'z bor. Hozirgi ma'lumot almashtirilsinmi?`))) return;
    const d = defaultState();
    S = { ...d, ...s, settings: { ...d.settings, ...s.settings } };
    save(); rebuildMap(); toast('Tiklandi ✓'); route('home');
  } catch (e) { toast('Noto\'g\'ri fayl yoki matn'); }
}

/* ---------------- Ishga tushirish ---------------- */
if (LOCKED) {
  $('#tabs').style.display = 'none';
  app.innerHTML = `<div class="card center" style="margin-top:40px"><div style="font-size:48px">🔒</div><h1>Shaxsiy ilova</h1>
    <p class="muted">Bu ilova faqat taklif qilingan foydalanuvchilar uchun. Kirish uchun egasiga quyidagi ID'ni yuboring:</p>
    <p style="font-size:22px;font-weight:700">${esc(tgUser ? tgUser.id : '—')}</p></div>`;
  throw new Error('locked');
}
route('home');
cloudLoad();
// Brauzerdan saytning xotirasini o'zicha tozalamaslikni so'raymiz (Chrome/Edge/Firefox)
if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(() => {});
