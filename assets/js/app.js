// Rihla Malaysia: page rendering, the scroll story, and the lead form.
import { createWorld } from './world.js?v=20261209b';

const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const store = {
  get(k, s = localStorage) { try { return JSON.parse(s.getItem(k)); } catch (_) { return null; } },
  set(k, v, s = localStorage) { try { s.setItem(k, JSON.stringify(v)); } catch (_) { /* storage off: fine */ } },
  del(k, s = localStorage) { try { s.removeItem(k); } catch (_) { /* ignore */ } }
};
const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
const isMobile = () => window.matchMedia('(max-width: 860px)').matches;

/* ---------------- Content: defaults + the Google Sheet ---------------- */
const DEF = window.RIHLA_DEFAULTS;
const API = (window.RIHLA_CONFIG && window.RIHLA_CONFIG.SHEET_API_URL || '').trim();
let C = structuredClone(DEF);

function mergeConfig(remote) {
  if (!remote || typeof remote !== 'object') return;
  const next = structuredClone(DEF);
  if (remote.settings) Object.entries(remote.settings).forEach(([k, v]) => {
    if (v === '' || v == null) return;
    // Links coming from the sheet must be https; anything else (javascript:, data:) is dropped.
    if (/_url$/.test(k) && !/^https:\/\//i.test(String(v))) return;
    next.settings[k] = String(v);
  });
  const safeImg = (x) => x && /^(https:\/\/|assets\/img\/)[^\s"'<>()]+$/.test(String(x.src || ''));
  ['gallery', 'accepted', 'testimonials'].forEach((key) => { if (Array.isArray(remote[key])) remote[key] = remote[key].filter(safeImg); });
  const locked = new Set(DEF.lockedTexts || []);
  if (remote.texts) Object.entries(remote.texts).forEach(([k, v]) => {
    if (!v || locked.has(k)) return;
    next.texts[k] = { ar: v.ar || (next.texts[k] && next.texts[k].ar) || '', en: v.en || (next.texts[k] && next.texts[k].en) || '' };
  });
  ['universityTypes', 'universities', 'majorGroups', 'majors', 'options', 'team', 'gallery', 'accepted', 'testimonials'].forEach((key) => {
    if (Array.isArray(remote[key])) next[key] = remote[key];
  });
  // Universities: the rankings (qs) belong to the code; universities the sheet has never seen are added from the defaults.
  // Prices per university type (cost_*) also come from the code, so the sheet's older figures do not come back.
  if (Array.isArray(remote.universities)) {
    const seen = new Set(remote.universities.map((u) => u.id));
    next.universities = next.universities.map((u) => { const d = DEF.universities.find((x) => x.id === u.id); return d && d.qs ? Object.assign({}, u, { qs: d.qs }) : u; })
      .concat(DEF.universities.filter((u) => !seen.has(u.id) && !(DEF.knownUniversities || []).includes(u.id)));
    // Strongest first, in the order of content.js; universities only the sheet knows stay after them.
    const rank = (id) => { const i = DEF.universities.findIndex((x) => x.id === id); return i === -1 ? 1e3 : i; };
    next.universities = next.universities.map((u, i) => [u, i]).sort((a, b) => rank(a[0].id) - rank(b[0].id) || a[1] - b[1]).map(([u]) => u);
  }
  next.universityTypes = next.universityTypes.map((ty) => { const d = DEF.universityTypes.find((x) => x.id === ty.id); return d ? Object.assign({}, ty, { cost_ar: d.cost_ar, cost_en: d.cost_en }) : ty; });
  // Team rows from the sheet keep what the sheet has no column for (photo) from the defaults.
  next.team = next.team.map((m) => {
    const d = (DEF.team || []).find((x) => x.id === m.id) || {};
    const out = Object.assign({}, m);
    Object.entries(d).forEach(([k, v]) => { if (out[k] === undefined || out[k] === '') out[k] = v; });
    return out;
  });
  C = next;
}

async function loadConfig() {
  const cached = store.get('rihla_cfg');
  if (!API) return;
  const fresh = cached && Date.now() - cached.at < 10 * 60 * 1000;
  if (cached) mergeConfig(cached.data);
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), cached ? 6000 : 3500);
  const req = fetch(API + (API.includes('?') ? '&' : '?') + 'action=config', { signal: ctrl.signal })
    .then((r) => r.json())
    .then((data) => { if (data && data.ok !== false) { store.set('rihla_cfg', { at: Date.now(), data }); return data; } return null; })
    .catch(() => null)
    .finally(() => clearTimeout(timer));
  if (cached && fresh) { req.then(() => {}); return; } // use the cache now, refresh for next visit
  const data = await req;
  if (data) mergeConfig(data);
}

/* ---------------- Language ---------------- */
let lang = store.get('rihla_lang') === 'en' ? 'en' : 'ar';
const t = (k, vars) => {
  const e = C.texts[k];
  let s = e ? (e[lang] || e.ar || '') : k;
  if (vars) Object.entries(vars).forEach(([a, b]) => { s = s.split('{' + a + '}').join(b); });
  return s;
};
/* ---------------- Where the visitor flies from ---------------- */
// Departure points for the flight in section 4. The visitor's place comes from their answer to
// "Where do you live now?" if given, otherwise from the browser's time zone (no permission prompt,
// nothing sent anywhere). Flight times are approximate.
// [airport, ar, en, lat, lon, [hours, half]]
const P = (code, ar, en, lat, lon, h, half = 0) => ({ code, ar, en, lat, lon, h: [h, half] });
const PLACES = {
  riyadh: P('RUH', 'الرياض', 'Riyadh', 24.71, 46.67, 8), jeddah: P('JED', 'جدة', 'Jeddah', 21.54, 39.17, 9), makkah: P('JED', 'مكة', 'Makkah', 21.39, 39.86, 9),
  madinah: P('MED', 'المدينة', 'Madinah', 24.47, 39.61, 9), eastern: P('DMM', 'الدمام', 'Dammam', 26.42, 50.09, 7, 1), qassim: P('ELQ', 'القصيم', 'Qassim', 26.33, 43.97, 8, 1),
  south: P('AHB', 'أبها', 'Abha', 18.22, 42.51, 8, 1), tabuk: P('TUU', 'تبوك', 'Tabuk', 28.38, 36.57, 9, 1),
  dubai: P('DXB', 'دبي', 'Dubai', 25.2, 55.27, 7), abudhabi: P('AUH', 'أبوظبي', 'Abu Dhabi', 24.45, 54.38, 7), sharjah: P('SHJ', 'الشارقة', 'Sharjah', 25.35, 55.39, 7), alain: P('AUH', 'العين', 'Al Ain', 24.21, 55.74, 7),
  kuwait_city: P('KWI', 'الكويت', 'Kuwait City', 29.37, 47.98, 8), hawalli: P('KWI', 'حولي', 'Hawalli', 29.33, 48.03, 8), ahmadi: P('KWI', 'الأحمدي', 'Al Ahmadi', 29.08, 48.08, 8), jahra: P('KWI', 'الجهراء', 'Al Jahra', 29.34, 47.66, 8),
  doha: P('DOH', 'الدوحة', 'Doha', 25.29, 51.53, 7, 1), rayyan: P('DOH', 'الريان', 'Al Rayyan', 25.25, 51.42, 7, 1), wakrah: P('DOH', 'الوكرة', 'Al Wakrah', 25.17, 51.6, 7, 1),
  manama: P('BAH', 'المنامة', 'Manama', 26.23, 50.59, 7, 1), muharraq: P('BAH', 'المحرق', 'Muharraq', 26.26, 50.61, 7, 1), riffa: P('BAH', 'الرفاع', 'Riffa', 26.13, 50.56, 7, 1),
  muscat: P('MCT', 'مسقط', 'Muscat', 23.59, 58.41, 6, 1), salalah: P('SLL', 'صلالة', 'Salalah', 17.02, 54.09, 7), sohar: P('MCT', 'صحار', 'Sohar', 24.35, 56.71, 6, 1),
  cairo: P('CAI', 'القاهرة', 'Cairo', 30.04, 31.24, 10, 1), giza: P('CAI', 'الجيزة', 'Giza', 30.01, 31.21, 10, 1), alexandria: P('HBE', 'الإسكندرية', 'Alexandria', 31.2, 29.92, 11), mansoura: P('CAI', 'المنصورة', 'Mansoura', 31.04, 31.38, 10, 1),
  amman: P('AMM', 'عمّان', 'Amman', 31.95, 35.93, 10), irbid: P('AMM', 'إربد', 'Irbid', 32.56, 35.85, 10), zarqa: P('AMM', 'الزرقاء', 'Zarqa', 32.07, 36.09, 10),
  baghdad: P('BGW', 'بغداد', 'Baghdad', 33.31, 44.37, 8, 1), basra: P('BSR', 'البصرة', 'Basra', 30.51, 47.78, 8), erbil: P('EBL', 'أربيل', 'Erbil', 36.19, 44.01, 9), najaf: P('NJF', 'النجف', 'Najaf', 32.03, 44.33, 8, 1),
  beirut: P('BEY', 'بيروت', 'Beirut', 33.89, 35.5, 10, 1)
};
const CAPITAL = { sa: 'riyadh', ae: 'dubai', kw: 'kuwait_city', qa: 'doha', bh: 'manama', om: 'muscat', eg: 'cairo', jo: 'amman', iq: 'baghdad' };
const TZ_PLACE = { 'Asia/Riyadh': 'riyadh', 'Asia/Dubai': 'dubai', 'Asia/Kuwait': 'kuwait_city', 'Asia/Qatar': 'doha', 'Asia/Bahrain': 'manama',
  'Asia/Muscat': 'muscat', 'Africa/Cairo': 'cairo', 'Asia/Amman': 'amman', 'Asia/Baghdad': 'baghdad', 'Asia/Beirut': 'beirut' };
let tzPlace = '';
try { tzPlace = TZ_PLACE[Intl.DateTimeFormat().resolvedOptions().timeZone] || ''; } catch (_) { tzPlace = ''; }
// The form answer wins (city, then the country's capital); otherwise the time-zone guess; otherwise Riyadh.
const placeId = () => (F.city && PLACES[F.city] ? F.city : CAPITAL[F.country] || tzPlace);
const place = () => PLACES[placeId()] || PLACES.riyadh;
const hoursText = (h) => {
  const [n, half] = h;
  if (lang === 'en') return `${n}${half ? '½' : ''} hours`;
  const unit = n >= 3 && n <= 10 ? 'ساعات' : 'ساعة';
  return `${n} ${unit}${half ? ' ونصف' : ''}`;
};
const L = (o, base = '') => (o ? (o[(base ? base + '_' : '') + lang] || o[(base ? base + '_' : '') + 'ar'] || o[lang] || o.ar || '') : '');
const opts = (list) => C.options.filter((o) => o.list === list);
const optLabel = (list, id, l = lang) => { const o = C.options.find((x) => x.list === list && x.id === id); return o ? (o[l] || o.ar) : (id || ''); };

/* ---------------- Icons ---------------- */
const ICONS = {
  arrow: '<path d="M5 12h14M13 6l6 6-6 6"/>',
  check: '<path d="M5 12.5l4.2 4.2L19 7"/>',
  x: '<path d="M6 6l12 12M18 6L6 18"/>',
  plane: '<path d="M2.5 13.5l8-2.2L14 3.5l2 .6-1.6 7.1 5.3-1.4c1-.3 2 .5 1.8 1.5-.1.5-.5.9-1 1.1l-15.3 4.3-2.7-2.6z"/>',
  office: '<path d="M4 21V5l8-2v18M12 8l8 2v11M3 21h18M7 8h2M7 12h2M7 16h2M15 13h2M15 17h2"/>',
  video: '<rect x="3" y="6" width="13" height="12" rx="2"/><path d="M16 10l5-3v10l-5-3"/>',
  phone: '<path d="M5 3h4l2 5-2.5 1.5a11 11 0 005 5L15 12l5 2v4a2 2 0 01-2 2A16 16 0 013 5a2 2 0 012-2z"/>',
  chat: '<path d="M4 18l1.3-3.6A8 8 0 1112 20a8 8 0 01-3.7-.9L4 18z"/>',
  wa: '<path d="M4 20l1.2-4.1A8.5 8.5 0 1112.5 20.5 8.4 8.4 0 018.4 19.4L4 20z"/><path d="M9 9c0 3 2.6 5.8 6 6l1-1.6-2-.9-.9.9c-1-.4-2-1.4-2.4-2.4l.9-.9-.9-2L9 9z"/>',
  pin: '<path d="M12 21s-7-6.2-7-12a7 7 0 0114 0c0 5.8-7 12-7 12z"/><circle cx="12" cy="9" r="2.5"/>',
  sim: '<path d="M7 3h7l4 4v14H7z"/><rect x="9.5" y="11" width="6" height="6" rx="1"/>',
  home: '<path d="M4 11l8-7 8 7v9H4z"/><path d="M10 20v-5h4v5"/>',
  doc: '<path d="M7 3h7l4 4v14H7z"/><path d="M14 3v4h4M10 12h5M10 16h5"/>',
  team: '<circle cx="9" cy="8" r="3"/><circle cx="17" cy="9" r="2.4"/><path d="M3 20a6 6 0 0112 0M14 20a5 5 0 017-4.5"/>',
  shield: '<path d="M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z"/><path d="M8.5 12l2.5 2.5 4.5-5"/>',
  cal: '<rect x="3.5" y="5" width="17" height="15" rx="2"/><path d="M3.5 10h17M8 3v4M16 3v4"/>',
  search: '<circle cx="11" cy="11" r="6.5"/><path d="M20 20l-4.2-4.2"/>',
  gear: '<circle cx="12" cy="12" r="3"/><path d="M12 2v3M12 19v3M4.2 4.2l2.1 2.1M17.7 17.7l2.1 2.1M2 12h3M19 12h3M4.2 19.8l2.1-2.1M17.7 6.3l2.1-2.1"/>',
  pulse: '<path d="M3 12h4l2-5 4 10 2-5h6"/>',
  chip: '<rect x="6" y="6" width="12" height="12" rx="2"/><path d="M9 2v4M15 2v4M9 18v4M15 18v4M2 9h4M2 15h4M18 9h4M18 15h4"/>',
  chart: '<path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/>',
  pen: '<path d="M4 20l4-1 11-11-3-3L5 16z"/><path d="M14 6l3 3"/>',
  scale: '<path d="M12 3v18M5 21h14M6 7h12M6 7l-3 7a3 3 0 006 0zM18 7l-3 7a3 3 0 006 0z"/>',
  atom: '<circle cx="12" cy="12" r="1.6"/><ellipse cx="12" cy="12" rx="9" ry="3.6"/><ellipse cx="12" cy="12" rx="9" ry="3.6" transform="rotate(60 12 12)"/><ellipse cx="12" cy="12" rx="9" ry="3.6" transform="rotate(-60 12 12)"/>',
  question: '<circle cx="12" cy="12" r="9"/><path d="M9.5 9.5a2.5 2.5 0 114 2c-1 .7-1.5 1.2-1.5 2.5M12 17h.01"/>'
};
const icon = (n, s = 20) => `<svg class="ic${n === 'arrow' ? ' ic--dir' : ''}" width="${s}" height="${s}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[n] || ''}</svg>`;
const logo = () => '<img class="logo" src="assets/img/pioneer-mark-white.png" width="56" height="96" alt="" aria-hidden="true">';

/* ---------------- Tracking where the visitor came from ---------------- */
const TRACK = (() => {
  const prev = store.get('rihla_src', sessionStorage);
  if (prev) return prev;
  const q = new URLSearchParams(location.search);
  const v = {
    utm_source: q.get('utm_source') || '', utm_medium: q.get('utm_medium') || '', utm_campaign: q.get('utm_campaign') || '',
    utm_content: q.get('utm_content') || '', ref: q.get('ref') || q.get('r') || '',
    landing_page: location.href.split('#')[0], referrer: document.referrer || ''
  };
  store.set('rihla_src', v, sessionStorage);
  return v;
})();

/* ---------------- Rendering ---------------- */
const SCENES = [
  { id: 'hero', shape: 'towers', mode: 'spin' },
  { id: 's1', shape: 'school', mode: 'face', yaw: -0.4, st: 'st1' },
  { id: 's2', shape: 'car', mode: 'face', yaw: 0.18, st: 'st2' },
  { id: 's3', shape: 'office', mode: 'face', yaw: 0.25, st: 'st3' },
  { id: 's4', shape: 'globe', mode: 'face', yaw: 0, st: 'st4' },
  { id: 's5', shape: 'campus', mode: 'face', yaw: -0.35, st: 'st5' },
  { id: 's6', shape: 'cap', mode: 'spin', st: 'st6' },
  { id: 'accepted', shape: 'cap', mode: 'spin' },
  { id: 'parents', shape: 'shield', mode: 'face', yaw: 0 },
  { id: 'reviews', shape: 'shield', mode: 'face', yaw: 0 },
  { id: 'team', shape: 'sky', mode: 'spin' },
  { id: 'gallery', shape: 'sky', mode: 'spin' },
  { id: 'start', shape: 'sky', mode: 'spin' }
];

function header() {
  return `
  <div class="wrap header__in">
    <a class="brand" href="#top" aria-label="${esc(t('brand'))}">${logo()}<span><b>${esc(t('brand'))}</b><small>${esc(t('brand_sub'))}</small></span></a>
    <nav class="nav" aria-label="${lang === 'ar' ? 'القائمة' : 'Menu'}">
      <a href="#s1">${esc(t('nav_journey'))}</a><a href="#s5">${esc(t('nav_unis'))}</a><a href="#accepted">${esc(t('nav_results'))}</a><a href="#parents">${esc(t('nav_parents'))}</a><a href="#team">${esc(t('nav_team'))}</a>
    </nav>
    <div class="header__actions">
      <button class="lang" type="button" data-lang aria-label="${lang === 'ar' ? 'Switch to English' : 'التبديل إلى العربية'}">${esc(t('lang_switch'))}</button>
      <a class="btn btn--gold btn--sm" href="#start">${esc(t('nav_cta'))}</a>
    </div>
  </div>`;
}

function rail() {
  return SCENES.filter((s) => s.st).map((s, i) => `<a href="#${s.id}" data-rail="${s.id}"><i>${String(i + 1).padStart(2, '0')}</i><span>${esc(t(s.st))}</span></a>`).join('');
}

const kicker = (k) => `<p class="kicker">${esc(t(k))}</p>`;
const sceneWrap = (id, inner, cls = '') => `<section class="scene ${cls}" id="${id}" data-scene="${id}"><div class="wrap"><div class="panel reveal">${inner}</div></div></section>`;

function heroHtml() {
  const stats = [1, 2, 3, 4].map((n) => `<li><b dir="ltr">${esc(t('stat' + n + '_n'))}</b><span>${esc(t('stat' + n + '_l'))}</span></li>`).join('');
  return `
  <section class="scene scene--hero" id="hero" data-scene="hero">
    <div class="wrap">
      <div class="hero">
        <p class="kicker kicker--pill">${esc(t('hero_kicker'))}</p>
        <h1 class="hero__title"><span class="hl-a">${esc(t('hero_title_a'))}</span><span class="hl-b">${esc(t('hero_title_b'))}</span></h1>
        <p class="hero__sub">${esc(t('hero_sub'))}</p>
        <div class="hero__cta">
          <a class="btn btn--gold btn--lg" href="#start">${icon('cal', 20)}${esc(t('hero_cta'))}</a>
          <a class="btn btn--ghost btn--lg" href="#s1">${esc(t('hero_cta2'))}</a>
        </div>
        <ul class="stats">${stats}</ul>
        <p class="stats__note">${esc(t('stats_note'))}</p>
      </div>
    </div>
    <a class="scroll-hint" href="#s1"><span>${esc(t('scroll_hint'))}</span><i></i></a>
  </section>`;
}

function s1Html() {
  const qs = [1, 2, 3, 4, 5].map((n) => `<li>${icon('question', 18)}<span>${esc(t('s1_q' + n))}</span></li>`).join('');
  return sceneWrap('s1', `${kicker('s1_kicker')}<h2>${esc(t('s1_title'))}</h2><p>${esc(t('s1_body'))}</p><ul class="questions">${qs}</ul>`);
}
function s2Html() {
  const m = [['office', 's2_m1'], ['video', 's2_m2'], ['phone', 's2_m3'], ['wa', 's2_m4']].map(([ic, k]) => `<li>${icon(ic, 22)}<span>${esc(t(k))}</span></li>`).join('');
  return sceneWrap('s2', `${kicker('s2_kicker')}<h2>${esc(t('s2_title'))}</h2><p>${esc(t('s2_body'))}</p><ul class="modes">${m}</ul><a class="btn btn--gold" href="#start">${esc(t('hero_cta'))}</a>`);
}
function s3Html() {
  const steps = [1, 2, 3, 4].map((n) => `<li><i>${n}</i><div><b>${esc(t('s3_p' + n + 't'))}</b><span>${esc(t('s3_p' + n))}</span></div></li>`).join('');
  return sceneWrap('s3', `${kicker('s3_kicker')}<h2>${esc(t('s3_title'))}</h2><p>${esc(t('s3_body'))}</p><ol class="timeline">${steps}</ol>`);
}
function s4Html() {
  const items = [['plane', 's4_i1'], ['sim', 's4_i2'], ['home', 's4_i3'], ['doc', 's4_i4'], ['team', 's4_i5']].map(([ic, k]) => `<li>${icon(ic, 20)}<span>${esc(t(k))}</span></li>`).join('');
  return sceneWrap('s4', `${kicker('s4_kicker')}<div data-route>${routeHtml()}</div>
    <ul class="checks">${items}</ul>`);
}
function routeHtml() {
  const p = place(), name = L(p);
  return `<h2>${esc(t('s4_title', { from: name }))}</h2><p>${esc(t('s4_body', { hours: hoursText(p.h) }))}</p>
    <div class="route" dir="ltr"><span class="route__c"><b>${esc(p.code)}</b><small>${esc(name)}</small></span><span class="route__line"><i class="route__plane">${icon('plane', 22)}</i></span><span class="route__c"><b>KUL</b><small>${esc(t('s4_to'))}</small></span></div>
    <p class="route__note">${icon('pin', 14)} ${esc(t('s4_place_note'))}</p>`;
}
// Updates the route box, the hero line and the globe when the visitor's place changes.
let lastPlace = '';
function refreshPlace(force = false) {
  const id = placeId() || 'any';
  if (!force && id === lastPlace) return;
  lastPlace = id;
  const r = $('[data-route]'); if (r) r.innerHTML = routeHtml();
  const p = place();
  if (world && world.setOrigin) world.setOrigin(p.lat, p.lon);
}
function s5Html() {
  const tabs = C.universityTypes.map((ty, i) => `<button type="button" role="tab" class="tab" data-type="${esc(ty.id)}" aria-selected="${i === 0}">${esc(L(ty))}</button>`).join('');
  const facts = [1, 2, 3].map((n) => `<li><b dir="ltr">${esc(t('s5_f' + n + 'n'))}</b><span>${esc(t('s5_f' + n))}</span></li>`).join('');
  return sceneWrap('s5', `${kicker('s5_kicker')}<h2>${esc(t('s5_title'))}</h2><p>${esc(t('s5_body'))}</p>
    <div class="tabs" role="tablist">${tabs}</div><div class="typepanel" id="typepanel" role="tabpanel" aria-live="polite"></div>
    <ul class="facts">${facts}</ul>`);
}
function typePanel(id) {
  const ty = C.universityTypes.find((x) => x.id === id) || C.universityTypes[0];
  if (!ty) return '';
  const unis = C.universities.filter((u) => u.type === ty.id);
  return `<p>${esc(L(ty, 'desc'))}</p>
    <dl><div><dt>${esc(t('s5_cost'))}</dt><dd>${esc(L(ty, 'cost'))}</dd></div><div><dt>${esc(t('s5_fit'))}</dt><dd>${esc(L(ty, 'fit'))}</dd></div></dl>
    ${unis.length ? `<p class="mini">${esc(t('s5_examples'))}</p><ul class="unis">${unis.map((u) => `<li>${esc(u.short)}${u.badge_ar ? `<em>${esc(L(u, 'badge'))}</em>` : ''}</li>`).join('')}</ul>` : ''}
    ${rankCards(unis)}`;
}
// "51-100" reads as "top 100"; a plain number as "#36".
const rankText = (r) => { const m = String(r).match(/^(\d+)\s*[-–]\s*(\d+)$/); return m ? `${t('s5_rank_top')} ${m[2]}` : `#${String(r).replace(/^=/, '')}`; };
function rankCards(unis) {
  const ranked = unis.filter((u) => u.qs && u.qs.world);
  if (!ranked.length) return '';
  const cards = ranked.map((u) => {
    const q = u.qs, top = (q.top || []).slice(0, 4);
    const head = `<b dir="ltr">${esc(rankText(q.world))}</b><span>${esc(t('s5_rank_world'))}${q.parent ? ` · ${esc(t('s5_rank_parent'))}` : ''}</span>${q.asia ? `<b dir="ltr">${esc(rankText(q.asia))}</b><span>${esc(t('s5_rank_asia'))}</span>` : ''}`;
    const subs = top.map(([ar, en, r]) => `<li><em dir="ltr">${esc(rankText(r))}</em><span>${esc(lang === 'ar' ? ar : en)}</span></li>`).join('');
    return `<li class="rank"><p class="rank__name">${esc(u.short)}<small>${esc(lang === 'ar' ? u.name_ar : u.name_en)}</small></p><p class="rank__head">${head}</p>${subs ? `<ul class="rank__subs">${subs}</ul>` : ''}</li>`;
  }).join('');
  return `<p class="mini">${esc(t('s5_rank_t'))}</p><ul class="ranks">${cards}</ul><p class="rank__src">${esc(t('s5_rank_src'))}</p>`;
}
function s6Html() {
  return sceneWrap('s6', `${kicker('s6_kicker')}<h2>${esc(t('s6_title'))}</h2><p>${esc(t('s6_body'))}</p><a class="btn btn--gold btn--lg" href="#start">${esc(t('s6_cta'))}${icon('arrow', 18)}</a>`);
}
function parentsHtml() {
  const qa = [1, 2, 3, 4, 5].filter((n) => t('p_q' + n)).map((n, i) => `<details ${i === 0 ? 'open' : ''}><summary>${esc(t('p_q' + n))}</summary><p>${esc(t('p_a' + n))}</p></details>`).join('');
  return sceneWrap('parents', `<p class="kicker">${icon('shield', 18)} ${esc(t('p_kicker'))}</p><h2>${esc(t('p_title'))}</h2><p>${esc(t('p_body'))}</p><div class="faq">${qa}</div>`, 'scene--parents');
}
const initials = (name) => name.replace(/^(م\.|Eng\.|د\.|Dr\.)\s*/, '').trim().split(/\s+/).map((w) => w[0]).slice(0, 2).join('');
function teamHtml() {
  const cards = C.team.map((m) => {
    const name = L(m, 'name'), wa = (m.whatsapp || '').replace(/\D/g, '');
    const picked = F.consultant === m.id, takes = m.receives_leads !== false && String(m.receives_leads) !== 'false';
    return `<li class="member${picked ? ' is-picked' : ''}"><span class="avatar" aria-hidden="true">${/^(https:\/\/|assets\/img\/)[^\s"'<>()]+$/.test(m.photo || '') ? `<img src="${esc(m.photo)}" alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer">` : esc(initials(name))}</span><b>${esc(name)}</b><span>${esc(L(m, 'role'))}</span>
      <div class="member__acts">${takes ? `<button type="button" class="btn ${picked ? 'btn--gold' : 'btn--ghost'} btn--sm" data-pick="${esc(m.id)}" aria-pressed="${picked}">${icon(picked ? 'check' : 'arrow', 16)}${esc(picked ? t('t_picked') : t('t_pick'))}</button>` : ''}
      ${wa ? `<a class="btn btn--ghost btn--sm" href="https://wa.me/${wa}?text=${encodeURIComponent(`${t('wa_intro')}\n\n${t('wa_code')}: ${sourceCode()}`)}" target="_blank" rel="noopener" data-wa-click>${icon('wa', 18)}${esc(t('t_whatsapp'))}</a>` : ''}</div></li>`;
  }).join('');
  return `<section class="scene scene--team" id="team" data-scene="team"><div class="wrap"><div class="panel panel--wide reveal">${kicker('t_kicker')}<h2>${esc(t('t_title'))}</h2><p>${esc(t('t_body'))}</p><ul class="team">${cards}</ul></div></div></section>`;
}
function refreshTeam() {
  const old = $('#team'); if (!old) return;
  const tmp = document.createElement('div'); tmp.innerHTML = teamHtml();
  const list = tmp.querySelector('.team'); if (list) old.querySelector('.team').replaceWith(list);
}
// Real photos on a slowly turning cylinder (CSS 3D, adapted from VengeanceUI's Cylinder Carousel, MIT).
function galleryHtml() {
  const pics = (C.gallery || []).filter((g) => g && g.src);
  if (!pics.length) return '';
  // A cylinder needs enough cards to close the ring, so short lists repeat.
  const ring = []; while (ring.length < 10) ring.push(...pics);
  const cards = ring.map((g, i) => `<figure class="cyl__card" style="--i:${i}" data-photo="${pics.indexOf(g)}"><img src="${esc(g.src)}" alt="${esc(L(g, 'caption'))}" loading="eager" fetchpriority="low" decoding="async" referrerpolicy="no-referrer"><figcaption>${esc(L(g, 'caption'))}</figcaption></figure>`).join('');
  return `<section class="scene scene--gallery" id="gallery" data-scene="gallery">
    <div class="wrap"><div class="gallery__head reveal">${kicker('g_kicker')}<h2>${esc(t('g_title'))}</h2><p>${esc(t('g_body'))}</p></div></div>
    <div class="cyl" role="region" aria-label="${esc(t('g_title'))}"><div class="cyl__ring" style="--n:${ring.length}">${cards}</div></div>
    <p class="gallery__note">${esc(t('g_note'))}</p>
  </section>`;
}
function sizeCylinder() {
  const ring = $('.cyl__ring'); if (!ring) return;
  const n = Number(ring.style.getPropertyValue('--n')) || 10;
  const w = Math.min(250, Math.max(150, window.innerWidth * 0.36));
  const gap = 10;
  ring.style.setProperty('--w', w + 'px');
  ring.style.setProperty('--tz', -((w / 2 + gap) / Math.tan(Math.PI / n)) + 'px');
}
function openPhoto(i) {
  const g = (C.gallery || []).filter((x) => x && x.src)[i]; if (!g) return;
  openImage(g.src, L(g, 'caption'));
}
function openImage(src, caption) {
  const d = $('#lightbox');
  d.innerHTML = `<figure class="lightbox__in"><img src="${esc(src)}" alt="${esc(caption)}" referrerpolicy="no-referrer"><figcaption>${esc(caption)}</figcaption><button type="button" class="btn btn--gold btn--sm" data-close>${esc(t('g_close'))}</button></figure>`;
  d.querySelector('[data-close]').addEventListener('click', () => d.close());
  d.addEventListener('click', (e) => { if (e.target === d) d.close(); }, { once: true });
  if (d.showModal) d.showModal(); else d.setAttribute('open', '');
}

/* ---------- Trust: accepted students (moving wall) ---------- */
const accList = () => (C.accepted || []).filter((a) => a && a.src);
let accFilter = 'all', accPaused = false;
function accCard(a, i) {
  const prog = L(a, 'program');
  return `<figure class="acc__card" data-acc="${i}" tabindex="0" role="button" aria-label="${esc(a.name_en + ' · ' + prog + ' · ' + a.university)}">
    <img src="${esc(a.src)}" alt="${esc(a.name_en + ' · ' + prog)}" loading="eager" fetchpriority="low" decoding="async" referrerpolicy="no-referrer">
    <figcaption><b dir="ltr">${esc(a.university)}</b><span>${esc(prog)}</span></figcaption></figure>`;
}
function accTrack() {
  const all = accList();
  const items = all.map((a, i) => [a, i]).filter(([a]) => accFilter === 'all' || a.university === accFilter);
  if (!items.length) return '';
  // The wall loops seamlessly: one run is repeated until it is wide enough, then the whole run is doubled.
  let run = []; while (run.length < 8) run = run.concat(items);
  const html = run.map(([a, i]) => accCard(a, i)).join('');
  return { html: html + html.replace(/tabindex="0"/g, 'tabindex="-1" aria-hidden="true"'), count: run.length };
}
function acceptedHtml() {
  const all = accList(); if (!all.length) return '';
  const unis = [...new Set(all.map((a) => a.university))];
  const chips = [['all', t('a_all'), all.length], ...unis.map((u) => [u, u, all.filter((a) => a.university === u).length])]
    .map(([id, label, n]) => `<button type="button" class="chip chip--sm" data-accf="${esc(id)}" aria-pressed="${accFilter === id}"><span dir="auto">${esc(label)}</span><em>${n}</em></button>`).join('');
  const tr = accTrack();
  return `<section class="scene scene--accepted" id="accepted" data-scene="accepted">
    <div class="wrap"><div class="acc__head reveal">${kicker('a_kicker')}<h2>${esc(t('a_title'))}</h2><p>${esc(t('a_body'))}</p>
      <ul class="acc__stats">
        <li><b>${all.length}</b><span>${esc(t('a_stat_students'))}</span></li>
        <li><b>${unis.length}</b><span>${esc(t('a_stat_unis'))}</span></li>
        <li><b>${new Set(all.map((a) => a.program_en)).size}</b><span>${esc(t('a_stat_visa'))}</span></li>
      </ul>
      <div class="acc__filters" role="group" aria-label="${esc(t('nav_unis'))}">${chips}</div>
    </div></div>
    <div class="marquee" data-paused="${accPaused}"><div class="marquee__track" style="--count:${tr.count}">${tr.html}</div></div>
    <div class="wrap acc__foot"><button type="button" class="btn btn--ghost btn--sm" data-accpause aria-pressed="${accPaused}">${esc(accPaused ? t('a_play') : t('a_pause'))}</button><a class="btn btn--gold" href="#start">${esc(t('a_cta'))}${icon('arrow', 18)}</a></div>
  </section>`;
}
function refreshAccepted() {
  const tr = accTrack(), track = $('.marquee__track');
  if (track) { track.style.setProperty('--count', tr.count); track.innerHTML = tr.html; }
  $$('[data-accf]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.accf === accFilter)));
}

/* ---------- Trust: testimonials (coverflow) ---------- */
const revList = () => (C.testimonials || []).filter((r) => r && r.src);
let revIdx = 0, revTimer = 0, revHold = false;
function reviewsHtml() {
  const list = revList(); if (!list.length) return '';
  const s = C.settings;
  const rating = s.google_rating ? `<a class="rating" href="${esc(s.office_map_url || '#')}" target="_blank" rel="noopener"><b dir="ltr">${esc(s.google_rating)}</b><span class="stars" aria-hidden="true">★★★★★</span><small>${esc(t('r_rating'))}${s.google_reviews ? ` · ${esc(s.google_reviews)}` : ''}</small></a>` : '';
  const cards = list.map((r, i) => `<figure class="cf__card" data-rev="${i}"><img src="${esc(r.src)}" alt="${esc(L(r, 'alt'))}" loading="eager" fetchpriority="low" decoding="async" referrerpolicy="no-referrer"></figure>`).join('');
  const dots = list.map((_, i) => `<button type="button" class="cf__dot" data-revdot="${i}" aria-label="${i + 1}"></button>`).join('');
  return `<section class="scene scene--reviews" id="reviews" data-scene="reviews">
    <div class="wrap"><div class="rev__head reveal">${kicker('r_kicker')}<h2>${esc(t('r_title'))}</h2><p>${esc(t('r_body'))}</p>${rating}</div></div>
    <div class="cf" tabindex="0" role="region" aria-roledescription="carousel" aria-label="${esc(t('r_title'))}">
      <div class="cf__stage">${cards}</div>
      <div class="cf__nav">
        <button type="button" class="cf__btn" data-revstep="-1" aria-label="${esc(t('r_prev'))}">${icon('arrow', 20)}</button>
        <div class="cf__dots">${dots}</div>
        <button type="button" class="cf__btn cf__btn--next" data-revstep="1" aria-label="${esc(t('r_next'))}">${icon('arrow', 20)}</button>
      </div>
      <p class="cf__count" aria-live="polite"></p>
    </div>
  </section>`;
}
function layoutReviews() {
  const cards = $$('.cf__card'), n = cards.length; if (!n) return;
  const dir = lang === 'ar' ? -1 : 1;
  const step = Math.min(300, window.innerWidth * 0.34);
  cards.forEach((c, i) => {
    let o = i - revIdx; if (o > n / 2) o -= n; if (o < -n / 2) o += n;
    const a = Math.abs(o);
    c.style.transform = `translateX(${o * step * dir}px) translateZ(${-a * 120}px) rotateY(${-o * dir * 18}deg) scale(${1 - Math.min(a, 3) * 0.08})`;
    c.style.zIndex = String(10 - a);
    c.style.opacity = a > 2 ? '0' : String(1 - a * 0.28);
    c.style.pointerEvents = a > 2 ? 'none' : 'auto';
    c.classList.toggle('is-active', o === 0);
    c.setAttribute('aria-hidden', String(o !== 0));
  });
  $$('.cf__dot').forEach((d, i) => d.setAttribute('aria-current', String(i === revIdx)));
  const cnt = $('.cf__count'); if (cnt) cnt.textContent = `${revIdx + 1} ${t('r_of')} ${n}`;
}
function goReview(i) { const n = revList().length; if (!n) return; revIdx = ((i % n) + n) % n; layoutReviews(); }
function autoReviews() {
  clearInterval(revTimer);
  if (reduced) return;
  revTimer = setInterval(() => { if (!revHold && !document.hidden && currentId === 'reviews') goReview(revIdx + 1); }, 6000);
}
function bindReviews() {
  const cf = $('.cf'); if (!cf) return;
  cf.addEventListener('pointerenter', () => { revHold = true; });
  cf.addEventListener('pointerleave', () => { revHold = false; });
  cf.addEventListener('focusin', () => { revHold = true; });
  cf.addEventListener('focusout', () => { revHold = false; });
  cf.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowLeft') { goReview(revIdx + (lang === 'ar' ? 1 : -1)); e.preventDefault(); }
    if (e.key === 'ArrowRight') { goReview(revIdx + (lang === 'ar' ? -1 : 1)); e.preventDefault(); }
  });
  let x0 = null;
  cf.addEventListener('pointerdown', (e) => { x0 = e.clientX; });
  cf.addEventListener('pointerup', (e) => {
    if (x0 === null) return; const dx = e.clientX - x0; x0 = null;
    if (Math.abs(dx) > 40) { cf.dataset.swiped = '1'; goReview(revIdx + (dx < 0 ? 1 : -1) * (lang === 'ar' ? -1 : 1)); setTimeout(() => { delete cf.dataset.swiped; }, 0); }
  });
}

function formShell() {
  return `<section class="scene scene--form" id="start" data-scene="start"><div class="wrap">
    <div class="formcard reveal">
      <div class="formcard__head">${kicker('f_kicker')}<h2>${esc(t('f_title'))}</h2><p>${esc(t('f_body'))}</p></div>
      <div class="progress" aria-hidden="true"><i id="fprog"></i></div>
      <p class="steplabel" id="steplabel" aria-live="polite"></p>
      <form id="leadform" novalidate autocomplete="on"></form>
    </div></div></section>`;
}
function footerHtml() {
  const s = C.settings;
  const social = [['instagram_url', 'Instagram'], ['snapchat_url', 'Snapchat'], ['tiktok_url', 'TikTok'], ['youtube_url', 'YouTube']].filter(([k]) => s[k]).map(([k, n]) => `<a href="${esc(s[k])}" target="_blank" rel="noopener">${n}</a>`).join('');
  return `<div class="wrap footer__in">
    <div><a class="brand" href="#top">${logo()}<span><b>${esc(t('brand'))}</b><small>${esc(t('brand_sub'))}</small></span></a><p class="muted">${esc(t('footer_note'))}</p></div>
    <div><b>${esc(t('footer_office'))}</b><p class="muted">${esc(t('footer_address'))}</p><p class="muted">${esc(t('footer_hours'))}</p>${s.office_map_url ? `<a href="${esc(s.office_map_url)}" target="_blank" rel="noopener">${icon('pin', 16)} ${esc(t('footer_map'))}</a>` : ''}</div>
    <div class="footer__links">${social}<button type="button" class="linkbtn" data-privacy>${esc(t('footer_privacy'))}</button></div>
  </div>`;
}

/* ---------------- The lead form ---------------- */
// Two short steps before the lead is saved; everything else is optional after it is sent (EXTRA).
const STEP_COUNT = 2;
const EXTRA = STEP_COUNT, DONE = STEP_COUNT + 1;
const SCHOOL_STAGES = ['g11', 'g12', 'hs_grad'];
const needsSystem = () => SCHOOL_STAGES.includes(F.stage);
const BLANK_F = () => ({
  step: 0, who: '', stage: '', system: '', degree: '', grades: '', english: '', groups: [], openGroup: '', majors: [], notSure: false,
  uniTarget: '', unis: [], budget: '', intake: '', recognition: '', funding: '',
  name: '', studentName: '', cityOther: '', phone: '', waSame: true, whatsapp: '', email: '', country: '', city: '', mode: '', time: '', consultant: '', consent: false, hp: '', consentAt: '', sentPhone: '', sentWa: ''
});
// Answers are kept as a draft on this device; contact details only for this browser tab (sessionStorage).
const CONTACT_KEYS = ['name', 'studentName', 'cityOther', 'phone', 'whatsapp', 'email'];
const F = Object.assign(BLANK_F(), store.get('rihla_form') || {}, store.get('rihla_contact', sessionStorage) || {});
CONTACT_KEYS.forEach((k) => { if (typeof F[k] !== 'string') F[k] = ''; });
if (F.step > STEP_COUNT - 1) F.step = 0;
// Drafts saved before the country question: an old Saudi city answer still means Saudi Arabia.
if (F.city && !F.country) { if (['riyadh', 'jeddah', 'makkah', 'madinah', 'eastern', 'qassim', 'south'].includes(F.city)) F.country = 'sa'; else F.city = ''; }
if (!Array.isArray(F.groups)) F.groups = [];
let leadId = '';
const save = () => {
  if (F.step >= EXTRA) return; // the lead is already sent: nothing to keep as a draft
  const { hp, ...rest } = F, contact = {};
  CONTACT_KEYS.forEach((k) => { contact[k] = rest[k]; delete rest[k]; });
  store.set('rihla_form', rest); store.set('rihla_contact', contact, sessionStorage);
};

// The fields of every picked major (sent as major_groups).
function syncGroups() { F.groups = [...new Set(F.majors.map((id) => (C.majors.find((m) => m.id === id) || {}).group).filter(Boolean))]; }
const chip = (field, id, label, on, extra = '') => `<button type="button" class="chip" data-field="${field}" data-id="${esc(id)}" aria-pressed="${on}" ${extra}>${on ? icon('check', 15) : ''}<span>${esc(label)}</span></button>`;
const single = (field, list, title) => `<fieldset class="q"><legend>${esc(t(title))}</legend><div class="chips">${opts(list).map((o) => chip(field, o.id, L(o), F[field] === o.id)).join('')}</div></fieldset>`;

// Country chips first; the chosen country opens its cities; "Other" opens an optional text box.
function locationHtml() {
  const country = single('country', 'country', 'f_q_city');
  const cities = F.country && F.country !== 'other' && opts('city_' + F.country).length
    ? `<div class="q q--sub" role="group" aria-label="${esc(t('f_q_city2'))}" data-cities="${esc(F.country)}"><p class="q__subt">${icon('pin', 15)} ${esc(t('f_q_city2'))}</p><div class="chips">${opts('city_' + F.country).map((o) => chip('city', o.id, L(o), F.city === o.id)).join('')}</div></div>` : '';
  const free = F.country === 'other' || F.city === 'other'
    ? `<label class="field field--wide field--loc"><span>${esc(t(F.country === 'other' ? 'f_country_other' : 'f_city_other'))}</span><input name="cityOther" autocomplete="address-level2" maxlength="80" value="${esc(F.cityOther || '')}"></label>` : '';
  return country + cities + free;
}
function stepHtml(n) {
  if (n === 0) return single('who', 'who', 'f_q_who') + single('stage', 'stage', 'f_q_stage');
  if (n === 1) return contactHtml();
  return '';
}
// After the lead is saved: the rest of the old form, all optional, sent as an update to the same lead.
function extrasHtml() {
  return `<div class="extras__head"><p class="kicker">${esc(t('x_title'))}</p><p class="hint">${esc(t('x_body'))}</p></div>`
    + (needsSystem() ? single('system', 'system', 'f_q_system') : '')
    + single('degree', 'degree', 'f_q_degree') + majorsHtml() + single('intake', 'intake', 'f_q_intake')
    + single('budget', 'budget', 'f_q_budget') + single('grades', 'grades', 'f_q_grades') + single('english', 'english', 'f_q_english')
    + locationHtml() + single('mode', 'mode', 'f_q_mode') + single('time', 'time', 'f_q_time')
    + `<label class="field field--wide"><span>${esc(t('f_email'))} <small>${esc(t('f_email_opt'))}</small></span><input name="email" type="email" autocomplete="email" dir="ltr" value="${esc(F.email)}"></label>`;
}
function majorsHtml() {
  {
    // Several fields and several majors can be chosen; only one field is open at a time to keep the step short.
    const groups = C.majorGroups.map((g) => {
      const open = F.openGroup === g.id, count = C.majors.filter((m) => m.group === g.id && F.majors.includes(m.id)).length;
      return `<button type="button" class="chip chip--group${open ? ' is-open' : ''}" data-group="${esc(g.id)}" aria-pressed="${count > 0}" aria-expanded="${open}">${icon(g.icon || 'gear', 18)}<span>${esc(L(g))}</span>${count ? `<em>${count}</em>` : ''}</button>`;
    }).join('');
    const g = C.majorGroups.find((x) => x.id === F.openGroup);
    const sub = g ? `<div class="subchips" data-sub="${esc(g.id)}"><p class="subchips__t">${icon(g.icon || 'gear', 16)} ${esc(L(g))}</p><div class="chips">${C.majors.filter((m) => m.group === g.id).map((m) => chip('majors', m.id, L(m), F.majors.includes(m.id))).join('')}</div></div>` : '';
    const picked = F.majors.map((id) => C.majors.find((m) => m.id === id)).filter(Boolean);
    const pickedRow = picked.length ? `<div class="picked"><span class="picked__t">${esc(t('f_picked_majors'))}</span>${picked.map((m) => `<button type="button" class="chip chip--sm chip--picked" data-field="majors" data-id="${esc(m.id)}" aria-pressed="true" aria-label="${esc(L(m))} ×"><span>${esc(L(m))}</span>${icon('x', 13)}</button>`).join('')}</div>` : '';
    return `<fieldset class="q"><legend>${esc(t('f_q_majors'))}</legend><p class="hint">${esc(t('f_h_majors'))}</p>
      <div class="chips">${groups}${chip('notSure', 'yes', t('f_not_sure'), F.notSure)}</div></fieldset>${pickedRow}<div class="subs">${sub}</div>`;
  }
}
// Kept for the sheet's lists and older drafts; not shown in the short form.
function unisHtml() {
  {
    const yn = `<fieldset class="q"><legend>${esc(t('f_q_unitarget'))}</legend><div class="chips">${chip('uniTarget', 'yes', t('f_yes'), F.uniTarget === 'yes')}${chip('uniTarget', 'no', t('f_no'), F.uniTarget === 'no')}</div></fieldset>`;
    if (F.uniTarget === 'no') return yn + `<p class="note">${icon('check', 18)} ${esc(t('f_uni_none'))}</p>`;
    if (F.uniTarget !== 'yes') return yn;
    const byType = C.universityTypes.map((ty) => {
      const us = C.universities.filter((u) => u.type === ty.id); if (!us.length) return '';
      return `<div class="subchips" data-type="${esc(ty.id)}"><p class="subchips__t">${esc(L(ty))}</p><div class="chips">${us.map((u) => chip('unis', u.id, (lang === 'ar' ? u.name_ar : u.name_en) || u.short, F.unis.includes(u.id), `data-search="${esc((u.short + ' ' + u.name_en + ' ' + u.name_ar).toLowerCase())}"`)).join('')}</div></div>`;
    }).join('');
    return yn + `<p class="hint">${esc(t('f_h_unis'))}</p><label class="search">${icon('search', 18)}<input type="search" id="unisearch" placeholder="${esc(t('f_uni_search'))}" aria-label="${esc(t('f_uni_search'))}"></label><div class="subs">${byType}</div>`;
  }
}
function contactHtml() {
  {
    const team = C.team.filter((m) => m.receives_leads !== false && String(m.receives_leads) !== 'false');
    const cons = team.length > 1 ? `<fieldset class="q"><legend>${esc(t('f_q_consultant'))}</legend><div class="chips">${chip('consultant', 'any', lang === 'ar' ? 'أي مستشار' : 'Anyone', F.consultant === 'any' || !F.consultant)}${team.map((m) => chip('consultant', m.id, L(m, 'name'), F.consultant === m.id)).join('')}</div></fieldset>` : '';
    return `<fieldset class="q"><legend>${esc(t('f_q_contact'))}</legend>
      <div class="fields">
        <label class="field"><span>${esc(t('f_name'))}</span><input name="name" autocomplete="name" value="${esc(F.name)}" required></label>
        ${F.who === 'parent' ? `<label class="field"><span>${esc(t('f_student_name'))}</span><input name="studentName" value="${esc(F.studentName)}"></label>` : ''}
        <label class="field"><span>${esc(t('f_phone'))}</span><input name="phone" type="tel" inputmode="tel" autocomplete="tel" dir="ltr" placeholder="${esc(phonePh())}" value="${esc(F.phone)}" required></label>
        <label class="check"><input type="checkbox" name="waSame" ${F.waSame ? 'checked' : ''}><span>${esc(t('f_wa_same'))}</span></label>
        ${F.waSame ? '' : `<label class="field"><span>${esc(t('f_whatsapp'))}</span><input name="whatsapp" type="tel" inputmode="tel" dir="ltr" value="${esc(F.whatsapp)}"></label>`}
        <label class="hp" aria-hidden="true">Website<input name="hp" tabindex="-1" autocomplete="off"></label>
      </div></fieldset>
      ${cons}
      <label class="check check--consent"><input type="checkbox" name="consent" ${F.consent ? 'checked' : ''}><span>${esc(t('f_consent'))} <button type="button" class="linkbtn" data-privacy>${esc(t('f_privacy_link'))}</button>.</span></label>`;
  }
}

function renderForm(focus = false) {
  const form = $('#leadform'); if (!form) return;
  if (F.step === EXTRA) { renderExtras(focus); return; }
  if (F.step > EXTRA) return;
  const chosen = F.consultant && F.consultant !== 'any' ? C.team.find((m) => m.id === F.consultant) : null;
  const banner = chosen ? `<p class="chosen">${icon('team', 16)}<span>${esc(t('f_your_consultant'))} <b>${esc(L(chosen, 'name'))}</b></span><a href="#team" class="linkbtn">${esc(t('f_change'))}</a></p>` : '';
  form.innerHTML = `${banner}<div class="step" data-step="${F.step}">${stepHtml(F.step)}</div>
    <p class="ferr" id="ferr" role="alert"></p>
    <div class="fnav">
      ${F.step > 0 ? `<button type="button" class="btn btn--ghost" data-back>${esc(t('f_back'))}</button>` : '<span></span>'}
      <button type="${F.step === STEP_COUNT - 1 ? 'submit' : 'button'}" class="btn btn--gold" data-next>${esc(F.step === STEP_COUNT - 1 ? t('f_submit') : t('f_next'))}${icon('arrow', 18)}</button>
    </div>`;
  $('#fprog').style.width = ((F.step + 1) / STEP_COUNT * 100) + '%';
  $('#steplabel').textContent = `${t('f_step')} ${F.step + 1} ${t('f_of')} ${STEP_COUNT}`;
  if (focus) { const first = form.querySelector('legend'); if (first) { first.setAttribute('tabindex', '-1'); first.focus({ preventScroll: true }); } }
}

const toggle = (arr, id) => (arr.includes(id) ? arr.filter((x) => x !== id) : [...arr, id]);
function onFormClick(e) {
  const b = e.target.closest('button'); if (!b) return;
  if (!b.hasAttribute('data-next')) showErr('');
  if (b.hasAttribute('data-privacy')) { openPrivacy(); return; }
  if (b.hasAttribute('data-skip')) { finish(false); scrollToForm(); return; }
  if (b.hasAttribute('data-back')) { F.step = Math.max(0, F.step - 1); save(); renderForm(true); scrollToForm(); return; }
  if (b.hasAttribute('data-next') && b.type === 'button') { next(); return; }
  if (b.dataset.group) {
    const g = b.dataset.group;
    // Opening a field closes the open one but keeps every major already picked.
    F.openGroup = F.openGroup === g ? '' : g;
    if (F.openGroup) F.notSure = false;
    syncGroups(); save(); renderForm();
    const sub = $(`[data-sub="${g}"]`); if (sub) sub.scrollIntoView({ block: 'nearest', behavior: reduced ? 'auto' : 'smooth' });
    return;
  }
  const field = b.dataset.field; if (!field) return;
  const id = b.dataset.id;
  if (field === 'majors' || field === 'unis') { F[field] = toggle(F[field], id); if (field === 'majors') { if (F.majors.length) F.notSure = false; syncGroups(); } }
  else if (field === 'notSure') { F.notSure = !F.notSure; if (F.notSure) { F.groups = []; F.majors = []; F.openGroup = ''; } }
  else {
    F[field] = id;
    if (field === 'degree') F.degreeAuto = false;
    if (field === 'country') { F.city = ''; F.cityOther = ''; }
    if (field === 'uniTarget' && id === 'no') F.unis = [];
    if (field === 'stage' && !SCHOOL_STAGES.includes(id)) F.system = '';
    if (field === 'stage') {
      const map = { g11: 'bachelor', g12: 'bachelor', hs_grad: 'bachelor', uni_student: 'bachelor', bachelor: 'master', master: 'phd' };
      // Suggest the next degree, but never overwrite one the visitor picked themselves.
      if (map[id] && (!F.degree || F.degreeAuto)) { F.degree = map[id]; F.degreeAuto = true; }
    }
    if (field === 'who' && id === 'graduate' && !F.stage) F.stage = 'bachelor';
  }
  save();
  const y = window.scrollY; renderForm(); window.scrollTo(0, y);
  if (field === 'city') refreshPlace();
  if (field === 'consultant') refreshTeam();
  if (field === 'country') refreshPlace();
  if ((field === 'city' && id === 'other') || (field === 'country' && id === 'other')) { const inp = $('[name="cityOther"]'); if (inp) inp.focus({ preventScroll: true }); }
}
function onFormInput(e) {
  const el = e.target;
  if (el.id === 'unisearch') {
    const q = el.value.trim().toLowerCase();
    $$('[data-search]').forEach((c) => { c.hidden = !!q && !c.dataset.search.includes(q); });
    $$('.subchips[data-type]').forEach((g) => { g.hidden = !g.querySelector('[data-search]:not([hidden])'); });
    return;
  }
  if (!el.name) return;
  showErr('');
  if (el.type === 'checkbox') {
    F[el.name] = el.checked;
    if (el.name === 'waSame') { save(); renderForm(); return; }
  } else if (el.name === 'hp') F.hp = el.value;
  else F[el.name] = el.value;
  save();
}

// Country calling codes for the countries in the form. A local number (e.g. 050…, 010…) is read in the
// visitor's country: the one chosen in the form, or the time-zone guess, or Saudi Arabia.
const DIAL = { sa: '966', ae: '971', kw: '965', qa: '974', bh: '973', om: '968', eg: '20', jo: '962', iq: '964' };
const TZ_CC = { riyadh: 'sa', dubai: 'ae', kuwait_city: 'kw', doha: 'qa', manama: 'bh', muscat: 'om', cairo: 'eg', amman: 'jo', baghdad: 'iq' };
const phoneCountry = () => (DIAL[F.country] ? F.country : TZ_CC[tzPlace] || 'sa');
function normPhone(raw) {
  const s = String(raw || '').trim(), plus = s.startsWith('+') || s.startsWith('00');
  let d = s.replace(/\D/g, '');
  if (d.startsWith('00')) d = d.slice(2);
  if (plus) return d.length >= 8 && d.length <= 15 ? d : '';
  // Already written with a known calling code.
  for (const code of Object.values(DIAL)) if (d.startsWith(code) && d.length >= code.length + 7 && d.length <= 15) return d;
  const code = DIAL[phoneCountry()];
  const local = d.replace(/^0/, '');
  if (code === '966' && !/^5\d{8}$/.test(local)) return '';
  return local.length >= 7 && local.length <= 11 ? code + local : '';
}
const phonePh = () => ({ sa: '05XXXXXXXX', ae: '05XXXXXXXX', kw: '5XXXXXXX', qa: '3XXXXXXX', bh: '3XXXXXXX', om: '9XXXXXXX', eg: '01XXXXXXXXX', jo: '07XXXXXXXX', iq: '07XXXXXXXXX' }[phoneCountry()]);

function validate() {
  const need = (...ks) => ks.every((k) => F[k]);
  const s = F.step;
  if (s === 0 && !need('who', 'stage')) return t('f_err_pick');
  if (s === 1) {
    if (F.name.trim().length < 2) return t('f_err_name');
    if (!normPhone(F.phone)) return t('f_err_phone');
    if (!F.waSame && F.whatsapp && !normPhone(F.whatsapp)) return t('f_err_phone');
    if (!F.consent) return t('f_err_consent');
  }
  if (s === EXTRA && F.email && !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(F.email.trim())) return t('f_err_email');
  return '';
}
function showErr(msg) { const el = $('#ferr'); if (el) el.textContent = msg; }
function scrollToForm() { const el = $('#start .formcard'); if (el) el.scrollIntoView({ block: 'start', behavior: reduced ? 'auto' : 'smooth' }); }
function next() {
  const err = validate(); if (err) { showErr(err); return; }
  F.step += 1; save(); renderForm(true); scrollToForm();
}

/* ---- submit ---- */
function locationLabel(l) {
  const c = optLabel('country', F.country, l), city = F.country ? optLabel('city_' + F.country, F.city, l) : '';
  const extra = String(F.cityOther || '').trim();
  return [c, city && F.city !== 'other' ? city : '', (F.city === 'other' || F.country === 'other') && extra ? extra : ''].filter(Boolean).join(' · ');
}
const labelsFor = (l) => ({
  who: optLabel('who', F.who, l), stage: optLabel('stage', F.stage, l), curriculum: F.system ? optLabel('system', F.system, l) : '', degree: optLabel('degree', F.degree, l), grades: optLabel('grades', F.grades, l), english: optLabel('english', F.english, l),
  major_groups: F.groups.map((g) => { const x = C.majorGroups.find((y) => y.id === g); return x ? x[l] || x.ar : g; }).join('، '),
  majors: F.notSure ? (l === 'ar' ? 'لم أحدد بعد' : 'Not sure yet') : F.majors.map((m) => { const x = C.majors.find((y) => y.id === m); return x ? x[l] || x.ar : m; }).join('، '),
  universities: F.unis.map((u) => { const x = C.universities.find((y) => y.id === u); return x ? (x.short) : u; }).join('، '),
  uni_target: F.uniTarget === 'yes' ? (l === 'ar' ? 'نعم' : 'Yes') : (l === 'ar' ? 'لا، يحتاج إلى ترشيح' : 'No, needs suggestions'),
  budget: optLabel('budget', F.budget, l), intake: optLabel('intake', F.intake, l), recognition: optLabel('recognition', F.recognition, l), funding: optLabel('funding', F.funding, l),
  city: locationLabel(l), consult_mode: optLabel('mode', F.mode, l), best_time: optLabel('time', F.time, l),
  preferred_consultant: F.consultant && F.consultant !== 'any' ? L(C.team.find((m) => m.id === F.consultant) || {}, 'name') : (l === 'ar' ? 'أي مستشار' : 'Anyone')
});
const makeId = () => { const d = new Date(); const p = (n) => String(n).padStart(2, '0'); return `R${String(d.getFullYear()).slice(2)}${p(d.getMonth() + 1)}${p(d.getDate())}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`; };

function waText(id) {
  const lb = labelsFor(lang);
  const lines = [t('wa_intro'), '', `${lang === 'ar' ? 'رقم الطلب' : 'Request'}: ${id}`, `${t('f_name')}: ${F.name}`];
  if (lb.majors) lines.push(`${lang === 'ar' ? 'التخصص' : 'Major'}: ${lb.majors}`);
  if (lb.universities) lines.push(`${lang === 'ar' ? 'الجامعات' : 'Universities'}: ${lb.universities}`);
  if (F.intake) lines.push(`${lang === 'ar' ? 'موعد البدء' : 'Start'}: ${lb.intake}`);
  lines.push(`${t('wa_code')}: ${sourceCode()}`);
  return lines.join('\n');
}
function waLink(id, number) {
  const n = String(number || C.settings.whatsapp_number || '').replace(/\D/g, '');
  return n ? `https://wa.me/${n}?text=${encodeURIComponent(waText(id))}` : '';
}

let sending = false, lastResult = null;
const buildPayload = () => ({
  lead_id: leadId, lang, who: F.who, stage: F.stage, curriculum: needsSystem() ? F.system : '', degree: F.degree, grades: F.grades, english: F.english,
  major_groups: F.groups, majors: F.notSure ? ['not_sure'] : F.majors, uni_target: F.uniTarget, universities: F.unis,
  budget: F.budget, intake: F.intake, recognition: F.recognition, funding: F.funding,
  full_name: F.name.trim(), student_name: F.studentName.trim(), phone: F.sentPhone || normPhone(F.phone), whatsapp: F.sentWa || (F.waSame ? normPhone(F.phone) : normPhone(F.whatsapp)),
  email: F.email.trim(), city: F.city, country: F.country, city_detail: F.city === 'other' || F.country === 'other' ? String(F.cityOther || '').trim() : '', consult_mode: F.mode, best_time: F.time, preferred_consultant: F.consultant || 'any',
  consent: true, consent_at: F.consentAt || new Date().toISOString(), hp: F.hp,
  device: isMobile() ? 'mobile' : 'desktop', user_agent: navigator.userAgent.slice(0, 180),
  labels: labelsFor('ar'), labels_en: labelsFor('en'), source_code: sourceCode(), ...TRACK
});
async function post(payload) {
  if (!API) return { ok: true, preview: true };
  try {
    const ctrl = new AbortController(); const tm = setTimeout(() => ctrl.abort(), 20000);
    const res = await fetch(API, { method: 'POST', body: JSON.stringify(payload), signal: ctrl.signal });
    clearTimeout(tm);
    return await res.json();
  } catch (_) { return { ok: false }; }
}

async function submit(e) {
  e.preventDefault();
  if (sending) return;
  if (F.step === EXTRA) { sendExtras(); return; }
  if (F.step !== STEP_COUNT - 1) { next(); return; }
  const err = validate(); if (err) { showErr(err); return; }
  const btn = $('[data-next]'); btn.disabled = true; btn.textContent = t('f_sending');
  sending = true;
  leadId = leadId || makeId();
  F.consentAt = new Date().toISOString();
  // The numbers are fixed as sent: a country picked later in the details must not re-read a local number,
  // or the update would no longer match the saved lead.
  F.sentPhone = ''; F.sentWa = '';
  const first = buildPayload();
  const result = await post(first);
  if (result.ok) { F.sentPhone = first.phone; F.sentWa = first.whatsapp; }
  sending = false;
  if (result.ok) {
    track('Lead');
    lastResult = result;
    // The lead is saved. Drafts are cleared; the answers stay in memory for the optional details.
    store.del('rihla_form'); store.del('rihla_contact', sessionStorage);
    F.step = EXTRA;
    renderForm(true); scrollToForm();
  } else {
    btn.disabled = false; btn.innerHTML = esc(t('f_submit')) + icon('arrow', 18);
    const link = waLink(leadId);
    $('#ferr').innerHTML = `${esc(t('err_send'))} ${link ? `<a class="btn btn--gold btn--sm" href="${link}" target="_blank" rel="noopener" data-wa-click>${icon('wa', 16)}${esc(t('ok_wa'))}</a>` : ''}`;
  }
}

function successHead(result) {
  const id = result.id || leadId;
  return `<div class="success success--top">
    <span class="success__badge">${icon('check', 34)}</span>
    <h3>${esc(t('ok_title', { name: F.name.split(' ')[0] }))}</h3>
    <p>${esc(t('ok_body', { id, hours: C.settings.response_promise_hours || '24' }))}</p>
    ${result.preview ? `<p class="note note--warn">${esc(t('ok_preview'))}</p>` : ''}
  </div>`;
}
function renderExtras(focus = false) {
  const form = $('#leadform'); if (!form) return;
  $('#fprog').style.width = '100%';
  $('#steplabel').textContent = '';
  form.innerHTML = `${successHead(lastResult || {})}<div class="step step--extras" data-step="extra">${extrasHtml()}</div>
    <p class="ferr" id="ferr" role="alert"></p>
    <div class="fnav">
      <button type="button" class="btn btn--ghost" data-skip>${esc(t('x_skip'))}</button>
      <button type="submit" class="btn btn--gold" data-next>${esc(t('x_send'))}${icon('arrow', 18)}</button>
    </div>`;
  if (focus) { const h = form.querySelector('h3'); if (h) { h.setAttribute('tabindex', '-1'); h.focus({ preventScroll: true }); } }
}
const answeredExtras = () => ['system', 'degree', 'grades', 'english', 'budget', 'intake', 'country', 'mode', 'time', 'email'].some((k) => F[k]) || F.majors.length || F.notSure;
async function sendExtras() {
  const err = validate(); if (err) { showErr(err); return; }
  if (!answeredExtras()) { finish(false); return; }
  const btn = $('[data-next]'); btn.disabled = true; btn.textContent = t('f_sending');
  sending = true;
  const r = await post(Object.assign(buildPayload(), { update: true }));
  sending = false;
  track('Details');
  finish(!!r.ok);
}
function finish(saved) {
  const result = lastResult || {};
  F.step = DONE;
  renderSuccess(result, saved);
  Object.assign(F, BLANK_F(), { step: DONE }); leadId = ''; lastResult = null;
}

// Short code for where the visitor came from, added to every WhatsApp message (e.g. "IG", "SC-sep2027", "TT-ahmad").
const SRC_CODES = { instagram: 'IG', ig: 'IG', snapchat: 'SC', snap: 'SC', tiktok: 'TT', facebook: 'FB', fb: 'FB', telegram: 'TG', youtube: 'YT', google: 'GG', x: 'X', twitter: 'X', whatsapp: 'WA', school: 'SCH', linktree: 'LT', email: 'EM', qr: 'QR' };
const REF_HOSTS = [['instagram', 'IG'], ['snapchat', 'SC'], ['tiktok', 'TT'], ['facebook', 'FB'], ['t.me', 'TG'], ['telegram', 'TG'], ['youtube', 'YT'], ['google', 'GG'], ['linktr.ee', 'LT'], ['x.com', 'X'], ['t.co', 'X']];
function sourceCode() {
  const src = String(TRACK.utm_source || '').toLowerCase().trim();
  let code = src ? (SRC_CODES[src] || src.replace(/[^a-z0-9]/g, '').slice(0, 6).toUpperCase()) : '';
  if (!code && TRACK.referrer) { const hit = REF_HOSTS.find(([h]) => TRACK.referrer.includes(h)); if (hit) code = hit[1]; }
  code = code || 'WEB';
  const tail = [TRACK.utm_campaign, TRACK.ref].map((x) => String(x || '').replace(/[^\w-]/g, '').slice(0, 20)).filter(Boolean).join('-');
  return tail ? `${code}-${tail}` : code;
}
function quickWaLink() {
  const n = String(C.settings.whatsapp_number || '').replace(/\D/g, '');
  return n ? `https://wa.me/${n}?text=${encodeURIComponent(`${t('wa_intro')}\n\n${t('wa_code')}: ${sourceCode()}`)}` : '';
}
function waFloatHtml() {
  const link = quickWaLink(); if (!link) return '';
  return `<a class="wa-float" href="${link}" target="_blank" rel="noopener" data-wa-click aria-label="${esc(t('wa_float'))}" title="${esc(t('wa_float'))}">${icon('wa', 28)}<span>${esc(t('wa_float'))}</span></a>`;
}

function renderSuccess(result, saved = false) {
  const id = result.id || leadId;
  const lb = labelsFor(lang);
  const rows = [[t('f_q_majors'), F.majors.length || F.notSure ? lb.majors : ''], [t('f_q_intake'), lb.intake], [t('f_q_degree'), lb.degree], [t('f_q_mode'), lb.consult_mode]].filter((r) => r[1]);
  const booking = C.settings.booking_url;
  const wa = waLink(id, result.whatsapp);
  $('#fprog').style.width = '100%';
  $('#steplabel').textContent = '';
  $('#leadform').innerHTML = `${successHead(result)}<div class="success">
    ${saved ? `<p class="note">${icon('check', 18)} ${esc(t('x_saved'))}</p>` : ''}
    <div class="success__cta">
      ${booking ? `<a class="btn btn--gold btn--lg" href="${esc(booking)}" target="_blank" rel="noopener">${icon('cal', 20)}${esc(t('ok_book'))}</a>` : ''}
      ${wa ? `<a class="btn ${booking ? 'btn--ghost' : 'btn--gold'} btn--lg" href="${wa}" target="_blank" rel="noopener" data-wa-click>${icon('wa', 20)}${esc(t('ok_wa'))}</a>` : ''}
    </div>
    ${rows.length ? `<div class="summary"><p class="mini">${esc(t('ok_summary'))}</p><dl>${rows.map(([a, b]) => `<div><dt>${esc(a)}</dt><dd>${esc(b)}</dd></div>`).join('')}</dl></div>` : ''}
  </div>`;
  if (world) world.morph('cap', sceneOpts(SCENES.find((s) => s.id === 's6')));
}

/* ---------------- Privacy, consent and measurement ---------------- */
function openPrivacy() {
  const d = $('#privacy');
  d.innerHTML = `<div class="privacy__in"><h2>${esc(t('privacy_title'))}</h2><p>${esc(t('privacy_body'))}</p><button type="button" class="btn btn--gold" data-close>${esc(t('privacy_close'))}</button></div>`;
  d.querySelector('[data-close]').addEventListener('click', () => d.close());
  d.addEventListener('click', (e) => { if (e.target === d) d.close(); }, { once: true });
  if (d.showModal) d.showModal(); else d.setAttribute('open', '');
}

let pixelsOn = false;
function loadScript(src) { const s = document.createElement('script'); s.async = true; s.src = src; document.head.appendChild(s); }
function startPixels() {
  if (pixelsOn) return; pixelsOn = true;
  const s = C.settings;
  if (s.ga4_id) { loadScript('https://www.googletagmanager.com/gtag/js?id=' + encodeURIComponent(s.ga4_id)); window.dataLayer = window.dataLayer || []; window.gtag = function () { window.dataLayer.push(arguments); }; window.gtag('js', new Date()); window.gtag('config', s.ga4_id); }
  if (s.meta_pixel_id) { /* eslint-disable */ !function(f,b,e,v,n,t,s){if(f.fbq)return;n=f.fbq=function(){n.callMethod?n.callMethod.apply(n,arguments):n.queue.push(arguments)};if(!f._fbq)f._fbq=n;n.push=n;n.loaded=!0;n.version='2.0';n.queue=[];t=b.createElement(e);t.async=!0;t.src=v;s=b.getElementsByTagName(e)[0];s.parentNode.insertBefore(t,s)}(window,document,'script','https://connect.facebook.net/en_US/fbevents.js'); window.fbq('set', 'autoConfig', false, s.meta_pixel_id); window.fbq('init', s.meta_pixel_id); window.fbq('track', 'PageView'); }
  if (s.tiktok_pixel_id) {
    /* eslint-disable */ !function (w, d, t) { w.TiktokAnalyticsObject = t; var ttq = w[t] = w[t] || []; ttq.methods = ['page', 'track', 'identify', 'instances', 'debug', 'on', 'off', 'once', 'ready', 'alias', 'group', 'enableCookie', 'disableCookie', 'holdConsent', 'revokeConsent', 'grantConsent']; ttq.setAndDefer = function (t, e) { t[e] = function () { t.push([e].concat(Array.prototype.slice.call(arguments, 0))); }; }; for (var i = 0; i < ttq.methods.length; i++) ttq.setAndDefer(ttq, ttq.methods[i]); ttq.instance = function (t) { for (var e = ttq._i[t] || [], n = 0; n < ttq.methods.length; n++) ttq.setAndDefer(e, ttq.methods[n]); return e; }; ttq.load = function (e, n) { var r = 'https://analytics.tiktok.com/i18n/pixel/events.js'; ttq._i = ttq._i || {}; ttq._i[e] = []; ttq._i[e]._u = r; ttq._t = ttq._t || {}; ttq._t[e] = +new Date(); ttq._o = ttq._o || {}; ttq._o[e] = n || {}; var o = d.createElement('script'); o.type = 'text/javascript'; o.async = !0; o.src = r + '?sdkid=' + e + '&lib=' + t; var a = d.getElementsByTagName('script')[0]; a.parentNode.insertBefore(o, a); }; ttq.load(s.tiktok_pixel_id); ttq.page(); }(window, document, 'ttq'); /* eslint-enable */
  }
  if (s.snap_pixel_id) { (function(e,t,n){if(e.snaptr)return;var a=e.snaptr=function(){a.handleRequest?a.handleRequest.apply(a,arguments):a.queue.push(arguments)};a.queue=[];var s='script';var r=t.createElement(s);r.async=!0;r.src=n;var u=t.getElementsByTagName(s)[0];u.parentNode.insertBefore(r,u);})(window,document,'https://sc-static.net/scevent.min.js'); window.snaptr('init', s.snap_pixel_id); window.snaptr('track', 'PAGE_VIEW'); }
}
// One site event, named the way each ad platform expects it. Lead = form sent, Contact = WhatsApp tap,
// Details = the optional answers after the form, select_consultant = a consultant picked in the team section.
const EVENTS = {
  Lead: { ga: 'generate_lead', meta: ['track', 'Lead'], snap: 'SIGN_UP', tt: 'SubmitForm' },
  Contact: { ga: 'contact_whatsapp', meta: ['track', 'Contact'], snap: 'CUSTOM_EVENT_1', tt: 'Contact' },
  Details: { ga: 'lead_details', meta: ['trackCustom', 'LeadDetails'], snap: 'CUSTOM_EVENT_2', tt: 'CompleteRegistration' },
  select_consultant: { ga: 'select_consultant', meta: ['trackCustom', 'SelectConsultant'] }
};
function track(ev) {
  if (!pixelsOn) return;
  const e = EVENTS[ev]; if (!e) return;
  const src = { source_code: sourceCode() };
  try {
    if (window.gtag && e.ga) window.gtag('event', e.ga, src);
    if (window.fbq && e.meta) window.fbq(e.meta[0], e.meta[1], src);
    if (window.snaptr && e.snap) window.snaptr('track', e.snap);
    if (window.ttq && e.tt) window.ttq.track(e.tt, src);
  } catch (_) { /* ignore */ }
}
function consentBar() {
  const s = C.settings; const el = $('#consent');
  if (!(s.ga4_id || s.meta_pixel_id || s.snap_pixel_id || s.tiktok_pixel_id)) { el.hidden = true; return; }
  const v = store.get('rihla_consent');
  if (v === 'yes') { startPixels(); el.hidden = true; return; }
  if (v === 'no') { el.hidden = true; return; }
  el.hidden = false;
  el.innerHTML = `<p>${esc(t('consent_text'))}</p><div><button type="button" class="btn btn--ghost btn--sm" data-c="no">${esc(t('consent_no'))}</button><button type="button" class="btn btn--gold btn--sm" data-c="yes">${esc(t('consent_yes'))}</button></div>`;
  el.onclick = (e) => { const b = e.target.closest('[data-c]'); if (!b) return; store.set('rihla_consent', b.dataset.c); el.hidden = true; if (b.dataset.c === 'yes') startPixels(); };
}

/* ---------------- Scroll story ---------------- */
let world = null, triggers = [];
function sceneOpts(s) {
  const side = lang === 'ar' ? -1 : 1;
  const m = isMobile();
  // Full-width sections keep the shape centred and faded behind their content.
  const calm = ['accepted', 'reviews', 'team', 'gallery', 'start'].includes(s.id);
  const base = m ? { x: 0, y: calm ? 0 : 1.75, scale: 0.6, opacity: ['accepted', 'reviews'].includes(s.id) ? 0.22 : calm && s.id !== 'team' ? 0.4 : 0.85 }
    : { x: side * 2.75, y: 0, scale: 1, opacity: 0.95 };
  if (!m && calm) Object.assign(base, { x: 0, opacity: ['accepted', 'reviews'].includes(s.id) ? 0.35 : 0.5, scale: 1.25 });
  if (s.id === 'hero' && !m) base.scale = 1.05;
  if (s.id === 'hero' && m) Object.assign(base, { y: 1.55, scale: 0.68 });
  return Object.assign(base, { mode: s.mode, yaw: s.yaw || 0, flipX: s.shape === 'car' && lang === 'en' ? -1 : 1 });
}
let currentId = '';
function setActive(s) {
  currentId = s.id;
  if (world) world.morph(s.shape, sceneOpts(s));
  $$('[data-rail]').forEach((a) => a.classList.toggle('on', a.dataset.rail === s.id));
  document.body.dataset.scene = s.id;
  document.body.dataset.rail = s.st ? 'on' : 'off';
}

// The one rule for the 3D story: the section under the middle of the screen decides the shape.
function sectionAtCentre() {
  // At the very bottom the form can't reach the middle of the screen, but it is what the visitor is looking at.
  if (window.scrollY + window.innerHeight >= document.documentElement.scrollHeight - 4) {
    const last = SCENES[SCENES.length - 1]; if (document.getElementById(last.id)) return last;
  }
  const y = window.innerHeight / 2;
  let best = null, bestD = Infinity;
  for (const s of SCENES) {
    const el = document.getElementById(s.id); if (!el) continue;
    const r = el.getBoundingClientRect();
    if (r.top <= y && r.bottom > y) return s;
    const d = Math.min(Math.abs(r.top - y), Math.abs(r.bottom - y));
    if (d < bestD) { bestD = d; best = s; }
  }
  return best;
}
// Scroll-linked motion, measured straight from the layout: the car drives through its section,
// the plane flies Riyadh -> Kuala Lumpur through its section, and the step line fills.
const clamp01 = (v) => Math.min(1, Math.max(0, v));
function progressOf(id, startAt, endAt) {
  const el = document.getElementById(id); if (!el) return null;
  const r = el.getBoundingClientRect(), vh = window.innerHeight;
  // 0 when the top of the section reaches startAt (fraction of the viewport), 1 when its bottom reaches endAt.
  return clamp01((vh * startAt - r.top) / Math.max(1, r.height + vh * (startAt - endAt)));
}
function updateMotion() {
  const car = progressOf('s2', 1, 0), fly = progressOf('s4', 0.75, 0.25), fill = progressOf('s3', 0.65, 0.55);
  const side = lang === 'ar' ? -1 : 1;
  // Only the car scene drives sideways; every other shape stays put on its side of the page.
  if (world) world.drive(car !== null && currentId === 's2' && !isMobile() ? -side * (1 - car * 2) * 1.6 : 0);
  if (fly !== null) { if (world) world.fly(fly); $('#s4').style.setProperty('--fly', fly.toFixed(3)); }
  if (fill !== null) $('#s3').style.setProperty('--fill', fill.toFixed(3));
}
function syncScene(force = false) {
  const s = sectionAtCentre();
  if (s && (force || s.id !== currentId)) setActive(s);
  updateMotion();
  // Phone CTA: visible once the hero is behind you, hidden again when the form itself is on screen.
  const hero = $('#hero'), form = $('#start'), cta = $('#mobile-cta');
  if (hero && form && cta) {
    const vh = window.innerHeight;
    // Also hidden while a section's own booking button is on screen, so two identical buttons never stack.
    const ownCta = [...document.querySelectorAll('#main a.btn--gold[href="#start"]')].some((b) => { const r = b.getBoundingClientRect(); return r.bottom > 0 && r.top < vh - 70; });
    cta.classList.toggle('show', !ownCta && hero.getBoundingClientRect().bottom < vh * 0.8 && form.getBoundingClientRect().top > vh * 0.9);
    // On phones the WhatsApp bubble waits until the hero is behind you and steps aside while the form is on screen,
    // so it never covers the headline or a field.
    const waf = $('.wa-float'), fr = form.getBoundingClientRect();
    if (waf) waf.classList.toggle('is-off', isMobile() && (hero.getBoundingClientRect().bottom > vh * 0.8 || (fr.top < vh * 0.9 && fr.bottom > 0)));
  }
}
// Scroll sync runs on plain timers (not animation frames), so it stays right even while the tab is in the background.
let lastSync = 0, trailing = 0;
function queueSync() {
  const now = Date.now();
  if (now - lastSync > 60) { lastSync = now; syncScene(); }
  clearTimeout(trailing); trailing = setTimeout(() => { lastSync = Date.now(); syncScene(); }, 80);
}

function setupScroll() {
  triggers.forEach((tr) => tr.kill()); triggers = [];
  const ST = window.ScrollTrigger;
  if (!ST || !window.gsap) { $$('.reveal').forEach((el) => el.classList.add('in')); return; }
  window.gsap.registerPlugin(ST);
  $$('.reveal').forEach((el) => {
    if (reduced) { el.classList.add('in'); return; }
    triggers.push(ST.create({ trigger: el, start: 'top 85%', once: true, onEnter: () => el.classList.add('in') }));
  });
  ST.refresh();
}

/* ---------------- Page assembly ---------------- */
function render() {
  document.documentElement.lang = lang;
  document.documentElement.dir = lang === 'ar' ? 'rtl' : 'ltr';
  document.title = lang === 'ar' ? 'Pioneer للخدمات التعليمية · الدراسة في ماليزيا' : 'Pioneer Education Services · Study in Malaysia';
  $('#site-header').innerHTML = header();
  $('#rail').innerHTML = rail();
  $('#rail').setAttribute('aria-label', lang === 'ar' ? 'محطات الرحلة' : 'Journey stops');
  $('#main').innerHTML = `<span id="top"></span>${heroHtml()}${s1Html()}${s2Html()}${s3Html()}${s4Html()}${s5Html()}${s6Html()}${acceptedHtml()}${parentsHtml()}${reviewsHtml()}${teamHtml()}${galleryHtml()}${formShell()}`;
  $('#site-footer').innerHTML = footerHtml();
  $('#mobile-cta').innerHTML = `<a class="btn btn--gold" href="#start">${icon('cal', 18)}${esc(t('hero_cta'))}</a>`;
  const firstType = C.universityTypes[0];
  if (firstType) $('#typepanel').innerHTML = typePanel(firstType.id);
  sizeCylinder();
  layoutReviews(); bindReviews(); autoReviews();
  if (F.step > EXTRA) F.step = 0;
  renderForm();
  $('#wa-float').innerHTML = waFloatHtml();
  setupScroll();
  consentBar();
}

function bind() {
  document.addEventListener('click', (e) => {
    if (e.target.closest('[data-lang]')) {
      // Stay on the same section, at the same point inside it, after the page re-renders in the other language.
      const here = sectionAtCentre(), el = here && document.getElementById(here.id);
      const frac = el ? (window.innerHeight / 2 - el.getBoundingClientRect().top) / Math.max(1, el.offsetHeight) : 0;
      lang = lang === 'ar' ? 'en' : 'ar'; store.set('rihla_lang', lang);
      render();
      const el2 = here && document.getElementById(here.id);
      if (el2) window.scrollTo(0, el2.getBoundingClientRect().top + window.scrollY + frac * el2.offsetHeight - window.innerHeight / 2);
      if (window.ScrollTrigger) window.ScrollTrigger.update();
      syncScene(true);
      return;
    }
    if (e.target.closest('[data-wa-click]')) track('Contact');
    const pick = e.target.closest('[data-pick]');
    if (pick) {
      F.consultant = pick.dataset.pick; save(); refreshTeam();
      if (F.step < STEP_COUNT) renderForm();
      track('select_consultant', { consultant: F.consultant });
      scrollToForm();
      return;
    }
    const photo = e.target.closest('[data-photo]');
    if (photo) { openPhoto(Number(photo.dataset.photo)); return; }
    const accf = e.target.closest('[data-accf]');
    if (accf) { accFilter = accf.dataset.accf; refreshAccepted(); return; }
    const accp = e.target.closest('[data-accpause]');
    if (accp) { accPaused = !accPaused; const m = $('.marquee'); if (m) m.dataset.paused = String(accPaused); accp.setAttribute('aria-pressed', String(accPaused)); accp.textContent = accPaused ? t('a_play') : t('a_pause'); return; }
    const acc = e.target.closest('[data-acc]');
    if (acc) { const a = accList()[Number(acc.dataset.acc)]; if (a) openImage(a.src, `${a.name_en} · ${L(a, 'program')} · ${a.university}`); return; }
    const rstep = e.target.closest('[data-revstep]');
    if (rstep) { goReview(revIdx + Number(rstep.dataset.revstep)); return; }
    const rdot = e.target.closest('[data-revdot]');
    if (rdot) { goReview(Number(rdot.dataset.revdot)); return; }
    const rev = e.target.closest('[data-rev]');
    if (rev && !(rev.closest('.cf') && rev.closest('.cf').dataset.swiped)) {
      const i = Number(rev.dataset.rev);
      if (i === revIdx) { const r = revList()[i]; if (r) openImage(r.src, L(r, 'alt')); } else goReview(i);
      return;
    }
    const tab = e.target.closest('.tab');
    if (tab) { $$('.tab').forEach((x) => x.setAttribute('aria-selected', String(x === tab))); $('#typepanel').innerHTML = typePanel(tab.dataset.type); return; }
    if (e.target.closest('[data-privacy]') && !e.target.closest('#leadform')) { openPrivacy(); return; }
    if (e.target.closest('#leadform')) onFormClick(e);
  });
  document.addEventListener('input', (e) => { if (e.target.closest('#leadform')) onFormInput(e); });
  document.addEventListener('change', (e) => { if (e.target.closest('#leadform') && e.target.type === 'checkbox') onFormInput(e); });
  document.addEventListener('submit', (e) => { if (e.target.id === 'leadform') submit(e); });
  document.addEventListener('keydown', (e) => {
    if ((e.key === 'Enter' || e.key === ' ') && e.target.matches && e.target.matches('[data-acc]')) { e.preventDefault(); e.target.click(); return; }
    if (e.key === 'Enter' && e.target.closest('#leadform') && e.target.tagName === 'INPUT' && F.step < STEP_COUNT - 1) { e.preventDefault(); next(); }
  });
  window.addEventListener('scroll', queueSync, { passive: true });
  let w = window.innerWidth, h = window.innerHeight;
  window.addEventListener('resize', () => {
    if (Math.abs(window.innerWidth - w) < 40 && Math.abs(window.innerHeight - h) < 120) return;
    w = window.innerWidth; h = window.innerHeight;
    sizeCylinder();
    layoutReviews();
    syncScene(true);
  });
  window.addEventListener('hashchange', () => setTimeout(() => syncScene(), 60));
  document.addEventListener('visibilitychange', () => { if (!document.hidden) syncScene(true); });
}

// A saved draft may point at items the sheet has since hidden: drop them so they are never sent.
function pruneDraft() {
  const has = (list, id) => list.some((x) => x.id === id);
  F.groups = F.groups.filter((g) => has(C.majorGroups, g));
  F.majors = F.majors.filter((m) => has(C.majors, m));
  F.unis = F.unis.filter((u) => has(C.universities, u));
  ['who', 'stage', 'system', 'degree', 'grades', 'english', 'budget', 'intake', 'recognition', 'funding', 'country', 'city', 'mode', 'time'].forEach((k) => {
    const list = k === 'city' ? 'city_' + F.country : k;
    if (F[k] && !C.options.some((o) => o.list === list && o.id === F[k])) F[k] = '';
  });
  if (F.consultant && F.consultant !== 'any' && !has(C.team, F.consultant)) F.consultant = '';
}

async function boot() {
  $('#preloader-text').textContent = t('loading');
  await loadConfig();
  pruneDraft();
  render();
  bind();
  const canvas = $('#world');
  world = createWorld(canvas, { reduced });
  refreshPlace(true);
  window.__rihla = { debug: () => (world ? world.debug() : null), scene: () => document.body.dataset.scene, lang: () => lang };
  syncScene(true);
  const pre = $('#preloader');
  pre.classList.add('done');
  setTimeout(() => pre.remove(), 900);
  if (location.hash) { const el = document.getElementById(location.hash.slice(1)); if (el) setTimeout(() => { el.scrollIntoView(); syncScene(true); }, 50); }
}

if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot); else boot();
