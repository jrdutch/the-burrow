/**
 * The Church's year in the house: the season the Burrow is dressed in, and the saint of the day.
 *
 * The season is worked out here, clock-free, from shared/liturgy.ts, and the wall's header draws its
 * emblem. With BURROW_LITURGY_COLOURS=on the house also paints in the day's colour (the `season` hook
 * answers `lit-violet`, `lit-blue`…; a Christmas season the family switched on still wins, being asked
 * first). BURROW_LITURGY=off takes the whole module off the wall.
 *
 * The saint is the family's own Home Assistant sensors (by default sensor.saint_of_the_day with
 * its _bio, _image and _link companions; BURROW_SAINT_ENTITY names another), read from the house's
 * cached states. Its picture is fetched by the Burrow, checked to be a real picture by its first
 * bytes, kept for the day, and served to the wall from here, so the wall never reaches the web.
 */
import type { BurrowModule, PanelApiCtx, ViewCtx } from '../../module.ts';
import { currentMapHomeAssistant } from '../../demo/index.ts';
import { dayOf } from '../calendar/time.ts';
import { rasterInfo } from '../map/artwork.ts';
import { liturgicalDay, weekWords, type LiturgicalDay } from '../../../shared/liturgy.ts';
import type { DB } from '../../db.ts';
import { prayerWeekFor, type PrayerWeek } from './prayer.ts';

export type LiturgySaint = { name: string; bio: string | null; link: string | null; image: string | null };
export type LiturgyBlock = {
  day: string;
  season: LiturgicalDay['season'];
  seasonLabel: string;
  week: number;
  weekWords: string;
  feast: string | null;
  marian: boolean;
  colour: LiturgicalDay['colour'];
  emblem: LiturgicalDay['emblem'];
  saint: LiturgySaint | null;
  /** Who leads prayer Monday to Friday (prayer.ts); absent where no house was asked. */
  prayer?: PrayerWeek | null;
};

const on = () => (process.env.BURROW_LITURGY ?? '').trim().toLowerCase() !== 'off';
const colours = () => on() && (process.env.BURROW_LITURGY_COLOURS ?? '').trim().toLowerCase() === 'on';
const saintEntity = () => (process.env.BURROW_SAINT_ENTITY ?? '').trim() || 'sensor.saint_of_the_day';
const IMAGE_PATH = '/api/panel/m/liturgy/saint.jpg';
const MAX_IMAGE = 3 * 1024 * 1024;

function state(id: string): string | null {
  const value = currentMapHomeAssistant()?.getState(id)?.state?.trim();
  return value && value !== 'unknown' && value !== 'unavailable' ? value : null;
}

const httpUrl = (raw: string | null) => {
  if (!raw) return null;
  try { const u = new URL(raw); return u.protocol === 'https:' || u.protocol === 'http:' ? u.href : null; } catch { return null; }
};

/** Today's saint from the house's sensors, or null when there is no house or no saint. */
export function saintToday(): LiturgySaint | null {
  const base = saintEntity();
  const name = state(base);
  if (!name) return null;
  const image = httpUrl(state(`${base}_image`));
  return {
    name: name.slice(0, 120),
    bio: state(`${base}_bio`)?.slice(0, 600) ?? null,
    link: httpUrl(state(`${base}_link`)),
    image: image ? `${IMAGE_PATH}?v=${encodeURIComponent(name).slice(0, 80)}` : null,
  };
}

export function liturgyBlock(today: Date, db?: DB): LiturgyBlock {
  const day = dayOf(today.getTime());
  const l = liturgicalDay(day);
  return {
    day, season: l.season, seasonLabel: l.seasonLabel, week: l.week, weekWords: weekWords(l.week),
    feast: l.feast, marian: l.marian, colour: l.colour, emblem: l.emblem, saint: saintToday(),
    ...(db ? { prayer: prayerWeekFor(db, today) } : {}),
  };
}

// The saint's picture, fetched once per address and kept (one at a time: the day's saint).
let kept: { url: string; bytes: Uint8Array; mime: string } | null = null;
let fetching: Promise<void> | null = null;
type Fetch = (input: string, init?: RequestInit) => Promise<Response>;
let fetchImpl: Fetch = (input, init) => fetch(input, init);
/** Tests swap the network. */
export function setLiturgyFetchForTests(f: Fetch | null): void { fetchImpl = f ?? ((input, init) => fetch(input, init)); kept = null; fetching = null; }

async function saintImage(): Promise<Response> {
  const none = () => new Response(null, { status: 404, headers: { 'cache-control': 'no-store' } });
  const url = httpUrl(state(`${saintEntity()}_image`));
  if (!url) return none();
  if (kept?.url !== url) {
    fetching ??= (async () => {
      try {
        const res = await fetchImpl(url, { redirect: 'follow', signal: AbortSignal.timeout(10_000) });
        if (!res.ok) { await res.body?.cancel(); return; }
        const length = Number(res.headers.get('content-length') ?? 0);
        if (length > MAX_IMAGE) { await res.body?.cancel(); return; }
        const bytes = new Uint8Array(await res.arrayBuffer());
        // a big painting is fine; only the header is checked here, never trusted by its extension
        const info = bytes.length <= MAX_IMAGE ? rasterHead(bytes) : null;
        if (info) kept = { url, bytes, mime: info };
      } catch { /* the wall simply shows no picture */ } finally { fetching = null; }
    })();
    await fetching;
  }
  if (kept?.url !== url) return none();
  return new Response(Buffer.from(kept.bytes), {
    headers: { 'content-type': kept.mime, 'cache-control': 'private, max-age=3600', 'x-content-type-options': 'nosniff', 'content-security-policy': "default-src 'none'" },
  });
}

/** The picture's type by its magic bytes: JPEG, PNG or WebP (any size; rasterInfo's caps are for album art). */
export function rasterHead(b: Uint8Array): string | null {
  if (b.length > 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'image/jpeg';
  if (b.length > 8 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return rasterInfo(b)?.mime ?? 'image/png';
  if (b.length > 12 && String.fromCharCode(...b.slice(0, 4)) === 'RIFF' && String.fromCharCode(...b.slice(8, 12)) === 'WEBP') return 'image/webp';
  return null;
}

async function panelApi(ctx: PanelApiCtx): Promise<Response | null> {
  if (ctx.method === 'GET' && ctx.subPath === '/saint.jpg') return saintImage();
  return null;
}

/** The days ahead that are more than a weekday of their season: the family's next feasts. */
export function feastsAhead(today: Date, days = 21): { day: string; feast: string; colour: LiturgicalDay['colour']; marian: boolean }[] {
  const out: { day: string; feast: string; colour: LiturgicalDay['colour']; marian: boolean }[] = [];
  for (let i = 1; i <= days; i++) {
    const l = liturgicalDay(dayOf(today.getTime() + i * 86_400_000));
    if (l.feast) out.push({ day: l.day, feast: l.feast, colour: l.colour, marian: l.marian });
  }
  return out;
}

function widget(ctx: ViewCtx) {
  return on() ? liturgyBlock(ctx.today, ctx.db) : null;
}

export const liturgy: BurrowModule = {
  id: 'liturgy',
  title: 'The Church Year',
  nav: { label: 'The Church Year', glyph: '✝', href: '/liturgy', order: 72 },
  migrations: [],
  routes: [
    { method: 'GET', path: '/today', scope: 'liturgy:read', handler: (ctx) => { const now = new Date(); return { ...liturgyBlock(now, ctx.db), image: saintToday()?.image ? '/api/m/liturgy/saint.jpg' : null, ahead: feastsAhead(now) }; } },
    { method: 'GET', path: '/saint.jpg', scope: 'liturgy:read', handler: () => saintImage() },
  ],
  widget,
  panel: (ctx) => (on() ? liturgyBlock(ctx.today, ctx.db) : null),
  panelApi,
  season: ({ today }) => {
    if (!colours()) return null;
    const l = liturgicalDay(dayOf(today.getTime()));
    return { name: l.theme };
  },
  // Worked out from the date and read from Home Assistant: nothing of it is the Burrow's to keep.
  exportContent: () => [],
};
