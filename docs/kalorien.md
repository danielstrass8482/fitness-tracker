# Kalorienziel, Aktivitäts- und Schrittkalorien, Makroziele

Stand 040 (24.11.2026), Gewichtsquelle 047/048 (25.11.2026). Beschreibt den Ist-Code in `index.html`; die Kalorienformeln wurden in 040
**nicht** geändert (nur dokumentiert). Formeln nur auf ausdrücklichen Auftrag ändern.

## 1. Tages-Kalorienziel (`calcHistoricalKcalGoal(date)` → `{base, activity, daily, total}`)

- `base` = Mifflin-St-Jeor-Grundumsatz × `ACTIVITY_FACTOR` 1,375 (fest „leicht aktiv“), mit Gewicht
  des Tages (`weightForDate`/`weightForDateFrom`, siehe 1a) und Alter am Datum.

## 1a. Gewicht des Tages (`weightForDate(date)`, 047, 25.11.2026)

Daniel 25.11.2026: „A“ = „Waage hat Vorrang: Fuelofit übernimmt automatisch das Garmin-Gewicht. Dein
Handeintrag zählt nur, wenn es an dem Tag keine Wiegung gibt.“

- Je Tag (`entries/log_YYYYMMDD`, `typ: 'tageslog'`): `weightGarmin` (Garmin-Waage, letzte Wiegung des
  Tages, VPS-Sync) vor `weight` (Handeintrag aus Einstellungen/Tageslog).
- Löschabgleich (050): In Garmin gelöschte Wiegungen verschwinden beim nächsten Sync aus den Waagenfeldern; der Tag fällt dann auf den Handeintrag `weight` bzw. den letzten Wert zurück. Formeln unverändert.
- Für ein Datum: neuester Tag ≤ Datum mit einem der beiden Werte (gleiche Tagesregel), sonst
  `settings.weight`, sonst 75 kg. Gilt überall, wo Gewicht eingeht: BMR/`base`, Aktivitätskalorien,
  Zirkel-kcal, Protein-Untergrenze. Die Formeln selbst sind unverändert.
- Der Handeintrag wird nie überschrieben; an Tagen mit Wiegung wird er gespeichert, aber nicht verwendet
  (Hinweis in der App). Ein unverändert gespeicherter Waagenwert in den Einstellungen wird nicht als
  Handeintrag kopiert.
- Plausibilitätsfilter (048, Daniel 25.11.2026: „ja, bitte“): Konstanten `WEIGHT_PLAUSIBLE_MAX_DIFF_KG` = 5,
  `WEIGHT_PLAUSIBLE_WINDOW_DAYS` = 14 (`weightPlausibility`). Tage chronologisch; Referenz für eine Wiegung
  = Median der genutzten Gewichte (plausible Waage oder Handeintrag) der 14 Tage davor, sonst letztes
  genutztes Gewicht davor, sonst gilt die Wiegung. |Waage − Referenz| > 5 kg → verworfen: an dem Tag zählt
  der Handeintrag, sonst der Tag davor. Handeinträge werden nie gefiltert. Berechnung beim Lesen
  (Firestore unverändert), dieselbe Regel im Connector (Migration 026). Hinweis in Einstellungen/Tageslog:
  „Waage 61,4 kg verworfen (weicht > 5 kg ab)“. Bekannt verworfen: 16./17.06.2026 (61,42/61,46 kg).
- Vergangene Tages-Snapshots (`dailySnapshots`, final) werden nicht neu berechnet; nur der Snapshot von
  heute (und ein noch nicht finaler Vortag beim nächsten App-Start, sowie der manuelle Button
  „Tageswerte neu berechnen“) nutzen das neue Gewicht.
- `activity` = Summe `activityKcalForGoal(e)` über die wirksamen Trainingseinträge des Tages
  (`getEffectiveTrainingEntries`): Regeln aus `countsAsActivity` (Plan neben Auto-Eintrag gleichen
  Typs zählt nicht, Einträge ohne `source` zählen nicht); manuelle/Plan-Einträge erst ab
  `MIN_MANUAL_KCAL` = 50 kcal je Eintrag, sonst 0; Garmin-Einträge immer.
- `daily` = round(Alltagsschritte × 0,04 kcal) – **gewichtsunabhängig**.
  Alltagsschritte = `getAlltagsschritteForDate` = Tagesschritte (`getKcalStepsForDate`: Garmin, sonst
  Oura-Rückfall für vergangene Tage) − Aktivitätsschritte (`getActivityStepsForDate`).
- `total` = base + activity + daily.

## 2. Aktivitätskalorien je Typ (`calcActivityKcal(entry)`)

Gewicht = `weightForDate(entry.datum)`, Stunden = `zeit` (hh:mm:ss), Distanz in km.

| Typ | Formel |
|---|---|
| `laufen` | 1,04 × km × kg (Titel mit intervall/tempo/fartlek/wettkampf/race/sprint: 1,1) |
| `gehen`, `wandern` | MET 3,5 × kg × h (zählt bewusst als Aktivität) |
| `rad` | MET 4 / 6 (≥ 16 km/h) / 8 (≥ 19) / 10 (≥ 22) × kg × h |
| `rad_ebike` | MET 2,5 × kg × h |
| `cardio`, `crosstraining` | MET 6 × kg × h |
| Garmin-Kraft ohne Zirkel | Garmin-Netto (`strengthGarminNettoBreakdown`) |
| `source: 'plan'` | `calcPlanActivityKcal` (Tabelle `PLAN_MET`, z. B. gehen/wandern 3,5, laufen 9, yoga 2,5; Kraft/Zirkel über Übungseinstellungen; Zirkel ggf. Puls-Mischwert `zirkelPulseBreakdown`) |
| sonst mit Zeit | MET 5 × kg × h |
| `covered` | 0 |

Alle Formeln außer den Alltagsschritten skalieren linear mit dem Körpergewicht.

## 3. Abzug der Aktivitätsschritte (`getActivityStepsForDate`)

- Schrittquelle des Tages per `getStepsSourceForDate`, nie gemischt.
- Quelle Garmin/Oura/keine: Summe `steps` der sichtbaren Garmin-Aktivitäten des Tages.
- Quelle Google Fit (Altbestand): Summe `schritte` der Trainingseinträge.
- Diese Schritte werden von den Tagesschritten abgezogen, damit sie nicht zusätzlich mit 0,04 kcal
  zählen – die Aktivität bekommt stattdessen ihre Typ-Formel aus Abschnitt 2.

## 4. Beispiel Wanderung 21.11.2026 (Daten aus dem Connector)

- `views.training_sessions`: `garmin_25151411495`, typ `wandern`, 19,24 km, Zeit 04:05:55
  (14.755 s), 24.322 Schritte, 653 Hm, Ø 4,7 km/h, `act_kcal_calc` 1.082 (Garmin selbst: 1.485).
- Rechnung: 3,5 × 75,4 kg × 4,0987 h = 1.081,6 → **1.082 kcal**. Die Schrittzahl geht nicht ein.
- Tagesschritte 34.153 − 24.322 Aktivitätsschritte = 9.831 Alltagsschritte × 0,04 = 393 kcal
  (`kcal_goal_daily` 393). Zwei Plan-Einheiten (Klimmzüge 48, Curls 45 kcal) liegen unter 50 kcal → 0.
  Ziel: 2.279 + 1.082 + 393 = 3.754 kcal = Snapshot.
- 1.082 / 24.322 = 0,0445 kcal/Schritt gegenüber 0,04 im Alltag: kein eigener Schrittfaktor, sondern
  Zufall der Zeitformel. Wandern rechnet nach Zeit (MET × kg × h); bei langsamem Tempo mit Höhenmetern
  (4,7 km/h, 1,65 Schritte/s) fallen auf jeden Schritt mehr Minuten → etwas mehr kcal je Schritt.
  Bei 5,5 km/h in der Ebene wären es weniger kcal je Schritt. Je kg mehr Gewicht steigt der Wert linear,
  der Alltagswert 0,04 nicht.

## 5a. Makroziele ab 09.12.2026: `hybrid_064` (Daniel 09.12.2026 09:42)

- Gilt für Tage ≥ `MACRO_064_VALID_FROM` = 2026-12-09 (Release-Tag zählt voll); Tage davor rechnen weiter
  mit `hybrid_040a` (Abschnitt 5) – auch bei Snapshot-Neuberechnung/Backfill, keine Rückrechnung.
  Modellwahl: `macroModelForDate(date)`; `macroSplit({baseKcal, dailyKcal, activityKcal, weight, model})`.
- Aus `calcHistoricalKcalGoal(date)` (unverändert): base, daily, activity getrennt.
- Protein unverändert. Fett F = round((33 % × base + 50 % × (daily + activity)) / 9);
  KH C = max(0, round((total − 4P − 9F) / 4)); Summe ±2 kcal.
- Kontrollwerte (Spezifikation): 08.12. (2.286/732/1.009) → 150/181/450; 24.11. (2.290/446/1.049) → 150/167/421;
  26.11. (2.288/433/0) → 150/108/287. Prognose: +900 kcal geplant → +50 g Fett, +112 g KH.
- Anzeige (alle Tage): KH als Mindestziel „mind. X g“ (Kachel, Tagebuch-Zeile, Prognose „mit geplantem Lauf
  mind. ~X g (Prognose)“), Farbe `KPI_RULES.kh` = floor 1,0 (grün ab Ziel, darüber kein Warnhinweis);
  Fett-Hinweis-Schwelle 40 % (vorher 35 %). Snapshot `makro_modell` je Datum (`m.model`).
- Konstanten: `MACRO_MODEL` ('hybrid_064'), `MACRO_MODEL_040A`, `MACRO_064_VALID_FROM`, `MACRO_EXTRA_FAT_SHARE_064`.

## 5. Makroziele (040a Hybridmodell, Daniel 24.11.2026 19:59) – gilt bis 08.12.2026 – `calcMacroGoals(date)` / `macroSplit({baseKcal, activityKcal, weight})`

- Aus `calcHistoricalKcalGoal(date)` (unverändert): Basis B = `base + daily` (Grundumsatz-Basis +
  Alltagsschritte), Aktivität A = `activity` (Trainings), G = B + A = `total`.
- Protein P = round(max(150 g, 1,8 g/kg × `weightForDate`)) – Untergrenze greift erst über 83,3 kg
  (`proteinFloorApplied`, Hinweis „Mindestwert 1,8 g/kg“ in Kachel/Tagebuch).
- Fett F = round((33 % × B + 30 % × A) / 9); Kohlenhydrate C = max(0, round((G − 4P − 9F) / 4)) = Rest,
  d. h. Aktivitäts-kcal gehen zu 30 % in Fett und 70 % in KH.
- Summe 4P + 9F + 4C = G bis auf Rundung: ganze Gramm machen exakte Gleichheit für beliebiges G
  unmöglich; C ist Rest → Abweichung höchstens 2 kcal (Test: 1.000 Fälle B 1.800–3.000 / A 0–2.000, −1 … +2 kcal).
- Kontrollwerte (75,4 kg): B 2.661 / A 0 → 150/98/295; A 512 → 150/115/385; A 1.049 → 150/133/478;
  90 kg, A 0 → 162/98/283.
- Makro-Prognose (nur heute, offene Plan-Einheiten, `plannedOpenUnitsKcal`): Zusatz-kcal zählen als
  Aktivität (30 % Fett / 70 % KH); nur Anzeige und Snapshot-Zusatzfelder, `goal_*` bleiben Ist.
- Snapshot-Feld `makro_modell` = `'hybrid_040a'` (bis 08.12.2026; seit 064 Konstante `MACRO_MODEL_040A`); Connector
  `views.daily_summary.makro_modell` liest es (Migration 019), ohne Feld Datums-Rückfall wie 018.
- Fett-Hinweis (nur Anzeige): „Fettanteil [heute] X % (über 35 %)“, wenn 9 × Fett / aufgenommene kcal
  > 35 %; vergangene Tage immer, heute erst ab 50 % des Kalorienziels erfasst.
- Konstanten zentral: `MACRO_MODEL`, `MACRO_PROTEIN_FIXED_G`, `MACRO_PROTEIN_MIN_G_PER_KG`,
  `MACRO_BASE_FAT_SHARE`, `MACRO_ACTIVITY_FAT_SHARE`, `MACRO_KCAL_PER_G`, `MACRO_FAT_HINT_SHARE`,
  `MACRO_FAT_HINT_TODAY_MIN_LOGGED`.
- Modelle nach Zeitraum (`makro_modell`): `fix_027` 21.–23.11.2026 (Protein 150 g / Fett 100 g fix,
  KH = Rest, mind. 3 g/kg, Prognose 100 % KH); `prozent_040` 24.11.2026 (Protein 20 % des Ziels,
  mind. 1,8 g/kg, Fett 33 %, KH 47 %/Rest); `hybrid_040a` ab Release 040a bis 08.12.2026; `hybrid_064` ab 09.12.2026 (5a).
- `settings.proteinGoal/fatGoal/carbsGoal` bleiben im Dokument,
  werden nicht mehr verwendet; Eingabefelder und „Makro-Vorschlag“ in den Einstellungen entfernt.
- Gesättigte Fettsäuren: nicht erfasst (weder `foods`, `logEntries`, OFF-Import noch
  `data/bls-makros.json` haben ein Feld dafür) → kein Hinweis möglich.
