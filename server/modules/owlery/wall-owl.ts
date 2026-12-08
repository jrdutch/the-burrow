/**
 * A child's owl at the kitchen wall, behind a PIN (the Tasks module's wall session, the one PIN system).
 *
 *   GET  /api/panel/m/owlery/owl   whose list is open, her owl (or none), and whether this session may change it
 *   POST /api/panel/m/owlery/owl   { portrait, name }
 *
 * Opened with her own PIN, a child may choose her owl once, as she would on her first visit to the Owlery.
 * Changing an owl she already has takes a parent's PIN, the same rule as the portal's parent-only edit.
 * Writes answer only the house's own network (BURROW_WALL_NETS), like every wall write.
 */
import { audit } from '../../audit.ts';
import { badRequest, forbidden, notFound } from '../../lib/http.ts';
import { inNets } from '../../lib/nets.ts';
import type { PanelApiCtx } from '../../module.ts';
import { wallActor } from '../tasks/pin.ts';
import { claimOwl, editOwl, owlFor } from './index.ts';

const json = (body: unknown) => Response.json(body, { headers: { 'cache-control': 'no-store' } });

export async function owlPanelApi(ctx: PanelApiCtx): Promise<Response | null> {
  if (ctx.subPath !== '/owl') return null;
  if (ctx.method === 'GET') {
    const wall = wallActor(ctx.db, ctx.req);
    const owl = owlFor(ctx.db, wall.user);
    return json({ owl, may_change: !owl || wall.parent });
  }
  if (ctx.method === 'POST') {
    if (!inNets(ctx.ip, process.env.BURROW_WALL_NETS)) throw notFound();
    const wall = wallActor(ctx.db, ctx.req);
    const raw = await ctx.body();
    const body = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw as { portrait?: unknown; name?: unknown } : null;
    if (!body) throw badRequest('choose an owl and her name');
    if (!owlFor(ctx.db, wall.user)) {
      const owl = claimOwl(ctx.db, wall.user, body.portrait as number, body.name as string);
      audit(ctx.db, wall.actor, 'owlery.owl.claim', wall.user, { user: wall.user, via: 'wall' });
      return json({ owl, may_change: wall.parent });
    }
    if (!wall.parent) throw forbidden('ask Mom or Dad to change your owl');
    const result = editOwl(ctx.db, wall.user, body);
    audit(ctx.db, wall.actor, 'owlery.owl.edit', wall.user, { ...result.changed, via: 'wall' });
    return json({ owl: result.owl, may_change: true });
  }
  return null;
}
