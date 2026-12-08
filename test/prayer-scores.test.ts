import { describe, expect, test } from 'bun:test';
import type { HAState } from '../server/ha.ts';
import { prayerWeek, type PrayerPerson } from '../server/modules/liturgy/prayer.ts';
import { scoreGame, scoresBlock } from '../server/modules/scores/index.ts';

const kids: PrayerPerson[] = ['a', 'b', 'c', 'd', 'e'].map((id) => ({ id, name: id.toUpperCase(), glyph: '🙂' }));

describe('who leads prayer, Monday to Friday', () => {
  test('one leader a weekday, each of five once, the same draw all week and wherever it is read', () => {
    const monday = prayerWeek(kids, '2026-12-07')!;
    expect(monday.label).toBe('This week');
    expect(monday.days.map((d) => d.day)).toEqual(['2026-12-07', '2026-12-08', '2026-12-09', '2026-12-10', '2026-12-11']);
    expect(new Set(monday.days.map((d) => d.person.id)).size).toBe(5);
    const friday = prayerWeek([...kids].reverse(), '2026-12-11')!;
    expect(friday.days.map((d) => d.person.id)).toEqual(monday.days.map((d) => d.person.id));
    expect(friday.today).toBe('2026-12-11');
  });

  test('the weekend shows the week ahead, and the weeks are not all drawn alike', () => {
    const saturday = prayerWeek(kids, '2026-12-12')!;
    expect(saturday.label).toBe('Next week');
    expect(saturday.monday).toBe('2026-12-14');
    expect(saturday.today).toBeNull();
    const orders = new Set(Array.from({ length: 8 }, (_, w) => prayerWeek(kids, `2027-01-${String(4 + w * 7 > 31 ? 31 : 4 + w * 7).padStart(2, '0')}`)!.days.map((d) => d.person.id).join('')));
    expect(orders.size).toBeGreaterThan(1);
  });

  test('fewer than five go round again; nobody means no list', () => {
    const two = prayerWeek(kids.slice(0, 2), '2026-12-07')!;
    expect(two.days).toHaveLength(5);
    expect(new Set(two.days.map((d) => d.person.id)).size).toBe(2);
    expect(prayerWeek([], '2026-12-07')).toBeNull();
  });
});

const at = '2026-12-07T21:00:00+00:00';
const team = (entity_id: string, state: string, attributes: Record<string, unknown>): HAState =>
  ({ entity_id, state, attributes: { league: 'NFL', team_abbr: 'DAL', team_name: 'Cowboys', opponent_abbr: 'SEA', opponent_name: 'Seahawks', ...attributes }, last_changed: at, last_updated: at }) as HAState;

describe('the family\'s teams', () => {
  test('a live game carries its score and clock; a team logo goes through the wall, never straight to the web', () => {
    const g = scoreGame(team('sensor.nfl_dallas_cowboys', 'IN', { team_score: '10', opponent_score: '33', clock: '6:58 - 4th', team_logo: 'https://a.espncdn.com/dal.png', opponent_logo: 'http://insecure.example/sea.png' }));
    expect(g).toMatchObject({ status: 'live', clock: '6:58 - 4th', team: { score: 10 }, opponent: { score: 33, logo: null } });
    expect(g.team.logo).toBe('/api/panel/m/scores/logo?u=' + encodeURIComponent('https://a.espncdn.com/dal.png'));
  });

  test('live first, then results, then the next games soonest first; a game not yet played has no score', () => {
    const block = scoresBlock([
      team('sensor.next_later', 'PRE', { date: '2027-02-19T19:35Z', team_score: '0' }),
      team('sensor.next_soon', 'PRE', { date: '2026-12-11T01:00Z' }),
      team('sensor.done', 'POST', { date: '2026-12-06T18:00Z', team_score: '3', opponent_score: '1', team_winner: true }),
      team('sensor.live', 'IN', {}),
    ]);
    expect(block.games.map((g) => g.id)).toEqual(['sensor.live', 'sensor.done', 'sensor.next_soon', 'sensor.next_later']);
    expect(block.games[1]).toMatchObject({ status: 'final', won: true });
    expect(block.games[3]!.team.score).toBeNull();
  });
});
