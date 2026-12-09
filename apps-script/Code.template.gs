/** @OnlyCurrentDoc */
/**
 * Study in Malaysia: the Google Sheet is both the leads database and the site's control panel.
 *
 * - doGet  ?action=config  -> the site reads texts, universities, majors, options, team and public settings.
 * - doPost (lead JSON)     -> one new row in "Leads", a lead score, an assigned consultant and an email alert.
 * - Rows marked "مخفي" in the "visible" column disappear from the site within a few minutes.
 *
 * First run: open Extensions > Apps Script, paste this file, run setup() once, then Deploy > New deployment >
 * Web app (Execute as: Me, Who has access: Anyone). Paste the web-app URL into assets/js/config.js.
 */

const SHOW = 'ظاهر';
const HIDE = 'مخفي';
const YES = 'نعم';
const NO = 'لا';
const CACHE_KEY = 'rihla_config_v1';
const CACHE_SECONDS = 300;

const LEAD_STATUSES = ['جديد', 'تم التواصل', 'لم يرد', 'استشارة محجوزة', 'تمت الاستشارة', 'جمع الأوراق', 'تم التقديم', 'قبول مبدئي', 'سجّل ودفع', 'غير مهتم'];
const SCORES = ['ساخن', 'دافئ', 'بارد'];

// Stable column keys: the CRM syncs on these, so add new columns at the end and never rename.
const LEAD_COLUMNS = [
  ['lead_id', 'رقم الطلب'], ['created_at', 'تاريخ التسجيل'], ['status', 'الحالة'], ['assigned_to', 'المستشار المسؤول'],
  ['score', 'التقييم'], ['score_points', 'نقاط التقييم'], ['next_followup', 'موعد المتابعة القادم'], ['notes', 'ملاحظات'],
  ['who', 'مين عبّى النموذج'], ['full_name', 'الاسم'], ['student_name', 'اسم الطالب'], ['phone', 'الجوال'], ['whatsapp', 'واتساب'],
  ['email', 'البريد'], ['city', 'المدينة'], ['stage', 'المرحلة'], ['degree', 'الدرجة المطلوبة'], ['grades', 'النسبة'],
  ['english', 'الإنجليزي'], ['major_groups', 'المجالات'], ['majors', 'التخصصات'], ['uni_target', 'عنده جامعة معينة'],
  ['universities', 'الجامعات'], ['budget', 'الميزانية'], ['intake', 'موعد البدء'], ['recognition', 'أهمية المعادلة'],
  ['funding', 'التمويل'], ['consult_mode', 'طريقة الاستشارة'], ['best_time', 'أفضل وقت'], ['preferred_consultant', 'المستشار المفضّل'],
  ['lang', 'لغة الموقع'], ['utm_source', 'المصدر'], ['utm_medium', 'الوسيط'], ['utm_campaign', 'الحملة'], ['utm_content', 'محتوى الإعلان'],
  ['ref', 'رمز الإحالة'], ['landing_page', 'صفحة الدخول'], ['referrer', 'الموقع المحيل'], ['device', 'الجهاز'],
  ['consent', 'الموافقة'], ['consent_at', 'وقت الموافقة'], ['updated_at', 'آخر تحديث'], ['raw_json', 'البيانات الخام'],
  ['curriculum', 'نظام الشهادة الثانوية'],
  ['city_detail', 'المدينة أو الدولة (مكتوبة)'], ['wa_template', 'قالب رسالة الواتساب'], ['whatsapp_link', 'رابط واتساب برسالة جاهزة'],
  ['report_sent', 'دخل في التقرير اليومي'], ['country', 'الدولة'], ['source_code', 'كود المصدر']
];

// The config tabs: [sheet name, columns, Arabic description]. Seed rows come from the site's content.js.
const CONFIG_SHEETS = {
  Settings: { cols: ['key', 'value', 'description'], note: 'إعدادات عامة: رقم الواتساب، الإيميل، رابط الحجز، أكواد التتبع.' },
  Texts: { cols: ['key', 'ar', 'en'], note: 'كل نصوص الموقع بالعربي والإنجليزي. عدّل النص، وما تغيّر عمود key.' },
  UniversityTypes: { cols: ['id', 'ar', 'en', 'desc_ar', 'desc_en', 'cost_ar', 'cost_en', 'fit_ar', 'fit_en', 'visible', 'order'], note: 'أنواع الجامعات في قسم «الجامعة».' },
  Universities: { cols: ['id', 'short', 'name_ar', 'name_en', 'type', 'badge_ar', 'badge_en', 'visible', 'order'], note: 'الجامعات في الموقع والنموذج. type لازم يكون واحد من: public, glc, private, branch.' },
  MajorGroups: { cols: ['id', 'ar', 'en', 'icon', 'visible', 'order'], note: 'المجالات الكبيرة (الهندسة، الطب…).' },
  Majors: { cols: ['id', 'group', 'ar', 'en', 'visible', 'order'], note: 'التخصصات تحت كل مجال. group = id المجال.' },
  Options: { cols: ['list', 'id', 'ar', 'en', 'visible', 'order'], note: 'خيارات أسئلة النموذج (الميزانية، مواعيد البدء، المدن…).' },
  Team: { cols: ['id', 'name_ar', 'name_en', 'role_ar', 'role_en', 'whatsapp', 'email', 'receives_leads', 'visible', 'order'], note: 'فريقك. receives_leads = نعم يعني يستلم عملاء بالتناوب.' },
  Gallery: { cols: ['id', 'src', 'caption_ar', 'caption_en', 'visible', 'order'], note: 'صور معرض «من رحلات طلابنا». src = رابط مباشر للصورة (يبدأ بـ https).' },
  Accepted: { cols: ['id', 'src', 'name_en', 'program_ar', 'program_en', 'university', 'visible', 'order'], note: 'قائمة «قبولات طلابنا». src = رابط مباشر للصورة (https) أو مسار داخل الموقع يبدأ بـ assets/img/' },
  Testimonials: { cols: ['id', 'src', 'alt_ar', 'alt_en', 'visible', 'order'], note: 'صور تقييمات العملاء. src = رابط مباشر للصورة (https) أو مسار يبدأ بـ assets/img/' }
};
const PUBLIC_SETTINGS = ['whatsapp_number', 'booking_url', 'office_map_url', 'instagram_url', 'youtube_url', 'snapchat_url', 'tiktok_url', 'ga4_id', 'meta_pixel_id', 'snap_pixel_id', 'response_promise_hours', 'google_rating', 'google_reviews'];
const SETTING_NOTES = {
  whatsapp_number: 'رقم الواتساب اللي يستقبل العملاء، بالصيغة الدولية بدون + (مثال 9665XXXXXXXX)',
  notify_emails: 'الإيميلات اللي يوصلها تنبيه بكل عميل جديد، افصل بينها بفاصلة (خاص، ما يظهر في الموقع)',
  booking_url: 'رابط حجز المواعيد (Google Calendar أو Calendly). لو فاضي يختفي زر الحجز',
  office_map_url: 'رابط موقع المكتب على الخريطة',
  instagram_url: 'رابط إنستجرام', youtube_url: 'رابط يوتيوب', snapchat_url: 'رابط سناب شات', tiktok_url: 'رابط تيك توك',
  ga4_id: 'Google Analytics 4 (G-XXXX)', meta_pixel_id: 'Meta Pixel ID', snap_pixel_id: 'Snap Pixel ID',
  response_promise_hours: 'خلال كم ساعة نوعد العميل نتواصل معه',
  google_rating: 'تقييم المكتب على خرائط Google (مثال 4.9). لو فاضي يختفي من الموقع',
  google_reviews: 'عدد التقييمات على خرائط Google',
  wa_signature_ar: 'التوقيع في آخر رسالة الواتساب العربية (خاص)',
  wa_signature_en: 'التوقيع في آخر رسالة الواتساب الإنجليزية (خاص)',
  digest_hour: 'ساعة إرسال التقرير اليومي بتوقيت الرياض (0 إلى 23). بعد التعديل شغّل من القائمة: فعّل التقرير اليومي'
};
const IMG_SRC = /^(https:\/\/|assets\/img\/)[^\s"'<>()]+$/;

const SEED = /*__SEED__*/ {};

/* ------------------------------------------------------------------ */
/* Menu and triggers                                                   */
/* ------------------------------------------------------------------ */
function onOpen() {
  SpreadsheetApp.getUi().createMenu('🎓 الموقع')
    .addItem('تجهيز الشيت (أول مرة فقط)', 'setup')
    .addItem('حدّث الموقع الآن', 'clearSiteCache')
    .addItem('أرسل إيميل تجربة', 'testEmail')
    .addSeparator()
    .addItem('أرسل تقرير العملاء الجدد الآن', 'sendDailyReport')
    .addItem('فعّل التقرير اليومي', 'installDailyReport')
    .addToUi();
}

function onEdit(e) {
  try {
    const sh = e.range.getSheet(), name = sh.getName();
    if (CONFIG_SHEETS[name]) { CacheService.getScriptCache().remove(CACHE_KEY); return; }
    if (name === 'Leads' && e.range.getRow() > 1) {
      const col = headerIndex_(sh)['updated_at'];
      if (col && e.range.getColumn() !== col) sh.getRange(e.range.getRow(), col, e.range.getNumRows(), 1).setValue(new Date());
    }
  } catch (err) { /* never block an edit */ }
}

function clearSiteCache() {
  CacheService.getScriptCache().remove(CACHE_KEY);
  SpreadsheetApp.getActive().toast('تم. الموقع بيسحب التعديلات الجديدة خلال دقائق.', 'الموقع', 5);
}

/* ------------------------------------------------------------------ */
/* Web app                                                             */
/* ------------------------------------------------------------------ */
function doGet(e) {
  const action = (e && e.parameter && e.parameter.action) || 'config';
  if (action === 'ping') return json_({ ok: true, time: new Date().toISOString() });
  const cache = CacheService.getScriptCache();
  const hit = cache.get(CACHE_KEY);
  if (hit) return ContentService.createTextOutput(hit).setMimeType(ContentService.MimeType.JSON);
  const cfg = buildConfig_();
  const body = JSON.stringify(cfg);
  if (body.length < 90000) cache.put(CACHE_KEY, body, CACHE_SECONDS);
  return ContentService.createTextOutput(body).setMimeType(ContentService.MimeType.JSON);
}

function doPost(e) {
  let data;
  const raw = (e && e.postData && e.postData.contents) || '';
  if (raw.length > 20000) return json_({ ok: false, error: 'too_large' });
  try { data = clean_(JSON.parse(raw)); } catch (err) { return json_({ ok: false, error: 'bad_json' }); }
  if (data.hp) return json_({ ok: true, id: data.lead_id || '' }); // bot trap: pretend success, store nothing
  const name = String(data.full_name || '').trim(), phone = String(data.phone || '').replace(/\D/g, '');
  if (name.length < 2 || phone.length < 8 || phone.length > 15 || !data.consent) return json_({ ok: false, error: 'invalid' });

  // Flood guard: one phone can send a few requests per 10 minutes; past a global burst, rows are kept but emails pause.
  const cache = CacheService.getScriptCache();
  // Fixed 10-minute windows (the key changes every window), so steady spam cannot keep a counter alive forever.
  const win = Math.floor(Date.now() / 600000);
  const perPhone = Number(cache.get('rl_' + win + '_' + phone) || 0);
  if (perPhone >= 3) return json_({ ok: false, error: 'throttled' });
  cache.put('rl_' + win + '_' + phone, String(perPhone + 1), 660);
  const burst = Number(cache.get('rl_all_' + win) || 0);
  cache.put('rl_all_' + win, String(burst + 1), 660);

  const lock = LockService.getScriptLock();
  if (!lock.tryLock(10000)) return json_({ ok: false, error: 'busy' });
  let row, assigned, msg, ss, id, scored, released = false;
  try {
    ss = SpreadsheetApp.getActive();
    const sh = ss.getSheetByName('Leads') || setupLeads_(ss);
    let idx = headerIndex_(sh);
    // Sheets made before the source-code column get it on the first new lead.
    if (!idx.source_code && sh.getLastColumn() > 0) { sh.getRange(1, sh.getLastColumn() + 1).setValue('source_code'); idx = headerIndex_(sh); }
    id = String(data.lead_id || '').replace(/[^A-Za-z0-9-]/g, '').slice(0, 24) || makeId_();
    // The same submission sent twice (double tap, retry) keeps one row.
    if (sh.getLastRow() > 1) {
      const n = sh.getLastRow() - 1;
      const ids = sh.getRange(2, idx.lead_id, n, 1).getValues().map((r) => String(r[0]));
      const at = ids.indexOf(id);
      if (at !== -1) {
        // Same id and same phone = a retry of the same lead. Same id from another phone = a new lead with a fresh id.
        const prev = String(sh.getRange(at + 2, idx.phone).getValue()).replace(/\D/g, '');
        if (prev === phone) {
          // The optional details the visitor adds after sending the short form update the same row.
          if (data.update) {
            const up = updateLead_(ss, sh, idx, at + 2, data);
            lock.releaseLock(); released = true;
            // A second email with everything the visitor added, and the WhatsApp message rebuilt with all the answers.
            try { if (burst < 30 && MailApp.getRemainingDailyQuota() > 8) notifyUpdate_(ss, up.row, up.assigned, up.msg); } catch (err) { console.error('update notify failed', err); }
            return json_({ ok: true, id: id, updated: true });
          }
          return json_({ ok: true, id: id, duplicate: true });
        }
        id = makeId_();
      }
    }
    const team = readRows_(ss, 'Team').filter((m) => m.visible !== HIDE);
    assigned = assign_(team, data.preferred_consultant);
    scored = score_(data);
    // Labels are rebuilt here from the sheet's own lists: nothing the browser sends ends up as free text in a message.
    data.labels = labels_(ss, data, 'ar');
    data.labels_en = labels_(ss, data, 'en');
    const lb = data.labels;
    const now = new Date();
    row = {
      lead_id: id, created_at: now, status: LEAD_STATUSES[0], assigned_to: assigned ? assigned.name_ar : '',
      score: scored.label, score_points: scored.points, next_followup: '', notes: '',
      who: lb.who || data.who, full_name: name, student_name: data.student_name || '', phone: '+' + phone,
      whatsapp: data.whatsapp ? '+' + String(data.whatsapp).replace(/\D/g, '') : '', email: data.email || '', city: lb.city || data.city, country: lb.country || data.country || '',
      stage: lb.stage || data.stage, curriculum: lb.curriculum || data.curriculum || '', degree: lb.degree || data.degree, grades: lb.grades || data.grades, english: lb.english || data.english,
      major_groups: lb.major_groups || (data.major_groups || []).join(', '), majors: lb.majors || (data.majors || []).join(', '),
      uni_target: lb.uni_target || data.uni_target, universities: lb.universities || (data.universities || []).join(', '),
      budget: lb.budget || data.budget, intake: lb.intake || data.intake, recognition: lb.recognition || data.recognition,
      funding: lb.funding || data.funding, consult_mode: lb.consult_mode || data.consult_mode, best_time: lb.best_time || data.best_time,
      preferred_consultant: lb.preferred_consultant || data.preferred_consultant, lang: data.lang,
      utm_source: data.utm_source, utm_medium: data.utm_medium, utm_campaign: data.utm_campaign, utm_content: data.utm_content,
      ref: data.ref, landing_page: data.landing_page, referrer: data.referrer, device: data.device,
      consent: YES, consent_at: data.consent_at, updated_at: now,
      raw_json: JSON.stringify(stripLabels_(data)).slice(0, 45000),
      city_detail: String(data.city_detail || '').slice(0, 80),
      source_code: data.source_code || ''
    };
    msg = buildWaMessage_(data, row, assigned);
    row.wa_template = msg.key;
    row.wa_url = waUrl_(row.whatsapp || row.phone, msg.text);
    row.whatsapp_link = row.wa_url;
    row.report_sent = '';
    const width = sh.getLastColumn();
    const values = new Array(width).fill('');
    // The WhatsApp link is built here (always https://wa.me/...) and can be longer than safe_'s cut-off.
    Object.keys(row).forEach((k) => { if (idx[k]) values[idx[k] - 1] = k === 'whatsapp_link' ? String(row[k]).slice(0, 40000) : safe_(row[k]); });
    sh.appendRow(values);
    SpreadsheetApp.flush();
    lock.releaseLock(); released = true;
  } finally {
    if (!released) lock.releaseLock();
  }
  // Email outside the lock; keep a reserve of the daily mail quota for the daily report.
  try {
    if (burst < 30 && MailApp.getRemainingDailyQuota() > 8) notify_(ss, row, assigned, msg);
  } catch (err) { console.error('notify failed', err); }
  return json_({ ok: true, id: id, score: scored.label, whatsapp: (assigned && assigned.whatsapp) || settings_().whatsapp_number || '' });
}

// Writes the optional answers sent after the short form into the lead's existing row (empty answers never erase anything).
function updateLead_(ss, sh, idx, rowNum, data) {
  data.labels = labels_(ss, data, 'ar');
  data.labels_en = labels_(ss, data, 'en');
  const lb = data.labels, scored = score_(data);
  const set = {
    curriculum: lb.curriculum, degree: lb.degree, grades: lb.grades, english: lb.english,
    major_groups: lb.major_groups, majors: data.majors.length ? lb.majors : '',
    budget: lb.budget, intake: lb.intake, recognition: lb.recognition, funding: lb.funding,
    city: lb.city, country: lb.country, city_detail: String(data.city_detail || '').slice(0, 80),
    consult_mode: lb.consult_mode, best_time: lb.best_time, email: data.email,
    score: scored.label, score_points: scored.points, updated_at: new Date(),
    raw_json: JSON.stringify(stripLabels_(data)).slice(0, 45000)
  };
  Object.keys(set).forEach((k) => { if (idx[k] && set[k] !== '' && set[k] !== undefined && set[k] !== null) sh.getRange(rowNum, idx[k]).setValue(safe_(set[k])); });
  // The whole row as it is now, for the update email and the new WhatsApp message.
  const vals = sh.getRange(rowNum, 1, 1, sh.getLastColumn()).getValues()[0];
  const row = {}; Object.keys(idx).forEach((k) => { row[k] = vals[idx[k] - 1]; });
  const team = readRows_(ss, 'Team');
  const assigned = team.find((m) => m.name_ar && m.name_ar === row.assigned_to) || null;
  const msg = buildWaMessage_(data, row, assigned);
  row.wa_template = msg.key;
  row.wa_url = waUrl_(row.whatsapp || row.phone, msg.text);
  row.whatsapp_link = row.wa_url;
  if (idx.wa_template) sh.getRange(rowNum, idx.wa_template).setValue(safe_(msg.key));
  if (idx.whatsapp_link) sh.getRange(rowNum, idx.whatsapp_link).setValue(String(row.wa_url).slice(0, 40000));
  SpreadsheetApp.flush();
  return { row: row, assigned: assigned, msg: msg };
}

// Shapes the incoming JSON: short strings, ids made of safe characters, lists as arrays of ids.
function clean_(d) {
  if (!d || typeof d !== 'object' || Array.isArray(d)) throw new Error('bad');
  const out = {};
  const str = (v, n) => String(v === undefined || v === null ? '' : v).replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, n);
  const id = (v) => str(v, 40).replace(/[^\w-]/g, '');
  const ids = (v) => (Array.isArray(v) ? v : []).map(id).filter(String).slice(0, 25);
  ['lead_id', 'lang', 'country', 'who', 'stage', 'curriculum', 'degree', 'grades', 'english', 'uni_target', 'budget', 'intake', 'recognition', 'funding', 'city', 'consult_mode', 'best_time', 'preferred_consultant', 'device'].forEach((k) => { out[k] = id(d[k]); });
  ['major_groups', 'majors', 'universities'].forEach((k) => { out[k] = ids(d[k]); });
  ['full_name', 'student_name', 'city_detail'].forEach((k) => { out[k] = str(d[k], 80); });
  out.phone = str(d.phone, 20); out.whatsapp = str(d.whatsapp, 20); out.email = str(d.email, 120);
  if (out.email && !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(out.email)) out.email = '';
  ['utm_source', 'utm_medium', 'utm_campaign', 'utm_content', 'ref', 'consent_at'].forEach((k) => { out[k] = str(d[k], 120); });
  ['landing_page', 'referrer'].forEach((k) => { out[k] = str(d[k], 300); });
  out.consent = d.consent === true;
  out.update = d.update === true;
  out.source_code = str(d.source_code, 40).replace(/[^\w-]/g, '');
  out.hp = str(d.hp, 50);
  return out;
}

// Human labels for every answer, read from the sheet's lists (so they always match what the site shows).
function labels_(ss, d, lang) {
  const en = lang === 'en';
  const pick = (r) => String((en ? r.en : r.ar) || r.ar || r.en || '');
  const opts = {};
  readRows_(ss, 'Options').forEach((r) => { (opts[r.list] = opts[r.list] || {})[r.id] = pick(r); });
  const one = (list, v) => (v && opts[list] && opts[list][v]) || '';
  const many = (name, vals, f) => { const rows = readRows_(ss, name); return vals.map((v) => { const r = rows.find((x) => x.id === v); return r ? f(r) : ''; }).filter(String).join('، '); };
  const team = readRows_(ss, 'Team').find((m) => m.id === d.preferred_consultant);
  // Country, then its city ("Other" adds what the visitor typed): e.g. «مصر · الإسكندرية».
  const country = one('country', d.country), cityName = d.country ? one('city_' + d.country, d.city) : one('city', d.city);
  const typed = (d.city === 'other' || d.country === 'other') ? d.city_detail : '';
  const city = [country, d.city === 'other' ? '' : cityName, typed].filter(String).join(' · ');
  return {
    who: one('who', d.who), stage: one('stage', d.stage), curriculum: one('system', d.curriculum), degree: one('degree', d.degree),
    grades: one('grades', d.grades), english: one('english', d.english),
    major_groups: many('MajorGroups', d.major_groups, pick),
    majors: d.majors.indexOf('not_sure') !== -1 ? (en ? 'Not sure yet' : 'لم أحدد بعد') : many('Majors', d.majors, pick),
    universities: many('Universities', d.universities, (r) => String(r.short || r.name_en || r.id)),
    uni_target: d.uni_target === 'yes' ? (en ? 'Yes' : 'نعم') : (en ? 'No, needs suggestions' : 'لا، يحتاج إلى ترشيح'),
    budget: one('budget', d.budget), intake: one('intake', d.intake), recognition: one('recognition', d.recognition), funding: one('funding', d.funding),
    city: city, country: country,
    consult_mode: one('mode', d.consult_mode), best_time: one('time', d.best_time),
    preferred_consultant: team ? String((en ? team.name_en : team.name_ar) || team.name_ar) : (en ? 'Anyone' : 'أي مستشار')
  };
}

/* ------------------------------------------------------------------ */
/* Lead logic                                                          */
/* ------------------------------------------------------------------ */
function score_(d) {
  const pts = { intake: { '2027_02': 30, '2027_09': 22, '2028': 8, unsure: 5 },
    budget: { '60p': 20, '35_60': 18, '20_35': 14, lt20: 6, unknown: 4 },
    who: { parent: 10, graduate: 8, student: 5 },
    grades: { '90p': 10, '80_89': 8, '70_79': 5, lt70: 2, na: 4 },
    english: { ielts6: 8, ielts55: 6, good: 4, weak: 2 },
    consult_mode: { office: 5, online: 4, call: 3, whatsapp: 2 },
    stage: { g12: 5, hs_grad: 5, bachelor: 5, uni_student: 4, master: 4, g11: 1 } };
  let p = 0;
  Object.keys(pts).forEach((k) => { p += pts[k][d[k]] || 0; });
  if (d.uni_target === 'yes') p += 6;
  if (d.email) p += 3;
  // Any intake id that is not in the table (new intakes added in the sheet) counts as "soon".
  if (d.intake && pts.intake[d.intake] === undefined) p += 20;
  const label = p >= 65 ? SCORES[0] : p >= 40 ? SCORES[1] : SCORES[2];
  return { points: p, label: label };
}

function assign_(team, preferred) {
  const pool = team.filter((m) => m.receives_leads === true);
  if (preferred && preferred !== 'any') {
    const m = pool.find((x) => x.id === preferred);
    if (m) return m;
  }
  if (!pool.length) return null;
  const props = PropertiesService.getScriptProperties();
  const n = Number(props.getProperty('rr') || 0);
  props.setProperty('rr', String(n + 1));
  return pool[n % pool.length];
}

/* ------------------------------------------------------------------ */
/* WhatsApp message: one ready message per lead, built from its answers */
/* ------------------------------------------------------------------ */
let SETTINGS_MEMO_ = null;
function settings_() { if (!SETTINGS_MEMO_) SETTINGS_MEMO_ = readSettings_(SpreadsheetApp.getActive()); return SETTINGS_MEMO_; }

function waUrl_(number, text) {
  const n = String(number || '').replace(/\D/g, '');
  return n ? 'https://wa.me/' + n + '?text=' + encodeURIComponent(text) : '';
}

/**
 * Picks the right wording for every scenario in the form and returns { key, text }.
 * key lists the scenario parts (who | major | university | intake | english | mode) so the team can filter by it.
 */
function buildWaMessage_(data, row, assigned) {
  const en = data.lang === 'en';
  const lb = (en ? data.labels_en : data.labels) || data.labels || {};
  const s = settings_();
  const T = (ar, eng) => (en ? eng : ar);
  const first = String(row.full_name || '').trim().split(/\s+/)[0] || '';
  const student = String(data.student_name || '').trim();
  const cons = assigned ? String((en ? assigned.name_en : assigned.name_ar) || assigned.name_ar || '') : '';
  const who = data.who || 'student', parent = who === 'parent', post = who === 'graduate' || ['master', 'phd'].indexOf(data.degree) !== -1;
  const notSure = (data.majors || []).indexOf('not_sure') !== -1 || !(data.majors || []).length;
  const uniYes = data.uni_target === 'yes' && (data.universities || []).length;
  const knownIntake = ['2027_02', '2027_09', '2028', 'unsure'];
  const intake = data.intake === '2027_02' || (data.intake && knownIntake.indexOf(data.intake) === -1) ? 'soon' : data.intake === '2027_09' ? 'normal' : data.intake ? 'later' : 'none';
  const eng = data.english === 'weak' ? 'weak' : data.english === 'good' ? 'no-cert' : data.english ? 'ielts' : 'none';
  const mode = data.consult_mode || 'whatsapp';
  const city = row.city_detail || String(lb.city || '').split(' · ').pop();
  const outside = data.country ? !(data.country === 'sa' && data.city === 'riyadh') : !!data.city && data.city !== 'riyadh';
  const time = lb.best_time ? T(' (' + lb.best_time + ')', ' (' + lb.best_time + ')') : '';
  const key = [who, notSure ? 'major-open' : 'major-set', uniYes ? 'uni-set' : 'uni-suggest', 'intake-' + intake, 'eng-' + eng, mode + (outside ? '-outside' : '')].join(' | ');

  const L = [];
  L.push(T('السلام عليكم ' + first + ' 👋', 'Hello ' + first + ' 👋'));
  L.push(cons
    ? T('معك ' + cons + ' من فريق «الدراسة في ماليزيا» · Pioneer الرياض.', 'This is ' + cons + ' from the Study in Malaysia team at Pioneer Riyadh.')
    : T('معك فريق «الدراسة في ماليزيا» · Pioneer الرياض.', 'This is the Study in Malaysia team at Pioneer Riyadh.'));
  L.push(T('وصلنا طلب استشارتكم المجانية من موقعنا (رقم الطلب ' + row.lead_id + ')، وشكرًا لثقتكم بنا.',
    'We received your free consultation request from our website (request ' + row.lead_id + '). Thank you for trusting us.'));
  L.push('');
  L.push(parent && student
    ? T('راجعت بيانات ' + student + '، وهذا ملخص ما اخترتموه:', 'I went through ' + student + "'s details. Here is a summary of what you chose:")
    : T('راجعت بياناتكم، وهذا ملخص ما اخترتموه:', 'I went through your details. Here is a summary of what you chose:'));
  L.push(T('📋 *ملخص الطلب*', '📋 *Your request*'));
  const add = (ar, e, v) => { if (v) L.push('• ' + T(ar, e) + ': ' + v); };
  add('مقدّم الطلب', 'Submitted by', lb.who);
  if (student) add('اسم الطالب', 'Student', student);
  add('المرحلة الحالية', 'Current stage', lb.stage);
  add('نظام الشهادة', 'Certificate', lb.curriculum);
  add('الدرجة المطلوبة', 'Degree', lb.degree);
  add('النسبة', 'Grades', lb.grades);
  add('الإنجليزي', 'English', lb.english);
  add('المجال', 'Field', lb.major_groups);
  add('التخصص', 'Major', lb.majors);
  add('الجامعات', 'Universities', uniYes ? lb.universities : T('نرشّح لكم الأنسب', 'we will suggest the best fit'));
  add('الميزانية السنوية', 'Yearly budget', lb.budget);
  add('موعد البدء', 'Start date', lb.intake);
  add('المعادلة', 'Recognition at home', lb.recognition);
  add('التمويل', 'Funding', lb.funding);
  add('المدينة', 'City', city);
  add('طريقة الاستشارة', 'Consultation', [lb.consult_mode, lb.best_time].filter(String).join(' · '));
  L.push('');
  L.push(T('💡 *خطوتنا القادمة معكم*', '💡 *Our next step together*'));

  const majors = lb.majors || '';
  if (notSure) L.push(T('• لم يُحدَّد التخصص بعد، وهذا طبيعي. في الاستشارة نساعدكم على الاختيار حسب الميول والنسبة وفرص العمل.',
    '• No major chosen yet, which is completely normal. In the consultation we help you choose by interests, grades and job prospects.'));
  else if (uniYes) L.push(T('• سنراجع شروط القبول والرسوم الحالية لتخصص ' + majors + ' في ' + lb.universities + '، ونرسل لكم مقارنة واضحة.',
    '• We will check the current entry requirements and fees for ' + majors + ' at ' + lb.universities + ' and send you a clear comparison.'));
  else L.push(T('• سنرشّح لكم أنسب الجامعات المعتمدة لتخصص ' + majors + ' حسب النسبة والميزانية.',
    '• We will shortlist the best accredited universities for ' + majors + ' based on grades and budget.'));

  if (post) L.push(T('• لبرامج الدراسات العليا نراجع معكم المؤهل السابق والمعدل ومتطلبات كل برنامج (بحثي أو مقررات).',
    '• For postgraduate programmes we review your previous degree, GPA and each programme’s requirements (research or coursework).'));
  else if (data.stage === 'g11') L.push(T('• الطالب في الصف الثاني الثانوي، وهذا أفضل وقت للتخطيط المبكر واختيار المسار بهدوء.',
    '• Being in Grade 11 is the best time to plan early and choose the path calmly.'));
  if (lb.curriculum && data.curriculum && data.curriculum !== 'arabic') L.push(T('• شهادة ' + lb.curriculum + ' مقبولة في الجامعات الماليزية، وسنوضح لكم ما يلزم لمعادلتها.',
    '• The ' + lb.curriculum + ' is accepted by Malaysian universities; we will explain what is needed for it.'));
  if (data.grades === 'lt70') L.push(T('• توجد مسارات مناسبة (الدبلوم أو السنة التأسيسية) توصل إلى البكالوريوس نفسه.',
    '• There are good routes (diploma or foundation year) that lead to the same bachelor’s degree.'));

  if (eng === 'weak') L.push(T('• بخصوص الإنجليزي: لا داعي للقلق، فأغلب الجامعات توفر برنامج لغة أو سنة تأسيسية قبل البدء، وسنقترح الأنسب.',
    '• About English: no worries, most universities offer an English programme or foundation year first. We will suggest the best one.'));
  else if (eng === 'no-cert') L.push(T('• مستوى الإنجليزي جيد، وسنوضح الجامعات التي تقبل اختبارها الداخلي بدل IELTS.',
    '• Your English is good; we will point out universities that accept their own test instead of IELTS.'));
  else if (eng === 'ielts') L.push(T('• مستوى الإنجليزي (' + lb.english + ') يفتح القبول المباشر في أغلب الجامعات.',
    '• Your English level (' + lb.english + ') opens direct entry at most universities.'));

  if (intake === 'soon') L.push(T('• بما أن موعد البدء قريب (' + lb.intake + ')، يُفضَّل أن نبدأ تجهيز الأوراق هذا الأسبوع لنلحق مواعيد القبول والتأشيرة.',
    '• Your start date is close (' + lb.intake + '), so it is best to start the paperwork this week to meet admission and visa deadlines.'));
  else if (intake === 'normal') L.push(T('• موعد ' + lb.intake + ' مناسب جدًا ويمنحنا وقتًا كافيًا لتجهيز الملف بهدوء.',
    '• ' + lb.intake + ' is a great target and gives us enough time to prepare the file calmly.'));
  else if (data.intake === 'unsure') L.push(T('• سنساعدكم على اختيار أنسب موعد بدء حسب جاهزية الأوراق ومواعيد الجامعات.', '• We will help you pick the best start date based on your documents and university deadlines.'));
  else if (intake === 'later') L.push(T('• لديكم وقت كافٍ، وسنضع خطة زمنية واضحة لكل خطوة.', '• You have plenty of time; we will set a clear timeline for every step.'));

  if (data.recognition === 'yes') L.push(T('• وبما أن المعادلة مهمة لكم، سنركّز على الجامعات والتخصصات المعترف بها من وزارة التعليم.',
    '• Since recognition matters to you, we will focus on universities and majors recognised by the Ministry of Education.'));
  if (data.funding === 'scholarship' || data.funding === 'employer') L.push(T('• وبخصوص التمويل (' + lb.funding + ')، سنوضح المستندات التي تطلبها الجهة الراعية.',
    '• For funding (' + lb.funding + '), we will list the documents the sponsor will ask for.'));

  L.push('');
  if (mode === 'office' && outside) L.push(T('يسعدنا استقبالكم في مكتبنا بالرياض، وإن كان الحضور صعبًا من ' + city + ' نرتّبها أونلاين بالجودة نفسها. أيهما يناسبكم' + time + '؟',
    'We would love to see you at our Riyadh office, and if travelling from ' + city + ' is hard we can do it online just as well. Which suits you' + time + '?'));
  else if (mode === 'office') L.push(T('يسعدنا استقبالكم في مكتبنا بالرياض. أرسلوا لي اليوم المناسب' + time + ' وأثبّت لكم الموعد.',
    'We would love to see you at our Riyadh office. Send me the day that suits you' + time + ' and I will book it.'));
  else if (mode === 'online') L.push(T('نرتّب لكم اجتماعًا أونلاين (Google Meet أو Zoom) مدته 20 إلى 30 دقيقة. أي يوم يناسبكم' + time + '؟',
    'We will set up a 20 to 30 minute online meeting (Google Meet or Zoom). Which day suits you' + time + '?'));
  else if (mode === 'call') L.push(T('سأتصل بكم في الوقت الذي اخترتموه' + time + '. هل هذا الرقم هو الأنسب للاتصال؟',
    'I will call you at the time you chose' + time + '. Is this the best number to reach you?'));
  else L.push(T('نكمل هنا على واتساب. لنبدأ: هل يمكن إرسال صورة من آخر شهادة أو كشف درجات؟',
    'Let us continue here on WhatsApp. To start, could you send a photo of the latest certificate or transcript?'));
  L.push('');
  L.push(String((en ? s.wa_signature_en : s.wa_signature_ar) || T('فريق الدراسة في ماليزيا · Pioneer الرياض', 'Study in Malaysia team · Pioneer Riyadh')));
  return { key: key, text: L.join('\n') };
}

/* ------------------------------------------------------------------ */
/* Emails: one per new lead, plus a daily report                       */
/* ------------------------------------------------------------------ */
const LEAD_FIELDS_ = [['lead_id', 'رقم الطلب'], ['created_at', 'وقت التسجيل'], ['assigned_to', 'المستشار'], ['who', 'مقدّم الطلب'], ['full_name', 'الاسم'],
  ['student_name', 'اسم الطالب'], ['phone', 'الجوال'], ['whatsapp', 'واتساب'], ['email', 'البريد'], ['country', 'الدولة'], ['city', 'مكان الإقامة'], ['city_detail', 'المدينة المكتوبة'],
  ['stage', 'المرحلة'], ['curriculum', 'نظام الشهادة'], ['degree', 'الدرجة'], ['grades', 'النسبة'], ['english', 'الإنجليزي'], ['major_groups', 'المجال'],
  ['majors', 'التخصصات'], ['universities', 'الجامعات'], ['uni_target', 'عنده جامعة معينة'], ['budget', 'الميزانية'], ['intake', 'موعد البدء'],
  ['recognition', 'المعادلة'], ['funding', 'التمويل'], ['consult_mode', 'طريقة الاستشارة'], ['best_time', 'أفضل وقت'], ['lang', 'لغة الموقع'],
  ['utm_source', 'المصدر'], ['utm_campaign', 'الحملة'], ['ref', 'الإحالة'], ['wa_template', 'قالب الرسالة']];
const SCORE_COLORS_ = { 'ساخن': ['#ffe1d6', '#a12a00'], 'دافئ': ['#fff1c2', '#7a5300'], 'بارد': ['#e6e9f2', '#4a5470'] };

function fmtDate_(v) { return v instanceof Date ? Utilities.formatDate(v, 'Asia/Riyadh', 'yyyy-MM-dd HH:mm') : String(v === undefined || v === null ? '' : v).replace(/^'/, ''); }

// One lead as an email-safe card (tables + inline styles so Gmail and Outlook show it the same).
function leadCardHtml_(row, waLink) {
  const sc = SCORE_COLORS_[row.score] || ['#eef0f6', '#333'];
  const tel = String(row.phone || '').replace(/[^\d+]/g, '');
  const cells = LEAD_FIELDS_.filter((f) => row[f[0]] !== '' && row[f[0]] !== undefined && row[f[0]] !== null && f[0] !== 'full_name')
    .map((f) => '<tr><td style="padding:7px 10px;color:#6b7280;font-size:13px;border-bottom:1px solid #eef0f4;white-space:nowrap;vertical-align:top">' + esc_(f[1]) +
      '</td><td dir="auto" style="padding:7px 10px;font-size:14px;color:#111827;border-bottom:1px solid #eef0f4;text-align:right">' + esc_(fmtDate_(row[f[0]])) + '</td></tr>').join('');
  return '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border:1px solid #e5e7eb;border-radius:14px;overflow:hidden;margin:0 0 18px;background:#fff">' +
    '<tr><td style="background:#0b1026;padding:16px 18px">' +
      '<span style="display:inline-block;background:' + sc[0] + ';color:' + sc[1] + ';font-weight:bold;font-size:12px;padding:3px 10px;border-radius:999px">' + esc_(row.score || '') + (row.score_points !== undefined ? ' · ' + esc_(row.score_points) : '') + '</span>' +
      '<div style="color:#fff;font-size:19px;font-weight:bold;margin-top:8px">' + esc_(row.full_name) + '</div>' +
      '<div style="color:#f5b942;font-size:13px;margin-top:2px">' + esc_([row.majors, row.intake].filter(String).join(' · ')) + '</div></td></tr>' +
    '<tr><td style="padding:14px 18px 6px">' +
      (waLink ? '<a href="' + esc_(waLink) + '" style="display:inline-block;background:#25D366;color:#ffffff;font-weight:bold;font-size:15px;padding:11px 20px;border-radius:10px;text-decoration:none;margin:0 0 8px 8px">💬 تواصل عبر واتساب (رسالة جاهزة)</a>' : '') +
      (tel ? '<a href="tel:' + esc_(tel) + '" style="display:inline-block;background:#f3f4f6;color:#111827;font-size:14px;padding:11px 16px;border-radius:10px;text-decoration:none;margin:0 0 8px 8px">📞 اتصال</a>' : '') +
    '</td></tr>' +
    '<tr><td style="padding:0 8px 10px"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse">' + cells + '</table></td></tr></table>';
}

function emailShell_(title, sub, body, ss) {
  return '<!doctype html><html dir="rtl" lang="ar"><body style="margin:0;padding:0;background:#f3f4f8">' +
    '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f3f4f8"><tr><td align="center" style="padding:24px 12px">' +
    '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:640px;font-family:Tahoma,Arial,sans-serif;direction:rtl;text-align:right">' +
    '<tr><td style="padding:0 4px 14px"><div style="font-size:12px;color:#b07d12;font-weight:bold">الدراسة في ماليزيا · Pioneer الرياض</div>' +
    '<div style="font-size:22px;font-weight:bold;color:#0b1026;margin-top:4px">' + title + '</div>' +
    (sub ? '<div style="font-size:14px;color:#6b7280;margin-top:4px">' + sub + '</div>' : '') + '</td></tr>' +
    '<tr><td>' + body + '</td></tr>' +
    '<tr><td style="padding:8px 4px;font-size:12px;color:#9ca3af">' + (ss ? '<a href="' + ss.getUrl() + '" style="color:#b07d12">افتح قاعدة البيانات</a> · ' : '') +
    'وصلك هذا الإيميل لأن بريدك مضاف في Settings ← notify_emails.</td></tr></table></td></tr></table></body></html>';
}

function pdfOf_(html, name) {
  return Utilities.newBlob(html, 'text/html', name + '.html').getAs('application/pdf').setName(name + '.pdf');
}

function recipients_(assigned) {
  const to = String(settings_().notify_emails || '').split(/[,;\s]+/).filter((x) => /@/.test(x));
  if (assigned && assigned.email) to.push(String(assigned.email));
  return to.filter((x, i) => to.indexOf(x) === i);
}

function notify_(ss, row, assigned, msg) {
  const to = recipients_(assigned);
  if (!to.length) return;
  const wa = row.wa_url || (msg ? waUrl_(row.whatsapp || row.phone, msg.text) : '');
  const flame = row.score === SCORES[0] ? '🔥 ' : row.score === SCORES[1] ? '⭐ ' : '';
  const preview = msg ? '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:0 0 18px"><tr><td style="background:#e7f8ee;border:1px solid #c6ecd6;border-radius:14px;padding:14px 16px;font-size:13.5px;line-height:1.7;color:#14532d;white-space:pre-wrap" dir="' + (row.lang === 'en' ? 'ltr' : 'rtl') + '">' +
    '<div style="font-weight:bold;margin-bottom:6px">الرسالة الجاهزة (تُفتح في واتساب عند الضغط على الزر):</div>' + esc_(msg.text).replace(/\n/g, '<br>') + '</td></tr></table>' : '';
  const body = leadCardHtml_(row, wa) + preview;
  const html = emailShell_(flame + 'عميل جديد: ' + esc_(row.full_name), esc_(fmtDate_(row.created_at)) + (row.assigned_to ? ' · المستشار: ' + esc_(row.assigned_to) : ''), body, ss);
  const pdf = pdfOf_(emailShell_('بطاقة عميل: ' + esc_(row.full_name), esc_(fmtDate_(row.created_at)), leadCardHtml_(row, wa), null), 'عميل-' + row.lead_id);
  MailApp.sendEmail({ to: to.join(','), subject: flame + 'عميل جديد (' + row.score + '): ' + row.full_name + (row.majors ? ' · ' + row.majors : ''), htmlBody: html, attachments: [pdf], name: 'الدراسة في ماليزيا' });
}

// Sent when a lead adds the optional details after the short form: the full card and the rebuilt WhatsApp message.
function notifyUpdate_(ss, row, assigned, msg) {
  const to = recipients_(assigned);
  if (!to.length) return;
  const wa = row.wa_url || '';
  const preview = msg ? '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:0 0 18px"><tr><td style="background:#e7f8ee;border:1px solid #c6ecd6;border-radius:14px;padding:14px 16px;font-size:13.5px;line-height:1.7;color:#14532d;white-space:pre-wrap" dir="' + (row.lang === 'en' ? 'ltr' : 'rtl') + '">' +
    '<div style="font-weight:bold;margin-bottom:6px">الرسالة الجاهزة بعد التحديث (تُفتح في واتساب عند الضغط على الزر):</div>' + esc_(msg.text).replace(/\n/g, '<br>') + '</td></tr></table>' : '';
  const html = emailShell_('📝 تحديث: ' + esc_(row.full_name) + ' كمّل بياناته', 'رقم الطلب ' + esc_(row.lead_id) + (row.assigned_to ? ' · المستشار: ' + esc_(row.assigned_to) : ''), leadCardHtml_(row, wa) + preview, ss);
  const pdf = pdfOf_(emailShell_('بطاقة عميل: ' + esc_(row.full_name), esc_(fmtDate_(row.created_at)), leadCardHtml_(row, wa), null), 'عميل-' + row.lead_id);
  MailApp.sendEmail({ to: to.join(','), subject: '📝 تحديث (' + row.score + '): ' + row.full_name + ' كمّل بياناته' + (row.majors ? ' · ' + row.majors : ''), htmlBody: html, attachments: [pdf], name: 'الدراسة في ماليزيا' });
}

// Every lead not yet in a report, in one email with one PDF. Runs daily from the trigger, or from the menu.
function sendDailyReport() {
  const ss = SpreadsheetApp.getActive();
  const sh = ss.getSheetByName('Leads');
  const interactive = (() => { try { SpreadsheetApp.getUi(); return true; } catch (e) { return false; } })();
  if (!sh || sh.getLastRow() < 2) { if (interactive) ss.toast('ما فيه عملاء بعد.', 'التقرير', 5); return; }
  const idx = headerIndex_(sh);
  if (!idx.report_sent) setupLeads_(ss);
  const head = headerIndex_(sh), n = sh.getLastRow() - 1;
  const vals = sh.getRange(2, 1, n, sh.getLastColumn()).getValues();
  const keys = Object.keys(head);
  const pending = [];
  vals.forEach((r, i) => {
    if (String(r[head.report_sent - 1] || '').trim()) return;
    const o = { _row: i + 2 }; keys.forEach((k) => { o[k] = r[head[k] - 1]; });
    if (!o.lead_id) return;
    pending.push(o);
  });
  const to = recipients_(null);
  if (!pending.length || !to.length) { if (interactive) ss.toast(pending.length ? 'أضف إيميل في Settings ← notify_emails' : 'ما فيه عملاء جدد من آخر تقرير ✅', 'التقرير', 6); return; }
  const rank = { 'ساخن': 0, 'دافئ': 1, 'بارد': 2 };
  pending.sort((a, b) => (rank[a.score] === undefined ? 3 : rank[a.score]) - (rank[b.score] === undefined ? 3 : rank[b.score]) || (Number(b.score_points) || 0) - (Number(a.score_points) || 0));
  const count = (lbl) => pending.filter((p) => p.score === lbl).length;
  const today = Utilities.formatDate(new Date(), 'Asia/Riyadh', 'yyyy-MM-dd');
  const stat = (label, v, bg, fg) => '<td align="center" style="padding:12px;background:' + bg + ';border-radius:12px;color:' + fg + '"><div style="font-size:24px;font-weight:bold">' + v + '</div><div style="font-size:12px">' + label + '</div></td>';
  const summary = '<table role="presentation" width="100%" cellpadding="0" cellspacing="6" style="margin:0 0 14px"><tr>' +
    stat('إجمالي الجدد', pending.length, '#0b1026', '#f5b942') + stat('ساخن', count('ساخن'), '#ffe1d6', '#a12a00') + stat('دافئ', count('دافئ'), '#fff1c2', '#7a5300') + stat('بارد', count('بارد'), '#e6e9f2', '#4a5470') + '</tr></table>';
  const linkOf = (p) => (/^https:\/\/wa\.me\//.test(String(p.whatsapp_link || '')) ? String(p.whatsapp_link) : waUrl_(p.whatsapp || p.phone, ''));
  // The email shows the top 25 (email size limits); the PDF lists every lead.
  const MAX_IN_EMAIL = 25;
  const cardsAll = pending.map((p) => leadCardHtml_(p, linkOf(p)));
  const more = pending.length > MAX_IN_EMAIL ? '<p style="font-size:14px;color:#6b7280">و' + (pending.length - MAX_IN_EMAIL) + ' عميل آخر في ملف PDF المرفق وفي قاعدة البيانات.</p>' : '';
  const title = 'تقرير العملاء الجدد · ' + today;
  const sub = pending.length + ' عميل جديد منذ آخر تقرير، مرتّبين من الأسخن للأبرد.';
  const html = emailShell_(title, sub, summary + cardsAll.slice(0, MAX_IN_EMAIL).join('') + more, ss);
  const pdf = pdfOf_(emailShell_(title, sub, summary + cardsAll.join(''), null), 'تقرير-العملاء-' + today);
  MailApp.sendEmail({ to: to.join(','), subject: '📊 ' + title + ' (' + pending.length + ')', htmlBody: html, attachments: [pdf], name: 'الدراسة في ماليزيا' });
  const stamp = new Date();
  pending.forEach((p) => sh.getRange(p._row, head.report_sent).setValue(stamp).setNumberFormat('yyyy-mm-dd hh:mm'));
  if (interactive) ss.toast('أرسلنا التقرير (' + pending.length + ' عميل) ✅', 'التقرير', 6);
}

function installDailyReport(silent) {
  ScriptApp.getProjectTriggers().filter((t) => t.getHandlerFunction() === 'sendDailyReport').forEach((t) => ScriptApp.deleteTrigger(t));
  let h = parseInt(settings_().digest_hour, 10);
  if (!(h >= 0 && h <= 23)) h = 9;
  ScriptApp.newTrigger('sendDailyReport').timeBased().everyDays(1).atHour(h).inTimezone('Asia/Riyadh').create();
  if (silent !== true) SpreadsheetApp.getActive().toast('التقرير اليومي مفعّل الساعة ' + h + ' بتوقيت الرياض ✅', 'التقرير', 6);
}

function testEmail() {
  const ss = SpreadsheetApp.getActive();
  const data = { lang: 'ar', who: 'parent', student_name: 'سارة', stage: 'g12', curriculum: 'american', degree: 'bachelor', grades: '90p', english: 'weak', majors: ['med'], uni_target: 'yes', universities: ['um'], intake: '2027_02', recognition: 'yes', funding: 'self', consult_mode: 'office', city: 'riyadh',
    labels: { who: 'ولي أمر', stage: 'الصف الثالث الثانوي', curriculum: 'الدبلوما الأمريكية', degree: 'بكالوريوس', grades: '90% فأعلى', english: 'أحتاج إلى دورة', major_groups: 'الطب والصحة', majors: 'الطب البشري', universities: 'UM', budget: 'أكثر من 60 ألف ريال', intake: 'يناير–مارس 2027', recognition: 'نعم، مهم جدًا', funding: 'على نفقتي أو نفقة الأسرة', city: 'الرياض', consult_mode: 'زيارة المكتب', best_time: 'المساء' } };
  const row = { lead_id: 'TEST-0001', created_at: new Date(), score: SCORES[0], score_points: 82, assigned_to: 'تجربة', who: 'ولي أمر', full_name: 'عميل تجريبي', student_name: 'سارة', phone: '+966500000000', city: 'الرياض',
    stage: 'الصف الثالث الثانوي', majors: 'الطب البشري', universities: 'UM', intake: 'يناير–مارس 2027', consult_mode: 'زيارة المكتب', best_time: 'المساء', lang: 'ar' };
  const msg = buildWaMessage_(data, row, null);
  row.wa_template = msg.key; row.wa_url = waUrl_(row.phone, msg.text);
  notify_(ss, row, null, msg);
  ss.toast('أرسلنا إيميل تجربة للعناوين في Settings ← notify_emails', 'الموقع', 6);
}

/* ------------------------------------------------------------------ */
/* Config for the site                                                 */
/* ------------------------------------------------------------------ */
function buildConfig_() {
  const ss = SpreadsheetApp.getActive();
  const visible = (rows) => rows.filter((r) => r.visible !== HIDE).sort((a, b) => (Number(a.order) || 0) - (Number(b.order) || 0));
  const strip = (rows, keys) => rows.map((r) => { const o = {}; keys.forEach((k) => { if (r[k] !== '' && r[k] !== undefined) o[k] = r[k]; }); return o; });
  const settings = readSettings_(ss), pub = {};
  PUBLIC_SETTINGS.forEach((k) => { if (settings[k] !== undefined) pub[k] = String(settings[k]); });
  const texts = {};
  readRows_(ss, 'Texts').forEach((r) => { if (r.key) texts[r.key] = { ar: String(r.ar || ''), en: String(r.en || '') }; });
  const groups = visible(readRows_(ss, 'MajorGroups'));
  const groupIds = groups.map((g) => g.id);
  const types = visible(readRows_(ss, 'UniversityTypes'));
  const typeIds = types.map((t) => t.id);
  return {
    ok: true,
    settings: pub,
    texts: texts,
    universityTypes: strip(types, ['id', 'ar', 'en', 'desc_ar', 'desc_en', 'cost_ar', 'cost_en', 'fit_ar', 'fit_en']),
    universities: strip(visible(readRows_(ss, 'Universities')).filter((u) => typeIds.indexOf(u.type) !== -1), ['id', 'short', 'name_ar', 'name_en', 'type', 'badge_ar', 'badge_en']),
    majorGroups: strip(groups, ['id', 'ar', 'en', 'icon']),
    majors: strip(visible(readRows_(ss, 'Majors')).filter((m) => groupIds.indexOf(m.group) !== -1), ['id', 'group', 'ar', 'en']),
    options: strip(visible(readRows_(ss, 'Options')), ['list', 'id', 'ar', 'en']),
    gallery: strip(visible(readRows_(ss, 'Gallery')).filter((g) => IMG_SRC.test(String(g.src || ''))), ['id', 'src', 'caption_ar', 'caption_en']),
    accepted: strip(visible(readRows_(ss, 'Accepted')).filter((g) => IMG_SRC.test(String(g.src || ''))), ['id', 'src', 'name_en', 'program_ar', 'program_en', 'university']),
    testimonials: strip(visible(readRows_(ss, 'Testimonials')).filter((g) => IMG_SRC.test(String(g.src || ''))), ['id', 'src', 'alt_ar', 'alt_en']),
    team: visible(readRows_(ss, 'Team')).map((m) => ({ id: m.id, name_ar: m.name_ar, name_en: m.name_en, role_ar: m.role_ar, role_en: m.role_en, whatsapp: String(m.whatsapp || ''), receives_leads: m.receives_leads === true }))
  };
}

function readRows_(ss, name) {
  const sh = ss.getSheetByName(name);
  if (!sh || sh.getLastRow() < 2) return [];
  const vals = sh.getRange(1, 1, sh.getLastRow(), sh.getLastColumn()).getValues();
  const head = vals[0].map((h) => String(h).trim());
  return vals.slice(1).filter((r) => String(r[0]).trim() !== '').map((r) => {
    const o = {};
    head.forEach((h, i) => { if (h) o[h] = typeof r[i] === 'string' ? r[i].trim() : r[i]; });
    if ('receives_leads' in o) o.receives_leads = o.receives_leads === YES || o.receives_leads === true;
    if ('id' in o) o.id = String(o.id).trim();
    return o;
  });
}

function readSettings_(ss) {
  const out = {};
  readRows_(ss, 'Settings').forEach((r) => { if (r.key) out[r.key] = r.value === undefined ? '' : String(r.value); });
  return out;
}

/* ------------------------------------------------------------------ */
/* Setup: creates and formats every tab                                */
/* ------------------------------------------------------------------ */
function setup() {
  const ss = SpreadsheetApp.getActive();
  setupReadme_(ss);
  setupLeads_(ss);
  Object.keys(CONFIG_SHEETS).forEach((name) => setupConfig_(ss, name));
  const first = ss.getSheetByName('Sheet1') || ss.getSheetByName('ورقة1');
  if (first && first.getLastRow() === 0 && ss.getSheets().length > 1) ss.deleteSheet(first);
  ss.setActiveSheet(ss.getSheetByName('Leads'));
  try { installDailyReport(true); } catch (err) { console.error('trigger', err); }
  clearSiteCache();
  SpreadsheetApp.getUi().alert('تم تجهيز الشيت ✅\n\nالخطوة الجاية: Deploy ← New deployment ← Web app\nExecute as: Me · Who has access: Anyone\nوانسخ رابط الـ Web app في ملف assets/js/config.js');
}

function setupLeads_(ss) {
  let sh = ss.getSheetByName('Leads');
  if (!sh) sh = ss.insertSheet('Leads', 0);
  sh.setRightToLeft(true);
  const keys = LEAD_COLUMNS.map((c) => c[0]);
  if (sh.getLastRow() === 0) {
    sh.getRange(1, 1, 1, keys.length).setValues([keys]);
  } else {
    const have = headerIndex_(sh), missing = keys.filter((k) => !have[k]);
    if (missing.length) sh.getRange(1, sh.getLastColumn() + 1, 1, missing.length).setValues([missing]);
  }
  const idx = headerIndex_(sh);
  const head = sh.getRange(1, 1, 1, sh.getLastColumn());
  head.setFontWeight('bold').setBackground('#0b1026').setFontColor('#f5b942').setWrap(false);
  LEAD_COLUMNS.forEach((c) => sh.getRange(1, idx[c[0]]).setNote(c[1]));
  sh.setFrozenRows(1);
  sh.setFrozenColumns(1);
  const rows = Math.max(sh.getMaxRows() - 1, 999);
  const dv = (list) => SpreadsheetApp.newDataValidation().requireValueInList(list, true).setAllowInvalid(false).build();
  sh.getRange(2, idx.status, rows, 1).setDataValidation(dv(LEAD_STATUSES));
  sh.getRange(2, idx.score, rows, 1).setDataValidation(dv(SCORES));
  const names = readRows_(ss, 'Team').map((m) => m.name_ar).filter(String);
  if (names.length) sh.getRange(2, idx.assigned_to, rows, 1).setDataValidation(dv(names.concat(['غير محدد'])));
  sh.getRange(2, idx.next_followup, rows, 1).setDataValidation(SpreadsheetApp.newDataValidation().requireDate().setAllowInvalid(true).build()).setNumberFormat('yyyy-mm-dd');
  ['created_at', 'updated_at'].forEach((k) => sh.getRange(2, idx[k], rows, 1).setNumberFormat('yyyy-mm-dd hh:mm'));
  const rules = [];
  const colorize = (col, text, bg, fg) => rules.push(SpreadsheetApp.newConditionalFormatRule().whenTextEqualTo(text).setBackground(bg).setFontColor(fg).setRanges([sh.getRange(2, col, rows, 1)]).build());
  colorize(idx.score, 'ساخن', '#ffd6cc', '#a12a00'); colorize(idx.score, 'دافئ', '#fff1c2', '#7a5300'); colorize(idx.score, 'بارد', '#e6e9f2', '#4a5470');
  colorize(idx.status, 'جديد', '#dff3ff', '#004b75'); colorize(idx.status, 'سجّل ودفع', '#d6f5e3', '#0b6b35'); colorize(idx.status, 'غير مهتم', '#eeeeee', '#777777');
  colorize(idx.status, 'استشارة محجوزة', '#efe4ff', '#4b2a8a');
  sh.setConditionalFormatRules(rules);
  sh.setColumnWidths(1, sh.getLastColumn(), 140);
  sh.setColumnWidth(idx.raw_json, 80);
  sh.setColumnWidth(idx.notes, 240);
  if (idx.wa_template) sh.setColumnWidth(idx.wa_template, 220);
  if (idx.report_sent) sh.getRange(2, idx.report_sent, rows, 1).setNumberFormat('yyyy-mm-dd hh:mm');
  const prot = sh.getRange(1, 1, 1, sh.getLastColumn()).protect().setDescription('عناوين الأعمدة: الـ CRM يعتمد عليها');
  prot.setWarningOnly(true);
  return sh;
}

function setupConfig_(ss, name) {
  const spec = CONFIG_SHEETS[name];
  let sh = ss.getSheetByName(name);
  if (!sh) sh = ss.insertSheet(name);
  sh.setRightToLeft(true);
  if (sh.getLastRow() === 0) {
    sh.getRange(1, 1, 1, spec.cols.length).setValues([spec.cols]);
    const rows = seedRows_(name, spec.cols);
    if (rows.length) sh.getRange(2, 1, rows.length, spec.cols.length).setValues(rows);
  }
  sh.getRange(1, 1, 1, sh.getLastColumn()).setFontWeight('bold').setBackground('#0b1026').setFontColor('#f5b942');
  sh.getRange(1, 1).setNote(spec.note);
  sh.setFrozenRows(1);
  const idx = headerIndex_(sh), n = Math.max(sh.getMaxRows() - 1, 500);
  const dv = (list) => SpreadsheetApp.newDataValidation().requireValueInList(list, true).setAllowInvalid(false).build();
  if (idx.visible) {
    sh.getRange(2, idx.visible, n, 1).setDataValidation(dv([SHOW, HIDE]));
    sh.setConditionalFormatRules([SpreadsheetApp.newConditionalFormatRule().whenTextEqualTo(HIDE).setBackground('#f3d6d6').setFontColor('#8a1f1f').setRanges([sh.getRange(2, 1, n, sh.getLastColumn())]).build()]);
  }
  if (idx.receives_leads) sh.getRange(2, idx.receives_leads, n, 1).setDataValidation(dv([YES, NO]));
  if (idx.type && name === 'Universities') sh.getRange(2, idx.type, n, 1).setDataValidation(dv(['public', 'glc', 'private', 'branch']));
  if (idx.group && name === 'Majors') {
    const groups = ss.getSheetByName('MajorGroups');
    if (groups) sh.getRange(2, idx.group, n, 1).setDataValidation(SpreadsheetApp.newDataValidation().requireValueInRange(groups.getRange('A2:A'), true).build());
  }
  if (name === 'Texts') { sh.setColumnWidth(1, 160); sh.setColumnWidths(2, 2, 420); sh.getRange('B:C').setWrap(true); }
  else if (name === 'Settings') { sh.setColumnWidth(1, 200); sh.setColumnWidth(2, 320); sh.setColumnWidth(3, 420); sh.getRange('B:B').setNumberFormat('@'); }
  else sh.setColumnWidths(1, sh.getLastColumn(), 150);
  if (name === 'Team') sh.getRange(2, idx.whatsapp, n, 1).setNumberFormat('@');
}

function seedRows_(name, cols) {
  const order = (arr) => arr.map((o, i) => Object.assign({ visible: SHOW, order: (i + 1) * 10 }, o));
  let list = [];
  if (name === 'Settings') list = Object.keys(SEED.settings).map((k) => ({ key: k, value: SEED.settings[k], description: SETTING_NOTES[k] || '' }));
  else if (name === 'Texts') list = Object.keys(SEED.texts).map((k) => ({ key: k, ar: SEED.texts[k].ar, en: SEED.texts[k].en }));
  else if (name === 'UniversityTypes') list = order(SEED.universityTypes);
  else if (name === 'Universities') list = order(SEED.universities);
  else if (name === 'MajorGroups') list = order(SEED.majorGroups);
  else if (name === 'Majors') list = order(SEED.majors);
  else if (name === 'Options') list = order(SEED.options);
  else if (name === 'Gallery') list = order(SEED.gallery || []);
  else if (name === 'Accepted') list = order(SEED.accepted || []);
  else if (name === 'Testimonials') list = order(SEED.testimonials || []);
  else if (name === 'Team') list = order(SEED.team).map((m) => Object.assign({}, m, { receives_leads: m.receives_leads ? YES : NO }));
  return list.map((o) => cols.map((c) => (o[c] === undefined || o[c] === null ? '' : o[c])));
}

function setupReadme_(ss) {
  let sh = ss.getSheetByName('اقرأني');
  if (!sh) sh = ss.insertSheet('اقرأني', 0);
  sh.clear();
  sh.setRightToLeft(true);
  const lines = [
    ['الدراسة في ماليزيا: قاعدة بيانات العملاء ولوحة تحكم الموقع'],
    [''],
    ['Leads: كل عميل يعبّي النموذج ينزل هنا صف جديد. غيّر الحالة والمستشار وموعد المتابعة من القوائم المنسدلة.'],
    ['ما تغيّر أسماء الأعمدة في الصف الأول ولا أسماء التبويبات: الموقع والـ CRM يعتمدون عليها.'],
    [''],
    ['Universities / Majors / MajorGroups / Options / Team / UniversityTypes / Gallery: كل صف فيه عمود visible.'],
    ['Gallery: صور معرض «من رحلات طلابنا». ضع رابط الصورة المباشر في عمود src.'],
    ['اختر «مخفي» عشان يختفي من الموقع، و«ظاهر» عشان يرجع. عمود order يحدد الترتيب (الأصغر أولًا).'],
    ['تقدر تضيف جامعة أو تخصص جديد: اكتب id جديد بالإنجليزي بدون مسافات، وما تغيّر id موجود.'],
    [''],
    ['Texts: كل نصوص الموقع بالعربي والإنجليزي. عدّل العمودين ar و en فقط.'],
    ['Settings: رقم الواتساب، إيميل التنبيهات، رابط الحجز، أكواد التتبع، ساعة التقرير اليومي.'],
    ['Accepted: صور الطلاب المقبولين. Testimonials: صور تقييمات العملاء. اختر «مخفي» لإخفاء أي صورة.'],
    [''],
    ['كل عميل جديد يوصلك عليه إيميل فيه زر «تواصل عبر واتساب» برسالة جاهزة مكتوبة حسب اختياراته، ومعه ملف PDF.'],
    ['وكل يوم في الساعة المحددة في digest_hour يوصلك تقرير بكل العملاء الجدد في ملف PDF واحد. تقدر ترسله يدويًا من القائمة.'],
    [''],
    ['التعديلات توصل للموقع خلال 5 دقائق تقريبًا. تبي تشوفها فورًا؟ من القائمة: 🎓 الموقع ← حدّث الموقع الآن.'],
    ['تقييم العميل (ساخن / دافئ / بارد) يتحسب تلقائيًا من موعد البدء والميزانية والنسبة والإنجليزي.']
  ];
  sh.getRange(1, 1, lines.length, 1).setValues(lines);
  sh.getRange(1, 1).setFontSize(16).setFontWeight('bold');
  sh.setColumnWidth(1, 900);
}

/* ------------------------------------------------------------------ */
/* Helpers                                                             */
/* ------------------------------------------------------------------ */
function headerIndex_(sh) {
  const out = {};
  if (sh.getLastColumn() === 0) return out;
  sh.getRange(1, 1, 1, sh.getLastColumn()).getValues()[0].forEach((h, i) => { if (h) out[String(h).trim()] = i + 1; });
  return out;
}
function safe_(v) {
  if (v === null || v === undefined) return '';
  if (v instanceof Date || typeof v === 'number') return v;
  const s = String(v).slice(0, 5000);
  return /^[=+\-@]/.test(s) ? "'" + s : s;
}
function stripLabels_(d) { const o = Object.assign({}, d); delete o.labels; delete o.labels_en; delete o.user_agent; return o; }
function makeId_() { return 'R' + Utilities.formatDate(new Date(), 'Asia/Riyadh', 'yyMMdd') + '-' + Math.random().toString(36).slice(2, 6).toUpperCase(); }
function json_(o) { return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON); }
function esc_(s) { return String(s === undefined || s === null ? '' : s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c])); }
