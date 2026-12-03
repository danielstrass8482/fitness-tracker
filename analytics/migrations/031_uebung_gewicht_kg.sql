-- Migration 031: optionales Uebungsgewicht (Aufgabe 060). Firestore-Feld gewichtKg (Zahl > 0, kg,
-- additiv/optional; alte Dokumente ohne Feld bleiben gueltig, keine Datenmigration):
--   entries (Einzeleintrag)        gewichtKg            -> views.exercise_sets.gewicht_kg
--   entries typ=zirkel uebungen[]  gewichtKg (Planwert) -> views.zirkel_uebungen.gewicht_kg_soll
--   entries typ=zirkel details[]   gewichtKg (verwendet, Standard = Planwert; Live-Timer ohne Eingabe)
--                                                       -> views.zirkel_uebungen.gewicht_kg
-- Ohne Feld (alle Eintraege vor 03.12.2026) bzw. bei Nicht-Zahl/<= 0: NULL. datenbasis='geplant'
-- (keine details[]): gewicht_kg NULL, gewicht_kg_soll aus uebungen[]. gewicht_kg_soll ueber denselben
-- Slot wie haltezeit_soll_sek (exIdx bzw. Reihenfolge-Zuordnung aus 013/015).
-- Rest beider Views unveraendert gegenueber 012 (exercise_sets) bzw. 015 (zirkel_uebungen); neue Spalten
-- hinten angehaengt (CREATE OR REPLACE VIEW erlaubt nur Anhaengen). Rohdaten-Export unveraendert
-- (exportAnalytics liefert das ganze Dokument in raw.entries.data). Gewicht fliesst in keine Kalorien.
--
-- Idempotent. Ausfuehrung auf dem VPS als postgres:
-- psql -1 -v ON_ERROR_STOP=1 -d fuelofit_analytics -f 031_uebung_gewicht_kg.sql

CREATE OR REPLACE VIEW views.exercise_sets AS
WITH base AS (
  SELECT
    e.id,
    e.day,
    COALESCE(
      e.data->>'typ',
      CASE e.data->>'type' WHEN 'pull' THEN 'pullups' WHEN 'push' THEN 'pushups' ELSE e.data->>'type' END
    ) AS uebung,
    e.data->>'source' AS quelle,
    NULLIF(e.data->>'sets', '') AS sets_raw,
    e.data->'holdSec' AS hold_sec_raw,
    lower(trim(COALESCE(NULLIF(e.data->>'variant', ''), NULLIF(e.data->>'variante', ''), 'regulaer'))) AS variant_raw,
    split_part(e.id, '_', 1) || '_' || right(e.id, 4) AS entry_id_kurz,
    CASE WHEN jsonb_typeof(e.data->'gewichtKg') = 'number'
         THEN NULLIF(greatest((e.data->>'gewichtKg')::numeric, 0), 0) END AS gewicht_kg
  FROM raw.entries e
  WHERE e.deleted_at IS NULL
),
filtered AS (
  SELECT *
  FROM base
  WHERE uebung IN ('pullups', 'pushups', 'lunges') OR uebung ~ '^custom_'
),
parsed AS (
  SELECT
    f.*,
    ARRAY(
      SELECT n::int
      FROM unnest(string_to_array(COALESCE(f.sets_raw, ''), '-')) AS n
      WHERE n ~ '^[0-9]+$' AND n::int > 0
    ) AS nums,
    ARRAY(
      SELECT (h)::numeric::int
      FROM jsonb_array_elements_text(COALESCE(f.hold_sec_raw, '[]'::jsonb)) AS h
    ) AS hold_nums
  FROM filtered f
)
SELECT
  p.day,
  p.uebung,
  CASE p.variant_raw
    WHEN 'regulär' THEN 'regulaer'
    WHEN 'regular' THEN 'regulaer'
    WHEN 'regulaer' THEN 'regulaer'
    WHEN 'reverse' THEN 'reverse'
    WHEN 'hammer grip' THEN 'hammer'
    WHEN 'hammer' THEN 'hammer'
    WHEN 'weit' THEN 'weit'
    WHEN 'eng' THEN 'eng'
    WHEN 'diamond' THEN 'diamond'
    WHEN 'normal' THEN 'normal'
    WHEN 'elevated feet' THEN 'elevated_feet'
    WHEN 'elevated_feet' THEN 'elevated_feet'
    WHEN 'mit gewichten' THEN 'weighted'
    WHEN 'weighted' THEN 'weighted'
    ELSE p.variant_raw
  END AS variante,
  p.quelle,
  COALESCE(array_length(p.nums, 1), 0) AS saetze,
  COALESCE((SELECT sum(x) FROM unnest(p.nums) x), 0) AS wdh_gesamt,
  COALESCE((SELECT max(x) FROM unnest(p.nums) x), 0) AS wdh_max,
  p.sets_raw AS wdh_je_satz,
  CASE WHEN array_length(p.hold_nums, 1) > 0 THEN (SELECT sum(x) FROM unnest(p.hold_nums) x) END AS haltezeit_sek_gesamt,
  CASE WHEN array_length(p.hold_nums, 1) > 0 THEN array_to_string(p.hold_nums, '-') END AS haltezeit_je_satz,
  p.entry_id_kurz AS entry_id,
  p.gewicht_kg
FROM parsed p;

GRANT SELECT ON views.exercise_sets TO fuelofit_ro;

CREATE OR REPLACE VIEW views.zirkel_uebungen AS
WITH z AS (
  SELECT
    e.id,
    e.day,
    e.data->>'source' AS quelle,
    NULLIF(e.data->>'runden', '')::int AS zirkel_runden,
    CASE WHEN jsonb_typeof(e.data->'uebungen') = 'array' THEN e.data->'uebungen' END AS uebungen_raw,
    CASE WHEN jsonb_typeof(e.data->'details') = 'array' AND jsonb_array_length(e.data->'details') > 0
         THEN e.data->'details' END AS details_raw,
    split_part(e.id, '_', 1) || '_' || right(e.id, 4) AS zirkel_id
  FROM raw.entries e
  WHERE e.deleted_at IS NULL AND e.data->>'typ' = 'zirkel'
),
ueb AS (
  SELECT
    z.id,
    (u.ord - 1)::int AS idx,
    u.val->>'typ' AS typ,
    trim(COALESCE(u.val->>'variant', '')) AS variant_raw,
    CASE u.val->>'mode' WHEN 'time' THEN 'zeit' WHEN 'reps' THEN 'wdh' END AS mode,
    NULLIF(u.val->>'wdh', '')::int AS wdh,
    NULLIF(u.val->>'holdSec', '')::int AS hold_sec,
    CASE WHEN jsonb_typeof(u.val->'gewichtKg') = 'number'
         THEN NULLIF(greatest((u.val->>'gewichtKg')::numeric, 0), 0) END AS gewicht_kg
  FROM z, jsonb_array_elements(z.uebungen_raw) WITH ORDINALITY AS u(val, ord)
  WHERE z.uebungen_raw IS NOT NULL
),
det AS (
  SELECT
    z.id,
    d.ord AS detail_ord,
    NULLIF(d.val->>'round', '')::int AS runde,
    d.val->>'typ' AS typ,
    trim(COALESCE(d.val->>'variant', '')) AS variant_raw,
    CASE d.val->>'mode' WHEN 'time' THEN 'zeit' WHEN 'reps' THEN 'wdh' END AS mode,
    NULLIF(d.val->>'wdh', '')::int AS wdh,
    NULLIF(d.val->>'sec', '')::int AS sec,
    d.val->>'side' AS seite,
    (d.val->>'perSide')::boolean AS per_side_flag,
    CASE WHEN (d.val->'exIdx') IS NOT NULL AND d.val->'exIdx' <> 'null'::jsonb
         THEN (d.val->>'exIdx')::int END AS exidx,
    CASE WHEN jsonb_typeof(d.val->'gewichtKg') = 'number'
         THEN NULLIF(greatest((d.val->>'gewichtKg')::numeric, 0), 0) END AS gewicht_kg
  FROM z, jsonb_array_elements(z.details_raw) WITH ORDINALITY AS d(val, ord)
  WHERE z.details_raw IS NOT NULL
),
entry_hasexidx AS (
  SELECT z.id, COALESCE(bool_or(det.exidx IS NOT NULL), false) AS has_exidx
  FROM z LEFT JOIN det ON det.id = z.id
  WHERE z.details_raw IS NOT NULL
  GROUP BY z.id
),
det_ranked AS (
  SELECT det.*,
    ROW_NUMBER() OVER (PARTITION BY det.id, det.runde, det.typ, det.variant_raw ORDER BY det.detail_ord) - 1 AS occ_rank
  FROM det
),
ueb_ranked AS (
  SELECT ueb.*,
    ROW_NUMBER() OVER (PARTITION BY ueb.id, ueb.typ, ueb.variant_raw ORDER BY ueb.idx) - 1 AS occ_rank
  FROM ueb
),
det_slot AS (
  SELECT
    dr.id, dr.detail_ord, dr.runde, dr.typ, dr.variant_raw, dr.mode, dr.wdh, dr.sec, dr.seite,
    dr.per_side_flag, dr.gewicht_kg,
    CASE WHEN eh.has_exidx THEN dr.exidx ELSE ur.idx END AS slot
  FROM det_ranked dr
  JOIN entry_hasexidx eh ON eh.id = dr.id
  LEFT JOIN ueb_ranked ur
    ON ur.id = dr.id AND ur.typ = dr.typ AND ur.variant_raw = dr.variant_raw AND ur.occ_rank = dr.occ_rank
    AND NOT eh.has_exidx
),
det_full AS (
  SELECT
    ds.id, ds.detail_ord, ds.runde, ds.slot, ds.typ, ds.variant_raw, ds.mode, ds.wdh, ds.sec,
    ds.seite, ds.per_side_flag, ds.gewicht_kg,
    u2.hold_sec AS matched_hold_sec,
    u2.gewicht_kg AS matched_gewicht_kg,
    CASE
      WHEN ds.mode = 'zeit' THEN (ds.sec IS DISTINCT FROM u2.hold_sec)
      WHEN ds.mode = 'wdh' THEN (ds.sec IS DISTINCT FROM ds.wdh * 3 * (CASE WHEN ds.per_side_flag THEN 2 ELSE 1 END))
      ELSE false
    END AS deviates
  FROM det_slot ds
  LEFT JOIN ueb u2 ON u2.id = ds.id AND u2.idx = ds.slot
),
weg_calc AS (
  SELECT id,
    CASE
      WHEN bool_or(deviates) THEN 'timer'
      WHEN bool_or(mode = 'wdh') THEN 'plan_abhaken'
      ELSE 'unbekannt'
    END AS weg
  FROM det_full
  GROUP BY id
),
details_rows AS (
  SELECT
    z.day,
    z.zirkel_id,
    z.quelle,
    wc.weg,
    df.runde,
    df.slot,
    df.typ AS uebung,
    COALESCE(NULLIF(df.variant_raw, ''), 'regulaer') AS variante,
    df.mode,
    df.seite,
    'details'::text AS datenbasis,
    CASE WHEN df.mode = 'wdh' THEN df.wdh END AS wdh_soll,
    CASE WHEN df.mode = 'zeit' THEN df.matched_hold_sec END AS haltezeit_soll_sek,
    df.sec AS dauer_sek,
    z.zirkel_runden,
    false AS mode_abgeleitet,
    df.gewicht_kg AS gewicht_kg,
    df.matched_gewicht_kg AS gewicht_kg_soll
  FROM det_full df
  JOIN z ON z.id = df.id
  JOIN weg_calc wc ON wc.id = df.id
),
geplant_rows AS (
  SELECT
    z.day,
    z.zirkel_id,
    z.quelle,
    'unbekannt'::text AS weg,
    r.runde,
    ueb.idx AS slot,
    ueb.typ AS uebung,
    COALESCE(NULLIF(ueb.variant_raw, ''), 'regulaer') AS variante,
    COALESCE(ueb.mode, 'wdh') AS mode,
    NULL::text AS seite,
    'geplant'::text AS datenbasis,
    CASE WHEN COALESCE(ueb.mode, 'wdh') = 'wdh' THEN ueb.wdh END AS wdh_soll,
    CASE WHEN COALESCE(ueb.mode, 'wdh') = 'zeit' THEN ueb.hold_sec END AS haltezeit_soll_sek,
    NULL::int AS dauer_sek,
    z.zirkel_runden,
    (ueb.mode IS NULL) AS mode_abgeleitet,
    NULL::numeric AS gewicht_kg,
    ueb.gewicht_kg AS gewicht_kg_soll
  FROM z
  JOIN ueb ON ueb.id = z.id
  CROSS JOIN LATERAL generate_series(1, z.zirkel_runden) AS r(runde)
  WHERE z.details_raw IS NULL AND z.zirkel_runden > 0 AND z.uebungen_raw IS NOT NULL
)
SELECT * FROM details_rows
UNION ALL
SELECT * FROM geplant_rows;

GRANT SELECT ON views.zirkel_uebungen TO fuelofit_ro;
