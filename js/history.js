// Istorija ir atsarginė kopija.
import { today } from './time.js';
import { normalize } from './store.js';

// '12,50' → 12.5; tuščia → null; netinkama → NaN
export function parsePrice(text) {
  const s = text.replace(/[\s€]/g, '').replace(',', '.');
  if (!s) return null;
  return /^\d{1,5}(\.\d{1,2})?$/.test(s) ? Number(s) : NaN;
}

export const fmtPrice = (n) => `${n.toFixed(2).replace('.', ',')} €`;

// Suma skaičiuojama centais, kad neatsirastų apvalinimo klaidų.
export const sumPrices = (trips) =>
  trips.reduce((cents, t) => cents + Math.round((t.price || 0) * 100), 0) / 100;

// Praėjusios kelionės ir tos, kurių bilietas jau nupirktas; naujausios viršuje.
export function historyMonths(state, now) {
  const d = today(now);
  const months = {};
  for (const t of [...state.trips].reverse()) {
    if (t.status !== 'buy' || t.date < d) (months[t.date.slice(0, 7)] ??= []).push(t);
  }
  return Object.entries(months).map(([month, trips]) => ({ month, trips, sum: sumPrices(trips) }));
}

export const exportText = (state) => JSON.stringify({ ...state, pending: null }, null, 2);

export const importText = (text) => ({ ...normalize(JSON.parse(text)), pending: null });
