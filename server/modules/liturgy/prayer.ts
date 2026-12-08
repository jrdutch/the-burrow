/**
 * Who leads the family's prayer, Monday to Friday.
 *
 * Each week the leaders are drawn at random, one per weekday, and the draw is the same for that week
 * wherever it is asked (the wall, a phone, a reload): it is seeded by the week's Monday, so nothing is
 * stored and nobody can re-roll it. With five leaders each leads once a week; with fewer, the list goes
 * round again; with more, the ones not drawn sit that week out. On Saturday and Sunday the wall shows the
 * week ahead.
 *
 * The leaders are BURROW_PRAYER_LEADERS (usernames, comma separated) or, unset, every member of the family
 * who is not a parent.
 */
import type { DB } from '../../db.ts';
import { dayOf } from '../calendar/time.ts';
import { namePeople } from '../../lib/guests.ts';

export const PRAYER_WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri'] as const;
export type PrayerWeekday = (typeof PRAYER_WEEKDAYS)[number];
export type PrayerPerson = { id: string; name: string; glyph: string };
export type PrayerDay = { weekday: PrayerWeekday; day: string; person: PrayerPerson };
export type PrayerWeek = { label: 'This week' | 'Next week'; monday: string; days: PrayerDay[]; today: string | null };

const MS = 86_400_000;
const toDay = (n: number) => new Date(n * MS).toISOString().slice(0, 10);
const fromDay = (day: string) => Math.round(Date.UTC(Number(day.slice(0, 4)), Number(day.slice(5, 7)) - 1, Number(day.slice(8, 10))) / MS);

/** FNV-1a: a small, stable hash of the week's name. */
function hash(text: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 0x01000193) >>> 0;
  return h;
}

/** mulberry32: a seeded random number generator, so one week always draws the same. */
function seeded(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** The week the wall shows on `day` (YYYY-MM-DD): this week on a weekday, the week ahead at the weekend. */
export function prayerWeek(people: readonly PrayerPerson[], day: string): PrayerWeek | null {
  if (people.length === 0) return null;
  const n = fromDay(day);
  const weekday = (new Date(n * MS).getUTCDay() + 6) % 7; // Monday 0 … Sunday 6
  const weekend = weekday >= 5;
  const monday = n - weekday + (weekend ? 7 : 0);
  const random = seeded(hash(`prayer:${toDay(monday)}`));
  // A fixed starting order (by id), so the draw depends on the week alone, not on how the list was read.
  const deck = [...people].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  for (let i = deck.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [deck[i], deck[j]] = [deck[j]!, deck[i]!];
  }
  const days = PRAYER_WEEKDAYS.map((name, i) => ({ weekday: name, day: toDay(monday + i), person: deck[i % deck.length]! }));
  return { label: weekend ? 'Next week' : 'This week', monday: toDay(monday), days, today: weekend ? null : day };
}

/** The family's prayer leaders: the usernames in BURROW_PRAYER_LEADERS, in that order, or every member who is not a parent. */
export function prayerLeaders(db: DB): PrayerPerson[] {
  const named = (process.env.BURROW_PRAYER_LEADERS ?? '').split(',').map((s) => s.trim().toLowerCase()).filter(Boolean);
  // guests: filtered by helper: members only, and every name leaves through namePeople for the bare wall
  const rows = db.query<PrayerPerson & { username: string }, []>(
    "SELECT id, name, glyph, username FROM users WHERE role = 'member' AND disabled_at IS NULL ORDER BY sort, name",
  ).all();
  const chosen = named.length ? named.flatMap((u) => rows.filter((r) => r.username.toLowerCase() === u)) : rows;
  return namePeople(db, chosen.map(({ id, name, glyph }) => ({ id, name, glyph })), null);
}

/** The prayer week for the house's day now. */
export function prayerWeekFor(db: DB, today: Date): PrayerWeek | null {
  return prayerWeek(prayerLeaders(db), dayOf(today.getTime()));
}
