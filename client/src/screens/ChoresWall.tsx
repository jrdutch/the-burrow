import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { api, type ChoreItem, type ChoresBoard, type ChoresList, type ChoresRing, type Owl, type PoolItem } from '../api.ts';
import { OwlChooser } from '../owlery/OwlChooser.tsx';
import { OwlPortrait } from './Owlery.tsx';
import { createWallIdleLock, type TaskPerson, type TaskWallSession } from '../tasks-client.ts';
import { TaskOverlay, TaskPin } from './TaskPin.tsx';
import { TaskPersonMark } from './TaskMarks.tsx';
import '../tasks.css';
import '../chores.css';

export const money = (n: number) => `$${n.toFixed(2)}`;

/** What a chore pays, in the chart's own marks: ⭐ points and dollars. */
export function payWords(points: number, dollars: number): string {
  const parts = [points ? `${points}⭐` : '', dollars ? money(dollars) : ''].filter(Boolean);
  return parts.join(' · ');
}

type Tab = 'today' | 'extras' | 'rewards' | 'owl';
const TABS: [Tab, string][] = [['today', 'My chores'], ['extras', 'Extra chores'], ['rewards', 'Rewards'], ['owl', 'My owl']];

function errorWords(error: unknown): string {
  return error instanceof Error ? error.message : 'The chore chart did not answer.';
}

/** One chore row at the wall: the whole row is the tap target. */
function ChoreRow({ item, parent, busy, onTick, onApprove, onReject }: {
  item: ChoreItem;
  parent: boolean;
  busy: boolean;
  onTick: () => void;
  onApprove: () => void;
  onReject: () => void;
}) {
  const state = item.done ? 'done' : item.pending ? 'pending' : 'open';
  const pay = payWords(item.points, item.dollars);
  return (
    <li className="chores-row" data-state={state}>
      <button type="button" className="chores-tick" disabled={busy || item.done} onClick={onTick} aria-pressed={item.done || item.pending}
        aria-label={`${item.title}: ${item.done ? 'done' : item.pending ? 'waiting for approval, tap to take it back' : 'tap when done'}`}>
        <span className="chores-box" aria-hidden="true">{item.done ? '✓' : item.pending ? '⏳' : ''}</span>
        <span className="chores-emoji" aria-hidden="true">{item.emoji}</span>
        <span className="chores-title">{item.title}{item.extra ? <small> · extra</small> : null}</span>
        {pay ? <span className="chores-pay">{pay}</span> : null}
        {item.pending ? <span className="chores-note">Waiting for Mom or Dad</span> : null}
      </button>
      {parent && item.pending ? (
        <span className="chores-judge">
          <button type="button" className="btn chores-approve" disabled={busy} onClick={onApprove}>Approve</button>
          <button type="button" className="btn tasks-ground-button" disabled={busy} onClick={onReject}>Not yet</button>
        </span>
      ) : null}
    </li>
  );
}

function ExtraRow({ item, busy, onClaim }: { item: PoolItem; busy: boolean; onClaim: (choice?: 'points' | 'dollars') => void }) {
  return (
    <li className="chores-row" data-state="open">
      <span className="chores-extra">
        <span className="chores-emoji" aria-hidden="true">{item.emoji}</span>
        <span className="chores-title">{item.title}</span>
      </span>
      <span className="chores-judge">
        {item.choose ? (
          <>
            <button type="button" className="btn chores-approve" disabled={busy} onClick={() => onClaim('points')}>Take it · {item.points}⭐</button>
            <button type="button" className="btn chores-approve" disabled={busy} onClick={() => onClaim('dollars')}>Take it · {money(item.dollars)}</button>
          </>
        ) : (
          <button type="button" className="btn chores-approve" disabled={busy} onClick={() => onClaim()}>Take it · {payWords(item.points, item.dollars) || 'for fun'}</button>
        )}
      </span>
    </li>
  );
}

/** Her open list, behind her PIN: today's chores, the extras she can claim, and her rewards. */
export function ChoresOpenList({ session, person, left, onClose, onChanged }: {
  session: TaskWallSession;
  person: TaskPerson;
  left: number;
  onClose: () => void;
  onChanged: () => void;
}) {
  const [list, setList] = useState<ChoresList | null>(null);
  const [tab, setTab] = useState<Tab>('today');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  const [armed, setArmed] = useState<string | null>(null);
  const live = useRef(true);

  useEffect(() => {
    live.current = true;
    const read = () => api.choresWall<ChoresList>('/list', session.token).then((l) => { if (live.current) setList(l); }).catch((e: unknown) => { if (live.current) setProblem(errorWords(e)); });
    void read();
    const timer = setInterval(() => { void read(); }, 20000);
    return () => { live.current = false; clearInterval(timer); };
  }, [session.token]);

  const send = async (path: string, body: Record<string, unknown>) => {
    if (busy) return;
    setBusy(true);
    setProblem('');
    try {
      const next = await api.choresWall<ChoresList>(path, session.token, 'POST', body);
      if (live.current) { setList(next); setArmed(null); }
      onChanged();
    } catch (e) {
      if (live.current) setProblem(errorWords(e));
    } finally {
      if (live.current) setBusy(false);
    }
  };

  const wallet = list?.wallet;
  return (
    <section className="tasks-open twl-open chores-open">
      <header className="twl-bar">
        <button type="button" className="btn tasks-ground-button twl-close" onClick={onClose}><b>I’m done for now</b><small>and lock my list</small></button>
        <div className="twl-who">
          <TaskPersonMark id={person.id} name={person.name} size={84} />
          <div>
            <h1 className="twl-title">{person.name}’s chores</h1>
            <p className="twl-when">{session.parent ? 'Opened with a parent PIN · ' : ''}locks by itself in <b>{left}s</b></p>
          </div>
        </div>
        <div className="koin-tabs" role="group" aria-label="My pages">
          {TABS.map(([id, words]) => (
            <button type="button" key={id} className="btn tasks-ground-button" aria-pressed={tab === id} onClick={() => setTab(id)}>{words}</button>
          ))}
        </div>
      </header>
      {wallet ? (
        <p className="chores-wallet" aria-label="My totals">
          <span><b>{wallet.points}</b> ⭐ points</span>
          <span><b>{money(wallet.dollars)}</b> earned</span>
          <span>🔥 <b>{wallet.streak}</b> day streak{wallet.streak_bonus ? <small> · {wallet.streak_days - (wallet.streak % wallet.streak_days)} more for +{wallet.streak_bonus}⭐</small> : null}</span>
        </p>
      ) : null}
      {problem ? <p role="alert" className="tasks-message">{problem}</p> : null}
      {tab === 'owl' ? <WallOwl token={session.token} name={person.name} parent={session.parent} />
        : !list ? <p role="status" className="twl-opening">Opening your chores…</p> : tab === 'today' ? (
        list.chores.length === 0 ? <p className="chores-empty">Nothing on your chart today.</p> : (
          <ul className="chores-list" data-count={list.chores.length}>
            {list.chores.map((item) => (
              <ChoreRow key={item.id} item={item} parent={session.parent} busy={busy}
                onTick={() => void send('/toggle', { chore_id: item.id })}
                onApprove={() => void send('/approve', { chore_id: item.id })}
                onReject={() => void send('/reject', { chore_id: item.id })} />
            ))}
          </ul>
        )
      ) : tab === 'extras' ? (
        !list.extras.open ? <p className="chores-empty">Finish all your chores first, then extra chores open up here.</p>
          : list.extras.items.length === 0 ? <p className="chores-empty">Every extra chore is taken today.</p> : (
            <ul className="chores-list" data-count={list.extras.items.length}>
              {list.extras.items.map((item) => (
                <ExtraRow key={item.id} item={item} busy={busy} onClaim={(choice) => void send('/claim', { chore_id: item.id, ...(choice ? { reward_type: choice } : {}) }).then(() => setTab('today'))} />
              ))}
            </ul>
          )
      ) : (
        list.rewards.length === 0 ? <p className="chores-empty">No rewards on the chart yet.</p> : (
          <ul className="chores-list" data-count={list.rewards.length}>
            {list.rewards.map((r) => (
              <li key={r.id} className="chores-row" data-state={r.can ? 'open' : 'locked'}>
                <span className="chores-extra">
                  <span className="chores-emoji" aria-hidden="true">{r.emoji || '🎁'}</span>
                  <span className="chores-title">{r.label}</span>
                </span>
                <span className="chores-judge">
                  {armed === r.id ? (
                    <>
                      <button type="button" className="btn chores-approve" disabled={busy} onClick={() => void send('/redeem', { reward_id: r.id })}>Yes, spend {r.cost}⭐</button>
                      <button type="button" className="btn tasks-ground-button" onClick={() => setArmed(null)}>Not now</button>
                    </>
                  ) : (
                    <button type="button" className="btn chores-approve" disabled={busy || !r.can} onClick={() => setArmed(r.id)}>{r.can ? `Get it · ${r.cost}⭐` : `${r.cost}⭐ needed`}</button>
                  )}
                </span>
              </li>
            ))}
          </ul>
        )
      )}
    </section>
  );
}

/**
 * Her owl at the wall (server/modules/owlery/wall-owl.ts): with her own PIN she chooses it once; changing
 * the owl she has takes a parent's PIN, as in the portal.
 */
function WallOwl({ token, name, parent }: { token: string; name: string; parent: boolean }) {
  const [state, setState] = useState<{ owl: Owl | null; may_change: boolean } | null>(null);
  const [problem, setProblem] = useState('');
  useEffect(() => {
    let live = true;
    api.wallOwl(token).then((s) => { if (live) setState(s); }, (e: unknown) => { if (live) setProblem(errorWords(e)); });
    return () => { live = false; };
  }, [token]);
  if (problem) return <p role="alert" className="tasks-message">{problem}</p>;
  if (!state) return <p role="status" className="twl-opening">Finding your owl…</p>;
  if (!state.may_change && state.owl) {
    return (
      <div className="owl-wall-have">
        <span className="owl-chooser-ring"><OwlPortrait portrait={state.owl.portrait} /></span>
        <p><b>{state.owl.name}</b> is {name}’s owl.</p>
        <p className="owl-wall-ask">To change her, ask Mom or Dad to open your list with their PIN.</p>
      </div>
    );
  }
  return (
    <OwlChooser key={state.owl ? `${state.owl.portrait}:${state.owl.name}` : 'new'} wall initial={state.owl} whose={`${name}’s`}
      saveWords={state.owl ? 'Save the owl' : parent ? 'Give them this owl' : 'She’s mine'}
      onSave={async (portrait, owlName) => { setState(await api.wallOwl(token, { portrait, name: owlName })); }} />
  );
}

function BoardFace({ ring, onOpen }: { ring: ChoresRing; onOpen: () => void }) {
  const pct = ring.total === 0 ? 0 : Math.round((ring.done / ring.total) * 100);
  return (
    <button type="button" className="chores-face" data-done={ring.all_done ? 'true' : 'false'} onClick={onOpen}
      aria-label={`${ring.name}: ${ring.total === 0 ? 'nothing today' : `${ring.done} of ${ring.total} done`}. Open with a PIN`}>
      <TaskPersonMark id={ring.id} name={ring.name} size={96} />
      <b>{ring.name}</b>
      <span className="chores-face-count">{ring.total === 0 ? 'Nothing today' : ring.all_done ? 'All done!' : `${ring.done} of ${ring.total}`}</span>
      <span className="chores-bar" aria-hidden="true"><span style={{ width: `${ring.all_done ? 100 : pct}%` }} /></span>
      <span className="chores-face-meta">{ring.pending ? `⏳ ${ring.pending} waiting` : ''}{ring.pending && ring.streak ? ' · ' : ''}{ring.streak ? `🔥 ${ring.streak}` : ''}</span>
    </button>
  );
}

/**
 * The wall's Chores page behind the FAMILY door: everyone on the chart, children
 * first, each a face that opens her list behind her PIN (the Tasks module's PIN
 * and wall session). `focusPerson` opens straight at a PIN when a ring on the
 * home board was tapped; `onTicked` lets the home board follow a change.
 */
export function ChoresWall({ initial, focusPerson = null, onTicked }: { initial: ChoresBoard; focusPerson?: string | null; onTicked?: () => void }) {
  const [board, setBoard] = useState<ChoresBoard>(initial);
  const [chosen, setChosen] = useState<TaskPerson | null>(null);
  const [session, setSession] = useState<TaskWallSession | null>(null);
  const [left, setLeft] = useState(60);
  const current = useRef<TaskWallSession | null>(null);
  const idle = useRef<ReturnType<typeof createWallIdleLock> | null>(null);
  const live = useRef(true);

  const read = useCallback(() => { void api.panelChoresBoard().then((b) => { if (live.current) setBoard(b); }).catch(() => {}); }, []);
  useEffect(() => { setBoard(initial); }, [initial]);
  useEffect(() => {
    live.current = true;
    const timer = setInterval(() => { if (!current.current) read(); }, 60000);
    return () => { live.current = false; clearInterval(timer); };
  }, [read]);

  const people = [...board.people.filter((p) => p.kid), ...board.people.filter((p) => !p.kid)];
  const asPerson = (ring: ChoresRing): TaskPerson => ({ id: ring.id, name: ring.name, glyph: ring.glyph });

  // A ring tapped on the home board opens her PIN once per tap.
  const focused = useRef<string | null>(null);
  useEffect(() => {
    if (!focusPerson) { focused.current = null; return; }
    if (focused.current === focusPerson) return;
    const ring = board.people.find((p) => p.id === focusPerson);
    if (!ring) return;
    focused.current = focusPerson;
    setChosen(asPerson(ring));
  }, [focusPerson, board]);

  const close = useCallback(() => {
    const old = current.current;
    current.current = null;
    idle.current?.stop();
    setSession(null);
    setChosen(null);
    if (old) void api.tasksWall('/close', old.token, 'DELETE').catch(() => {});
    read();
  }, [read]);

  useLayoutEffect(() => {
    if (!session) return;
    setLeft(60);
    const lock = createWallIdleLock({
      now: Date.now,
      schedule: (fn, ms) => window.setTimeout(fn, ms),
      cancel: (id) => window.clearTimeout(id),
      onLock: close,
      onTick: setLeft,
      onKeepalive: () => { void api.tasksWall('/touch', session.token, 'POST').catch(() => {}); },
    });
    idle.current = lock;
    return () => {
      lock.stop();
      if (current.current === session) { current.current = null; void api.tasksWall('/close', session.token, 'DELETE').catch(() => {}); }
    };
  }, [session, close]);

  const touch = () => { if (current.current) idle.current?.touch(); };

  return (
    <div className="chores-wall">
      <div className="chores-board" inert={Boolean(chosen)}>
        {board.offline ? <p className="wall-pane-empty">{board.offline}</p> : people.length === 0 ? <p className="wall-pane-empty">Nobody on the chore chart matches the family yet.</p> : (
          <div className="chores-faces" data-count={people.length}>
            {people.map((ring) => <BoardFace key={ring.id} ring={ring} onOpen={() => setChosen(asPerson(ring))} />)}
          </div>
        )}
        {board.mode === 'demo' ? <p className="chores-demo">Demo chart · connect Home Assistant to show your real chores</p> : null}
      </div>
      {chosen && !session ? (
        <TaskPin key={chosen.id} person={chosen} onBack={() => setChosen(null)} onOpened={(opened) => { current.current = opened; setSession(opened); }} />
      ) : null}
      {chosen && session ? (
        <TaskOverlay label={`${chosen.name}’s chores`} onClose={close}>
          <div className="tasks-wall-work" onPointerDownCapture={touch} onPointerUpCapture={touch} onTouchEndCapture={touch} onKeyDownCapture={touch}>
            <ChoresOpenList session={session} person={chosen} left={left} onClose={close} onChanged={() => { touch(); onTicked?.(); }} />
          </div>
        </TaskOverlay>
      ) : null}
    </div>
  );
}
