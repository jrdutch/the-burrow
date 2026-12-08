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

export function SaintCard({ liturgy }: { liturgy: LiturgyBlock }) {
  const saint = liturgy.saint;
  if (!saint) return null;
  return (
    <section className="wall-card wall-saint" data-wall-card="saint" aria-label="Saint of the day">
      {saint.image ? <img className="wall-saint-pic" src={saint.image} alt="" draggable={false} /> : <span className="wall-saint-pic wall-saint-none" aria-hidden="true">✝</span>}
      <div className="wall-saint-words">
        <h2 className="wall-label">Saint of the day</h2>
        <b>{saint.name}</b>
        {saint.bio ? <p>{saint.bio}</p> : null}
      </div>
    </section>
  );
}
