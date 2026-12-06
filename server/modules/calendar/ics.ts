/**
 * A calendar read from its private iCal address, with no Google sign-in.
 *
 * Google gives every calendar a "Secret address in iCal format": a read-only
 * URL that never expires until its owner resets it. A feed that has one
 * (`BURROW_CAL_<FEED>_ICS_URL`) is read from it instead of the Calendar API, so
 * a family whose Google Cloud app cannot leave Testing (and whose refresh
 * tokens would die every seven days) still gets a calendar that just keeps
 * working. It is read-only by nature: the wall cannot write through it.
 *
 * Each event in the window becomes the same `GoogleEvent` shape `toRow` already
 * understands, so the mirror, the wall and every surface stay exactly as they
 * are. Repeating events are expanded here (ical.js handles RRULE, EXDATE and
 * one-off changes by RECURRENCE-ID); a cancelled occurrence is simply left out.
 *
 * The URL is a secret: it is never logged, never shown, never stored. Reading it
 * is google.ts's job (`readIcs`), the module's one reader; this file only parses.
 */
import ICAL from 'ical.js';
import type { GoogleEvent } from './google.ts';
import type { SyncWindow } from './sync.ts';

/** Occurrences of one repeating event looked at before giving up (a daily event over years is ~1,000). */
const MAX_STEPS = 5_000;

export function icsUrlFor(feed: string): string | null {
  const raw = process.env[`BURROW_CAL_${feed.toUpperCase()}_ICS_URL`]?.trim();
  if (!raw) return null;
  try {
    const url = new URL(raw.replace(/^webcal:\/\//i, 'https://'));
    return url.protocol === 'https:' || url.protocol === 'http:' ? url.href : null;
  } catch {
    return null;
  }
}

function dateKey(t: ICAL.Time): string {
  const p = (n: number) => String(n).padStart(2, '0');
  return `${t.year}-${p(t.month)}-${p(t.day)}`;
}

function stamp(t: ICAL.Time): string {
  return t.toJSDate().toISOString();
}

function textOf(event: ICAL.Event, name: string): string | undefined {
  const v = event.component.getFirstPropertyValue(name);
  return typeof v === 'string' ? v : undefined;
}

function updatedOf(event: ICAL.Event): string | undefined {
  const v = event.component.getFirstPropertyValue('last-modified') ?? event.component.getFirstPropertyValue('dtstamp');
  return v instanceof ICAL.Time ? stamp(v) : undefined;
}

/** One occurrence as the Calendar API would have sent it. */
function asGoogle(id: string, item: ICAL.Event, start: ICAL.Time, end: ICAL.Time | null): GoogleEvent {
  const cancelled = (textOf(item, 'status') ?? '').toUpperCase() === 'CANCELLED';
  const base = {
    id,
    status: cancelled ? 'cancelled' : 'confirmed',
    summary: item.summary,
    location: item.location || undefined,
    updated: updatedOf(item),
  };
  if (start.isDate) {
    return { ...base, start: { date: dateKey(start) }, end: { date: end ? dateKey(end) : undefined } } as GoogleEvent;
  }
  return { ...base, start: { dateTime: stamp(start) }, end: { dateTime: end ? stamp(end) : undefined } } as GoogleEvent;
}

/** An instance id the way Google writes them: `<uid>_<start in UTC>` (or `<uid>_<YYYYMMDD>` all day). */
function instanceId(uid: string, start: ICAL.Time): string {
  const key = start.isDate ? dateKey(start).replaceAll('-', '') : stamp(start).replace(/[-:]/g, '').replace(/\.\d{3}/, '');
  return `${uid}_${key}`;
}

/** Every occurrence in the window, as `GoogleEvent`s. Pure: no network, no clock. */
export function eventsFromIcs(text: string, window: SyncWindow): GoogleEvent[] {
  const root = new ICAL.Component(ICAL.parse(text));
  // Google names its zones with VTIMEZONE blocks; register them so local times convert exactly.
  for (const zone of root.getAllSubcomponents('vtimezone')) {
    try { ICAL.TimezoneService.register(new ICAL.Timezone(zone)); } catch { /* an odd zone falls back to floating time */ }
  }
  const from = Date.parse(window.timeMin);
  const to = Date.parse(window.timeMax);
  const overlaps = (start: ICAL.Time, end: ICAL.Time | null) => {
    const s = start.toJSDate().getTime();
    const e = end ? end.toJSDate().getTime() : s;
    return s < to && Math.max(e, s + 1) > from;
  };

  const vevents = root.getAllSubcomponents('vevent');
  const masters = new Map<string, ICAL.Event>();
  const exceptions: ICAL.Event[] = [];
  for (const component of vevents) {
    const event = new ICAL.Event(component);
    if (!event.uid || !event.startDate) continue;
    if (component.hasProperty('recurrence-id')) exceptions.push(event);
    else masters.set(event.uid, event);
  }
  // A changed occurrence belongs to its series; one whose series is missing stands alone.
  const orphans: ICAL.Event[] = [];
  for (const exception of exceptions) {
    const master = masters.get(exception.uid);
    if (master?.isRecurring()) master.relateException(exception);
    else orphans.push(exception);
  }

  const out: GoogleEvent[] = [];
  for (const event of [...masters.values(), ...orphans]) {
    if (!event.isRecurring()) {
      if (overlaps(event.startDate, event.endDate)) out.push(asGoogle(event.uid, event, event.startDate, event.endDate));
      continue;
    }
    const iterator = event.iterator();
    for (let step = 0, next = iterator.next(); next && step < MAX_STEPS; step++, next = iterator.next()) {
      const details = event.getOccurrenceDetails(next);
      if (details.startDate.toJSDate().getTime() >= to) break;
      if (!overlaps(details.startDate, details.endDate)) continue;
      out.push(asGoogle(instanceId(event.uid, details.recurrenceId), details.item, details.startDate, details.endDate));
    }
  }
  return out;
}
