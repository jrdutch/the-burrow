import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createApp } from '../server/app.ts';
import { COOKIE } from '../server/auth.ts';
import { rid, sha256 } from '../server/lib/ids.ts';
import { setPin } from '../server/modules/tasks/pin.ts';
import { seedUsers, userId } from '../server/seed.ts';

let tmp = '';
const netsBefore = process.env.BURROW_WALL_NETS;
beforeAll(() => { tmp = mkdtempSync(join(tmpdir(), 'burrow-owl-')); process.env.BURROW_WALL_NETS = '127.0.0.1'; });
afterAll(() => {
  rmSync(tmp, { recursive: true, force: true });
  if (netsBefore === undefined) delete process.env.BURROW_WALL_NETS; else process.env.BURROW_WALL_NETS = netsBefore;
});

type App = ReturnType<typeof createApp>;
async function fresh(): Promise<App> {
  const app = createApp(join(tmp, `${rid('owl')}.sqlite`));
  seedUsers(app.db);
  await setPin(app.db, userId('Leo'), '2222');
  await setPin(app.db, userId('Alex'), '9876');
  return app;
}
const wall = (app: App, path: string, session?: string, body?: unknown, ip = '127.0.0.1') =>
  app.fetch(new Request(`http://burrow.local/api/panel/m${path}`, {
    method: body === undefined ? 'GET' : 'POST',
    headers: { host: 'burrow.local', origin: 'http://burrow.local', ...(body === undefined ? {} : { 'content-type': 'application/json' }), ...(session ? { 'x-burrow-wall-session': session } : {}) },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  }), ip);
async function open(app: App, user: string, pin: string): Promise<string> {
  const answer = (await (await wall(app, '/tasks/open', undefined, { user_id: user, pin })).json()) as { wall_session?: string };
  expect(answer.wall_session).toBeString();
  return answer.wall_session!;
}
function cookieFor(app: App, id: string): string {
  const raw = `${rid('sid')}${crypto.randomUUID().replaceAll('-', '')}`;
  app.db.query('INSERT INTO sessions (id, user_id, created_at, expires_at, user_agent) VALUES (?, ?, ?, ?, ?)')
    .run(sha256(raw), id, new Date().toISOString(), '2099-01-01T00:00:00.000Z', 'owl-test');
  return `${COOKIE}=${raw}`;
}
const patch = (app: App, cookie: string, user: string, body: unknown) =>
  app.fetch(new Request(`http://burrow.local/api/m/owlery/owl/${user}`, {
    method: 'PATCH', headers: { host: 'burrow.local', origin: 'http://burrow.local', cookie, 'content-type': 'application/json' }, body: JSON.stringify(body),
  }), '127.0.0.1');

describe('a child\'s owl at the wall', () => {
  test('with her own PIN she chooses it once; changing it takes a parent\'s PIN', async () => {
    const app = await fresh();
    try {
      const leo = userId('Leo');
      expect((await wall(app, '/owlery/owl')).status).toBe(403);
      const kid = await open(app, leo, '2222');
      expect(await (await wall(app, '/owlery/owl', kid)).json()).toEqual({ owl: null, may_change: true });
      const chosen = await wall(app, '/owlery/owl', kid, { portrait: 3, name: 'Hedwig' });
      expect(chosen.status).toBe(200);
      expect(await chosen.json()).toEqual({ owl: { user_id: leo, portrait: 3, name: 'Hedwig' }, may_change: false });
      expect((await wall(app, '/owlery/owl', kid, { portrait: 1, name: 'Errol' })).status).toBe(403);

      const parent = await open(app, leo, '9876');
      expect(await (await wall(app, '/owlery/owl', parent)).json()).toMatchObject({ may_change: true });
      const changed = await (await wall(app, '/owlery/owl', parent, { portrait: 1, name: 'Errol' })).json();
      expect(changed).toEqual({ owl: { user_id: leo, portrait: 1, name: 'Errol' }, may_change: true });
      const audits = app.db.query<{ action: string }, []>("SELECT action FROM audit_log WHERE action LIKE 'owlery.owl.%' ORDER BY rowid").all().map((r) => r.action);
      expect(audits).toEqual(['owlery.owl.claim', 'owlery.owl.edit']);
    } finally { app.db.close(); }
  });

  test('a wall write from outside the house network is not there', async () => {
    const app = await fresh();
    try {
      const kid = await open(app, userId('Leo'), '2222');
      expect((await wall(app, '/owlery/owl', kid, { portrait: 2, name: 'Hedwig' }, '10.9.9.9')).status).toBe(404);
    } finally { app.db.close(); }
  });
});

describe('a parent sets an owl in the portal', () => {
  test('chooses one for someone who has none, then changes it; a child cannot', async () => {
    const app = await fresh();
    try {
      const leo = userId('Leo');
      const dad = cookieFor(app, userId('Alex'));
      expect(await (await patch(app, dad, leo, { portrait: 4, name: 'Pigwidgeon' })).json()).toEqual({ owl: { user_id: leo, portrait: 4, name: 'Pigwidgeon' } });
      expect(await (await patch(app, dad, leo, { name: 'Pig' })).json()).toEqual({ owl: { user_id: leo, portrait: 4, name: 'Pig' } });
      expect((await patch(app, cookieFor(app, leo), leo, { name: 'Mine' })).status).toBe(403);
    } finally { app.db.close(); }
  });
});

describe('the board\'s note, sent by an owl from the wall', () => {
  const line = (id: string, c: string, p: [number, number][]) => ({ id, c, w: 2, p });
  async function noteRev(app: App): Promise<number> {
    const answer = (await (await wall(app, '/owlery/note')).json()) as { note: { rev: number } | null };
    return answer.note!.rev;
  }

  test('her owl carries the note as the house holds it, inks and rubbing-out, to one person', async () => {
    const app = await fresh();
    try {
      const leo = userId('Leo');
      const alex = userId('Alex');
      const kid = await open(app, leo, '2222');
      // No owl yet: the wall says so before anyone is picked.
      expect(await (await wall(app, '/owlery/post', kid)).json()).toMatchObject({ owl: null, away: false });
      await wall(app, '/owlery/owl', kid, { portrait: 2, name: 'Hedwig' });
      const post = (await (await wall(app, '/owlery/post', kid)).json()) as { owl: { name: string }; away: boolean; people: { id: string; name: string }[] };
      expect(post.owl.name).toBe('Hedwig');
      expect(post.people.map((one) => one.id)).toContain(alex);
      expect(post.people.map((one) => one.id)).not.toContain(leo);

      // An empty board has nothing to carry.
      expect((await wall(app, '/owlery/post', kid, { to: alex, rev: 0 })).status).toBe(400);

      await wall(app, '/owlery/note/strokes', undefined, line('line-0001', 'red', [[100, 100], [400, 300]]));
      await wall(app, '/owlery/note/strokes', undefined, line('line-0002', 'erase', [[120, 110], [200, 160]]));
      const rev = await noteRev(app);

      // A note changed since the sender looked is refused, in words.
      expect((await wall(app, '/owlery/post', kid, { to: alex, rev: rev - 1 })).status).toBe(409);

      const sent = await wall(app, '/owlery/post', kid, { to: alex, rev });
      expect(sent.status).toBe(200);
      const { id } = (await sent.json()) as { id: string };
      const row = app.db.query<{ sender: string; audience: string; ink_json: string }, [string]>('SELECT sender, audience, ink_json FROM owlery_letters WHERE id = ?').get(id)!;
      expect(row.sender).toBe(leo);
      expect(row.audience).toBe(alex);
      expect(JSON.parse(row.ink_json)).toEqual({
        sheet: 'note',
        strokes: [{ p: [[100, 100], [400, 300]], c: 'red', w: 2 }, { p: [[120, 110], [200, 160]], c: 'erase', w: 2 }],
      });
      const audit = app.db.query<{ action: string }, [string]>('SELECT action FROM audit_log WHERE target = ?').get(id);
      expect(audit?.action).toBe('owlery.letter.send');

      // The note stays on the board, and the owl is away for her flight.
      expect(await noteRev(app)).toBe(rev);
      expect(await (await wall(app, '/owlery/post', kid)).json()).toMatchObject({ away: true });
      expect((await wall(app, '/owlery/post', kid, { to: 'everyone', rev })).status).toBe(400);
    } finally { app.db.close(); }
  });

  test('it takes a PIN, and answers only the house network', async () => {
    const app = await fresh();
    try {
      expect((await wall(app, '/owlery/post')).status).toBe(403);
      const kid = await open(app, userId('Leo'), '2222');
      expect((await wall(app, '/owlery/post', kid, { to: 'everyone', rev: 1 }, '10.9.9.9')).status).toBe(404);
    } finally { app.db.close(); }
  });

  test('a letter in the Owlery may carry the board\'s shape only with real pens, and keeps its own size', async () => {
    const app = await fresh();
    try {
      const leo = userId('Leo');
      await wall(app, '/owlery/owl', await open(app, leo, '2222'), { portrait: 1, name: 'Errol' });
      const cookie = cookieFor(app, leo);
      const letter = (ink: unknown) => app.fetch(new Request('http://burrow.local/api/m/owlery/letters', {
        method: 'POST', headers: { host: 'burrow.local', origin: 'http://burrow.local', cookie, 'content-type': 'application/json' },
        body: JSON.stringify({ audience: userId('Alex'), ink_json: JSON.stringify(ink) }),
      }), '127.0.0.1');
      expect((await letter({ sheet: 'note', strokes: [{ p: [[1, 1]], c: 'purple', w: 2 }] })).status).toBe(400);
      expect((await letter({ sheet: 'paper', strokes: [{ p: [[1, 1]] }] })).status).toBe(400);
      expect((await letter({ sheet: 'note', strokes: [{ p: [[1, 1]], c: 'blue', w: 2 }], offset: [1, 1] })).status).toBe(400);
      // An ordinary drawing keeps its own limit.
      const big = { strokes: Array.from({ length: 60 }, () => ({ p: Array.from({ length: 200 }, (_, i) => [i, i]) })) };
      expect((await letter(big)).status).toBe(400);
    } finally { app.db.close(); }
  });
});
