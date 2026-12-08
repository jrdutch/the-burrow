#!/usr/bin/env bun
/**
 * tools/house/build.ts — draws a family's own house for the Map from one private description.
 *
 *   bun tools/house/build.ts data/house.local.json
 *
 * The description (see tools/house/README.md) lists the rooms as rectangles or polygons in the
 * units of whatever floorplan they were read from, the doorways, a little furniture, and which
 * Home Assistant devices sit in which room. From it this writes, over the sample house:
 *
 *   server/modules/map/plan.ts             the plan (rooms, crops, furniture), one floor
 *   server/modules/map/house.ts            room names, areas, device spots, no dogs
 *   server/modules/map/fixtures/*.json     the area map seeding reads, and demo states
 *   client/src/wall/map/plan-ink.ts        every stroke the wall inks in
 *   client/public/map/plan/f1.svg          the drawn floor (the portal's floor art)
 *   client/public/map/plan/rooms/<id>.svg  each room's close-up
 *   client/public/map/ink-f1.webp          a clear etch layer (the drawing is all ink strokes)
 *   client/public/map/plan-still-f1.svg    via tools/map/plan-still.ts
 *
 * The description holds a real family's floorplan and device names, so it lives in data/ under a
 * gitignored name; the Docker build runs this when the file is there, and the public repository
 * only ever carries the sample house.
 */
import { copyFileSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';

type Pt = [number, number];
type Furniture = { kind: string; rect: [number, number, number, number]; label?: string };
type RoomSpec = {
  id: string;
  label: string;
  rect?: [number, number, number, number];
  polygon?: Pt[];
  /** Outside the walls (a yard, a carport): drawn dashed, its name on bare parchment. */
  outside?: boolean;
  /** Written in the italic hand (mixed case). */
  hand?: boolean;
  /** Where the room's devices line up, in source units; defaults to its middle. */
  spotsAt?: Pt;
  /** Where the room's name sits, in source units; defaults to its middle. */
  labelAt?: Pt;
  furniture?: Furniture[];
};
type Door = { at: Pt; width: number; into?: string; open?: boolean };
type Device = { entity: string; name: string; state?: string; at?: Pt };
type HouseSpec = {
  /** Source units per foot (pixels of the floorplan image the rooms were read from). */
  unitsPerFoot: number;
  /** The source point drawn at the canvas margin's top-left corner. */
  origin: Pt;
  floorName: string;
  rooms: RoomSpec[];
  /**
   * The walls as drawn on the floorplan, each [x0, y0, x1, y1] running straight across or down.
   * Without them every indoor room's edges are walls, which cannot show an open plan or a closet.
   */
  walls?: [number, number, number, number][];
  doors: Door[];
  /** Windows, each [x0, y0, x1, y1] along a wall. */
  windows?: [number, number, number, number][];
  areas: { id: string; label: string }[];
  devices: Record<string, Device[]>;
  /** Motion and occupancy sensors by room: on means someone is in that room (the Map's footprints). */
  motion?: Record<string, string[]>;
  /** Rooms the portal leaves unnamed (a hall). */
  unnamed?: string[];
};

const ROOT = resolve(import.meta.dir, '../..');
const CANVAS = 1067;
const SCALE = 40; // canvas px per metre, as the sample plan
const MIN_X = -13.35;
const MIN_Z = -13.35;
const MARGIN = 80;
const FT = 0.3048;
const WALL_W = 4;
const TOL = 4; // source units: edges this close are one wall

const specPath = process.argv[2];
if (!specPath) {
  console.error('usage: bun tools/house/build.ts data/house.local.json');
  process.exit(2);
}
const spec = JSON.parse(readFileSync(resolve(specPath), 'utf8')) as HouseSpec;

// ------------------------------------------------------------------ units
const k = FT * SCALE / spec.unitsPerFoot; // canvas px per source unit
const r1 = (v: number) => Math.round(v * 10) / 10;
const cx = (x: number) => r1(MARGIN + (x - spec.origin[0]) * k);
const cy = (y: number) => r1(MARGIN + (y - spec.origin[1]) * k);
const toWorld = (px: number, min: number) => Math.round((px / SCALE + min) * 100) / 100;

function polygonOf(room: RoomSpec): Pt[] {
  if (room.polygon) return room.polygon;
  if (!room.rect) throw new Error(`room ${room.id} has neither rect nor polygon`);
  const [x0, y0, x1, y1] = room.rect;
  return [[x0, y0], [x1, y0], [x1, y1], [x0, y1]];
}
function bbox(points: Pt[]): [number, number, number, number] {
  const xs = points.map((p) => p[0]); const ys = points.map((p) => p[1]);
  return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
}
function inside(p: Pt, poly: Pt[]): boolean {
  let hit = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i]!; const [xj, yj] = poly[j]!;
    if ((yi > p[1]) !== (yj > p[1]) && p[0] < (xj - xi) * (p[1] - yi) / (yj - yi) + xi) hit = !hit;
  }
  return hit;
}
/** The widest run of the polygon along the horizontal line at y. */
function runAt(poly: Pt[], y: number, near: number): [number, number] {
  const xs: number[] = [];
  for (let i = 0; i < poly.length; i++) {
    const [ax, ay] = poly[i]!; const [bx, by] = poly[(i + 1) % poly.length]!;
    if ((ay <= y && by > y) || (by <= y && ay > y)) xs.push(ax + (y - ay) / (by - ay) * (bx - ax));
  }
  xs.sort((a, b) => a - b);
  for (let i = 0; i + 1 < xs.length; i += 2) if (near >= xs[i]! && near <= xs[i + 1]!) return [xs[i]!, xs[i + 1]!];
  return [xs[0] ?? near, xs[xs.length - 1] ?? near];
}
/** A room's middle: its box's centre when that lies inside, else the middle of the longest run through it. */
function middle(poly: Pt[]): Pt {
  const [x0, y0, x1, y1] = bbox(poly);
  const c: Pt = [(x0 + x1) / 2, (y0 + y1) / 2];
  if (inside(c, poly)) return c;
  let best: Pt = c; let bestW = -1;
  for (let t = 1; t < 20; t++) {
    const y = y0 + (y1 - y0) * t / 20;
    const [a, b] = runAt(poly, y, c[0]);
    if (b - a > bestW && inside([(a + b) / 2, y], poly)) { bestW = b - a; best = [(a + b) / 2, y]; }
  }
  return best;
}

const rooms = spec.rooms.map((room) => ({ ...room, poly: polygonOf(room) }));
const roomIds = new Set(rooms.map((r) => r.id));
for (const id of Object.keys(spec.devices)) if (!roomIds.has(id)) throw new Error(`devices name unknown room ${id}`);
const motionRooms: Record<string, string> = {};
for (const [id, sensors] of Object.entries(spec.motion ?? {})) {
  if (!roomIds.has(id)) throw new Error(`motion names unknown room ${id}`);
  for (const sensor of sensors) {
    if (!/^binary_sensor\.[a-z0-9_]+$/.test(sensor)) throw new Error(`motion sensor ${sensor} is not a binary_sensor`);
    if (motionRooms[sensor]) throw new Error(`motion sensor ${sensor} is in two rooms`);
    motionRooms[sensor] = id;
  }
}
const indoor = rooms.filter((r) => !r.outside);

// ------------------------------------------------------------------ walls
type Seg = { o: 'h' | 'v'; at: number; a: number; b: number };
function edges(poly: Pt[]): Seg[] {
  return poly.map((p, i) => {
    const q = poly[(i + 1) % poly.length]!;
    if (Math.abs(p[1] - q[1]) < 0.01) return { o: 'h' as const, at: p[1], a: Math.min(p[0], q[0]), b: Math.max(p[0], q[0]) };
    if (Math.abs(p[0] - q[0]) < 0.01) return { o: 'v' as const, at: p[0], a: Math.min(p[1], q[1]), b: Math.max(p[1], q[1]) };
    throw new Error(`walls run straight across or down: ${p} → ${q}`);
  });
}
/** Every indoor edge, collinear ones within TOL joined into one wall. */
function mergeWalls(segs: Seg[]): Seg[] {
  const out: Seg[] = [];
  for (const o of ['h', 'v'] as const) {
    const list = segs.filter((s) => s.o === o).sort((s, t) => s.at - t.at || s.a - t.a);
    const lines: { at: number; spans: [number, number][] }[] = [];
    for (const s of list) {
      const line = lines.find((l) => Math.abs(l.at - s.at) <= TOL);
      if (line) line.spans.push([s.a, s.b]); else lines.push({ at: s.at, spans: [[s.a, s.b]] });
    }
    for (const line of lines) {
      line.spans.sort((p, q) => p[0] - q[0]);
      let [a, b] = line.spans[0]!;
      for (const [c, d] of line.spans.slice(1)) {
        if (c <= b + TOL) b = Math.max(b, d);
        else { out.push({ o, at: line.at, a, b }); a = c; b = d; }
      }
      out.push({ o, at: line.at, a, b });
    }
  }
  return out;
}
const drawnWalls: Seg[] | undefined = spec.walls?.map(([x0, y0, x1, y1]) => {
  if (y0 === y1) return { o: 'h' as const, at: y0, a: Math.min(x0, x1), b: Math.max(x0, x1) };
  if (x0 === x1) return { o: 'v' as const, at: x0, a: Math.min(y0, y1), b: Math.max(y0, y1) };
  throw new Error(`walls run straight across or down: ${x0},${y0} → ${x1},${y1}`);
});
let walls = mergeWalls(drawnWalls ?? indoor.flatMap((r) => edges(r.poly)));

/** Take the span [a, b] out of the wall under it; the wall that was cut. */
function cut(at: Pt, a: number, b: number, what: string): Seg {
  const [x, y] = at;
  const wall = walls.find((w) => (w.o === 'h'
    ? Math.abs(w.at - y) <= TOL * 2 && x > w.a && x < w.b
    : Math.abs(w.at - x) <= TOL * 2 && y > w.a && y < w.b));
  if (!wall) throw new Error(`no wall under the ${what} at ${x},${y}`);
  const lo = Math.max(wall.a, a); const hi = Math.min(wall.b, b);
  walls = walls.filter((w) => w !== wall);
  if (lo - wall.a > 1) walls.push({ ...wall, b: lo });
  if (wall.b - hi > 1) walls.push({ ...wall, a: hi });
  return { ...wall, a: lo, b: hi };
}
const panes: Seg[] = (spec.windows ?? []).map(([x0, y0, x1, y1]) => {
  const h = y0 === y1;
  return cut([(x0 + x1) / 2, (y0 + y1) / 2], h ? Math.min(x0, x1) : Math.min(y0, y1), h ? Math.max(x0, x1) : Math.max(y0, y1), 'window');
});

// Doorways cut the wall they sit on; a door's leaf swings into the room it names.
type Swing = { hinge: Pt; from: Pt; to: Pt; r: number };
const swings: Swing[] = [];
const doorways: Seg[] = [];
for (const door of spec.doors) {
  const [x, y] = door.at;
  const half = door.width * spec.unitsPerFoot / 2;
  const probeWall = walls.find((w) => (w.o === 'h' ? Math.abs(w.at - y) <= TOL * 2 && x > w.a && x < w.b : Math.abs(w.at - x) <= TOL * 2 && y > w.a && y < w.b));
  const along = probeWall?.o === 'v' ? y : x;
  const wall = cut(door.at, along - half, along + half, 'door');
  doorways.push(wall);
  const { a, b } = wall;
  if (door.open || !door.into) continue;
  const room = rooms.find((r) => r.id === door.into);
  if (!room) throw new Error(`door into unknown room ${door.into}`);
  // which side of the wall the room is on
  const probe = 6;
  const side = wall.o === 'h'
    ? (inside([along, wall.at + probe], room.poly) ? 1 : -1)
    : (inside([wall.at + probe, along], room.poly) ? 1 : -1);
  const r = b - a;
  if (wall.o === 'h') swings.push({ hinge: [a, wall.at], from: [b, wall.at], to: [a, wall.at + side * r], r });
  else swings.push({ hinge: [wall.at, a], from: [wall.at, b], to: [wall.at + side * r, a], r });
}

// ------------------------------------------------------------------ ink
type Shape = Record<string, unknown> & { tag: string; tone: string; w: number; at: number };
const ink: Shape[] = [];
walls.sort((p, q) => (p.o === 'h' ? p.at : p.a) - (q.o === 'h' ? q.at : q.a) || p.a - q.a);
walls.forEach((w, i) => {
  const d = w.o === 'h' ? `M${cx(w.a)} ${cy(w.at)}L${cx(w.b)} ${cy(w.at)}` : `M${cx(w.at)} ${cy(w.a)}L${cx(w.at)} ${cy(w.b)}`;
  ink.push({ tag: 'path', d, tone: 'wall', w: WALL_W, cap: 'square', wall: `f1-wall-${i + 1}`, main: true, at: w.o === 'h' ? cy(w.at) : cy(w.a) });
});
for (const p of panes) {
  const d = p.o === 'h' ? `M${cx(p.a)} ${cy(p.at)}L${cx(p.b)} ${cy(p.at)}` : `M${cx(p.at)} ${cy(p.a)}L${cx(p.at)} ${cy(p.b)}`;
  ink.push({ tag: 'path', d, tone: 'window', w: 2.5, at: p.o === 'h' ? cy(p.at) : cy(p.a) });
}
for (const s of swings) {
  // the arc from the free jamb round to the leaf's open end (the form marks.ts reads back)
  const sweep = ((s.from[0] - s.hinge[0]) * (s.to[1] - s.hinge[1]) - (s.from[1] - s.hinge[1]) * (s.to[0] - s.hinge[0])) > 0 ? 1 : 0;
  const R = r1(s.r * k);
  ink.push({ tag: 'path', d: `M${cx(s.from[0])} ${cy(s.from[1])}A${R} ${R} 0 0 ${sweep} ${cx(s.to[0])} ${cy(s.to[1])}`, tone: 'rail', w: 0.917, at: Math.min(cy(s.from[1]), cy(s.to[1])) });
  ink.push({ tag: 'path', d: `M${cx(s.hinge[0])} ${cy(s.hinge[1])}L${cx(s.to[0])} ${cy(s.to[1])}`, tone: 'rail', w: 1.25, at: Math.min(cy(s.hinge[1]), cy(s.to[1])) });
}
// outside rooms: a dashed edge wherever no wall already stands
for (const room of rooms.filter((r) => r.outside)) {
  for (const e of edges(room.poly)) {
    const covered = (t: number) => walls.some((w) => w.o === e.o && Math.abs(w.at - e.at) <= TOL && t >= w.a - TOL && t <= w.b + TOL)
      || [...panes, ...doorways].some((w) => w.o === e.o && Math.abs(w.at - e.at) <= TOL && t >= w.a - TOL && t <= w.b + TOL)
      || (!drawnWalls && indoor.some((r) => edges(r.poly).some((f) => f.o === e.o && Math.abs(f.at - e.at) <= TOL && t >= f.a && t <= f.b)));
    const dash = 10 / k; const gap = 7 / k;
    for (let t = e.a; t < e.b; t += dash + gap) {
      const u = Math.min(e.b, t + dash);
      if (covered((t + u) / 2)) continue;
      const d = e.o === 'h' ? `M${cx(t)} ${cy(e.at)}L${cx(u)} ${cy(e.at)}` : `M${cx(e.at)} ${cy(t)}L${cx(e.at)} ${cy(u)}`;
      ink.push({ tag: 'path', d, tone: 'rail', w: 1.667, at: e.o === 'h' ? cy(e.at) : cy(t) });
    }
  }
}

// furniture: each piece drawn about its own centre, so marks.ts finds it as one obstacle
type Piece = { id: string; kind: string; x: number; z: number; w: number; d: number };
const pieces: Piece[] = [];
const F = (shape: Record<string, unknown> & { tag: string }, at: number): Shape => ({ ...shape, tone: 'furniture', w: 1.7, cap: 'round', at });
for (const room of rooms) {
  (room.furniture ?? []).forEach((f, n) => {
    const [x0, y0, x1, y1] = f.rect;
    const mx = cx((x0 + x1) / 2); const my = cy((y0 + y1) / 2);
    const W = r1((x1 - x0) * k); const H = r1((y1 - y0) * k);
    const t = `translate(${mx} ${my})`;
    const at = r1(my - H / 2);
    const rect = (x: number, y: number, w: number, h: number, rx?: number) => F({ tag: 'rect', x: r1(x), y: r1(y), width: r1(w), height: r1(h), ...(rx ? { rx } : {}), transform: t }, at);
    const line = (x0: number, y0: number, x1: number, y1: number) => F({ tag: 'path', d: `M${r1(x0)} ${r1(y0)}L${r1(x1)} ${r1(y1)}`, transform: t }, at);
    const ell = (x: number, y: number, rx: number, ry: number) => F({ tag: 'ellipse', cx: r1(x), cy: r1(y), rx: r1(rx), ry: r1(ry), transform: t }, at);
    const circ = (x: number, y: number, r: number) => F({ tag: 'circle', cx: r1(x), cy: r1(y), r: r1(r), transform: t }, at);
    const hw = W / 2; const hh = H / 2;
    switch (f.kind) {
      case 'bed': { // headboard along the shorter top edge, a pillow or two, the turned-down sheet
        ink.push(rect(-hw, -hh, W, H, 2));
        const pillows = W > 40 ? 2 : 1; const pw = (W - 6) / pillows - 2;
        for (let p = 0; p < pillows; p++) ink.push(rect(-hw + 3 + p * (pw + 2), -hh + 3, pw, Math.min(10, H * .14), 2));
        ink.push(line(-hw, -hh + H * .32, hw, -hh + H * .32));
        break;
      }
      case 'sofa':
        ink.push(rect(-hw, -hh, W, H, 3)); ink.push(rect(-hw + 3, -hh + 3, W - 6, H * .3, 2));
        ink.push(line(0, -hh + H * .33, 0, hh - 2));
        break;
      case 'table': {
        ink.push(rect(-hw, -hh, W, H, 2));
        const n = Math.max(2, Math.round(W / 16));
        for (let c = 0; c < n; c++) {
          const x = -hw + W * (c + .5) / n;
          ink.push(circ(x, -hh - 6, 4)); ink.push(circ(x, hh + 6, 4));
        }
        break;
      }
      case 'counter':
        ink.push(rect(-hw, -hh, W, H)); ink.push(line(-hw, -hh + 2.5, hw, -hh + 2.5));
        break;
      case 'island':
        ink.push(rect(-hw, -hh, W, H, 2));
        break;
      case 'sink':
        ink.push(rect(-hw, -hh, W, H, 2)); ink.push(ell(0, 0, W * .3, H * .3));
        break;
      case 'stove':
        ink.push(rect(-hw, -hh, W, H)); for (const [a, b] of [[-1, -1], [1, -1], [-1, 1], [1, 1]] as const) ink.push(circ(a * W / 4, b * H / 4, Math.min(W, H) / 7));
        break;
      case 'washer':
        ink.push(rect(-hw, -hh, W, H, 2)); ink.push(circ(0, 1, Math.min(W, H) * .3));
        break;
      case 'tub':
        ink.push(rect(-hw, -hh, W, H, 3)); ink.push(rect(-hw + 3, -hh + 3, W - 6, H - 6, Math.min(W, H) / 3));
        break;
      case 'toilet':
        ink.push(rect(-hw, -hh, W, H * .3, 1.5)); ink.push(ell(0, H * .15, W * .42, H * .34));
        break;
      case 'desk':
        ink.push(rect(-hw, -hh, W, H, 1.5)); ink.push(circ(0, hh + 8, 5));
        break;
      case 'shelves':
        ink.push(rect(-hw, -hh, W, H)); for (let s = 1; s < 4; s++) ink.push(line(-hw, -hh + H * s / 4, hw, -hh + H * s / 4));
        break;
      case 'altar': // a prayer table with a cross upon it
        ink.push(rect(-hw, -hh, W, H, 1.5)); ink.push(line(0, -hh + 2, 0, hh - 2)); ink.push(line(-W * .14, -hh + H * .38, W * .14, -hh + H * .38));
        break;
      case 'chair':
        ink.push(rect(-hw, -hh, W, H, 2.5)); ink.push(line(-hw + 2, -hh + 3, hw - 2, -hh + 3));
        break;
      case 'car': // a car parked, seen from above
        ink.push(rect(-hw, -hh, W, H, Math.min(W, H) / 4)); ink.push(rect(-hw + W * .12, -hh + H * .24, W * .76, H * .2, 3)); ink.push(rect(-hw + W * .12, -hh + H * .58, W * .76, H * .16, 3));
        break;
      case 'tree':
        ink.push(circ(0, 0, Math.min(W, H) / 2)); ink.push(circ(0, 0, Math.min(W, H) / 5));
        break;
      default:
        ink.push(rect(-hw, -hh, W, H, 2));
    }
    pieces.push({ id: `${room.id}-${f.kind}-${n + 1}`, kind: f.kind, x: toWorld(mx, MIN_X), z: toWorld(my, MIN_Z), w: Math.round(W / SCALE * 100) / 100, d: Math.round(H / SCALE * 100) / 100 });
  });
}

// ------------------------------------------------------------------ plan
const planRooms = Object.fromEntries(rooms.map((room) => {
  const polygon = room.poly.map(([x, y]) => ({ x: cx(x), y: cy(y) }));
  const [x0, y0, x1, y1] = bbox(room.poly);
  const mid = room.labelAt ?? middle(room.poly);
  return [room.id, {
    floor: 1,
    polygon,
    center: { x: cx(mid[0]), y: cy(mid[1]) },
    crop: { x: cx(x0), y: cy(y0), w: r1(cx(x1) - cx(x0)), h: r1(cy(y1) - cy(y0)) },
  }];
}));
const plan = {
  canvas: { width: CANVAS, height: CANVAS, scale: SCALE, minX: MIN_X, minZ: MIN_Z },
  floors: { 1: { image: '/map/plan/f1.svg' } },
  rooms: planRooms,
  openings: { 1: [] },
  furniture: { 1: pieces },
};

// device spots: a room's devices in a row through its middle (or spotsAt), inside its walls
type Spot = { match: string; room: string; x: number; y: number };
const spots: Spot[] = [];
for (const room of rooms) {
  const list = spec.devices[room.id] ?? [];
  const [, y0, , y1] = bbox(room.poly);
  const at = room.spotsAt ?? (() => { const m = middle(room.poly); return [m[0], Math.min(y1 - (y1 - y0) * .18, m[1] + (y1 - y0) * .2)] as Pt; })();
  const [a, b] = runAt(room.poly, at[1], at[0]);
  const pad = Math.min((b - a) * .18, 30);
  list.forEach((device, i) => {
    const p: Pt = device.at ?? [list.length === 1 ? at[0] : a + pad + (b - a - 2 * pad) * i / (list.length - 1), at[1]];
    spots.push({ match: device.entity, room: room.id, x: r1(cx(p[0]) / CANVAS * 1000) / 10, y: r1(cy(p[1]) / CANVAS * 1000) / 10 });
  });
}

// ------------------------------------------------------------------ write
const out = (rel: string, text: string | Buffer) => {
  const path = join(ROOT, rel);
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, text);
  console.log(`wrote ${rel}`);
};
const header = `// Generated by tools/house/build.ts from ${specPath.split('/').pop()} — do not edit by hand.\n`;

out('server/modules/map/plan.ts', `${header}import type { MapPlan } from './plan-types.ts';\n\nexport const MAP_PLAN: MapPlan = ${JSON.stringify(plan, null, 2)};\n`);

const q = (v: unknown) => JSON.stringify(v);
// the portal prints names at a fixed size: a room narrower than its name gets the smaller print
// (app.css .map-room-label: 24 px capitals, 17 px past nine letters, 14 px tight, 11 px tiny, in canvas units)
const labelSizes = Object.fromEntries(rooms.flatMap((room) => {
  const room90 = planRooms[room.id]!.crop.w * .9;
  const n = room.label.length;
  const plain = n * (n > 9 ? 13 : 19);
  return plain <= room90 ? [] : n * 9.5 <= room90 ? [[room.id, 'tight']] : [[room.id, 'tiny']];
}));
/** A room id as seed.ts normalises a Home Assistant area name. */
const areaKey = (id: string) => id.toLowerCase().replaceAll(/[^a-z0-9]+/g, '_').replaceAll(/^_+|_+$/g, '');
out('server/modules/map/house.ts', `${header}import type { MapArea } from './rooms.ts';

export const HOUSE_ROOMS: readonly (readonly [string, string])[] = ${q(rooms.map((r) => [r.id, r.label]))};
export const HOUSE_AREAS: readonly MapArea[] = ${q(spec.areas)};
export const HOUSE_AREA_ROOMS: Readonly<Record<string, string>> = ${q(Object.fromEntries(rooms.map((r) => [areaKey(r.id), r.id])))};
export type HouseSpot = { match: string; room: string; x: number; y: number };
export const HOUSE_SPOTS: readonly HouseSpot[] = ${JSON.stringify(spots, null, 2)};
export const HOUSE_DOGS: { sensorRooms: Readonly<Record<string, string | null>>; den: string } | null = null;
export const HOUSE_PERSON_SENSORS: Readonly<Record<string, string | null>> = {};
export const HOUSE_MOTION_ROOMS: Readonly<Record<string, string>> = ${JSON.stringify(motionRooms, null, 2)};
export const HOUSE_HAND_ROOMS: readonly string[] = ${q(rooms.filter((r) => r.hand).map((r) => r.id))};
export const HOUSE_OUTSIDE_ROOMS: readonly string[] = ${q(rooms.filter((r) => r.outside).map((r) => r.id))};
export const HOUSE_LABEL_SIZES: Readonly<Record<string, 'tight' | 'tiny'>> = ${q(labelSizes)};
export const HOUSE_UNNAMED_ROOMS: readonly string[] = ${q(spec.unnamed ?? [])};
export const HOUSE_FLOOR_NAMES: { 1: string; 2?: string } = { 1: ${q(spec.floorName)} };
export const HOUSE_ROOM_ART: 'painted' | 'drawn' = 'drawn';
`);

out('server/modules/map/fixtures/ha-areas.json', `${JSON.stringify({ areas: Object.fromEntries(rooms.map((r) => [areaKey(r.id), (spec.devices[r.id] ?? []).map((d) => d.entity)])) }, null, 2)}\n`);

// demo states: the sample's own (weather, spells) plus this house's devices, so demo mode draws this house
const sampleStates = JSON.parse(readFileSync(join(ROOT, 'server/modules/map/fixtures/ha-states.json'), 'utf8')) as { entity_id: string }[];
const stamp = '2026-11-01T12:00:00.000000+00:00';
const houseStates = Object.values(spec.devices).flat().map((d) => ({
  entity_id: d.entity,
  state: d.state ?? 'off',
  attributes: { friendly_name: d.name, ...(d.entity.startsWith('light.') ? { supported_color_modes: ['brightness'], ...(d.state === 'on' ? { brightness: 200 } : {}) } : {}) },
  last_changed: stamp, last_reported: stamp, last_updated: stamp,
}));
const houseIds = new Set(houseStates.map((s) => s.entity_id));
out('server/modules/map/fixtures/ha-states.json', `${JSON.stringify([...sampleStates.filter((s) => !houseIds.has(s.entity_id) && /^(weather|scene|script)\.|^sensor\.(saint_of_the_day|demo_team_)/.test(s.entity_id)), ...houseStates], null, 2)}\n`);

out('client/src/wall/map/plan-ink.ts', `${header}/** The plan ink for the wall's Map: every visible stroke of client/public/map/plan/f1.svg. */
export type PlanInkTone = 'wall' | 'rail' | 'window' | 'furniture' | 'faint';
export type PlanInkShape = {
  tag: 'path' | 'rect' | 'circle' | 'ellipse';
  d?: string; x?: number; y?: number; width?: number; height?: number;
  rx?: number; ry?: number; cx?: number; cy?: number; r?: number;
  transform?: string;
  tone: PlanInkTone;
  /** stroke-width in canvas units */
  w: number;
  fill?: true;
  cap?: string;
  wall?: string;
  main?: true;
  at: number;
};

export const PLAN_INK: Record<1 | 2, readonly PlanInkShape[]> = {
  1: [
${ink.map((s) => `    ${JSON.stringify(s)},`).join('\n')}
  ],
  2: [],
};
`);

// the drawn floor, and each room's close-up cropped from it
const attr = (s: Shape) => Object.entries(s)
  .filter(([key]) => !['tag', 'tone', 'w', 'at', 'main', 'cap', 'fill', 'wall'].includes(key))
  .map(([key, v]) => `${key}="${v}"`).join(' ');
const tones: Record<string, string> = {
  wall: `stroke="#2d2923" stroke-width="${WALL_W}" stroke-linecap="square"`,
  rail: 'stroke="#3a2213" stroke-width="1.2"',
  furniture: 'stroke="#3a2213" stroke-opacity=".45" stroke-width="1.4" stroke-linecap="round"',
  window: 'stroke="#2d2923" stroke-width="2.5"',
  faint: 'stroke="#3a2213" stroke-opacity=".3" stroke-width="1.5"',
};
// no paper of its own: the drawing lies on the Map's parchment
const body = [
  ...rooms.filter((r) => r.outside).map((r) => `<path d="M${r.poly.map(([x, y]) => `${cx(x)} ${cy(y)}`).join('L')}Z" fill="#efe5d2" stroke="none"/>`),
  `<g fill="none">`,
  ...ink.map((s) => `<${s.tag} ${tones[s.tone]} ${attr(s)}/>`),
  `</g>`,
].join('\n');
out('client/public/map/plan/f1.svg', `<svg xmlns="http://www.w3.org/2000/svg" width="${CANVAS}" height="${CANVAS}" viewBox="0 0 ${CANVAS} ${CANVAS}">\n${body}\n</svg>\n`);
rmSync(join(ROOT, 'client/public/map/plan/rooms'), { recursive: true, force: true });
for (const room of rooms) {
  const c = planRooms[room.id]!.crop;
  out(`client/public/map/plan/rooms/${room.id}.svg`, `<svg xmlns="http://www.w3.org/2000/svg" width="${Math.round(c.w)}" height="${Math.round(c.h)}" viewBox="${c.x} ${c.y} ${c.w} ${c.h}">\n${body}\n</svg>\n`);
}
copyFileSync(join(import.meta.dir, 'clear.webp'), join(ROOT, 'client/public/map/ink-f1.webp'));
console.log('wrote client/public/map/ink-f1.webp');

const still = Bun.spawnSync(['bun', join(ROOT, 'tools/map/plan-still.ts')], { cwd: ROOT, stdout: 'inherit', stderr: 'inherit' });
if (still.exitCode !== 0) throw new Error('tools/map/plan-still.ts failed');
console.log(`house: ${rooms.length} rooms, ${walls.length} walls, ${swings.length} doors, ${pieces.length} pieces, ${spots.length} devices`);
