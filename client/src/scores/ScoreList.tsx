import { useState } from 'react';
import type { ScoreGame, ScoreSide } from '../api.ts';
import './scores.css';

/** When a game starts, in the reader's own words: "Tonight 7:00 PM", "Wed 7:00 PM", "Feb 19". */
export function gameWhen(iso: string | null, now = new Date()): string {
  if (!iso) return '';
  const at = new Date(iso);
  if (Number.isNaN(at.getTime())) return '';
  const time = at.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
  const startOf = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const days = Math.round((startOf(at) - startOf(now)) / 86_400_000);
  if (days === 0) return `${at.getHours() >= 17 ? 'Tonight' : 'Today'} ${time}`;
  if (days === 1) return `Tomorrow ${time}`;
  if (days > 1 && days < 7) return `${at.toLocaleDateString('en-US', { weekday: 'short' })} ${time}`;
  return at.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
}

function Logo({ side }: { side: ScoreSide }) {
  const [broken, setBroken] = useState(false);
  return side.logo && !broken
    ? <img className="sc-logo" src={side.logo} alt="" draggable={false} onError={() => setBroken(true)} />
    : <span className="sc-logo sc-logo-letters" aria-hidden="true">{side.abbr}</span>;
}

/** One line under a game: live, final, when it starts, or nothing scheduled — each told in words. */
function status(game: ScoreGame, now: Date): string {
  if (game.status === 'live') return ['Live', game.clock, game.situation].filter(Boolean).join(' · ');
  if (game.status === 'final') return `Final${game.won === true ? ' · Won' : game.won === false ? ' · Lost' : ''}`;
  if (game.status === 'next') return [gameWhen(game.when, now), game.tv?.split('/')[0]].filter(Boolean).join(' · ');
  return 'No game scheduled';
}

/** The family's teams: a game being played first, then results, then the next games. */
export function ScoreList({ games, now = new Date() }: { games: readonly ScoreGame[]; now?: Date }) {
  if (games.length === 0) return <p className="sc-none">No teams are on the wall yet.</p>;
  return (
    <ul className="sc-list">
      {games.map((game) => {
        const played = game.status === 'live' || game.status === 'final';
        return (
          <li key={game.id} className="sc-game" data-status={game.status}>
            <div className="sc-line">
              <Logo side={game.team} />
              <b className="sc-name">{game.team.name}</b>
              {played ? (
                <span className="sc-score" aria-label={`${game.team.score ?? 0} to ${game.opponent.score ?? 0}`}>
                  <b>{game.team.score ?? 0}</b><i aria-hidden="true">–</i><b>{game.opponent.score ?? 0}</b>
                </span>
              ) : game.status === 'next' ? <span className="sc-vs">{game.home ? 'vs' : 'at'}</span> : null}
              {game.status !== 'none' ? <><span className="sc-name sc-opp">{game.opponent.name}</span><Logo side={game.opponent} /></> : null}
            </div>
            <p className="sc-status">
              {game.status === 'live' ? <span className="sc-live-dot" aria-hidden="true" /> : null}
              {status(game, now)}
              {game.team.record && game.status !== 'live' ? <span className="sc-record"> · {game.team.record}</span> : null}
            </p>
          </li>
        );
      })}
    </ul>
  );
}
