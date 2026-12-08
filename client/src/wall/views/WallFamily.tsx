/**
 * FAMILY (ISC-21, ISC-29, ISC-32): the tasks board for every child, ticking
 * behind each child's own PIN, then a second page with the Remembrall counts,
 * typing and the Telly. Two pages, so neither scrolls (ISC-2).
 *
 * The tasks board stays mounted on both pages, because it is also how the wall
 * hears Zone Mode: while a session runs or holds its ending the board is the
 * scoreboard, it takes the whole stage, and the bar and the second page step
 * aside (ISC-85), as the old page's `.is-zone` did.
 */
import { useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import { formatStudiedToday, type PanelProgress } from '../../api.ts';
import { PersonMark } from '../people/PersonMark.tsx';
import { TasksWall } from '../../screens/TasksWall.tsx';
import { ChoresWall } from '../../screens/ChoresWall.tsx';
import { PrayerWeekList } from '../../liturgy/PrayerWeek.tsx';
import '../../liturgy/liturgy.css';
import { ScoreList } from '../../scores/ScoreList.tsx';
import { zoneWallScreen, type ZoneWallScreen } from '../../zone-mode.ts';
import type { WallPanel } from '../contract.ts';
import { WallFit } from './WallFit.tsx';
import { WallViewBar, type WallPage } from './WallViewBar.tsx';
import type { WallAutoView } from './auto-view.ts';

export const FAMILY_PAGES: readonly WallPage[] = [
  { id: 'tasks', label: 'Tasks' },
  { id: 'more', label: 'Verses · prayer · scores' },
];
/** The same two pages when the Home Assistant chore chart holds the first one. */
export const FAMILY_CHORE_PAGES: readonly WallPage[] = [
  { id: 'tasks', label: 'Chores' },
  { id: 'more', label: 'Verses · prayer · scores' },
];

/**
 * The shell's Zone Mode reader while the wall runs it (useWallAutoView hands
 * it over): the one reader FAMILY's scoreboard draws from, so the scoreboard is
 * up as soon as the takeover is, however FAMILY was opened (ISC-192).
 */
let shellZone: WallAutoView | null = null;
export function shareWallZone(auto: WallAutoView | null): void { shellZone = auto; }
const noShell = () => () => {};

/** That reader as TasksWall takes one; null where no shell runs (a render outside the wall), and TasksWall reads for itself. */
function useWallZone() {
  const auto = shellZone;
  const reading = useSyncExternalStore(auto?.subscribe ?? noShell, () => auto?.reading() ?? null, () => auto?.reading() ?? null);
  return useMemo(() => (auto && reading ? { ...reading, refresh: () => { void auto.poll(); }, accept: auto.accept } : null), [auto, reading]);
}

function due(p: PanelProgress) {
  if ('mode' in p) {
    return <div className="meta">{p.due === null ? ('state' in p.status && p.status.state === 'switching' ? 'moving to Anki' : 'Anki not connected') : `${p.due} due in Anki`}</div>;
  }
  return p.due === 0 ? <div className="pill done">✓ done</div> : <div className="num">{p.due} <small>due</small></div>;
}

/** The Remembrall counts the old wall carried: due now, studied today, known by heart, one row per person. */
export function WallRemembrall({ people }: { people: readonly PanelProgress[] }) {
  if (people.length === 0) return <p className="wall-pane-empty">Nobody has verses on the wall yet.</p>;
  return (
    <section className="wall-remembrall" aria-label="The Remembrall">
      <p className="label">The Remembrall</p>
      <div className="wall-remembrall-head" aria-hidden="true"><span /><span>due</span><span>studied today</span><span>by heart</span></div>
      {people.map((p) => (
        <div className="wall-remembrall-row" key={p.id}>
          <div className="wall-remembrall-who"><PersonMark shape="avatar" id={p.id} glyph={p.glyph} /><span className="name">{p.name}</span></div>
          {due(p)}
          <div className="meta">{'mode' in p ? 'See Anki' : formatStudiedToday(p.studied_today)}</div>
          <div className="meta">{'mode' in p ? 'See Anki' : p.mastered}</div>
        </div>
      ))}
    </section>
  );
}

export function WallFamily({
  panel,
  panelAsked = 0,
  reload,
  onHome,
  focusPerson,
}: {
  panel: WallPanel;
  /** When the read that brought `panel` was asked (answer-order.ts); the tasks board shows its snapshot only when it is the newer. */
  panelAsked?: number;
  reload: () => Promise<void>;
  onHome: () => void;
  focusPerson: string | null;
}) {
  const blocks = panel.blocks;
  const [page, setPage] = useState('tasks');
  const [zone, setZone] = useState<ZoneWallScreen['kind']>('normal');
  const reader = useWallZone();
  // A ring tap lands on her PIN, which lives on the tasks page.
  useEffect(() => { if (focusPerson) setPage('tasks'); }, [focusPerson]);
  // The scoreboard draws from the shell's reader, not from the panel's tasks block, so while that reader holds a session
  // the board mounts with no block too (the panel not answered yet, failed, or withheld as another day's); TasksWall then
  // reads the board itself and says what waits for it.
  const readerOn = reader !== null && zoneWallScreen(reader.view, Date.now() + reader.skew).kind !== 'normal';
  const board = Boolean(blocks.tasks) || readerOn;
  // What the mounted board last reported; an unmounted board reports nothing, so it holds no takeover.
  const kind = board ? zone : 'normal';
  const zoneOn = kind !== 'normal';
  const shown = zoneOn ? 'tasks' : page;
  return (
    <div className={`wall-family${zoneOn ? ' is-zone' : ''}`} data-zone={kind}>
      {zoneOn ? null : <WallViewBar door="family" onHome={onHome} pages={blocks.chores ? FAMILY_CHORE_PAGES : FAMILY_PAGES} page={shown} onPage={setPage} />}
      <div className="wall-view-body wall-family-tasks" hidden={shown !== 'tasks'}>
        {blocks.chores && !zoneOn ? (
          <ChoresWall initial={blocks.chores} focusPerson={focusPerson} onTicked={() => { void reload(); }} />
        ) : board ? (
          <TasksWall
            initial={blocks.tasks}
            hosted
            zone={reader}
            initialAsked={panelAsked}
            focusPerson={focusPerson}
            onTicked={() => { void reload(); }}
            onZoneScreen={setZone}
          />
        ) : <p className="wall-pane-empty">No task lists are on the wall today.</p>}
      </div>
      <div className="wall-view-body wall-family-more" hidden={shown !== 'more'}>
        <WallFit className="wall-family-verses" label="The Remembrall">
          <WallRemembrall people={blocks.scriptorium?.people ?? []} />
        </WallFit>
        <div className="wall-family-side">
          <WallFit className="wall-family-prayer" label="Who leads prayer">
            {blocks.liturgy?.prayer ? <PrayerWeekList week={blocks.liturgy.prayer} /> : <p className="wall-pane-empty">Nobody is set to lead prayer yet.</p>}
          </WallFit>
          <WallFit className="wall-family-scores" label="Scores">
            <p className="label">Our teams</p>
            {blocks.scores ? <ScoreList games={blocks.scores.games} /> : <p className="wall-pane-empty">No teams are on the wall yet.</p>}
          </WallFit>
        </div>
      </div>
    </div>
  );
}
