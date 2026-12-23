# Fuelofit – Datenmodell-Bestandsaufnahme (Firestore)

Stand: 2026-11-04 (ersetzt die Fassung vom 2026-11-03). Projekt `fitness-tracker-c6f97`, Datenbank
`(default)`. Nur lesend erhoben über die Firestore-REST-API (`runQuery`, `runAggregationQuery`,
`listCollectionIds`) mit `gcloud auth print-access-token`. Keine Schreibzugriffe, keine Deploys, keine
Index-Anlage, VPS nicht berührt.

Konventionen: keine Feldwerte, keine Secrets, uid nur als `{uid}`. Bei Kategorie-Feldern (z. B. `typ`)
sind die vorkommenden Werte genannt. Wo „n/N“ steht: n von N Stichproben-Dokumenten haben das Feld.
Zählungen sind Aggregations-Counts (`count()`), Zeiträume stammen aus `orderBy … limit 1`.

Single-User-App: `users/` enthält genau einen Dokumentpfad `users/{uid}`. Das Elterndokument
`users/{uid}` hat keine Felder, es trägt nur Subcollections.

---

## 1. Inventar

### 1a/1b. Collections, Anzahl, Zeitraum, Größe

Die Größe ist die mittlere REST-JSON-Größe der Stichproben × Anzahl. Die echte Firestore-Speichergröße
ist kleiner (ohne JSON-Overhead), dafür kommen Indizes hinzu. Als Größenordnung ist der Wert brauchbar.

**Top-Level**

| Collection | Doc-ID | Anzahl | Zeitraum | Größe ca. | Kategorie |
|---|---|---|---|---|---|
| `foods` | `food_{ms}_{rand}`, `off_{barcode}` | 2293 | `food_`-IDs 2026-04-13 – 2026-04-16 (Batch-Import), `off_` ohne Zeitbezug | 0,8 MB | Ernährung (Katalog) |
| `trainingTypes` | `custom_{name}` | 11 | kein Datumsfeld | 2 KB | Konfiguration |
| `stravaAthletes` | `{stravaAthleteId}` | 1 | `updatedAt` 2026-04-14 | <1 KB | Konfiguration (Altbestand, s. 1d) |
| `oura_tokens` | `{uid}` | 1 | – | <1 KB | **Secrets** |
| `oura_oauth_state` | `{state}` | 0 (transient, nur während OAuth) | – | – | Secrets (kurzlebig) |
| `aiProxyUsage` | `{uid}` | 1 (neu 10.11.2026, 005c2) | `window` (UTC-Stunde), `count`, `updatedAt` | <1 KB | Konfiguration (Drosselzähler von `anthropicProxy`, nur Functions schreiben, keine Rules-Freigabe) |
| `dart_*` (9 Collections) | – | 181 zusammen | – | – | eigene Darts-App, nicht Teil dieser Aufnahme |

**Unter `users/{uid}/`** (17 Subcollections laut `listCollectionIds`, dazu 3 im Code genutzte, derzeit
leere Collections)

| Subcollection | Doc-ID | Anzahl | Zeitraum (ältestes – neuestes) | Größe ca. | Kategorie |
|---|---|---|---|---|---|
| `logEntries` | `{ms}_{rand}` | 31347 | 2024-04-17 – 2026-11-04 (`date`) | 17,5 MB | Ernährung |
| `entries` | `{ms}`, `gfit_HealthSync_exercise_{ms}`, `log_{YYYYMMDD}` u. a. | 1250 | 2025-09-12 – 2026-11-04 (`datum`) | 1,4 MB | Bewegung, Gesundheit (Gewicht, Puls) |
| `foods` (nutzereigen) | `food_{ms}_{rand}`, `off_{barcode}` | 2263 | `food_`-IDs 2026-04-13 – 2026-04-16 | 0,8 MB | Ernährung (**Altbestand**, s. 1d) |
| `recipes` | `recipe_{ms}_{rand}` | 186 | IDs 2026-05-01 – 2026-10-25 | 0,4 MB | Ernährung |
| `weeklyStats` | `{YYYY}-W{WW}` | 177 | 2018-W35 – **2026-W18** (seitdem nicht fortgeschrieben, s. 1d) | 0,1 MB | Aggregat (Ernährung/Bewegung) |
| `oura_daily` | `{YYYY-MM-DD}` | 34 | 2026-10-02 – 2026-11-04 | 20 KB | Gesundheit (Schlaf/Erholung), Bewegung |
| `oura_workouts` | UUID | 16 | `day` 2026-10-08 – 2026-11-01 | 9 KB | Bewegung |
| `oura_step_log` | `{YYYY-MM-DD}` | 2 | 2026-10-02 – 2026-10-03 | 1 KB | Bewegung (Altbestand) |
| `garminActivities` | `{activityId}` | 8 | `startLocal` 2026-10-29 – 2026-11-04 | 4 KB | Bewegung, Gesundheit (Puls) |
| `garminDaily` | `{YYYY-MM-DD}` | 7 | 2026-10-29 – 2026-11-04 | 2 KB | Bewegung |
| `ciqSteps` | `{YYYY-MM-DD}` | 4 | 2026-11-01 – 2026-11-04 | 1 KB | Bewegung |
| `ciqSteps/{date}/samples` | auto-ID | 796 (68 / 286 / 265 / 177 je Tag) | 2026-11-01 – 2026-11-04 | 0,2 MB | Bewegung |
| `dailyCheck` | `{YYYY-MM-DD}` | 18 | 2026-10-18 – 2026-11-04 | 29 KB | Gesundheit (KI-Tagesbewertung, Freitext) |
| `dailyCheckCallLog` | `{YYYY-MM-DD}_{ms}` | 7 | 2026-10-30 – 2026-11-04 | 2 KB | Konfiguration/Log |
| `trainingplans` | `{YYYY-MM-DD}` (Montag) | 5 | 2026-09-28 – 2026-11-02 | 43 KB | Bewegung (Plan) |
| `intervalTemplates` | `iv_{ms}_{rand}` | 1 | 2026-10-05 | 1 KB | Konfiguration |
| `settings` | `main`, `favorites`, `backup`, `exercises`, `subjectiveStatus` | 5 | – | – | Konfiguration, **Secrets** (`main`), Gesundheit (`subjectiveStatus`) |
| `integrations` | 7 feste Docs (s. 2) | 7 | – | – | Konfiguration, **Secrets** |
| `garminLinks` | `{activityId}` | 0 | – | – | Bewegung (Zuordnung) |
| `garminHidden` | `{activityId}` | 0 | – | – | Bewegung |
| `gear` (028b, 21.11.2026, neu/additiv) | `gear_{ms}` | 0 | – | – | Bewegung (Ausrüstung) |
| `gearAssignments` (028b, 21.11.2026, neu/additiv) | `{activityId}` | 0 | – | – | Bewegung (Zuordnung Lauf → Schuh) |
| `activityNotes` (042, 24.11.2026, neu/additiv) | `{activityId}` | 1 | – | – | Bewegung (Notiz + Sensor-Vermerk je Garmin-Aktivität) |
| `runAnalysis` (063, 04.12.2026, neu/additiv) | `{activityId}` | 15 (Backfill ab 22.10.2026) | – | ~2,8 KB/Dok. | Bewegung (Lauf-Auswertung, nur Server schreibt) |
| `routeNames` (072, 22.12.2026, neu/additiv) | `{strecke_id}` | 0 | – | < 0,1 KB/Dok. | Bewegung (Streckenname je strecke_id, nur App schreibt) |
| `plans` (073, 23.12.2026, neu/additiv) | `{planId}` (`hm-2027`) | 1 | 2027-01-04 – 2027-04-04 | ~14 KB | Bewegung (weitere benannte Pläne neben `trainingplans`, siehe Eintrag 073) |
| `kneeChecks` (073a, 23.12.2026, neu/additiv) | `{yyyy-mm-dd}` | 0 | – | < 0,3 KB/Dok. | Bewegung (Knie-Check je Morgen, nur App schreibt) |
| `data` | – | 0 | – | – | toter Code (`userCol()`, kein Aufruf) |

Rekursive Suche nach Subcollections: `listCollectionIds` auf allen Dokumenten der kleinen Collections
(≤ 60 Docs) und auf je 20 verteilten Stichproben der großen (`entries`, `logEntries`, `foods`,
`recipes`, `weeklyStats`, `oura_daily`). Einzige Sub-Subcollection: `ciqSteps/{date}/samples`. Ein
`collectionGroup('samples')`-Count über die ganze Datenbank liefert ebenfalls nur diese 796 Docs.
Grenze: Subcollections unter nicht gezogenen Dokumenten großer Collections lassen sich so nicht
ausschließen. Laut Code (`index.html`, `~/functions`) gibt es dort aber keine.

Gesamtsumme ohne `dart_*`: **ca. 38.440 Dokumente, ca. 21 MB** (REST-JSON).

### 1c. Feldschema (≤ 20 Stichproben je Collection, über den Zeitraum verteilt)

Stichprobenwahl: datierte Collections über gleichmäßig verteilte Stützdaten (`datum >= X … limit 1`),
ID-datierte über ID-Bereiche. Collections mit ≤ 20 Docs sind vollständig gelesen.
Feldtypen: string, int, double, bool, null, timestamp, map, array. „int|double“ heißt, dass im selben
Feld beide numerischen Typen vorkommen.

#### `entries` (20 Stichproben; Präsenz zusätzlich per Count über alle 1250)

Diskriminator `typ` (1248 Docs) bzw. Altfeld `type` (2 Docs). Verteilung per Count (Summe 1248 ✓):

| `typ` | Anzahl | Zeitraum |
|---|---|---|
| `tageslog` | 384 | durchgehend |
| `rad_ebike` | 212 | durchgehend |
| `gehen` | 205 | durchgehend |
| `laufen` | 103 | durchgehend |
| `pushups` | 76 | ab 2026-04 |
| `pullups` | 74 | ab 2026-04 |
| `phonesteps` | 67 | 2026-05-20 – 2026-09-30 |
| `terraband_knie` | 39 | ab 2026-06 |
| `zirkel` | 20 | 2026-09-28 – 2026-11-04 |
| `rad` | 13 | – |
| `kraft` | 10 | – |
| `cardio` | 9 | – |
| `wandern` | 7 | – |
| `lunges` | 1 | – |
| `custom_*` (8 Werte) | 28 | 2026-08-12 – 2026-11-03 (`custom_bizep_curls` 8, `custom_hanging_knee_raises` 6, `custom_plank_to_push_up` 6, `custom_wall_sits` 3, `custom_split_squats` 2, `custom_clamshells` 1, `custom_gerade_planks` 1, `custom_seitliche_planks` 1) |

Felder (Präsenz = Count über alle 1250 Docs):

| Feld | Typ | Präsenz | Bei `typ` |
|---|---|---|---|
| `id` | string | immer | alle |
| `datum` | string `YYYY-MM-DD` | immer (1250) | alle |
| `date` | – | **0** | – (s. 1d) |
| `typ` / `type` | string | 1248 / 2 | – |
| `source` | string, Werte `googlefit` (559), `manual` (207), `plan` (33) | 799 | alle außer `tageslog`/`phonesteps` |
| `timestamp` | string | 803 | wie `source` |
| `notiz` | string | 799 | wie `source` |
| `act_kcal_calc` | int | 797 | wie `source` |
| `distanz` | int\|double | optional | Cardio-Typen, `zirkel` |
| `zeit` | string | 592 | Cardio-Typen, `zirkel` |
| `hf` | null (in allen Stichproben) | optional | Cardio-Typen |
| `schritte` | int\|null | optional | Cardio-Typen |
| `kalorien` | int | 559 | Cardio-Typen |
| `garminTime` | string | 759 | Cardio- und Satz-Typen |
| `sets` | string | 777 | Cardio-Typen (leer) und Satz-Typen |
| `variant`, `variantLabel` | string | 218 | Satz-Typen (`pullups`, `pushups`, `terraband_knie`, `custom_*`) |
| `total_reps`, `pr` | – | 2 | nur die 2 Alt-Docs mit `type` |
| `steps` | int | 451 | `tageslog`, `phonesteps` |
| `source_steps` | string, Werte `googlefit` (384), `samsung_sensor` (67) | 451 | `tageslog`, `phonesteps` |
| `updatedAt` | – | 67 | nur `phonesteps` |
| `weight` | (nicht gelesen) | 10 | nur `tageslog`, 2026-04-16 – 2026-11-03 |
| `weightGarmin`, `weightGarminTs`, `weighInsGarmin`, `bodyFatPct`, `muscleMassKg`, `boneMassKg`, `bodyWaterPct`, `bmiGarmin`, `weightSource` | number (kg/%/BMI) / string (ISO lokal mit Offset) / int / `'garmin_scale'` | seit 047 | nur `tageslog`; geschrieben NUR von `ingestGarmin {weights}` (VPS-Sync, Garmin-Waage, letzte Wiegung des Tages, merge, `weight` unangetastet; seit 050 entfernt `ingestGarmin` bei `weightsReconcile {start,end}` genau diese Felder (FieldValue.delete) von Tagen im Fenster, die Garmin nicht mehr liefert – Doc und `weight` bleiben; fehlt das Doc, wird es mit `id`, `datum`, `typ: 'tageslog'` angelegt). App: `weightForDate` nimmt je Tag `weightGarmin` vor `weight`, Waagenwerte > 5 kg vom Median der 14 Tage davor werden beim Lesen verworfen (048; siehe `docs/kalorien.md` 1a) |
| `planUnitId` | string | 32 | `zirkel` (19), `custom_bizep_curls` (7), `pullups` (6) |
| `runden` | int | – | `zirkel` |
| `pauseSec` / `pauseMin` | int | 32 / 1 | `zirkel` und Satz-Typen mit Plan |
| `prepSec` | int | 14 | `zirkel` |
| `sideSwitchSec` | int | 13 | `zirkel` |
| `uebungen` | array<map> | 20 | `zirkel` – Elemente: `typ`, `variant`, `mode` (`reps`/`time`), `wdh`, `holdSec`, `pauseSec`, `perSide` (bool), `metClass` (`leicht`/`mittel`/`intensiv`) |
| `details` | array<map> | 14 | `zirkel` – Elemente: `round`, `typ`, `variant`, `mode`, `wdh`, `sec`, `exIdx` (int, s. 1d) |
| `linkedGarmin`, `suggestionApplied`, `exIdx` (top-level) | – | 0 | nicht gespeichert |

#### `logEntries` (20 Stichproben; Präsenz per Count über alle 31347)

| Feld | Typ | Präsenz |
|---|---|---|
| `id`, `name`, `foodId`, `time` | string | immer |
| `date` | string | immer (31347) |
| `datum` | string | **29632** – 1715 Docs ohne `datum` (s. 1d) |
| `meal` | string, Werte `Morgens`, `Mittags`, `Nachmittags`, `Abends` | immer |
| `amount` | int (Stichproben) | immer |
| `kcal`, `protein`, `carbs`, `fat` | int\|double | immer (gesättigte Fettsäuren nicht erfasst, 040) |
| `recipeId` | string | 421 (2026-05-12 – 2026-11-04) |
| `_fromRecipe` | (nicht gelesen) | 44 (2026-04-25 – 2026-04-30) |
| `unit` | string, Werte `grams` (6), `portions` (2) | 8 (ab 2026-11-03) |
| `serving` | map `{name: string, grams: number, count: number}` – optional, nur Lebensmittel-Einträge, die in einer Portion (z. B. „2 × Stück“) eingetragen wurden; nur Anzeige/Gedächtnis, Rechenbasis bleibt `amount` (Gramm) = `count × grams` | neu ab 2026-11-12 (009) |

#### `foods` (Top-Level, 20 Stichproben) und `users/{uid}/foods` (20 Stichproben)

Beide haben: `id`, `name` (string), `kcal` (int), `protein`, `carbs`, `fat` (int\|double, je 100 g).
Top-Level zusätzlich `kategorie` (string, 2258 von 2293). Nutzereigen zusätzlich `source` (string,
Wert `openfoodfacts`, 2 Docs). Keine Zeitfelder.

Seit 009 (12.11.2026) optional an Top-Level-`foods`: `servings` (array<map>), Elemente `name` (string),
`grams` (number, 0,5–2000), `source` (`user` = selbst angelegt | `off` = aus Open Food Facts
`serving_quantity`, nur Gramm, 0,5–1000 g). Rein additiv, keine Migration; Docs ohne `servings` = nur Gramm.
Vorher gab es kein Portionsfeld an `foods` (Abfrage 12.11.2026 per orderBy auf `portion`, `portions`,
`portionSize`, `serving`, `servings`, `serving_size`, `serving_quantity`, `unit`, `totalWeight`, `grams`: 0 Docs).
Top-Level-`foods` mit `source` = `openfoodfacts`: 65 (Count 12.11.2026).
Seit 010 (12.11.2026) zusätzlicher `source`-Wert `bls` (aus dem Bundeslebensmittelschlüssel übernommen,
Doc-ID `bls_<BLS-Code>`, Felder wie OFF: `id`, `name`, `kcal` (int), `protein`, `carbs`, `fat`, `source`).
Rein additiv, keine Migration. Die BLS-Daten selbst liegen NICHT in Firestore, sondern als statische Datei
`data/bls-makros.json` (GitHub Pages).
Seit 011 (13.11.2026) optional an Top-Level-`foods`: `alkohol` (string) – `ja` (alkoholisches Getränk,
zählt immer als Konsum), `kochen` (meist Kochwein, selten getrunken: Einordnung je Eintrag über Uhrzeit
und Rezeptbezug, Regel siehe Aufgabe 011), `nein` (ausdrücklich alkoholfrei). Docs ohne Feld = nicht
eingeordnet (kein Alkohol oder noch offen). Rein additiv, keine Migration; gesetzt an 38 Docs (33 `ja`,
4 `kochen`, 1 `nein`, Count 13.11.2026). Die App liest das Feld (noch) nicht; die Bearbeiten-Maske
erhält es (übernimmt vorhandene Felder seit 009). Kommt unverändert über `exportAnalytics` nach
`raw.foods` (belegt 13.11.2026).

#### `recipes` (12 Stichproben – nur 12 verschiedene IDs über die Bereichs-Probe gefunden)

`id`, `name` (string), `kcal`, `protein`, `carbs`, `fat` (int\|double), `portions`, `totalWeight` (int),
`ingredients` (array<map>, immer). Elemente: `foodId`, `name` (string), `amount` (int), `kcal`,
`protein`, `carbs`, `fat` (int\|double) – Nährwerte je Zutat sind **denormalisiert mitgespeichert**.

#### `weeklyStats` (13 Stichproben über 2018–2026)

`week` (string), `days`, `kcal`, `kcal_goal`, `carbs`, `protein`, `fat`, `act_kcal_calc`,
`act_kcal_garmin`, `trainings` (int), `run_km` (int\|double), `weight` (null in allen Stichproben;
per Count nur in 1 von 177 Docs nicht null, 2026-W16). `steps_total`, `steps_activity`, `steps_daily`
(int) in 111 Docs, 2024-W14 – 2026-W18.

#### `oura_daily` (19 Stichproben)

Immer: `date` (string), `steps`, `activeCalories`, `totalCalories`, `activityScore`, `sleepDurationSec`,
`deepSleepSec`, `hrvAvg`, `restingHr` (int). Optional: `sleepScore` (int, 32/34 per Count),
`readinessScore` (int), `tempDeviation` (int\|double), `ouraComplete` (bool, 24/34 per Count).
Seit 004c (07.11.2026, selber `/v2/usercollection/sleep`-Call wie `sleepDurationSec` o.ä., kein
neuer API-Request): `remSleepSec`, `lightSleepSec`, `awakeSec` (int, Sekunden), `sleepEfficiency`
(int, Prozent 0-100), `respiratoryRate` (double, Atemzüge/Minute), `sleepLatencySec` (int),
`bedtimeStart`, `bedtimeEnd` (string, ISO-Datetime mit Offset) - wie die uebrigen Nachtwerte nur
bei `type === 'long_sleep'` gesetzt.
Seit 071 (18.12.2026): `sleepSource` (string) `'long_sleep'` | `'fallback_sleep'`. Gibt es für den Tag keine
long_sleep (sehr kurze Nacht), kommen alle Nachtwerte aus der längsten Session `type === 'sleep'`, die am Tag
zwischen 00:00 und 12:00 endet - nur wenn `sleepScore` vorliegt. Eine long_sleep hat immer Vorrang; gespeicherte
long_sleep-Werte werden nie durch einen Fallback ersetzt (`oura-sleep.js` in fuelofit-functions). Ältere Docs
ohne Feld = long_sleep. Connector: `views.sleep_recovery.sleep_source` (Migration 034).
Seit 032 (22.11.2026) zeigt die Oura-Karte `sleepEfficiency` (Kachel "Schlafeffizienz") und einen
Hauttemperatur-Trend aus `tempDeviation` (Ø 3 Nächte minus Ø der 28 Nächte davor, nur vollständige
Nächte, `calcOuraTempTrend`); kein neues Feld, Connector: `views.sleep_recovery.sleep_efficiency`.

#### `oura_workouts` (16, vollständig)

`id`, `day`, `startDatetime`, `endDatetime` (string), `activity` (Werte `cycling`, `running`,
`strengthTraining`, `walking`), `intensity` (`easy`), `source` (`confirmed`), `calories` (double),
`distance` (null).

#### `oura_step_log` (2, vollständig)

`lastChangeAt`, `lastFetchAt` (string), `samples` (array<map>: `t` string, `steps` int).

#### `garminActivities` (19, vollständig)

`startLocal` (string ISO mit Offset), `durationSec` (double), `distanceM` (int\|double), `avgHr`,
`maxHr`, `garminKcal` (int), `steps` (int\|null), `garminType` (Werte `running`, `treadmill_running`,
`strength_training`, `e_bike_fitness`), `mappedTyp` (Werte `laufen`, `rad_ebike`, `unmapped`),
`updatedAt` (timestamp). Seit 004c (07.11.2026, Quelle Garmin Personal API `search_activities`):
`aerobicTE`, `anaerobicTE` (double, 0-5, immer gesetzt), `elevationGainM` (double\|null, nur bei
GPS-Cardio, nicht bei `strength_training`), `avgSpeedMs` (double, m/s, Geraetewert = `distanceM`/
Bewegungszeit, kann leicht von `distanceM`/`durationSec` abweichen), `avgCadence`/`maxCadence`
(double\|null, nur bei `running`/`treadmill_running`, Schritte/Minute).

#### `garminDaily` (7, vollständig)

`steps` (int), `source` (Wert `garmin_direct`), `garminLastSync`, `fetchedAt` (string), `updatedAt`
(timestamp).

#### `ciqSteps/{date}` (4) und `ciqSteps/{date}/samples` (20 Stichproben, je 5 pro Tag)

Tagesdokument: `ts` (int, Epoch-Sekunden), `steps` (int), `v` (string), `receivedAt` (timestamp).
Sample: `ts`, `steps` (int), `receivedAt` (timestamp), `expireAt` (timestamp, additiv seit 016,
TTL-Richtlinie, nur bei neu geschriebenen Samples ab Deploy - siehe Abschnitt 9).

#### `dailyCheck` (18, vollständig)

`date` (string, immer). In 17/18: `status` (Werte `gruen`, `gelb`), `confidence`, `headline`, `reason`
(string, Freitext), `actions` (array<string>, Freitext), `flags` (map: `alcohol`, `illness` – bool),
`model` (string), `createdAtMs` (int), `planSuggestion` (map\|null; darin `originalUnitId`, `reason`,
`unit` = map wie eine Trainingsplan-Einheit). Optional: `suggestionStatus` (Werte `offen`, `verworfen`;
9), `incompleteOura` (bool; 12), `error`/`errorMessage`/`lastError` (map: `atMs`, `reason`,
`rawTextSnippet`; 1 Doc).

#### `dailyCheckCallLog` (7, vollständig)

`date` (string), `atMs` (int), `trigger` (Werte `status_set`, `status_changed`).

#### `trainingplans/{Montag}` (5, vollständig)

`datum`, `updatedAt` (string). `mo`, `di`, `mi`, `do`, `fr`, `sa`, `so`: jeweils array<map> mit
Einheiten. Einheit: `id`, `typ` (z. B. `zirkel`, `laufen`, `pullups`, `custom_*`), `typLabel`,
`variant`, `notiz` (string), `dauerMin`, `distanzKm`, `pauseSec` (int\|null), `sets` (string\|null);
bei `zirkel` zusätzlich `runden`, `prepSec`, `sideSwitchSec`, `uebungen` (wie `entries.uebungen`).

#### `intervalTemplates` (1)

`id`, `name`, `updatedAt` (string), `prepSec`, `roundPauseSec`, `rounds` (int), `steps` (array<map>:
`typ`, `typLabel`, `holdSec`, `pauseSec`).

#### `trainingTypes` (Top-Level, 11, vollständig)

`id`, `label`, `addedBy` (string), `kind` (optional, Wert `hold`, 3 Docs). `addedBy` ist ein Nutzerbezug.

#### `stravaAthletes` (1)

`userId` (string, verweist auf `{uid}`), `updatedAt` (timestamp).

### 1d. Schema-Drift

| Feld/Wechsel | Collection | Befund | Zeitpunkt (belegt) |
|---|---|---|---|
| `type` → `typ` | `entries` | 2 Alt-Docs mit `type` (`pull`/`push`) und `total_reps`/`pr` | 2026-04-15/16 |
| `date` fehlt | `entries` | **kein einziges `entries`-Doc hat `date`** (0/1250) | durchgehend |
| `datum` fehlt | `logEntries` | 1715 Docs nur mit `date`, ohne `datum` | 2024-04-17 – 2026-05 (ab 2026-06-01: 0 fehlend) |
| `_fromRecipe` | `logEntries` | 44 Docs | nur 2026-04-25 – 2026-04-30 |
| `recipeId` | `logEntries` | 421 Docs | ab 2026-05-12 |
| `unit` | `logEntries` | 8 Docs | ab 2026-11-03 |
| `pauseMin` → `pauseSec` | `entries` (`zirkel`) | 1 Doc mit `pauseMin` | Wechsel zwischen 2026-09-28 und 2026-09-30 |
| `uebungen`, `planUnitId` | `entries` | – | ab 2026-09-28 |
| `details` + `prepSec` | `entries` (`zirkel`) | – | ab 2026-10-11 |
| `sideSwitchSec` | `entries` (`zirkel`) | – | ab 2026-10-12 |
| `details[].exIdx` | `entries` (`zirkel`) | in allen Detailzeilen ab 2026-11-02, davor in keiner (alle 20 Zirkel-Docs geprüft) | ab 2026-11-02 |
| `variant`/`variantLabel` | `entries` | – | mit den Satz-Typen ab 2026-04 |
| `linkedGarmin` | – | nie gespeichert, entsteht in `getEffectiveTrainingEntries()` | – |
| `kategorie` vs. `source` | `foods` Top-Level vs. nutzereigen | unterschiedliche Felder, unterschiedliche Anzahl (2293 vs. 2263) | Import 2026-04-13/16 |
| `steps_*` | `weeklyStats` | 111 Docs | ab 2024-W14 |
| Fortschreibung endet | `weeklyStats` | letztes Doc 2026-W18; `updateWeeklyStats()` hatte keine Aufrufstelle mehr und wurde mit 021 (18.11.2026) aus `index.html` entfernt (App-Seite; Collection/Dokumente in Firestore unverändert) | ab 2026-W19 |
| `sleepScore`/`readinessScore`/`tempDeviation` | `oura_daily` | fehlen am ersten Tag | ab 2026-10-03 |
| `ouraComplete` | `oura_daily` | 24/34 | ab 2026-10-03, nicht durchgehend |
| `suggestionStatus` | `dailyCheck` | 9/18 | ab 2026-10-18, nur bei Vorschlag |
| `incompleteOura` | `dailyCheck` | 12/18 | ab 2026-10-24 |

Altbestände ohne Code-Bezug (grep in `index.html` und `~/functions/*.js`): `users/{uid}/foods` (die App
liest nur Top-Level-`foods`, `index.html:2447`), `oura_step_log` (letzte Daten 2026-10-03),
`stravaAthletes` (es gibt keine deployte Strava-Function, s. 4). `integrations/strava` enthält
trotzdem noch Token-Felder.

### 1e. `typ == 'phonesteps'`

Count: **67**. Ältestes `datum` 2026-05-20, neuestes 2026-09-30. Alle mit `source_steps =
samsung_sensor` und `updatedAt`.

---

## 2. Sensible Bereiche

Methode für `settings/`, `integrations/` und `oura_tokens/`: Kein Dokument wurde gelesen. Feldnamen
sind nur per Existenz-Query (`IS_NOT_NULL` / `IS_NULL`, Projektion nur auf `__name__`) gegen 104
Kandidatennamen aus dem Code geprüft. Typen stammen aus typ-spezifischen Bereichs-Queries
(`>= ""`, `>= Zahl`, …), ebenfalls nur mit Projektion auf `__name__`. Es wurden keine Werte
übertragen.
**Grenze:** Felder, die im Code nicht vorkommen, sind so nicht auffindbar.

| Dokument | Felder (Typ) | Secret-Felder |
|---|---|---|
| `settings/main` | `activityLevel`, `age`, `carbsGoal`, `fatGoal`, `height`, `proteinGoal`, `tdee`, `weight` (number), `gender`, `recipeDisplay` (string); `anthropicApiKey` am 10.11.2026 entfernt (005c2, KI nur noch über `anthropicProxy`); `assumedDailySteps` ungenutzt seit 012d (15.11.2026, Platzhalter "Angenommene Alltagsschritte" entfernt) - App liest/schreibt es nicht mehr, Feld in Firestore nicht migriert/gelöscht; `proteinGoal`/`fatGoal`/`carbsGoal` ungenutzt seit 040 (24.11.2026, Makroziele automatisch als Anteile des Kalorienziels) - saveSettings schreibt die gespeicherten Werte unverändert zurück; `detailDays` ebenso ungenutzt seit 021 (18.11.2026, Einstellung "Detaildaten laden" entfernt - nirgends ausgewertet) - App liest/schreibt es nicht mehr, Feld in Firestore nicht migriert/gelöscht (verschwindet beim nächsten Speichern) | – |
| `settings/favorites` | `ids` (array) | – |
| `settings/backup` | `lastDriveBackup`, `lastDriveFileId`, `lastDriveFileName`, `lastDriveBackupAttempt` (ISO-Zeitstempel, seit 04.11.2026), `lastDriveBackupError` (Kurztext oder null, seit 04.11.2026) (string) | – (Drive-Referenzen; Auto-Backup nur wenn letzter Versuch > 24 h) |
| `settings/exercises` | 11 Übungsschlüssel (`pullups`, `pushups`, `lunges`, `terraband_knie`, `custom_*`) je map | – |
| `settings/subjectiveStatus` | `history` (array) | – (Gesundheit/Befinden) |
| `integrations/googlefit` | `accessToken`, `refreshToken` (string), `expiresAt`, `lastSyncActivities`, `lastSyncSteps` (number), `connectedAt`, `lastSyncAt` (timestamp) | **`accessToken`, `refreshToken`** |
| `integrations/googledrive` | `accessToken`, `refreshToken` (string), `expiresAt` (number), `connectedAt` (timestamp) | **`accessToken`, `refreshToken`** |
| `integrations/strava` | `accessToken`, `refreshToken`, `athleteName` (string), `athleteId`, `expiresAt`, `lastSyncAt`, `lastSyncCount` (number), `connectedAt` (timestamp) | **`accessToken`, `refreshToken`** |
| `integrations/oura` | `connected` (bool), `lastSyncDays` (number), `connectedAt`, `lastSyncAt`, `lastStepSyncAt` (timestamp), `lastSyncError` (null) | – |
| `integrations/garminHealth` | `ok` (bool), `checkedAt` (timestamp), `reason`, `staleSince` (null) – stündlich von `garminHealthCheck`; Stand 066: kein Leser (App seit 002b nicht, keine Alarm-Policy/Log-Metrik, kein VPS-/MCP-Code), reine Diagnose | – |
| `integrations/garminParity` | **gelöscht (012c)**, `computeGarminParity` entfernt | – |
| `integrations/garminStatus` | `lastDate`, `lastGarminSync` (string), `lastSteps` (number), `lastIngestAt` (timestamp) | – |
| `oura_tokens/{uid}` (Top-Level) | `accessToken`, `refreshToken` (string), `expiresAt` (number), `connectedAt` (timestamp); `refreshLockUntil` (number, additiv seit 14) – Zeitstempel bis zu dem ein Token-Refresh läuft (Mutex gegen parallele Oura-Refreshes aus `syncOura`/`syncOuraMorning`/`syncOuraManual`), wird nach jedem Refresh (Erfolg oder Fehler) wieder gelöscht | **`accessToken`, `refreshToken`** |

Hinweis: Die Existenz-Queries liefen über die automatischen Einzelfeld-Indizes. Diese Secret-Felder
sind also wie jedes Feld indiziert. Es gibt keine Index-Ausnahmen für sie.

**Einordnung aller Collections**

| Kategorie | Collections/Felder |
|---|---|
| Secrets | `integrations/{googlefit,googledrive,strava}` (Token-Felder), `oura_tokens`, `oura_oauth_state` |
| Gesundheit | `entries.weight` (`tageslog`), `entries.hf`, `garminActivities.avgHr/maxHr`, `oura_daily` (Schlaf, HRV, Ruhepuls, Temperatur), `settings/subjectiveStatus`, `dailyCheck` (inkl. `flags.alcohol/illness`), `settings/main` (Alter, Größe, Gewicht, Geschlecht) |
| Ernährung | `logEntries`, `foods` (beide), `recipes`, `settings/favorites` |
| Bewegung | `entries`, `garminActivities`, `garminDaily`, `ciqSteps` (+`samples`), `oura_workouts`, `oura_step_log`, `trainingplans`, `garminLinks`, `garminHidden` |
| Aggregat | `weeklyStats` |
| Konfiguration | `settings/{main ohne Secret, backup, exercises}`, `integrations/{oura, garminHealth, garminStatus}` (garminParity gelöscht, 012c) und Nicht-Token-Felder der übrigen, `trainingTypes`, `intervalTemplates`, `dailyCheckCallLog`, `stravaAthletes` |

---

## 3. Beziehungen

**Gespeicherte Referenzen**

- `logEntries.foodId` → `foods.id` (Top-Level). Bei Rezept-Einträgen zusätzlich `logEntries.recipeId` →
  `recipes.id`.
- `recipes.ingredients[].foodId` → `foods.id`. Die Nährwerte sind je Zutat kopiert, also keine reine
  Referenz.
- `logEntries.kcal/protein/carbs/fat` sind beim Speichern berechnet und gespeichert, nicht aus `foods`
  nachgeladen.
- `entries.planUnitId` → `trainingplans/{Montag}.{mo…so}[].id` (Plan-Einheit abgehakt bzw. aus Plan
  gestartet).
- `dailyCheck.planSuggestion.originalUnitId` → `trainingplans…[].id`.
- `entries.uebungen[].typ` / `details[].typ` → Übungsschlüssel in `settings/exercises` bzw.
  `trainingTypes` (`custom_*`). `details[].exIdx` → Index in `uebungen` desselben Docs.
- `garminLinks/{activityId}` = `{unlinked, at}`: speichert nur die **gelöste** Zirkel-Zuordnung
  (`index.html:8124`).
- `garminHidden/{activityId}` = `{hiddenAt}`: ausgeblendete Garmin-Aktivität (`index.html:8090`).
- `gear/{gear_ms}` (028b) = `{name, typ:'laufschuh', start_km, wechsel_km (Default 600), aktiv, standard,
  standard_seit ('YYYY-MM-DDTHH:MM:SS' lokal Europe/Berlin oder null), angelegt_am, ausgemustert_am (YYYY-MM-DD
  oder null)}`. Höchstens EIN aktiver Schuh mit `standard:true` (App setzt die anderen zurück). Ausmustern statt
  Löschen (`aktiv:false`).
- `gearAssignments/{activityId}` (028b) = `{gearId (→ gear/{id}) oder null, quelle ('auto'|'manuell'|'rueckwirkend'),
  at (ISO)}` – Zuordnung eines Garmin-Laufs (`garminActivities` mit `mappedTyp='laufen'`) zu einem Schuh.
  Bewusst NICHT als Feld `gearId` an `garminActivities`: `ingestGarmin` schreibt diese Dokumente per `set()` ohne
  `merge` neu, ein App-Feld ginge beim nächsten Ingest derselben Aktivität verloren. `gearId:null` = bewusst
  "kein Schuh" (wird nicht automatisch überschrieben). Auto-Zuordnung (App, beim Laden der Garmin-Daten): nur
  Läufe ohne Dokument mit `startLocal >= standard_seit` des aktiven Standardschuhs. km je Schuh =
  `start_km + Σ distanceM/1000` der zugeordneten, nicht ausgeblendeten Läufe (App: `gearStats`, Connector:
  `views.ausruestung`).
- `activityNotes/{activityId}` (042) = `{text (max. 1000 Zeichen, '' erlaubt), ohneBrustgurt (bool), ohnePod (bool),
  updatedAt (ISO)}` – Notiz + Sensor-Vermerk zu einer Garmin-Aktivität (`garminActivities`-ID), gesetzt in der App
  ("Letzte Einträge" → Button „Notiz“ an jeder Garmin-Zeile, `saveActivityNote`, `set()` ohne merge). Eigene
  Collection aus demselben Grund wie `gearAssignments` (Ingest überschreibt `garminActivities`). Nur für Auswertungen
  (Connector-Flags `hf_verwertbar`/`laufdynamik_verwertbar`), Kalorien-/Zielberechnung ignoriert das Dokument.
- `runAnalysis/{activityId}` (063) = kompakte, deterministische Lauf-Auswertung (keine KI) je Garmin-Lauf
  (`activityId` = `garminActivities`-ID = `garmin_<id>` des App-Eintrags). Geschrieben NUR vom VPS
  (`vps/garmin/run_analysis.py` nach dem FIT-Sync, über `ingestGarmin {runAnalyses}`, strikte Feld-Whitelist);
  Firestore-Regel: Client nur lesen. App liest ein Dokument beim Aufklappen von „Auswertung“ (ein `getDoc`).
  Felder: `v` (1), `activityId`, `datum`, `startLocal` (lokal, ohne Zone), `indoor`, `distanzM`, `timerSek`,
  `gesamtSek`, `bewegtSek` (Sek. mit ≥ 1 m/s), `paceSekKm` (Timerzeit), `hfQuelle` (brustgurt/handgelenk/null),
  `hfVerwertbar` (nur Brustgurt), `hfAvg`, `hfMax`, `kadenzAvg`, `hmAuf`, `hmAb`, `effizienz` (m/min ÷ Ø-HF),
  `drift` `{pct (Pa:HR, ohne km 1), h1/h2 {distM, sek, paceSekKm, hf, hmAuf, hmAb}}`, `gehPhasen` (< 1,667 m/s
  länger als 30 s), `pausen`, `pausenSek` (gesamt − Timer), `kmQuelle` (runden = Auto-Laps / datensaetze bei
  manuellen Runden), `km[] {nr, distM, sek, paceSekKm, hf, hmAuf, hmAb, rest}`, `vergleich` `{streckeId,
  laeufe[≤5] {datum, distM, timerSek, paceSekKm, hf, effizienz}, rangPace, rangVon, paceDiffSek,
  effizienzDiffPct, effizienzAnzahl}` (letzte 5 Läufe gleicher `strecke_id` vor diesem Lauf, ganze FIT-Historie;
  null bei Laufband/ohne Strecke), `updatedAt` (Server, nur bei inhaltlicher Änderung). Fehlende Werte = null.
  Keine Koordinaten/GPS. Nicht nach Postgres exportiert (stammt aus Postgres). Seit 072 (22.12.2026) zusätzlich optional
  `streckeId` (oben im Dokument, auch ohne Vorläufe; null bei Laufband/ohne GPS) = strecke_id nach GPS-Verlauf.
- `routeNames/{strecke_id}` (072) = `{name (max. 60 Zeichen, '' = unbenannt), updatedAt (ISO)}` – Streckenname, gesetzt
  in der App (Lauf-Auswertung → „Strecke: … ✎“, `saveRouteName`, `set()` ohne merge). Doc-ID = `strecke_id` aus Postgres
  (`raw.garmin_fit_strecken`). Nur Anzeige/Auswertung (Connector `views.strecken.name`, `strecke_name`).
- `stravaAthletes/{id}.userId` → `{uid}`. `oura_tokens/{uid}` ↔ `users/{uid}`.
- Tagesschlüssel `YYYY-MM-DD` verbinden `garminDaily`, `ciqSteps`, `oura_daily`, `dailyCheck` mit
  `entries.datum`/`logEntries.date`. `garminActivities.startLocal` ordnet über das Datum zu.

**Live berechnet in `index.html` (nicht gespeichert)**

| Wert | Funktion (Zeile) | Quellen |
|---|---|---|
| Zirkel ↔ Garmin-Aktivität | `computeZirkelGarminLinksForDate()` (2663), `getEffectiveTrainingEntries()` (2727) setzt `linkedGarmin` | `entries` (`zirkel`) + `garminActivities` − `garminLinks` − `garminHidden` |
| Schritt-Quelle je Tag | `getStepsSourceForDate()` (2831) | vor `garminActivityCutoff` → `googlefit`, sonst `garmin`, falls `max(garminDaily, ciqSteps) > 0` |
| Tagesschritte roh | `getRawStepsForDate()` (2842) | Quelle `garmin`: `max(garminDaily.steps, ciqStepsForDate())`. **`ciqStepsForDate()` (2799) liefert nur für heute einen Wert**, für vergangene Tage also nur `garminDaily`. Quelle `googlefit`: `entries.tageslog.steps` |
| Aktivitätsschritte (Abzug) | `getActivityStepsForDate()` (3363) | je nach Quelle Garmin-Aktivitäten oder `entries.schritte` |
| BMR | `mifflinStJeorBmr()` (3292), `calcBmrForDate()` (3301) | `settings/main`, Gewicht aus `weightForDate` (047: je Tag `entries.tageslog.weightGarmin` vor `weight`) |
| Kalorienziel `{base, activity, daily, total}` | `calcHistoricalKcalGoal()` (3400) | BMR, Aktivitätskalorien, Schrittkalorien |
| Aktivitätskalorien je Eintrag | `calcActivityKcal()` (5268), `calcPlanActivityKcal()` (5374) | `entries` + verknüpfte `garminActivities` |
| Zirkel-kcal inkl. Puls-Mischung | `zirkelPulseBreakdown()` (5225), `calcZirkelEntryKcal()` (5410) | `entries.uebungen`/`details`, `linkedGarmin` (`avgHr`, `garminKcal`) |
| Garmin-Netto für unverknüpfte Kraft-Einheit (004b, 07.11.2026) | `strengthGarminNettoBreakdown()` (5247) | `garminKcal` (brutto) minus BMR-Anteil der Dauer; fehlt `garminKcal`/BMR → Fallback MET 5,0 (unverändert) |
| "Abgedeckt" durch Plan-Einzelübung (004b, 07.11.2026) | `isPlanSingleExerciseDoneOnDate()` (5264), gesetzt in `getEffectiveTrainingEntries()` (`entry.covered`) | Gibt es am Tag einen `entries`-Eintrag `source:'plan'` + `planUnitId` + `typ≠zirkel`, zählt jede unverknüpfte Garmin-Kraft-Einheit dieses Tages 0 kcal (bleibt in der Liste, `covered:true`, keine eigene Zeile in der Trainingsliste) |
| Einheit alter Rezept-Einträge | `recipeEntryAmountUnit()` (6754) | `logEntries` ohne `unit` |
| Garmin-Warnbanner | `garminStaleBannerInfo()` (2869) | `integrations/garminHealth`, `garminDaily` |

Teilweise gespeichert: `entries.act_kcal_calc` (Kalorienwert zum Speicherzeitpunkt; die App rechnet
live neu) und `weeklyStats` (Wochen-Snapshot, seit 2026-W18 nicht fortgeschrieben).

---

## 4. Cloud Functions (`gcloud functions list`, 17 Functions, Stand 10.11.2026)

| Function | Gen | Runtime | Region | Letztes Update | Typ | Quelle in `~/functions` |
|---|---|---|---|---|---|---|
| `anthropicProxy` | 2 | nodejs22 | us-central1 | 2026-11-10 | callable (KI-Proxy, WIF, Dienstkonto `anthropic-proxy`, 005c2) | ja (`anthropicProxy.js`) |
| `exportAnalytics` | 2 | nodejs22 | us-central1 | 2026-11-06 | HTTP | ja |
| `garminHealthCheck` | 2 | nodejs22 | us-central1 | 2026-10-30 | Schedule stündlich | ja |
| `googleDriveCallback` | 2 | nodejs22 | us-central1 | 2026-10-31 | HTTP | ja |
| `googleDriveRefresh` | 2 | nodejs22 | us-central1 | 2026-10-31 | callable | ja |
| `googleFitCallback` | 2 | nodejs22 | us-central1 | 2026-10-31 | HTTP | ja |
| `googleFitDailySync` | 2 | nodejs22 | us-central1 | 2026-10-31 | Schedule stündlich | ja |
| `googleFitDisconnect` | 2 | nodejs22 | us-central1 | 2026-10-23 | callable | ja |
| `googleFitSync` | 2 | nodejs22 | us-central1 | 2026-10-31 | callable | ja |
| `ingestCiqSteps` | 2 | nodejs22 | us-central1 | 2026-11-01 | HTTP | ja |
| `ingestGarmin` | 2 | nodejs22 | us-central1 | 2026-11-07 | HTTP | ja |
| `ouraAuthStart` | 2 | nodejs22 | **europe-west1** | 2026-10-23 | HTTP | ja |
| `ouraCallback` | **1** | nodejs22 | **europe-west1** | 2026-10-23 | HTTP (v1) | ja |
| `ouraDisconnect` | 2 | nodejs22 | **europe-west1** | 2026-10-23 | callable | ja |
| `syncOura` | 2 | nodejs22 | **europe-west1** | 2026-11-07 | Schedule alle 3 h | ja |
| `syncOuraManual` | 2 | nodejs22 | **europe-west1** | 2026-11-07 | callable | ja |
| `syncOuraMorning` | 2 | nodejs22 | **europe-west1** | 2026-11-07 | Schedule 05–10 Uhr halbstündlich | ja |

Die Zeitpläne stammen aus `gcloud scheduler jobs list`, Zeitzone Europe/Berlin. App-Functions in
us-central1, Oura-Functions in europe-west1. Gelöscht: `createCustomToken` (002d), `dartCoach` und
`dartTTS` (005b2 – die Dart-App läuft im eigenen Projekt darttrainer-app-fed88). Es gibt keine
Strava-Function.

**`createCustomToken` – Deploy-Quelle** (historisch, Function seit 002d gelöscht) (`gcloud functions describe … --region=us-central1`):
- `buildConfig.source.storageSource`: Bucket `gcf-v2-sources-187864668697-us-central1`, Objekt
  `createCustomToken/function-source.zip`, Generation `1791127777085431`.
  `sourceProvenance.resolvedStorageSource` ist identisch.
- Labels: `deployment-tool: cli-firebase`, `deployment-callable: true`. Deployt also per Firebase-CLI
  aus einem Quellstand, der nicht in `~/functions` liegt.
- Herunterladbar: **ja, technisch**. `gcloud storage objects describe` auf das Objekt funktioniert mit
  dem aktuellen Konto (58335 Bytes, application/zip, Stand 2026-10-04). Dafür ist dieselbe Berechtigung
  `storage.objects.get` nötig wie für den Download. **Nicht heruntergeladen.**
- Bucket-Lifecycle: nicht-aktuelle Versionen werden gelöscht, sobald 3 neuere existieren. Die aktuelle
  Version bleibt bis zum nächsten Deploy von `createCustomToken` erhalten.

---

## 5. Lesekosten

**Diese Bestandsaufnahme** (eigene Zählung je Call):

| Art | Anzahl | Abrechnung |
|---|---|---|
| Dokumente aus Queries (inkl. min. 1 Read je leerer Query) | ca. 3.400 | 1 Read je Doc |
| Aggregations-Counts | ca. 145 Queries über zusammen ca. 660.000 Indexeinträge | 1 Read je angefangene 1.000 Einträge → ca. 800 |
| `listCollectionIds` | ca. 250 | ca. 1 Read je Call |
| **Summe** | **ca. 4.500 Reads** | |

Gemessen per Cloud Monitoring (`firestore.googleapis.com/document/read_ops_count`, Summe
14:29–14:43 UTC, also der gesamte Lauf): **2.726 Reads**. Die eigene Zählung liegt mit ca. 4.500
darüber. Sie ist bewusst als Obergrenze gerechnet: Leere Queries sind mit je 1 Read angesetzt, und
Aggregationen sowie `listCollectionIds` tauchen in dieser Metrik vermutlich nicht vollständig auf.
Für die Abrechnung gilt der Billing-Report.

Beobachtung ohne Ursachenbeleg: Vor diesem Lauf, um 14:07–14:16 UTC, zeigt dieselbe Metrik ca. 151.000
QUERY-Reads in vier Minuten (57.707 / 56.471 / 6.225 / 31.355). Der letzte Wert entspricht etwa einem
vollständigen Lesen von `logEntries`. Diese Reads stammen nicht aus dieser Bestandsaufnahme; erster
Call hier war 14:30 UTC.

**Vollständiger Erst-Export** (alle Docs außer `dart_*`): **ca. 38.400 Reads**, davon `logEntries`
31.347. Ohne den Altbestand `users/{uid}/foods` sind es ca. 36.200.

**Täglicher inkrementeller Sync**, Basis Oktober 2026 (`logEntries` 787 Docs seit 2026-10-01, also ca.
23/Tag; `entries` ca. 3/Tag; `ciqSteps/samples` ca. 270/Tag):
- Nur neue Tage abfragen (`datum >= gestern`): ca. 30–40 Reads + je 1 Tagesdokument in `garminDaily`,
  `ciqSteps`, `oura_daily`, `dailyCheck` + `garminActivities`/`oura_workouts` des Tages → **ca. 50
  Reads/Tag**, mit Roh-Samples ca. 320.
- Robuster mit einem Fenster der letzten 7 Tage, weil `logEntries` kein Änderungszeitstempel hat und
  Einträge nachträglich bearbeitet werden: ca. 7 × 35 → **ca. 250 Reads/Tag** (ohne Samples).
- Löschungen erkennt ein Datumsfenster nicht. Dafür einmal pro Woche ein ID-Abgleich per Projektion
  auf `__name__` über das Fenster, zusätzlich ca. 30 Reads × Fenstertage.

Alle Werte liegen deutlich unter dem Gratiskontingent von 50.000 Reads/Tag.

---

## 6. Ergebnisdatei

Diese Datei (`docs/datenmodell.md`).

---

## 7. Vorschläge (NICHT umgesetzt)

### 7a. Relationales Schema (Postgres)

```sql
-- Stammdaten
foods(food_id TEXT PK, name TEXT, kategorie TEXT, kcal_100 NUMERIC, protein_100 NUMERIC,
      carbs_100 NUMERIC, fat_100 NUMERIC, source TEXT)
recipes(recipe_id TEXT PK, name TEXT, portions INT, total_weight_g INT,
        kcal NUMERIC, protein NUMERIC, carbs NUMERIC, fat NUMERIC)
recipe_ingredients(recipe_id TEXT FK, pos INT, food_id TEXT NULL, name TEXT, amount_g NUMERIC,
        kcal NUMERIC, protein NUMERIC, carbs NUMERIC, fat NUMERIC, PRIMARY KEY (recipe_id, pos))
exercise_types(type_key TEXT PK, label TEXT, kind TEXT, met_class TEXT)   -- trainingTypes + settings/exercises

-- Ernährung
diary_entries(entry_id TEXT PK, day DATE NOT NULL, time TIME, meal TEXT,
        food_id TEXT NULL, recipe_id TEXT NULL, name TEXT, amount NUMERIC, unit TEXT NULL,
        kcal NUMERIC, protein NUMERIC, carbs NUMERIC, fat NUMERIC, from_recipe BOOL)
  INDEX (day), INDEX (food_id), INDEX (recipe_id)
  -- day = COALESCE(datum, date) (1715 Docs haben nur date)

-- Training
training_entries(entry_id TEXT PK, day DATE NOT NULL, typ TEXT NOT NULL, source TEXT,
        distance_km NUMERIC, duration_sec INT, hr_avg INT, steps INT, kcal_device INT,
        kcal_calc_saved INT,            -- entries.act_kcal_calc (Wert zum Speicherzeitpunkt)
        variant TEXT, sets JSONB, plan_unit_id TEXT,
        rounds INT, pause_sec INT, prep_sec INT, side_switch_sec INT,
        notiz TEXT NULL,                -- s. 7c
        raw JSONB)                      -- unmodellierte Felder / Drift
  INDEX (day, typ), INDEX (plan_unit_id)
training_exercises(entry_id FK, ex_idx INT, typ TEXT, variant TEXT, mode TEXT, wdh INT,
        hold_sec INT, pause_sec INT, per_side BOOL, met_class TEXT, PRIMARY KEY (entry_id, ex_idx))
training_details(entry_id FK, round INT, ex_idx INT NULL, typ TEXT, mode TEXT, wdh INT, sec INT)
  INDEX (entry_id)

-- Gerätedaten
garmin_activities(activity_id BIGINT PK, start_local TIMESTAMPTZ, day DATE, garmin_type TEXT,
        mapped_typ TEXT, duration_sec NUMERIC, distance_m NUMERIC, avg_hr INT, max_hr INT,
        garmin_kcal INT, steps INT, hidden BOOL, unlinked BOOL)
  INDEX (day)
daily_steps_raw(day DATE, source TEXT, steps INT, fetched_at TIMESTAMPTZ, PRIMARY KEY (day, source))
        -- source: garmin_daily | ciq | googlefit_tageslog | phonesteps | oura
oura_daily(day DATE PK, steps INT, active_kcal INT, total_kcal INT, activity_score INT,
        sleep_sec INT, deep_sleep_sec INT, hrv_avg INT, resting_hr INT, sleep_score INT,
        readiness_score INT, temp_deviation NUMERIC, complete BOOL)
oura_workouts(workout_id UUID PK, day DATE, activity TEXT, intensity TEXT, kcal NUMERIC,
        start_ts TIMESTAMPTZ, end_ts TIMESTAMPTZ)
  INDEX (day)
body_weight(day DATE PK, weight_kg NUMERIC)        -- aus entries.tageslog.weight (Plan; Ist-View siehe 025)

-- Plan / Coaching (strukturierte Teile)
plan_units(plan_week DATE, weekday SMALLINT, unit_id TEXT, typ TEXT, dauer_min INT,
        distanz_km NUMERIC, PRIMARY KEY (plan_week, unit_id))
daily_check(day DATE PK, status TEXT, confidence TEXT, flag_alcohol BOOL, flag_illness BOOL,
        suggestion_status TEXT, model TEXT, created_at TIMESTAMPTZ)

-- Abgeleitet
daily_summary(day DATE PK, steps_total INT, steps_source TEXT, steps_activity INT,
        bmr NUMERIC, kcal_goal_base NUMERIC, kcal_goal_activity NUMERIC, kcal_goal_daily NUMERIC,
        kcal_goal_total NUMERIC, kcal_in NUMERIC, protein NUMERIC, carbs NUMERIC, fat NUMERIC,
        act_kcal NUMERIC, weight_kg NUMERIC, calc_version TEXT, computed_at TIMESTAMPTZ)
zirkel_kcal(entry_id PK, activity_id BIGINT NULL, kcal_formula NUMERIC, kcal_pulse NUMERIC,
        kcal_final NUMERIC, calc_version TEXT)
```

Wichtigste Indizes: `day` auf allen Zeitreihen-Tabellen (jede Auswertung filtert zuerst nach
Zeitraum), `(day, typ)` auf `training_entries`, Fremdschlüssel `food_id`/`recipe_id`/`plan_unit_id`.
`weekly_stats` lässt sich als View über `daily_summary` bilden. Der Firestore-Altbestand bis 2026-W18
kann als Import-Tabelle `weekly_stats_legacy` daneben stehen, weil er bis 2018 zurückreicht.

**Live berechnete Werte: Empfehlung Snapshot-Tabelle, befüllt mit der App-Logik selbst.**
Begründung:
- Die Formeln (BMR, Kalorienziel, Zirkel-/Puls-Mischung, Schrittquelle) liegen nur in `index.html`.
  Eine Neuimplementierung in SQL oder im Sync-Code wäre eine zweite Formelquelle, die auseinanderlaufen
  kann.
- Deshalb `daily_summary`/`zirkel_kcal` im Sync mit genau den App-Funktionen berechnen (z. B. die
  Funktionen headless in Node laden) und mit `calc_version` (= `APP_BUILD`) speichern. Bei
  Formeländerungen lassen sich so betroffene Tage gezielt neu rechnen und alte Stände vergleichen.
- Rohdaten bleiben daneben vollständig in den Basistabellen. Der Snapshot ist also jederzeit
  reproduzierbar.

### 7b. Sync-Varianten

**(i) VPS holt Daten über eine Export-Cloud-Function mit Secret** (kein Service Account auf dem VPS)
- Pro: Auf dem VPS liegt nur ein widerrufbares Secret, kein GCP-Credential. Das passt zum bestehenden
  Muster (`ingestGarmin`/`ingestCiqSteps` mit Secret, umgekehrte Richtung).
- Pro: Die Function filtert serverseitig. Secrets, Konfiguration und Freitext verlassen Firestore gar
  nicht erst (Allowlist der Felder).
- Pro: Pull-Modell. Der VPS bestimmt Zeitpunkt und Wiederholung. Ist die DB oder der VPS down, geht
  nichts verloren; der nächste Lauf holt nach.
- Contra: eine weitere Function (Name/Signatur stabil halten). Paginierung und Fenster-Logik sind
  selbst zu bauen.
- Contra: Ein geleaktes Secret ermöglicht das Lesen aller exportierten Gesundheitsdaten. Gegenmaßnahmen:
  Rate-Limit, IP-Bindung, Rotation.
- Contra: Läuft auf dem VPS mit dem LIVE-Trading-Bot. Der Sync-Job muss zeitlich und ressourcenseitig
  entkoppelt sein (Zeitfenster aus CLAUDE.md beachten).

**(ii) Cloud Function schreibt aktiv in die DB** (Firestore-Trigger oder Schedule → Postgres)
- Pro: nahezu Echtzeit, Änderungen und Löschungen kommen über `onWrite`/`onDelete` sauber mit. Das
  Problem „kein Änderungszeitstempel“ in `logEntries` entfällt.
- Contra: Postgres muss aus GCP erreichbar sein, also offener DB-Port auf dem VPS oder ein zusätzlicher
  Endpunkt/Tunnel. Größere Angriffsfläche als (i). DB-Credentials liegen in GCP.
- Contra: Retry/Dead-Letter bei DB-Ausfall selbst bauen. Ohne Ausschluss erzeugt `ciqSteps/samples`
  ca. 270 Function-Aufrufe pro Tag.
- Contra: Die App-Formeln aus 7a laufen nicht ohne Weiteres in einer Function. Snapshots entstehen
  dann eher separat.

**(iii) Keine eigene DB, MCP liest Firestore direkt**
- Pro: keine Sync-Logik, keine Doppelhaltung, immer aktuell, keine neue Infrastruktur.
- Contra: keine Joins/Aggregationen über Collections. Jede Zeitreihenfrage über 2 Jahre `logEntries`
  kostet ca. 20.000–30.000 Reads. Das Gratiskontingent wäre bei wenigen Anfragen pro Tag erreicht.
- Contra: Der MCP-Server braucht Firestore-Credentials. Ohne eigene Filterschicht hat er damit
  Zugriff auf `settings/main` und `integrations/*`, also auf Secrets.
- Contra: Live berechnete Werte (Abschnitt 3) müsste der MCP-Server selbst nachbauen. Das ist wieder
  eine zweite Formelquelle.

Einschätzung: (i) passt am besten zu den bestehenden Sicherheitsregeln (kein Service Account außerhalb
GCP, Secret-Muster schon etabliert) und zum Datenvolumen (ca. 250 Reads/Tag). (ii) lohnt sich erst,
wenn Echtzeit gebraucht wird. (iii) eignet sich nur für kleine Ad-hoc-Abfragen.

### 7c. Was NICHT in die Analyse-DB gehört

- Alle Secret-Felder aus Abschnitt 2: `anthropicApiKey`, alle `accessToken`/`refreshToken`/`expiresAt`,
  `oura_tokens`, `oura_oauth_state`.
- Reine Konfiguration und Betriebsdaten ohne Analysewert: `settings/backup`, `settings/favorites`,
  `integrations/*` (auch die Statusdokumente), `dailyCheckCallLog`, `stravaAthletes`.
  (`garminParity` seit 012c gelöscht, kein Dokument mehr vorhanden.)
- Altbestände ohne Code-Bezug: `users/{uid}/foods`, `oura_step_log`. Höchstens einmalig archivieren.
- Freitext mit möglichem Gesundheitsbezug nur nach ausdrücklicher Entscheidung:
  `settings/subjectiveStatus.history`, `dailyCheck.headline/reason/actions/planSuggestion.reason`,
  `dailyCheck.lastError.rawTextSnippet`, `entries.notiz`, `trainingplans…notiz`. Für einen MCP-Server,
  den ein LLM ausliest, sind strukturierte Felder (`status`, `flags`, Scores) ausreichend.
- `ciqSteps/{date}/samples` als Rohdaten: als Tageswert reicht `ciqSteps/{date}`.
- Personenbezogene Stammdaten aus `settings/main` (Alter, Größe, Geschlecht) nur, soweit die
  Snapshot-Berechnung sie braucht. Dann nur im Sync verwenden, nicht als Tabelle ablegen.
- Die uid selbst: in der Analyse-DB ist sie überflüssig (Single-User).

---

## 8. Analytics-DB (Phase 1a, umgesetzt 2026-11-05; Phase 1b/dailySnapshots, umgesetzt 2026-11-06)

Umsetzung von Vorschlag 7b(i): Cloud Function `exportAnalytics` (us-central1, Repo
`fuelofit-functions`) exportiert eine serverseitige Whitelist an Collections per GET,
Secret-Auth (`X-Analytics-Secret` gegen `ANALYTICS_EXPORT_SECRET`), feste uid aus
`GARMIN_TARGET_UID` (nicht aus dem Request). Secret-Felder (Name enthaelt token/secret/apikey/
password/refresh, case-insensitive) werden zusaetzlich rekursiv aus jeder Antwort entfernt,
unabhaengig von der Whitelist. `sync.py` auf dem VPS (User `fuelofit-analytics`, kein Service
Account, kein Firestore-Zugriff direkt) holt darueber taeglich ein 14-Tage-Fenster und
sonntags den Vollbestand nach Postgres `fuelofit_analytics` (Schema `raw` = 1:1-Kopie je
Collection als JSONB, Schema `views` = 5 typisierte Sichten). Details, Rollen, Sync-Zeiten und
Wiederaufbau: `analytics/README.md`.

**Whitelist** (Cloud Function `~/functions/index.js`, Konstante `ANALYTICS_WHITELIST`):

| Collection | Scope | Datumsfeld (window) | mode=full |
|---|---|---|---|
| `logEntries` | `users/{uid}/` | `datum` (Fallback `date`) | ja |
| `entries` | `users/{uid}/` | `datum` | ja |
| `oura_daily` | `users/{uid}/` | `date` | ja |
| `oura_workouts` | `users/{uid}/` | `day` | ja |
| `garminActivities` | `users/{uid}/` | `startLocal` (Datumsteil) | ja |
| `garminDaily` | `users/{uid}/` | Dokument-ID (kein eigenes Feld) | ja |
| `ciqSteps` | `users/{uid}/` | Dokument-ID (kein eigenes Feld); **ohne** `samples` | ja |
| `dailyCheck` | `users/{uid}/` | `date` | ja |
| `dailyCheckCallLog` | `users/{uid}/` | `date` | ja |
| `trainingplans` | `users/{uid}/` | `datum` | ja |
| `dailySnapshots` | `users/{uid}/` | `date` | ja |
| `trainingTypes` | Top-Level | – (kein Datumsfeld) | nur full |
| `intervalTemplates` | `users/{uid}/` | – | nur full |
| `garminLinks` | `users/{uid}/` | – | nur full |
| `garminHidden` | `users/{uid}/` | – | nur full |
| `gear` (028b) | `users/{uid}/` | – | nur full |
| `gearAssignments` (028b) | `users/{uid}/` | – | nur full |
| `activityNotes` (042) | `users/{uid}/` | – | nur full (sync.py: in jedem Lauf, ALWAYS_FULL) |
| `runAnalysis` (063) | `users/{uid}/` | – | nicht exportiert (abgeleitet aus `raw.garmin_fit_*`) |
| `routeNames` (072) | `users/{uid}/` | – | nur full (sync.py: in jedem Lauf, ALWAYS_FULL) |
| `foods` | Top-Level | – | nur full |
| `recipes` | `users/{uid}/` | – | nur full |
| `weeklyStats` | `users/{uid}/` | – | nur full |

Hart ausgeschlossen (nicht in der Whitelist, Function liefert 400): `settings`, `integrations`,
`oura_tokens`, `oura_oauth_state`, `ciqSteps/*/samples`, alle `dart_*`-Collections,
`users/{uid}/foods`, `oura_step_log`, `stravaAthletes`.

**`dailySnapshots` (Phase 1b, 2026-11-06)**: `users/{uid}/dailySnapshots/{YYYY-MM-DD}`, von der
App selbst mit ihrer eigenen Berechnungslogik geschrieben (`buildDailySnapshotPayload` in
`index.html`) – ersetzt NICHT die Formeln in der Analyse-DB, liefert nur deren Ergebnis:
`date`, `appBuild`, `computedAt` (Server-Timestamp), `final`, `backfilled`,
`kcalGoal: {base, activity, daily, total}` (aus `calcHistoricalKcalGoal`),
`steps: {raw, activitySteps, display, source}` (`source`: `garmin`, `googlefit`; ab 012b/15.11.2026 zusätzlich `oura` = Rückfall auf `oura_daily.steps` ohne Garmin-Tageswert, `none` = keine Daten, `raw` 0), `activities: [{id, typ, dauerMin,
kcalGezaehlt, formel?, garminNetto?, covered?}]` (je Trainingseintrag; `formel`/`garminNetto` nur bei
verknüpftem Zirkel, siehe `zirkelPulseBreakdown`; `covered:true` ab 004b/07.11.2026 bei einer durch
eine Plan-Einzelübung abgedeckten unverknüpften Garmin-Kraft-Einheit, `kcalGezaehlt` dann 0), `intake: {kcal, protein, carbs, fat}`
(aus `getDayIntakeTotals`); ab 027 (21.11.2026) `goal_protein_g`, `goal_fat_g`, `goal_carbs_g` (Makroziele des Tages, `calcMacroGoals`; bis 040 Modell „fix“ P 150/F 100/KH Rest, ab 040 (APP_BUILD 2026-11-24 19:09) Prozentmodell 20/33/47 % mit Protein ≥ 1,8 g/kg, ab 040a (APP_BUILD 2026-11-24 20:07) Hybridmodell P 150 g fix/F 33 % Basis + 30 % Aktivität/KH Rest, siehe `docs/kalorien.md`), ab 040a zusätzlich `makro_modell` (String, z. B. `'hybrid_040a'`; ab 09.12.2026 `'hybrid_064'` (Fett 33 % base + 50 % von daily + activity, KH Rest/Mindestziel), Modell je Snapshot-Datum; Connector Migration 019), nur bei aktiver Makro-Prognose (heute, offene Plan-Einheit) zusätzlich `goal_carbs_forecast_g`, `goal_fat_forecast_g` und ab 040 `goal_protein_forecast_g`; ältere Snapshots nicht nachberechnet. Ausloeser: nach vollständigem Laden, periodisch alle 30 Min
solange sichtbar, nach Speichern/Löschen eines Eintrags für heute (gedrosselt 1×/Min);
beim Tageswechsel wird der Vortag einmalig mit `final=true` nachgezogen. Postgres-Sicht
`views.daily_summary` (siehe `analytics/schema.sql`) macht daraus eine typisierte
Tageszusammenfassung inkl. Bilanz (Intake − Kalorienziel) und Gewicht des Tages
(`views.body_weight`-Join).

**Datenlücken-Ergänzung (004c, 07.11.2026)**: `views.training_sessions` um Garmin-Distanz/-Dauer,
Pace (`pace_min_km`, nur Lauf-/Gehtypen), Geschwindigkeit (`speed_kmh`) sowie Trittfrequenz,
Training Effect, Höhenmeter und Geräte-Geschwindigkeit erweitert (`analytics/migrations/002_*.sql`,
`004_*.sql`); `views.sleep_recovery` um REM-/Leicht-/Wachzeit, Schlafeffizienz, Atemfrequenz,
Einschlaflatenz, Bettzeiten erweitert (`003_*.sql`). Siehe die neuen Firestore-Felder oben bei
`oura_daily`/`garminActivities`.

**Trinktage (011b, 13.11.2026)**: `views.alkohol_tage` (`analytics/migrations/006_alkohol_tage.sql`),
ein Eintrag je Tag mit `getraenke`, `menge_ml`, `lebensmittel`. Regel: ein Log-Eintrag zählt als
getrunken, wenn sein Lebensmittel `alkohol = 'ja'` hat, oder `alkohol = 'kochen'` mit Uhrzeit
18:00–05:59, Menge ≥ 100 (ml bzw. g) und nicht aus einem Rezept (`recipeId`/`_fromRecipe`).
`nein` und Lebensmittel ohne Feld zählen nie. Belastbar ab ca. 11/2025 (ältere Einträge verweisen
teils auf gelöschte Lebensmittel). SELECT für `fuelofit_ro`.

**Garmin primär in `views.training_sessions` (012, 14.11.2026)**: Migration
`analytics/migrations/007_training_sessions_garmin_primary.sql`. Je Garmin-Aktivität
(`garminActivities`, ohne `garminHidden`) eine Zeile, `entry_id` = `garmin_<id>`, `source` = `garmin`,
`typ` wie `garminActivityToEntry()` (`strength_training` → `kraft`, sonst `mappedTyp`, `unmapped` →
`sonstiges_garmin`), Distanz/Dauer/Schritte/Puls aus Garmin, `kalorien_device` NULL (Gerätewert in
`garmin_kcal`). Ein passender Google-Fit-Eintrag (gleicher Tag, `garminTime` = Startuhrzeit, exakt)
liefert nur noch `act_kcal_calc` und ist keine eigene Zeile mehr; ohne Google-Fit-Eintrag kommt
`act_kcal_calc` aus `dailySnapshots.activities[].kcalGezaehlt` (`garmin_<id>`), sonst NULL.
Manuelle, Plan-/Zirkel-Einträge und Google-Fit-Einträge ohne Garmin-Gegenstück bleiben eigene
Zeilen. Spalten unverändert, SELECT für `fuelofit_ro`.

**Kalorien = App-Wert (012b, 14.11.2026)**: Migration
`analytics/migrations/008_training_sessions_kcal_app_value.sql`. `act_kcal_calc` der Garmin-Zeilen
zuerst aus `dailySnapshots.activities[].kcalGezaehlt` für `garmin_<id>`, sonst für die id des passenden
Google-Fit-Eintrags (22.–28.10.2026), erst dann `act_kcal_calc` des Google-Fit-Eintrags, sonst NULL.
Der Wert eines Zirkel-Eintrags wird einer zirkel-verknüpften Garmin-Kraft-Zeile nicht zugeordnet.
Zeilen, Distanz, Dauer unverändert.

**Kraft-Zeilen mit Zirkel: NULL statt Google-Fit-Fallback (012c, 17.11.2026)**: Migration
`analytics/migrations/009_training_sessions_zirkel_kraft_null.sql`. Eine Garmin-Kraft-Zeile
(`garminType = strength_training`) ohne eigenen `garmin_<id>`-Snapshot-Eintrag an einem Tag mit
mindestens einem Zirkel-Eintrag (`raw.entries.typ = zirkel`) bekommt `act_kcal_calc = NULL` statt des
bisherigen Google-Fit-Fallbacks (Schritt 3 der Kette oben) – die Kalorien stehen bereits im
Zirkel-Eintrag (eigene Zeile, `typ = zirkel`); Kraft und Zirkel nicht addieren. Betroffen: die 8
Zeilen aus 012b (01./02./04./06./08./09./11./13.11.2026) sowie neue zirkel-verknüpfte Garmin-Kraft-
Zeilen ab 15.11.2026 (ab 15.11. ohnehin kein Google-Fit-Fallback mehr vorhanden, dort macht die
Migration die NULL zur ausdrücklichen Regel statt dem Zufall der fehlenden Kette). Unverändert:
Kraft-Zeilen mit eigenem Snapshot-Eintrag (z. B. „covered“, `kcalGezaehlt = 0`), alle anderen Zeilen,
Spalten, Distanz, Dauer.

**`views.food_log_entries` + `views.exercise_sets` (016g/016h, 17.11.2026)**: Migration
`analytics/migrations/012_views_food_entries_exercise_sets.sql`. Zwei neue Sichten fuer den
MCP-Connector, eine Zeile je `raw.log_entries`- bzw. (gefilterter) `raw.entries`-Zeile, keine
Aggregation. `views.food_log_entries`: `day` (gleiche Herkunft wie `views.daily_nutrition`,
Summen je Tag stimmen exakt), `uhrzeit`, `lebensmittel`, `menge`, `einheit` ('g' normal, bei
kollabierten Rezept-Bloecken `unit` 'grams'→'g'/'portions'→'portion'), `kcal`/`protein`/`carbs`/
`fat`, `kategorie` (wie `kat_breakdown` aus Bericht 016g: `recipeId` gesetzt ODER `foodId` ist
eine aktive Rezept-ID → 'gerichte'; expandierte Rezept-Zutaten `_fromRecipe` ohne `recipeId`
fallen unter die Kategorie der Zutat, nicht 'gerichte'; sonst `foods.kategorie`, fehlt sie →
'unbekannt'), `aus_rezept` (Name aus `recipeId` oder `_fromRecipe`, sonst NULL — 32 Alt-Eintraege
04-05/2026 ohne `recipeId`-Feld bekommen `kategorie='gerichte'` ueber die `foodId`-Regel, aber
`aus_rezept=NULL`, siehe Migrationskommentar), `alkohol` (`foods.alkohol`, sonst NULL), `entry_id`
gekuerzt (Zeitstempel-Praefix der Original-ID + letzte 4 Zeichen, keine uid-Spalte).
`views.exercise_sets`: Option A aus Bericht 016g (Daniel informiert) — nur `typ` (nach
Altformat-Mapping) `pullups`/`pushups`/`lunges` oder `custom_*`, exakt die Menge aus
`populateWorkoutTypeSelect`/`renderWorkoutChart`; `typ='zirkel'` nie (steht in
`views.training_sessions`). `variante` normalisiert wie das alte Diagramm (`variantLabelToKey`),
`saetze`/`wdh_gesamt`/`wdh_max` nur aus `sets` (Haltezeit-Eintraege liefern hier bewusst 0, wie im
alten Chart), `haltezeit_sek_gesamt`/`haltezeit_je_satz` NEU aus `holdSec` (im alten Chart gar
nicht ausgewertet). Kein Gewicht-Feld. Probelauf (Transaktion mit ROLLBACK) belegt: Summe `kcal`
je Tag = `views.daily_nutrition` fuer ALLE Tage (0 Abweichungen), kcal je Kategorie fuer 3 echte
Tage unabhaengig aus den Rohdaten nachgerechnet (0 Abweichungen), `exercise_sets`-Zeilenzahl =
Referenzzaehlung (190 von 1290 aktiven `entries`), Summe Wdh je Uebung fuer 3 echte Tage
unabhaengig nachgerechnet (0 Abweichungen). SELECT fuer `fuelofit_ro` auf beiden Sichten.

**`views.zirkel_uebungen` (016i, 18.11.2026)**: Migration
`analytics/migrations/013_view_zirkel_uebungen.sql`. Option C aus der Rueckfrage in Bericht 016g
(Daniels Entscheidung 17.11.2026): Zirkel-`uebungen[]`/`details[]` je `raw.entries`-Zeile
(`typ='zirkel'`) in einzelne Zeilen aufgeschluesselt, eine Zeile je Runde × Uebungsslot (× Seite
bei `perSide`). Slot-Zuordnung wortgleich aus `calcZirkelEntryKcal` uebernommen (exIdx direkt,
sonst n-tes Vorkommen typ+variant). `weg` ('timer'|'plan_abhaken'|'unbekannt') kann NICHT aus
`source` kommen (beide Speicherwege schreiben immer `source='plan'`), sondern wird aus der
Messsignatur von `details[].sec` abgeleitet: Live-Timer liefert bei mode 'reps' immer echte
verstrichene Zeit (nie exakt `wdh×3`), Plan-Abhaken liefert dort immer exakt `wdh×3`
(`zirkelEstimateWorkSec`) bzw. bei mode 'time' exakt `holdSec` — nie gemessen, trotz
`datenbasis='details'`. Weicht eine Zeile ab → `timer`; keine Abweichung UND mind. eine
'reps'-Zeile → `plan_abhaken`; nur 'time'-Zeilen ohne Abweichung → `unbekannt` (nicht
entscheidbar). Bestand 18.11.2026: alle 21 Eintraege mit `details` sind `weg='timer'` (bislang
kein Zirkel je per Plan-Abhaken gespeichert). Eintraege ohne `details[]` (6 Alteintraege vor
10/2026, vor exIdx/mode/holdSec) → `datenbasis='geplant'`, `weg='unbekannt'`, Zeilen = Runden ×
Anzahl Uebungen ohne Seiten-Verdopplung (die App berechnet dort nur einen kombinierten
Schaetzwert je Slot, keine Seiten-Aufteilung — das waere neu erfundene Logik). Keine
`wdh_ist`-Spalte: die App zaehlt bei mode 'reps' nur die verstrichene Zeit, nie Wiederholungen,
ein Ist-Wert existiert nirgends (`details[].wdh` ist stets der kopierte Soll-Wert aus
`uebungen[].wdh`). `haltezeit_soll_sek` kommt aus dem zugeordneten `uebungen`-Slot (`holdSec`
steht nicht in `details[]` selbst). Keine Kalorien-Spalte (stehen in `training_sessions`, nicht
addieren zu `exercise_sets`). Probelauf (Transaktion mit ROLLBACK) belegt: Zeilenzahl = Laenge
`details[]` fuer alle 21 betroffenen Eintraege (0 Abweichungen), Zeilenzahl = Runden × Uebungen
fuer alle 6 `geplant`-Eintraege (0 Abweichungen), Summe `dauer_sek` je Runde/Slot fuer 3 echte
Eintraege unabhaengig in Python nachgerechnet (`workSecFor` aus `calcZirkelEntryKcal`, 0
Abweichungen), Anti-Join gegen alle `typ='zirkel'`-Eintraege (0 fehlend). SELECT fuer
`fuelofit_ro`.

**`views.kraft_saetze` (037, 23.11.2026)**: Migration `analytics/migrations/017_kraft_saetze.sql`.
Quelle nicht Firestore, sondern die Garmin-FIT-Dateien der Krafttrainings (`strength_training`, ab
01.09.2026) ueber `fit_sync.py` → `raw.garmin_fit_sets` (Befund der Felder: Bericht 036). Eine Zeile
je Satz der Uhr (aktiv/Pause): Dauer, `wdh_uhr` (Auto-Zaehlung der Uhr, kein Ist-Wert),
`uebung_uhr` (1. Kategorie-Schaetzung, deutsch; `unknown` → NULL), `kategorien_uhr` (3
Rohschaetzungen), `avg_hr`/`max_hr` je Satz (Records im Satzfenster). Zirkel-Zuordnung
(`zirkel_id`, `runde`, `slot`, `uebung_plan`, `soll_wdh`, `dauer_app_s`, `zuordnung`) aus
`views.zirkel_uebungen` desselben Tages: nur bei genau einer Kraft-Aktivitaet und genau einem
Zirkel mit `datenbasis='details'`; aktive Saetze der Reihe nach gegen (runde, slot), Anzahl gleich /
ein Slot geteilt / ein Slot ohne Satz; Slot bestaetigt bei |Satzdauer − App-Dauer| ≤ 10 s; bester
Kandidat muss eindeutig sein und ≥ 90 % der Slots bestaetigen; Saetze unbestaetigter Slots → NULL.
Kein Gewicht (Uhr liefert keins), keine Kalorien (stehen in `training_sessions`). Belege: 11-23 21/21
aktive Saetze zugeordnet (Runde 4 Slot 3 von der Uhr geteilt), 11-16 und 11-18 je 19/20 (je ein
Slot > 10 s abweichend → NULL). Keine Aenderung an Firestore oder der App.

**Firestore-Backup-Schedule**: taeglich, 14 Wochen Aufbewahrung, angelegt 2026-11-05
(`gcloud firestore backups schedules create --database='(default)' --recurrence=daily
--retention=14w`). Sicherheitsnetz fuer Firestore selbst, unabhaengig von der Analyse-DB (die
hat kein eigenes Backup, ist aus Firestore ableitbar, s. `analytics/README.md`).

---

## 9. Firestore-Wachstum/TTL (Aufgabe 016 Teil B, 16.11.2026)

Beleg (Count-Abfragen per Firestore-REST-API, `runAggregationQuery`): `ciqSteps/{date}/samples`
3953 Dokumente über 16 Tage (2026-11-01 – 2026-11-16, Ø 247/Tag; `collectionGroup('samples')`-
Count ohne Pfadeinschränkung ergibt exakt denselben Wert 3953 - keine weitere Collection namens
`samples` im Projekt). `oura_oauth_state` zum Zeitpunkt der Prüfung 0 Dokumente (wird bei
erfolgreichem OAuth-Abschluss in `ouraCallback` sofort gelöscht; das additive Feld unten schützt
vor liegenbleibenden States bei abgebrochenem Flow). Grep über `index.html`, `~/functions`
(`index.js`, `vps/`) und `analytics/` (inkl. `sync.py`, `schema.sql`, Migrationen): einzige
Fundstelle einer `samples`-Collection ist der Schreibzugriff in `ingestCiqSteps`
(`dayRef.collection('samples').add(...)`), kein Lesezugriff irgendwo.

Additive Felder (ab Deploy 16.11.2026, nur neu geschriebene Dokumente, Altbestand ohne
`expireAt` wird von der TTL-Richtlinie nicht erfasst):
- `ciqSteps/{date}/samples.expireAt` (timestamp) = Schreibzeitpunkt + 30 Tage.
  Bestand am 16.11.2026 nachgetragen (016c), 3.955 Dokumente (`expireAt` = `receivedAt` + 30 Tage).
- `oura_oauth_state.expireAt` (timestamp) = Schreibzeitpunkt + 1 Tag. Bestehendes Feld
  `expiresAt` (number, 10 Minuten) bleibt für die Ablauf-Prüfung in `ouraCallback` unverändert.

TTL-Richtlinien (`gcloud firestore fields ttls update expireAt --collection-group=<id>
--enable-ttl`) auf beiden Collection-Groups aktiviert - siehe Bericht 016 für Status/Zeitpunkt.
`ciqSteps/{date}` selbst (Tageswert) bleibt ohne TTL erhalten, nur die Sub-Subcollection
`samples` ist betroffen.

---

## Prüfprotokoll

Vor dem Commit per grep geprüft: kein Treffer für die reale uid (nur `{uid}`), keine E-Mail-Adressen,
keine Token- oder Key-Muster (`sk-ant-`, `AIza`, `ya29.`, `-----BEGIN`). Werte aus `settings/`,
`integrations/` und `oura_tokens` wurden nie übertragen. Andere Collections wurden zwar gelesen, die
Ausgabe enthielt aber nur Feldnamen, Typen und Kategorie-Werte.

**Startzeit (041, 24.11.2026)**: Migration `analytics/migrations/020_startzeit.sql`. `views.training_sessions` bekommt `start_lokal` (Europe/Berlin, timestamp), `ende_lokal`, `startzeit_quelle` (fit / garmin_api / entry_field / NULL); `views.lauf_kilometer` und `views.aktivitaet_runden` bekommen `start_lokal` (aus `raw.garmin_fit_session`). Google-Fit: `entries.timestamp` (UTC) = Start; manual/plan: `timestamp` = Speicherzeit (plan = Ende) → keine Startzeit. `entries.garminTime` war bis 31.10.2025 UTC-Uhrzeit.

**Notiz + Sensor-Flags (042, 24.11.2026)**: Migration `analytics/migrations/021_aktivitaet_notiz_sensoren.sql`. Neu `raw.activity_notes` (aus `activityNotes`), `raw.garmin_fit_session.rd_source` (Laufdynamik-Quelle aus FIT `device_info`, nur Läufe: `pod` = ANT+-Gerät Typ 30/`running_dynamics_pod`, `brustgurt` = Garmin-HF-Gurt ohne Pod, `keine` – die Uhr schreibt dann trotzdem geschätzte Werte; gesetzt von `fit_sync.py`, Altbestand per `backfill_rd_source_042.py`), View `views.aktivitaet_sensoren`. An `training_sessions`, `lauf_kilometer`, `aktivitaet_runden`, `aktivitaet_verlauf` angehängt: `hf_quelle` (brustgurt/handgelenk aus `hr_source`), `laufdynamik_quelle`, `hf_verwertbar` (false bei Notiz „ohne Brustgurt“ oder Lauf mit Handgelenk-HF), `laufdynamik_verwertbar` (false bei Notiz „ohne Pod“ oder Lauf ohne Pod/Garmin-Gurt; NULL bei Nicht-Läufen), `notiz`. Google-Fit-Zeilen in `training_sessions` über die FIT-Session gleichen Tags mit Start ≤ 60 s.

**Wetter je Aktivität (044, 24.11.2026)**: Migration `analytics/migrations/022_aktivitaet_wetter.sql`. Neu `raw.aktivitaet_wetter` (eine Zeile je Outdoor-FIT-Session mit Start-GPS ab 05.2024; `quelle` brightsky_dwd = DWD-Stationsmessung über Bright Sky, Station ≤ 30 km, `station_id`/`station_dist_km` der Temperaturstation, `fallback_felder` = Felder aus Nachbarstationen; open_meteo = Modell/Reanalyse als Rückfall, z. B. Ausland; keine = beide ohne Daten). Nur auf 0,1° gerundete Startkoordinaten werden gesendet und nur in raw gespeichert (`lat_r`/`lon_r`); Laufband/indoor ohne Zeile. Werte: `*_start` interpoliert zum Start, `*_mittel` zeitgewichtet Start..Ende, Niederschlag anteilig, Böen = Stundenmaximum; gefühlt berechnet (BoM-Apparent-Temperature ohne Strahlung). Geschrieben von `wetter_sync.py` (VPS, nach jedem Garmin-Sync). An `training_sessions` und `lauf_kilometer` angehängt: `temp_c_start`, `temp_c_mittel`, `gefuehlt_c_mittel`, `luftfeuchte_pct_mittel`, `taupunkt_c_mittel`, `wind_kmh_mittel`, `boeen_kmh_max`, `niederschlag_mm`, `bewoelkung_pct_mittel`, `wetter_quelle` – Wetterdienst-Werte, kein Uhr-Sensor.

**Lauf-Zusatzwerte aus dem FIT-Archiv (046, 25.11.2026)**: Migration `analytics/migrations/024_lauf_details.sql`. Nur Läufe (`fit_sport` running, ab 05.2024), geschrieben von `fit_sync.py` (neue Läufe) bzw. einmalig `backfill_lauf_extras_046.py` aus `fit_archive` (kein Download). Neu in `raw.garmin_fit_session`: `uhr_temp_c_start/_mittel/_min/_max`, `uhr_luftfeuchte_pct_mittel`, `uhr_wetter_werte` (Handy-Wetter msg 288), `vo2max_vorher/_nachher` (msg 79 f17 / msg 140 f27, ×3,5/65536, 0 → NULL), `trainingslast` (session f168/65536), `erholungszeit_min` (msg 140 f9), `trainingsnutzen_code` (session f188), `leistungszustand_ende` (msg 140 f17), `gap_speed_ms` (session f211/1000), `zeit_laufen/gehen/stehen_sek` (msg 312 split_type 17/18/22, Timer-Zeit), `hf_handgelenk_avg`/`hf_gurt_avg`/`hf_diff_avg` (record f136/f144), `extras_version`/`extras_parsed_at`; `raw.garmin_fit_laps.gap_speed_ms` (lap f161). Neue Tabellen `raw.garmin_fit_zeit_in_zone` (msg 216, Session ref_mesg 18 und Laps 19; HF-Bins 0..6 + Grenzen, Leistungs-Bins nur raw) und `raw.garmin_fit_record_extras` (je Record `hf_handgelenk`, `hf_gurt`, `leistungszustand`). Neue View `views.lauf_details` (eine Zeile je Lauf, inkl. 042-Flags und 044-Wetter); angehängt an `training_sessions` (20 Spalten, nur Läufe), `aktivitaet_runden` (Zonen je Runde, `gap_pace_min_km`), `aktivitaet_verlauf` (`hf_handgelenk_avg`, `leistungszustand` je 10-s-Bucket). Feldquellen und Konfidenz (SDK/inferred/community) im Kopf der Migration und in `views_info.json`.

**Rezepte in Zutaten zerlegt (045, 25.11.2026)**: Migration `analytics/migrations/023_food_log_zutaten.sql`. Neu `views.food_log_zutaten`: Spalten wie `views.food_log_entries` plus `herkunft` ('direkt' | 'rezept_expandiert' = vorhandene `_fromRecipe`-Zeile | 'rezept_zerlegt' | 'rezept_nicht_zerlegbar'), `rezept`, `skalierung` (Portionsfaktor: Portionen / `recipes.portions` bzw. Gramm / `recipes.totalWeight`, Alt-Einträge kcal-Verhältnis), `abweichung_pct` (ungeskalierte Zutatensumme vs. geloggte kcal; > 5 % = Rezept/Lebensmittel nach dem Loggen geändert). Zutat = `foods` je 100 g × `ingredients.amount`/100 × Faktor, dann auf die geloggten Block-kcal skaliert (Makros je Makro eigenes Verhältnis); Kategorie = Kategorie der Zutat (sonst 'unbekannt'). Zutaten ohne Lebensmittel in `foods` (z. B. Alt-IDs `fooddb_*`) und Rundungsreste → Rest-Zeile 'rezept_nicht_zerlegbar' (Kategorie 'gerichte'), Block ohne Rezept → ganze Zeile. Tagessummen = `views.daily_nutrition`. Keine Firestore-Änderung; Alkohol-Regel zählt Rezeptzutaten nie.

**Garmin-Waage (047, 25.11.2026)**: Firestore `entries/log_YYYYMMDD` (tageslog) neu `weightGarmin` (kg, letzte Wiegung des Tages, 2 Nachkommastellen), `weightGarminTs` (lokal, ISO mit Offset), `weighInsGarmin` (Anzahl Wiegungen am Tag), `bodyFatPct`, `bodyWaterPct` (%), `muscleMassKg`, `boneMassKg` (kg), `bmiGarmin`, `weightSource` = 'garmin_scale'. Schreibweg: VPS `sync_official.py` (je Lauf letzte 28 Tage, einmalig `--weight-backfill` 364 Tage) → Cloud Function `ingestGarmin` (neues Top-Level-Feld `weights`, idempotent, nur geänderte Tage werden geschrieben). `weight` (Handeintrag) bleibt unangetastet; die App (`saveDayLog`) schreibt seit 047 mit merge, damit die Waagen-Felder erhalten bleiben. Migration `analytics/migrations/025_koerpergewicht_waage.sql`: `views.body_weight` + `weight_garmin_kg`, `weight_manual_kg`, `weight_used_kg` (Waage vor Hand), `quelle`; `weight_kg` = `weight_used_kg` (vorher nur Handeintrag, Altwert in `weight_manual_kg`); Zeile je Tag mit Waage oder Handeintrag. Neu `views.koerperzusammensetzung` (day, uhrzeit, gewicht_kg, koerperfett_pct, muskelmasse_kg, knochenmasse_kg, koerperwasser_pct, bmi, wiegungen) – Waagen-Schätzung (BIA), nur für Trends.

**Garmin-Waage Löschabgleich (050, 25.11.2026)**: In Garmin gelöschte Wiegungen werden beim nächsten Sync (≤ 15 min) entfernt. `sync_official.py` sendet bei HTTP 200 + gültiger Liste `weightsReconcile {start,end}` (= abgefragtes Fenster, 28 Tage bzw. 364 beim Backfill) zusammen mit `weights`; `ingestGarmin` entfernt die neun Waagenfelder (`weightGarmin`, `weightGarminTs`, `weighInsGarmin`, `bodyFatPct`, `muscleMassKg`, `boneMassKg`, `bodyWaterPct`, `bmiGarmin`, `weightSource`) von Tagen im Fenster, die Firestore hat, Garmin aber nicht liefert. Nie `weight`, nie das Dokument. Ist nur die letzte Wiegung eines Tages gelöscht, aber eine bleibt, aktualisiert der normale `weights`-Pfad auf die verbleibende letzte. Schutz: 0 Wiegungen im ganzen Fenster bei ≥ 3 in Firestore → nichts (Status `skipped_glitch_guard`); > 5 Löschungen je Lauf → nichts (`skipped_too_many`). Antwort `weightsReconcile {status, checked, deleted[]}`. Die 048-Plausibilität wird beim Lesen berechnet, es gibt dort keine gespeicherten Felder.

**ingestGarmin ohne Read-after-Write (066/K9, 09.12.2026)**: keine Änderung an Pfaden/Feldern. `garminActivities`: ein `getAll` vorab, inhaltsgleiche Dokumente (exakter Feldvergleich ohne `updatedAt`, inkl. Feldmenge) werden nicht geschrieben – `updatedAt` bleibt dann auf dem letzten echten Änderungszeitpunkt (vorher: bei jedem 15-min-Lauf neu). `garminDaily` + `integrations/garminStatus` in einem Batch (immer geschrieben, `fetchedAt` ändert sich je Lauf). Waage: Reconcile-Fenster einmal gelesen und für Schreiben + Löschabgleich geteilt. `runAnalysis`: kein Nachlesen. Echo an den Sync = berechneter Endstand, `updatedAt` im Echo = Commit-`writeTime` (Näherung, real ~13 ms nach dem gespeicherten serverTimestamp; kein Leser prüft es); Aktivitäts-Echo zusätzlich `status` (`created`/`updated`/`unchanged`).

**Plausibilitätsfilter Waage (048, 25.11.2026)**: keine Firestore-Änderung; Regel beim Lesen (App `weightPlausibility`, `docs/kalorien.md` 1a). Migration `analytics/migrations/026_gewicht_plausibilitaet.sql` (rekursive View): `views.body_weight` + `weight_garmin_plausibel` (bool, NULL bei Tagen nur mit Handeintrag), `quelle` 'waage_verworfen' an Tagen mit verworfener Wiegung, `weight_used_kg`/`weight_kg` = Handeintrag des Tages bzw. zuletzt genutztes Gewicht davor; `weight_garmin_kg` zeigt den verworfenen Wert weiter. `views.koerperzusammensetzung` + `plausibel`.

**Lauf-Zusatzwerte 8–10 (049, 25.11.2026)**: Migration `analytics/migrations/027_lauf_extras_8_10.sql`, `fit_sync.py` `EXTRAS_VERSION` 2 (Altbestand per `backfill_lauf_extras_046.py`, kein Download). Neu in `raw.garmin_fit_session`: `atemfrequenz_avg/_max/_min` (session f169/170/180 /100, nur mit Brustgurt), `bodenkontakt_pct` (f90, nur mit Pod), `ausdauer_start/_ende/_min_pct` (f205–207, inferred), `schweissverlust_ml` (f178, inferred), `gefuehl_roh` (f192 workout_feel 0–100), `rpe_roh` (f193 workout_rpe 10–100, RPE = /10), `workout_schritte`, `ziel_speed_low/_high_ms` (workout_step, nur wenn alle Haupt-Schritte dasselbe Fenster haben). `raw.garmin_fit_laps`: `atemfrequenz_avg/_max` (lap f136/137), `schrittlaenge_m` (f120), `bodenkontakt_pct` (f78), `wkt_step_index` (f71), `ziel_speed_low/_high_ms`, `ziel_intensitaet`. `raw.garmin_fit_record_extras.atemfrequenz` (record f108). Angehängt an `views.lauf_details` (u. a. `atemfrequenz_avg/max`, `leistung_avg/np`, `schrittlaenge_m_avg`, `vert_oszillation_cm`, `vert_verhaeltnis_pct`, `bodenkontakt_pct`, `ausdauer_start/ende_pct`, `schweissverlust_ml`, `gefuehl`, `rpe`, `ziel_pace_min/max`), `views.aktivitaet_runden` (Atemfrequenz, Schrittlänge, Bodenkontakt %, Zieltempo + Intensität je Runde), `views.aktivitaet_verlauf` (`atemfrequenz_avg` je 10-s-Bucket).

**Trinkmenge je Tag (058, 01.12.2026)**: keine Firestore-Änderung, App unverändert. Migration `analytics/migrations/029_fluessigkeit_tage.sql`: neu `views.fluessigkeit_tage` (`day`, `getraenke_ml`, `alkohol_getraenke_ml`, `gesamt_ml`, `eintraege`, `nicht_umrechenbar`, `gewicht_kg`, `ziel_basis_ml`, `schweiss_ml`, `ziel_ml`, `differenz_ml`). Quelle `food_log_zutaten`; Getränk = Kategorie `getraenke` ohne `alkohol` ja/kochen (inkl. Rezeptzutaten), Alkohol nach Regel `alkohol_tage`; g = ml, Portionen über `foods.servings` (genau eine Portion mit `grams`), sonst `nicht_umrechenbar` (Stand 01.12.2026: 0; alle Getränke-Logs in g). **Wie bei FDDB zählen nur Getränke, kein Wasser aus Essen**; nicht Geloggtes fehlt. Ziel (nur Anzeige, Faustregel, kein medizinischer Zielwert): 35 ml/kg (einzige Stelle: CTE `konst` in der View) × `body_weight.weight_used_kg` (letzter Wert ≤ Tag; vor 09.12.2025 NULL) + `lauf_details.schweissverlust_ml` des Tages (Garmin-Schätzung, nur Läufe). `differenz_ml` = `getraenke_ml` − `ziel_ml` (Alkohol zählt nicht gegen das Ziel). Grenze: maßgeblich ist die Katalog-Kategorie, einzelne falsch als `getraenke` eingeordnete Lebensmittel zählen mit.

**Wasser aus Essen, geschätzt (059, 01.12.2026)**: keine Firestore-Änderung, App unverändert. Migration `analytics/migrations/030_fluessigkeit_essen.sql` hängt an `views.fluessigkeit_tage` an: `essen_wasser_ml_geschaetzt`, `gesamt_inkl_essen_ml` (= `getraenke_ml` + Schätzung, ohne Alkohol). **Schätzung aus Makros, überschätzt um Ballaststoffe; nicht mit dem Ziel vergleichen** (`ziel_ml`/`differenz_ml` weiter nur Getränke; die Spalten aus 058 enthalten weiter kein Wasser aus Essen). Je 100 g: 100 − Protein − KH − Fett − Ballaststoffe (nicht in den Daten, 0) − 1 g Asche, begrenzt 0–100; Quelle `food_log_zutaten` ohne Kategorie `getraenke` und ohne Alkohol-Zeilen. Rest-Zeilen von Rezept-Blöcken ohne Gramm und nicht umrechenbare Portionen fehlen. Ein gemessener Wasserwert (z. B. BLS) wird später in CTE `w`, Spalte `wasser_g100_quelle`, eingesetzt (hat Vorrang).

**Übungsgewicht kg (060, 03.12.2026)**: neues optionales Feld `gewichtKg` (Zahl > 0, kg, Dezimalstellen erlaubt, z. B. 12.5), additiv – keine Migration alter Dokumente; leer = Feld fehlt (nie `null`/0). Stellen: `entries` Einzeleintrag (Loggen-Formular, Plan-Abhaken Kraft; Abhaken mit Planwert vorbelegt), `trainingplans/{Montag}` Kraft-Einheiten (Zielgewicht) und Zirkel-`uebungen[]` (Zielgewicht), `intervalTemplates.uebungen[]`, Zirkel-Einträge `entries.uebungen[]` (Kopie des Planwerts) und `details[]` (verwendetes Gewicht = Planwert; Live-Timer zeigt es, ohne Eingabe). Workout-Builder kann `gewichtKg` liefern. Fließt in keine Kalorien-/Zielformel. Migration `analytics/migrations/031_uebung_gewicht_kg.sql`: `views.exercise_sets.gewicht_kg`, `views.zirkel_uebungen.gewicht_kg` (aus `details[]`) und `gewicht_kg_soll` (aus `uebungen[]`).

**Lauf-Effizienz-Trend (067, 09.12.2026)**: keine Firestore-Änderung, App unverändert. Migration `analytics/migrations/032_lauf_effizienz.sql`: neu `views.lauf_effizienz` (je Lauf mit `hf_verwertbar`, ohne Laufband: `strecke_id`, `distanz_km`, `pace_min_km`/`pace_sek_km`, `hf_avg`, `hf_avg_ab_km2`, `effizienz` (= runAnalysis.effizienz aus 063), `effizienz_ab_km2`, `temp_c_mittel`, `taupunkt_c_mittel`, `wetter_quelle`, `hm_auf`, `drift_pct`, `hf_quelle`) und `views.lauf_effizienz_trend` (Strecken mit ≥ 5 Läufen; `effizienz_bereinigt` = `effizienz` − Steigung × (`temp_c_mittel` − 15 °C), Steigung aus linearer Regression je Strecke ab n ≥ 10, sonst global, sonst keine Bereinigung; gleitender Median der letzten 5 Läufe; Modellspalten `modell`, `modell_n`, `steigung_pro_grad`, `modell_r2`). Keine GPS-Spalten.

**Grundlagen-Effizienz (067a, 15.12.2026)**: keine Firestore-Änderung, App unverändert. Migration `analytics/migrations/033_lauf_effizienz_grundlage.sql`: neu `views.lauf_effizienz_grundlage` (je Lauf aus `lauf_effizienz`: `km_gewertet`, `km_im_band`, `km_unter_band`, `km_ueber_band`, `im_trend`, `hf_median_band`, `pace_median_band_min_km`, `effizienz_grundlage` = Median der km-Effizienz ab km 2 mit Ø-HF 140–155 bpm, mind. 3 km, `pace_bei_hf150_min_km`, `temp_c_mittel`, `hf_band_min`/`hf_band_max`) und `views.lauf_effizienz_grundlage_trend` (`ebene` 'strecke'/'alle', `reihe`, Temperaturbereinigung wie 067 auf 15 °C, gleitender Median 5, Modellspalten). Keine GPS-Spalten.

**Streckenerkennung nach GPS-Verlauf + Streckennamen (072, 22.12.2026)**: Firestore additiv `users/{uid}/routeNames/{strecke_id}` (App schreibt, Regel wie alle `users/{uid}/*`-Subcollections) und optional `runAnalysis.streckeId`. Migration `analytics/migrations/035_strecken_gps_verlauf.sql`: Läufe (`fit_sport` running) bekommen `strecke_id` über den ganzen GPS-Verlauf (`vps/garmin/strecken_gps.py`: 50-m-Resampling, Überdeckung ≤ 50 m beidseitig ≥ 90 %, gleiche Richtung; Gegenrichtung = eigene ID mit `richtung_umgekehrt_zu`; Referenz = Medoid-Lauf). Neu in raw: `garmin_fit_spur` (resampelte Spur, GPS nur hier), `garmin_fit_strecke_neuzuordnung` (Protokoll alt → neu), `route_names`; Spalten `garmin_fit_strecken.raum/methode/ref_activity_id/richtung_umgekehrt_zu`, `garmin_fit_session.ueberdeckung_pct`. Rad/Wandern/Gehen behalten die 022-Methode (nur gegen `raum='alt'`). Einmalige Neuzuordnung 22.12.2026 (`strecken_neuzuordnung_072.py`; Sicherung `raw.bak072_*`). Neu `views.strecken` (strecke_id, name, erstellt_am, sportraum, methode, richtung_umgekehrt_zu, aktivitaeten, name_geaendert_am); `strecke_name` (+ `strecke_ueberdeckung_pct`) an `lauf_kilometer`, `aktivitaet_runden`, `training_sessions` (dort auch `strecke_id`), `lauf_effizienz` (nur `strecke_name`). Keine Koordinaten in Views.

**Zweiter Plan „Halbmarathon-Vorbereitung“ (073, 23.12.2026)**: Firestore additiv `users/{uid}/plans/{planId}`, ein Dokument je Plan; `trainingplans` („Mein Plan“) bleibt unverändert. Felder: `name`, `rennen`, `start`, `ende`, `renntag`, `renntempo` („4:30“), `aktiv`, `ersetzt` {`typen`, `zirkelTage`} (was „Mein Plan“ im Zeitraum nur in der Anzeige ausblendet), `splitSquatKg` [{`ab`, `kg`}] (letzter Wert mit `ab` ≤ Datum gilt, daher nie rückwirkend), `vorlagen` {Schlüssel: Zirkel wie in `trainingplans`; Übung mit `gewichtAusPlan` bekommt das Gewicht aus `splitSquatKg`}, `wochen` {Montag: `nr`, `phase`, `mo`…`so`: [Einheit]}. Einheit = Plan-Einheit wie bisher (`id`, `typ`, `distanzKm`) plus `art` (lauf/zirkel/rennen), `titel`, `teile` [{`km`, `pace` („L“ locker, „RT“ Renntempo, „MAX“ nach Gefühl oder min/km), `wdh`, `trabKm` (nur zwischen den Wiederholungen)}], `vorgabe` {`paceVon`, `paceBis`, `pace`, `gap`, `pulsMax`, `pulsCirca`}, `vorlage`, optional `ursprungsDatum`; Datum = Montag + Wochentag. `manuell` {Einheit-id: {`entryId` (oder „keine“), `status`} | null} = Zuordnung von Hand. `stand` {Einheit-id: {`status` offen/erledigt/teilweise/ausgelassen, `entryId`, `istKm`}} = Abzug der App-Berechnung (`xpMatchWeek`) nach jedem vollständigen Laden; die Anzeige rechnet immer neu. `entries.planUnitId` kann damit auch auf `plans…[].id` zeigen. `entryId` = `entries.id` bzw. `garmin_{activityId}`. Zusätzlich optional in `runAnalysis`: `gapSekKm` (bergbereinigte Pace, Garmin) und `runden` [{`distM`, `sek`, `paceSekKm`, `gapSekKm`, `hf`}] (Geräte-Runden).

**Plan anpassen + Knie-Check (073a, 23.12.2026)**: `plans` unverändert im Aufbau; die App schreibt jetzt auch `wochen.{Montag}.{Tag}` (nur betroffene Tage, `merge`), `wochen.{Montag}.phase`, `renntempo` und `manuell.{Einheit-id}.status = 'ausgelassen'`. Verschobene/getauschte Einheiten behalten ihre `id`, wandern in den Zieltag und tragen `ursprungsDatum` (Datum laut Ausgangsplan; entfällt, wenn sie zurückkommen). Von Hand ausgelassene Einheiten bekommen keine automatische Zuordnung und fehlen in Makro-Prognose und Tagescheck-Plan; ein Eintrag mit passender `planUnitId` zählt trotzdem. Wochentausch: nur Läufe (ohne Rennwoche), `phase` geht mit, wenn alle Läufe tauschen. `renntempo` wirkt auf alle Vorgaben „RT“, feste Paces bleiben. Neu `users/{uid}/kneeChecks/{yyyy-mm-dd}` {`date`, `antwort` wie_immer/schlechter/deutlich_schlechter, `notiz`, `updatedAt`}; kein Dokument = keine Antwort. Analyse: Migration `analytics/migrations/036_trainingsplan_knie_check.sql` (`raw.plans`, `raw.knee_checks`, `views.trainingsplan`, `views.knie_check`), `exportAnalytics` + `sync.py` um `plans` und `kneeChecks` erweitert. Keine Koordinaten.
