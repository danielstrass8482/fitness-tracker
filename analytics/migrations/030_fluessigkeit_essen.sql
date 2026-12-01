-- Migration 030: views.fluessigkeit_tage + geschaetztes Wasser aus Essen (Aufgabe 059).
--
-- Ersetzt die View aus 029. Spalten aus 029 (Name, Reihenfolge, Rechenweg) unveraendert; Regeln dazu im
-- Kopf von 029_fluessigkeit_tage.sql. Hinten angehaengt:
--   essen_wasser_ml_geschaetzt  Tagessumme Gramm x Wasser je 100 g / 100 (1 g = 1 ml) ueber alle Zeilen aus
--     food_log_zutaten ausser Kategorie 'getraenke' und ausser als Alkohol gezaehlten Zeilen (Rezepte ueber
--     Zutaten). Wasser je 100 g = 100 - Protein - KH - Fett - Ballaststoffe (nicht vorhanden -> 0) - 1 g Asche,
--     begrenzt auf 0..100; Makros = geloggte Werte der Zeile. Zeilen ohne Gramm-Angabe (Rest-Zeilen eines
--     Rezept-Blocks, nicht umrechenbare Portionen, Menge <= 0) zaehlen nicht.
--   gesamt_inkl_essen_ml        getraenke_ml + essen_wasser_ml_geschaetzt (ohne Alkohol-Getraenke).
-- SCHAETZUNG: ueberschaetzt um den Ballaststoffanteil (und bei alten Eintraegen je nach KH-Konvention
-- abweichend). Ziel und differenz_ml vergleichen weiter NUR getraenke_ml.
-- Gemessener Wasserwert (z. B. BLS) spaeter: CTE 'w', Spalte wasser_g100_quelle.
--
-- Idempotent. Ausfuehrung auf dem VPS als postgres:
-- psql -1 -v ON_ERROR_STOP=1 -d fuelofit_analytics -f 030_fluessigkeit_essen.sql

CREATE OR REPLACE VIEW views.fluessigkeit_tage AS
WITH konst AS (
  SELECT
    35::numeric AS ml_pro_kg,           -- einzige Stelle der Konstante
    0::numeric AS ballaststoffe_g100,   -- nicht in den Daten
    1::numeric AS asche_g100            -- Mineralstoff-Naeherung
),
-- Portionsgroessen: nur fuer als 'portions' geloggte Lebensmittel mit genau einer gespeicherten Portion.
-- Schluessel (day, gekuerzte ID) wie food_log_zutaten.entry_id.
p AS MATERIALIZED (
  SELECT le.day, split_part(le.id, '_', 1) || '_' || right(le.id, 4) AS entry_id,
         min((s.p->>'grams')::numeric) AS portion_g
  FROM raw.log_entries le
  JOIN raw.foods f ON f.id = le.data->>'foodId' AND f.deleted_at IS NULL
  CROSS JOIN LATERAL jsonb_array_elements(
    CASE WHEN jsonb_typeof(f.data->'servings') = 'array' THEN f.data->'servings' ELSE '[]'::jsonb END) AS s(p)
  WHERE le.deleted_at IS NULL AND le.data->>'unit' = 'portions' AND (s.p->>'grams')::numeric > 0
  GROUP BY le.day, le.id
  HAVING count(*) = 1
),
z AS (
  SELECT
    fz.day, fz.uhrzeit, fz.kategorie, fz.alkohol, fz.herkunft,
    fz.protein, fz.carbs, fz.fat,
    CASE
      WHEN fz.menge IS NULL OR fz.menge <= 0 THEN NULL
      WHEN fz.einheit = 'g' THEN fz.menge
      WHEN fz.einheit = 'portion' THEN fz.menge * p.portion_g
    END AS ml
  FROM views.food_log_zutaten fz
  LEFT JOIN p ON fz.einheit = 'portion' AND p.day = fz.day AND p.entry_id = fz.entry_id
),
k AS (
  SELECT
    z.day,
    z.ml,
    z.kategorie,
    z.protein, z.carbs, z.fat,
    CASE
      WHEN z.alkohol = 'ja' AND z.herkunft <> 'rezept_zerlegt' THEN 'alkohol'
      WHEN z.alkohol = 'kochen' AND z.herkunft = 'direkt'
           AND z.uhrzeit ~ '^[0-9]{2}:[0-9]{2}$' AND (z.uhrzeit >= '18:00' OR z.uhrzeit < '06:00')
           AND (z.ml IS NULL OR z.ml >= 100) THEN 'alkohol'
      WHEN z.kategorie = 'getraenke' AND COALESCE(z.alkohol, '') NOT IN ('ja', 'kochen') THEN 'getraenk'
    END AS art
  FROM z
),
-- Wasser je 100 g fuer Essen (alles ausser Kategorie 'getraenke' und ausser als Alkohol gezaehlten Zeilen).
-- Quellen als eigene Spalten, Vorrang wird nur in 'e' per COALESCE entschieden.
w AS (
  SELECT
    k.day,
    k.ml AS gramm,
    -- Platzhalter: gemessener Wasserwert (z. B. BLS) je Lebensmittel. Heute nicht vorhanden -> NULL.
    -- Spaeter hier nur diese Spalte durch die Quellspalte ersetzen.
    NULL::numeric AS wasser_g100_quelle,
    -- Schaetzung aus Makros: 100 - Protein - KH - Fett - Ballaststoffe - Asche, begrenzt auf 0..100.
    -- Ballaststoffe sind in den Daten nicht vorhanden -> 0. Fehlt ein Makro oder die Menge: NULL.
    CASE WHEN k.ml > 0 AND k.protein IS NOT NULL AND k.carbs IS NOT NULL AND k.fat IS NOT NULL
      THEN greatest(0, least(100,
             100 - (k.protein + k.carbs + k.fat) * 100 / k.ml - konst.ballaststoffe_g100 - konst.asche_g100))
    END AS wasser_g100_makro
  FROM k
  CROSS JOIN konst
  WHERE k.kategorie IS DISTINCT FROM 'getraenke' AND k.art IS DISTINCT FROM 'alkohol'
),
e AS (
  SELECT day, sum(gramm * COALESCE(wasser_g100_quelle, wasser_g100_makro) / 100) AS essen_wasser_ml
  FROM w
  GROUP BY day
),
t AS (
  SELECT
    day,
    round(COALESCE(sum(ml) FILTER (WHERE art = 'getraenk'), 0))::int AS getraenke_ml,
    round(COALESCE(sum(ml) FILTER (WHERE art = 'alkohol'), 0))::int AS alkohol_getraenke_ml,
    (count(*) FILTER (WHERE art IS NOT NULL AND ml IS NOT NULL))::int AS eintraege,
    (count(*) FILTER (WHERE art IS NOT NULL AND ml IS NULL))::int AS nicht_umrechenbar
  FROM k
  GROUP BY day
),
-- body_weight ist rekursiv: nur einmal berechnen
bw AS MATERIALIZED (
  SELECT day, weight_used_kg FROM views.body_weight WHERE weight_used_kg IS NOT NULL
),
sw AS (
  SELECT day, sum(schweissverlust_ml)::int AS schweiss_ml
  FROM views.lauf_details
  GROUP BY day
),
j AS (
  SELECT
    t.*,
    g.weight_used_kg AS gewicht_kg,
    round(konst.ml_pro_kg * g.weight_used_kg)::int AS ziel_basis_ml,
    sw.schweiss_ml,
    round(COALESCE(e.essen_wasser_ml, 0))::int AS essen_wasser_ml_geschaetzt
  FROM t
  CROSS JOIN konst
  LEFT JOIN LATERAL (
    SELECT bw.weight_used_kg FROM bw WHERE bw.day <= t.day ORDER BY bw.day DESC LIMIT 1
  ) g ON true
  LEFT JOIN sw ON sw.day = t.day
  LEFT JOIN e ON e.day = t.day
)
SELECT
  day,
  getraenke_ml,
  alkohol_getraenke_ml,
  getraenke_ml + alkohol_getraenke_ml AS gesamt_ml,
  eintraege,
  nicht_umrechenbar,
  gewicht_kg,
  ziel_basis_ml,
  schweiss_ml,
  ziel_basis_ml + COALESCE(schweiss_ml, 0) AS ziel_ml,
  getraenke_ml - (ziel_basis_ml + COALESCE(schweiss_ml, 0)) AS differenz_ml,
  essen_wasser_ml_geschaetzt,
  getraenke_ml + essen_wasser_ml_geschaetzt AS gesamt_inkl_essen_ml
FROM j;

COMMENT ON VIEW views.fluessigkeit_tage IS
  'Trinkmenge je Tag (nur geloggte Getraenke, g = ml; Alkohol getrennt) und Anzeige-Ziel 35 ml/kg + Schweissverlust der Laeufe (Faustregel, kein medizinischer Zielwert). differenz_ml = getraenke_ml - ziel_ml. essen_wasser_ml_geschaetzt = Schaetzung aus Makros (Wasser im Essen), nicht mit dem Ziel vergleichen; gesamt_inkl_essen_ml = getraenke_ml + essen_wasser_ml_geschaetzt (ohne Alkohol). Aufgaben 058/059.';

GRANT SELECT ON views.fluessigkeit_tage TO fuelofit_ro;
