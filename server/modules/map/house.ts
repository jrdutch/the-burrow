/**
 * Everything about one house the Map needs besides its drawing (plan.ts): the rooms' names,
 * the spell areas, which Home Assistant area lights which room, fixed spots for devices, and the
 * cameras that tell where the dogs and people are.
 *
 * This file is the generic sample house. A family's own house replaces it at build time with
 * tools/house/build.ts, from a private data/house.local.json that never reaches the public repo.
 */
import type { MapArea } from './rooms.ts';

/** Room id and the name the Map prints, in the order the house lists them. */
export const HOUSE_ROOMS: readonly (readonly [string, string])[] = [
  ['kitchen', 'Kitchen'], ['living', 'Living Room'], ['dining', 'Dining Room'],
  ['entry', 'Entry'], ['study', 'Study'], ['pantry', 'Pantry'],
  ['guest-bath', 'Guest Bath'], ['porch', 'Front Porch'], ['garage', 'Garage'],
  ['stairs1', 'Stairs'],
  ['hallway', 'Upstairs Hall'], ['master', 'Primary Bedroom'], ['master-bath', 'Primary Bath'],
  ['kids-1', 'Kids Room 1'], ['kids-2', 'Kids Room 2'], ['bath', 'Family Bath'],
  ['laundry', 'Laundry'], ['playroom', 'Playroom'], ['stairs2', 'Stairs'],
];

/**
 * Zones a spell can apply to that are bigger than one room but smaller than the whole house.
 * Ids share a namespace with room ids and must not collide.
 */
export const HOUSE_AREAS: readonly MapArea[] = [
  { id: 'downstairs', label: 'Downstairs' },
  { id: 'upstairs', label: 'Upstairs' },
  { id: 'outside', label: 'Outside' },
];

/** Home Assistant area (normalised: lower case, runs of other characters as `_`) to Map room. */
export const HOUSE_AREA_ROOMS: Readonly<Record<string, string>> = {
  kitchen: 'kitchen',
  living_room: 'living',
  dining_room: 'dining',
  entry: 'entry',
  guest_bathroom: 'guest-bath',
  pantry: 'pantry',
  study: 'study',
  porch: 'porch',
  front_porch: 'porch',
  garage: 'garage',
  stairs: 'stairs1',
  hallway: 'hallway',
  upstairs_hall: 'hallway',
  master_bedroom: 'master',
  primary_bedroom: 'master',
  master_bathroom: 'master-bath',
  primary_bath: 'master-bath',
  primary_bathroom: 'master-bath',
  kids_room_1: 'kids-1',
  kids_room_2: 'kids-2',
  family_bath: 'bath',
  kid_bathroom: 'bath',
  laundry: 'laundry',
  playroom: 'playroom',
  g: 'master',
};

/**
 * A fixed spot for a device, in percent of the plan canvas. `match` is a whole entity id
 * (`light.office_lamp`), or for a camera its object id: `starter_porch` matches that camera and
 * any `starter_porch_*`; a trailing `*` (`dining*`) matches any object id that starts so.
 */
export type HouseSpot = { match: string; room: string; x: number; y: number };

export const HOUSE_SPOTS: readonly HouseSpot[] = [
  { match: 'starter_porch', room: 'porch', x: 52, y: 91 },
  { match: 'backyard', room: 'porch', x: 80, y: 91 },
  { match: 'starter_kitchen', room: 'kitchen', x: 38, y: 16 },
  { match: 'starter_dining*', room: 'dining', x: 24, y: 32 },
  { match: 'dining*', room: 'dining', x: 24, y: 32 },
  { match: 'starter_stairs', room: 'stairs1', x: 80, y: 59 },
  { match: 'starter_entry', room: 'entry', x: 52, y: 80 },
  { match: 'starter_hallway', room: 'hallway', x: 52, y: 80 },
  { match: 'kids_room_1', room: 'kids-1', x: 28, y: 48 },
  { match: 'playroom', room: 'playroom', x: 34, y: 80 },
  { match: 'study', room: 'playroom', x: 34, y: 80 },
];

/**
 * The dogs, when the house has any: each camera slug (as in `sensor.<camera>_dog_active_count`)
 * to the room it watches (null for one that looks outside), and the room their den is in.
 * null draws no dogs anywhere.
 */
export const HOUSE_DOGS: { sensorRooms: Readonly<Record<string, string | null>>; den: string } | null = {
  sensorRooms: {
    dining: 'dining',
    dining2: 'dining',
    front_door: 'entry',
    backyard: null,
    stairs: 'stairs1',
    hallway_1: 'hallway',
    hallway_2: 'hallway',
    littles_room: 'kids-1',
    kids_room_1: 'kids-1',
    kids_room_2: 'kids-2',
    kitchen: 'kitchen',
    playroom: 'playroom',
    study: 'study',
  },
  den: 'living',
};

/**
 * Camera slug (as in `sensor.<camera>_person_active_count`) to the room it watches, or null for
 * a camera that looks outside any room: where someone is, kept apart from where the dogs are
 * (the front door camera sees the porch step, so a visitor there is on the porch).
 */
/**
 * Motion and occupancy sensors by entity id, to the room they watch: on means someone is in that room,
 * whether or not the sensor has a place on the Map (a sensor draws no mark of its own). The sample house
 * leaves it empty and counts only the motion sensors placed on the Map.
 */
export const HOUSE_MOTION_ROOMS: Readonly<Record<string, string>> = {};

export const HOUSE_PERSON_SENSORS: Readonly<Record<string, string | null>> = {
  dining: 'dining',
  dining2: 'dining',
  front_door: 'porch',
  backyard: null,
  stairs: 'stairs1',
  hallway_1: 'hallway',
  hallway_2: 'hallway',
  littles_room: 'kids-1',
  kids_room_1: 'kids-1',
  kids_room_2: 'kids-2',
  kitchen: 'kitchen',
  playroom: 'playroom',
  study: 'study',
};

/**
 * How the Map writes a room's name, by room: the italic hand (mixed case), and rooms whose name
 * sits outside the house's walls (a porch, a yard) on the bare parchment.
 */
export const HOUSE_HAND_ROOMS: readonly string[] = ['kids-1', 'kids-2', 'playroom'];
export const HOUSE_OUTSIDE_ROOMS: readonly string[] = ['porch'];
/** A smaller printed name on the portal Map, for rooms too small for the full one. */
export const HOUSE_LABEL_SIZES: Readonly<Record<string, 'tight' | 'tiny'>> = {};
/** Rooms the portal Map leaves unnamed (a hall, an entry: the drawing says what they are). */
export const HOUSE_UNNAMED_ROOMS: readonly string[] = ['entry', 'hallway'];

/** What each floor is called on the Map. A one-storey house names only floor 1. */
export const HOUSE_FLOOR_NAMES: { 1: string; 2?: string } = { 1: 'The Ground Floor', 2: 'Upstairs' };

/**
 * Each room's close-up: 'painted' is a painting per room at /map/rooms/<id>.webp; 'drawn' is the
 * room's own etched drawing at /map/plan/rooms/<id>.svg (a house drawn by tools/house/build.ts).
 */
export const HOUSE_ROOM_ART: 'painted' | 'drawn' = 'painted';
