import { describe, expect, test } from 'bun:test';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { MODULES } from '../server/modules/index.ts';

const ROOT = join(import.meta.dir, '..');

describe('ISC-9 starter module registry', () => {
  test('registers the 8 starter modules in canonical order, then this fork\'s own', () => {
    expect(MODULES.map((m) => m.id)).toEqual([
      'scriptorium',
      'owlery',
      'grocery',
      'calendar',
      'music',
      'pensieve',
      'tasks',
      'map',
      // This family's fork: the Home Assistant chore chart (server/modules/chores).
      'chores',
      // The Church year: the season's emblem and the saint of the day (server/modules/liturgy).
      'liturgy',
      // The family's teams from Home Assistant's Team Tracker sensors (server/modules/scores).
      'scores',
    ]);
  });

  test('excluded private modules and arcade proxy are removed from the starter tree', () => {
    const excludedModules = [
      'prayer',
      'devotions',
      'cycle',
      'christmas',
      'telly',
      'videos',
      'typing',
      'margins',
      'school',
      'copywork',
      'training',
      'gringotts',
    ];
    for (const id of excludedModules) {
      expect(existsSync(join(ROOT, 'server/modules', id)), `server/modules/${id}`).toBe(false);
    }
    expect(existsSync(join(ROOT, 'server/arcade.ts'))).toBe(false);
  });
});
