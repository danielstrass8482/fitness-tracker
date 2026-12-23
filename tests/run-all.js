#!/usr/bin/env node
// 017 - Testsammlung: fuehrt alle Tests nacheinander aus (ein Chromium-Prozess pro Datei, wie
// bisher), sammelt Exit-Codes, druckt am Ende eine Zusammenfassung (gruen/rot). `npm test` ruft
// genau dieses Skript auf. Reihenfolge: aeltere Einzeltests (Zusatz 17.11.) zuerst, dann die neuen
// 017-Tests (Formeln, Alkoholregel, Smoke, saveSettings).
const { spawnSync } = require('child_process');
const path = require('path');

const TESTS = [
  { file: 'run-012d.js', args: ['--after'] },
  { file: 'run-015-datum-zeitzone.js', args: ['--after'] },
  { file: 'run-016-start-parallel.js', args: [] },
  { file: 'run-016f-analyse-entfernen.js', args: [] },
  { file: 'run-016e-training-plan-first.js', args: [] },
  { file: 'run-017-formeln.js', args: [] },
  { file: 'run-017-alkohol.js', args: [] },
  { file: 'run-017-smoke.js', args: [] },
  { file: 'run-017-savesettings.js', args: [] },
  { file: 'run-018-xss.js', args: [] },
  { file: 'run-020-xss-training.js', args: [] },
  { file: 'run-020-inline-handlers.js', args: [] },
  { file: 'run-023a-workout-builder-max-tokens.js', args: [] },
  { file: 'run-023a2-plan-aenderung-gezielt.js', args: [] },
  { file: 'run-024-tagescheck.js', args: [] },
  { file: 'run-025-zirkel-einfuegen.js', args: [] },
  { file: 'run-026-kategorie-bestaetigen.js', args: [] },
  { file: 'run-066d-offline.js', args: [] }, // braucht Netz (gstatic-SDK lesen)
  { file: 'run-040a-makro-hybrid.js', args: [] }, // ersetzt run-040-makro-prozent.js (040-Prozentmodell, abgeloest durch 040a)
  { file: 'run-028b-ausruestung.js', args: [] },
  { file: 'run-032-oura-karte.js', args: [] },
  { file: 'run-033-bls-rezeptsuche.js', args: [] },
  { file: 'run-034-vorschlag-uebernehmen.js', args: [] },
  { file: '../labor/test/run-kern.js', args: [] },
  { file: 'run-038-zaehl-labor.js', args: [] },
  { file: 'run-042-aktivitaet-notiz.js', args: [] },
  { file: 'run-047-gewicht-waage.js', args: [] },
  { file: 'run-048-gewicht-plausibilitaet.js', args: [] },
  { file: 'run-051-ruhetag.js', args: [] },
  { file: 'run-055-builder-mehrere-wochen.js', args: [] },
  { file: 'run-056a-portion-anzeige.js', args: [] },
  { file: 'run-060-gewicht-kg.js', args: [] },
  { file: 'run-060a-vorschlag-kg.js', args: [] },
  { file: 'run-062-tagescheck-heute.js', args: [] },
  { file: 'run-063-lauf-auswertung.js', args: [] },
  { file: 'run-063a-auswertung-uebersicht-plan.js', args: [] },
  { file: 'run-064-makro-haelfte.js', args: [] },
  { file: 'run-066a-memo.js', args: [] },
  { file: 'run-066b-sdk13-start.js', args: [] },
  { file: 'run-069-plan-aktuell.js', args: [] },
  { file: 'run-070-diagnose.js', args: [] },
  { file: 'run-071-kurze-nacht.js', args: [] },
  { file: 'run-072-streckenname.js', args: [] },
  { file: 'run-073-hm-plan.js', args: [] },
  { file: 'run-073a-plan-anpassen.js', args: [] },
  { file: 'run-076-naehrwerte-zuordnung.js', args: [] },
];

function statusFor(code) {
  if (code === 0) return 'PASS';
  if (code === 2) return 'STOPP'; // run-016-start-parallel.js: kein Beleg fuer vorher/nachher-Unterschied
  if (code === 3) return 'ABWEICHUNG'; // run-016-start-parallel.js: Endzustand vorher!=nachher, wartet auf Entscheidung
  return 'FAIL';
}

function main() {
  const start = Date.now();
  const results = [];
  for (const t of TESTS) {
    console.log(`\n--------------------------------------------------------------------------------`);
    console.log(`>>> ${t.file} ${t.args.join(' ')}`);
    console.log(`--------------------------------------------------------------------------------`);
    const tStart = Date.now();
    const r = spawnSync('node', [path.join(__dirname, t.file), ...t.args], { stdio: 'inherit' });
    const elapsedMs = Date.now() - tStart;
    const status = statusFor(r.status);
    results.push({ file: t.file, status, code: r.status, elapsedMs });
  }
  const totalMs = Date.now() - start;

  console.log(`\n================================================================================`);
  console.log('ZUSAMMENFASSUNG');
  console.log('================================================================================');
  for (const r of results) {
    console.log(`${r.status.padEnd(10)} ${r.file.padEnd(36)} ${(r.elapsedMs / 1000).toFixed(1)}s (exit ${r.code})`);
  }
  const pass = results.filter(r => r.status === 'PASS').length;
  const fail = results.filter(r => r.status === 'FAIL').length;
  const other = results.length - pass - fail;
  console.log(`\n${pass} gruen, ${fail} rot${other ? `, ${other} mit Sonderstatus (STOPP/ABWEICHUNG, siehe oben)` : ''} von ${results.length} Tests. Gesamtlaufzeit: ${(totalMs / 1000).toFixed(1)}s.`);

  if (fail > 0) process.exit(1);
}

main();
