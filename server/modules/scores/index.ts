/**
 * The family's teams on the wall: the score of a game being played, the last result, or when the next
 * game is, read from Home Assistant's Team Tracker sensors (github.com/vasqued2/ha-teamtracker).
 *
 * BURROW_TEAMS names the sensors, in the order the family wants them (comma separated, for example
 * `sensor.nfl_dallas_cowboys,sensor.mlb_texas_rangers`). Unset, every Team Tracker sensor the house has.
 * BURROW_SCORES=off takes the card off the wall.
 *
 * Team logos come from the sensors' own addresses: the Burrow fetches each one (only an address a sensor
 * names, over https), checks it is a real picture by its first bytes, keeps it, and serves it to the wall,
 * so the wall never reaches the web. Nothing here is stored.
 */
import type { BurrowModule, PanelApiCtx } from '../../module.ts';
import type { HAState } from '../../ha.ts';
import { currentMapHomeAssistant } from '../../demo/index.ts';
import { rasterHead } from '../liturgy/index.ts';

export type ScoreSide = { abbr: string; name: string; logo: string | null; score: number | null };
export type ScoreGame = {
  id: string;
  league: string;
  /** live: being played now; final: the last game's result; next: the next game; none: nothing scheduled. */
  status: 'live' | 'final' | 'next' | 'none';
  team: ScoreSide & { record: string | null };
  opponent: ScoreSide;
  home: boolean;
  /** When the game starts (ISO). */
  when: string | null;
  /** The game clock while it is played ("Q4 6:58", "Top 7th"), as the sensor words it. */
  clock: string | null;
  /** The play's situation while it is played ("3rd & 2 at 50"). */
  situation: string | null;
  tv: string | null;
  won: boolean | null;
};
export type ScoresBlock = { games: ScoreGame[] };

const on = () => (process.env.BURROW_SCORES ?? '').trim().toLowerCase() !== 'off';
const LOGO_PATH = '/api/panel/m/scores/logo?u=';

function isTeamTracker(state: HAState): boolean {
  return state.entity_id.startsWith('sensor.') && typeof state.attributes.team_abbr === 'string' && typeof state.attributes.league === 'string';
}

/** The sensors the card reads: BURROW_TEAMS in its order, or every Team Tracker sensor. */
function teamSensors(): HAState[] {
  const house = currentMapHomeAssistant();
  if (!house) return [];
  const named = (process.env.BURROW_TEAMS ?? '').split(',').map((s) => s.trim()).filter(Boolean);
  if (named.length) return named.flatMap((id) => { const s = house.getState(id); return s && isTeamTracker(s) ? [s] : []; });
  return house.getStates().filter(isTeamTracker).sort((a, b) => a.entity_id.localeCompare(b.entity_id));
}

const text = (v: unknown): string | null => (typeof v === 'string' && v.trim() && v !== 'None' ? v.trim() : null);
const num = (v: unknown): number | null => {
  const n = typeof v === 'number' ? v : typeof v === 'string' && v.trim() !== '' ? Number(v) : NaN;
  return Number.isFinite(n) ? n : null;
};
const https = (v: unknown): string | null => {
  const raw = text(v);
  if (!raw) return null;
  try { const u = new URL(raw); return u.protocol === 'https:' ? u.href : null; } catch { return null; }
};
const logoPath = (v: unknown) => { const u = https(v); return u ? LOGO_PATH + encodeURIComponent(u) : null; };

export function scoreGame(state: HAState): ScoreGame {
  const a = state.attributes;
  const phase = state.state.toUpperCase();
  const status: ScoreGame['status'] = phase === 'IN' ? 'live' : phase === 'POST' ? 'final' : phase === 'PRE' ? 'next' : 'none';
  const played = status === 'live' || status === 'final';
  return {
    id: state.entity_id,
    league: text(a.league) ?? '',
    status,
    team: { abbr: text(a.team_abbr) ?? '', name: text(a.team_name) ?? text(a.team_abbr) ?? '', logo: logoPath(a.team_logo), score: played ? num(a.team_score) : null, record: text(a.team_record) },
    opponent: { abbr: text(a.opponent_abbr) ?? '', name: text(a.opponent_name) ?? text(a.opponent_abbr) ?? '', logo: logoPath(a.opponent_logo), score: played ? num(a.opponent_score) : null },
    home: a.team_homeaway === 'home',
    when: text(a.date),
    clock: status === 'live' ? text(a.clock) : null,
    situation: status === 'live' ? text(a.down_distance_text) : null,
    tv: text(a.tv_network),
    won: status === 'final' ? (a.team_winner === true ? true : a.team_winner === false ? false : null) : null,
  };
}

const ORDER: Record<ScoreGame['status'], number> = { live: 0, final: 1, next: 2, none: 3 };

/** The games in the order a family reads them: one being played, then results, then the next games by date. */
export function scoresBlock(states: readonly HAState[]): ScoresBlock {
  const games = states.map(scoreGame);
  const at = (g: ScoreGame) => (g.when ? Date.parse(g.when) || Infinity : Infinity);
  games.sort((x, y) => ORDER[x.status] - ORDER[y.status] || (x.status === 'final' ? at(y) - at(x) : at(x) - at(y)));
  return { games };
}

// Logos, fetched once per address and kept (a few teams, a few small pictures).
const logos = new Map<string, { bytes: Uint8Array; mime: string }>();
const fetching = new Map<string, Promise<void>>();
type Fetch = (input: string, init?: RequestInit) => Promise<Response>;
let fetchImpl: Fetch = (input, init) => fetch(input, init);
/** Tests swap the network. */
export function setScoresFetchForTests(f: Fetch | null): void { fetchImpl = f ?? ((input, init) => fetch(input, init)); logos.clear(); fetching.clear(); }

async function logo(ctx: PanelApiCtx): Promise<Response> {
  const none = () => new Response(null, { status: 404, headers: { 'cache-control': 'no-store' } });
  const asked = new URL(ctx.req.url).searchParams.get('u');
  // Only an address one of the family's team sensors names right now: the wall cannot send the Burrow anywhere else.
  const known = new Set(teamSensors().flatMap((s) => [https(s.attributes.team_logo), https(s.attributes.opponent_logo)]).filter((u): u is string => !!u));
  if (!asked || !known.has(asked)) return none();
  if (!logos.has(asked)) {
    let job = fetching.get(asked);
    if (!job) {
      job = (async () => {
        try {
          const res = await fetchImpl(asked, { redirect: 'follow', signal: AbortSignal.timeout(10_000) });
          if (!res.ok) { await res.body?.cancel(); return; }
          const bytes = new Uint8Array(await res.arrayBuffer());
          const mime = bytes.length <= 1_000_000 ? rasterHead(bytes) : null;
          if (mime) {
            if (logos.size >= 64) logos.delete(logos.keys().next().value!);
            logos.set(asked, { bytes, mime });
          }
        } catch { /* the wall shows the team's letters instead */ } finally { fetching.delete(asked); }
      })();
      fetching.set(asked, job);
    }
    await job;
  }
  const kept = logos.get(asked);
  if (!kept) return none();
  return new Response(Buffer.from(kept.bytes), {
    headers: { 'content-type': kept.mime, 'cache-control': 'private, max-age=86400', 'x-content-type-options': 'nosniff', 'content-security-policy': "default-src 'none'" },
  });
}

async function panelApi(ctx: PanelApiCtx): Promise<Response | null> {
  if (ctx.method === 'GET' && ctx.subPath === '/logo') return logo(ctx);
  return null;
}

export const scores: BurrowModule = {
  id: 'scores',
  title: 'Scores',
  nav: { label: 'Scores', glyph: '🏈', href: '/scores', order: 80 },
  migrations: [],
  routes: [
    { method: 'GET', path: '/today', scope: 'scores:read', handler: () => (on() ? scoresBlock(teamSensors()) : { games: [] }) },
  ],
  widget: () => null,
  panel: () => {
    if (!on()) return null;
    const sensors = teamSensors();
    return sensors.length ? scoresBlock(sensors) : null;
  },
  panelApi,
  // Read from Home Assistant as it happens: nothing of it is the Burrow's to keep.
  exportContent: () => [],
};
