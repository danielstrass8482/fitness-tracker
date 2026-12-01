-- Migration 029: views.fluessigkeit_tage -- Trinkmenge und Trinkziel je Tag (Aufgabe 058).
--
-- Braucht views.food_log_zutaten (023), views.body_weight (026) und views.lauf_details (027).
-- Rein lesende View, keine Aenderung an raw, keine Firestore-Aenderung, App unveraendert.
--
-- Nur GETRAENKE zaehlen (wie FDDB): Wasser aus Essen (Obst, Suppe, Quark ...) ist nicht enthalten.
-- Nicht Geloggtes fehlt -- die Trinkmenge ist eine Untergrenze. Mengen: g = ml (1:1, keine Dichte).
-- Tage = alle Tage mit mind. einem Ernaehrungs-Eintrag (Tag ohne Getraenk: 0 ml); Tage ohne Log fehlen.
-- Quelle der Zeilen ist food_log_zutaten (Getraenke-Zutaten in Rezepten zaehlen mit).
--
-- Einordnung je Zeile (in dieser Reihenfolge):
--   alkoholisch:  alkohol = 'ja' (jede Kategorie, nicht als zerlegte Rezeptzutat), oder alkohol =
--                 'kochen' nach der Regel von views.alkohol_tage: direkt geloggt (nicht aus Rezept),
--                 Uhrzeit 18:00-05:59, Menge >= 100 ml. Rezeptzutaten zaehlen nie als Alkohol.
--   Getraenk:     kategorie = 'getraenke' und alkohol weder 'ja' noch 'kochen' ('nein' = alkoholfrei
--                 zaehlt als Getraenk). Massgeblich ist die Katalog-Kategorie.
--   sonst:        zaehlt nicht (u. a. Kochwein, alkoholische Rezeptzutaten).
-- Umrechnung: Einheit g -> ml 1:1. Einheit 'portion' -> Anzahl x Portionsgroesse des Lebensmittels
-- (foods.servings, nur wenn genau eine Portion mit grams > 0 gespeichert ist). Sonst bzw. bei Menge
-- fehlt/<= 0: Zeile zaehlt nicht, wird in nicht_umrechenbar gezaehlt. eintraege = gezaehlte Zeilen.
--
-- Ziel (NUR ANZEIGE): ziel_basis_ml = ml_pro_kg x gewicht_kg; ml_pro_kg = 35 steht nur in der CTE
-- 'konst' (Faustregel fuer Erwachsene, Vorgabe Daniel 01.12.2026; Anzeige, kein medizinischer
-- Zielwert). gewicht_kg = body_weight.weight_used_kg des Tages, sonst letzter Wert davor (Regel
-- 047/048); vor der ersten Messung NULL -> Ziel NULL (keine Rueckrechnung).
-- schweiss_ml = Summe lauf_details.schweissverlust_ml der Laeufe des Tages (Garmin-Schaetzung, nur
-- Laeufe); NULL ohne Lauf bzw. ohne Wert. ziel_ml = ziel_basis_ml + schweiss_ml (falls vorhanden).
-- differenz_ml = getraenke_ml - ziel_ml: das Ziel wird NUR mit den alkoholfreien Getraenken
-- verglichen. gesamt_ml = getraenke_ml + alkohol_getraenke_ml (alles Getrunkene).
--
-- Idempotent. Ausfuehrung auf dem VPS als postgres:
-- psql -1 -v ON_ERROR_STOP=1 -d fuelofit_analytics -f 029_fluessigkeit_tage.sql

CREATE OR REPLACE VIEW views.fluessigkeit_tage AS
WITH konst AS (
  SELECT 35::numeric AS ml_pro_kg   -- einzige Stelle der Konstante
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
    CASE
      WHEN z.alkohol = 'ja' AND z.herkunft <> 'rezept_zerlegt' THEN 'alkohol'
      WHEN z.alkohol = 'kochen' AND z.herkunft = 'direkt'
           AND z.uhrzeit ~ '^[0-9]{2}:[0-9]{2}$' AND (z.uhrzeit >= '18:00' OR z.uhrzeit < '06:00')
           AND (z.ml IS NULL OR z.ml >= 100) THEN 'alkohol'
      WHEN z.kategorie = 'getraenke' AND COALESCE(z.alkohol, '') NOT IN ('ja', 'kochen') THEN 'getraenk'
    END AS art
  FROM z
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
    sw.schweiss_ml
  FROM t
  CROSS JOIN konst
  LEFT JOIN LATERAL (
    SELECT bw.weight_used_kg FROM bw WHERE bw.day <= t.day ORDER BY bw.day DESC LIMIT 1
  ) g ON true
  LEFT JOIN sw ON sw.day = t.day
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
  getraenke_ml - (ziel_basis_ml + COALESCE(schweiss_ml, 0)) AS differenz_ml
FROM j;

COMMENT ON VIEW views.fluessigkeit_tage IS
  'Trinkmenge je Tag (nur geloggte Getraenke, g = ml; Alkohol getrennt) und Anzeige-Ziel 35 ml/kg + Schweissverlust der Laeufe (Faustregel, kein medizinischer Zielwert). differenz_ml = getraenke_ml - ziel_ml. Aufgabe 058.';

GRANT SELECT ON views.fluessigkeit_tage TO fuelofit_ro;
