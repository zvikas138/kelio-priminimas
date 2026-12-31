// .ics failo ir „Google Calendar“ nuorodų kūrimas.
import { TIME_ZONE, EVENT_MINUTES, LINKS } from './config.js';
import { MIN, partsAt } from './time.js';

const utc = (ms) => `${new Date(ms).toISOString().slice(0, 19).replace(/[-:]/g, '')}Z`;
const local = (ms) => {
  const { date, time } = partsAt(ms);
  return `${date.replace(/-/g, '')}T${time.replace(':', '')}00`;
};
const escapeText = (s) => s.replace(/[\\;,]/g, '\\$&').replace(/\r?\n/g, '\\n');

// Eilutė negali viršyti 75 baitų; lietuviška raidė užima du.
function fold(line) {
  const size = (ch) => new TextEncoder().encode(ch).length;
  let out = '', used = 0;
  for (const ch of line) {
    if (used + size(ch) > 75) { out += '\r\n '; used = 1; }
    out += ch;
    used += size(ch);
  }
  return out;
}

const VTIMEZONE = [
  'BEGIN:VTIMEZONE', `TZID:${TIME_ZONE}`,
  'BEGIN:DAYLIGHT', 'DTSTART:19700329T030000', 'TZOFFSETFROM:+0200', 'TZOFFSETTO:+0300',
  'TZNAME:EEST', 'RRULE:FREQ=YEARLY;BYMONTH=3;BYDAY=-1SU', 'END:DAYLIGHT',
  'BEGIN:STANDARD', 'DTSTART:19701025T040000', 'TZOFFSETFROM:+0300', 'TZOFFSETTO:+0200',
  'TZNAME:EET', 'RRULE:FREQ=YEARLY;BYMONTH=10;BYDAY=-1SU', 'END:STANDARD',
  'END:VTIMEZONE',
];

export function buildIcs(events, now) {
  const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Keliu priminimas//LT',
    'CALSCALE:GREGORIAN', 'METHOD:PUBLISH'];
  if (events.some((e) => e.weekly)) lines.push(...VTIMEZONE);
  for (const e of events) {
    const end = e.start + EVENT_MINUTES * MIN;
    lines.push('BEGIN:VEVENT', `UID:${e.uid}`, `DTSTAMP:${utc(now)}`,
      `SEQUENCE:${Math.floor(now / MIN)}`); // didėja, todėl pakeistas įrašas laikomas naujesniu
    if (e.weekly) {
      lines.push(`DTSTART;TZID=${TIME_ZONE}:${local(e.start)}`, `DTEND;TZID=${TIME_ZONE}:${local(end)}`,
        'RRULE:FREQ=WEEKLY;BYDAY=SU');
    } else {
      lines.push(`DTSTART:${utc(e.start)}`, `DTEND:${utc(end)}`);
    }
    lines.push(`SUMMARY:${escapeText(e.title)}`, `DESCRIPTION:${escapeText(e.desc)}`, `URL:${LINKS.info}`,
      'TRANSP:TRANSPARENT',
      'BEGIN:VALARM', 'ACTION:DISPLAY', `DESCRIPTION:${escapeText(e.title)}`, 'TRIGGER:PT0S', 'END:VALARM',
      'END:VEVENT');
  }
  lines.push('END:VCALENDAR');
  return lines.map(fold).join('\r\n') + '\r\n';
}

export function googleLink(e) {
  const f = e.weekly ? local : utc;
  const q = new URLSearchParams({
    action: 'TEMPLATE', text: e.title, details: e.desc, ctz: TIME_ZONE,
    dates: `${f(e.start)}/${f(e.start + EVENT_MINUTES * MIN)}`,
  });
  if (e.weekly) q.set('recur', 'RRULE:FREQ=WEEKLY;BYDAY=SU');
  return `https://calendar.google.com/calendar/render?${q}`;
}
