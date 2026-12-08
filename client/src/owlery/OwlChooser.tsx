import { useState, type FormEvent } from 'react';
import type { Owl } from '../api.ts';
import { Keyboard } from '../wall/kit/Keyboard.tsx';
import { OwlPortrait } from '../screens/Owlery.tsx';
import './owl-chooser.css';

/**
 * Choose or change an owl: one of the four portraits and her name (1 to 40 letters, the Owlery's rule).
 * On a phone the name is typed into an ordinary field; on the wall, which has no keyboard attached,
 * into the wall kit's own keys.
 */
export function OwlChooser({ initial, whose, wall = false, saveWords, onSave }: {
  initial: Owl | null;
  /** "Isaiah's" — whose owl this is, for the labels. */
  whose: string;
  wall?: boolean;
  saveWords: string;
  onSave: (portrait: Owl['portrait'], name: string) => Promise<void>;
}) {
  const [portrait, setPortrait] = useState<Owl['portrait']>(initial?.portrait ?? 2);
  const [name, setName] = useState(initial?.name ?? '');
  const [busy, setBusy] = useState(false);
  const [said, setSaid] = useState('');
  const unchanged = initial !== null && initial.portrait === portrait && initial.name === name.trim();
  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const chosen = name.trim();
    if (!chosen || busy || unchanged) return;
    setBusy(true);
    setSaid('');
    try {
      await onSave(portrait, chosen);
      setSaid('Saved.');
    } catch (error) {
      setSaid(error instanceof Error ? error.message : 'The owl could not be saved.');
    } finally {
      setBusy(false);
    }
  };
  return (
    <form className={`owl-chooser${wall ? ' is-wall' : ''}`} onSubmit={(e) => void submit(e)}>
      <fieldset className="owl-chooser-set">
        <legend className="label">{whose} owl</legend>
        <div className="owl-chooser-grid">
          {([1, 2, 3, 4] as const).map((option) => (
            <button key={option} type="button" className="owl-chooser-pick" aria-label={`Owl portrait ${option}`} aria-pressed={portrait === option}
              onClick={() => { setPortrait(option); setSaid(''); }}>
              <span className="owl-chooser-ring"><OwlPortrait portrait={option} /></span>
              {portrait === option ? <span className="owl-chooser-chosen">chosen</span> : null}
            </button>
          ))}
        </div>
      </fieldset>
      {wall ? (
        <>
          <p className="label owl-chooser-name-label">Her name</p>
          <p className="owl-chooser-name" aria-live="polite">{name || <i>type her name below</i>}</p>
          <div className="owl-chooser-keys"><Keyboard value={name} onChange={(next) => { setName(next); setSaid(''); }} max={40} label="Keyboard for the owl's name" /></div>
        </>
      ) : (
        <label className="owl-chooser-field">
          <span className="label">Her name</span>
          <input className="field" value={name} maxLength={40} autoComplete="off" onChange={(e) => { setName(e.target.value); setSaid(''); }} />
        </label>
      )}
      <div className="owl-chooser-foot">
        <button className="cta owl-chooser-save" type="submit" disabled={!name.trim() || busy || unchanged}>{busy ? 'Saving…' : saveWords}</button>
        {said ? <p className="owl-chooser-said" role="status">{said}</p> : null}
      </div>
    </form>
  );
}
