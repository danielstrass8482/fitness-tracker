-- Migration 035: Streckenerkennung nach GPS-Verlauf + Streckennamen (Aufgabe 072, 22.12.2026).
--
-- Laeufe (fit_sport 'running', Sportraum 'laufen') bekommen ihre strecke_id ab 072 nicht mehr ueber Start/Ziel
-- <= 200 m + Distanz +-5 % (022), sondern ueber den ganzen GPS-Verlauf (fuelofit-functions vps/garmin/strecken_gps.py):
-- Spur alle 50 m resampelt, Ueberdeckung = Anteil Punkte <= 50 m von der anderen Spur, gleiche Strecke bei >= 90 %
-- in BEIDE Richtungen und gleicher Laufrichtung; Gegenrichtung = eigene strecke_id mit richtung_umgekehrt_zu.
-- Referenz je Strecke = Medoid-Lauf (ref_activity_id). Andere Sportarten (Sportraum 'alt') behalten die 022-Methode,
-- vergleichen aber nur noch mit 'alt'-Strecken.
--
-- Neu in raw (GPS NUR hier, nie in views, fuelofit_ro hat keinen Zugriff auf raw):
--   raw.garmin_fit_spur                   resampelte Spur je Lauf (Arrays lat/lon), Referenz fuer neue Laeufe
--   raw.garmin_fit_strecke_neuzuordnung   Protokoll der einmaligen Neuzuordnung (alt -> neu je Aktivitaet)
--   raw.route_names                       Firestore users/{uid}/routeNames/{strecke_id} {name, updatedAt} (sync.py, nur full)
--   Spalten raw.garmin_fit_strecken.raum/methode/ref_activity_id/richtung_umgekehrt_zu,
--           raw.garmin_fit_session.ueberdeckung_pct (Ueberdeckung zur Referenzstrecke in %, min. beider Richtungen)
-- Neu in views: views.strecken (strecke_id, name, erstellt_am, ...) und strecke_name (+ strecke_ueberdeckung_pct) in
-- lauf_kilometer, aktivitaet_runden, training_sessions (dort auch strecke_id), lauf_effizienz (nur strecke_name).
-- Keine Koordinaten in views.
--
-- CREATE OR REPLACE VIEW haengt neue Spalten ans Ende (bestehende Reihenfolge unveraendert; View-Texte = aktuelle
-- pg_get_viewdef-Stand 22.12.2026 + neue Spalten/Joins). Idempotent. Ausfuehrung auf dem VPS als postgres:
-- psql -1 -v ON_ERROR_STOP=1 -d fuelofit_analytics -f 035_strecken_gps_verlauf.sql

ALTER TABLE raw.garmin_fit_strecken ADD COLUMN IF NOT EXISTS raum text NOT NULL DEFAULT 'alt';
ALTER TABLE raw.garmin_fit_strecken ADD COLUMN IF NOT EXISTS methode text NOT NULL DEFAULT 'start_ziel_distanz';
ALTER TABLE raw.garmin_fit_strecken ADD COLUMN IF NOT EXISTS ref_activity_id bigint;
ALTER TABLE raw.garmin_fit_strecken ADD COLUMN IF NOT EXISTS richtung_umgekehrt_zu integer REFERENCES raw.garmin_fit_strecken(strecke_id);
ALTER TABLE raw.garmin_fit_session ADD COLUMN IF NOT EXISTS ueberdeckung_pct numeric(4,1);

CREATE TABLE IF NOT EXISTS raw.garmin_fit_spur (
  activity_id   bigint PRIMARY KEY REFERENCES raw.garmin_fit_session(activity_id) ON DELETE CASCADE,
  schritt_m     numeric NOT NULL,
  roh_punkte    integer NOT NULL,
  punkte        integer NOT NULL,
  laenge_m      numeric,
  lat           double precision[] NOT NULL,
  lon           double precision[] NOT NULL,
  created_at    timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS raw.garmin_fit_strecke_neuzuordnung (
  activity_id      bigint NOT NULL,
  lauf             text NOT NULL,          -- z. B. '072'
  fit_sport        text,
  alt_strecke_id   integer,
  neu_strecke_id   integer,
  ueberdeckung_pct numeric(4,1),
  at               timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (activity_id, lauf)
);

GRANT SELECT, INSERT, UPDATE, DELETE ON raw.garmin_fit_spur TO fuelofit_fit_write;
GRANT SELECT, INSERT, UPDATE ON raw.garmin_fit_strecke_neuzuordnung TO fuelofit_fit_write;

-- Streckennamen aus der App (sync.py, Collection routeNames, Doc-ID = strecke_id)
CREATE TABLE IF NOT EXISTS raw.route_names (
  id text PRIMARY KEY,            -- strecke_id als Text
  day date,                       -- immer NULL, mode=full
  data jsonb NOT NULL,            -- {name, updatedAt}
  synced_at timestamptz NOT NULL DEFAULT now(),
  deleted_at timestamptz
);
GRANT SELECT, INSERT, UPDATE ON raw.route_names TO fuelofit_sync;

CREATE OR REPLACE VIEW views.strecken AS
SELECT
  s.strecke_id,
  NULLIF(btrim(n.data->>'name'), '') AS name,
  s.created_at AS erstellt_am,
  CASE s.raum WHEN 'laufen' THEN 'laufen' ELSE 'andere' END AS sportraum,
  s.methode,
  s.richtung_umgekehrt_zu,
  (SELECT count(*) FROM raw.garmin_fit_session x WHERE x.strecke_id = s.strecke_id) AS aktivitaeten,
  NULLIF(n.data->>'updatedAt', '') AS name_geaendert_am
FROM raw.garmin_fit_strecken s
LEFT JOIN raw.route_names n ON n.id = s.strecke_id::text AND n.deleted_at IS NULL;
GRANT SELECT ON views.strecken TO fuelofit_ro;

CREATE OR REPLACE VIEW views.lauf_kilometer AS
SELECT 'garmin_'::text || l.activity_id AS entry_id,
    l.activity_id,
    s.day,
    l.lap_index + 1 AS km_nr,
    l.lap_trigger <> 'distance'::text OR l.total_distance_m < 950::numeric AS ist_rest_km,
    l.total_distance_m AS distanz_m,
    l.total_timer_time_sec AS dauer_sek,
        CASE
            WHEN l.total_distance_m > 0::numeric THEN round(l.total_timer_time_sec / 60::numeric / (l.total_distance_m / 1000::numeric), 2)
            ELSE NULL::numeric
        END AS pace_min_km,
    l.avg_heart_rate AS hf_avg,
    l.max_heart_rate AS hf_max,
    l.total_ascent_m AS hoehenmeter_auf,
    l.total_descent_m AS hoehenmeter_ab,
    l.avg_cadence_spm AS kadenz_avg,
    l.avg_power_w AS leistung_avg,
    l.avg_ground_contact_ms AS bodenkontaktzeit_avg_ms,
    s.strecke_id,
    (s.start_time AT TIME ZONE 'Europe/Berlin'::text) AS start_lokal,
    sx.hf_quelle,
    sx.laufdynamik_quelle,
    sx.hf_verwertbar,
    sx.laufdynamik_verwertbar,
    sx.notiz,
    w.temp_c_start,
    w.temp_c_mittel,
    w.gefuehlt_c_mittel,
    w.luftfeuchte_pct_mittel,
    w.taupunkt_c_mittel,
    w.wind_kmh_mittel,
    w.boeen_kmh_max,
    w.niederschlag_mm,
    w.bewoelkung_pct_mittel,
        CASE
            WHEN w.quelle = ANY (ARRAY['brightsky_dwd'::text, 'open_meteo'::text]) THEN w.quelle
            ELSE NULL::text
        END AS wetter_quelle,
    st.name AS strecke_name,
    s.ueberdeckung_pct AS strecke_ueberdeckung_pct
   FROM raw.garmin_fit_laps l
     JOIN raw.garmin_fit_session s ON s.activity_id = l.activity_id
     LEFT JOIN views.strecken st ON st.strecke_id = s.strecke_id
     LEFT JOIN views.aktivitaet_sensoren sx ON sx.activity_id = s.activity_id
     LEFT JOIN raw.aktivitaet_wetter w ON w.activity_id = s.activity_id
  WHERE l.lap_trigger = 'distance'::text OR l.lap_trigger = 'session_end'::text AND l.lap_index = (s.num_laps - 1)
  ORDER BY l.activity_id, l.lap_index;

CREATE OR REPLACE VIEW views.aktivitaet_runden AS
SELECT 'garmin_'::text || l.activity_id AS entry_id,
    l.activity_id,
    s.day,
    l.lap_index,
    l.lap_trigger,
    l.total_distance_m AS distanz_m,
    l.total_timer_time_sec AS dauer_sek,
    l.total_elapsed_time_sec AS dauer_gesamt_sek,
    l.avg_heart_rate AS hf_avg,
    l.max_heart_rate AS hf_max,
    l.total_ascent_m AS hoehenmeter_auf,
    l.total_descent_m AS hoehenmeter_ab,
    l.avg_cadence_spm AS kadenz_avg,
    l.max_cadence_spm AS kadenz_max,
    l.avg_power_w AS leistung_avg,
    l.max_power_w AS leistung_max,
    l.normalized_power_w AS leistung_np,
    l.avg_ground_contact_ms AS bodenkontaktzeit_avg_ms,
    l.avg_vertical_oscillation_cm AS vert_oszillation_avg_cm,
    l.avg_vertical_ratio_pct AS vert_verhaeltnis_avg_pct,
    l.avg_stance_balance_pct AS bodenkontakt_balance_pct,
    l.total_calories AS kcal,
    s.strecke_id,
    (s.start_time AT TIME ZONE 'Europe/Berlin'::text) AS start_lokal,
    sx.hf_quelle,
    sx.laufdynamik_quelle,
    sx.hf_verwertbar,
    sx.laufdynamik_verwertbar,
    sx.notiz,
    z.hf_zone_sek[2] AS zeit_zone_1_sek,
    z.hf_zone_sek[3] AS zeit_zone_2_sek,
    z.hf_zone_sek[4] AS zeit_zone_3_sek,
    z.hf_zone_sek[5] AS zeit_zone_4_sek,
    z.hf_zone_sek[6] AS zeit_zone_5_sek,
        CASE
            WHEN l.gap_speed_ms > 0::numeric THEN round(1000::numeric / l.gap_speed_ms / 60::numeric, 2)
            ELSE NULL::numeric
        END AS gap_pace_min_km,
    z.hf_zone_sek[1] AS zeit_unter_zone_1_sek,
    z.hf_zone_sek[7] AS zeit_ueber_zone_5_sek,
    l.atemfrequenz_avg,
    l.atemfrequenz_max,
    l.schrittlaenge_m,
    l.bodenkontakt_pct,
        CASE
            WHEN l.ziel_speed_high_ms > 0::numeric THEN round(1000::numeric / l.ziel_speed_high_ms / 60::numeric, 2)
            ELSE NULL::numeric
        END AS ziel_pace_min,
        CASE
            WHEN l.ziel_speed_low_ms > 0::numeric THEN round(1000::numeric / l.ziel_speed_low_ms / 60::numeric, 2)
            ELSE NULL::numeric
        END AS ziel_pace_max,
        CASE l.ziel_intensitaet
            WHEN 'active'::text THEN 'aktiv'::text
            WHEN 'warmup'::text THEN 'aufwaermen'::text
            WHEN 'cooldown'::text THEN 'auslaufen'::text
            WHEN 'rest'::text THEN 'pause'::text
            WHEN '4'::text THEN 'erholung'::text
            WHEN '5'::text THEN 'intervall'::text
            ELSE l.ziel_intensitaet
        END AS ziel_intensitaet,
    l.wkt_step_index AS workout_schritt,
    st.name AS strecke_name,
    s.ueberdeckung_pct AS strecke_ueberdeckung_pct
   FROM raw.garmin_fit_laps l
     JOIN raw.garmin_fit_session s ON s.activity_id = l.activity_id
     LEFT JOIN views.strecken st ON st.strecke_id = s.strecke_id
     LEFT JOIN views.aktivitaet_sensoren sx ON sx.activity_id = s.activity_id
     LEFT JOIN raw.garmin_fit_zeit_in_zone z ON z.activity_id = l.activity_id AND z.ref_mesg = 19 AND z.ref_index = l.lap_index
  ORDER BY l.activity_id, l.lap_index;

CREATE OR REPLACE VIEW views.training_sessions AS
WITH ga_all AS (
         SELECT g.id,
            g.day,
            g.data,
            substr(g.data ->> 'startLocal'::text, 12, 8) AS start_time,
            (EXISTS ( SELECT 1
                   FROM raw.garmin_hidden h
                  WHERE h.id = g.id AND h.deleted_at IS NULL)) AS hidden,
            (f.start_time AT TIME ZONE 'Europe/Berlin'::text) AS fit_start_lokal,
            f.total_elapsed_time_sec AS fit_elapsed_sec
           FROM raw.garmin_activities g
             LEFT JOIN raw.garmin_fit_session f ON f.activity_id::text = g.id
          WHERE g.deleted_at IS NULL
        ), gfit_match AS (
         SELECT DISTINCT ON (g.id) g.id AS garmin_id,
            e.id AS entry_id,
            (e.data ->> 'act_kcal_calc'::text)::numeric AS act_kcal_calc
           FROM ga_all g
             JOIN raw.entries e ON e.day = g.day AND (e.data ->> 'garminTime'::text) = g.start_time
          WHERE e.deleted_at IS NULL AND (e.data ->> 'source'::text) = 'googlefit'::text
          ORDER BY g.id, e.id
        ), snap_kcal AS (
         SELECT DISTINCT ON ((x.value ->> 'id'::text)) x.value ->> 'id'::text AS act_id,
            (x.value ->> 'kcalGezaehlt'::text)::numeric AS kcal
           FROM raw.daily_snapshots s,
            LATERAL jsonb_array_elements(s.data -> 'activities'::text) x(value)
          WHERE s.deleted_at IS NULL AND jsonb_typeof(s.data -> 'activities'::text) = 'array'::text AND (x.value ->> 'kcalGezaehlt'::text) IS NOT NULL
          ORDER BY (x.value ->> 'id'::text), s.day DESC
        ), zirkel_days AS (
         SELECT DISTINCT e.day
           FROM raw.entries e
          WHERE e.deleted_at IS NULL AND (e.data ->> 'typ'::text) = 'zirkel'::text
        ), base AS (
         SELECT 'garmin_'::text || g.id AS entry_id,
            g.day,
                CASE
                    WHEN (g.data ->> 'garminType'::text) = 'strength_training'::text THEN 'kraft'::text
                    WHEN COALESCE(g.data ->> 'mappedTyp'::text, ''::text) <> ALL (ARRAY[''::text, 'unmapped'::text]) THEN g.data ->> 'mappedTyp'::text
                    ELSE 'sonstiges_garmin'::text
                END AS typ,
            'garmin'::text AS source,
                CASE
                    WHEN ((g.data ->> 'distanceM'::text)::numeric) > 0::numeric THEN round((g.data ->> 'distanceM'::text)::numeric) / 1000::numeric
                    ELSE 0::numeric
                END AS distanz,
                CASE
                    WHEN ((g.data ->> 'durationSec'::text)::numeric) > 0::numeric THEN (((lpad((round((g.data ->> 'durationSec'::text)::numeric)::integer / 3600)::text, 2, '0'::text) || ':'::text) || lpad((round((g.data ->> 'durationSec'::text)::numeric)::integer % 3600 / 60)::text, 2, '0'::text)) || ':'::text) || lpad((round((g.data ->> 'durationSec'::text)::numeric)::integer % 60)::text, 2, '0'::text)
                    ELSE ''::text
                END AS zeit,
            NULL::numeric AS kalorien_device,
                CASE
                    WHEN (g.data ->> 'garminType'::text) = 'strength_training'::text AND sk.kcal IS NULL AND (g.day IN ( SELECT zirkel_days.day
                       FROM zirkel_days)) THEN NULL::numeric
                    ELSE COALESCE(sk.kcal, skg.kcal, m.act_kcal_calc)
                END AS act_kcal_calc,
            (g.data ->> 'steps'::text)::numeric AS steps,
            (g.data ->> 'avgHr'::text)::numeric AS avg_hr,
            (g.data ->> 'maxHr'::text)::numeric AS max_hr,
            (g.data ->> 'garminKcal'::text)::numeric AS garmin_kcal,
            (g.data ->> 'distanceM'::text)::numeric AS g_distance_m,
            (g.data ->> 'durationSec'::text)::numeric AS g_duration_sec,
            (g.data ->> 'aerobicTE'::text)::numeric AS aerobic_te,
            (g.data ->> 'anaerobicTE'::text)::numeric AS anaerobic_te,
            (g.data ->> 'elevationGainM'::text)::numeric AS elevation_gain_m,
            (g.data ->> 'avgSpeedMs'::text)::numeric AS avg_speed_ms,
            (g.data ->> 'avgCadence'::text)::numeric AS avg_cadence,
            (g.data ->> 'maxCadence'::text)::numeric AS max_cadence,
            COALESCE(g.fit_start_lokal, substr(g.data ->> 'startLocal'::text, 1, 19)::timestamp without time zone) AS start_lokal,
                CASE
                    WHEN g.fit_start_lokal IS NOT NULL THEN 'fit'::text
                    WHEN (g.data ->> 'startLocal'::text) IS NOT NULL THEN 'garmin_api'::text
                    ELSE NULL::text
                END AS startzeit_quelle,
            g.fit_elapsed_sec
           FROM ga_all g
             LEFT JOIN gfit_match m ON m.garmin_id = g.id
             LEFT JOIN snap_kcal sk ON sk.act_id = ('garmin_'::text || g.id)
             LEFT JOIN snap_kcal skg ON skg.act_id = m.entry_id
          WHERE NOT g.hidden
        UNION ALL
         SELECT e.id,
            e.day,
            e.data ->> 'typ'::text,
            e.data ->> 'source'::text,
            (e.data ->> 'distanz'::text)::numeric AS "numeric",
            e.data ->> 'zeit'::text,
            (e.data ->> 'kalorien'::text)::numeric AS "numeric",
            (e.data ->> 'act_kcal_calc'::text)::numeric AS "numeric",
            (e.data ->> 'steps'::text)::numeric AS "numeric",
            NULL::numeric AS "numeric",
            NULL::numeric AS "numeric",
            NULL::numeric AS "numeric",
            NULL::numeric AS "numeric",
            NULL::numeric AS "numeric",
            NULL::numeric AS "numeric",
            NULL::numeric AS "numeric",
            NULL::numeric AS "numeric",
            NULL::numeric AS "numeric",
            NULL::numeric AS "numeric",
            NULL::numeric AS "numeric",
                CASE
                    WHEN (e.data ->> 'source'::text) = 'googlefit'::text AND (e.data ->> 'timestamp'::text) ~ '(Z|[+-]\d\d:\d\d)$'::text THEN (((e.data ->> 'timestamp'::text)::timestamp with time zone) AT TIME ZONE 'Europe/Berlin'::text)
                    ELSE NULL::timestamp without time zone
                END AS "case",
                CASE
                    WHEN (e.data ->> 'source'::text) = 'googlefit'::text AND (e.data ->> 'timestamp'::text) ~ '(Z|[+-]\d\d:\d\d)$'::text THEN 'entry_field'::text
                    ELSE NULL::text
                END AS "case",
            NULL::numeric AS "numeric"
           FROM raw.entries e
          WHERE e.deleted_at IS NULL AND ((e.data ->> 'typ'::text) <> ALL (ARRAY['tageslog'::text, 'phonesteps'::text])) AND NOT (EXISTS ( SELECT 1
                   FROM gfit_match m
                  WHERE m.entry_id = e.id))
        ), calc AS (
         SELECT b.entry_id,
            b.day,
            b.typ,
            b.source,
            b.distanz,
            b.zeit,
            b.kalorien_device,
            b.act_kcal_calc,
            b.steps,
            b.avg_hr,
            b.max_hr,
            b.garmin_kcal,
            b.g_distance_m,
            b.g_duration_sec,
            b.aerobic_te,
            b.anaerobic_te,
            b.elevation_gain_m,
            b.avg_speed_ms,
            b.avg_cadence,
            b.max_cadence,
            b.start_lokal,
            b.startzeit_quelle,
            b.fit_elapsed_sec,
            COALESCE(b.g_distance_m, b.distanz * 1000::numeric) AS distance_m,
            COALESCE(b.g_duration_sec,
                CASE
                    WHEN b.zeit ~ '^\d{1,2}:\d{2}:\d{2}$'::text THEN split_part(b.zeit, ':'::text, 1)::numeric * 3600::numeric + split_part(b.zeit, ':'::text, 2)::numeric * 60::numeric + split_part(b.zeit, ':'::text, 3)::numeric
                    ELSE NULL::numeric
                END) AS duration_sec
           FROM base b
        )
 SELECT calc.entry_id,
    calc.day,
    calc.typ,
    calc.source,
    calc.distanz,
    calc.zeit,
    calc.kalorien_device,
    calc.act_kcal_calc,
    calc.steps,
    calc.avg_hr,
    calc.max_hr,
    calc.garmin_kcal,
    calc.distance_m,
    calc.duration_sec,
        CASE
            WHEN (calc.typ = ANY (ARRAY['laufen'::text, 'gehen'::text, 'wandern'::text])) AND calc.distance_m > 0::numeric AND calc.duration_sec > 0::numeric THEN calc.duration_sec / 60.0 / (calc.distance_m / 1000.0)
            ELSE NULL::numeric
        END AS pace_min_km,
        CASE
            WHEN calc.distance_m > 0::numeric AND calc.duration_sec > 0::numeric THEN calc.distance_m / 1000.0 / (calc.duration_sec / 3600.0)
            ELSE NULL::numeric
        END AS speed_kmh,
    calc.aerobic_te,
    calc.anaerobic_te,
    calc.elevation_gain_m,
    calc.avg_speed_ms,
    calc.avg_cadence,
    calc.max_cadence,
    calc.start_lokal,
    calc.start_lokal + COALESCE(calc.fit_elapsed_sec, calc.duration_sec)::double precision * '00:00:01'::interval AS ende_lokal,
    calc.startzeit_quelle,
    sx.hf_quelle,
    sx.laufdynamik_quelle,
    sx.hf_verwertbar,
    sx.laufdynamik_verwertbar,
    sx.notiz,
    w.temp_c_start,
    w.temp_c_mittel,
    w.gefuehlt_c_mittel,
    w.luftfeuchte_pct_mittel,
    w.taupunkt_c_mittel,
    w.wind_kmh_mittel,
    w.boeen_kmh_max,
    w.niederschlag_mm,
    w.bewoelkung_pct_mittel,
        CASE
            WHEN w.quelle = ANY (ARRAY['brightsky_dwd'::text, 'open_meteo'::text]) THEN w.quelle
            ELSE NULL::text
        END AS wetter_quelle,
    ld.uhr_luft_temp_c_mittel,
    ld.uhr_luftfeuchte_pct_mittel,
    ld.vo2max_vorher,
    ld.vo2max_nachher,
    ld.trainingslast,
    ld.erholungszeit_h,
    ld.trainingsnutzen,
    ld.leistungszustand_ende,
    ld.zeit_zone_1_sek,
    ld.zeit_zone_2_sek,
    ld.zeit_zone_3_sek,
    ld.zeit_zone_4_sek,
    ld.zeit_zone_5_sek,
    ld.gap_pace_min_km,
    ld.zeit_laufen_sek,
    ld.zeit_gehen_sek,
    ld.zeit_stehen_sek,
    ld.hf_handgelenk_avg,
    ld.hf_gurt_avg,
    ld.hf_diff_avg,
    fs.strecke_id,
    st.name AS strecke_name,
    fs.ueberdeckung_pct AS strecke_ueberdeckung_pct
   FROM calc
     LEFT JOIN LATERAL ( SELECT x.activity_id,
            x.hf_quelle,
            x.laufdynamik_quelle,
            x.hf_verwertbar,
            x.laufdynamik_verwertbar,
            x.notiz
           FROM views.aktivitaet_sensoren x
          WHERE x.entry_id = calc.entry_id OR calc.startzeit_quelle = 'entry_field'::text AND x.day = calc.day AND abs(EXTRACT(epoch FROM x.start_lokal - calc.start_lokal)) <= 60::numeric
          ORDER BY (x.entry_id = calc.entry_id) DESC, (abs(EXTRACT(epoch FROM x.start_lokal - calc.start_lokal)))
         LIMIT 1) sx ON true
     LEFT JOIN raw.aktivitaet_wetter w ON w.activity_id = sx.activity_id
     LEFT JOIN LATERAL ( SELECT s.uhr_temp_c_mittel AS uhr_luft_temp_c_mittel,
            s.uhr_luftfeuchte_pct_mittel,
            s.vo2max_vorher,
            s.vo2max_nachher,
            s.trainingslast,
            round(s.erholungszeit_min::numeric / 60.0, 1) AS erholungszeit_h,
                CASE s.trainingsnutzen_code
                    WHEN 0 THEN 'kein'::text
                    WHEN 1 THEN 'erholung'::text
                    WHEN 2 THEN 'grundlage'::text
                    WHEN 3 THEN 'tempo'::text
                    WHEN 4 THEN 'schwelle'::text
                    WHEN 5 THEN 'vo2max'::text
                    WHEN 6 THEN 'anaerob'::text
                    WHEN 7 THEN 'sprint'::text
                    ELSE NULL::text
                END AS trainingsnutzen,
            s.leistungszustand_ende,
            z.hf_zone_sek[2] AS zeit_zone_1_sek,
            z.hf_zone_sek[3] AS zeit_zone_2_sek,
            z.hf_zone_sek[4] AS zeit_zone_3_sek,
            z.hf_zone_sek[5] AS zeit_zone_4_sek,
            z.hf_zone_sek[6] AS zeit_zone_5_sek,
                CASE
                    WHEN s.gap_speed_ms > 0::numeric THEN round(1000::numeric / s.gap_speed_ms / 60::numeric, 2)
                    ELSE NULL::numeric
                END AS gap_pace_min_km,
            s.zeit_laufen_sek,
            s.zeit_gehen_sek,
            s.zeit_stehen_sek,
            s.hf_handgelenk_avg,
            s.hf_gurt_avg,
            s.hf_diff_avg
           FROM raw.garmin_fit_session s
             LEFT JOIN raw.garmin_fit_zeit_in_zone z ON z.activity_id = s.activity_id AND z.ref_mesg = 18 AND z.ref_index = 0
          WHERE s.activity_id = sx.activity_id AND s.fit_sport = 'running'::text) ld ON true
     LEFT JOIN raw.garmin_fit_session fs ON fs.activity_id = sx.activity_id
     LEFT JOIN views.strecken st ON st.strecke_id = fs.strecke_id;

CREATE OR REPLACE VIEW views.lauf_effizienz AS
WITH l AS (
         SELECT s.activity_id,
            s.day,
            s.start_time,
            s.strecke_id,
            s.total_distance_m,
            s.total_timer_time_sec,
            s.avg_heart_rate,
            s.total_ascent_m,
            sx.hf_quelle
           FROM raw.garmin_fit_session s
             JOIN views.aktivitaet_sensoren sx ON sx.activity_id = s.activity_id
          WHERE s.fit_sport = 'running'::text AND sx.hf_verwertbar AND s.avg_heart_rate IS NOT NULL AND (COALESCE(s.fit_sub_sport, ''::text) <> ALL (ARRAY['treadmill'::text, 'indoor_running'::text])) AND s.total_distance_m > 0::numeric AND s.total_timer_time_sec > 0::numeric
        ), rec AS (
         SELECT r.activity_id,
            r.distance_m,
            r.heart_rate,
            row_number() OVER (PARTITION BY r.activity_id ORDER BY r.elapsed_sec) AS i,
            count(*) OVER (PARTITION BY r.activity_id) AS n
           FROM raw.garmin_fit_records r
             JOIN l l_1 ON l_1.activity_id = r.activity_id
          WHERE r.distance_m IS NOT NULL AND r.distance_m >= 1000::numeric
        ), km2 AS (
         SELECT rec.activity_id,
            max(rec.n) AS n,
            max(rec.distance_m) FILTER (WHERE rec.i = rec.n) - max(rec.distance_m) FILTER (WHERE rec.i = 1) AS dist,
            avg(rec.heart_rate) AS hf,
            max(rec.distance_m) FILTER (WHERE rec.i = (rec.n / 2)) - max(rec.distance_m) FILTER (WHERE rec.i = 1) AS d1,
            max(rec.distance_m) FILTER (WHERE rec.i = (2 * (rec.n / 2))) - max(rec.distance_m) FILTER (WHERE rec.i = (rec.n / 2 + 1)) AS d2,
            avg(rec.heart_rate) FILTER (WHERE rec.i <= (rec.n / 2)) AS hf1,
            avg(rec.heart_rate) FILTER (WHERE rec.i > (rec.n / 2) AND rec.i <= (2 * (rec.n / 2))) AS hf2
           FROM rec
          GROUP BY rec.activity_id
        ), ef AS (
         SELECT k.activity_id,
            k.n,
            k.dist,
            k.hf,
            k.d1,
            k.d2,
            k.hf1,
            k.hf2,
                CASE
                    WHEN k.n >= 120 AND (k.n / 2) >= 2 AND k.d1 > 0::numeric AND k.hf1 > 0::numeric THEN k.d1 / (k.n / 2)::numeric * 60::numeric / k.hf1
                    ELSE NULL::numeric
                END AS ef1,
                CASE
                    WHEN k.n >= 120 AND (k.n / 2) >= 2 AND k.d2 > 0::numeric AND k.hf2 > 0::numeric THEN k.d2 / (k.n / 2)::numeric * 60::numeric / k.hf2
                    ELSE NULL::numeric
                END AS ef2
           FROM km2 k
        )
 SELECT 'garmin_'::text || l.activity_id AS entry_id,
    l.activity_id,
    l.day,
    (l.start_time AT TIME ZONE 'Europe/Berlin'::text) AS start_lokal,
    l.strecke_id,
    round(l.total_distance_m / 1000::numeric, 2) AS distanz_km,
    round(l.total_timer_time_sec / l.total_distance_m * 1000::numeric / 60::numeric, 2) AS pace_min_km,
    round(l.total_timer_time_sec / l.total_distance_m * 1000::numeric, 1) AS pace_sek_km,
    l.avg_heart_rate AS hf_avg,
    round(ef.hf, 1) AS hf_avg_ab_km2,
    round(l.total_distance_m / l.total_timer_time_sec * 60::numeric / l.avg_heart_rate::numeric, 3) AS effizienz,
        CASE
            WHEN ef.n > 0 AND ef.dist > 0::numeric AND ef.hf > 0::numeric THEN round(ef.dist / ef.n::numeric * 60::numeric / ef.hf, 3)
            ELSE NULL::numeric
        END AS effizienz_ab_km2,
    w.temp_c_mittel,
    w.taupunkt_c_mittel,
        CASE
            WHEN w.quelle = ANY (ARRAY['brightsky_dwd'::text, 'open_meteo'::text]) THEN w.quelle
            ELSE NULL::text
        END AS wetter_quelle,
    l.total_ascent_m AS hm_auf,
        CASE
            WHEN ef.ef1 > 0::numeric AND ef.ef2 > 0::numeric THEN round((ef.ef1 - ef.ef2) / ef.ef1 * 100::numeric, 1)
            ELSE NULL::numeric
        END AS drift_pct,
    l.hf_quelle,
    st.name AS strecke_name
   FROM l
     LEFT JOIN ef ON ef.activity_id = l.activity_id
     LEFT JOIN raw.aktivitaet_wetter w ON w.activity_id = l.activity_id
     LEFT JOIN views.strecken st ON st.strecke_id = l.strecke_id;

GRANT SELECT ON views.lauf_kilometer TO fuelofit_ro;
GRANT SELECT ON views.aktivitaet_runden TO fuelofit_ro;
GRANT SELECT ON views.training_sessions TO fuelofit_ro;
GRANT SELECT ON views.lauf_effizienz TO fuelofit_ro;
