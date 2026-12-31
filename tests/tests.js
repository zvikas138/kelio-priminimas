// Testai: atidaryk tests/index.html naršyklėje. Laikai tikrinami prieš ranka paskaičiuotas UTC reikšmes.
import * as T from '../js/time.js';
import * as L from '../js/logic.js';
import { buildIcs, googleLink } from '../js/ics.js';
import { historyMonths, parsePrice, exportText, importText } from '../js/history.js';

const results = [];
function test(name, fn) {
  try { fn(); results.push([true, name]); } catch (e) { results.push([false, `${name}: ${e.message}`]); }
}
function eq(a, b) {
  const [x, y] = [JSON.stringify(a), JSON.stringify(b)];
  if (x !== y) throw new Error(`gauta ${x}, tikėtasi ${y}`);
}
const utc = (s) => Date.parse(s);
const iso = (ms) => new Date(ms).toISOString().slice(0, 16);
function state(category = 'N1') {
  const s = L.newState();
  s.car = { name: 'Testinis', plate: 'AAA000', category };
  return s;
}
const NOW = utc('2027-01-04T08:00:00Z'); // pirmadienis, 10:00 Vilniuje
const load = (s, now = NOW) => {
  s.pending = { kind: 'trips', events: L.calendarDiff(s, now).toAdd };
  L.confirmLoaded(s);
};

/* 24 val. galiojimas */
test('24 val. per vidurnaktį', () => {
  const t = L.addTrip(state(), '2027-01-05');
  L.advance(t, NOW); L.advance(t, T.toMs('2027-01-05', '23:30'));
  eq(T.partsAt(L.validUntil(t)), { date: '2027-01-06', time: '23:30' });
  eq(L.ticketExpired(t, T.toMs('2027-01-06', '23:29')), false);
  eq(L.ticketExpired(t, T.toMs('2027-01-06', '23:30')), true);
});
test('24 val. keičiantis į vasaros laiką (2027-03-28)', () => {
  const t = L.addTrip(state(), '2027-03-27');
  L.advance(t, NOW); L.advance(t, T.toMs('2027-03-27', '12:00'));
  eq(T.partsAt(L.validUntil(t)), { date: '2027-03-28', time: '13:00' });
});
test('24 val. keičiantis į žiemos laiką (2027-10-31)', () => {
  const t = L.addTrip(state(), '2027-10-30');
  L.advance(t, NOW); L.advance(t, T.toMs('2027-10-30', '12:00'));
  eq(T.partsAt(L.validUntil(t)), { date: '2027-10-31', time: '11:00' });
});
test('Vilniaus laikas → UTC žiemą, vasarą ir per persukimą', () => {
  eq(iso(T.toMs('2027-01-05', '07:00')), '2027-01-05T05:00');
  eq(iso(T.toMs('2027-07-05', '07:00')), '2027-07-05T04:00');
  eq(iso(T.toMs('2027-03-28', '02:59')), '2027-03-28T00:59');
  eq(iso(T.toMs('2027-03-28', '03:30')), '2027-03-28T01:30'); // tokio laiko nėra → 04:30
  eq(iso(T.toMs('2027-03-28', '04:00')), '2027-03-28T01:00');
  eq(iso(T.toMs('2027-10-31', '03:30')), '2027-10-31T00:30'); // pirmoji iš dviejų 03:30
  eq(iso(T.toMs('2027-10-31', '04:00')), '2027-10-31T02:00');
});
test('Grįžimas: lygiai 24 val. telpa, minute ilgiau – ne', () => {
  const s = state();
  const t = L.addTrip(s, '2027-01-05', { depart: '07:00', retDate: '2027-01-06', ret: '06:30' });
  eq(L.returnFits(t, s.settings), true); // aktyvuojama 06:30
  t.ret = '06:31';
  eq(L.returnFits(t, s.settings), false);
});
test('Grįžimas per persukimo naktį skaičiuojamas tikromis valandomis', () => {
  const s = state();
  const spring = L.addTrip(s, '2027-03-27', { retDate: '2027-03-28', ret: '07:30' });
  eq(L.returnFits(spring, s.settings), true);  // 06:30 → 07:30 = 24 val.
  const autumn = L.addTrip(s, '2027-10-30', { retDate: '2027-10-31', ret: '06:00' });
  eq(L.returnFits(autumn, s.settings), false); // 06:30 → 06:00 = 24 val. 30 min.
});
test('Vėluojant aktyvuoti grįžimas skaičiuojamas nuo tikro aktyvavimo', () => {
  const s = state();
  const t = L.addTrip(s, '2027-01-05', { retDate: '2027-01-06', ret: '08:00' });
  eq(L.returnFits(t, s.settings), false);
  L.advance(t, NOW); L.advance(t, T.toMs('2027-01-05', '08:00'));
  eq(L.returnFits(t, s.settings), true);
});
test('30 dienų aktyvavimui', () => {
  const t = L.addTrip(state(), '2027-03-01');
  L.advance(t, T.toMs('2027-01-31', '19:00'));
  eq(T.partsAt(L.activateBy(t)), { date: '2027-03-02', time: '19:00' });
  eq(L.purchaseLapsed(t, T.toMs('2027-03-02', '19:01')), true);
});

/* Mėnesių riba */
test('Mėnesių ir metų riba', () => {
  eq(T.addDays('2027-01-31', 1), '2027-02-01');
  eq(T.addDays('2028-03-01', -1), '2028-02-29');
  eq(T.addMonths('2027-12', 1), '2028-01');
  eq(T.addMonths('2027-01', -1), '2026-12');
  eq(T.monthDays('2027-02').length, 28);
  eq(T.monthDays('2027-03').at(-1), '2027-03-31');
  eq(T.weekday('2027-02-01'), 0);
});
test('Mėnesio 1 d. kelionės pirkimo priminimas – paskutinę ankstesnio mėnesio dieną', () => {
  const s = state();
  const [buy] = L.tripEvents(L.addTrip(s, '2027-03-01'), s.settings);
  eq(T.partsAt(buy.start), { date: '2027-02-28', time: '19:00' });
});
test('Naktinė kelionė gauna kitos dienos grįžimą', () => {
  eq(L.addTrip(state(), '2027-01-31', { depart: '22:00', ret: '05:00' }).retDate, '2027-02-01');
});

/* .ics */
test('.ics laikai, tekstai ir įspėjimai', () => {
  const s = state();
  L.addTrip(s, '2027-01-05');
  const raw = buildIcs(L.calendarDiff(s, NOW).toAdd, NOW);
  const ics = raw.replace(/\r\n /g, '');
  eq(ics.match(/DTSTART:.*/g).map((x) => x.trim()),
    ['DTSTART:20270104T170000Z', 'DTSTART:20270105T043000Z', 'DTSTART:20270105T045000Z']);
  eq(ics.match(/^SUMMARY:.*/gm).map((x) => x.trim()), [
    'SUMMARY:Nupirk bilietą Kaunas–Vilnius–Kaunas. Patikrink\\, ar įtrauktas grįžimas',
    'SUMMARY:Aktyvuok Via Toll bilietą', 'SUMMARY:Ar bilietas tikrai aktyvuotas?']);
  eq(ics.match(/TRIGGER:PT0S/g).length, 3);
  eq(ics.includes('https://viatoll.lt/'), true);
  eq(raw.split('\r\n').every((l) => new TextEncoder().encode(l).length <= 75), true);
  eq(/[^\r]\n/.test(raw), false);
  eq(ics.includes('AAA000'), false); // numeris į kalendorių nepatenka
});
test('Išvykimas po persukimo: priminimai tikru laiku', () => {
  const s = state();
  const e = L.tripEvents(L.addTrip(s, '2027-03-28'), s.settings);
  eq(e.map((x) => iso(x.start)), ['2027-03-27T17:00', '2027-03-28T03:30', '2027-03-28T03:50']);
});
test('Sekmadienio įvykis kartojasi Vilniaus laiku', () => {
  const s = state();
  const ics = buildIcs([L.weeklyEvent(s.settings, NOW)], NOW);
  eq(ics.includes('DTSTART;TZID=Europe/Vilnius:20270110T180000'), true);
  eq(ics.includes('RRULE:FREQ=WEEKLY;BYDAY=SU'), true);
  eq(ics.includes('BEGIN:VTIMEZONE'), true);
  eq(T.nextSunday(T.toMs('2027-01-10', '18:00'), '18:00'), '2027-01-17');
});
test('Bandomasis priminimas – po 5–6 min.', () => {
  const now = NOW + 12_345;
  const wait = L.testEvent(now).start - now;
  eq(wait >= 5 * T.MIN && wait <= 6 * T.MIN, true);
});
test('Google nuoroda', () => {
  const s = state();
  const u = new URL(googleLink(L.tripEvents(L.addTrip(s, '2027-01-05'), s.settings)[1]));
  eq(u.searchParams.get('dates'), '20270105T043000Z/20270105T043500Z');
  eq(u.searchParams.get('text'), 'Aktyvuok Via Toll bilietą');
});

/* Dublikatai, pakeitimai, atšaukimai */
test('Įkeltos dienos antrą kartą nesiūlomos, naujos – siūlomos', () => {
  const s = state();
  L.addTrip(s, '2027-01-05'); load(s);
  eq(L.calendarDiff(s, NOW), { toDelete: [], toAdd: [] });
  L.addTrip(s, '2027-01-08');
  eq(L.calendarDiff(s, NOW).toAdd.map((e) => e.uid), ['buy', 'activate', 'check']
    .map((k) => `2027-01-08-${k}@kelio-priminimas`));
});
test('Nuėmus ir vėl pažymėjus tą pačią dieną nieko keisti nereikia (pastovūs UID)', () => {
  const s = state();
  eq(L.toggleDay(s, '2027-01-05', NOW), 'added'); load(s);
  eq(L.toggleDay(s, '2027-01-05', NOW), 'removed');
  eq(L.calendarDiff(s, NOW).toDelete.length, 3);
  L.toggleDay(s, '2027-01-05', NOW);
  eq(L.calendarDiff(s, NOW), { toDelete: [], toAdd: [] });
});
test('Atšaukta diena: rodomi trys trintini įrašai, patvirtinus dingsta', () => {
  const s = state();
  L.addTrip(s, '2027-01-05'); L.addTrip(s, '2027-01-07'); load(s);
  L.removeTrip(s, '2027-01-05');
  const { toDelete, toAdd } = L.calendarDiff(s, NOW);
  eq(toDelete.map((e) => [e.uid.startsWith('2027-01-05-'), e.replace]), [[true, false], [true, false], [true, false]]);
  eq(toAdd, []);
  L.confirmDeleted(s, NOW);
  eq(L.calendarDiff(s, NOW), { toDelete: [], toAdd: [] });
});
test('Pakeistas laikas: pirma trinama, tada įkeliama iš naujo', () => {
  const s = state();
  const t = L.addTrip(s, '2027-01-05'); load(s);
  t.depart = '09:00';
  eq(L.calendarDiff(s, NOW).toDelete.every((e) => e.replace), true);
  eq(L.calendarDiff(s, NOW).toAdd, []);
  L.confirmDeleted(s, NOW);
  eq(L.calendarDiff(s, NOW).toAdd.map((e) => iso(e.start)),
    ['2027-01-04T17:00', '2027-01-05T06:30', '2027-01-05T06:50']);
});
test('Praėję priminimai nekuriami ir trinti neprašoma', () => {
  const s = state();
  L.addTrip(s, '2027-01-05');
  const evening = T.toMs('2027-01-04', '20:00');
  eq(L.calendarDiff(s, evening).toAdd.length, 2);
  load(s);
  L.removeTrip(s, '2027-01-05');
  eq(L.calendarDiff(s, T.toMs('2027-01-05', '08:00')).toDelete, []);
});
test('Nupirkus bilietą pirkimo priminimas nebekuriamas', () => {
  const s = state();
  L.advance(L.addTrip(s, '2027-01-05'), NOW);
  eq(L.calendarDiff(s, NOW).toAdd.map((e) => e.kind), ['activate', 'check']);
});
test('M1: priminimų nėra, seni – trintini', () => {
  const s = state('M1');
  L.addTrip(s, '2027-01-05');
  eq(L.calendarDiff(s, NOW).toAdd, []);
  s.car.category = 'N1'; load(s); s.car.category = 'M1';
  eq(L.calendarDiff(s, NOW).toDelete.length, 3);
});
test('Sekmadienio priminimas įkeliamas kartą; pakeitus laiką – trinti', () => {
  const s = state();
  eq(L.weeklyStatus(s), 'none');
  s.pending = { kind: 'weekly', time: '18:00', events: [] };
  L.confirmLoaded(s);
  eq(L.weeklyStatus(s), 'ok');
  s.settings.weeklyTime = '19:00';
  eq(L.weeklyStatus(s), 'delete');
});

/* Būsenos ir kelionės */
test('Būsenos pirmyn ir atgal su laiku', () => {
  const t = L.addTrip(state(), '2027-01-05');
  L.advance(t, 1); L.advance(t, 2); L.advance(t, 3); L.advance(t, 4);
  eq([t.status, t.boughtAt, t.activatedAt, t.doneAt], ['done', 1, 2, 3]);
  L.undo(t); L.undo(t);
  eq([t.status, t.boughtAt, t.activatedAt, t.doneAt], ['bought', 1, null, null]);
});
test('Nupirktos kelionės vienu paspaudimu ištrinti negalima', () => {
  const s = state();
  L.advance(L.addTrip(s, '2027-01-05'), NOW);
  eq(L.toggleDay(s, '2027-01-05', NOW), 'edit');
  eq(L.toggleDay(s, '2027-01-03', NOW), 'past');
});
test('Per ilga kelionė padalijama į dvi su savais priminimais', () => {
  const s = state();
  const t = L.addTrip(s, '2027-01-05', { retDate: '2027-01-07', ret: '18:00' });
  const back = L.splitTrip(s, t);
  eq([t.route, t.ret, back.route, back.date, back.depart],
    ['Kaunas–Vilnius', '', 'Vilnius–Kaunas', '2027-01-07', '16:00']);
  eq(L.calendarDiff(s, NOW).toAdd.length, 6);
  eq(L.tripEvents(back, s.settings)[0].title, 'Nupirk bilietą Vilnius–Kaunas.');
});
test('„Važiuoju dabar“: naudoja šiandienos kelionę, kitaip sukuria', () => {
  const s = state();
  const a = L.tripForNow(s, NOW);
  eq([a.created, a.trip.date, a.trip.depart, a.trip.status], [true, '2027-01-04', '10:00', 'buy']);
  eq(L.tripForNow(s, NOW).created, false);
  a.trip.status = 'done';
  const b = L.tripForNow(s, NOW);
  eq([b.created, b.trip.id], [true, '2027-01-04-2']);
});
test('Aktyvuotas bilietas po vidurnakčio lieka pagrindiniame ekrane', () => {
  const s = state();
  const t = L.addTrip(s, '2027-01-04');
  L.advance(t, NOW); L.advance(t, NOW);
  eq(L.currentTrips(s, T.toMs('2027-01-05', '01:00')).length, 1);
});
test('Maršruto užrašas suvienodinamas', () => {
  eq(L.cleanRoute(' Kaunas - Klaipėda-Kaunas '), 'Kaunas–Klaipėda–Kaunas');
});

/* Istorija ir atsarginė kopija */
test('Kaina ir mėnesio suma', () => {
  eq([parsePrice('12,50'), parsePrice(' 7 € '), parsePrice('')], [12.5, 7, null]);
  eq(Number.isNaN(parsePrice('abc')), true);
  const s = state();
  L.addTrip(s, '2026-12-30', { price: 0.1 });
  L.addTrip(s, '2026-12-31', { price: 0.2, status: 'done' });
  L.addTrip(s, '2027-01-02', { price: 5 });
  L.addTrip(s, '2027-01-20'); // būsima ir nenupirkta – istorijoje nerodoma
  eq(historyMonths(s, NOW).map((m) => [m.month, m.trips.length, m.sum]), [['2027-01', 1, 5], ['2026-12', 2, 0.3]]);
});
test('Atsarginė kopija atkuriama be nuostolių', () => {
  const s = state();
  L.addTrip(s, '2027-01-05'); load(s);
  eq(importText(exportText(s)), s);
  eq(L.calendarDiff(importText(exportText(s)), NOW).toAdd, []);
});
test('Netinkama atsarginė kopija atmetama', () => {
  for (const bad of ['ne json', '{}', '[]', '{"v":1,"trips":[{"id":"x"}]}']) {
    let threw = false;
    try { importText(bad); } catch { threw = true; }
    eq(threw, true);
  }
});

/* Rezultatai */
const failed = results.filter(([ok]) => !ok).length;
document.title = failed ? `KLAIDŲ: ${failed}` : 'Visi testai pavyko';
document.getElementById('sum').textContent = failed
  ? `Nepavyko: ${failed} iš ${results.length}` : `Visi testai pavyko (${results.length})`;
for (const [ok, name] of results) {
  const li = document.createElement('li');
  li.textContent = `${ok ? '✓' : '✗ KLAIDA'} ${name}`;
  document.getElementById('out').append(li);
}
