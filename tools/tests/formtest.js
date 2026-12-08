// Every site function and the lead form, against a fake Apps Script API, in both languages.
const { chromium } = require('playwright');
const fs = require('fs'), vm = require('vm');
const ctxv = { window: {} }; vm.createContext(ctxv); vm.runInContext(fs.readFileSync(require('path').join(__dirname, '../../assets/js/content.js'), 'utf8'), ctxv);
const D = JSON.parse(JSON.stringify(ctxv.window.RIHLA_DEFAULTS));
const URL = (process.env.SITE_URL || 'http://localhost:8080/');
const API = 'https://script.google.com/macros/s/FAKE/exec';
const fails = []; let checks = 0;
const ok = (c, m) => { checks++; if (!c) fails.push(m); };

async function open(b, { lang = 'ar', api = true, cfg = null, post = 'ok', w = 1280, h = 860, query = '', keep = false } = {}) {
  const ctx = await b.newContext({ viewport: { width: w, height: h }, timezoneId: 'Asia/Riyadh' });
  const p = await ctx.newPage();
  p.errs = []; p.posts = [];
  p.on('pageerror', e => p.errs.push(e.message));
  p.on('console', m => { if (m.type() === 'error' && !/Failed to load resource|THREE/.test(m.text())) p.errs.push(m.text()); });
  await p.route('**/assets/js/config.js*', r => r.fulfill({ contentType: 'application/javascript', body: `window.RIHLA_CONFIG={SHEET_API_URL:'${api ? API : ''}'}` }));
  await p.route('https://script.google.com/**', async r => {
    const req = r.request();
    if (req.method() === 'POST') {
      p.posts.push(JSON.parse(req.postData()));
      const mode = typeof p.postMode === 'string' ? p.postMode : post;
      if (mode === 'fail') return r.abort('failed');
      if (mode === 'error') return r.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify({ ok: false, error: 'invalid' }) });
      if (mode === 'slow') await new Promise(res => setTimeout(res, 1500));
      const last = p.posts[p.posts.length - 1];
      return r.fulfill({ contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify({ ok: true, id: last.lead_id, whatsapp: '966500000002' }) });
    }
    if (p.cfgMode === 'hang') return; // never answer
    r.fulfill({ contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(cfg || { ok: true, settings: {}, texts: {} }) });
  });
  await p.addInitScript(([l, keep]) => { try { if (!keep && !sessionStorage.t) { localStorage.clear(); sessionStorage.t = 1; } localStorage.setItem('rihla_lang', JSON.stringify(l)); } catch (e) {} }, [lang, keep]);
  await p.goto(URL + query, { waitUntil: 'domcontentloaded' });
  await p.waitForSelector('#leadform .step', { timeout: 15000 });
  await p.waitForTimeout(400);
  return p;
}
const c = async (p, s) => { await p.click(s); await p.waitForTimeout(80); };
const err = (p) => p.textContent('#ferr');
const step = (p) => p.evaluate(() => Number(document.querySelector('#leadform .step')?.dataset.step ?? -1));
async function toForm(p) { await p.evaluate(() => document.getElementById('start').scrollIntoView()); await p.waitForTimeout(150); }
// The short form: step 0 = who + stage, step 1 = contact. After the lead is saved, the optional details (extras).
async function short(p, { who = 'student', stage = 'g12', name = 'Sara Ahmed', phone = '0512345678', consent = true } = {}) {
  await c(p, `[data-field="who"][data-id="${who}"]`); await c(p, `[data-field="stage"][data-id="${stage}"]`); await c(p, '[data-next]');
  await p.fill('input[name="name"]', name); await p.fill('input[name="phone"]', phone);
  if (consent) await p.check('input[name="consent"]');
}
const inExtras = (p) => p.$('.step--extras').then(Boolean);

(async () => {
  const b = await chromium.launch({ args: ['--use-gl=swiftshader'] });
  for (const lang of ['ar', 'en']) {
    const L = (s) => `[${lang}] ${s}`;
    // A. Step 0: two required answers, two steps in all.
    let p = await open(b, { lang }); await toForm(p);
    const gl = await p.textContent('[data-field="who"][data-id="graduate"]');
    ok(lang === 'ar' ? gl.trim() === 'الدراسات العليا' : gl.trim() === 'Postgraduate studies', L('graduate option label: ' + gl));
    ok(/2/.test(await p.textContent('#steplabel')), L('step label does not say 2 steps: ' + await p.textContent('#steplabel')));
    await c(p, '[data-next]'); ok((await err(p)).length > 3 && await step(p) === 0, L('step 0 advances without answers'));
    await c(p, '[data-field="who"][data-id="student"]'); ok((await err(p)) === '', L('error not cleared after answering'));
    await c(p, '[data-next]'); ok(await step(p) === 0, L('step 0 advances with only one answer'));
    await c(p, '[data-field="stage"][data-id="g12"]');
    ok(!(await p.$('[data-field="system"]')), L('high-school system asked in the short form'));
    await c(p, '[data-next]'); ok(await step(p) === 1, L('step 0 does not advance with who + stage'));
    ok(!(await p.$('input[name="email"]')) && !(await p.$('[data-field="country"]')) && !(await p.$('[data-field="mode"]')), L('optional questions still in the short form'));
    // B. Back keeps answers; reload restores the draft; language switch keeps step.
    await c(p, '[data-back]'); ok(await p.getAttribute('[data-field="stage"][data-id="g12"]', 'aria-pressed') === 'true', L('back loses answers'));
    await c(p, '[data-next]');
    await p.reload({ waitUntil: 'domcontentloaded' }); await p.waitForSelector('#leadform .step'); await p.waitForTimeout(300);
    ok(await step(p) === 1, L('reload does not restore the draft'));
    await toForm(p); await c(p, '[data-lang]'); ok(await step(p) === 1, L('language switch loses the step'));
    await c(p, '[data-lang]');
    await p.context().close();

    // C. Contact validation and phone formats.
    p = await open(b, { lang }); await toForm(p);
    await c(p, '[data-field="who"][data-id="parent"]'); await c(p, '[data-field="stage"][data-id="g12"]'); await c(p, '[data-next]');
    ok(await p.isVisible('input[name="studentName"]'), L('parent: no student-name field'));
    await c(p, '[data-next]'); ok(await step(p) === 1 && (await err(p)).length > 3, L('submits with empty contact'));
    await p.fill('input[name="name"]', '   '); await p.fill('input[name="phone"]', '0512345678'); await p.check('input[name="consent"]'); await c(p, '[data-next]');
    ok(p.posts.length === 0, L('whitespace name accepted'));
    await p.fill('input[name="name"]', 'Ali');
    for (const [ph, good] of [['05123', false], ['abc', false], ['0612345678', false], ['0512345678', true], ['512345678', true], ['+966 51 234 5678', true], ['00966512345678', true], ['+44 7911 123456', true]]) {
      await p.fill('input[name="phone"]', ph);
      await p.uncheck('input[name="consent"]'); await c(p, '[data-next]');
      const e = await err(p);
      ok(/0512345678/.test(e) === !good, L(`phone "${ph}" ${good ? 'rejected' : 'accepted'} (${e})`));
    }
    await p.fill('input[name="phone"]', '0512345678'); await p.check('input[name="consent"]');
    await p.uncheck('input[name="waSame"]'); await p.waitForTimeout(100);
    ok(await p.isVisible('input[name="whatsapp"]'), L('whatsapp field missing when unticked'));
    await p.fill('input[name="whatsapp"]', '123'); await c(p, '[data-next]'); ok(p.posts.length === 0, L('bad whatsapp accepted'));
    await p.fill('input[name="whatsapp"]', '0555555555');
    await p.fill('input[name="name"]', '<img src=x onerror="window.__x=1">Ali');
    // D. Double submit sends once; the lead is saved before any optional question.
    p.postMode = 'slow';
    await p.evaluate(() => { const b = document.querySelector('[data-next]'); b.click(); b.click(); document.getElementById('leadform').requestSubmit(); });
    await p.waitForSelector('.step--extras', { timeout: 8000 });
    ok(p.posts.length === 1, L(`double submit sent ${p.posts.length} posts`));
    const post = p.posts[0];
    ok(post.phone === '966512345678' && post.whatsapp === '966555555555' && post.who === 'parent' && post.stage === 'g12' && !post.update, L('payload wrong: ' + JSON.stringify([post.phone, post.whatsapp, post.who, post.update])));
    ok(post.source_code === 'WEB', L('source code without utm: ' + post.source_code));
    ok(await p.evaluate(() => !window.__x && !document.querySelector('.success img')), L('name HTML was injected'));
    ok(!(await p.evaluate(() => localStorage.rihla_form)), L('draft kept after the lead was saved'));
    // E. Extras: the high-school system for school stages, several majors, location, email; sent as an update.
    p.postMode = 'ok';
    ok(!!(await p.$('[data-field="system"][data-id="ib"]')), L('system question missing in extras for grade 12'));
    await c(p, '[data-field="system"][data-id="american"]');
    await c(p, '[data-group="eng"]'); await c(p, '[data-field="majors"][data-id="eng_mech"]');
    await c(p, '[data-group="health"]');
    ok(!(await p.$('[data-sub="eng"]')) && await p.isVisible('[data-sub="health"]'), L('opening a field should close the other'));
    await c(p, '[data-sub="health"] [data-field="majors"][data-id="hl_med"]');
    ok((await p.$$('.picked .chip')).length === 2, L('picked row should list 2 majors'));
    await c(p, '[data-field="intake"][data-id="2027_09"]'); await c(p, '[data-field="budget"][data-id="20_35"]');
    ok(!(await p.$('[data-cities]')), L('cities shown before a country'));
    await c(p, '[data-field="country"][data-id="eg"]');
    ok(await p.isVisible('[data-cities="eg"]'), L('Egypt cities not shown'));
    await c(p, '[data-field="city"][data-id="other"]');
    ok(await p.isVisible('input[name="cityOther"]'), L('text box missing after choosing other'));
    await p.fill('input[name="cityOther"]', 'Tanta');
    ok(/CAI|HBE/.test(await p.textContent('[data-route] .route')), L('route did not follow the country answer'));
    await p.fill('input[name="email"]', 'a@b'); await c(p, '[data-next]');
    ok(p.posts.length === 1 && /@|mail|البريد/.test(await err(p)), L('bad email accepted'));
    await p.fill('input[name="email"]', 'sara@example.com');
    await c(p, '[data-next]'); await p.waitForSelector('.success__cta', { timeout: 6000 });
    const up = p.posts[1] || {};
    ok(up.update === true && up.lead_id === post.lead_id && up.phone === post.phone, L('details not sent as an update of the same lead: ' + JSON.stringify([up.update, up.lead_id, post.lead_id, up.phone, post.phone, p.posts.length])));
    ok(up.curriculum === 'american' && up.majors.join() === 'eng_mech,hl_med' && up.major_groups.includes('health') && up.intake === '2027_09' && up.email === 'sara@example.com', L('details payload: ' + JSON.stringify([up.curriculum, up.majors, up.intake, up.email])));
    ok(up.country === 'eg' && up.city === 'other' && up.city_detail === 'Tanta', L('location payload: ' + JSON.stringify([up.country, up.city, up.city_detail])));
    ok((await p.getAttribute('.success a[href*="wa.me"]', 'href')).includes('966500000002'), L('success WhatsApp not routed to assigned consultant'));
    await p.reload({ waitUntil: 'domcontentloaded' }); await p.waitForSelector('#leadform .step'); await p.waitForTimeout(300);
    ok(await step(p) === 0 && await p.getAttribute('[data-field="who"][data-id="parent"]', 'aria-pressed') === 'false', L('form not reset after success'));
    ok(!p.errs.length, L('errors: ' + p.errs.join(' | ')));
    await p.context().close();

    // F. Skipping the details sends nothing more; the language switch keeps the details step.
    p = await open(b, { lang }); await toForm(p); await short(p, { stage: 'bachelor' });
    await c(p, '[data-next]'); await p.waitForSelector('.step--extras', { timeout: 6000 });
    ok(!(await p.$('[data-field="system"]')), L('system asked for a bachelor holder'));
    await c(p, '[data-lang]'); ok(await inExtras(p), L('language switch lost the details step'));
    await c(p, '[data-lang]');
    await c(p, '[data-skip]'); await p.waitForSelector('.success__cta', { timeout: 6000 });
    ok(p.posts.length === 1, L('skip sent ' + p.posts.length + ' posts'));
    await p.context().close();

    // G. A consultant picked on a team card goes with the lead.
    p = await open(b, { lang });
    await p.evaluate(() => document.getElementById('team').scrollIntoView({ block: 'center', behavior: 'instant' }));
    ok((await p.$$('[data-pick]')).length === 3, L('expected 3 consultant buttons'));
    ok((await p.$$('.team .avatar img')).length === 3, L('team photos missing'));
    await c(p, '[data-pick="ashraf"]'); await p.waitForTimeout(900);
    ok(/أشرف|Ashraf/.test(await p.textContent('.chosen')), L('form banner missing chosen consultant'));
    await short(p);
    await c(p, '[data-field="consultant"][data-id="asmaa"]');
    ok(await p.getAttribute('[data-pick="asmaa"]', 'aria-pressed') === 'true', L('team cards not synced with form choice'));
    await c(p, '[data-next]'); await p.waitForSelector('.step--extras', { timeout: 6000 });
    ok(p.posts[0].preferred_consultant === 'asmaa', L('payload consultant wrong: ' + p.posts[0].preferred_consultant));
    await p.context().close();

    // H. API failure: WhatsApp fallback with the request id and the source code; a retry reuses the id.
    p = await open(b, { lang, post: 'fail', query: '?utm_source=tiktok&utm_campaign=dec' }); await toForm(p); await short(p);
    await c(p, '[data-next]'); await p.waitForTimeout(600);
    const fb = decodeURIComponent(await p.getAttribute('#ferr a[href*="wa.me"]', 'href') || '');
    ok(fb.includes(p.posts[0].lead_id) && fb.includes('TT-dec'), L('WhatsApp fallback without request id or source code: ' + fb));
    ok(await p.isEnabled('[data-next]'), L('submit stays disabled after failure'));
    p.postMode = 'ok'; await c(p, '[data-next]'); await p.waitForSelector('.step--extras', { timeout: 5000 });
    ok(p.posts.length === 2 && p.posts[1].lead_id === p.posts[0].lead_id, L('retry did not reuse the same request id'));
    await p.context().close();
    p = await open(b, { lang, post: 'error' }); await toForm(p); await short(p);
    await c(p, '[data-next]'); await p.waitForTimeout(500);
    ok(!(await inExtras(p)) && (await err(p)).length > 5, L('API ok:false shown as success'));
    await p.context().close();

    // I. Preview mode (no API).
    p = await open(b, { lang, api: false }); await toForm(p); await short(p); await c(p, '[data-next]');
    await p.waitForSelector('.step--extras'); ok(await p.isVisible('.note--warn') && p.posts.length === 0, L('preview mode not flagged'));
    await p.context().close();

    // J. The sheet as it is live: old texts are overridden for the locked keys, photos fill in, pixels wait for consent,
    //    source codes reach WhatsApp links and the payload, booking button from the sheet.
    const cfg = { ok: true, settings: { booking_url: 'https://calendar.app.google/x', meta_pixel_id: '123', tiktok_pixel_id: 'TT1', whatsapp_number: '966538275929' },
      texts: { brand: { ar: 'الدراسة في ماليزيا', en: 'Study in Malaysia' }, stat2_n: { ar: '4,000+', en: '4,000+' }, s1_title: { ar: 'عنوان من الشيت', en: 'Sheet title' } },
      universities: D.universities.filter(u => u.id !== 'monash'), universityTypes: D.universityTypes, majorGroups: D.majorGroups, majors: D.majors, options: D.options,
      team: D.team.map(({ photo, ...m }) => m) };
    p = await open(b, { lang, cfg, query: '?utm_source=snapchat&utm_campaign=sep27&ref=ahmad' }); await toForm(p);
    ok(await p.textContent('.site-header .brand b') === 'Pioneer', L('sheet overrode the company name'));
    ok((await p.$$eval('.stats b', els => els.map(e => e.textContent))).slice(0, 2).join() === '12+,5,000+', L('sheet overrode the figures'));
    ok(/عنوان من الشيت|Sheet title/.test(await p.textContent('#s1 h2')), L('sheet can no longer edit other texts'));
    ok((await p.$$('.team .avatar img')).length === 3, L('photos lost when the sheet has no photo column'));
    const fl = decodeURIComponent(await p.getAttribute('.wa-float', 'href'));
    ok(fl.includes('966538275929') && fl.includes('SC-sep27-ahmad'), L('floating WhatsApp link: ' + fl));
    ok(await p.isVisible('#consent'), L('consent bar missing with a pixel id'));
    ok(!(await p.evaluate(() => !!document.querySelector('script[src*="fbevents"], script[src*="tiktok"]'))), L('pixel loaded before consent'));
    await p.route(/connect\.facebook\.net|analytics\.tiktok\.com/, r => r.fulfill({ contentType: 'application/javascript', body: '' }));
    await c(p, '#consent [data-c="yes"]');
    ok(await p.evaluate(() => !!document.querySelector('script[src*="fbevents"]') && !!document.querySelector('script[src*="analytics.tiktok.com"]')), L('pixels not loaded after consent'));
    await p.evaluate(() => { window.__ev = []; window.fbq = (...a) => window.__ev.push(['fb', ...a]); window.ttq.track = (...a) => window.__ev.push(['tt', ...a]); window.snaptr = (...a) => window.__ev.push(['sc', ...a]); });
    await short(p); await c(p, '[data-next]'); await p.waitForSelector('.step--extras', { timeout: 6000 });
    const last = p.posts[p.posts.length - 1];
    ok(last.utm_source === 'snapchat' && last.utm_campaign === 'sep27' && last.ref === 'ahmad' && last.source_code === 'SC-sep27-ahmad', L('tracking params not sent'));
    await p.evaluate(() => document.querySelector('.wa-float').addEventListener('click', (e) => e.preventDefault()));
    await c(p, '.wa-float');
    const ev = await p.evaluate(() => window.__ev);
    ok(ev.some(e => e[0] === 'fb' && e[2] === 'Lead') && ev.some(e => e[0] === 'tt' && e[1] === 'SubmitForm') && ev.some(e => e[0] === 'sc' && e[2] === 'SIGN_UP'), L('lead events: ' + JSON.stringify(ev)));
    ok(ev.some(e => e[0] === 'fb' && e[2] === 'Contact') && ev.some(e => e[0] === 'tt' && e[1] === 'Contact'), L('WhatsApp tap not tracked: ' + JSON.stringify(ev)));
    await c(p, '[data-skip]'); await p.waitForSelector('.success__cta');
    ok(await p.isVisible('.success a[href*="calendar"]'), L('booking button missing with booking_url'));
    await p.reload({ waitUntil: 'domcontentloaded' }); await p.waitForTimeout(500);
    ok(!(await p.isVisible('#consent')), L('consent asked again after accepting'));
    await p.context().close();

    // K. Config API hangs: page still comes up quickly with defaults.
    const t0 = Date.now();
    const ctxH = await b.newContext({ viewport: { width: 1280, height: 860 } }); const ph = await ctxH.newPage();
    await ph.route('**/assets/js/config.js*', r => r.fulfill({ contentType: 'application/javascript', body: `window.RIHLA_CONFIG={SHEET_API_URL:'${API}'}` }));
    await ph.route('https://script.google.com/**', () => {});
    await ph.addInitScript((l) => { try { localStorage.clear(); localStorage.setItem('rihla_lang', JSON.stringify(l)); } catch (e) {} }, lang);
    await ph.goto(URL, { waitUntil: 'domcontentloaded' }); await ph.waitForSelector('#leadform .step', { timeout: 10000 });
    ok(Date.now() - t0 < 6000, L(`hung config delays page ${Date.now() - t0}ms`));
    await ctxH.close();

    // L. Page features: tabs, privacy dialog, nav, mobile CTA and WhatsApp bubble.
    p = await open(b, { lang });
    for (const ty of ['public', 'glc', 'private', 'branch']) {
      await p.evaluate((ty) => document.querySelector(`[data-type="${ty}"]`).click(), ty);
      const shown = await p.evaluate(() => [...document.querySelectorAll('#typepanel .unis li')].map(li => li.firstChild.textContent));
      const want = D.universities.filter(u => u.type === ty).map(u => u.short);
      ok(JSON.stringify(shown) === JSON.stringify(want), L(`type tab ${ty} shows ${shown}`));
    }
    await p.evaluate(() => document.querySelector('.site-footer [data-privacy]').click()); await p.waitForTimeout(150);
    ok(await p.evaluate(() => document.getElementById('privacy').open), L('privacy dialog does not open from footer'));
    await p.keyboard.press('Escape'); await p.waitForTimeout(150);
    ok(!(await p.evaluate(() => document.getElementById('privacy').open)), L('privacy dialog does not close on Escape'));
    await toForm(p); await c(p, '[data-field="who"][data-id="student"]'); await c(p, '[data-field="stage"][data-id="g12"]'); await c(p, '[data-next]');
    await p.evaluate(() => document.querySelector('#leadform [data-privacy]').click()); await p.waitForTimeout(150);
    ok(await p.evaluate(() => document.getElementById('privacy').open), L('privacy dialog does not open from form'));
    await p.click('#privacy [data-close]'); await p.waitForTimeout(150);
    ok(await step(p) === 1, L('privacy link changed form step'));
    await p.click('.nav a[href="#parents"]'); await p.waitForTimeout(1200);
    ok(await p.evaluate(() => window.__rihla.scene()) === 'parents', L('nav link to parents'));
    await p.context().close();
    p = await open(b, { lang, w: 390, h: 844 });
    await p.evaluate(() => scrollTo(0, 0)); await p.waitForTimeout(400);
    const ctaTop = await p.evaluate(() => document.getElementById('mobile-cta').classList.contains('show'));
    await p.evaluate(() => document.getElementById('s3').scrollIntoView({ behavior: 'instant' })); await p.waitForTimeout(400);
    const ctaMid = await p.evaluate(() => document.getElementById('mobile-cta').classList.contains('show'));
    const waMid = await p.evaluate(() => !document.querySelector('.wa-float').classList.contains('is-off'));
    await p.evaluate(() => document.getElementById('start').scrollIntoView({ behavior: 'instant' })); await p.waitForTimeout(400);
    const ctaForm = await p.evaluate(() => document.getElementById('mobile-cta').classList.contains('show'));
    const waForm = await p.evaluate(() => document.querySelector('.wa-float').classList.contains('is-off'));
    ok(!ctaTop && ctaMid && !ctaForm, L(`mobile CTA top=${ctaTop} mid=${ctaMid} form=${ctaForm}`));
    ok(waMid && waForm, L(`WhatsApp bubble on phone: shown mid=${waMid}, hidden at form=${waForm}`));
    const overflow = await p.evaluate(() => document.documentElement.scrollWidth - innerWidth);
    ok(overflow <= 0, L(`horizontal scroll on phone: ${overflow}px`));
    await p.context().close();
  }
  await b.close();
  console.log(`checks: ${checks}, failures: ${fails.length}`);
  console.log(fails.join('\n'));
  process.exitCode = fails.length ? 1 : 0;
})();
