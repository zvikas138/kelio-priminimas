// Failų perdavimas telefonui: atidaryti, atsisiųsti arba bendrinti.
import { buildIcs } from './ics.js';

export const isIOS = /iPhone|iPad|iPod/.test(navigator.userAgent);

function openBlob(blob, name, download) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  if (download) a.download = name;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 60_000);
}

export const download = (blob, name) => openBlob(blob, name, true);

// Grąžina klaidos tekstą arba undefined.
export async function shareFile(blob, name) {
  const file = new File([blob], name, { type: blob.type });
  if (!navigator.canShare?.({ files: [file] })) return 'Šis telefonas failo bendrinti neleidžia. Rinkis kitą būdą.';
  try {
    await navigator.share({ files: [file] });
  } catch (e) {
    if (e.name !== 'AbortError') return 'Bendrinti nepavyko. Rinkis kitą būdą.';
  }
}

export async function deliver(method, events) {
  const blob = new Blob([buildIcs(events, Date.now())], { type: 'text/calendar;charset=utf-8' });
  const name = 'kelio-priminimas.ics';
  if (method === 'share') return shareFile(blob, name);
  openBlob(blob, name, !isIOS); // „iPhone“ failą atidaro pats, kitur jis atsisiunčiamas
}
