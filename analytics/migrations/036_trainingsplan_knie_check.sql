-- Migration 036: views.trainingsplan + views.knie_check (Aufgabe 073a, 23.12.2026).
--
-- Quellen (Firestore, exportAnalytics -> sync.py):
--   raw.plans        users/{uid}/plans/{planId}, ein Dokument je Plan (073: hm-2027), nur full, ALWAYS_FULL
--   raw.knee_checks  users/{uid}/kneeChecks/{yyyy-mm-dd} {date, antwort, notiz, updatedAt}, Fenster ueber date
--
-- views.trainingsplan: eine Zeile je geplanter Einheit (Lauf/Zirkel/Rennen). datum = aktuelles Datum im Plan (Montag +
--   Wochentag), urspruengliches_datum nur bei verschobenen/getauschten Einheiten. vorgaben = Text wie in der App
--   (xpTeileText + xpVorgabeText; "RT" mit dem aktuellen Renntempo des Plans); Zirkel: Runden und Uebungen mit den
--   Typ-Schluesseln aus views.zirkel_uebungen, Split-Squat-Gewicht = letzter Wert aus splitSquatKg mit ab <= datum.
--   status/entry_id/km_ist = Abzug "stand" der App (einzige Quelle der Zuordnungsregeln ist index.html, xpMatchWeek);
--   ohne Abzug 'offen', von Hand ausgelassen 'ausgelassen'.
-- views.knie_check: eine Zeile je beantwortetem Morgen. Keine Antwort = keine Zeile (nie als 'wie_immer' werten).
-- Keine Koordinaten. Idempotent. Ausfuehrung auf dem VPS als postgres:
-- psql -1 -v ON_ERROR_STOP=1 -d fuelofit_analytics -f 036_trainingsplan_knie_check.sql

CREATE TABLE IF NOT EXISTS raw.plans (
  id text PRIMARY KEY,            -- planId
  day date,                       -- immer NULL (mode=full)
  data jsonb NOT NULL,
  synced_at timestamptz NOT NULL DEFAULT now(),
  deleted_at timestamptz
);
CREATE TABLE IF NOT EXISTS raw.knee_checks (
  id text PRIMARY KEY,            -- yyyy-mm-dd
  day date,
  data jsonb NOT NULL,
  synced_at timestamptz NOT NULL DEFAULT now(),
  deleted_at timestamptz
);
GRANT SELECT, INSERT, UPDATE ON raw.plans, raw.knee_checks TO fuelofit_sync;

CREATE OR REPLACE VIEW views.trainingsplan AS
WITH einheit AS (
  SELECT
    p.id AS plan_id,
    p.data AS plan,
    w.key::date + t.versatz AS datum,
    (w.value->>'nr')::int AS woche,
    w.value->>'phase' AS phase,
    u.val AS u,
    u.ord,
    p.data->'vorlagen'->(u.val->>'vorlage') AS vorlage,
    NULLIF(p.data->'stand'->(u.val->>'id'), 'null'::jsonb) AS stand,
    NULLIF(p.data->'manuell'->(u.val->>'id'), 'null'::jsonb) AS manuell
  FROM raw.plans p
  CROSS JOIN LATERAL jsonb_each(p.data->'wochen') AS w(key, value)
  CROSS JOIN (VALUES ('mo', 0), ('di', 1), ('mi', 2), ('do', 3), ('fr', 4), ('sa', 5), ('so', 6)) AS t(tag, versatz)
  CROSS JOIN LATERAL jsonb_array_elements(
    CASE WHEN jsonb_typeof(w.value->t.tag) = 'array' THEN w.value->t.tag ELSE '[]'::jsonb END) WITH ORDINALITY AS u(val, ord)
  WHERE p.deleted_at IS NULL
)
SELECT
  e.datum,
  e.woche,
  e.phase,
  COALESCE(e.u->>'art', CASE WHEN e.u->>'typ' = 'zirkel' THEN 'zirkel' ELSE 'lauf' END) AS art,
  COALESCE(e.u->>'titel', e.vorlage->>'titel', e.u->>'typ') AS titel,
  CASE WHEN e.u->>'typ' = 'laufen' THEN (e.u->>'distanzKm')::numeric END AS km_soll,
  NULLIF(CASE WHEN e.u->>'typ' = 'zirkel' THEN zirkel.txt ELSE concat_ws(' · ', teile.txt, vorgabe.txt) END, '') AS vorgaben,
  CASE WHEN e.manuell->>'status' = 'ausgelassen' AND e.stand->>'entryId' IS NULL THEN 'ausgelassen'
       ELSE COALESCE(e.stand->>'status', 'offen') END AS status,
  e.stand->>'entryId' AS entry_id,
  (e.stand->>'istKm')::numeric AS km_ist,
  (e.u->>'ursprungsDatum')::date AS urspruengliches_datum,
  e.plan->>'name' AS plan
FROM einheit e
LEFT JOIN LATERAL (
  SELECT string_agg(
    CASE WHEN COALESCE((x.t->>'wdh')::int, 1) > 1 THEN (x.t->>'wdh') || ' × ' ELSE '' END
    || replace(trim_scale((x.t->>'km')::numeric)::text, '.', ',') || ' km '
    || CASE x.t->>'pace' WHEN 'L' THEN 'locker' WHEN 'MAX' THEN 'nach Gefühl'
         WHEN 'RT' THEN '@ ' || (e.plan->>'renntempo') || ' (Renntempo)' ELSE '@ ' || (x.t->>'pace') END
    || CASE WHEN COALESCE((x.t->>'wdh')::int, 1) > 1 AND COALESCE((x.t->>'trabKm')::numeric, 0) > 0
         THEN ', dazwischen ' || replace(trim_scale((x.t->>'trabKm')::numeric)::text, '.', ',') || ' km Trab' ELSE '' END,
    ' · ' ORDER BY x.ord) AS txt
  FROM jsonb_array_elements(CASE WHEN jsonb_typeof(e.u->'teile') = 'array' THEN e.u->'teile' ELSE '[]'::jsonb END) WITH ORDINALITY AS x(t, ord)
) teile ON true
LEFT JOIN LATERAL (
  SELECT NULLIF(concat_ws(' · ',
    (v.v->>'paceVon') || '–' || (v.v->>'paceBis') || ' min/km',
    CASE WHEN v.v->>'pace' = 'RT' THEN 'Renntempo ' || (e.plan->>'renntempo') ELSE v.v->>'pace' END || ' min/km',
    CASE WHEN (v.v->>'gap')::boolean THEN 'Tempo nach bergbereinigter Pace (GAP)' END,
    'Puls bis ' || CASE WHEN (v.v->>'pulsCirca')::boolean THEN 'etwa ' ELSE '' END || (v.v->>'pulsMax')
  ), '') AS txt
  FROM (SELECT e.u->'vorgabe' AS v) v
) vorgabe ON true
LEFT JOIN LATERAL (
  SELECT (e.vorlage->>'runden') || ' Runden: ' || string_agg(
    CASE WHEN y.x->>'mode' = 'time' THEN (y.x->>'holdSec') || ' s ' ELSE (y.x->>'wdh') || '× ' END
    || (y.x->>'typ') || COALESCE(' ' || NULLIF(y.x->>'variant', ''), '')
    || CASE WHEN (y.x->>'gewichtAusPlan')::boolean
         THEN COALESCE(' ' || replace(trim_scale(kg.kg)::text, '.', ',') || ' kg', '') ELSE '' END,
    ', ' ORDER BY y.ord) AS txt
  FROM jsonb_array_elements(CASE WHEN jsonb_typeof(e.vorlage->'uebungen') = 'array' THEN e.vorlage->'uebungen' ELSE '[]'::jsonb END) WITH ORDINALITY AS y(x, ord)
  LEFT JOIN LATERAL (
    SELECT (g->>'kg')::numeric AS kg FROM jsonb_array_elements(e.plan->'splitSquatKg') AS g
    ORDER BY ((g->>'ab')::date <= e.datum) DESC, CASE WHEN (g->>'ab')::date <= e.datum THEN (g->>'ab')::date END DESC, (g->>'ab')::date
    LIMIT 1
  ) kg ON true
) zirkel ON true
ORDER BY e.datum, e.ord;
GRANT SELECT ON views.trainingsplan TO fuelofit_ro;

CREATE OR REPLACE VIEW views.knie_check AS
SELECT
  k.id::date AS datum,
  k.data->>'antwort' AS antwort,
  NULLIF(k.data->>'notiz', '') AS notiz
FROM raw.knee_checks k
WHERE k.deleted_at IS NULL
ORDER BY 1;
GRANT SELECT ON views.knie_check TO fuelofit_ro;
