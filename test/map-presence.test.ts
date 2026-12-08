import { describe, expect, test } from 'bun:test';
import type { HAState } from '../server/ha.ts';
import { roomsWithSomeone, type PresenceHouse } from '../server/modules/map/presence.ts';

const at = '2026-12-07T20:00:00+00:00';
function house(states: Record<string, string>, fresh = true): PresenceHouse {
  return {
    getSync: () => ({ fresh }),
    getState: (entity_id) => (entity_id in states
      ? { entity_id, state: states[entity_id]!, attributes: {}, last_changed: at, last_updated: at } as HAState
      : undefined),
  };
}

describe('footprints from the house\'s own motion list (house.ts HOUSE_MOTION_ROOMS)', () => {
  const list = { 'binary_sensor.hall_motion': 'hallway', 'binary_sensor.den_occupancy': 'living' };

  test('a listed sensor that reads on marks its room, placed on the Map or not', () => {
    const rooms = roomsWithSomeone([], house({ 'binary_sensor.hall_motion': 'on', 'binary_sensor.den_occupancy': 'off' }), list);
    expect([...rooms]).toEqual(['hallway']);
  });

  test('off, unavailable and a sensor the house no longer reports draw nothing', () => {
    expect(roomsWithSomeone([], house({ 'binary_sensor.hall_motion': 'unavailable' }), list).size).toBe(0);
  });

  test('the list and the placed motion marks add up, and a stale house answers no rooms', () => {
    const placed = [{ entity_id: 'binary_sensor.kitchen_motion', room: 'kitchen' }];
    const states = { 'binary_sensor.kitchen_motion': 'on', 'binary_sensor.den_occupancy': 'on' };
    expect([...roomsWithSomeone(placed, house(states), list)].sort()).toEqual(['kitchen', 'living']);
    expect(roomsWithSomeone(placed, house(states, false), list).size).toBe(0);
  });
});
