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
