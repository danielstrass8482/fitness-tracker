#!/usr/bin/env node
// 076 - Zutaten bekommen Nährwerte nur über ID oder exakt gleichen Namen (nie über Namensteile);
// Anzeige je 100 g, Hinweise beim Speichern (nicht blockierend). Synthetische Daten, 360 px.
const { chromium } = require('playwright');
const { installHarness, TEST_UID } = require('./stubs/harness.js');

let ok = true;
function check(n, c, d) { console.log(`${c ? 'OK  ' : 'FAIL'} ${n}` + (d !== undefined ? ` (${JSON.stringify(d)})` : '')); if (!c) ok = false; }
const F = (id, name, kcal, protein, carbs, fat, kategorie) => ({ id, data: { id, name, kcal, protein, carbs, fat, ...(kategorie ? { kategorie } : {}) } });
const EI = [155, 13, 1.1, 11], MILCH = [64, 3.3, 4.8, 3.5];
const NAMES = ['Milchreis', 'Risottoreis', 'Pizzateig', 'Leinsamen'];

(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage();
  await page.addInitScript(() => { const o = window.fetch.bind(window); window.fetch = (u, x) => String(u).includes('bls-makros.json') ? Promise.resolve(new Response('{"foods":[]}', { status: 200 })) : o(u, x); });
  const zutat = (name, amount, v, foodId) => ({ foodId: foodId || 'weg_' + name, name, amount, kcal: v[0] * amount / 100, protein: v[1] * amount / 100, carbs: v[2] * amount / 100, fat: v[3] * amount / 100 });
  const store = {
    [`users/${TEST_UID}/settings`]: [{ id: 'main', data: { height: 180, age: 35, gender: 'male', weight: 80, tdee: 2700 } }],
    foods: [F('ei', 'Ei', ...EI, 'milchprodukte'), F('milch', 'Milch', ...MILCH, 'milchprodukte'), F('oel', 'Öl', 900, 0, 0, 100, 'sonstiges'),
      F('eis', 'Eis', 200, 3, 25, 10, 'suesswaren'), F('reis', 'Reis, roh', 351, 7.9, 77.1, 0.6, 'getreide_brot'), F('doppelt1', 'Doppelt', 100, 1, 1, 1), F('doppelt2', 'doppelt', 200, 1, 1, 1)],
    [`users/${TEST_UID}/recipes`]: [{ id: 'r1', data: { id: 'r1', name: 'Alt', portions: 1, totalWeight: 300, kcal: 300, protein: 6, carbs: 60, fat: 3,
      ingredients: [zutat('Unbekanntes Mehl', 100, [300, 6, 60, 3]), zutat('Leinsamen', 200, [0, 0, 0, 0])] } }],
    [`users/${TEST_UID}/logEntries`]: [{ id: 'l1', data: { id: 'l1', datum: '2026-11-16', date: '2026-11-16', time: '08:00', meal: 'fruehstueck', name: 'Reis', foodId: 'weg', amount: 100, kcal: 351, protein: 8, carbs: 77, fat: 1 } }],
  };
  const h = await installHarness(page, { fixedTimeIso: '2026-11-16T07:00:00.000Z', store });
  const writes = async pre => (await page.evaluate(() => window.__TEST_WRITES__ || [])).filter(w => w.type === 'set' && String(w.path).includes(pre));
  const dlg = () => page.evaluate(() => { const d = document.getElementById('confirm-dialog'); return d.style.display === 'flex' ? document.getElementById('confirm-submessage').textContent : null; });

  // 1 Zuordnung: nie Ei/Milch
  const res = await page.evaluate(ns => ns.map(name => window.resolveIngredientFood({ name, foodId: 'fooddb_weg' })), NAMES);
  check('kein Treffer über Namensteile', res.every(r => r === null), res);
  check('exakter Name trifft', await page.evaluate(() => window.resolveIngredientFood({ name: ' reis, ROH ' })?.id) === 'reis');
  check('mehrdeutiger Name trifft nicht', await page.evaluate(() => window.resolveIngredientFood({ name: 'Doppelt' })) === null);
  check('ID geht vor Name', await page.evaluate(() => window.resolveIngredientFood({ name: 'Ei', foodId: 'milch' })?.id) === 'milch');

  // 2 Hinweise
  const hin = await page.evaluate(({ ns, vs }) => ns.map(name => vs.map(v => window.naehrwertHinweise({ name, kcal: v[0], protein: v[1], carbs: v[2], fat: v[3] }).length)), { ns: NAMES, vs: [EI, MILCH] });
  check('Ei-/Milchwerte bei Reis, Teig, Leinsamen werden gemeldet', hin.flat().every(n => n > 0), hin);
  const gut = await page.evaluate(() => [['Ei', 155, 13, 1.1, 11], ['Vollmilch', 64, 3.3, 4.8, 3.5], ['Milchreis, roh', 364, 6, 81.6, 1.2], ['Leinsamen, geschrotet', 540, 22, 3, 42], ['Pizzateig, Bio', 263, 8.9, 43, 4.4],
    ['Olivenöl', 892, 0, 0, 95], ['Reis, gekocht', 126, 3.3, 28, 0.4], ['Wassereis', 41, 0, 10, 0], ['Rohrzucker', 400, 0, 100, 0], ['Butter', 734, 0.9, 0.9, 81.8]]
    .map(a => [a[0], window.naehrwertHinweise({ name: a[0], kcal: a[1], protein: a[2], carbs: a[3], fat: a[4] })]).filter(x => x[1].length));
  check('richtige Werte ohne Hinweis', gut.length === 0, gut);
  const kuv = await page.evaluate(() => window.naehrwertHinweise({ name: 'Zartbitterschokolade', kcal: 900, protein: 0, carbs: 0, fat: 100 }));
  check('Schokolade mit Ölwerten wird gemeldet', kuv.length > 0, kuv);

  // 3 Suche zeigt alle vier Werte je 100 g
  await page.evaluate(() => window.openRecipeModal('r1'));
  await page.fill('#recipe-ingred-search', 'reis');
  const s = await page.$eval('#recipe-ingred-results', e => e.innerText);
  check('Suche zeigt kcal, P, KH, F je 100 g', /351 kcal · P 7,9g · KH 77,1g · F 0,6g \/ 100g/.test(s), s.slice(0, 90));

  // 4 Fehlende Zutaten gekennzeichnet, Menge anteilig (auch über Zwischenwert 0)
  const t = await page.$eval('#recipe-modal-ingredients', e => e.innerText);
  check('Kennzeichnung', t.includes('ohne Nährwerte') && t.includes('nicht im Katalog'), t.slice(0, 200));
  await page.evaluate(() => { window.updateIngredientAmount(0, ''); window.updateIngredientAmount(0, '200'); });
  check('Rezeptkopie wird anteilig skaliert', (await page.$eval('#recipe-modal-ingredients', e => e.innerText)).includes('600 kcal'));
  check('kein Überlauf bei 360 px', await page.evaluate(() => document.documentElement.scrollWidth <= 360));

  // 5 Rezept speichern: Hinweis, Zurück schreibt nicht, Trotzdem speichern schreibt
  const n0 = (await writes('recipes/')).length;
  page.evaluate(() => window.saveRecipeModal()); await page.waitForTimeout(200);
  check('Hinweis beim Rezept-Speichern', /Leinsamen: ohne Nährwerte/.test(await dlg() || ''), await dlg());
  await page.click('#confirm-cancel'); await page.waitForTimeout(150);
  check('Zurück: kein Write', (await writes('recipes/')).length === n0);
  page.evaluate(() => window.saveRecipeModal()); await page.waitForTimeout(200);
  await page.click('#confirm-ok'); await page.waitForTimeout(200);
  const rw = await writes('recipes/');
  check('Trotzdem speichern: 1 Write, nur bekannte Felder', rw.length === n0 + 1 && Object.keys(rw[rw.length - 1].data.ingredients[0]).sort().join() === 'amount,carbs,fat,foodId,kcal,name,protein', rw.length);

  // 6 Lebensmittel speichern
  const food = async (name, v) => { await page.evaluate(({ name, v }) => { window.openAddFoodDB(); ['name', 'kcal', 'protein', 'carbs', 'fat'].forEach((k, i) => { document.getElementById('fooddb-' + k).value = [name, ...v][i]; }); window.saveFoodDBModal(); }, { name, v }); await page.waitForTimeout(200); };
  await food('Risottoreis', EI);
  check('Hinweis beim Lebensmittel', /Werte von Ei/.test(await dlg() || ''), await dlg());
  await page.click('#confirm-ok'); await page.waitForTimeout(200);
  const f1 = (await writes('foods/')).length;
  await food('Risottoreis, Arborio', [346, 7.7, 77.7, 0.8]);
  check('unauffällig: ohne Dialog gespeichert', (await dlg()) === null && (await writes('foods/')).length === f1 + 1 && f1 === 1, f1);

  // 7 Tagebuch-IDs: "Reis" darf nicht zu "Eis" werden (früher Tippfehler-Toleranz)
  page.evaluate(() => window.repairFoodIds()); await page.waitForTimeout(200);
  await page.click('#confirm-ok'); await page.waitForTimeout(400);
  check('Reparatur ordnet Reis nicht Eis/Ei zu', (await writes('logEntries/')).length === 0, (await writes('logEntries/')).map(w => w.data.foodId));

  check('keine Konsolenfehler', h.consoleErrors.length === 0, h.consoleErrors.slice(0, 3));
  await browser.close();
  process.exit(ok ? 0 : 1);
})();
