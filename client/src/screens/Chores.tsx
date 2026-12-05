import { useCallback, useEffect, useState } from 'react';
import { api, type ChoresList, type ChoresState, type Person } from '../api.ts';
import { Masthead } from '../ui.tsx';
import { TaskPersonMark } from './TaskMarks.tsx';
import { money, payWords } from './ChoresWall.tsx';
import '../chores.css';

type Path = '/toggle' | '/claim' | '/redeem' | '/approve' | '/reject' | '/cash-out';

function errorWords(error: unknown): string {
  return error instanceof Error ? error.message : 'The chore chart did not answer.';
}

/** One person's chart on the phone: totals, today, and (her own page) extras and rewards. */
function PersonCard({ list, parent, self, busy, armed, onArm, onSend }: {
  list: ChoresList;
  parent: boolean;
  self: boolean;
  busy: boolean;
  armed: string | null;
  onArm: (key: string | null) => void;
  onSend: (path: Path, body: Record<string, unknown>) => void;
}) {
  const who = list.person;
  const cashKey = `cash:${who.id}`;
  return (
    <section className="card chores-person" aria-label={`${who.name}’s chores`}>
      <header className="chores-person-head">
        <TaskPersonMark id={who.id} name={who.name} size={48} />
        <h2>{who.name}</h2>
        {parent && list.wallet.dollars > 0 ? (
          armed === cashKey
            ? <button type="button" className="btn chores-approve" disabled={busy} onClick={() => onSend('/cash-out', { person: who.id })}>Pay {money(list.wallet.dollars)} and reset</button>
            : <button type="button" className="btn" onClick={() => onArm(cashKey)}>Cash out {money(list.wallet.dollars)}</button>
        ) : null}
      </header>
      <p className="chores-wallet">
        <span><b>{list.wallet.points}</b> ⭐</span>
        <span><b>{money(list.wallet.dollars)}</b></span>
        <span>🔥 <b>{list.wallet.streak}</b> days</span>
      </p>
      {list.chores.length === 0 ? <p className="chores-empty">Nothing on the chart today.</p> : (
        <ul className="chores-list">
          {list.chores.map((c) => {
            const state = c.done ? 'done' : c.pending ? 'pending' : 'open';
            return (
              <li key={c.id} className="chores-row" data-state={state}>
                <button type="button" className="chores-tick" disabled={busy || c.done || !(self || parent)} onClick={() => onSend('/toggle', { person: who.id, chore_id: c.id })}>
                  <span className="chores-box" aria-hidden="true">{c.done ? '✓' : c.pending ? '⏳' : ''}</span>
                  <span className="chores-emoji" aria-hidden="true">{c.emoji}</span>
                  <span className="chores-title">{c.title}{c.extra ? <small> · extra</small> : null}</span>
                  {payWords(c.points, c.dollars) ? <span className="chores-pay">{payWords(c.points, c.dollars)}</span> : null}
                  {c.pending ? <span className="chores-note">Waiting for approval</span> : null}
                </button>
                {parent && c.pending ? (
                  <span className="chores-judge">
                    <button type="button" className="btn chores-approve" disabled={busy} onClick={() => onSend('/approve', { person: who.id, chore_id: c.id })}>Approve</button>
                    <button type="button" className="btn btn-quiet" disabled={busy} onClick={() => onSend('/reject', { person: who.id, chore_id: c.id })}>Not yet</button>
                  </span>
                ) : null}
              </li>
            );
          })}
        </ul>
      )}
      {self ? (
        <>
          {list.extras.open && list.extras.items.length > 0 ? (
            <>
              <h3 className="label">Extra chores</h3>
              <ul className="chores-list">
                {list.extras.items.map((p) => (
                  <li key={p.id} className="chores-row" data-state="open">
                    <span className="chores-extra"><span className="chores-emoji" aria-hidden="true">{p.emoji}</span><span className="chores-title">{p.title}</span></span>
                    <span className="chores-judge">
                      {p.choose ? (
                        <>
                          <button type="button" className="btn chores-approve" disabled={busy} onClick={() => onSend('/claim', { chore_id: p.id, reward_type: 'points' })}>{p.points}⭐</button>
                          <button type="button" className="btn chores-approve" disabled={busy} onClick={() => onSend('/claim', { chore_id: p.id, reward_type: 'dollars' })}>{money(p.dollars)}</button>
                        </>
                      ) : <button type="button" className="btn chores-approve" disabled={busy} onClick={() => onSend('/claim', { chore_id: p.id })}>Take it</button>}
                    </span>
                  </li>
                ))}
              </ul>
            </>
          ) : null}
          {list.rewards.length > 0 ? (
            <>
              <h3 className="label">Rewards</h3>
              <ul className="chores-list">
                {list.rewards.map((r) => (
                  <li key={r.id} className="chores-row" data-state={r.can ? 'open' : 'locked'}>
                    <span className="chores-extra"><span className="chores-emoji" aria-hidden="true">{r.emoji || '🎁'}</span><span className="chores-title">{r.label}</span></span>
                    <span className="chores-judge">
                      {armed === `reward:${r.id}`
                        ? <button type="button" className="btn chores-approve" disabled={busy} onClick={() => onSend('/redeem', { reward_id: r.id })}>Spend {r.cost}⭐</button>
                        : <button type="button" className="btn" disabled={busy || !r.can} onClick={() => onArm(`reward:${r.id}`)}>{r.cost}⭐</button>}
                    </span>
                  </li>
                ))}
              </ul>
            </>
          ) : null}
        </>
      ) : null}
    </section>
  );
}

/**
 * /chores on a phone or a desk. A child sees her own chart. A parent sees what
 * waits for approval first, then everyone's chart with a cash-out button.
 * Every change goes to Home Assistant's Chore Tracker through The Burrow.
 */
export function Chores({ me }: { me: Person }) {
  const [state, setState] = useState<ChoresState | null>(null);
  const [problem, setProblem] = useState('');
  const [busy, setBusy] = useState(false);
  const [armed, setArmed] = useState<string | null>(null);

  const read = useCallback(() => api.choresState().then((s) => { setState(s); setProblem(s.offline ?? ''); }).catch((e: unknown) => setProblem(errorWords(e))), []);
  useEffect(() => { void read(); const t = setInterval(() => { void read(); }, 30000); return () => clearInterval(t); }, [read]);

  const send = async (path: Path, body: Record<string, unknown>) => {
    if (busy) return;
    setBusy(true);
    setProblem('');
    try {
      await api.choresAct(path, body);
      setArmed(null);
      await read();
    } catch (e) {
      setProblem(errorWords(e));
    } finally {
      setBusy(false);
    }
  };

  const parent = state?.parent ?? me.role === 'admin';
  const lists = state?.lists ?? [];
  const mine = lists.filter((l) => l.person.id === me.id);
  const others = lists.filter((l) => l.person.id !== me.id);
  const ordered = [...others.filter((l) => l.person.kid), ...mine, ...others.filter((l) => !l.person.kid)];
  return (
    <main className="chores-page">
      <Masthead title="Chores" sub={state?.mode === 'demo' ? 'Demo chart · connect Home Assistant for your real chores' : 'The family chore chart'} />
      {problem ? <p className="page-notice" role="alert">{problem}</p> : null}
      {!state ? <p role="status">Opening the chore chart…</p> : null}
      {parent && state && state.waiting.length > 0 ? (
        <section className="card chores-person" aria-label="Waiting for approval">
          <h2 className="chores-section-title">Waiting for approval · {state.waiting.length}</h2>
          <ul className="chores-list">
            {state.waiting.map((w) => (
              <li key={`${w.person}:${w.chore_id}`} className="chores-row" data-state="pending">
                <span className="chores-extra">
                  <TaskPersonMark id={w.person} name={w.name} size={40} />
                  <span className="chores-title">{w.name} · {w.emoji} {w.title}</span>
                  {payWords(w.points, w.dollars) ? <span className="chores-pay">{payWords(w.points, w.dollars)}</span> : null}
                </span>
                <span className="chores-judge">
                  <button type="button" className="btn chores-approve" disabled={busy} onClick={() => void send('/approve', { person: w.person, chore_id: w.chore_id })}>Approve</button>
                  <button type="button" className="btn btn-quiet" disabled={busy} onClick={() => void send('/reject', { person: w.person, chore_id: w.chore_id })}>Not yet</button>
                </span>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
      {state && lists.length === 0 && !state.offline ? <p className="chores-empty">You’re not on the chore chart.</p> : null}
      {(parent ? ordered : mine).map((list) => (
        <PersonCard key={list.person.id} list={list} parent={parent} self={list.person.id === me.id} busy={busy} armed={armed} onArm={setArmed} onSend={(p, b) => void send(p, b)} />
      ))}
    </main>
  );
}
