/**
 * The season's little picture (shared/liturgy.ts `emblem`): an Advent wreath that lights one more
 * candle each week (the third rose), a star, a cross, a palm, a chalice, a lily, a flame, Our Lady's
 * crowned M, or wheat. Drawn in the house's own tokens; purely presentational.
 */
import type { ReactElement } from 'react';
import type { LiturgyEmblem } from '../api.ts';
import './liturgy.css';

function Flame({ x, y }: { x: number; y: number }) {
  return <path className="lit-flame" d={`M${x} ${y}c4-6 5-11 0-18-5 7-4 12 0 18z`} />;
}

function Wreath({ week }: { week: number }) {
  // the candles lit in order: violet, violet, rose (Gaudete), violet
  const candles = [
    { x: 22, y: 60, h: 34, rose: false, at: 1 },
    { x: 52, y: 52, h: 38, rose: false, at: 2 },
    { x: 86, y: 52, h: 38, rose: true, at: 3 },
    { x: 116, y: 60, h: 34, rose: false, at: 4 },
  ];
  return (
    <>
      <ellipse className="lit-ring" cx="75" cy="92" rx="62" ry="18" />
      <ellipse className="lit-ring-leaf" cx="75" cy="92" rx="62" ry="18" />
      {candles.map((c) => (
        <g key={c.at}>
          <rect className={c.rose ? 'lit-candle is-rose' : 'lit-candle'} x={c.x} y={c.y} width="12" height={c.h} rx="2" />
          {week >= c.at ? <Flame x={c.x + 6} y={c.y - 2} /> : <path className="lit-wick" d={`M${c.x + 6} ${c.y}v-6`} />}
        </g>
      ))}
    </>
  );
}

const SHAPES: Record<Exclude<LiturgyEmblem, 'wreath'>, ReactElement> = {
  star: <path className="lit-fill" d="M75 14l13 34h36l-29 21 11 35-31-21-31 21 11-35-29-21h36z" />,
  cross: <path className="lit-fill" d="M68 12h14v30h26v14H82v52H68V56H42V42h26z" />,
  palm: <path className="lit-line" d="M58 108C70 80 82 50 104 16M76 74c-14-4-24-2-34 6M82 60c-14-6-26-6-36 0M90 46c-12-8-24-10-34-6M84 70c14-2 24 2 32 10M92 54c12-4 24-2 32 6M98 40c10-6 20-6 28-2" />,
  chalice: <><path className="lit-fill" d="M48 20h54c0 26-10 42-27 46-17-4-27-20-27-46zM70 66h10v22H70zM52 96c0-6 10-10 23-10s23 4 23 10z" /><circle className="lit-host" cx="75" cy="14" r="10" /></>,
  lily: <><path className="lit-line" d="M75 110V54" /><path className="lit-fill" d="M75 18c10 14 12 26 0 38-12-12-10-24 0-38zM75 56c-8-14-24-18-34-10 8 10 22 14 34 10zM75 56c8-14 24-18 34-10-8 10-22 14-34 10z" /></>,
  flame: <path className="lit-fill" d="M75 10c22 26 34 46 28 70-4 16-16 26-28 26s-26-10-28-26c-4-20 10-32 16-40 2 12 8 16 12 18-6-18-6-30 0-48z" />,
  marian: <><path className="lit-line lit-thick" d="M40 104V40l35 44 35-44v64" /><path className="lit-fill" d="M52 26l6-12 6 12 10-8-2 14H50l-2-14zM86 26l6-12 6 12 10-8-2 14H84l-2-14z" /><circle className="lit-fill" cx="75" cy="12" r="5" /></>,
  wheat: <><path className="lit-line" d="M75 112V30M75 56l-14-12M75 56l14-12M75 72l-14-12M75 72l14-12M75 88l-14-12M75 88l14-12M75 40l-10-12M75 40l10-12" /></>,
};

export function SeasonEmblem({ emblem, week, colour, className = '' }: { emblem: LiturgyEmblem; week: number; colour: string; className?: string }) {
  return (
    <svg className={`lit-emblem lit-c-${colour} ${className}`} viewBox="0 0 150 118" aria-hidden="true" data-lit-emblem={emblem}>
      {emblem === 'wreath' ? <Wreath week={week} /> : SHAPES[emblem]}
    </svg>
  );
}
