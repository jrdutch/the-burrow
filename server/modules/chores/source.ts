/**
 * Where the chores live: Home Assistant's Chore Tracker integration.
 *
 * LIVE (`BURROW_HASS_URL` + `BURROW_HASS_TOKEN`): the whole dataset is read
 * from one sensor's attributes (`sensor.chore_tracker_data`, or
 * `BURROW_CHORES_ENTITY`), and every change is a `chore_tracker.*` service
 * call. Home Assistant stays the one keeper of points, dollars and streaks;
 * The Burrow keeps no chore rows of its own.
 *
 * DEMO (no Home Assistant, demo mode on): a small house in memory that answers
 * the same calls, so the wall and the portal work out of the box. Per AGENTS.md
 * a demo provider never writes SQLite.
 *
 * DORMANT (no Home Assistant, demo mode off): `choreSource()` is null and the
 * module stays off the wall.
 */
import { isDemoMode } from '../../demo/index.ts';
import { HttpError } from '../../lib/http.ts';
import { houseDay } from '../calendar/countdowns.ts';
import { choreDataFrom, round2, num, type ChoreData, type ChoreMember } from './logic.ts';

export type ChoreService =
  | 'toggle_chore'
  | 'approve_chore'
  | 'reject_chore'
  | 'claim_pool_chore'
  | 'redeem_reward'
  | 'cash_out';

export type ChoreSource = {
  mode: 'live' | 'demo';
  read(): Promise<ChoreData>;
  call(service: ChoreService, data: Record<string, unknown>): Promise<void>;
};

const READ_FRESH_MS = 4_000;
const TIMEOUT_MS = 6_000;

/**
 * The chart's own Home Assistant settings (`BURROW_CHORES_HA_URL` / `_TOKEN`) win, so the chore chart can go live
 * while the Map stays on its demo house; otherwise the house-wide `BURROW_HASS_*` settings serve both.
 */
function haConfig(): { url: string; token: string } | null {
  const env = process.env;
  const url = (env.BURROW_CHORES_HA_URL || env.BURROW_HASS_URL || env.BURROW_HA_URL || '').trim().replace(/\/+$/, '');
  const token = (env.BURROW_CHORES_HA_TOKEN || env.BURROW_HASS_TOKEN || env.BURROW_HA_TOKEN || '').trim();
  return url && token ? { url, token } : null;
}

export function choreEntity(): string {
  const raw = (process.env.BURROW_CHORES_ENTITY || '').trim();
  return /^sensor\.[a-z0-9_]+$/.test(raw) ? raw : 'sensor.chore_tracker_data';
}

function unavailable(message = 'The chore chart in Home Assistant did not answer.'): HttpError {
  return new HttpError(503, message, 'chores_unavailable');
}

function liveSource(cfg: { url: string; token: string }, fetcher: typeof fetch = fetch): ChoreSource {
  let cached: { at: number; data: ChoreData } | null = null;
  let inflight: Promise<ChoreData> | null = null;
  const headers = { authorization: `Bearer ${cfg.token}`, 'content-type': 'application/json' };

  const fetchData = async (): Promise<ChoreData> => {
    let res: Response;
    try {
      res = await fetcher(`${cfg.url}/api/states/${choreEntity()}`, { headers, signal: AbortSignal.timeout(TIMEOUT_MS) });
    } catch {
      throw unavailable();
    }
    if (res.status === 401 || res.status === 403) throw unavailable('Home Assistant refused The Burrow’s token.');
    if (res.status === 404) throw unavailable(`Home Assistant has no ${choreEntity()} — is the Chore Tracker integration installed?`);
    if (!res.ok) throw unavailable();
    const body = (await res.json().catch(() => null)) as { attributes?: unknown } | null;
    return choreDataFrom(body?.attributes);
  };

  return {
    mode: 'live',
    async read() {
      if (cached && Date.now() - cached.at < READ_FRESH_MS) return cached.data;
      if (!inflight) {
        inflight = fetchData()
          .then((data) => { cached = { at: Date.now(), data }; return data; })
          .finally(() => { inflight = null; });
      }
      return inflight;
    },
    async call(service, data) {
      let res: Response;
      try {
        res = await fetcher(`${cfg.url}/api/services/chore_tracker/${service}`, {
          method: 'POST',
          headers,
          body: JSON.stringify(data),
          signal: AbortSignal.timeout(TIMEOUT_MS),
        });
      } catch {
        throw unavailable();
      }
      if (res.status === 401 || res.status === 403) throw unavailable('Home Assistant refused The Burrow’s token.');
      if (!res.ok) throw new HttpError(502, 'Home Assistant did not take that change.', 'chores_refused');
      // The next read must show the change: Home Assistant updates the sensor as part of the call.
      cached = null;
    },
  };
}

/** A demo house named for the demo family in data/family.json. Memory only. */
function demoData(today: string): ChoreData {
  const kids: ChoreMember[] = [
    { id: 'demo_maya', name: 'Maya', points: 12, dollars: 1.5, perfectDays: [] },
    { id: 'demo_leo', name: 'Leo', points: 4, dollars: 0.75, perfectDays: [] },
    { id: 'demo_nora', name: 'Nora', points: 9, dollars: 0.5, perfectDays: [] },
    { id: 'demo_eli', name: 'Eli', points: 2, dollars: 0, perfectDays: [] },
  ];
  const all = kids.map((k) => k.id);
  const chore = (id: string, title: string, emoji: string, who: string[], points = 1, dollars = 0, done: string[] = []) => ({
    id, title, emoji, points, dollars, recurrence: 'daily', recurrenceDays: [], assignedTo: who,
    memberStates: Object.fromEntries(who.map((m) => [m, done.includes(m) ? { completed: true, completedDate: today } : {}])),
  });
  return {
    members: kids,
    chores: [
      chore('demo_prayers', 'Morning Prayers', '🙏', all, 0, 0, ['demo_maya', 'demo_leo', 'demo_nora']),
      chore('demo_bed', 'Make Bed', '🛏️', all, 1, 0, ['demo_maya']),
      chore('demo_toys', 'Pick Up Toys', '🪀', all, 1, 0, ['demo_maya', 'demo_eli']),
      chore('demo_books', 'Put Away Books', '📙', ['demo_maya', 'demo_leo', 'demo_nora'], 1, 0, ['demo_maya']),
      chore('demo_dishes', 'Unload Dishwasher', '🍽️', ['demo_maya'], 2, 0.25, ['demo_maya']),
    ],
    pool: [
      { id: 'demo_pool_vacuum', title: 'Vacuum Living Room', emoji: '🧹', points: 1, dollars: 0.25, claimedBy: null },
      { id: 'demo_pool_mow', title: 'Mow Front Yard', emoji: '🏡', points: 3, dollars: 1, claimedBy: null },
      { id: 'demo_pool_tub', title: 'Clean Bathtub', emoji: '🛁', points: 2, dollars: 0, claimedBy: null, weekly: true },
    ],
    rewards: [
      { id: 'demo_r_movie', label: 'Pick the family movie', emoji: '🎬', cost: 5 },
      { id: 'demo_r_late', label: 'Stay up 30 minutes late', emoji: '🌙', cost: 7 },
      { id: 'demo_r_games', label: '30 minutes of video games', emoji: '🎮', cost: 10 },
    ],
    settings: { require_approval: true, streak_days: 7, streak_bonus: 5 },
    history: [],
  };
}

/** Exported for tests: the demo's own small copy of the tracker's service rules. */
export function demoSource(today: () => string = () => houseDay(Date.now())): ChoreSource {
  let data: ChoreData | null = null;
  let day = '';
  const current = () => {
    const t = today();
    if (!data || day !== t) { data = demoData(t); day = t; }
    return data;
  };
  const member = (d: ChoreData, id: unknown) => {
    const m = d.members.find((x) => x.id === id);
    if (!m) throw new HttpError(400, 'no such person on the chore chart', 'bad_request');
    return m;
  };
  const award = (m: ChoreMember, points: unknown, dollars: unknown, sign = 1) => {
    m.points = num(m.points) + sign * num(points);
    m.dollars = round2(num(m.dollars) + sign * num(dollars));
  };
  return {
    mode: 'demo',
    async read() { return structuredClone(current()); },
    async call(service, input) {
      const d = current(), t = day;
      if (service === 'cash_out') { member(d, input.member_id).dollars = 0; return; }
      if (service === 'redeem_reward') {
        const m = member(d, input.member_id), r = d.rewards.find((x) => x.id === input.reward_id);
        if (r && num(m.points) >= num(r.cost)) m.points = num(m.points) - num(r.cost);
        return;
      }
      if (service === 'claim_pool_chore') {
        const m = member(d, input.member_id), p = d.pool.find((x) => x.id === input.chore_id);
        if (!p || p.claimedBy) return;
        const both = num(p.points) > 0 && num(p.dollars) > 0;
        const points = both ? (input.reward_type === 'points' ? p.points : 0) : p.points;
        const dollars = both ? (input.reward_type === 'dollars' ? p.dollars : 0) : p.dollars;
        p.claimedBy = m.id;
        d.chores.push({ id: `demo_claim_${p.id}`, title: p.title, emoji: p.emoji, points, dollars, recurrence: 'none', assignedTo: [m.id], memberStates: { [m.id]: {} }, _poolRef: p.id });
        return;
      }
      const c = d.chores.find((x) => x.id === input.chore_id), m = member(d, input.member_id);
      if (!c || !(c.assignedTo ?? []).includes(m.id)) return;
      const s = (c.memberStates ??= {})[m.id] ??= {};
      if (service === 'toggle_chore') {
        if (d.settings.require_approval) {
          if (!s.completed) s.pending = !s.pending;
          return;
        }
        if (s.completed) { s.completed = false; award(m, c.points, c.dollars, -1); }
        else { s.completed = true; s.completedDate = t; award(m, c.points, c.dollars); }
        return;
      }
      if (service === 'approve_chore' && s.pending && !s.completed) {
        s.pending = false; s.completed = true; s.completedDate = t; award(m, c.points, c.dollars);
        const p = c._poolRef ? d.pool.find((x) => x.id === c._poolRef) : undefined;
        if (p) p.doneDate = t;
        return;
      }
      if (service === 'reject_chore') s.pending = false;
    },
  };
}

let shared: ChoreSource | null = null;
let sharedKey = '';
let override: ChoreSource | null | undefined;

/** The house's chore source, or null while dormant. Rebuilt when the settings change. */
export function choreSource(): ChoreSource | null {
  if (override !== undefined) return override;
  const cfg = haConfig();
  const key = cfg ? `live:${cfg.url}:${cfg.token}:${choreEntity()}` : isDemoMode() ? 'demo' : 'off';
  if (key !== sharedKey) {
    sharedKey = key;
    shared = cfg ? liveSource(cfg) : key === 'demo' ? demoSource() : null;
  }
  return shared;
}

/** Tests only: a live source reading through `fetcher` with the environment's settings. */
export function liveSourceForTests(fetcher: typeof fetch): ChoreSource {
  const cfg = haConfig() ?? { url: 'http://ha.test', token: 'test-token' };
  return liveSource(cfg, fetcher);
}

/** Tests only: put a source in place, or `undefined` to read the environment again. */
export function setChoreSourceForTests(source: ChoreSource | null | undefined): void {
  override = source;
}
