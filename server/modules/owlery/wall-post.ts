/**
 * The board's note, sent by someone's owl from the kitchen wall, behind her PIN (the Tasks module's wall session).
 *
 *   GET  /api/panel/m/owlery/post   the sender's owl (or none), whether she is away, and who she may carry it to
 *   POST /api/panel/m/owlery/post   { to, rev }   to is a person's id or 'everyone'; rev is the note the sender saw
 *
 * The owl carries the note as it stands in the house, never a drawing the wall hands in, so the letter is the
 * note everyone could see. `rev` makes sure it is the note the sender looked at: a note changed since is refused
 * in words, and the wall shows the new one. The letter is an ordinary Owlery letter (`sendLetter`): the owl must
 * be home, and she is away for her flight afterwards. It keeps the note's shape, inks and rubbing-out
 * (`sheet: 'note'`). The note stays on the board; clearing it is the board's own Clear.
 * Writes answer only the house's own network (BURROW_WALL_NETS), like every wall write.
 */
import { audit } from '../../audit.ts';
import type { DB } from '../../db.ts';
import { namePeople } from '../../lib/guests.ts';
import { badRequest, HttpError, json, notFound } from '../../lib/http.ts';
import { inNets } from '../../lib/nets.ts';
import type { PanelApiCtx } from '../../module.ts';
import { wallActor } from '../tasks/pin.ts';
import { owlAway, owlFor, sendLetter } from './index.ts';
import { NOTE_ERASER, noteView } from './note.ts';
import { notifyOwlFlight } from './sound.ts';

export type PostPerson = { id: string; name: string; initial: string };

/** Everyone the owl may carry a letter to: the household, the sender left out, in the house's order. */
export function postPeople(db: DB, sender: string): PostPerson[] {
  // guests: filtered by helper: SQL role clause, and every name handed out goes through namePeople for the bare wall
  const family = db
    .query<{ id: string; name: string }, [string]>(
      "SELECT id, name FROM users WHERE role <> 'guest' AND disabled_at IS NULL AND id <> ? ORDER BY sort, name",
    )
    .all(sender);
  return namePeople(db, family, '').map(({ id, name }) => ({ id, name, initial: Array.from(name)[0]?.toUpperCase() ?? '?' }));
}

/** The board's note as a letter's drawing: its lines with their pens, on the note's own sheet. Null when it has no ink. */
export function noteAsInk(db: DB): { json: string; rev: number } | null {
  const note = noteView(db);
  if (!note || !note.ink.strokes.some((stroke) => stroke.c !== NOTE_ERASER)) return null;
  const strokes = note.ink.strokes.map(({ p, c, w }) => ({ p, c, w }));
  return { json: JSON.stringify({ sheet: 'note', strokes }), rev: note.rev };
}

export async function postPanelApi(ctx: PanelApiCtx): Promise<Response | null> {
  if (ctx.subPath !== '/post') return null;
  if (ctx.method === 'GET') {
    const wall = wallActor(ctx.db, ctx.req);
    return json({ owl: owlFor(ctx.db, wall.user), away: owlAway(ctx.db, wall.user), people: postPeople(ctx.db, wall.user) });
  }
  if (ctx.method === 'POST') {
    if (!inNets(ctx.ip, process.env.BURROW_WALL_NETS)) throw notFound();
    const wall = wallActor(ctx.db, ctx.req);
    const raw = await ctx.body();
    const body = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw as { to?: unknown; rev?: unknown } : null;
    if (!body || typeof body.to !== 'string' || !body.to) throw badRequest('choose who it is for');
    const note = noteAsInk(ctx.db);
    if (!note) throw badRequest('the board is empty: write something first');
    if (body.rev !== note.rev) throw new HttpError(409, 'the note changed while you were choosing: look at it again', 'conflict');
    const id = sendLetter(ctx.db, wall.user, { audience: body.to, ink_json: note.json });
    audit(ctx.db, wall.actor, 'owlery.letter.send', id, { sender: wall.user, via: 'wall', from: 'note' });
    notifyOwlFlight(wall.user);
    return json({ id });
  }
  return null;
}
