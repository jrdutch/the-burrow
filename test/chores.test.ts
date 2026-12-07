import { afterAll, afterEach, beforeAll, describe, expect, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createApp } from '../server/app.ts';
import { COOKIE } from '../server/auth.ts';
import { rid, sha256 } from '../server/lib/ids.ts';
import { houseDay } from '../server/modules/calendar/countdowns.ts';
import { choreDataFrom, dowOf, dueOn, memberToday, poolOpen, streakLength, weekStart, type ChoreData } from '../server/modules/chores/logic.ts';
import { demoSource, liveSourceForTests, setChoreSourceForTests } from '../server/modules/chores/source.ts';
import { setPin } from '../server/modules/tasks/pin.ts';
import { seedUsers, userId } from '../server/seed.ts';

/**
 * CHORES — the Home Assistant Chore Tracker on The Burrow (server/modules/chores).
 *
 * The rules are checked against the tracker's own (logic.py), and the routes
 * against a fake Home Assistant that answers like the real one: the dataset in
 * one sensor's attributes, every change a `chore_tracker.*` service call.
 */

const TODAY = houseDay(Date.now());
const DOW = dowOf(TODAY);

/** A chart shaped like the live one: approval on, a daily chore, a chore for another day, extras. */
function chart(): ChoreData {
  const other = (DOW + 3) % 7;
  return choreDataFrom({
    members: [
      { id: 'm_maya', name: 'Maya', points: 6, dollars: 0.25, perfectDays: [] },
      { id: 'm_leo', name: 'Leo', points: 0, dollars: 0, perfectDays: [] },
      { id: 'm_alex', name: 'Alex', points: 0, dollars: 0, perfectDays: [] },
    ],
    chores: [
      { id: 'c_bed', title: 'Make Bed', emoji: '', points: 1, dollars: 0, recurrence: 'daily', recurrenceDays: [], assignedTo: ['m_maya', 'm_leo'],
        memberStates: { m_maya: { completed: true, completedDate: TODAY }, m_leo: {} } },
      { id: 'c_trash', title: 'Gather trash', points: 0, dollars: 0, recurrence: 'weekly', recurrenceDays: [other], assignedTo: ['m_maya', 'm_leo'], memberStates: {} },
      { id: 'c_old', title: 'Old one-off', recurrence: 'none', assignedTo: ['m_leo'], memberStates: { m_leo: { archived: true } } },
    ],
    pool: [
      { id: 'p_dish', title: 'Load Dishwasher', points: 1, dollars: 0.25, claimedBy: null },
      { id: 'p_mow', title: 'Mow', points: 3, dollars: 0, claimedBy: 'm_leo' },
      { id: 'p_tub', title: 'Bathtub', points: 1, dollars: 0, claimedBy: null, weekly: true, doneDate: TODAY },
    ],
    rewards: [{ id: 'r_movie', label: 'Pick the movie', cost: 5 }, { id: 'r_big', label: 'Big day out', cost: 200 }],
    settings: { require_approval: true, streak_days: 7, streak_bonus: 5 },
    history: [],
  });
}

describe('the chart’s rules, as the tracker keeps them', () => {
  test('a weekly chore is due only on its days; weekdays is Monday to Friday', () => {
    expect(dueOn({ id: 'x', title: 'x', recurrence: 'weekly', recurrenceDays: [1, 4] }, 1)).toBe(true);
    expect(dueOn({ id: 'x', title: 'x', recurrence: 'weekly', recurrenceDays: [1, 4] }, 2)).toBe(false);
    expect(dueOn({ id: 'x', title: 'x', recurrence: 'weekly', recurrenceDays: [] }, 2)).toBe(true);
    expect(dueOn({ id: 'x', title: 'x', recurrence: 'weekdays' }, 0)).toBe(false);
    expect(dueOn({ id: 'x', title: 'x', recurrence: 'weekdays' }, 5)).toBe(true);
  });

  test('today’s list leaves out other days’ chores and archived one-offs', () => {
    const data = chart();
    expect(memberToday(data, 'm_leo', DOW).map((c) => c.id)).toEqual(['c_bed']);
    expect(memberToday(data, 'm_maya', DOW)[0]).toMatchObject({ id: 'c_bed', done: true, pending: false });
  });

  test('the pool offers what is unclaimed and not done this chore week', () => {
    expect(poolOpen(chart(), TODAY).map((p) => p.id)).toEqual(['p_dish']);
    expect(poolOpen(chart(), TODAY)[0]!.choose).toBe(true);
  });

  test('the chore week starts on Saturday', () => {
    expect(weekStart('2026-12-05')).toBe('2026-12-05'); // a Saturday
    expect(weekStart('2026-12-04')).toBe('2026-11-28'); // the Friday before
  });

  test('a streak skips days with nothing scheduled and today never breaks it', () => {
    const data = choreDataFrom({
      members: [{ id: 'a', name: 'A', perfectDays: ['2026-11-30', '2026-12-03'] }],
      chores: [{ id: 'c', title: 'c', recurrence: 'weekly', recurrenceDays: [1, 4, 6], assignedTo: ['a'] }],
    });
    // Sat 12/05 (today, not done) → Thu 12/03 ✓ → Mon 11/30 ✓ → Sat 11/28 ✗
    expect(streakLength(data, data.members[0]!, '2026-12-05')).toBe(2);
  });
});

describe('the Chores module, against a fake Home Assistant', () => {
  let tmp: string;
  const calls: { service: string; body: Record<string, unknown> }[] = [];
  let data: ChoreData;

  /** Home Assistant as the chore tracker answers it: one sensor, and services that change it. */
  const fakeHA = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    expect(new Headers(init?.headers).get('authorization')).toBe('Bearer test-token');
    if (url.endsWith('/api/states/sensor.chore_tracker_data')) return Response.json({ state: '3', attributes: data });
    const m = url.match(/\/api\/services\/chore_tracker\/([a-z_]+)$/);
    if (m && init?.method === 'POST') {
      const body = JSON.parse(String(init.body)) as Record<string, unknown>;
      calls.push({ service: m[1]!, body });
      const chore = data.chores.find((c) => c.id === body.chore_id);
      const state = chore?.memberStates?.[String(body.member_id)];
      if (m[1] === 'toggle_chore' && state) state.pending = !state.pending;
      if (m[1] === 'approve_chore' && state) { state.pending = false; state.completed = true; const mem = data.members.find((x) => x.id === body.member_id)!; mem.points = (mem.points ?? 0) + (chore?.points ?? 0); }
      return Response.json([]);
    }
    return new Response('no', { status: 404 });
  }) as typeof fetch;

  const netsBefore = process.env.BURROW_WALL_NETS;
  beforeAll(() => { tmp = mkdtempSync(join(tmpdir(), 'burrow-chores-')); process.env.BURROW_WALL_NETS = '127.0.0.1'; });
  afterAll(() => {
    rmSync(tmp, { recursive: true, force: true });
    setChoreSourceForTests(undefined);
    if (netsBefore === undefined) delete process.env.BURROW_WALL_NETS; else process.env.BURROW_WALL_NETS = netsBefore;
  });
  afterEach(() => { calls.length = 0; });

  async function fresh() {
    data = chart();
    setChoreSourceForTests(liveSourceForTests(fakeHA));
    const app = createApp(join(tmp, `${rid('chores')}.sqlite`));
    seedUsers(app.db);
    await setPin(app.db, userId('Maya'), '1111');
    await setPin(app.db, userId('Leo'), '2222');
    return app;
  }

  const wall = (app: ReturnType<typeof createApp>, path: string, session?: string, body?: unknown) =>
    app.fetch(new Request(`http://burrow.local/api/panel${path ? `/m${path}` : ''}`, {
      method: body === undefined ? 'GET' : 'POST',
      headers: { host: 'burrow.local', origin: 'http://burrow.local', ...(body === undefined ? {} : { 'content-type': 'application/json' }), ...(session ? { 'x-burrow-wall-session': session } : {}) },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    }), '127.0.0.1');

  async function open(app: ReturnType<typeof createApp>, user: string, pin: string): Promise<string> {
    const res = await wall(app, '/tasks/open', undefined, { user_id: user, pin });
    const answer = (await res.json()) as { wall_session?: string };
    expect(answer.wall_session).toBeString();
    return answer.wall_session!;
  }

  function cookieFor(app: ReturnType<typeof createApp>, id: string): string {
    const raw = `${rid('sid')}${crypto.randomUUID().replaceAll('-', '')}`;
    app.db.query('INSERT INTO sessions (id, user_id, created_at, expires_at, user_agent) VALUES (?, ?, ?, ?, ?)')
      .run(sha256(raw), id, new Date().toISOString(), '2099-01-01T00:00:00.000Z', 'chores-test');
    return `${COOKIE}=${raw}`;
  }

  const portal = (app: ReturnType<typeof createApp>, cookie: string, path: string, body?: unknown) =>
    app.fetch(new Request(`http://burrow.local/api/m/chores${path}`, {
      method: body === undefined ? 'GET' : 'POST',
      headers: { host: 'burrow.local', origin: 'http://burrow.local', cookie, ...(body === undefined ? {} : { 'content-type': 'application/json' }) },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    }), '127.0.0.1');

  test('the wall board matches people by name and shows counts, never balances', async () => {
    const app = await fresh();
    try {
      const board = (await (await wall(app, '/chores/board')).json()) as { people: Record<string, unknown>[] };
      expect(board.people.map((p) => p.name)).toEqual(['Alex', 'Maya', 'Leo']);
      expect(board.people.find((p) => p.name === 'Maya')).toMatchObject({ done: 1, total: 1, all_done: true, kid: true });
      for (const p of board.people) { expect(p).not.toHaveProperty('points'); expect(p).not.toHaveProperty('dollars'); }
      const panel = (await (await wall(app, '')).json()) as { blocks: { chores?: { people: unknown[] } } };
      expect(panel.blocks.chores?.people).toHaveLength(3);
    } finally { app.db.close(); }
  });

  test('a child ticks her own chore with her PIN; only a parent’s PIN approves it', async () => {
    const app = await fresh();
    try {
      const leo = userId('Leo'), alex = userId('Alex');
      await setPin(app.db, alex, '9876');
      const kid = await open(app, leo, '2222');
      expect((await wall(app, '/chores/list')).status).toBe(403);
      const ticked = (await (await wall(app, '/chores/toggle', kid, { chore_id: 'c_bed' })).json()) as { chores: { id: string; pending: boolean }[] };
      expect(calls.at(-1)).toEqual({ service: 'toggle_chore', body: { chore_id: 'c_bed', member_id: 'm_leo' } });
      expect(ticked.chores[0]!.pending).toBe(true);

      expect((await wall(app, '/chores/approve', kid, { chore_id: 'c_bed' })).status).toBe(403);
      expect((await wall(app, '/chores/toggle', kid, { chore_id: 'c_trash' })).status).toBe(404); // not today
      const parent = await open(app, leo, '9876');
      const approved = (await (await wall(app, '/chores/approve', parent, { chore_id: 'c_bed' })).json()) as { chores: { done: boolean }[]; wallet: { points: number } };
      expect(calls.at(-1)?.service).toBe('approve_chore');
      expect(approved.chores[0]!.done).toBe(true);
      expect(approved.wallet.points).toBe(1);
      const audited = app.db.query<{ n: number }, []>("SELECT COUNT(*) AS n FROM audit_log WHERE action LIKE 'chores.wall.%'").get()!.n;
      expect(audited).toBe(2);
    } finally { app.db.close(); }
  });

  test('wall writes answer only the house network, and the wall never cashes out', async () => {
    const app = await fresh();
    try {
      const kid = await open(app, userId('Leo'), '2222');
      const outside = await app.fetch(new Request('http://burrow.local/api/panel/m/chores/toggle', {
        method: 'POST', headers: { host: 'burrow.local', origin: 'http://burrow.local', 'content-type': 'application/json', 'x-burrow-wall-session': kid }, body: JSON.stringify({ chore_id: 'c_bed' }),
      }), '203.0.113.9');
      expect(outside.status).toBe(404);
      expect((await wall(app, '/chores/cash-out', kid, {})).status).toBe(404);
      expect(calls).toHaveLength(0);
    } finally { app.db.close(); }
  });

  test('claims wait for her own list to be done, and rewards wait for enough points', async () => {
    const app = await fresh();
    try {
      const leo = await open(app, userId('Leo'), '2222');
      expect((await wall(app, '/chores/claim', leo, { chore_id: 'p_dish', reward_type: 'points' })).status).toBe(400);
      const maya = await open(app, userId('Maya'), '1111');
      expect((await wall(app, '/chores/claim', maya, { chore_id: 'p_dish' })).status).toBe(400); // choose points or dollars
      expect((await wall(app, '/chores/claim', maya, { chore_id: 'p_dish', reward_type: 'dollars' })).status).toBe(200);
      expect(calls.at(-1)).toEqual({ service: 'claim_pool_chore', body: { chore_id: 'p_dish', member_id: 'm_maya', reward_type: 'dollars' } });
      expect((await wall(app, '/chores/redeem', maya, { reward_id: 'r_big' })).status).toBe(400);
      expect((await wall(app, '/chores/redeem', maya, { reward_id: 'r_movie' })).status).toBe(200);
      expect(calls.at(-1)?.service).toBe('redeem_reward');
    } finally { app.db.close(); }
  });

  test('on the portal a child sees only her own chart; a parent sees everyone and cashes out', async () => {
    const app = await fresh();
    try {
      data.chores[0]!.memberStates!.m_leo = { pending: true };
      const kid = cookieFor(app, userId('Maya')), dad = cookieFor(app, userId('Alex'));
      const mine = (await (await portal(app, kid, '/state')).json()) as { lists: { person: { name: string } }[]; waiting: unknown[]; parent: boolean };
      expect(mine.parent).toBe(false);
      expect(mine.lists.map((l) => l.person.name)).toEqual(['Maya']);
      expect(mine.waiting).toHaveLength(0);
      expect((await portal(app, kid, '/cash-out', { person: userId('Maya') })).status).toBe(403);
      expect((await portal(app, kid, '/toggle', { person: userId('Leo'), chore_id: 'c_bed' })).status).toBe(403);

      const all = (await (await portal(app, dad, '/state')).json()) as { lists: unknown[]; waiting: { name: string; chore_id: string }[] };
      expect(all.lists).toHaveLength(3);
      expect(all.waiting).toEqual([expect.objectContaining({ name: 'Leo', chore_id: 'c_bed' })]);
      expect((await portal(app, dad, '/cash-out', { person: userId('Maya') })).status).toBe(200);
      expect(calls.at(-1)).toEqual({ service: 'cash_out', body: { member_id: 'm_maya' } });
    } finally { app.db.close(); }
  });

  test('BURROW_CHORES_MEMBERS links a person whose name differs on the chart', async () => {
    const app = await fresh();
    const before = process.env.BURROW_CHORES_MEMBERS;
    process.env.BURROW_CHORES_MEMBERS = JSON.stringify({ sam: 'm_alex', alex: 'nobody' });
    try {
      const board = (await (await wall(app, '/chores/board')).json()) as { people: { name: string }[] };
      expect(board.people.map((p) => p.name)).toEqual(['Sam', 'Maya', 'Leo']);
    } finally {
      if (before === undefined) delete process.env.BURROW_CHORES_MEMBERS; else process.env.BURROW_CHORES_MEMBERS = before;
      app.db.close();
    }
  });

  test('BURROW_CHORES_NAMES shows a shorter name, still matched by the full one', async () => {
    const app = await fresh();
    const before = process.env.BURROW_CHORES_NAMES;
    process.env.BURROW_CHORES_NAMES = JSON.stringify({ maya: 'May' });
    try {
      const board = (await (await wall(app, '/chores/board')).json()) as { people: { name: string }[] };
      expect(board.people.map((p) => p.name)).toEqual(['Alex', 'May', 'Leo']);
    } finally {
      if (before === undefined) delete process.env.BURROW_CHORES_NAMES; else process.env.BURROW_CHORES_NAMES = before;
      app.db.close();
    }
  });

  test('Home Assistant down: the wall board says so instead of failing the panel', async () => {
    const app = await fresh();
    setChoreSourceForTests(liveSourceForTests((async () => { throw new Error('down'); }) as unknown as typeof fetch));
    try {
      const panel = (await (await wall(app, '')).json()) as { blocks: { chores?: { offline?: string; people: unknown[] } } };
      expect(panel.blocks.chores?.offline).toContain('did not answer');
      expect(panel.blocks.chores?.people).toEqual([]);
    } finally { app.db.close(); }
  });
});

describe('the demo chart', () => {
  test('approval mode: a tick waits, an approval pays', async () => {
    const src = demoSource(() => '2026-12-05');
    await src.call('toggle_chore', { chore_id: 'demo_bed', member_id: 'demo_leo' });
    let d = await src.read();
    expect(d.chores.find((c) => c.id === 'demo_bed')!.memberStates!.demo_leo!.pending).toBe(true);
    await src.call('approve_chore', { chore_id: 'demo_bed', member_id: 'demo_leo' });
    d = await src.read();
    expect(d.members.find((m) => m.id === 'demo_leo')!.points).toBe(5);
  });
});
