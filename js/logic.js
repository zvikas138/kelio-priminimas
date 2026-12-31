// Kelionių, būsenų ir priminimų logika. Čia nėra nei ekrano, nei saugyklos – todėl lengva testuoti.
import { RULES, LINKS, DEFAULTS, RETURN_DRIVE_MINUTES, TEST_AFTER_MINUTES } from './config.js';
import { MIN, HOUR, toMs, partsAt, addDays, today, nextSunday } from './time.js';

export const STATUSES = ['buy', 'bought', 'activated', 'done'];
export const STATUS_LABEL = {
  buy: 'Reikia pirkti', bought: 'Nupirktas', activated: 'Aktyvuotas', done: 'Baigta',
};

export function newState() {
  return {
    v: 1,
    car: null,                       // { name, plate, category }
    settings: {
      depart: DEFAULTS.depart, ret: DEFAULTS.ret, buyTime: DEFAULTS.buyTime,
      activateMin: DEFAULTS.activateMin, checkMin: DEFAULTS.checkMin,
      weeklyTime: DEFAULTS.weeklyTime, method: '',
    },
    routes: [DEFAULTS.route],        // pirmas – numatytasis
    trips: [],
    loaded: {},                      // uid → { start, title, desc }: kas jau yra telefono kalendoriuje
    weekly: null,                    // { time }: ar įkeltas sekmadienio priminimas
    pending: null,                   // įkėlimas, laukiantis patvirtinimo „ar pasirodė kalendoriuje?“
  };
}

export const mustPay = (state) => !!state.car && RULES.payingCategories.includes(state.car.category);

/* ---------- Maršrutai ---------- */

export const cleanRoute = (name) =>
  name.split(/\s*[-–—]\s*/).map((s) => s.trim()).filter(Boolean).join('–');

export function isRound(route) {
  const s = route.split('–');
  return s.length > 2 && s[0] === s[s.length - 1];
}

export function splitRoute(route) {
  const s = route.split('–');
  if (isRound(route)) {
    const mid = Math.floor(s.length / 2);
    return [s.slice(0, mid + 1).join('–'), s.slice(mid).join('–')];
  }
  return [route, [...s].reverse().join('–')];
}

/* ---------- Kelionės ---------- */

export function addTrip(state, date, over = {}) {
  const { depart, ret } = { ...state.settings, ...over };
  // Pastovus ID: ta pati diena visada gauna tą patį, todėl kalendoriaus UID nesikeičia.
  let id = date;
  for (let n = 2; state.trips.some((t) => t.id === id); n++) id = `${date}-${n}`;
  const trip = {
    id, date, depart, ret,
    retDate: ret && ret <= depart ? addDays(date, 1) : date,
    route: state.routes[0], status: 'buy',
    boughtAt: null, activatedAt: null, doneAt: null, price: null,
    ...over,
  };
  state.trips.push(trip);
  sortTrips(state);
  return trip;
}

export function sortTrips(state) {
  const key = (t) => `${t.date} ${t.depart} ${t.id}`;
  state.trips.sort((a, b) => (key(a) < key(b) ? -1 : 1));
}

export function removeTrip(state, id) {
  state.trips = state.trips.filter((t) => t.id !== id);
}

export const departMs = (t) => toMs(t.date, t.depart);
export const returnMs = (t) => (t.ret ? toMs(t.retDate, t.ret) : null);

// Vienas paspaudimas kalendoriuje. Grąžina: 'added' | 'removed' | 'edit' | 'past'
export function toggleDay(state, date, now) {
  const trips = state.trips.filter((t) => t.date === date);
  if (!trips.length) {
    if (date < today(now)) return 'past';
    addTrip(state, date);
    return 'added';
  }
  if (trips.length > 1 || trips[0].status !== 'buy' || date < today(now)) return 'edit';
  removeTrip(state, trips[0].id);
  return 'removed';
}

const STAMP = { bought: 'boughtAt', activated: 'activatedAt', done: 'doneAt' };

export function advance(trip, now) {
  const next = STATUSES[STATUSES.indexOf(trip.status) + 1];
  if (!next) return;
  trip.status = next;
  trip[STAMP[next]] = now;
}

export function undo(trip) {
  const i = STATUSES.indexOf(trip.status);
  if (i <= 0) return;
  trip[STAMP[trip.status]] = null;
  trip.status = STATUSES[i - 1];
}

/* ---------- Terminai ---------- */

// 24 tikros valandos, todėl keičiantis laikui rodoma valanda gali skirtis nuo aktyvavimo valandos.
export const validUntil = (t) =>
  (t.activatedAt ? t.activatedAt + RULES.ticketValidHours * HOUR : null);

export const ticketExpired = (t, now) => t.status === 'activated' && now >= validUntil(t);

export function activateBy(t) {
  if (!t.boughtAt) return null;
  const { date, time } = partsAt(t.boughtAt);
  return toMs(addDays(date, RULES.activateWithinDays), time);
}

export const purchaseLapsed = (t, now) => t.status === 'bought' && now > activateBy(t);

// Ar grįžimas telpa į 24 val.? Kol neaktyvuota – skaičiuojama nuo priminimo aktyvuoti laiko.
export function returnFits(t, settings) {
  const end = returnMs(t);
  if (end === null) return true;
  const start = t.activatedAt ?? departMs(t) - settings.activateMin * MIN;
  return end <= start + RULES.ticketValidHours * HOUR;
}

// Paverčia vieną per ilgą kelionę dviem: kiekvienai – savas bilietas ir priminimai.
export function splitTrip(state, trip) {
  const [out, back] = splitRoute(trip.route);
  const start = partsAt(Math.max(returnMs(trip) - RETURN_DRIVE_MINUTES * MIN, departMs(trip)));
  if (trip.status === 'buy') trip.route = out; // nupirkto bilieto maršruto nekeičiame
  trip.ret = '';
  trip.retDate = trip.date;
  return addTrip(state, start.date, { depart: start.time, ret: '', retDate: start.date, route: back });
}

/* ---------- Ką rodyti pagrindiniame ekrane ---------- */

export function currentTrips(state, now) {
  const d = today(now);
  return state.trips.filter((t) => t.status !== 'done'
    && (t.date === d || (t.date < d && (t.status === 'activated' || t.retDate >= d))));
}

export const nextTrip = (state, now) =>
  state.trips.find((t) => t.date > today(now) && t.status !== 'done');

// „Važiuoju dabar“: tinkama šiandienos kelionė arba nauja.
export function tripForNow(state, now) {
  const usable = currentTrips(state, now).filter((t) => !ticketExpired(t, now) && !purchaseLapsed(t, now));
  const found = usable.find((t) => t.status === 'activated') || usable[0];
  if (found) return { trip: found, created: false };
  const { date, time } = partsAt(now);
  const ret = state.settings.ret > time ? state.settings.ret : '';
  return { trip: addTrip(state, date, { depart: time, ret, retDate: date }), created: true };
}

/* ---------- Priminimai ---------- */

const uid = (id) => `${id}@kelio-priminimas`;

export function tripEvents(trip, settings) {
  const round = isRound(trip.route);
  const start = departMs(trip);
  const desc = `Maršrutas: ${trip.route}\nIšvykimas: ${trip.date} ${trip.depart}\n${LINKS.info}`;
  return [
    {
      kind: 'buy', start: toMs(addDays(trip.date, -1), settings.buyTime),
      title: `Nupirk bilietą ${trip.route}.${round ? ' Patikrink, ar įtrauktas grįžimas' : ''}`,
    },
    { kind: 'activate', start: start - settings.activateMin * MIN, title: 'Aktyvuok Via Toll bilietą' },
    { kind: 'check', start: start - settings.checkMin * MIN, title: 'Ar bilietas tikrai aktyvuotas?' },
  ].map((e) => ({ ...e, uid: uid(`${trip.id}-${e.kind}`), desc }));
}

const same = (a, b) => a.start === b.start && a.title === b.title && a.desc === b.desc;

// Palygina, kas turi būti kalendoriuje, su tuo, kas jau įkelta.
export function calendarDiff(state, now) {
  const wanted = {};
  if (mustPay(state)) {
    for (const t of state.trips) {
      for (const e of tripEvents(t, state.settings)) wanted[e.uid] = { ...e, status: t.status };
    }
  }
  const toDelete = Object.entries(state.loaded)
    .filter(([id, e]) => e.start > now && !(wanted[id] && same(wanted[id], e)))
    .map(([id, e]) => ({ uid: id, ...e, replace: !!wanted[id] }))
    .sort((a, b) => a.start - b.start);

  const needed = (e) => (e.kind === 'buy' ? e.status === 'buy' : e.status === 'buy' || e.status === 'bought');
  const toAdd = Object.values(wanted)
    .filter((e) => e.start > now && !state.loaded[e.uid] && needed(e))
    .map(({ status, ...e }) => e)
    .sort((a, b) => a.start - b.start);
  return { toDelete, toAdd };
}

export function confirmDeleted(state, now) {
  for (const e of calendarDiff(state, now).toDelete) delete state.loaded[e.uid];
}

export function confirmLoaded(state) {
  const p = state.pending;
  if (p?.kind === 'trips') {
    for (const { uid: id, start, title, desc } of p.events) state.loaded[id] = { start, title, desc };
  }
  if (p?.kind === 'weekly') state.weekly = { time: p.time };
  state.pending = null;
}

// Sekmadienio priminimas: 'none' | 'ok' | 'delete'
export function weeklyStatus(state) {
  if (!state.weekly) return 'none';
  return mustPay(state) && state.weekly.time === state.settings.weeklyTime ? 'ok' : 'delete';
}

export function weeklyEvent(settings, now) {
  const date = nextSunday(now, settings.weeklyTime);
  return {
    uid: uid('kas-savaite'), start: toMs(date, settings.weeklyTime), weekly: true,
    title: 'Pažymėk kitos savaitės keliones',
    desc: `Atidaryk „Kelių priminimas“ iš telefono pradžios ekrano.\n${LINKS.info}`,
  };
}

export function testEvent(now) {
  const start = Math.ceil(now / MIN) * MIN + TEST_AFTER_MINUTES * MIN;
  return {
    uid: uid(`bandymas-${start / MIN}`), start,
    title: 'Bandomasis priminimas – veikia!',
    desc: `Jei tai matai, priminimai veikia. Šį įrašą gali ištrinti.\n${LINKS.info}`,
  };
}
