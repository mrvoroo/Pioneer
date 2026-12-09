// Runs apps-script/Code.gs against an in-memory fake of the Google services and checks the main flows:
// setup, config, several lead scenarios (AR/EN), WhatsApp messages, emails, the daily report and duplicates.
//   node tools/gas-harness.js            (prints a summary; writes sample emails to tools/out/)
const fs = require('fs'), path = require('path'), vm = require('vm');
const root = path.join(__dirname, '..');
const out = path.join(__dirname, 'out'); fs.mkdirSync(out, { recursive: true });

function makeSheet(name) {
  const sh = { name, data: [], notes: {}, rtl: false,
    getName: () => name, setRightToLeft(v) { sh.rtl = v; return sh; },
    getLastRow: () => sh.data.length, getLastColumn: () => sh.data.reduce((m, r) => Math.max(m, r.length), 0), getMaxRows: () => Math.max(1000, sh.data.length),
    appendRow(v) { sh.data.push(v.slice()); return sh; },
    getRange(r, c, nr = 1, nc = 1) {
      if (typeof r === 'string') { r = 1; c = 1; nr = 1; nc = 1; }
      const rg = {
        getValue: () => ((sh.data[r - 1] || [])[c - 1] ?? ''),
        getValues: () => Array.from({ length: nr }, (_, i) => Array.from({ length: nc }, (_, j) => ((sh.data[r - 1 + i] || [])[c - 1 + j] ?? ''))),
        setValues(v) { v.forEach((row, i) => row.forEach((x, j) => { while (sh.data.length < r + i) sh.data.push([]); sh.data[r - 1 + i][c - 1 + j] = x; })); return rg; },
        setValue(x) { while (sh.data.length < r) sh.data.push([]); for (let i = 0; i < nr; i++) { while (sh.data.length < r + i) sh.data.push([]); sh.data[r - 1 + i][c - 1] = x; } return rg; },
        setNote(n) { sh.notes[`${r},${c}`] = n; return rg; },
        protect: () => ({ setDescription() { return this; }, setWarningOnly() { return this; } })
      };
      ['setFontWeight', 'setBackground', 'setFontColor', 'setWrap', 'setDataValidation', 'setNumberFormat', 'setFontSize'].forEach((k) => { rg[k] = () => rg; });
      return rg;
    },
    setFrozenRows() {}, setFrozenColumns() {}, setConditionalFormatRules() {}, setColumnWidths() {}, setColumnWidth() {}, clear() { sh.data = []; }
  };
  return sh;
}
const sheets = [];
const ss = { getSheetByName: (n) => sheets.find((s) => s.name === n) || null, insertSheet(n, i) { const s = makeSheet(n); if (i === 0) sheets.unshift(s); else sheets.push(s); return s; },
  getSheets: () => sheets, deleteSheet(s) { sheets.splice(sheets.indexOf(s), 1); }, setActiveSheet() {}, getUrl: () => 'https://docs.google.com/spreadsheets/d/FAKE/edit', toast() {} };
const mails = [], triggers = [];
const builder = () => { const b = new Proxy({}, { get: (_, k) => (k === 'build' ? () => ({}) : () => b) }); return b; };
const cache = {};
const ctx = {
  console,
  SpreadsheetApp: { flush() {}, getActive: () => ss, getUi: () => ({ alert() {} }), newDataValidation: builder, newConditionalFormatRule: builder },
  MailApp: { sendEmail: (o) => mails.push(o), getRemainingDailyQuota: () => 100 },
  Utilities: { formatDate: (d) => d.toISOString().slice(0, 16).replace('T', ' '), newBlob: (html) => ({ getAs: () => ({ setName: (n) => ({ name: n, size: html.length }) }) }) },
  LockService: { getScriptLock: () => ({ waitLock() {}, tryLock: () => true, releaseLock() {} }) },
  CacheService: { getScriptCache: () => ({ get: (k) => cache[k] || null, put: (k, v) => { cache[k] = v; }, remove: (k) => { delete cache[k]; } }) },
  PropertiesService: { getScriptProperties: () => ({ p: {}, getProperty(k) { return this.p[k]; }, setProperty(k, v) { this.p[k] = v; } }) },
  ContentService: { MimeType: { JSON: 'json' }, createTextOutput: (s) => ({ body: s, setMimeType() { return this; } }) },
  ScriptApp: { getProjectTriggers: () => triggers, deleteTrigger: (t) => triggers.splice(triggers.indexOf(t), 1), newTrigger: (fn) => { const t = { fn, getHandlerFunction: () => fn }; const b = { timeBased: () => b, everyDays: () => b, atHour: (h) => { t.hour = h; return b; }, inTimezone: (z) => { t.tz = z; return b; }, create: () => { triggers.push(t); return t; } }; return b; } }
};
vm.createContext(ctx);
vm.runInContext(fs.readFileSync(path.join(root, 'apps-script/Code.gs'), 'utf8') + '\n;this.__api = { setup, doGet, doPost, sendDailyReport, testEmail, buildConfig_ };', ctx);
const api = ctx.__api;
const fails = []; let checks = 0;
const ok = (cond, msg) => { checks++; if (!cond) fails.push(msg); };

// ---- setup + config
api.setup();
if (process.env.DUMP) fs.writeFileSync(process.env.DUMP, JSON.stringify(sheets.map((x) => ({ name: x.name, data: x.data, notes: x.notes }))));
ok(['اقرأني', 'Leads', 'Settings', 'Texts', 'Accepted', 'Testimonials', 'Gallery', 'Team'].every((n) => ss.getSheetByName(n)), 'setup: missing tabs');
ok(triggers.length === 1 && triggers[0].hour === 9 && triggers[0].tz === 'Asia/Riyadh', 'setup: daily trigger not installed at 9 Riyadh');
const cfg = JSON.parse(api.doGet({ parameter: {} }).body);
ok(cfg.accepted && cfg.accepted.length === 10, `config: accepted ${cfg.accepted && cfg.accepted.length}`);
ok(cfg.testimonials && cfg.testimonials.length === 6, 'config: testimonials');
ok(!('notify_emails' in cfg.settings) && !('wa_signature_ar' in cfg.settings) && !('digest_hour' in cfg.settings), 'config leaks private settings');
ok(cfg.settings.google_rating === '4.9', 'config: google_rating missing');
ok(!/[\w.+-]+@[\w-]+\.[\w.]+/.test(JSON.stringify(cfg)), 'config contains an email address');
const settings = ss.getSheetByName('Settings').data;
ok(settings.some((r) => r[0] === 'notify_emails' && /@/.test(r[1])), 'notify_emails not seeded');
// hide one accepted row -> disappears
const acc = ss.getSheetByName('Accepted'); const vis = acc.data[0].indexOf('visible');
acc.data[1][vis] = 'مخفي'; acc.data[2][acc.data[0].indexOf('src')] = 'javascript:alert(1)';
delete cache.rihla_config_v1;
const cfg2 = JSON.parse(api.doGet({ parameter: {} }).body);
ok(cfg2.accepted.length === 8, `hidden/unsafe accepted rows still served (${cfg2.accepted.length})`);

// ---- leads
const base = { consent: true, consent_at: new Date().toISOString(), phone: '966512345678', whatsapp: '966512345678', budget: '35_60', best_time: 'evening', funding: 'self' };
const lbAr = { who: 'ولي أمر', stage: 'الصف الثالث الثانوي', degree: 'بكالوريوس', grades: '90% فأعلى', english: 'أحتاج إلى دورة', major_groups: 'الهندسة', majors: 'هندسة ميكانيكية', universities: 'UTM، UM', uni_target: 'نعم', budget: '35–60 ألف', intake: 'يناير–مارس 2027', recognition: 'نعم، مهم جدًا', funding: 'على نفقتي', city: 'مدينة أخرى أو خارج السعودية: القاهرة', consult_mode: 'زيارة المكتب', best_time: 'المساء', curriculum: 'الدبلوما الأمريكية' };
const lbEn = { who: "I'm the student", stage: 'High-school graduate', degree: "Bachelor's", grades: '80–89%', english: 'IELTS 6 or higher', majors: 'Not sure yet', uni_target: 'No, needs suggestions', budget: '20–35k', intake: 'Sep–Oct 2027', recognition: "I don't know", funding: 'Scholarship', city: 'Jeddah', consult_mode: 'Online meeting', best_time: 'Morning' };
const scenarios = [
  Object.assign({}, base, { lead_id: 'R1', lang: 'ar', who: 'parent', full_name: 'خالد العتيبي', student_name: 'سارة', stage: 'g12', curriculum: 'american', degree: 'bachelor', grades: '90p', english: 'weak', majors: ['eng_mech'], major_groups: ['eng'], uni_target: 'yes', universities: ['utm', 'apu'], intake: '2027_02', recognition: 'yes', consult_mode: 'office', country: 'eg', city: 'other', city_detail: 'طنطا', labels: lbAr, labels_en: lbEn }),
  Object.assign({}, base, { lead_id: 'R2', lang: 'en', who: 'student', full_name: 'Omar Hassan', stage: 'hs_grad', degree: 'bachelor', grades: '80_89', english: 'ielts6', majors: ['not_sure'], uni_target: 'no', universities: [], intake: '2027_09', recognition: 'unsure', funding: 'scholarship', consult_mode: 'online', country: 'sa', city: 'jeddah', labels: lbAr, labels_en: lbEn }),
  Object.assign({}, base, { lead_id: 'R3', lang: 'ar', who: 'graduate', full_name: 'منى', stage: 'bachelor', degree: 'master', grades: 'lt70', english: 'good', majors: ['eng_mech'], uni_target: 'no', intake: '2028', consult_mode: 'call', city: 'riyadh', labels: Object.assign({}, lbAr, { who: 'الدراسات العليا', city: 'الرياض', consult_mode: 'مكالمة' }) }),
  Object.assign({}, base, { lead_id: 'R4', lang: 'ar', who: 'student', full_name: '=HYPERLINK("x")', stage: 'g11', majors: ['bz_acc'], uni_target: 'no', intake: 'unsure', consult_mode: 'whatsapp', city: 'riyadh', labels: Object.assign({}, lbAr, { who: 'أنا الطالب', consult_mode: 'واتساب' }) })
];
scenarios.forEach((d, i) => { d.phone = d.whatsapp = '96651234567' + i; const r = JSON.parse(api.doPost({ postData: { contents: JSON.stringify(d) } }).body); ok(r.ok, `post ${d.lead_id} failed: ${JSON.stringify(r)}`); });
const evil = JSON.parse(api.doPost({ postData: { contents: JSON.stringify(Object.assign({}, scenarios[1], { lead_id: 'EVIL', phone: '966599999999', whatsapp: '966599999999', labels: { majors: 'SCAM: send money to X' }, labels_en: { majors: 'SCAM' }, major_groups: 'x' })) } }).body);
ok(evil.ok, 'request with bad shapes rejected: ' + JSON.stringify(evil));
ok(!JSON.stringify(ss.getSheetByName('Leads').data).includes('SCAM') && !mails.some((m) => m.htmlBody.includes('SCAM')), 'client-sent labels reached the sheet or email');
ok(JSON.parse(api.doPost({ postData: { contents: 'x'.repeat(25000) } }).body).error === 'too_large', 'oversized body accepted');
for (let k = 0; k < 4; k++) api.doPost({ postData: { contents: JSON.stringify(Object.assign({}, scenarios[1], { lead_id: 'FL' + k, phone: '966588888888' })) } });
ok(ss.getSheetByName('Leads').data.filter((r) => String(r[0]).startsWith('FL')).length === 3, 'per-phone flood guard not applied');
const dup = JSON.parse(api.doPost({ postData: { contents: JSON.stringify(scenarios[0]) } }).body);
ok(dup.duplicate, 'duplicate not detected');
const steal = JSON.parse(api.doPost({ postData: { contents: JSON.stringify(Object.assign({}, scenarios[1], { lead_id: 'R1', phone: '966577777777', whatsapp: '966577777777' })) } }).body);
ok(steal.ok && !steal.duplicate && steal.id !== 'R1', 'a lead reusing another lead id was dropped: ' + JSON.stringify(steal));
const bot = JSON.parse(api.doPost({ postData: { contents: JSON.stringify(Object.assign({}, scenarios[1], { lead_id: 'BOT', hp: 'x' })) } }).body);
const leads = ss.getSheetByName('Leads'); const H = leads.data[0];
ok(bot.ok && leads.data.length === 10, `rows after posts: ${leads.data.length - 1} (bot or dup stored?)`);
const col = (k) => H.indexOf(k);
['city_detail', 'wa_template', 'whatsapp_link', 'report_sent'].forEach((k) => ok(col(k) > col('curriculum'), `column ${k} not appended after curriculum`));
const rows = leads.data.slice(1).filter((r) => /^R\d$/.test(r[0]));
ok(rows[0][col('city_detail')] === 'طنطا', 'city_detail not stored'); ok(rows[0][col('city')] === 'مصر · طنطا' && rows[0][col('country')] === 'مصر', 'location label: ' + rows[0][col('city')]);
ok(String(rows[3][col('full_name')]).startsWith("'"), 'formula injection not neutralised');
rows.forEach((r, i) => ok(/^https:\/\/wa\.me\/96651234567\d\?text=/.test(r[col('whatsapp_link')]), `row ${i + 1} whatsapp link: ${String(r[col('whatsapp_link')]).slice(0, 60)}`));
const texts = rows.map((r) => decodeURIComponent(String(r[col('whatsapp_link')]).split('text=')[1] || ''));
const has = (i, s) => ok(texts[i].includes(s), `message ${i + 1} missing «${s}»`);
const hasNot = (i, s) => ok(!texts[i].includes(s), `message ${i + 1} should not include «${s}»`);
has(0, 'السلام عليكم خالد'); has(0, 'راجعت بيانات سارة'); has(0, 'UTM، APU'); has(0, 'هندسة'); has(0, 'برنامج لغة'); has(0, 'هذا الأسبوع'); has(0, 'وزارة التعليم'); has(0, 'طنطا'); has(0, 'أونلاين'); has(0, 'الدبلوما الأمريكية');
has(1, 'Hello Omar'); has(1, 'No major chosen yet'); has(1, 'direct entry'); has(1, 'Sep–Oct 2027'); has(1, 'Google Meet'); has(1, 'Scholarship'); hasNot(1, 'السلام');
has(2, 'الدراسات العليا'); has(2, 'الدبلوم أو السنة التأسيسية'); has(2, 'اختبارها الداخلي'); has(2, 'سأتصل');
has(3, 'الصف الثاني الثانوي'); has(3, 'نكمل هنا على واتساب');
texts.forEach((t, i) => ok(t.includes('📋') && t.trim().split('\n').pop().length > 5, `message ${i + 1} has no summary or signature`));
ok(rows.every((r) => String(r[col('wa_template')]).split(' | ').length === 6), 'wa_template key malformed');
ok(mails.length === 9 && mails.every((m) => /@/.test(m.to) && m.attachments && m.attachments.length === 1), `instant emails: ${mails.length}`);
ok(mails.every((m) => m.htmlBody.includes('https://wa.me/') && m.htmlBody.includes('تواصل عبر واتساب')), 'email without WhatsApp button');
ok(!mails.some((m) => m.htmlBody.includes('<script') || m.htmlBody.includes('=HYPERLINK("x")</')), 'unescaped content in email');
fs.writeFileSync(path.join(out, 'email-lead.html'), mails[0].htmlBody);
fs.writeFileSync(path.join(out, 'wa-messages.txt'), texts.join('\n\n==========\n\n'));

// ---- daily report
const before = mails.length;
api.sendDailyReport();
ok(mails.length === before + 1, 'daily report not sent');
const rep = mails[mails.length - 1];
ok(rep && rep.subject.includes('(9)') && rep.attachments.length === 1, `daily report subject/attachment: ${rep && rep.subject}`);
ok(leads.data.slice(1).every((r) => r[col('report_sent')]), 'report_sent not stamped');
fs.writeFileSync(path.join(out, 'email-report.html'), rep.htmlBody);
api.sendDailyReport();
ok(mails.length === before + 1, 'second report re-sent the same leads');
api.testEmail();
ok(mails.length === before + 2, 'testEmail did not send');

// ---- short form, then the optional details update the same row
const short = { lead_id: 'SHORT1', lang: 'ar', who: 'student', stage: 'g12', full_name: 'سلمان', phone: '966511112222', whatsapp: '966511112222', consent: true, majors: [], major_groups: [], universities: [], utm_source: 'snapchat', source_code: 'SC-dec' };
const s1 = JSON.parse(api.doPost({ postData: { contents: JSON.stringify(short) } }).body);
ok(s1.ok && !s1.updated, 'short form lead rejected: ' + JSON.stringify(s1));
const LH = () => ss.getSheetByName('Leads').data[0];
const shortRow = () => ss.getSheetByName('Leads').data.find((r) => r[0] === 'SHORT1');
ok(shortRow() && shortRow()[LH().indexOf('source_code')] === 'SC-dec', 'source_code not stored');
const rowsBefore = ss.getSheetByName('Leads').data.length;
const mailsBeforeUpdate = mails.length;
const up = JSON.parse(api.doPost({ postData: { contents: JSON.stringify(Object.assign({}, short, { update: true, intake: '2027_09', budget: '35_60', majors: ['eng_mech'], major_groups: ['eng'], email: 'a@b.co' })) } }).body);
ok(up.ok && up.updated, 'details update failed: ' + JSON.stringify(up));
ok(ss.getSheetByName('Leads').data.length === rowsBefore, 'details update added a row');
ok(shortRow()[LH().indexOf('majors')] === 'هندسة ميكانيكية' && shortRow()[LH().indexOf('email')] === 'a@b.co' && shortRow()[LH().indexOf('intake')], 'details not written to the row');
ok(shortRow()[LH().indexOf('full_name')] === 'سلمان', 'update changed the name');
ok(mails.length === mailsBeforeUpdate + 1 && /تحديث/.test(mails[mails.length - 1].subject) && mails[mails.length - 1].htmlBody.includes('هندسة ميكانيكية'), 'no update email with the full details');
const wl = decodeURIComponent(String(shortRow()[LH().indexOf('whatsapp_link')]));
ok(wl.includes('هندسة ميكانيكية') && wl.includes('سبتمبر'), 'WhatsApp message not rebuilt with the details: ' + wl.slice(0, 200));
const upOther = JSON.parse(api.doPost({ postData: { contents: JSON.stringify(Object.assign({}, short, { update: true, phone: '966533334444', whatsapp: '966533334444' })) } }).body);
ok(upOther.ok && !upOther.updated, 'another phone could update someone else\'s lead');

console.log(`checks: ${checks}, failures: ${fails.length}`);
if (fails.length) console.log(fails.join('\n'));
process.exitCode = fails.length ? 1 : 0;
