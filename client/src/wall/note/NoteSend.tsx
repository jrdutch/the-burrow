/**
 * The board's note, sent by someone's owl (server/modules/owlery/wall-post.ts).
 *
 * Opened by SEND on the note board, it covers the board: Who is sending (a face and her PIN, the Tasks
 * module's wall session), Who it is for (a face, or Everyone), then Send. Her owl carries the note as the
 * house holds it, the revision the board shows (`rev`), so a note that changed in between is refused and the
 * board reads it again. Someone with no owl yet, or whose owl is still flying, is told so in words before she
 * picks anyone. After the owl leaves the note stays up; Clear is offered beside Done.
 *
 * While it is open it holds the wall, and the PIN's session lives in memory only and is closed when it goes.
 * Touch only, HTML hit targets, tokens only: cream boxes take --ink*, words on the ground take --on-*.
 */
import { useEffect, useRef, useState } from 'react';
import { api, type Owl, type PostPerson } from '../../api.ts';
import { OwlPortrait } from '../../screens/Owlery.tsx';
import { useWallHold } from '../hold.ts';
import { NumberPad } from '../kit/NumberPad.tsx';
import { wallCalls, type WallPerson } from '../views/add-event/calls.ts';
import { WhoMark } from '../views/add-event/WallAddEvent.tsx';
import './note-send.css';

export type NoteSendProps = {
  /** The revision of the note the board shows: what the owl will carry. */
  rev: number;
  onClose: () => void;
  /** The board's Clear, offered once the owl has gone. */
  onClear: () => void;
  /** The note changed while someone was choosing: read it again. */
  onStale: () => void;
};

type Session = { token: string; parent: boolean };
type Post = { owl: Owl | null; away: boolean; people: PostPerson[] };
type Phase =
  | { kind: 'who' }
  | { kind: 'to' }
  | { kind: 'busy' }
  | { kind: 'sent'; to: string };

const words = (error: unknown) => (error instanceof Error && error.message ? error.message : 'The owl could not leave just now. Try again.');
const statusOf = (error: unknown) => (error as { status?: unknown } | null)?.status;

export function NoteSend({ rev, onClose, onClear, onStale }: NoteSendProps) {
  useWallHold(true, 'sending the note with an owl');
  const [people, setPeople] = useState<WallPerson[] | null>(null);
  const [person, setPerson] = useState<WallPerson | null>(null);
  const [pin, setPin] = useState('');
  const [pinWords, setPinWords] = useState('');
  const [waitUntil, setWaitUntil] = useState(0);
  const [clock, setClock] = useState(() => Date.now());
  const [session, setSession] = useState<Session | null>(null);
  const [post, setPost] = useState<Post | null>(null);
  const [to, setTo] = useState<string | null>(null);
  const [phase, setPhase] = useState<Phase>({ kind: 'who' });
  const [say, setSay] = useState('');
  const open = useRef<Session | null>(null);
  open.current = session;
  const pinSeq = useRef(0);

  useEffect(() => {
    let live = true;
    wallCalls.people().then((answer) => { if (live) setPeople(answer.people); }, () => { if (live) setSay('The wall could not read the family. Try again in a minute.'); });
    return () => { live = false; };
  }, []);
  // The PIN's session goes with the sheet. Closing it is a courtesy: it ends by itself a minute after its last use.
  useEffect(() => () => { const s = open.current; if (s) wallCalls.close(s.token).catch(() => undefined); }, []);
  // The PIN pad's rest after three wrong PINs counts down.
  useEffect(() => {
    if (waitUntil <= Date.now()) return;
    const timer = window.setInterval(() => {
      setClock(Date.now());
      if (Date.now() >= waitUntil) window.clearInterval(timer);
    }, 250);
    return () => window.clearInterval(timer);
  }, [waitUntil]);

  const pinOf = async (value: string) => {
    if (!person) return;
    const asked = person.id;
    const seq = ++pinSeq.current;
    setPinWords('Checking…');
    try {
      const answer = await wallCalls.openPin(asked, value);
      if (seq !== pinSeq.current) return;
      setPin('');
      if (answer.state !== 'open') {
        setWaitUntil(Date.now() + answer.wait_seconds * 1000);
        setClock(Date.now());
        setPinWords(answer.state === 'wait' ? `Take a breath. Try again in ${answer.wait_seconds} seconds.` : 'That PIN did not match. Try again.');
        return;
      }
      const next = { token: answer.wall_session, parent: answer.parent };
      open.current = next;
      setSession(next);
      setPinWords('');
      const mine = await api.wallPost(next.token);
      if (seq !== pinSeq.current) return;
      setPost(mine);
      setTo(null);
      setSay('');
      setPhase({ kind: 'to' });
    } catch (error) {
      if (seq === pinSeq.current) { setPin(''); setPinWords(words(error)); }
    }
  };

  const send = async () => {
    if (!session || !to) return;
    setPhase({ kind: 'busy' });
    setSay('');
    try {
      await api.wallPostSend(session.token, to, rev);
      setPhase({ kind: 'sent', to });
    } catch (error) {
      if (statusOf(error) === 409) onStale();
      setSay(words(error));
      setPhase({ kind: 'to' });
    }
  };

  const owlName = post?.owl?.name ?? 'Your owl';
  const toName = (id: string) => (id === 'everyone' ? 'everyone' : post?.people.find((one) => one.id === id)?.name ?? 'them');

  return (
    <div className="wall-post" role="dialog" aria-modal="true" aria-label="Send the note with an owl" data-note-send="">
      <header className="wall-post-bar">
        <div className="wall-post-title">
          <small>THE NOTE · BY OWL</small>
          <strong>{phase.kind === 'who' ? 'Who is sending it?' : phase.kind === 'sent' ? `${owlName} is on her way` : `Where should ${owlName} fly?`}</strong>
        </div>
        {phase.kind !== 'sent' ? <button type="button" className="wall-post-btn" onClick={onClose}>Cancel</button> : null}
      </header>

      {phase.kind === 'who' ? (
        <div className="wall-post-who">
          <div className="wall-post-faces" role="group" aria-label="Who is sending it?">
            {(people ?? []).map((one) => (
              <button type="button" key={one.id} className="wall-post-face" aria-pressed={person?.id === one.id}
                onClick={() => { pinSeq.current += 1; setPerson(one); setPin(''); setPinWords(''); }}>
                <WhoMark person={one} />
                <span>{one.name}{person?.id === one.id ? ' · picked' : ''}</span>
              </button>
            ))}
          </div>
          {people === null ? <p className="wall-post-say">{say || 'Reading the family…'}</p> : null}
          {person ? (
            <NumberPad value={pin} onChange={(value) => { setPin(value); setPinWords(''); }} onComplete={(value) => void pinOf(value)}
              heading={`${person.name}, your PIN`} disabled={clock < waitUntil}
              note={pinWords || 'Your PIN sends it with your own owl.'} />
          ) : <p className="wall-post-say is-big">Tap your name, then your PIN. Your owl carries the note.</p>}
        </div>
      ) : null}

      {phase.kind === 'to' || phase.kind === 'busy' ? (
        post && !post.owl ? (
          <div className="wall-post-stop">
            <p className="wall-post-say is-big">You don&rsquo;t have an owl yet.</p>
            <p className="wall-post-say">Choose one first: open your chores, then My owl.</p>
            <button type="button" className="wall-post-btn is-go" onClick={onClose}>OK</button>
          </div>
        ) : post && post.away ? (
          <div className="wall-post-stop">
            <span className="wall-post-owl" aria-hidden="true"><OwlPortrait portrait={post.owl!.portrait} /></span>
            <p className="wall-post-say is-big">{owlName} is still flying.</p>
            <p className="wall-post-say">She can carry the next note when she&rsquo;s home.</p>
            <button type="button" className="wall-post-btn is-go" onClick={onClose}>OK</button>
          </div>
        ) : post ? (
          <div className="wall-post-to">
            <div className="wall-post-faces" role="group" aria-label="Who is it for?">
              <button type="button" className="wall-post-face" aria-pressed={to === 'everyone'} onClick={() => setTo('everyone')}>
                <b className="wall-post-all" aria-hidden="true">All</b>
                <span>Everyone{to === 'everyone' ? ' · picked' : ''}</span>
              </button>
              {post.people.map((one) => (
                <button type="button" key={one.id} className="wall-post-face" aria-pressed={to === one.id} onClick={() => setTo(one.id)}>
                  <WhoMark person={one} />
                  <span>{one.name}{to === one.id ? ' · picked' : ''}</span>
                </button>
              ))}
            </div>
            <div className="wall-post-go">
              {post.owl ? <span className="wall-post-owl" aria-hidden="true"><OwlPortrait portrait={post.owl.portrait} /></span> : null}
              <button type="button" className="wall-post-btn is-go is-big" disabled={!to || phase.kind === 'busy'} onClick={() => void send()}>
                {phase.kind === 'busy' ? 'Sending…' : to ? `Send to ${toName(to)}` : 'Pick who it is for'}
              </button>
            </div>
            {to === 'everyone' ? <p className="wall-post-say">A note to everyone shows on the wall too.</p> : <p className="wall-post-say">Only they will read it. The wall only shows that an owl flew.</p>}
            {say ? <p className="wall-post-say is-warn" role="status">{say}</p> : null}
          </div>
        ) : null
      ) : null}

      {phase.kind === 'sent' ? (
        <div className="wall-post-stop">
          {post?.owl ? <span className="wall-post-owl is-flying" aria-hidden="true"><OwlPortrait portrait={post.owl.portrait} /></span> : null}
          <p className="wall-post-say is-big">{owlName} took the note to {toName(phase.to)}.</p>
          <p className="wall-post-say">The note is still on the board. Clear it, or leave it up.</p>
          <div className="wall-post-row">
            <button type="button" className="wall-post-btn" onClick={() => { onClear(); onClose(); }}>Clear the board</button>
            <button type="button" className="wall-post-btn is-go" onClick={onClose}>Leave it up</button>
          </div>
        </div>
      ) : null}
    </div>
  );
}
