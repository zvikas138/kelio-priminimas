// VISI „Via Toll“ terminai ir numatytosios reikšmės – tik šiame faile.
// Patikrinta pagal https://viatoll.lt/duk/ 2026-12-31. Taisyklės galioja nuo 2027-01-01.

export const RULES = {
  ticketValidHours: 24,      // aktyvuoto bilieto galiojimas valandomis
  activateWithinDays: 30,    // per kiek kalendorinių dienų nuo pirkimo reikia aktyvuoti
  payingCategories: ['M2', 'M3', 'N1', 'N2', 'N3'],
  freeCategories: ['M1'],
};

export const LINKS = {
  portal: 'https://portal.viatoll.lt/',  // mygtukas „Atidaryti Via Toll“
  info: 'https://viatoll.lt/',           // nuoroda priminimų aprašyme
};

export const TIME_ZONE = 'Europe/Vilnius';

export const DEFAULTS = {
  route: 'Kaunas–Vilnius–Kaunas',
  depart: '07:00',
  ret: '18:00',
  buyTime: '19:00',        // išvakarėse
  activateMin: 30,         // min. prieš išvykimą
  checkMin: 10,            // min. prieš išvykimą
  weeklyTime: '18:00',     // sekmadienį
};

export const EVENT_MINUTES = 5;        // kalendoriaus įrašo trukmė
export const TEST_AFTER_MINUTES = 5;   // bandomasis priminimas
export const RETURN_DRIVE_MINUTES = 120; // skaidant kelionę: kiek anksčiau nei „grįšiu iki“ išvykstama atgal
