/**
 * Prüfskript: laedt alle Module, validiert die Slash-Commands und testet die GIF-Erkennung.
 * Ausfuehren mit: npm run check
 */
const fs = require('node:fs');
const path = require('node:path');

const moduleFiles = [
  'general',
  'moderation',
  'tickets',
  'protection',
  'welcome',
  'logging',
  'suggestions',
  'giveaways',
  'serverstats',
  'privatevoice',
  'rewards',
  'news',
  'register',
  'social',
  'support',
  'team',
  'premium',
];

let failed = false;
function fail(msg) {
  failed = true;
  console.error('FEHLER:', msg);
}

const commands = [];
const components = [];
const modals = [];
const allMods = [];

for (const name of moduleFiles) {
  const mod = require(`./commands/${name}`);
  allMods.push(mod);
  for (const c of mod.commands || []) commands.push(c);
  for (const c of mod.components || []) components.push({ ...c, module: name });
  for (const m of mod.modals || []) modals.push({ ...m, module: name });
}

// 1) Commands validieren
const names = new Set();
for (const cmd of commands) {
  try {
    if (!cmd.data || typeof cmd.data.toJSON !== 'function') {
      fail(`Command ohne gueltigen Builder`);
      continue;
    }
    const json = cmd.data.toJSON();
    if (!json.name) fail('Command ohne Namen');
    if (names.has(json.name)) fail(`Doppelter Command-Name: ${json.name}`);
    names.add(json.name);
    if (typeof cmd.execute !== 'function') fail(`Command ${json.name} hat keine execute-Funktion`);
    if (json.options && json.options.length > 25) fail(`Command ${json.name} hat mehr als 25 Optionen`);
    for (const opt of json.options || []) {
      if (opt.options && opt.options.length > 25) fail(`Command ${json.name}/${opt.name} hat mehr als 25 Unteroptionen`);
      for (const sub of opt.options || []) {
        if (!sub.description || sub.description.length > 100) fail(`Beschreibung zu lang: ${json.name}/${opt.name}/${sub.name}`);
      }
    }
  } catch (err) {
    fail(`Command-Validierung: ${err.message}`);
  }
}

// 2) Component-/Modal-Handler validieren
for (const c of [...components, ...modals]) {
  if (!c.customId && !c.prefix) fail(`Handler in ${c.module} ohne customId/prefix`);
  if (typeof c.handle !== 'function') fail(`Handler ${c.customId || c.prefix} in ${c.module} ohne handle-Funktion`);
}
const ids = components.map((c) => c.customId || c.prefix);
const dupes = ids.filter((id, i) => ids.indexOf(id) !== i);
if (dupes.length) fail(`Doppelte Component-IDs: ${dupes.join(', ')}`);
const modalIds = modals.map((m) => m.customId || m.prefix);
const dupesM = modalIds.filter((id, i) => modalIds.indexOf(id) !== i);
if (dupesM.length) fail(`Doppelte Modal-IDs: ${dupesM.join(', ')}`);

// 3) GIF-Erkennung testen
const { resolveGif, gifFiles } = require('./lib/gif');
const assetsDir = path.join(__dirname, '..', 'assets');
const testGif = path.join(assetsDir, '__check_test__.gif');
const assetsExisted = fs.existsSync(assetsDir);
const existingGif = resolveGif();
let gifOk = true;
if (existingGif) {
  if (gifFiles().length !== 1) {
    fail('gifFiles() liefert nicht genau eine GIF');
    gifOk = false;
  }
} else {
  try {
    fs.mkdirSync(assetsDir, { recursive: true });
    fs.writeFileSync(testGif, Buffer.from('R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw==', 'base64'));
    if (resolveGif() !== testGif) {
      fail('Test-GIF wurde nicht erkannt');
      gifOk = false;
    }
    if (gifFiles().length !== 1) {
      fail('gifFiles() liefert Test-GIF nicht zurueck');
      gifOk = false;
    }
  } catch (err) {
    fail(`GIF-Test: ${err.message}`);
    gifOk = false;
  } finally {
    try {
      fs.rmSync(testGif, { force: true });
      if (!assetsExisted) fs.rmSync(assetsDir, { recursive: true, force: true });
    } catch {}
  }
}

// 4) Webseite und Dashboard pruefen
const webDir = path.join(__dirname, '..', 'web');
let webOk = true;
for (const f of ['index.html', 'dashboard.html', 'style.css', 'landing.js', 'dashboard.js', 'logo.webp']) {
  if (!fs.existsSync(path.join(webDir, f))) {
    fail(`Web-Datei fehlt: web/${f}`);
    webOk = false;
  }
}
const webServer = require('./web/server');
if (typeof webServer.createApp !== 'function' || typeof webServer.startWebServer !== 'function') {
  fail('src/web/server.js exportiert createApp/startWebServer nicht');
  webOk = false;
}

console.log(`Module: ${allMods.length}`);
console.log(`Slash-Commands: ${commands.length} (${[...names].join(', ')})`);
console.log(`Component-Handler: ${components.length}, Modal-Handler: ${modals.length}`);
console.log(`GIF-Erkennung: ${gifOk ? 'OK' : 'FEHLGESCHLAGEN'}${existingGif ? ` (gefunden: ${path.basename(existingGif)})` : ' (Test-GIF temporaer erstellt)'}`);
console.log(`Webseite & Dashboard: ${webOk ? 'OK (web/ + src/web/server.js)' : 'FEHLGESCHLAGEN'}`);

if (failed) {
  console.error('\nPruefung FEHLGESCHLAGEN');
  process.exit(1);
}
console.log('\nPruefung erfolgreich');
