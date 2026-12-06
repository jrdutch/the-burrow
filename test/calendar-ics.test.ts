import { afterEach, describe, expect, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createApp } from '../server/app.ts';
import { feedConfig, feedRow, liveFeeds, seedFeeds } from '../server/modules/calendar/feeds.ts';
import { resetCalendarFetch, setCalendarFetch } from '../server/modules/calendar/google.ts';
import { eventsFromIcs, icsUrlFor } from '../server/modules/calendar/ics.ts';
import { syncFeed, syncWindow, toRow } from '../server/modules/calendar/sync.ts';

/**
 * A calendar read from its private iCal address (server/modules/calendar/ics.ts):
 * Google's own export shape, repeating events expanded in the family's window,
 * and the same atomic mirror replace as the Calendar API path.
 */

const AT = Date.parse('2026-12-05T18:00:00Z');

const ICS = [
  'BEGIN:VCALENDAR',
  'PRODID:-//Google Inc//Google Calendar 70.9054//EN',
  'VERSION:2.0',
  'X-WR-CALNAME:Family',
  'X-WR-TIMEZONE:America/Chicago',
  'BEGIN:VTIMEZONE',
  'TZID:America/Chicago',
  'BEGIN:DAYLIGHT',
  'TZOFFSETFROM:-0600',
  'TZOFFSETTO:-0500',
  'TZNAME:CDT',
  'DTSTART:19700308T020000',
  'RRULE:FREQ=YEARLY;BYMONTH=3;BYDAY=2SU',
  'END:DAYLIGHT',
  'BEGIN:STANDARD',
  'TZOFFSETFROM:-0500',
  'TZOFFSETTO:-0600',
  'TZNAME:CST',
  'DTSTART:19701101T020000',
  'RRULE:FREQ=YEARLY;BYMONTH=11;BYDAY=1SU',
  'END:STANDARD',
  'END:VTIMEZONE',
  // One evening event, Central time.
  'BEGIN:VEVENT',
  'DTSTART;TZID=America/Chicago:20261208T180000',
  'DTEND;TZID=America/Chicago:20261208T193000',
  'DTSTAMP:20261201T120000Z',
  'UID:recital@google.com',
  'SUMMARY:Piano recital',
  'LOCATION:Parish hall',
  'LAST-MODIFIED:20261130T150000Z',
  'STATUS:CONFIRMED',
  'END:VEVENT',
  // An all-day feast.
  'BEGIN:VEVENT',
  'DTSTART;VALUE=DATE:20261208',
  'DTEND;VALUE=DATE:20261209',
  'UID:immaculate@google.com',
  'SUMMARY:Immaculate Conception',
  'DTSTAMP:20261201T120000Z',
  'END:VEVENT',
  // Weekly practice on Tuesdays: one week skipped, one moved, one cancelled.
  'BEGIN:VEVENT',
  'DTSTART;TZID=America/Chicago:20261103T170000',
  'DTEND;TZID=America/Chicago:20261103T180000',
  'RRULE:FREQ=WEEKLY;BYDAY=TU;COUNT=12',
  'EXDATE;TZID=America/Chicago:20261208T170000',
  'UID:practice@google.com',
  'SUMMARY:Basketball practice',
  'DTSTAMP:20261101T120000Z',
  'END:VEVENT',
  'BEGIN:VEVENT',
  'RECURRENCE-ID;TZID=America/Chicago:20261215T170000',
  'DTSTART;TZID=America/Chicago:20261215T183000',
  'DTEND;TZID=America/Chicago:20261215T193000',
  'UID:practice@google.com',
  'SUMMARY:Basketball practice (late)',
  'DTSTAMP:20261201T120000Z',
  'END:VEVENT',
  'BEGIN:VEVENT',
  'RECURRENCE-ID;TZID=America/Chicago:20261222T170000',
  'DTSTART;TZID=America/Chicago:20261222T170000',
  'DTEND;TZID=America/Chicago:20261222T180000',
  'UID:practice@google.com',
  'SUMMARY:Basketball practice',
  'STATUS:CANCELLED',
  'DTSTAMP:20261201T120000Z',
  'END:VEVENT',
  // Far outside the window: never mirrored.
  'BEGIN:VEVENT',
  'DTSTART:20250101T150000Z',
  'DTEND:20250101T160000Z',
  'UID:old@google.com',
  'SUMMARY:Last year',
  'DTSTAMP:20250101T120000Z',
  'END:VEVENT',
  'END:VCALENDAR',
].join('\r\n');

const rowsOf = (text: string) =>
  eventsFromIcs(text, syncWindow(AT, 'America/Chicago'))
    .map((e) => toRow('family', e))
    .filter((r): r is NonNullable<typeof r> => r !== null);

describe('reading Google’s iCal export', () => {
  test('a timed event keeps its exact instant across the Central time zone', () => {
    const recital = rowsOf(ICS).find((r) => r.title === 'Piano recital')!;
    expect(recital).toMatchObject({ id: 'family:recital@google.com', all_day: 0, location: 'Parish hall' });
    expect(new Date(recital.start_at!).toISOString()).toBe('2026-12-09T00:00:00.000Z'); // 6 PM CST
    expect(new Date(recital.end_at!).toISOString()).toBe('2026-12-09T01:30:00.000Z');
    expect(recital.updated_at).toBe('2026-11-30T15:00:00.000Z');
  });

  test('an all-day event is a date range, end exclusive', () => {
    expect(rowsOf(ICS).find((r) => r.title === 'Immaculate Conception')).toMatchObject({
      all_day: 1, start_date: '2026-12-08', end_date: '2026-12-09', start_at: null,
    });
  });

  test('a repeating event: skipped weeks stay skipped, a moved one moves, a cancelled one is gone', () => {
    const practice = rowsOf(ICS).filter((r) => r.title.startsWith('Basketball practice'))
      .map((r) => `${new Date(r.start_at!).toISOString()} ${r.title}`).sort();
    // COUNT=12 from Nov 3 runs to Jan 19; the window is Nov 5 .. Feb 3.
    expect(practice).toEqual([
      '2026-11-10T23:00:00.000Z Basketball practice',
      '2026-11-17T23:00:00.000Z Basketball practice',
      '2026-11-24T23:00:00.000Z Basketball practice',
      '2026-12-01T23:00:00.000Z Basketball practice',
      // Dec 8 skipped (EXDATE)
      '2026-12-16T00:30:00.000Z Basketball practice (late)',
      // Dec 22 cancelled
      '2026-12-29T23:00:00.000Z Basketball practice',
      '2027-01-05T23:00:00.000Z Basketball practice',
      '2027-01-12T23:00:00.000Z Basketball practice',
      '2027-01-19T23:00:00.000Z Basketball practice',
    ]);
    const ids = rowsOf(ICS).filter((r) => r.title.startsWith('Basketball')).map((r) => r.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids).toContain('family:practice@google.com_20261215T230000Z');
  });

  test('events outside the window are left out', () => {
    expect(rowsOf(ICS).some((r) => r.title === 'Last year')).toBe(false);
  });

  test('the link setting accepts https and webcal, and refuses anything else', () => {
    const before = process.env.BURROW_CAL_FAMILY_ICS_URL;
    try {
      process.env.BURROW_CAL_FAMILY_ICS_URL = 'webcal://calendar.google.com/calendar/ical/x/private-y/basic.ics';
      expect(icsUrlFor('family')).toBe('https://calendar.google.com/calendar/ical/x/private-y/basic.ics');
      process.env.BURROW_CAL_FAMILY_ICS_URL = 'file:///etc/passwd';
      expect(icsUrlFor('family')).toBeNull();
    } finally {
      if (before === undefined) delete process.env.BURROW_CAL_FAMILY_ICS_URL; else process.env.BURROW_CAL_FAMILY_ICS_URL = before;
    }
  });
});

describe('an iCal feed in the sync', () => {
  const saved = { ...process.env };
  afterEach(() => {
    for (const k of ['BURROW_CAL_FAMILY_ICS_URL', 'BURROW_CAL_FAMILY_REFRESH_TOKEN', 'BURROW_CAL_FAMILY_CALENDAR_ID', 'BURROW_CAL_CLIENT_ID', 'BURROW_CAL_CLIENT_SECRET']) {
      if (saved[k] === undefined) delete process.env[k]; else process.env[k] = saved[k];
    }
  });

  test('needs no OAuth client, and replaces the family window atomically', async () => {
    for (const k of ['BURROW_CAL_FAMILY_REFRESH_TOKEN', 'BURROW_CAL_FAMILY_CALENDAR_ID', 'BURROW_CAL_CLIENT_ID', 'BURROW_CAL_CLIENT_SECRET']) delete process.env[k];
    process.env.BURROW_CAL_FAMILY_ICS_URL = 'https://calendar.google.com/calendar/ical/fam/private-secret/basic.ics';
    expect(feedConfig('family').configured).toBe(true);
    expect(liveFeeds().map((f) => f.id)).toContain('family');

    const tmp = mkdtempSync(join(tmpdir(), 'burrow-ics-'));
    const app = createApp(join(tmp, 'b.sqlite'));
    const fetched: string[] = [];
    setCalendarFetch(async (input) => {
      fetched.push(String(input));
      return new Response(ICS, { status: 200, headers: { 'content-type': 'text/calendar' } });
    });
    try {
      // The real start: seeding must not call an iCal feed "missing its OAuth client".
      seedFeeds(app.db, AT);
      expect(feedRow(app.db, 'family')?.state).toBe('not_connected');
      expect(feedRow(app.db, 'family')?.last_error).toBeNull();
      const outcome = await syncFeed(app.db, 'family', AT);
      expect(outcome).toMatchObject({ feed: 'family', result: 'synced' });
      expect(fetched).toEqual(['https://calendar.google.com/calendar/ical/fam/private-secret/basic.ics']);
      const titles = app.db.query<{ title: string }, []>("SELECT title FROM calendar_events WHERE feed_id = 'family'").all().map((r) => r.title);
      expect(titles).toContain('Piano recital');
      expect(titles).toContain('Basketball practice (late)');
      expect(app.db.query<{ state: string }, []>("SELECT state FROM calendar_feeds WHERE id = 'family'").get()?.state).toBe('connected');

      // A reset link answers 404: the feed stops, says why, and does not hammer Google.
      setCalendarFetch(async () => new Response('Not found', { status: 404 }));
      const refused = await syncFeed(app.db, 'family', AT + 600_000);
      expect(refused.result).toBe('disconnected');
      expect(refused.error).toContain('reset');
      expect(refused.error).not.toContain('private-secret');
    } finally {
      resetCalendarFetch();
      app.db.close();
      rmSync(tmp, { recursive: true, force: true });
    }
  });
});
