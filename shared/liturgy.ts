/**
 * The Church's year, day by day: the season, its week, the day's feast when one outranks the
 * season, and the colour the house wears for it. Pure and clock-free: every function takes a house
 * day ('YYYY-MM-DD') and answers the same thing for it on the server and on the wall.
 *
 * Ported from the family's Family Daily Prayer card (github.com/jrdutch/Family-Daily-Prayer) so the
 * kitchen card and the Burrow always agree, with the Roman calendar as kept in the United States:
 * Christmas runs to the Baptism of the Lord, Corpus Christi is on the Sunday after Trinity, the
 * Immaculate Conception on a Sunday of Advent moves to the Monday, and a feast that falls on a
 * Sunday of Advent, Lent or Easter gives way to the Sunday.
 *
 * Colours. Violet, rose, white (painted gold), red and green as the Church vests; Marian days in
 * blue, a family choice (not a liturgical colour in the US) so the children can tell Our Lady's
 * days from the others.
 */

export type LiturgicalSeason = 'advent' | 'christmas' | 'ordinary' | 'lent' | 'triduum' | 'easter';
export type LiturgicalColour = 'violet' | 'rose' | 'white' | 'red' | 'green' | 'blue';
/** The little picture the wall draws beside the weather. */
export type LiturgicalEmblem = 'wreath' | 'star' | 'cross' | 'palm' | 'chalice' | 'lily' | 'flame' | 'marian' | 'wheat';
export type FeastRank = 'solemnity' | 'feast' | 'memorial';

export type LiturgicalDay = {
  day: string;
  season: LiturgicalSeason;
  /** The season's week (Advent 1–4, Lent 1–6, Easter 1–8, Ordinary Time 1–34; Christmas and the Triduum 1). */
  week: number;
  /** The season's own name, as the house says it: "Advent", "Ordinary Time". */
  seasonLabel: string;
  /** The day's name when it is more than a weekday of its season, else null. */
  feast: string | null;
  rank: FeastRank | null;
  marian: boolean;
  colour: LiturgicalColour;
  emblem: LiturgicalEmblem;
  /** The data-theme word the house paints in. */
  theme: `lit-${LiturgicalColour}`;
};

// ── day arithmetic on whole days counted in UTC, where no clock change ever moves a day ──
const MS = 86_400_000;
function dayNum(day: string): number {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(day);
  if (!m) throw new Error(`not a house day: ${day}`);
  return Date.UTC(+m[1]!, +m[2]! - 1, +m[3]!) / MS;
}
const ymd = (y: number, m: number, d: number) => Date.UTC(y, m - 1, d) / MS;
const weekday = (n: number) => new Date(n * MS).getUTCDay(); // 0 Sunday
const parts = (n: number) => { const d = new Date(n * MS); return { y: d.getUTCFullYear(), m: d.getUTCMonth() + 1, d: d.getUTCDate() }; };

/** Easter Sunday (the Western computus). */
export function easter(year: number): number {
  const a = year % 19, b = Math.floor(year / 100), c = year % 100;
  const d = Math.floor(b / 4), e = b % 4, f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3), h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4), k = c % 4, l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31);
  return ymd(year, month, ((h + l - 7 * m + 114) % 31) + 1);
}
/** The First Sunday of Advent: the Sunday on or before 3 December. */
export function adventSunday(year: number): number {
  const dec3 = ymd(year, 12, 3);
  return dec3 - weekday(dec3);
}
/** The Baptism of the Lord, the last day of Christmas: in the US the Sunday after Epiphany (2–8 January), or the Monday after when Epiphany falls on 7 or 8 January. */
export function baptismOfTheLord(year: number): number {
  const jan2 = ymd(year, 1, 2);
  const epiphany = jan2 + ((7 - weekday(jan2)) % 7);
  const date = parts(epiphany).d;
  return date >= 7 ? epiphany + 1 : epiphany + 7;
}

type Fixed = { name: string; rank: FeastRank; colour: LiturgicalColour; marian?: true; emblem?: LiturgicalEmblem; lord?: true };
/** Fixed days by month-day. Feasts of the Lord keep their place on a Sunday in Ordinary Time. */
const FIXED: Record<string, Fixed> = {
  '01-01': { name: 'Mary, Mother of God', rank: 'solemnity', colour: 'blue', marian: true },
  '01-25': { name: 'The Conversion of Saint Paul', rank: 'feast', colour: 'white' },
  '02-02': { name: 'The Presentation of the Lord', rank: 'feast', colour: 'white', lord: true },
  '02-22': { name: 'The Chair of Saint Peter', rank: 'feast', colour: 'white' },
  '03-19': { name: 'Saint Joseph', rank: 'solemnity', colour: 'white' },
  '03-25': { name: 'The Annunciation of the Lord', rank: 'solemnity', colour: 'blue', marian: true },
  '04-25': { name: 'Saint Mark', rank: 'feast', colour: 'red', emblem: 'palm' },
  '05-03': { name: 'Saints Philip and James', rank: 'feast', colour: 'red', emblem: 'palm' },
  '05-14': { name: 'Saint Matthias', rank: 'feast', colour: 'red', emblem: 'palm' },
  '05-31': { name: 'The Visitation of the Blessed Virgin Mary', rank: 'feast', colour: 'blue', marian: true },
  '06-24': { name: 'The Nativity of Saint John the Baptist', rank: 'solemnity', colour: 'white' },
  '06-29': { name: 'Saints Peter and Paul', rank: 'solemnity', colour: 'red', emblem: 'palm' },
  '07-03': { name: 'Saint Thomas', rank: 'feast', colour: 'red', emblem: 'palm' },
  '07-22': { name: 'Saint Mary Magdalene', rank: 'feast', colour: 'white' },
  '07-25': { name: 'Saint James', rank: 'feast', colour: 'red', emblem: 'palm' },
  '08-06': { name: 'The Transfiguration of the Lord', rank: 'feast', colour: 'white', lord: true },
  '08-10': { name: 'Saint Lawrence', rank: 'feast', colour: 'red', emblem: 'palm' },
  '08-15': { name: 'The Assumption of the Blessed Virgin Mary', rank: 'solemnity', colour: 'blue', marian: true },
  '08-22': { name: 'The Queenship of the Blessed Virgin Mary', rank: 'memorial', colour: 'blue', marian: true },
  '08-24': { name: 'Saint Bartholomew', rank: 'feast', colour: 'red', emblem: 'palm' },
  '09-08': { name: 'The Nativity of the Blessed Virgin Mary', rank: 'feast', colour: 'blue', marian: true },
  '09-14': { name: 'The Exaltation of the Holy Cross', rank: 'feast', colour: 'red', emblem: 'cross', lord: true },
  '09-15': { name: 'Our Lady of Sorrows', rank: 'memorial', colour: 'blue', marian: true },
  '09-21': { name: 'Saint Matthew', rank: 'feast', colour: 'red', emblem: 'palm' },
  '09-29': { name: 'Saints Michael, Gabriel and Raphael', rank: 'feast', colour: 'white' },
  '10-07': { name: 'Our Lady of the Rosary', rank: 'memorial', colour: 'blue', marian: true },
  '10-18': { name: 'Saint Luke', rank: 'feast', colour: 'red', emblem: 'palm' },
  '10-28': { name: 'Saints Simon and Jude', rank: 'feast', colour: 'red', emblem: 'palm' },
  '11-01': { name: 'All Saints', rank: 'solemnity', colour: 'white' },
  '11-02': { name: 'All Souls', rank: 'solemnity', colour: 'violet', emblem: 'cross' },
  '11-09': { name: 'The Dedication of the Lateran Basilica', rank: 'feast', colour: 'white', lord: true },
  '11-21': { name: 'The Presentation of the Blessed Virgin Mary', rank: 'memorial', colour: 'blue', marian: true },
  '11-30': { name: 'Saint Andrew', rank: 'feast', colour: 'red', emblem: 'palm' },
  '12-08': { name: 'The Immaculate Conception', rank: 'solemnity', colour: 'blue', marian: true },
  '12-12': { name: 'Our Lady of Guadalupe', rank: 'feast', colour: 'blue', marian: true },
  '12-25': { name: 'The Nativity of the Lord', rank: 'solemnity', colour: 'white', emblem: 'star', lord: true },
  '12-26': { name: 'Saint Stephen', rank: 'feast', colour: 'red', emblem: 'palm' },
  '12-27': { name: 'Saint John', rank: 'feast', colour: 'white' },
  '12-28': { name: 'The Holy Innocents', rank: 'feast', colour: 'red', emblem: 'palm' },
};

const SEASON_LABEL: Record<LiturgicalSeason, string> = {
  advent: 'Advent', christmas: 'Christmas', ordinary: 'Ordinary Time', lent: 'Lent', triduum: 'The Sacred Triduum', easter: 'Easter',
};
const SEASON_COLOUR: Record<LiturgicalSeason, LiturgicalColour> = {
  advent: 'violet', christmas: 'white', ordinary: 'green', lent: 'violet', triduum: 'white', easter: 'white',
};
const SEASON_EMBLEM: Record<LiturgicalSeason, LiturgicalEmblem> = {
  advent: 'wreath', christmas: 'star', ordinary: 'wheat', lent: 'cross', triduum: 'chalice', easter: 'lily',
};

/** The season and its week, before any feast. */
function seasonOf(n: number): { season: LiturgicalSeason; week: number } {
  const { y } = parts(n);
  const adv = adventSunday(y);
  const christmas = ymd(y, 12, 25);
  if (n >= adv && n < christmas) return { season: 'advent', week: Math.floor((n - adv) / 7) + 1 };
  if (n >= christmas) return { season: 'christmas', week: 1 };
  const botl = baptismOfTheLord(y);
  if (n <= botl) return { season: 'christmas', week: 1 };
  const e = easter(y);
  const ashWed = e - 46;
  const holyThursday = e - 3;
  const pentecost = e + 49;
  if (n >= holyThursday && n < e) return { season: 'triduum', week: 1 };
  if (n >= ashWed && n < e) return { season: 'lent', week: n < ashWed + 4 ? 0 : Math.floor((n - (ashWed + 4)) / 7) + 1 };
  if (n >= e && n <= pentecost) return { season: 'easter', week: Math.floor((n - e) / 7) + 1 };
  // Ordinary Time: from the day after the Baptism to Ash Wednesday, then from Pentecost Monday,
  // counted back from Christ the King (week 34) so the last weeks are always right.
  if (n < ashWed) return { season: 'ordinary', week: Math.floor((n - botl - 1 + weekday(botl + 1)) / 7) + 1 };
  const christTheKing = adv - 7;
  return { season: 'ordinary', week: Math.max(1, 34 - Math.floor((christTheKing - (n - weekday(n))) / 7)) };
}

/** Days tied to Easter and Advent, which outrank the fixed table on their own day. */
function moveable(n: number): Fixed & { emblem?: LiturgicalEmblem } | null {
  const { y } = parts(n);
  const e = easter(y);
  const pentecost = e + 49;
  const trinity = pentecost + 7;
  const named: Record<number, Fixed> = {
    [e - 46]: { name: 'Ash Wednesday', rank: 'solemnity', colour: 'violet', emblem: 'cross' },
    [e - 21]: { name: 'Laetare Sunday', rank: 'solemnity', colour: 'rose', emblem: 'cross' },
    [e - 7]: { name: 'Palm Sunday', rank: 'solemnity', colour: 'red', emblem: 'palm' },
    [e - 3]: { name: 'Holy Thursday', rank: 'solemnity', colour: 'white', emblem: 'chalice' },
    [e - 2]: { name: 'Good Friday', rank: 'solemnity', colour: 'red', emblem: 'cross' },
    [e - 1]: { name: 'Holy Saturday', rank: 'solemnity', colour: 'violet', emblem: 'cross' },
    [e]: { name: 'Easter Sunday', rank: 'solemnity', colour: 'white', emblem: 'lily' },
    [e + 7]: { name: 'Divine Mercy Sunday', rank: 'solemnity', colour: 'white', emblem: 'lily' },
    [e + 42]: { name: 'The Ascension of the Lord', rank: 'solemnity', colour: 'white', emblem: 'lily' },
    [pentecost]: { name: 'Pentecost', rank: 'solemnity', colour: 'red', emblem: 'flame' },
    [pentecost + 1]: { name: 'Mary, Mother of the Church', rank: 'memorial', colour: 'blue', marian: true },
    [trinity]: { name: 'The Most Holy Trinity', rank: 'solemnity', colour: 'white', emblem: 'star' },
    [trinity + 7]: { name: 'The Most Holy Body and Blood of Christ', rank: 'solemnity', colour: 'white', emblem: 'chalice' },
    [pentecost + 19]: { name: 'The Most Sacred Heart of Jesus', rank: 'solemnity', colour: 'white', emblem: 'flame' },
    [pentecost + 20]: { name: 'The Immaculate Heart of Mary', rank: 'memorial', colour: 'blue', marian: true },
    [adventSunday(y) - 7]: { name: 'Christ the King', rank: 'solemnity', colour: 'white', emblem: 'star' },
    [adventSunday(y) + 14]: { name: 'Gaudete Sunday', rank: 'solemnity', colour: 'rose', emblem: 'wreath' },
  };
  return named[n] ?? null;
}

/** The fixed feast kept on this day, with the US transfers of a solemnity that meets a higher Sunday or Holy Week. */
function fixedOn(n: number, season: LiturgicalSeason): Fixed | null {
  const { y, m, d } = parts(n);
  const key = (mm: number, dd: number) => `${String(mm).padStart(2, '0')}-${String(dd).padStart(2, '0')}`;
  const e = easter(y);
  const palm = e - 7;
  // Saint Joseph and the Annunciation, moved out of Holy Week and the Octave of Easter, or off a Sunday of Lent
  const joseph = (() => {
    const at = ymd(y, 3, 19);
    if (at >= palm && at <= e + 7) return palm - 1;
    return weekday(at) === 0 ? at + 1 : at;
  })();
  const annunciation = (() => {
    const at = ymd(y, 3, 25);
    if (at >= palm && at <= e + 7) return e + 8;
    return weekday(at) === 0 ? at + 1 : at;
  })();
  if (n === joseph) return FIXED['03-19']!;
  if (n === annunciation) return FIXED['03-25']!;
  const immaculate = (() => { const at = ymd(y, 12, 8); return weekday(at) === 0 ? at + 1 : at; })();
  if (n === immaculate) return FIXED['12-08']!;
  const here = key(m, d);
  if (here === '03-19' || here === '03-25' || here === '12-08') return null;
  const f = FIXED[here];
  if (!f) return null;
  const sunday = weekday(n) === 0;
  if (sunday && f.rank !== 'solemnity' && (season !== 'ordinary' || !f.lord)) return null;
  // a memorial dresses only Ordinary Time; in a season it is kept under the season's colour
  if (f.rank === 'memorial' && season !== 'ordinary') return { ...f, colour: SEASON_COLOUR[season] };
  return f;
}

/** The house's whole answer for one day. */
export function liturgicalDay(day: string): LiturgicalDay {
  const n = dayNum(day);
  const { season, week } = seasonOf(n);
  const named = moveable(n) ?? fixedOn(n, season);
  const colour = named?.colour ?? SEASON_COLOUR[season];
  const marian = named?.marian === true && colour === 'blue';
  const emblem: LiturgicalEmblem = marian ? 'marian' : named?.emblem ?? (named && colour === 'white' && season === 'ordinary' ? 'star' : SEASON_EMBLEM[season]);
  return {
    day,
    season,
    week,
    seasonLabel: SEASON_LABEL[season],
    feast: named?.name ?? null,
    rank: named?.rank ?? null,
    marian,
    colour,
    emblem,
    theme: `lit-${colour}`,
  };
}

/** The ordinal the wall writes ("second week"). */
export function weekWords(week: number): string {
  const words = ['first', 'second', 'third', 'fourth', 'fifth', 'sixth', 'seventh', 'eighth'];
  return week >= 1 && week <= words.length ? `${words[week - 1]} week` : `week ${week}`;
}
