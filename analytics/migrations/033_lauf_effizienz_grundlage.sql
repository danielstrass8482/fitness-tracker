-- Migration 033: Grundlagen-Effizienz – Effizienz nur aus km-Splits in festem lockerem Pulsband (Aufgabe 067a).
--
-- views.lauf_effizienz_grundlage: eine Zeile je Lauf aus views.lauf_effizienz (Brustgurt/hf_verwertbar, draussen,
--   kein Laufband). Bewertet werden volle km-Splits aus views.lauf_kilometer ab km 2 (km 1 = Brustgurt-Start-
--   artefakt ausgeschlossen; Rest-km/manuelle Runden ausgeschlossen: ist_rest_km). Ein km liegt "im Band", wenn
--   seine Oe-HF (lauf_kilometer.hf_avg) innerhalb [hf_band_min, hf_band_max] liegt (einzige Stelle: CTE konst).
--   effizienz_km = distanz_m / dauer_sek * 60 / hf_avg (m/min je bpm, wie 063-Definition, nur je km).
--   effizienz_grundlage = Median der effizienz_km der km im Band, nur wenn >= min_km_im_band km im Band,
--   sonst NULL und im_trend = false (Lauf faellt aus dem Trend).
--   pace_bei_hf150_min_km = 1000 / (effizienz_grundlage * bezug_hf): Tempo bei HF 150 unter Annahme Tempo ~ HF
--   (reine Umskalierung der Effizienz, KEIN Fit). Per-Lauf-Regression Tempo ~ HF der km-Splits wurde geprueft
--   und verworfen (Bericht 067a: 18 von 64 Laeufen negative Steigung, Median R^2 0,25).
-- views.lauf_effizienz_grundlage_trend: Laeufe mit im_trend; zwei Ebenen:
--   ebene='strecke' (Strecken mit >= 5 Grundlagen-Laeufen) und ebene='alle' (alle Grundlagen-Laeufe, auch ohne
--   strecke_id; streckenunabhaengig). Temperaturmodell effizienz_grundlage ~ temp_c_mittel wie 032 (regr_slope,
--   Bezug 15 Grad C), neu gefittet auf den gefilterten Daten: ebene 'strecke' je Strecke ab n >= 10, sonst global;
--   ebene 'alle' global; modell='keine' bei n < 10. Gleitender Median der letzten bis zu 5 Laeufe je Reihe.
-- Keine GPS-Spalten. Rest unveraendert. Idempotent. Ausfuehrung auf dem VPS als postgres:
-- psql -1 -v ON_ERROR_STOP=1 -d fuelofit_analytics -f 033_lauf_effizienz_grundlage.sql

CREATE OR REPLACE VIEW views.lauf_effizienz_grundlage AS
WITH konst AS (
  SELECT 140 AS hf_band_min, 155 AS hf_band_max, 3 AS min_km_im_band, 2 AS ab_km, 150 AS bezug_hf
),
km AS (
  SELECT lk.activity_id, lk.km_nr, lk.hf_avg, lk.distanz_m, lk.dauer_sek,
         lk.distanz_m / lk.dauer_sek * 60 / lk.hf_avg AS effizienz_km,
         lk.dauer_sek / lk.distanz_m * 1000 / 60 AS pace_km,
         lk.hf_avg BETWEEN k.hf_band_min AND k.hf_band_max AS im_band,
         lk.hf_avg < k.hf_band_min AS unter_band,
         lk.hf_avg > k.hf_band_max AS ueber_band
  FROM views.lauf_kilometer lk
  JOIN views.lauf_effizienz le ON le.activity_id = lk.activity_id
  CROSS JOIN konst k
  WHERE lk.km_nr >= k.ab_km
    AND NOT lk.ist_rest_km
    AND lk.distanz_m > 0 AND lk.dauer_sek > 0 AND lk.hf_avg > 0
),
a AS (
  SELECT activity_id,
         count(*) AS km_gewertet,
         count(*) FILTER (WHERE im_band) AS km_im_band,
         count(*) FILTER (WHERE unter_band) AS km_unter_band,
         count(*) FILTER (WHERE ueber_band) AS km_ueber_band,
         percentile_cont(0.5) WITHIN GROUP (ORDER BY effizienz_km) FILTER (WHERE im_band) AS eff_med,
         percentile_cont(0.5) WITHIN GROUP (ORDER BY hf_avg) FILTER (WHERE im_band) AS hf_med,
         percentile_cont(0.5) WITHIN GROUP (ORDER BY pace_km) FILTER (WHERE im_band) AS pace_med
  FROM km
  GROUP BY activity_id
)
SELECT
  le.entry_id,
  le.activity_id,
  le.day,
  le.start_lokal,
  le.strecke_id,
  le.distanz_km,
  le.pace_min_km,
  le.hf_avg,
  le.effizienz,
  COALESCE(a.km_gewertet, 0) AS km_gewertet,
  COALESCE(a.km_im_band, 0) AS km_im_band,
  COALESCE(a.km_unter_band, 0) AS km_unter_band,
  COALESCE(a.km_ueber_band, 0) AS km_ueber_band,
  COALESCE(a.km_im_band, 0) >= k.min_km_im_band AS im_trend,
  CASE WHEN a.km_im_band >= k.min_km_im_band THEN round(a.hf_med::numeric, 1) END AS hf_median_band,
  CASE WHEN a.km_im_band >= k.min_km_im_band THEN round(a.pace_med::numeric, 2) END AS pace_median_band_min_km,
  CASE WHEN a.km_im_band >= k.min_km_im_band THEN round(a.eff_med::numeric, 3) END AS effizienz_grundlage,
  CASE WHEN a.km_im_band >= k.min_km_im_band THEN round((1000 / (a.eff_med * k.bezug_hf))::numeric, 2) END
    AS pace_bei_hf150_min_km,
  le.temp_c_mittel,
  le.hm_auf,
  le.hf_quelle,
  k.hf_band_min,
  k.hf_band_max,
  k.min_km_im_band
FROM views.lauf_effizienz le
CROSS JOIN konst k
LEFT JOIN a ON a.activity_id = le.activity_id;

GRANT SELECT ON views.lauf_effizienz_grundlage TO fuelofit_ro;

CREATE OR REPLACE VIEW views.lauf_effizienz_grundlage_trend AS
WITH konst AS (
  SELECT 15.0::numeric AS bezug_temp_c, 5 AS min_laeufe_reihe, 10 AS min_n_modell, 5 AS median_fenster
),
g AS (
  SELECT * FROM views.lauf_effizienz_grundlage WHERE im_trend
),
m_strecke AS (
  SELECT strecke_id,
         regr_count(effizienz_grundlage, temp_c_mittel) AS n,
         regr_slope(effizienz_grundlage, temp_c_mittel)::numeric AS steigung,
         regr_r2(effizienz_grundlage, temp_c_mittel)::numeric AS r2
  FROM g WHERE strecke_id IS NOT NULL GROUP BY strecke_id
),
m_global AS (
  SELECT regr_count(effizienz_grundlage, temp_c_mittel) AS n,
         regr_slope(effizienz_grundlage, temp_c_mittel)::numeric AS steigung,
         regr_r2(effizienz_grundlage, temp_c_mittel)::numeric AS r2
  FROM g
),
s AS (
  SELECT 'strecke'::text AS ebene, 'strecke_' || g.strecke_id AS reihe, g.*,
         count(*) OVER (PARTITION BY g.strecke_id) AS laeufe_reihe
  FROM g WHERE g.strecke_id IS NOT NULL
  UNION ALL
  SELECT 'alle'::text AS ebene, 'alle' AS reihe, g.*, count(*) OVER () AS laeufe_reihe
  FROM g
),
t AS (
  SELECT s.*,
         CASE WHEN s.ebene = 'strecke' AND ms.n >= k.min_n_modell THEN 'strecke'
              WHEN mg.n >= k.min_n_modell THEN 'global'
              ELSE 'keine' END AS modell,
         CASE WHEN s.ebene = 'strecke' AND ms.n >= k.min_n_modell THEN ms.n ELSE mg.n END AS modell_n,
         CASE WHEN s.ebene = 'strecke' AND ms.n >= k.min_n_modell THEN ms.steigung
              WHEN mg.n >= k.min_n_modell THEN mg.steigung END AS steigung,
         CASE WHEN s.ebene = 'strecke' AND ms.n >= k.min_n_modell THEN ms.r2
              WHEN mg.n >= k.min_n_modell THEN mg.r2 END AS r2,
         k.bezug_temp_c, k.median_fenster
  FROM s
  CROSS JOIN konst k
  CROSS JOIN m_global mg
  LEFT JOIN m_strecke ms ON ms.strecke_id = s.strecke_id
  WHERE s.laeufe_reihe >= k.min_laeufe_reihe
),
b AS (
  SELECT t.*,
         CASE WHEN t.modell <> 'keine' AND t.temp_c_mittel IS NOT NULL
              THEN round(t.effizienz_grundlage - t.steigung * (t.temp_c_mittel - t.bezug_temp_c), 3) END
           AS effizienz_grundlage_bereinigt
  FROM t
)
SELECT
  b.ebene,
  b.reihe,
  b.entry_id,
  b.activity_id,
  b.day,
  b.strecke_id,
  b.laeufe_reihe,
  row_number() OVER (PARTITION BY b.reihe ORDER BY b.start_lokal) AS lauf_nr,
  b.distanz_km,
  b.km_im_band,
  b.hf_median_band,
  b.pace_median_band_min_km,
  b.temp_c_mittel,
  b.effizienz_grundlage,
  b.effizienz_grundlage_bereinigt,
  b.pace_bei_hf150_min_km,
  med.anzahl_median,
  med.effizienz_grundlage_median5,
  med.effizienz_grundlage_bereinigt_median5,
  b.modell,
  b.modell_n,
  round(b.steigung, 5) AS steigung_pro_grad,
  round(b.r2, 3) AS modell_r2,
  b.bezug_temp_c,
  b.effizienz AS effizienz_session,
  b.hf_band_min,
  b.hf_band_max
FROM b
CROSS JOIN LATERAL (
  SELECT count(*) AS anzahl_median,
         round(percentile_cont(0.5) WITHIN GROUP (ORDER BY x.effizienz_grundlage)::numeric, 3)
           AS effizienz_grundlage_median5,
         round(percentile_cont(0.5) WITHIN GROUP (ORDER BY x.effizienz_grundlage_bereinigt)::numeric, 3)
           AS effizienz_grundlage_bereinigt_median5
  FROM (
    SELECT b2.effizienz_grundlage, b2.effizienz_grundlage_bereinigt
    FROM b b2
    WHERE b2.reihe = b.reihe AND b2.start_lokal <= b.start_lokal
    ORDER BY b2.start_lokal DESC
    LIMIT b.median_fenster
  ) x
) med;

GRANT SELECT ON views.lauf_effizienz_grundlage_trend TO fuelofit_ro;
