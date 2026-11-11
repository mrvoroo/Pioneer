// Builds apps-script/Code.gs from the template, seeding the sheet with the site's default content.
// Run after editing assets/js/content.js:  node tools/build-gs.js
const fs = require('fs'), path = require('path'), vm = require('vm');
const root = path.join(__dirname, '..');
const ctx = { window: {} };
vm.createContext(ctx);
vm.runInContext(fs.readFileSync(path.join(root, 'assets/js/content.js'), 'utf8'), ctx);
// Private settings (notification emails, signatures) live in tools/private.json, which is git-ignored,
// so they never reach the public repo or the content.js that every visitor downloads.
const privFile = path.join(__dirname, 'private.json');
const priv = fs.existsSync(privFile) ? JSON.parse(fs.readFileSync(privFile, 'utf8')) : JSON.parse(fs.readFileSync(path.join(__dirname, 'private.example.json'), 'utf8'));
const PRIVATE_SETTINGS = priv.settings || {}, PRIVATE_TEAM = priv.team || {};
const D = ctx.window.RIHLA_DEFAULTS;
D.settings = Object.assign({}, D.settings, PRIVATE_SETTINGS);
D.team = D.team.map((m) => Object.assign({}, m, PRIVATE_TEAM[m.id] || {}));
const seed = JSON.stringify(D, null, 1);
const tpl = fs.readFileSync(path.join(root, 'apps-script/Code.template.gs'), 'utf8');
if (!tpl.includes('/*__SEED__*/ {}')) throw new Error('seed marker missing');
fs.writeFileSync(path.join(root, 'apps-script/Code.gs'), tpl.replace('/*__SEED__*/ {}', seed));
console.log('apps-script/Code.gs written,', Math.round(seed.length / 1024), 'KB of seed data');
