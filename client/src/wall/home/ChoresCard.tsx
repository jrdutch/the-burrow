import type { CSSProperties } from 'react';
import type { CalendarCountdown, ChoresBoard, ChoresRing } from '../../api.ts';
import type { WallPlaceId } from './places.ts';
import { PersonMark } from '../people/PersonMark.tsx';
import { CountdownLine } from '../countdowns/CountdownLine.tsx';

/** One child's ring, in the words the Tasks rings use ("2 of 5", "All done!"), plus what waits for a parent. */
export function choreRingWords(ring: ChoresRing): string {
  if (ring.total === 0) return 'Nothing today';
  if (ring.all_done) return 'All done!';
  return `${ring.done} of ${ring.total}`;
}

/**
 * CHORES on the home board, in the Tasks card's own box (WALL_CARDS.tasks) and
 * ring styles: one ring per child, filled to how much of today's chart she has
 * done. A ring is a button that opens her list behind her PIN. Balances never
 * show here; the chart keeps each child's totals to her own list.
 */
export function ChoresCard({ board, onRing, countdowns, now, places = [] }: {
  board: ChoresBoard;
  onRing: (id: string) => void;
  countdowns?: CalendarCountdown[];
  now?: Date;
  places?: readonly WallPlaceId[];
}) {
  const rings = board.people.filter((p) => p.kid);
  const rows = Math.max(1, Math.ceil(rings.length / 3));
  const countdown = places.includes('countdown');
  const waiting = board.people.reduce((n, p) => n + p.pending, 0);
  return (
    <section className="wall-card wall-tasks wall-chores" data-wall-card="tasks" data-rows={rows} aria-label="Chores">
      <h2 className="wall-label">Chores <em>{waiting > 0 ? `today · ${waiting} waiting for Mom or Dad` : 'today'}</em></h2>
      {board.offline ? <p className="wall-tasks-none">{board.offline}</p> : rings.length === 0 ? <p className="wall-tasks-none">No chores on the chart today</p> : (
        <div className="wall-girls">
          {rings.map((ring) => {
            const pct = ring.total === 0 ? 0 : Math.round((ring.done / ring.total) * 100);
            const words = choreRingWords(ring);
            return (
              <button
                key={ring.id}
                type="button"
                className="wall-girl"
                data-wall-ring={ring.id}
                data-done={ring.all_done ? 'true' : 'false'}
                aria-label={`${ring.name}: ${words}${ring.pending ? `, ${ring.pending} waiting for approval` : ''}. Open the list with a PIN`}
                onClick={() => onRing(ring.id)}
              >
                <span className="wall-ring" style={{ '--p': ring.all_done ? 100 : pct } as CSSProperties}><PersonMark shape="ring" id={ring.id} initial={(Array.from(ring.name.trim())[0] ?? '?').toUpperCase()} /></span>
                <b>{ring.name}</b>
                <span className="wall-girl-count">{words}{ring.pending ? <span className="wall-chores-wait"> · ⏳{ring.pending}</span> : null}</span>
              </button>
            );
          })}
        </div>
      )}
      {countdown
        ? <div className="wall-place" data-place="countdown"><CountdownLine countdowns={countdowns} now={now ?? new Date()} /></div>
        : <p className="wall-tasks-foot">Tap your name to check off chores</p>}
    </section>
  );
}
