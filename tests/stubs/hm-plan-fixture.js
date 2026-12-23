// 073: baut das Dokument users/{uid}/plans/{planId} aus der kompakten Wochenliste (Aufgabe 073, Abschnitt 2/3).
// Genutzt von run-073-hm-plan.js (Test) und einmalig zum Anlegen des Plans.
const L = 'L';
const T = (km, pace) => ({ km, pace });
const I = (wdh, km, pace, trabKm) => ({ wdh, km, pace, trabKm });
// [Montag, Phase, Di-Teile, Do km, Sa km, Summe laut Vorgabe, Sa-Teile]
const WOCHEN = [
  ['2027-01-04', 'Basis', [T(3, L), T(4, '4:40'), T(3, L)], 8, 14, 32],
  ['2027-01-11', 'Basis', [T(3, L), T(5, '4:40'), T(3, L)], 8, 15, 34],
  ['2027-01-18', 'Basis', [T(2, L), I(2, 3, '4:35', 1), T(2, L)], 8, 16, 35],
  ['2027-01-25', 'Entlastung', [T(3, L), T(3, '4:40'), T(2, L)], 6, 13, 27],
  ['2027-02-01', 'Aufbau', [T(2, L), I(3, 2, '4:30', 1), T(1, L)], 8, 16, 35],
  ['2027-02-08', 'Aufbau', [T(2, L), I(3, 3, '4:30', 0.5), T(1, L)], 8, 17, 38],
  ['2027-02-15', 'Aufbau', [T(2, L), I(2, 4, '4:30', 1), T(1, L)], 8, 18, 38, [T(15, L), T(3, '4:30')]],
  ['2027-02-22', 'Entlastung', [T(3, L), T(3, '4:30'), T(2, L)], 6, 15, 29],
  ['2027-03-01', 'Spezifisch', [T(2, L), I(2, 5, '4:30', 1), T(1, L)], 8, 16, 38],
  ['2027-03-08', 'Spezifisch', [T(2, L), T(8, '4:30'), T(1, L)], 8, 18, 37],
  ['2027-03-15', 'Test', [T(2, L), T(10, 'MAX'), T(1, L)], 6, 16, 35],
  ['2027-03-22', 'Taper', [T(2, L), I(2, 3, 'RT', 1), T(1, L)], 6, 12, 28],
  ['2027-03-29', 'Rennwoche', [T(2, L), T(3, 'RT'), T(2, L)], 5, null, 12],
];
const DI_KM = [10, 11, 11, 8, 11, 13, 12, 8, 14, 11, 13, 10, 7]; // laut Vorgabe, zum Gegenprüfen der Teile

const teileKm = teile => teile.reduce((s, t) => s + (t.wdh || 1) * t.km + ((t.wdh || 1) - 1) * (t.trabKm || 0), 0);

function buildHmPlan({ rennen = 'Halbmarathon' } = {}) {
  const x = (typ, variant, wdh, metClass, extra) => ({ typ, variant, mode: 'reps', holdSec: 0, wdh, pauseSec: 10, perSide: false, metClass, ...extra });
  const squat = extra => x('custom_split_squats', '', 16, 'intensiv', extra);
  const push = x('pushups', 'Weit', 25, 'intensiv');
  const seitlich = x('terraband_knie', 'Seitlich', 24, 'mittel');
  const gerade = x('terraband_knie', 'Gerade', 24, 'mittel');
  const z = (titel, runden, uebungen) => ({ titel, runden, pauseSec: 150, prepSec: 10, sideSwitchSec: 5, uebungen });
  const mitGewicht = { gewichtAusPlan: true }; // kg kommt aus splitSquatKg
  const vorlagen = {
    schwer: z('Schwer', 5, [squat(mitGewicht), push, seitlich, gerade]),
    mittel_mit: z('Mittel mit Gewicht', 3, [squat(mitGewicht), push, seitlich, gerade]),
    mittel_ohne: z('Mittel ohne Gewicht', 3, [squat(), push, seitlich, gerade]),
    leicht: z('Leicht', 5, [push, seitlich, gerade]),
    oberkoerper: z('Nur Oberkörper', 3, [push]),
  };
  const wochen = {};
  WOCHEN.forEach(([montag, phase, di, doKm, saKm, , saTeile], i) => {
    const nr = i + 1, id = tag => `hm27_w${String(nr).padStart(2, '0')}_${tag}`;
    const lauf = (tag, art, titel, distanzKm, vorgabe, teile) => [{ id: id(tag), typ: 'laufen', art, titel, distanzKm, vorgabe, ...(teile ? { teile } : {}) }];
    const zirkel = (tag, vorlage) => vorlage ? [{ id: id(tag), typ: 'zirkel', art: 'zirkel', vorlage }] : [];
    const test = di.some(t => t.pace === 'MAX');
    const kraft = nr <= 4 ? ['mittel_mit', 'schwer', 'leicht'] : nr <= 11 ? ['mittel_ohne', 'schwer', 'leicht']
      : nr === 12 ? ['leicht', 'schwer', 'leicht'] : ['oberkoerper', 'oberkoerper', null];
    if (Math.abs(teileKm(di) - DI_KM[i]) > 1e-9) throw new Error('Di-Teile Woche ' + nr);
    wochen[montag] = {
      nr, phase,
      mo: zirkel('mo', kraft[0]),
      di: lauf('di', 'lauf', test ? '10-km-Test' : di.some(t => t.wdh) ? 'Intervalle' : 'Tempolauf', DI_KM[i], test ? {} : { gap: true, pulsMax: 170, pulsCirca: true }, di),
      mi: zirkel('mi', kraft[1]),
      do: lauf('do', 'lauf', 'Lockerer Lauf', doKm, { paceVon: '5:15', paceBis: '5:25', pulsMax: 145 }),
      fr: zirkel('fr', kraft[2]),
      sa: saKm ? lauf('sa', 'lauf', 'Langer Lauf', saKm, { paceVon: '5:05', paceBis: '5:20', pulsMax: 150 }, saTeile) : [],
      so: nr === 13 ? lauf('so', 'rennen', rennen, 21.1, { pace: 'RT' }) : [],
    };
  });
  return {
    v: 1, name: 'Halbmarathon-Vorbereitung', rennen, start: '2027-01-04', ende: '2027-04-04', renntag: '2027-04-04',
    renntempo: '4:30', aktiv: true, ersetzt: { typen: ['laufen'], zirkelTage: ['mo', 'mi', 'fr'] },
    splitSquatKg: [{ ab: '2027-01-04', kg: 14 }], vorlagen, wochen, stand: {}, manuell: {},
  };
}
module.exports = { buildHmPlan, WOCHEN };
