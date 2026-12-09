#!/usr/bin/env node
// 066d: Service Worker / Offline-Cache. Echter SW auf localhost (Temp-Kopie von index.html+sw.js), echtes Firebase-SDK
// von gstatic (Netz noetig, nur Lesen des SDK; keine Firestore-Zugriffe, kein Login). Prueft: Offline-Start,
// Update online sofort, Notausschalter, Firestore-Persistenz (Offline-Schreiben ueberlebt Reload, ohne Backend).
const { chromium } = require('playwright');
const http = require('http'), fs = require('fs'), os = require('os'), path = require('path');
let ok = true;
const check = (n, c, d) => { console.log(`${c ? 'PASS' : 'FAIL'}  ${n}${d !== undefined ? ' :: ' + JSON.stringify(d) : ''}`); if (!c) ok = false; };
const ROOT = path.join(__dirname, '..');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fo066d-'));
const cp = f => fs.copyFileSync(path.join(ROOT, f), path.join(dir, f));
['index.html', 'sw.js', 'manifest.json'].forEach(cp);
const setBuild = b => fs.writeFileSync(path.join(dir, 'index.html'), fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8').replace(/const APP_BUILD = '[^']+'/, `const APP_BUILD = '${b}'`));
setBuild('TEST-BUILD-1');
// Minimal-Seite fuer die Persistenz-Pruefung (echtes SDK, kein Backend noetig)
fs.writeFileSync(path.join(dir, 'persist.html'), `<script type="module">
import { initializeApp } from 'https://www.gstatic.com/firebasejs/13.4.0/firebase-app.js';
import { initializeFirestore, persistentLocalCache, persistentMultipleTabManager, doc, setDoc, getDocsFromCache, collection } from 'https://www.gstatic.com/firebasejs/13.4.0/firebase-firestore.js';
const app = initializeApp({ apiKey: 'x', projectId: 'fo-066d-test', appId: 'x' });
const db = initializeFirestore(app, { localCache: persistentLocalCache({ tabManager: persistentMultipleTabManager() }) });
window.queueWrite = () => { setDoc(doc(db, 'offlinetest/a'), { v: 42 }).catch(() => {}); return new Promise(r => setTimeout(r, 800)); };
window.readCache = async () => (await getDocsFromCache(collection(db, 'offlinetest'))).docs.map(d => ({ id: d.id, v: d.data().v, pending: d.metadata.hasPendingWrites }));
navigator.serviceWorker.register('sw.js').then(() => { window.ready = true; });
</script>`);
const srv = http.createServer((q, r) => {
  const f = path.join(dir, q.url.split('?')[0] === '/' ? 'index.html' : q.url.split('?')[0]);
  if (!fs.existsSync(f)) { r.writeHead(404); return r.end(); }
  const ext = path.extname(f);
  r.writeHead(200, { 'content-type': ext === '.js' ? 'text/javascript' : ext === '.json' ? 'application/json' : 'text/html', 'cache-control': 'max-age=600' });
  r.end(fs.readFileSync(f));
});
const build = p => p.evaluate(() => (document.getElementById('app-build-marker') || {}).textContent || '');
(async () => {
  await new Promise(r => srv.listen(0, r));
  const base = `http://localhost:${srv.address().port}`;
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 360, height: 800 } });
  const page = await ctx.newPage();
  await page.goto(base + '/');
  await page.waitForFunction(() => navigator.serviceWorker.controller || false, null, { timeout: 15000 }).catch(() => {});
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.reload(); // jetzt vom SW kontrolliert -> SDK/Seite werden abgelegt
  await page.waitForFunction(() => /Build: TEST-BUILD-1/.test((document.getElementById('app-build-marker') || {}).textContent || ''), null, { timeout: 15000 });
  check('Online: SW kontrolliert Seite, Build 1 sichtbar', await page.evaluate(() => !!navigator.serviceWorker.controller), await build(page));
  const keys = await page.evaluate(async () => { const o = {}; for (const k of await caches.keys()) o[k] = (await (await caches.open(k)).keys()).length; return o; });
  check('Caches gefuellt (Shell >=1, Static >=3 SDK-Dateien)', (keys['fuelofit-shell-v2'] || 0) >= 1 && (keys['fuelofit-static-v2'] || 0) >= 3, keys);

  // Offline-Start
  await ctx.setOffline(true);
  await page.reload();
  await page.waitForFunction(() => /Build: TEST-BUILD-1/.test((document.getElementById('app-build-marker') || {}).textContent || ''), null, { timeout: 15000 });
  // Playwright setzt navigator.onLine nicht um -> Zustand fuer den Banner-Test selbst simulieren
  const banner = await page.evaluate(() => { Object.defineProperty(navigator, 'onLine', { get: () => false, configurable: true }); window.dispatchEvent(new Event('offline')); const d1 = getComputedStyle(document.getElementById('offline-banner')).display; Object.defineProperty(navigator, 'onLine', { get: () => true, configurable: true }); window.dispatchEvent(new Event('online')); return d1 + '/' + getComputedStyle(document.getElementById('offline-banner')).display; });
  check('Offline-Start: App-Shell + Build sichtbar; Offline-Hinweis an/aus', banner === 'block/none' && (await build(page)) === 'Build: TEST-BUILD-1', { build: await build(page), banner });
  check('Offline-Start: Firebase-Module geladen (Login- oder App-Bereich vorhanden)', await page.evaluate(() => !!document.querySelector('#app-container, #login-screen, #login-container')));

  // Update online: neue Version, sofort sichtbar (ohne zweites Neuladen)
  await ctx.setOffline(false);
  setBuild('TEST-BUILD-2');
  await page.reload();
  await page.waitForFunction(() => /Build: TEST-BUILD-2/.test((document.getElementById('app-build-marker') || {}).textContent || ''), null, { timeout: 15000 }).catch(() => {});
  check('Update: erstes Neuladen online zeigt neuen Build', (await build(page)).includes('TEST-BUILD-2'), await build(page));
  await ctx.setOffline(true); await page.reload();
  await page.waitForTimeout(500);
  check('Offline danach: liefert neuen Build 2 (nicht den alten) aus dem Cache', (await build(page)).includes('TEST-BUILD-2'), await build(page));
  await ctx.setOffline(false);

  // Notausschalter (bleibt aus, bis ?sw=on)
  await page.goto(base + '/?sw=off');
  await page.waitForFunction(() => !location.search, null, { timeout: 15000 });
  await page.waitForTimeout(800);
  await page.reload(); await page.waitForTimeout(800);
  let st = await page.evaluate(async () => ({ regs: (await navigator.serviceWorker.getRegistrations()).length, caches: (await caches.keys()).length, url: location.search }));
  check('Notausschalter: ?sw=off -> keine Registrierung, keine Caches, saubere URL, bleibt aus nach Reload', st.regs === 0 && st.caches === 0 && st.url === '', st);
  await page.goto(base + '/?sw=on'); await page.waitForFunction(() => !location.search, null, { timeout: 15000 });
  await page.waitForFunction(() => navigator.serviceWorker.getRegistrations().then(r => r.length > 0), null, { timeout: 15000 });
  check('Notausschalter: ?sw=on schaltet SW wieder ein', true);
  await ctx.close();

  // Firestore-Persistenz (frischer Kontext, offline schreiben, Reload, aus Cache lesen)
  const ctx2 = await browser.newContext(); const p2 = await ctx2.newPage();
  await p2.goto(base + '/persist.html'); await p2.waitForFunction(() => window.ready, null, { timeout: 15000 });
  await p2.reload(); await p2.waitForTimeout(1500); await p2.waitForFunction(() => window.ready, null, { timeout: 15000 });
  await ctx2.setOffline(true);
  await p2.evaluate(() => window.queueWrite());
  await p2.reload(); await p2.waitForFunction(() => window.ready, null, { timeout: 15000 });
  const rows = await p2.evaluate(() => window.readCache());
  check('Firestore: Offline-Schreibzugriff ueberlebt Reload (persistenter Cache, pending)', rows.length === 1 && rows[0].v === 42 && rows[0].pending === true, rows);
  await browser.close(); srv.close();
  process.exit(ok ? 0 : 1);
})().catch(e => { console.error(e); process.exit(2); });
