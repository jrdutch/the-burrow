import { HOUSE_AREAS, HOUSE_ROOMS } from './house.ts';
import { MAP_PLAN } from './plan.ts';

export type MapRoom = {
  id: string;
  label: string;
  floor: 1 | 2;
  cx: number;
  cy: number;
};

export const ROOMS: readonly MapRoom[] = HOUSE_ROOMS.map(([id, label]) => {
  const geometry = MAP_PLAN.rooms[id];
  if (!geometry) throw new Error(`No generated Map room: ${id}`);
  return { id, label, floor: geometry.floor,
    cx: geometry.center.x / MAP_PLAN.canvas.width * 100,
    cy: geometry.center.y / MAP_PLAN.canvas.height * 100 };
});

export const ROOM_BY_ID: ReadonlyMap<string, MapRoom> = new Map(
  ROOMS.map((room) => [room.id, room]),
);

export type MapArea = {
  id: string;
  label: string;
};

// Zones a spell can apply to that are bigger than one room but smaller than
// the whole house. Ids share a namespace with ROOMS ids and must not collide.
export const AREAS: readonly MapArea[] = HOUSE_AREAS;

const ROOM_IDS = new Set(ROOMS.map((room) => room.id));
for (const area of AREAS) {
  if (ROOM_IDS.has(area.id)) throw new Error(`Map area ${area.id} shares a room's id`);
}
