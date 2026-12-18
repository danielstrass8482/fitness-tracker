-- Migration 034: views.sleep_recovery um sleep_source erweitern (Aufgabe 071, 18.12.2026).
--
-- oura_daily.sleepSource (seit 071, syncOuraForUser/oura-sleep.js in fuelofit-functions):
--   'long_sleep'     = Nachtwerte aus Ouras Hauptschlafperiode (type long_sleep, wie bisher)
--   'fallback_sleep' = sehr kurze Nacht ohne long_sleep: Werte aus der laengsten Session type "sleep",
--                      die am Tag zwischen 00:00 und 12:00 endet, nur bei vorhandenem Tages-Score.
-- Altbestand vor 071 ohne sleepSource, aber mit sleepDurationSec, stammt ausschliesslich aus long_sleep
-- -> sleep_source = 'long_sleep'. Ohne Nachtwerte NULL.
--
-- CREATE OR REPLACE VIEW haengt die neue Spalte ans Ende (bestehende Reihenfolge unveraendert).
-- Idempotent. Ausfuehrung auf dem VPS als postgres:
-- psql -1 -v ON_ERROR_STOP=1 -d fuelofit_analytics -f 034_sleep_source.sql

CREATE OR REPLACE VIEW views.sleep_recovery AS
SELECT
  day,
  (data->>'sleepDurationSec')::numeric AS sleep_duration_sec,
  (data->>'deepSleepSec')::numeric AS deep_sleep_sec,
  (data->>'hrvAvg')::numeric AS hrv_avg,
  (data->>'restingHr')::numeric AS resting_hr,
  (data->>'sleepScore')::numeric AS sleep_score,
  (data->>'readinessScore')::numeric AS readiness_score,
  (data->>'tempDeviation')::numeric AS temp_deviation,
  (data->>'remSleepSec')::numeric AS rem_sleep_sec,
  (data->>'lightSleepSec')::numeric AS light_sleep_sec,
  (data->>'awakeSec')::numeric AS awake_sec,
  (data->>'sleepEfficiency')::numeric AS sleep_efficiency,
  (data->>'respiratoryRate')::numeric AS respiratory_rate,
  (data->>'sleepLatencySec')::numeric AS sleep_latency_sec,
  data->>'bedtimeStart' AS bedtime_start,
  data->>'bedtimeEnd' AS bedtime_end,
  COALESCE(data->>'sleepSource',
           CASE WHEN data->>'sleepDurationSec' IS NOT NULL THEN 'long_sleep' END) AS sleep_source
FROM raw.oura_daily
WHERE deleted_at IS NULL;

GRANT SELECT ON views.sleep_recovery TO fuelofit_ro;
