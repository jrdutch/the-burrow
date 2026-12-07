/**
 * CHORES — the family's Home Assistant Chore Tracker, on The Burrow.
 *
 * The chore chart, its points, its dollars, its streaks and its rewards all
 * live in Home Assistant (github.com/jrdutch/Chore-Tracker-Card). This module
 * draws them on the kitchen wall and the phones and sends every change back as
 * a `chore_tracker.*` service call. It owns no tables and exports nothing: the
 * data is Home Assistant's, backed up with Home Assistant (the Calendar's shape).
 *
 * Who may do what:
 *   - The wall (LAN only, BURROW_WALL_NETS): a child opens her list with her
 *     own PIN (the Tasks module's wall session, the one PIN system in the
 *     house) and ticks, claims an extra, or spends points. A parent's PIN on
 *     her list may also approve or turn back what waits.
 *   - The portal: a child sees and ticks only her own list; a parent sees
 *     everyone, approves, turns back, and cashes out. Cash out is never on the
 *     wall.
 *
 * Who is who: a Burrow person matches the chore chart member with the same
 * name (case and spacing ignored). `BURROW_CHORES_MEMBERS` overrides that, as
 * JSON `{"<burrow username>": "<chore member name or id>"}`.
 */
import { audit } from '../../audit.ts';
import type { DB } from '../../db.ts';
import { badRequest, forbidden, json, notFound } from '../../lib/http.ts';
import { inNets } from '../../lib/nets.ts';
import type { BurrowModule, Ctx, PanelApiCtx, ViewCtx } from '../../module.ts';
import { houseDay } from '../calendar/countdowns.ts';
import { wallActor } from '../tasks/pin.ts';
import { family as householdOf } from '../tasks/model.ts';
import { getUser } from '../../actor.ts';
import {
  allDone,
  dowOf,
  mainDone,
  memberToday,
  num,
  poolOpen,
  round2,
  streakLength,
  type ChoreData,
  type ChoreItem,
  type ChoreMember,
  type PoolItem,
} from './logic.ts';
import { choreSource, type ChoreService } from './source.ts';

type Person = { id: string; name: string; glyph: string; role: string; username: string };
type Link = { person: Person; member: ChoreMember };

/** One person's ring on the board: counts only, never a balance (the card keeps totals private). */
export type ChoresRing = {
  id: string;
  name: string;
  glyph: string;
  kid: boolean;
  done: number;
  total: number;
  pending: number;
  all_done: boolean;
  streak: number;
};

export type ChoresBoard = {
  mode: 'live' | 'demo';
  day: string;
  approval: boolean;
  people: ChoresRing[];
  /** Set when Home Assistant did not answer: the board is empty and says why. */
  offline?: string;
};

export type ChoresWallet = { points: number; dollars: number; streak: number; streak_days: number; streak_bonus: number };

export type ChoresList = {
  person: { id: string; name: string; glyph: string; kid: boolean };
  day: string;
  approval: boolean;
  chores: ChoreItem[];
  extras: { open: boolean; items: PoolItem[] };
  wallet: ChoresWallet;
  rewards: { id: string; label: string; emoji: string; cost: number; can: boolean }[];
  recent: { date: string; label: string; emoji: string; points: number; dollars: number }[];
};

export type ChoresState = {
  mode: 'live' | 'demo';
  day: string;
  approval: boolean;
  parent: boolean;
  viewer: string;
  lists: ChoresList[];
  /** Everyone's waiting ticks, for a parent. */
  waiting: { person: string; name: string; chore_id: string; title: string; emoji: string; points: number; dollars: number }[];
  offline?: string;
};

// ── who is who ───────────────────────────────────────────────────────────────

/** The household, through the Tasks module's one guest-filtered seam (no guest is ever on the chart). */
function family(db: DB): Person[] {
  return householdOf(db);
}

const fold = (s: string) => s.trim().replace(/\s+/g, ' ').toLowerCase();

function overrides(): Record<string, string> {
  const raw = process.env.BURROW_CHORES_MEMBERS?.trim();
  if (!raw) return {};
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    return Object.fromEntries(Object.entries(parsed).filter(([, v]) => typeof v === 'string')) as Record<string, string>;
  } catch {
    return {};
  }
}

/**
 * `BURROW_CHORES_NAMES`: a JSON object of username to the shorter name the chore chart shows
 * ({"zechariah":"Zech"}), for a name too long for its ring. Matching still uses the full name.
 */
function choreNicknames(): Record<string, string> {
  const raw = process.env.BURROW_CHORES_NAMES?.trim();
  if (!raw) return {};
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    return Object.fromEntries(Object.entries(parsed).filter(([, v]) => typeof v === 'string' && v.trim()).map(([k, v]) => [k, (v as string).trim()]));
  } catch {
    return {};
  }
}

/** Every Burrow person who has a place on the chore chart, in the family's order. */
export function linksFor(db: DB, data: ChoreData): Link[] {
  const by = overrides();
  const nicknames = choreNicknames();
  const out: Link[] = [];
  const used = new Set<string>();
  for (const person of family(db)) {
    const want = by[person.username];
    const member = want
      ? data.members.find((m) => m.id === want) ?? data.members.find((m) => fold(m.name) === fold(want))
      : data.members.find((m) => fold(m.name) === fold(person.name));
    if (!member || used.has(member.id)) continue;
    used.add(member.id);
    const shown = nicknames[person.username];
    out.push({ person: shown ? { ...person, name: shown } : person, member });
  }
  // Demo chart, real family: nobody's name matches, so the children take the demo's places in order.
  if (out.length === 0 && choreSource()?.mode === 'demo') {
    const kids = family(db).filter((p) => p.role !== 'admin');
    data.members.forEach((member, i) => { const person = kids[i]; if (person) out.push({ person, member }); });
  }
  return out;
}

function linkOf(db: DB, data: ChoreData, personId: string): Link {
  const link = linksFor(db, data).find((l) => l.person.id === personId);
  if (!link) throw notFound('that person is not on the chore chart');
  return link;
}

// ── views ────────────────────────────────────────────────────────────────────

function today(): string {
  return houseDay(Date.now());
}

function ring(data: ChoreData, link: Link, day: string): ChoresRing {
  const items = memberToday(data, link.member.id, dowOf(day));
  return {
    id: link.person.id,
    name: link.person.name,
    glyph: link.person.glyph,
    kid: link.person.role !== 'admin',
    done: items.filter((i) => i.done).length,
    total: items.length,
    pending: items.filter((i) => i.pending).length,
    all_done: allDone(items),
    streak: streakLength(data, link.member, day),
  };
}

export function boardView(db: DB, data: ChoreData, mode: 'live' | 'demo', day = today()): ChoresBoard {
  return {
    mode,
    day,
    approval: Boolean(data.settings.require_approval),
    people: linksFor(db, data).map((link) => ring(data, link, day)),
  };
}

export function listView(data: ChoreData, link: Link, day = today()): ChoresList {
  const items = memberToday(data, link.member.id, dowOf(day));
  const points = num(link.member.points);
  return {
    person: { id: link.person.id, name: link.person.name, glyph: link.person.glyph, kid: link.person.role !== 'admin' },
    day,
    approval: Boolean(data.settings.require_approval),
    chores: items,
    extras: { open: allDone(items), items: poolOpen(data, day) },
    wallet: {
      points,
      dollars: round2(link.member.dollars),
      streak: streakLength(data, link.member, day),
      streak_days: num(data.settings.streak_days) || 7,
      streak_bonus: num(data.settings.streak_bonus),
    },
    rewards: data.rewards.map((r) => ({ id: r.id, label: String(r.label ?? ''), emoji: typeof r.emoji === 'string' ? r.emoji : '', cost: num(r.cost), can: points >= num(r.cost) })),
    recent: data.history
      .filter((h) => h.memberId === link.member.id)
      .slice(-5)
      .reverse()
      .map((h) => ({ date: String(h.date ?? ''), label: String(h.label ?? ''), emoji: typeof h.emoji === 'string' ? h.emoji : '', points: num(h.points), dollars: round2(h.dollars) })),
  };
}

export function stateView(db: DB, data: ChoreData, mode: 'live' | 'demo', viewer: { id: string; admin: boolean }, day = today()): ChoresState {
  const links = linksFor(db, data);
  const shown = viewer.admin ? links : links.filter((l) => l.person.id === viewer.id);
  const lists = shown.map((l) => listView(data, l, day));
  const waiting = viewer.admin
    ? lists.flatMap((list) => list.chores.filter((c) => c.pending).map((c) => ({ person: list.person.id, name: list.person.name, chore_id: c.id, title: c.title, emoji: c.emoji, points: c.points, dollars: c.dollars })))
    : [];
  return { mode, day, approval: Boolean(data.settings.require_approval), parent: viewer.admin, viewer: viewer.id, lists, waiting };
}

/** A person's own main list is done (used by the home widget). */
export function mainListDone(data: ChoreData, link: Link, day = today()): boolean {
  return mainDone(memberToday(data, link.member.id, dowOf(day)));
}

// ── changes ──────────────────────────────────────────────────────────────────

function source() {
  const s = choreSource();
  if (!s) throw notFound('the chore chart is not connected');
  return s;
}

function bodyObject(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw badRequest('send a JSON object');
  return value as Record<string, unknown>;
}

function idField(body: Record<string, unknown>, key: string): string {
  const v = body[key];
  if (typeof v !== 'string' || !v.trim() || v.length > 80) throw badRequest(`${key} is required`);
  return v;
}

/** Her chore, on her list today. A chore that is not hers is never sent to Home Assistant. */
function ownChore(data: ChoreData, link: Link, choreId: string, day: string): ChoreItem {
  const item = memberToday(data, link.member.id, dowOf(day)).find((c) => c.id === choreId);
  if (!item) throw notFound('that chore is not on this list today');
  return item;
}

type Act = 'toggle' | 'approve' | 'reject' | 'claim' | 'redeem' | 'cash_out';

/**
 * One change for one person, checked against the chart as it stands, then sent.
 * `parent` is whether a parent is the one acting. Returns her list as it now reads.
 */
type Acted = { list: ChoresList; action: string; target: string; meta: Record<string, unknown> };

async function act(db: DB, kind: Act, personId: string, body: Record<string, unknown>, parent: boolean, where: 'wall' | 'portal'): Promise<Acted> {
  const src = source();
  const day = today();
  const data = await src.read();
  const link = linkOf(db, data, personId);
  let service: ChoreService;
  let payload: Record<string, unknown>;
  let target: string;

  if (kind === 'toggle' || kind === 'approve' || kind === 'reject') {
    const item = ownChore(data, link, idField(body, 'chore_id'), day);
    if (kind !== 'toggle') {
      if (!parent) throw forbidden('a parent approves chores');
      if (!item.pending) throw badRequest('that chore is not waiting for approval');
    }
    // With approval on, a finished chore is a parent's to undo (in Home Assistant's admin console).
    if (kind === 'toggle' && item.done && data.settings.require_approval) throw badRequest('that chore is already approved');
    service = kind === 'toggle' ? 'toggle_chore' : kind === 'approve' ? 'approve_chore' : 'reject_chore';
    payload = { chore_id: item.id, member_id: link.member.id };
    target = item.id;
  } else if (kind === 'claim') {
    const list = listView(data, link, day);
    if (!list.extras.open) throw badRequest('finish your own chores first');
    const pool = list.extras.items.find((p) => p.id === idField(body, 'chore_id'));
    if (!pool) throw notFound('that extra chore is not open');
    const choice = body.reward_type;
    if (pool.choose && choice !== 'points' && choice !== 'dollars') throw badRequest('choose points or dollars for this one');
    service = 'claim_pool_chore';
    payload = { chore_id: pool.id, member_id: link.member.id, ...(pool.choose ? { reward_type: choice } : {}) };
    target = pool.id;
  } else if (kind === 'redeem') {
    const reward = data.rewards.find((r) => r.id === idField(body, 'reward_id'));
    if (!reward) throw notFound('no such reward');
    if (num(link.member.points) < num(reward.cost)) throw badRequest('not enough points yet');
    service = 'redeem_reward';
    payload = { member_id: link.member.id, reward_id: reward.id };
    target = reward.id;
  } else {
    if (!parent || where !== 'portal') throw forbidden('a parent cashes out from the phone');
    service = 'cash_out';
    payload = { member_id: link.member.id };
    target = link.member.id;
  }

  await src.call(service, payload);
  const after = await src.read();
  return { list: listView(after, linkOf(db, after, personId), day), action: `chores.${where}.${kind}`, target, meta: { person: personId, member: link.member.id } };
}

// ── the wall ─────────────────────────────────────────────────────────────────

const WALL_ACTS: Record<string, Act> = { '/toggle': 'toggle', '/approve': 'approve', '/reject': 'reject', '/claim': 'claim', '/redeem': 'redeem' };

async function panelApi(ctx: PanelApiCtx): Promise<Response | null> {
  if (ctx.method === 'GET' && ctx.subPath === '/board') {
    const src = choreSource();
    if (!src) throw notFound('the chore chart is not connected');
    return json(boardView(ctx.db, await src.read(), src.mode));
  }
  if (ctx.method === 'GET' && ctx.subPath === '/list') {
    const wall = wallActor(ctx.db, ctx.req);
    const data = await source().read();
    return json(listView(data, linkOf(ctx.db, data, wall.user)));
  }
  const kind = ctx.method === 'POST' ? WALL_ACTS[ctx.subPath] : undefined;
  if (kind) {
    // Wall writes answer only the house's own network (app.ts has already refused the public door).
    if (!inNets(ctx.ip, process.env.BURROW_WALL_NETS)) throw notFound();
    const wall = wallActor(ctx.db, ctx.req);
    const body = bodyObject(await ctx.body());
    const done = await act(ctx.db, kind, wall.user, body, wall.parent, 'wall');
    audit(ctx.db, wall.actor, done.action, done.target, done.meta);
    return json(done.list);
  }
  return null;
}

function panel(ctx: ViewCtx): Promise<ChoresBoard> | null {
  const src = choreSource();
  // Dormant answers at once, like every other module's block; only a connected chart is read.
  return src ? boardRead(ctx, src) : null;
}

async function boardRead(ctx: ViewCtx, src: NonNullable<ReturnType<typeof choreSource>>): Promise<ChoresBoard> {
  try {
    return boardView(ctx.db, await src.read(), src.mode);
  } catch (error) {
    return { mode: src.mode, day: today(), approval: false, people: [], offline: error instanceof Error ? error.message : 'The chore chart did not answer.' };
  }
}

// ── the portal ───────────────────────────────────────────────────────────────

function viewerOf(ctx: Ctx): { id: string; admin: boolean } {
  if (ctx.actor.kind !== 'user') throw forbidden('chores are for the family');
  return { id: ctx.actor.user.id, admin: ctx.actor.user.role === 'admin' };
}

async function state(ctx: Ctx): Promise<ChoresState> {
  const viewer = viewerOf(ctx);
  const src = source();
  try {
    return stateView(ctx.db, await src.read(), src.mode, viewer);
  } catch (error) {
    return { mode: src.mode, day: today(), approval: false, parent: viewer.admin, viewer: viewer.id, lists: [], waiting: [], offline: error instanceof Error ? error.message : 'The chore chart did not answer.' };
  }
}

function portalAct(kind: Act, parentOnly: boolean) {
  return async (ctx: Ctx) => {
    const viewer = viewerOf(ctx);
    const body = bodyObject(await ctx.body());
    // A child acts for herself; a parent may name anyone.
    const personId = typeof body.person === 'string' ? body.person : viewer.id;
    if (parentOnly && !viewer.admin) throw forbidden('that is for a parent');
    if (!viewer.admin && personId !== viewer.id) throw forbidden('you can only change your own chores');
    const done = await act(ctx.db, kind, personId, body, viewer.admin, 'portal');
    audit(ctx.db, ctx.actor, done.action, done.target, done.meta);
    return done.list;
  };
}

function widget(ctx: ViewCtx) {
  const src = choreSource();
  return src ? widgetRead(ctx, src) : null;
}

async function widgetRead(ctx: ViewCtx, src: NonNullable<ReturnType<typeof choreSource>>) {
  try {
    const data = await src.read();
    const link = linksFor(ctx.db, data).find((l) => l.person.id === ctx.userId);
    const parent = getUser(ctx.db, ctx.userId)?.role === 'admin';
    const mine = link ? memberToday(data, link.member.id, dowOf(today())) : [];
    const waiting = parent
      ? linksFor(ctx.db, data).reduce((n, l) => n + memberToday(data, l.member.id, dowOf(today())).filter((c) => c.pending).length, 0)
      : 0;
    return { done: mine.filter((c) => c.done).length, total: mine.length, waiting };
  } catch {
    return null;
  }
}

export const chores: BurrowModule = {
  id: 'chores',
  title: 'Chores',
  nav: { label: 'Chores', glyph: '🧹', href: '/chores', order: 71 },
  migrations: [],
  routes: [
    { method: 'GET', path: '/state', scope: 'chores:read', handler: state },
    { method: 'POST', path: '/toggle', scope: 'chores:write', handler: portalAct('toggle', false) },
    { method: 'POST', path: '/claim', scope: 'chores:write', handler: portalAct('claim', false) },
    { method: 'POST', path: '/redeem', scope: 'chores:write', handler: portalAct('redeem', false) },
    { method: 'POST', path: '/approve', scope: 'chores:write', admin: true, handler: portalAct('approve', true) },
    { method: 'POST', path: '/reject', scope: 'chores:write', admin: true, handler: portalAct('reject', true) },
    { method: 'POST', path: '/cash-out', scope: 'chores:write', admin: true, handler: portalAct('cash_out', true) },
  ],
  widget,
  panel,
  panelApi,
  // The chart is Home Assistant's and is backed up there; The Burrow holds no chore rows.
  exportContent: () => [],
};
