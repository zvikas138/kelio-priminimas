// Laikas visada skaičiuojamas pagal Vilnių, kad ir kokia telefono laiko juosta.
// Data – 'YYYY-MM-DD', laikas – 'HH:MM', akimirka – milisekundės (UTC).
import { TIME_ZONE } from './config.js';

export const MIN = 60_000;
export const HOUR = 60 * MIN;

const fmt = new Intl.DateTimeFormat('en-CA', {
  timeZone: TIME_ZONE, hourCycle: 'h23',
  year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit',
});

const MONTHS = ['sausis', 'vasaris', 'kovas', 'balandis', 'gegužė', 'birželis', 'liepa',
  'rugpjūtis', 'rugsėjis', 'spalis', 'lapkritis', 'gruodis'];
const MONTHS_GEN = ['sausio', 'vasario', 'kovo', 'balandžio', 'gegužės', 'birželio', 'liepos',
  'rugpjūčio', 'rugsėjo', 'spalio', 'lapkričio', 'gruodžio'];
const DAYS = ['pirmadienis', 'antradienis', 'trečiadienis', 'ketvirtadienis', 'penktadienis',
  'šeštadienis', 'sekmadienis'];

export function partsAt(ms) {
  const p = {};
  for (const { type, value } of fmt.formatToParts(new Date(ms))) p[type] = value;
  return { date: `${p.year}-${p.month}-${p.day}`, time: `${p.hour}:${p.minute}` };
}

const naive = (date, time) => Date.parse(`${date}T${time}:00Z`);

function offsetAt(ms) {
  const { date, time } = partsAt(ms);
  return naive(date, time) - Math.floor(ms / MIN) * MIN;
}

// Vilniaus data ir laikas → akimirka. Rudenį pasikartojančiai valandai imama ankstesnė,
// pavasarį neegzistuojančiai – perkeliama valanda į priekį.
export function toMs(date, time) {
  const n = naive(date, time);
  const before = offsetAt(n - 24 * HOUR);
  const after = offsetAt(n + 24 * HOUR);
  const ok = [n - before, n - after].filter((c) => offsetAt(c) === n - c);
  return ok.length ? Math.min(...ok) : n - before;
}

export function addDays(date, days) {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

export const today = (now) => partsAt(now).date;
export const weekday = (date) => (new Date(`${date}T00:00:00Z`).getUTCDay() + 6) % 7; // 0 = pirmadienis
export const daysBetween = (a, b) => Math.round((Date.parse(b) - Date.parse(a)) / (24 * HOUR));

export function nextSunday(now, time) {
  let date = today(now);
  date = addDays(date, 6 - weekday(date));
  return toMs(date, time) > now ? date : addDays(date, 7);
}

export function monthDays(month) { // 'YYYY-MM'
  const out = [];
  for (let d = `${month}-01`; d.startsWith(month); d = addDays(d, 1)) out.push(d);
  return out;
}

export function addMonths(month, n) {
  const [y, m] = month.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1 + n, 1)).toISOString().slice(0, 7);
}

export function fmtMonth(month) {
  const name = MONTHS[Number(month.slice(5, 7)) - 1];
  return `${month.slice(0, 4)} m. ${name}`;
}

export function fmtDate(date) {
  return `${MONTHS_GEN[Number(date.slice(5, 7)) - 1]} ${Number(date.slice(8))} d.`;
}

export const fmtDay = (date) => `${fmtDate(date)}, ${DAYS[weekday(date)]}`;

export function fmtMoment(ms) {
  const { date, time } = partsAt(ms);
  return `${fmtDate(date)} ${time}`;
}
