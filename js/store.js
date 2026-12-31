// Duomenys saugomi tik šiame telefone (localStorage). Niekur nesiunčiami.
import { newState, STATUSES, sortTrips } from './logic.js';

export const KEY = 'kelio-priminimas:v1';

// Patikrina ir papildo įkeltus duomenis; netinkamiems meta klaidą.
export function normalize(data) {
  const base = newState();
  const isObj = (x) => x && typeof x === 'object' && !Array.isArray(x);
  if (!isObj(data) || data.v !== 1 || !Array.isArray(data.trips)) throw new Error('Netinkamas failas');
  const date = /^\d{4}-\d\d-\d\d$/, time = /^\d\d:\d\d$/;
  const okTrip = (t) => isObj(t) && typeof t.id === 'string' && date.test(t.date) && time.test(t.depart)
    && date.test(t.retDate) && (t.ret === '' || time.test(t.ret))
    && typeof t.route === 'string' && STATUSES.includes(t.status)
    && ['boughtAt', 'activatedAt', 'doneAt', 'price'].every((k) => t[k] == null || Number.isFinite(t[k]));
  if (!data.trips.every(okTrip)) throw new Error('Netinkama kelionė');
  const s = { ...base, ...data, settings: { ...base.settings, ...data.settings } };
  if (!Array.isArray(s.routes) || !s.routes.length || !s.routes.every((r) => typeof r === 'string')) {
    s.routes = base.routes;
  }
  for (const k of ['depart', 'ret', 'buyTime', 'weeklyTime']) {
    if (!time.test(s.settings[k])) s.settings[k] = base.settings[k];
  }
  for (const k of ['activateMin', 'checkMin']) {
    if (!(s.settings[k] >= 0)) s.settings[k] = base.settings[k];
  }
  if (!isObj(s.loaded)) s.loaded = {};
  if (s.car !== null && !(isObj(s.car) && typeof s.car.category === 'string')) s.car = null;
  sortTrips(s);
  return s;
}

export function load() {
  const raw = localStorage.getItem(KEY);
  return raw ? normalize(JSON.parse(raw)) : newState();
}

export const save = (state) => localStorage.setItem(KEY, JSON.stringify(state));
