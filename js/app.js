// Ekranai ir mygtukai.
import { RULES, LINKS } from './config.js';
import * as T from './time.js';
import * as L from './logic.js';
import { googleLink } from './ics.js';
import { deliver, download, shareFile, isIOS } from './deliver.js';
import { load, save } from './store.js';
import { historyMonths, sumPrices, parsePrice, fmtPrice, exportText, importText } from './history.js';

const $ = (sel) => document.querySelector(sel);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const now = () => Date.now();

let state;
let loadError = false;
try { state = load(); } catch { state = L.newState(); loadError = true; }

let view = { name: state.pending ? 'load' : 'home' };
let month = T.today(now()).slice(0, 7);
let toastTimer;

const installed = matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;

function commit() {
  L.sortTrips(state);
  try { save(state); } catch { toast('Nepavyko išsaugoti duomenų telefone!'); }
  render();
}

function go(name, extra = {}) {
  view = { name, ...extra };
  $('#toast').hidden = true;
  render();
  scrollTo(0, 0);
}

function toast(text, undoFn) {
  const el = $('#toast');
  el.innerHTML = `<span>${esc(text)}</span>${undoFn ? '<button type="button">Grąžinti</button>' : ''}`;
  el.hidden = false;
  if (undoFn) el.querySelector('button').onclick = () => { el.hidden = true; undoFn(); };
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { el.hidden = true; }, 6000);
}

/* ---------- Bendros dalys ---------- */

const btn = (act, text, cls = '', data = {}) =>
  `<button type="button" class="${cls}" data-act="${act}"${Object.entries(data)
    .map(([k, v]) => ` data-${k}="${esc(v)}"`).join('')}>${esc(text)}</button>`;

const tollButton = (cls = 'primary') =>
  `<a class="btn ${cls}" href="${LINKS.portal}" target="_blank" rel="noopener">Atidaryti Via Toll</a>`;

const options = (list, selected) =>
  list.map((r) => `<option${r === selected ? ' selected' : ''}>${esc(r)}</option>`).join('');

const field = (label, input, note = '') =>
  `<label class="field"><span>${label}</span>${input}${note ? `<small>${note}</small>` : ''}</label>`;

const timeText = (t) => {
  const back = t.ret ? ` · grįšiu iki ${t.retDate === t.date ? '' : `${T.fmtDate(t.retDate)} `}${t.ret}` : '';
  return `Išvykstu ${t.depart}${back}`;
};

function stepper(t) {
  const at = L.STATUSES.indexOf(t.status);
  const times = [null, t.boughtAt, t.activatedAt, t.doneAt];
  return `<ol class="steps">${L.STATUSES.map((s, i) => `
    <li class="${i < at || t.status === 'done' ? 'past' : i === at ? 'here' : ''}"${i === at ? ' aria-current="step"' : ''}>
      ${L.STATUS_LABEL[s]}${times[i] ? `<small>${T.fmtMoment(times[i])}</small>` : ''}</li>`).join('')}</ol>`;
}

const NEXT = { buy: 'Nusipirkau bilietą', bought: 'Aktyvavau bilietą', activated: 'Kelionė baigta' };

const statusButtons = (t) => `
  ${NEXT[t.status] ? btn('advance', NEXT[t.status], 'confirm', { id: t.id }) : ''}
  ${t.status !== 'buy' ? btn('undo', `Atšaukti „${L.STATUS_LABEL[t.status]}“`, 'plain', { id: t.id }) : ''}`;

function hint(t) {
  const n = now();
  if (t.status === 'buy') {
    return `<p class="todo">Nusipirk bilietą prisijungęs prie paskyros.${
      L.isRound(t.route) ? ' Patikrink, ar įtrauktas grįžimas.' : ''}</p>`;
  }
  if (t.status === 'bought') {
    if (L.purchaseLapsed(t, n)) {
      return `<p class="warn">Nuo pirkimo praėjo daugiau nei ${RULES.activateWithinDays} dienų. Neaktyvuotas bilietas
        turėjo būti atšauktas – patikrink paskyroje ir pirk iš naujo.</p>`;
    }
    const late = L.departMs(t) > L.activateBy(t)
      ? '<p class="warn">Kelionė vyks vėliau nei šis terminas – bilietą reikės pirkti iš naujo.</p>' : '';
    return `<p class="todo">Aktyvuok bilietą prieš pat kelionę, dar neįvažiavęs į mokamą kelią.</p>
      <p>Aktyvuoti reikia iki <b>${T.fmtMoment(L.activateBy(t))}</b>.</p>${late}`;
  }
  if (t.status === 'activated') {
    const until = T.fmtMoment(L.validUntil(t));
    return L.ticketExpired(t, n)
      ? `<p class="warn">Bilieto galiojimas baigėsi ${until}. Jei dar važiuosi, reikia naujo bilieto.</p>`
      : `<p class="valid">Galioja iki<b>${until}</b></p>
         <p>Skaičiuojama nuo tavo pažymėto aktyvavimo laiko.</p>`;
  }
  return '';
}

function fitWarning(t) {
  if (t.status === 'done' || L.returnFits(t, state.settings)) return '';
  return `<div class="warn"><p>Grįžimas netelpa į ${RULES.ticketValidHours} val. Jam reikės atskiro bilieto.</p>
    ${btn('split', 'Sukurti atskirą grįžimo kelionę', '', { id: t.id })}</div>`;
}

function tripCard(t) {
  return `<section class="card">
    <h2>${esc(t.route)}</h2>
    <p>${T.fmtDay(t.date)}<br>${esc(timeText(t))}</p>
    ${stepper(t)}${hint(t)}${fitWarning(t)}
    ${statusButtons(t)}
    ${btn('edit', 'Keisti kelionę', 'plain', { id: t.id })}
  </section>`;
}

const eventLines = (events) => `<ul class="events">${events.map((e) =>
  `<li><b>${T.fmtMoment(e.start)}</b> ${esc(e.title)}</li>`).join('')}</ul>`;

// Ką reikia sutvarkyti telefono kalendoriuje
function syncCards() {
  const { toDelete, toAdd } = L.calendarDiff(state, now());
  let html = '';
  if (toDelete.length) {
    const again = toDelete.some((e) => e.replace);
    html += `<section class="card warn"><h2>Ištrink iš kalendoriaus</h2>
      <p>Kelionė pasikeitė arba atšaukta. Telefono kalendoriuje ištrink šiuos senus įrašus:</p>
      ${eventLines(toDelete)}
      ${again ? '<p>Kai ištrinsi, pasiūlysiu įkelti pataisytus.</p>' : ''}
      ${btn('deleted', 'Ištryniau', 'confirm')}</section>`;
  }
  if (L.weeklyStatus(state) === 'delete') {
    html += `<section class="card warn"><h2>Ištrink sekmadienio priminimą</h2>
      <p>Kalendoriuje ištrink pasikartojantį įrašą „Pažymėk kitos savaitės keliones“ (sekmadieniais
      ${esc(state.weekly.time)}). Trindamas pasirink ištrinti visus būsimus įrašus.</p>
      ${btn('weekly-deleted', 'Ištryniau', 'confirm')}</section>`;
  }
  if (toAdd.length) {
    html += `<section class="card"><h2>Neįkelti priminimai: ${toAdd.length}</h2>
      <p>Kol jų neįkelsi, telefonas apie šias keliones neprimins.</p>
      ${btn('load-trips', 'Įkelti į kalendorių', 'primary')}</section>`;
  }
  return html;
}

function calendarNote(t) {
  const mine = (e) => e.uid.startsWith(`${t.id}-`) && !/^\d+-/.test(e.uid.slice(t.id.length + 1));
  const { toDelete, toAdd } = L.calendarDiff(state, now());
  if (toDelete.some(mine)) return 'Priminimus reikia pakeisti';
  if (toAdd.some(mine)) return 'Priminimai dar neįkelti';
  return L.tripEvents(t, state.settings).some((e) => state.loaded[e.uid]) ? '🔔 Priminimai įkelti' : '';
}

/* ---------- Ekranai ---------- */

const CATEGORY_LIST = [...RULES.freeCategories, ...RULES.payingCategories];

function carFields(car = {}) {
  return field('Automobilio pavadinimas', `<input name="name" required maxlength="40" value="${esc(car.name)}">`)
    + field('Valstybinis numeris', `<input name="plate" required maxlength="12" autocapitalize="characters" autocomplete="off" value="${esc(car.plate)}">`)
    + field('Kategorija', `<select name="category" required><option value="">Pasirink…</option>${options(CATEGORY_LIST, car.category)}</select>`,
      'Registracijos liudijimo laukelis J. Jei ten N1G, rinkis N1.');
}

const timeInput = (name, value, required = true) =>
  `<input type="time" name="${name}" value="${esc(value)}"${required ? ' required' : ''}>`;

const installCard = () => (installed ? '' : `<section class="card warn"><h2>Pirma įdiek telefone</h2>
  <p>${isIOS
    ? 'Safari naršyklėje paspausk „Bendrinti“ (kvadratas su rodykle aukštyn), tada „Pridėti į pradžios ekraną“ (Add to Home Screen).'
    : 'Naršyklės meniu pasirink „Įdiegti programą“ arba „Pridėti į pradžios ekraną“.'}
  Tada atidaryk programėlę iš naujos piktogramos ir duomenis vesk tik ten.</p></section>`);

const views = {
  setup: () => `<h1>Kelių priminimas</h1>${installCard()}
    <p>Įvesk automobilio duomenis. Jie liks tik šiame telefone.</p>
    <form data-form="setup">${carFields()}
      ${field('Įprastai išvykstu', timeInput('depart', state.settings.depart))}
      ${field('Įprastai grįžtu iki', timeInput('ret', state.settings.ret), 'Laikas, kada jau būsi namuose.')}
      <button class="primary">Pradėti</button></form>
      <h2 class="gap">Jau turi atsarginę kopiją?</h2>${restoreField()}`,

  home() {
    const n = now(), d = T.today(n);
    const cur = L.currentTrips(state, n);
    const next = L.nextTrip(state, n);
    const drivesToday = state.trips.some((t) => t.date === d);
    const away = next && T.daysBetween(d, next.date);
    const when = next && (away === 1 ? 'rytoj' : `po ${away} d.`);
    const head = `<h1>${drivesToday || cur.length ? 'Šiandien važiuoji' : 'Šiandien nevažiuoji'}</h1><p class="sub">${T.fmtDay(d)}</p>`;
    if (!L.mustPay(state)) {
      return `${head}${freeCard()}${syncCards()}
        <section class="card"><h2>Kita kelionė</h2><p>${next ? `${T.fmtDay(next.date)} (${when}), ${esc(next.route)}` : 'Nepažymėta.'}</p></section>`;
    }
    return `${head}${cur.map(tripCard).join('')}
      ${tollButton()}
      ${btn('now', 'Važiuoju dabar', 'big')}
      ${syncCards()}
      <h2 class="gap">Kita kelionė${next ? ` ${when}` : ''}</h2>
      ${next ? tripCard(next) : `<section class="card"><p>Artimiausių kelionių nepažymėta.</p>${btn('tab', 'Pažymėti dienas', '', { tab: 'calendar' })}</section>`}
      <p class="fine">Būsenas pažymi tu pats. Programėlė nemato, ar „Via Toll“ gavo mokėjimą – tai tikrink „Via Toll“ paskyroje.</p>`;
  },

  now() {
    const t = state.trips.find((x) => x.id === view.id);
    if (!t) return views.home();
    const i = L.STATUSES.indexOf(t.status);
    const step = (n, title, body) => `<li class="${i > n ? 'past' : i === n ? 'here' : ''}">
      <h2>${title}</h2>${i === n ? body : ''}</li>`;
    return `<h1>Važiuoju dabar</h1>
      ${t.status === 'buy' ? field('Maršrutas', `<select data-change="route" data-id="${esc(t.id)}">${options([...new Set([t.route, ...state.routes])], t.route)}</select>`)
        : `<p class="sub">${esc(t.route)}</p>`}
      <ol class="go">
        ${step(0, 'Nupirk', `${hint(t)}${tollButton()}${btn('advance', NEXT.buy, 'confirm', { id: t.id })}`)}
        ${step(1, 'Aktyvuok', `${hint(t)}${tollButton()}${btn('advance', NEXT.bought, 'confirm', { id: t.id })}`)}
        ${step(2, 'Važiuok', `${hint(t)}${fitWarning(t)}`)}
      </ol>
      ${i > 0 ? btn('undo', `Atšaukti „${L.STATUS_LABEL[t.status]}“`, 'plain', { id: t.id }) : ''}
      ${view.created && i === 0 ? btn('cancel-now', 'Nevažiuoju, atšaukti', 'plain', { id: t.id }) : ''}
      ${btn('tab', 'Į pradžią', 'plain', { tab: 'home' })}`;
  },

  calendar() {
    const d = T.today(now());
    const days = T.monthDays(month);
    const byDay = {};
    for (const t of state.trips) (byDay[t.date] ??= []).push(t);
    const cells = days.map((day) => {
      const trips = byDay[day] || [];
      const bell = trips.length && trips.some((t) => calendarNote(t).startsWith('🔔'));
      const cls = [trips.length ? 'on' : '', day === d ? 'today' : '', day < d ? 'old' : ''].join(' ');
      return `<button type="button" class="${cls}" data-act="day" data-date="${day}" aria-pressed="${!!trips.length}"
        aria-label="${T.fmtDay(day)}">${Number(day.slice(8))}${bell ? '<i>🔔</i>' : ''}</button>`;
    }).join('');
    const list = state.trips.filter((t) => t.date.startsWith(month));
    return `<h1>Kalendorius</h1>
      <div class="month">${btn('month', '‹', '', { n: -1 })}<h2>${T.fmtMonth(month)}</h2>${btn('month', '›', '', { n: 1 })}</div>
      <p>Paspausk dieną, kai važiuosi. Paspaudus dar kartą, ji nuimama.</p>
      <div class="grid head" aria-hidden="true">${['Pr', 'An', 'Tr', 'Kt', 'Pn', 'Št', 'Sk'].map((x) => `<span>${x}</span>`).join('')}</div>
      <div class="grid">${'<span></span>'.repeat(T.weekday(days[0]))}${cells}</div>
      ${syncCards()}
      ${list.length ? `<h2 class="gap">Šio mėnesio kelionės</h2>${list.map((t) => `<section class="card">
        <h3>${T.fmtDay(t.date)}</h3><p>${esc(t.route)}<br>${esc(timeText(t))}<br>${L.STATUS_LABEL[t.status]}</p>
        <p class="fine">${calendarNote(t)}</p>${fitWarning(t)}
        ${btn('edit', 'Keisti', '', { id: t.id })}</section>`).join('')}` : ''}`;
  },

  edit() {
    const t = state.trips.find((x) => x.id === view.id);
    if (!t) return views.calendar();
    const act = t.activatedAt ? T.partsAt(t.activatedAt) : null;
    return `<h1>Keisti kelionę</h1><p class="sub">${T.fmtDay(t.date)}</p>
      <form data-form="edit" data-id="${esc(t.id)}">
        ${field('Maršrutas', `<select name="route">${options([...new Set([t.route, ...state.routes])], t.route)}</select>`)}
        ${field('Išvykstu', timeInput('depart', t.depart))}
        ${field('Grįšiu (diena)', `<input type="date" name="retDate" required min="${t.date}" value="${t.retDate}">`)}
        ${field('Grįšiu iki (laikas)', timeInput('ret', t.ret, false), 'Laikas, kada jau būsi namuose. Jei važiuoji tik į vieną pusę, palik tuščią.')}
        ${act ? field('Aktyvuota', `<input type="datetime-local" name="activated" required value="${act.date}T${act.time}">`, 'Pataisyk, jei pažymėjai vėliau, nei aktyvavai.') : ''}
        <button class="primary">Išsaugoti</button>
      </form>
      ${t.status !== 'done' ? fitWarning(t) : ''}
      ${statusButtons(t)}
      ${btn('delete', 'Atšaukti šią kelionę', 'danger', { id: t.id })}
      ${btn('tab', 'Grįžti nekeičiant', 'plain', { tab: 'calendar' })}`;
  },

  load() {
    const p = state.pending;
    if (!p) return views.home();
    const many = p.events.length > 1;
    const way = (m, text) => btn('deliver', text, m === (state.settings.method || 'open') ? 'primary' : '', { method: m });
    return `<h1>${p.kind === 'test' ? 'Bandomasis priminimas' : 'Įkelti į kalendorių'}</h1>
      ${eventLines(p.events)}
      <section class="card"><h2>1. Įkelk</h2>
        ${way('open', 'Atidaryti kalendoriuje')}
        <p>Atsidariusiame lange pasirink „Pridėti${many ? ' viską“ (Add All)' : '“ (Add)'}.</p>
        <details${state.settings.method && state.settings.method !== 'open' ? ' open' : ''}><summary>Neatsidarė? Kiti būdai</summary>
          <p><b>Bendrinti failą.</b> Pasirink „Įrašyti į Failus“ (Save to Files), tada atidaryk failą programoje „Failai“. Arba nusiųsk jį sau el. paštu ir paliesk laiške.</p>
          ${way('share', 'Bendrinti failą')}
          <p><b>Google Calendar.</b> Atidaryk kiekvieną nuorodą ir paspausk „Išsaugoti“. Maršrutas ir laikas bus perduoti „Google“. „Google Calendar“ nustatymuose numatytąjį pranešimą nustatyk į 0 min. prieš įvykį.</p>
          ${p.events.map((e) => `<a class="btn" data-google target="_blank" rel="noopener" href="${esc(googleLink(e))}">${T.fmtMoment(e.start)} ${esc(e.title)}</a>`).join('')}
        </details></section>
      <section class="card"><h2>2. Patikrink kalendoriuje</h2>
        <p>Atidaryk telefono kalendorių. Ar matai ${many ? `visus įrašus (${p.events.length})` : 'įrašą'}, o jį atidaręs – įspėjimą „Įvykio metu“ (At time of event)?</p>
        ${btn('loaded', p.kind === 'test' ? 'Taip, laukiu priminimo' : 'Taip, įkelta', 'confirm')}
        ${btn('not-loaded', 'Ne, neįkėliau', 'plain')}
        <p class="fine">Jei dalis įrašų jau atsirado, prieš bandydamas dar kartą juos ištrink, kad nesidubliuotų.</p></section>`;
  },

  history() {
    const months = historyMonths(state, now());
    return `<h1>Istorija</h1>${months.length ? '' : '<p>Čia atsiras kelionės, kurių bilietą nupirksi arba kurios jau praėjo.</p>'}
      ${months.map((m) => `<h2 class="gap">${T.fmtMonth(m.month)}</h2>
        <p>Mėnesio suma: <b data-sum="${m.month}">${fmtPrice(m.sum)}</b></p>
        ${m.trips.map((t) => `<section class="card"><h3>${T.fmtDay(t.date)}</h3>
          <p>${esc(t.route)}<br>${t.status === 'buy' ? 'Pirkimas nepažymėtas' : L.STATUS_LABEL[t.status]}</p>
          ${field('Kaina, €', `<input inputmode="decimal" autocomplete="off" data-change="price" data-id="${esc(t.id)}" value="${t.price === null ? '' : fmtPrice(t.price).slice(0, -2)}">`)}
          ${btn('edit', 'Keisti kelionę', 'plain', { id: t.id })}</section>`).join('')}`).join('')}`;
  },

  settings() {
    const s = state.settings;
    return `<h1>Nustatymai</h1>
      ${L.mustPay(state) ? `<section class="card"><h2>Kalendoriaus priminimai</h2>
        ${btn('test', 'Bandomasis priminimas po 5 minučių', 'primary')}
        ${L.weeklyStatus(state) === 'ok'
          ? `<p>🔔 Sekmadienio priminimas įkeltas (${esc(state.weekly.time)}).</p>`
          : L.weeklyStatus(state) === 'none' ? btn('load-weekly', 'Įkelti sekmadienio priminimą') : ''}
        ${alertHelp()}</section>${syncCards()}` : `${freeCard()}${syncCards()}`}
      <section class="card"><h2>Laikai</h2><form data-form="times">
        ${field('Įprastai išvykstu', timeInput('depart', s.depart))}
        ${field('Įprastai grįžtu iki', timeInput('ret', s.ret), 'Galios naujai pažymėtoms dienoms.')}
        ${field('Priminti pirkti išvakarėse', timeInput('buyTime', s.buyTime))}
        ${field('Priminti aktyvuoti (min. prieš išvykimą)', `<input type="number" name="activateMin" inputmode="numeric" min="0" max="600" required value="${s.activateMin}">`)}
        ${field('Dar kartą paklausti (min. prieš išvykimą)', `<input type="number" name="checkMin" inputmode="numeric" min="0" max="600" required value="${s.checkMin}">`)}
        ${field('Sekmadienio priminimas', timeInput('weeklyTime', s.weeklyTime), 'Pakeitus priminimų laikus, jau įkeltus įrašus reikės ištrinti ir įkelti iš naujo.')}
        <button class="primary">Išsaugoti laikus</button></form></section>
      <section class="card"><h2>Maršrutai</h2>
        ${state.routes.map((r, i) => `<div class="route"><b>${esc(r)}</b>${i === 0 ? '<small>Numatytasis</small>'
          : `<div>${btn('route-first', 'Padaryti numatytuoju', '', { i })}${btn('route-del', 'Pašalinti', 'plain', { i })}</div>`}</div>`).join('')}
        <form data-form="route">${field('Naujas maršrutas', '<input name="route" required maxlength="100" placeholder="Kaunas–Klaipėda–Kaunas">', 'Miestus atskirk brūkšniu.')}
          <button>Pridėti maršrutą</button></form></section>
      <section class="card"><h2>Automobilis</h2><form data-form="car">${carFields(state.car)}
        <button class="primary">Išsaugoti automobilį</button></form></section>
      <section class="card"><h2>Atsarginė kopija</h2>
        <p>Faile bus automobilio numeris ir visos kelionės, todėl laikyk jį tik sau.</p>
        ${btn('export', 'Išsaugoti kopiją į failą', 'primary')}${restoreField()}</section>
      ${Object.keys(state.loaded).length || state.weekly ? `<section class="card"><h2>Kalendorius tuščias?</h2>
        <p>Jei priminimų telefono kalendoriuje nebėra (pavyzdžiui, pakeitei telefoną), galėsi juos įkelti iš naujo.</p>
        ${btn('reset-loaded', 'Įkelti viską iš naujo')}</section>` : ''}
      <p class="fine">Duomenys saugomi tik šiame telefone. Terminai pagal viatoll.lt/duk, tikrinta 2026-12-31.</p>`;
  },
};

const freeCard = () => `<section class="card"><p class="valid">Mokėti nereikia
  <b>${esc(state.car.category)}</b></p><p>Šios kategorijos automobiliams rinkliava netaikoma, todėl priminimai nekuriami.</p></section>`;

const restoreField = () => field('Atkurti iš failo', '<input type="file" accept=".json,application/json" data-change="restore">');

const alertHelp = () => `<details><summary>Kokius pranešimus įjungti telefone</summary>
  ${isIOS ? `<ol>
    <li>Atidaryk telefono „Nustatymai“ (Settings).</li>
    <li>Pasirink „Programos“ (Apps), tada „Kalendorius“ (Calendar). Senesnėje iOS „Kalendorius“ yra pačiame „Nustatymų“ sąraše.</li>
    <li>Atidaryk „Pranešimai“ (Notifications) ir įjunk „Leisti pranešimus“ (Allow Notifications).</li>
    <li>Įjunk „Užrakintas ekranas“ (Lock Screen), „Reklamjuostės“ (Banners) ir „Garsai“ (Sounds).</li>
    <li>Jei yra „Skubūs pranešimai“ (Time Sensitive), įjunk ir juos.</li>
  </ol><p>Jei įjungtas tylusis arba „Netrukdyti“ režimas, garso gali nebūti.</p>`
  : '<p>Telefono nustatymuose kalendoriaus programai leisk pranešimus, garsą ir rodymą užrakintame ekrane. „Google Calendar“ nustatymuose numatytąjį pranešimą nustatyk į įvykio pradžią.</p>'}
  </details>`;

const TABS = [['home', 'Šiandien'], ['calendar', 'Kalendorius'], ['history', 'Istorija'], ['settings', 'Nustatymai']];

function render() {
  const name = state.car ? view.name : 'setup';
  $('#main').innerHTML = (loadError
    ? '<section class="card warn"><p>Nepavyko perskaityti išsaugotų duomenų. Jei turi atsarginę kopiją, atkurk ją iš failo.</p></section>' : '')
    + (name !== 'setup' && isIOS ? installCard() : '') + views[name]();
  const active = { now: 'home', load: 'home', edit: 'calendar' }[name] || name;
  $('#tabs').innerHTML = name === 'setup' ? '' : TABS.map(([id, text]) =>
    `<button type="button" data-act="tab" data-tab="${id}"${id === active ? ' aria-current="page"' : ''}>${text}</button>`).join('');
}

/* ---------- Veiksmai ---------- */

const trip = (el) => state.trips.find((t) => t.id === el.dataset.id);

function startLoad(pending) {
  state.pending = pending;
  commit();
  go('load');
}

const actions = {
  tab: (el) => go(el.dataset.tab),
  month: (el) => { month = T.addMonths(month, Number(el.dataset.n)); render(); },
  edit: (el) => go('edit', { id: el.dataset.id }),

  day(el) {
    const { date } = el.dataset;
    const before = state.trips.filter((t) => t.date === date);
    const result = L.toggleDay(state, date, now());
    if (result === 'past') return toast('Ši diena jau praėjo.');
    if (result === 'edit') {
      return before.length === 1 ? go('edit', { id: before[0].id })
        : toast('Šią dieną kelios kelionės. Keisk jas sąraše žemiau.');
    }
    commit();
    if (result === 'removed') {
      toast(`${T.fmtDate(date)} nuimta.`, () => {
        if (!state.trips.some((t) => t.id === before[0].id)) state.trips.push(before[0]);
        commit();
      });
    }
  },

  advance(el) {
    const t = trip(el), n = now();
    if (t.status === 'bought' && L.departMs(t) - n > RULES.ticketValidHours * T.HOUR
      && !confirm(`Kelionė tik ${T.fmtDay(t.date)}, o aktyvuotas bilietas galioja ${RULES.ticketValidHours} val. Tikrai jau aktyvavai?`)) return;
    L.advance(t, n);
    commit();
  },

  undo(el) { L.undo(trip(el)); commit(); },

  split(el) {
    const back = L.splitTrip(state, trip(el));
    commit();
    go('edit', { id: back.id });
    toast('Grįžimo kelionė sukurta. Patikrink išvykimo laiką.');
  },

  delete(el) {
    const t = trip(el);
    const extra = {
      bought: ' Nupirktą bilietą atšauk pats „Via Toll“ paskyroje: pinigai grįš į paskyros likutį.',
      activated: ' Aktyvuoto bilieto „Via Toll“ atšaukti neleidžia.',
    }[t.status] || '';
    if (!confirm(`Ištrinti kelionę ${T.fmtDate(t.date)}?${extra}`)) return;
    L.removeTrip(state, t.id);
    view = { name: 'calendar' };
    commit();
  },

  now() {
    const { trip: t, created } = L.tripForNow(state, now());
    commit();
    go('now', { id: t.id, created });
  },
  'cancel-now'(el) { L.removeTrip(state, el.dataset.id); view = { name: 'home' }; commit(); },

  deleted() { L.confirmDeleted(state, now()); commit(); },
  'weekly-deleted'() { state.weekly = null; commit(); },
  'load-trips': () => startLoad({ kind: 'trips', events: L.calendarDiff(state, now()).toAdd }),
  'load-weekly': () => startLoad({ kind: 'weekly', time: state.settings.weeklyTime, events: [L.weeklyEvent(state.settings, now())] }),
  test: () => startLoad({ kind: 'test', events: [L.testEvent(now())] }),

  async deliver(el) {
    const { method } = el.dataset;
    state.pending.method = method;
    save(state); // prieš atidarant failą: „iPhone“ gali programėlę perkrauti
    const error = await deliver(method, state.pending.events);
    if (error) toast(error);
  },
  loaded() {
    const { kind, method } = state.pending;
    if (method) state.settings.method = method;
    L.confirmLoaded(state);
    view = { name: kind === 'trips' ? 'calendar' : 'settings' };
    commit();
    toast(kind === 'test' ? 'Užrakink telefoną ir palauk apie 5 minutes.' : 'Pažymėta, kad įkelta.');
  },
  'not-loaded'() { state.pending = null; view = { name: 'home' }; commit(); },

  'reset-loaded'() {
    if (!confirm('Tęsk tik jei telefono kalendoriuje šių priminimų tikrai nėra. Kitaip jie pasidubliuos.')) return;
    state.loaded = {};
    state.weekly = null;
    commit();
  },
  async export() {
    const blob = new Blob([exportText(state)], { type: 'application/json' });
    const name = `kelio-priminimas-${T.today(now())}.json`;
    if (!isIOS) return download(blob, name);
    const error = await shareFile(blob, name);
    if (error) download(blob, name);
  },

  'route-first'(el) {
    const [r] = state.routes.splice(Number(el.dataset.i), 1);
    state.routes.unshift(r);
    commit();
  },
  'route-del'(el) { state.routes.splice(Number(el.dataset.i), 1); commit(); },
};

const readCar = (f) => ({ name: f.name.trim(), plate: f.plate.trim().toUpperCase(), category: f.category });

const forms = {
  setup(f) {
    state.car = readCar(f);
    Object.assign(state.settings, { depart: f.depart, ret: f.ret });
    loadError = false;
    view = { name: 'home' };
    commit();
    navigator.storage?.persist?.();
  },
  car(f) { state.car = readCar(f); commit(); toast('Išsaugota.'); },
  times(f) {
    Object.assign(state.settings, f, { activateMin: Number(f.activateMin), checkMin: Number(f.checkMin) });
    commit();
    toast('Išsaugota.');
  },
  route(f) {
    const r = L.cleanRoute(f.route);
    if (!r.includes('–')) return toast('Įrašyk bent du miestus, atskirtus brūkšniu.');
    if (!state.routes.includes(r)) state.routes.push(r);
    commit();
  },
  edit(f, form) {
    const t = trip(form);
    if (f.ret && T.toMs(f.retDate, f.ret) <= T.toMs(t.date, f.depart)) {
      return toast('Grįžimas turi būti vėliau nei išvykimas. Pakeisk grįžimo dieną arba laiką.');
    }
    if (f.activated) {
      const [d, time] = f.activated.split('T');
      if (f.activated !== `${T.partsAt(t.activatedAt).date}T${T.partsAt(t.activatedAt).time}`) {
        const ms = T.toMs(d, time.slice(0, 5));
        if (ms > now()) return toast('Aktyvavimo laikas negali būti ateityje.');
        t.activatedAt = ms;
      }
    }
    Object.assign(t, { route: f.route, depart: f.depart, ret: f.ret, retDate: f.ret ? f.retDate : t.date });
    view = L.returnFits(t, state.settings) ? { name: 'calendar' } : view;
    commit();
    toast(L.returnFits(t, state.settings) ? 'Išsaugota.' : 'Išsaugota. Grįžimui reikės atskiro bilieto.');
  },
};

const changes = {
  route(el) { trip(el).route = el.value; commit(); },
  price(el) {
    const t = trip(el), price = parsePrice(el.value);
    if (Number.isNaN(price)) return toast('Kainą įrašyk skaičiumi, pvz., 12,50.');
    t.price = price;
    save(state);
    // Ekrano iš naujo nepiešiame, kad nedingtų kitas pildomas laukas.
    const m = t.date.slice(0, 7);
    $(`[data-sum="${m}"]`).textContent = fmtPrice(sumPrices(state.trips.filter((x) => x.date.startsWith(m))));
  },
  async restore(el) {
    try {
      const restored = importText(await el.files[0].text());
      if (state.car && !confirm(`Dabartiniai duomenys bus pakeisti kopija (kelionių: ${restored.trips.length}). Tęsti?`)) {
        el.value = '';
        return;
      }
      state = restored;
      loadError = false;
      view = { name: 'home' };
      commit();
      toast('Duomenys atkurti.');
    } catch {
      el.value = '';
      toast('Šis failas nėra tinkama atsarginė kopija. Niekas nepakeista.');
    }
  },
};

document.addEventListener('click', (e) => {
  if (e.target.closest('[data-google]') && state.pending) { state.pending.method = 'google'; save(state); }
  const el = e.target.closest('[data-act]');
  if (el) actions[el.dataset.act](el);
});
document.addEventListener('submit', (e) => {
  e.preventDefault();
  forms[e.target.dataset.form](Object.fromEntries(new FormData(e.target)), e.target);
});
document.addEventListener('change', (e) => {
  changes[e.target.dataset.change]?.(e.target);
});

// Atnaujina laikus grįžus į programėlę ir kas pusę minutės (tik kur nėra pildomų laukų).
const refresh = () => {
  if (!document.hidden && state.car && ['home', 'calendar'].includes(view.name)) render();
};
document.addEventListener('visibilitychange', refresh);
setInterval(refresh, 30_000);

if ('serviceWorker' in navigator) navigator.serviceWorker.register('./sw.js');
render();
