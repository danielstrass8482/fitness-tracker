-- Migration 032: Lauf-Effizienz je Lauf + Trend je Strecke, temperaturbereinigt (Aufgabe 067).
--
-- views.lauf_effizienz: eine Zeile je Lauf mit verwertbarer HF (views.aktivitaet_sensoren.hf_verwertbar =
--   Brustgurt, nicht per Notiz "ohne Brustgurt"), nur draussen (fit_sub_sport nicht treadmill/indoor_running).
--   effizienz       = Definition 063 run_analysis._eff (Berichte 007a/007a2): total_distance_m / total_timer_time_sec
--                     * 60 / avg_heart_rate (Session), 3 Nachkommastellen -> identisch zu runAnalysis.effizienz.
--   effizienz_ab_km2 = Variante ohne km 1 (Brustgurt-Startartefakt): Records mit distance_m >= 1000,
--                     (Distanz letzter - erster Record) / Anzahl Records (1 s je Record, wie 063 _half) * 60
--                     / Oe-HF dieser Records. hf_avg_ab_km2 = Oe-HF dieser Records.
--   drift_pct       = 063 compute_drift: Records ab 1000 m (>= 120), zwei gleich lange Haelften (n = Anzahl/2),
--                     EF je Haelfte, (EF1 - EF2) / EF1 * 100, 1 Nachkommastelle.
--   Wetter aus raw.aktivitaet_wetter (044; Wetterdienst-Werte, nicht Uhr-Sensor). Keine GPS-Spalten.
-- views.lauf_effizienz_trend: Laeufe aus lauf_effizienz auf Strecken (strecke_id) mit >= 5 Laeufen.
--   Temperaturmodell effizienz ~ temp_c_mittel (lineare Regression, regr_slope/regr_r2, live aus den Daten):
--   je Strecke, wenn die Strecke >= 10 Laeufe mit Temperatur hat; sonst global (alle Laeufe der View mit
--   Temperatur, alle Strecken); keine Bereinigung, wenn das gewaehlte Modell n < 10 hat (modell = 'keine').
--   Taupunkt als zweite Variable geprueft (Bericht 067): verbessert das korrigierte R^2 nicht -> nicht im Modell.
--   effizienz_bereinigt = effizienz - steigung * (temp_c_mittel - 15) (Bezug 15 Grad C).
--   Gleitender Median = Median der letzten bis zu 5 Laeufe derselben Strecke bis einschliesslich dieses Laufs
--   (anzahl_median gibt an, wie viele es waren).
-- Rest unveraendert. Idempotent. Ausfuehrung auf dem VPS als postgres:
-- psql -1 -v ON_ERROR_STOP=1 -d fuelofit_analytics -f 032_lauf_effizienz.sql

CREATE OR REPLACE VIEW views.lauf_effizienz AS
WITH l AS (
  SELECT s.activity_id, s.day, s.start_time, s.strecke_id, s.total_distance_m, s.total_timer_time_sec,
         s.avg_heart_rate, s.total_ascent_m, sx.hf_quelle
  FROM raw.garmin_fit_session s
  JOIN views.aktivitaet_sensoren sx ON sx.activity_id = s.activity_id
  WHERE s.fit_sport = 'running'
    AND sx.hf_verwertbar
    AND s.avg_heart_rate IS NOT NULL
    AND COALESCE(s.fit_sub_sport, '') NOT IN ('treadmill', 'indoor_running')
    AND s.total_distance_m > 0 AND s.total_timer_time_sec > 0
),
rec AS (
  SELECT r.activity_id, r.distance_m, r.heart_rate,
         row_number() OVER (PARTITION BY r.activity_id ORDER BY r.elapsed_sec) AS i,
         count(*) OVER (PARTITION BY r.activity_id) AS n
  FROM raw.garmin_fit_records r
  JOIN l ON l.activity_id = r.activity_id
  WHERE r.distance_m IS NOT NULL AND r.distance_m >= 1000
),
km2 AS (
  SELECT activity_id,
         max(n) AS n,
         max(distance_m) FILTER (WHERE i = n) - max(distance_m) FILTER (WHERE i = 1) AS dist,
         avg(heart_rate) AS hf,
         -- Haelften wie 063 compute_drift: recs[:n/2], recs[n/2:2*(n/2)]
         max(distance_m) FILTER (WHERE i = n / 2) - max(distance_m) FILTER (WHERE i = 1) AS d1,
         max(distance_m) FILTER (WHERE i = 2 * (n / 2)) - max(distance_m) FILTER (WHERE i = n / 2 + 1) AS d2,
         avg(heart_rate) FILTER (WHERE i <= n / 2) AS hf1,
         avg(heart_rate) FILTER (WHERE i > n / 2 AND i <= 2 * (n / 2)) AS hf2
  FROM rec
  GROUP BY activity_id
),
ef AS (
  SELECT k.*,
         CASE WHEN n >= 120 AND n / 2 >= 2 AND d1 > 0 AND hf1 > 0 THEN d1 / (n / 2) * 60 / hf1 END AS ef1,
         CASE WHEN n >= 120 AND n / 2 >= 2 AND d2 > 0 AND hf2 > 0 THEN d2 / (n / 2) * 60 / hf2 END AS ef2
  FROM km2 k
)
SELECT
  'garmin_' || l.activity_id AS entry_id,
  l.activity_id,
  l.day,
  l.start_time AT TIME ZONE 'Europe/Berlin' AS start_lokal,
  l.strecke_id,
  round(l.total_distance_m / 1000, 2) AS distanz_km,
  round(l.total_timer_time_sec / l.total_distance_m * 1000 / 60, 2) AS pace_min_km,
  round(l.total_timer_time_sec / l.total_distance_m * 1000, 1) AS pace_sek_km,
  l.avg_heart_rate AS hf_avg,
  round(ef.hf, 1) AS hf_avg_ab_km2,
  round(l.total_distance_m / l.total_timer_time_sec * 60 / l.avg_heart_rate, 3) AS effizienz,
  CASE WHEN ef.n > 0 AND ef.dist > 0 AND ef.hf > 0 THEN round(ef.dist / ef.n * 60 / ef.hf, 3) END AS effizienz_ab_km2,
  w.temp_c_mittel,
  w.taupunkt_c_mittel,
  CASE WHEN w.quelle IN ('brightsky_dwd', 'open_meteo') THEN w.quelle END AS wetter_quelle,
  l.total_ascent_m AS hm_auf,
  CASE WHEN ef.ef1 > 0 AND ef.ef2 > 0 THEN round((ef.ef1 - ef.ef2) / ef.ef1 * 100, 1) END AS drift_pct,
  l.hf_quelle
FROM l
LEFT JOIN ef ON ef.activity_id = l.activity_id
LEFT JOIN raw.aktivitaet_wetter w ON w.activity_id = l.activity_id;

GRANT SELECT ON views.lauf_effizienz TO fuelofit_ro;

CREATE OR REPLACE VIEW views.lauf_effizienz_trend AS
WITH konst AS (
  SELECT 15.0::numeric AS bezug_temp_c, 5 AS min_laeufe_strecke, 10 AS min_n_modell, 5 AS median_fenster
),
e AS (
  SELECT le.*, count(*) OVER (PARTITION BY le.strecke_id) AS laeufe_strecke
  FROM views.lauf_effizienz le
  WHERE le.strecke_id IS NOT NULL
),
m_strecke AS (
  SELECT strecke_id,
         regr_count(effizienz, temp_c_mittel) AS n,
         regr_slope(effizienz, temp_c_mittel)::numeric AS steigung,
         regr_intercept(effizienz, temp_c_mittel)::numeric AS achse,
         regr_r2(effizienz, temp_c_mittel)::numeric AS r2
  FROM e GROUP BY strecke_id
),
m_global AS (
  SELECT regr_count(effizienz, temp_c_mittel) AS n,
         regr_slope(effizienz, temp_c_mittel)::numeric AS steigung,
         regr_intercept(effizienz, temp_c_mittel)::numeric AS achse,
         regr_r2(effizienz, temp_c_mittel)::numeric AS r2
  FROM views.lauf_effizienz
),
t AS (
  SELECT e.*,
         CASE WHEN ms.n >= k.min_n_modell THEN 'strecke'
              WHEN mg.n >= k.min_n_modell THEN 'global'
              ELSE 'keine' END AS modell,
         CASE WHEN ms.n >= k.min_n_modell THEN ms.n ELSE mg.n END AS modell_n,
         CASE WHEN ms.n >= k.min_n_modell THEN ms.steigung
              WHEN mg.n >= k.min_n_modell THEN mg.steigung END AS steigung,
         CASE WHEN ms.n >= k.min_n_modell THEN ms.r2
              WHEN mg.n >= k.min_n_modell THEN mg.r2 END AS r2,
         k.bezug_temp_c, k.median_fenster
  FROM e
  CROSS JOIN konst k
  CROSS JOIN m_global mg
  LEFT JOIN m_strecke ms ON ms.strecke_id = e.strecke_id
  WHERE e.laeufe_strecke >= k.min_laeufe_strecke
),
b AS (
  SELECT t.*,
         CASE WHEN t.modell <> 'keine' AND t.temp_c_mittel IS NOT NULL
              THEN round(t.effizienz - t.steigung * (t.temp_c_mittel - t.bezug_temp_c), 3) END AS effizienz_bereinigt
  FROM t
)
SELECT
  b.entry_id,
  b.activity_id,
  b.day,
  b.strecke_id,
  b.laeufe_strecke,
  row_number() OVER (PARTITION BY b.strecke_id ORDER BY b.start_lokal) AS lauf_nr,
  b.distanz_km,
  b.pace_min_km,
  b.hf_avg,
  b.temp_c_mittel,
  b.effizienz,
  b.effizienz_bereinigt,
  med.anzahl_median,
  med.effizienz_median5,
  med.effizienz_bereinigt_median5,
  b.modell,
  b.modell_n,
  round(b.steigung, 5) AS steigung_pro_grad,
  round(b.r2, 3) AS modell_r2,
  b.bezug_temp_c,
  b.effizienz_ab_km2,
  b.drift_pct
FROM b
CROSS JOIN LATERAL (
  SELECT count(*) AS anzahl_median,
         round(percentile_cont(0.5) WITHIN GROUP (ORDER BY x.effizienz)::numeric, 3) AS effizienz_median5,
         round(percentile_cont(0.5) WITHIN GROUP (ORDER BY x.effizienz_bereinigt)::numeric, 3) AS effizienz_bereinigt_median5
  FROM (
    SELECT b2.effizienz, b2.effizienz_bereinigt
    FROM b b2
    WHERE b2.strecke_id = b.strecke_id AND b2.start_lokal <= b.start_lokal
    ORDER BY b2.start_lokal DESC
    LIMIT b.median_fenster
  ) x
) med;

GRANT SELECT ON views.lauf_effizienz_trend TO fuelofit_ro;
