import { useEffect, useRef, useState } from 'react';
import type { LiturgyBlock } from '../../api.ts';
import { SeasonEmblem } from '../../liturgy/Emblem.tsx';

/**
 * The Church year on the home board (portrait): the season's emblem and name beside the weather,
 * and the saint of the day from the house's own Home Assistant sensors (server/modules/liturgy).
 * Both read only; neither takes a touch.
 */
export function SeasonMark({ liturgy }: { liturgy: LiturgyBlock }) {
  const counted = liturgy.season === 'advent' || liturgy.season === 'lent' || liturgy.season === 'easter';
  return (
    <div className="wall-season" data-wall-card="season" data-lit-colour={liturgy.colour} data-feast={liturgy.feast ? '' : undefined}>
      <SeasonEmblem emblem={liturgy.emblem} week={liturgy.week} colour={liturgy.colour} />
      <span className="wall-season-words">
        <b>{liturgy.feast ?? liturgy.seasonLabel}</b>
        <em>{liturgy.feast ? liturgy.seasonLabel : counted && liturgy.week > 0 ? liturgy.weekWords : liturgy.season === 'ordinary' ? `week ${liturgy.week}` : ''}</em>
      </span>
    </div>
  );
}

/** How long the saint's page stays open untouched before the wall closes it by itself. */
export const SAINT_SHEET_MS = 120_000;

export function SaintCard({ liturgy }: { liturgy: LiturgyBlock }) {
  const saint = liturgy.saint;
  const [open, setOpen] = useState(false);
  if (!saint) return null;
  return (
    <>
      {/* The whole card is the door to the saint's page: the card itself has room for a few lines only. */}
      <button type="button" className="wall-card wall-saint" data-wall-card="saint" aria-label={`Saint of the day: ${saint.name}. Tap to read about the saint.`} aria-haspopup="dialog" onClick={() => setOpen(true)}>
        {saint.image ? <img className="wall-saint-pic" src={saint.image} alt="" draggable={false} /> : <span className="wall-saint-pic wall-saint-none" aria-hidden="true">✝</span>}
        <span className="wall-saint-words">
          <span className="wall-label">Saint of the day</span>
          <b>{saint.name}</b>
          {saint.bio ? <span className="wall-saint-bio">{saint.bio}</span> : null}
        </span>
        <span className="wall-saint-more" aria-hidden="true">Read</span>
      </button>
      {open ? <SaintSheet liturgy={liturgy} onClose={() => setOpen(false)} /> : null}
    </>
  );
}

/** The saint's whole page over the home board: the picture large and every word of the bio. */
function SaintSheet({ liturgy, onClose }: { liturgy: LiturgyBlock; onClose: () => void }) {
  const saint = liturgy.saint!;
  const close = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    close.current?.focus();
    const timer = window.setTimeout(onClose, SAINT_SHEET_MS);
    const key = (event: KeyboardEvent) => { if (event.key === 'Escape') onClose(); };
    window.addEventListener('keydown', key);
    return () => { window.clearTimeout(timer); window.removeEventListener('keydown', key); };
  }, [onClose]);
  return (
    <div className="wall-saint-sheet" role="dialog" aria-modal="true" aria-label={saint.name} onClick={(event) => { if (event.target === event.currentTarget) onClose(); }}>
      <section className="wall-card wall-saint-page">
        <div className="wall-saint-page-head">
          {saint.image ? <img className="wall-saint-page-pic" src={saint.image} alt="" draggable={false} /> : <span className="wall-saint-page-pic wall-saint-none" aria-hidden="true">✝</span>}
          <div>
            <p className="wall-label">Saint of the day</p>
            <h2>{saint.name}</h2>
            <p className="wall-saint-page-day">{liturgy.feast ?? liturgy.seasonLabel}</p>
          </div>
        </div>
        <p className="wall-saint-page-bio">{saint.bio ?? 'The house has no story for today\u2019s saint yet.'}</p>
        <button ref={close} type="button" className="wall-saint-page-close" onClick={onClose}>Close</button>
      </section>
    </div>
  );
}
