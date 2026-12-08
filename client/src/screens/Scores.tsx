import { useEffect, useState } from 'react';
import { api, type ScoresBlock } from '../api.ts';
import { Masthead } from '../ui.tsx';
import { ScoreList } from '../scores/ScoreList.tsx';

/** The family's teams on a phone: what the wall shows, read again every minute while open. */
export function Scores() {
  const [block, setBlock] = useState<ScoresBlock | null>(null);
  const [problem, setProblem] = useState('');
  useEffect(() => {
    let live = true;
    const read = () => api.scoresToday().then((b) => { if (live) { setBlock(b); setProblem(''); } }, (e: unknown) => { if (live) setProblem(e instanceof Error ? e.message : 'The scores did not answer.'); });
    void read();
    const timer = window.setInterval(() => { void read(); }, 60_000);
    return () => { live = false; window.clearInterval(timer); };
  }, []);
  return (
    <main className="screen">
      <Masthead title="Scores" sub="The family's teams" />
      {problem ? <p className="card" role="status">{problem}</p> : null}
      {block ? <section className="card" aria-label="The family's teams"><ScoreList games={block.games} /></section> : null}
    </main>
  );
}
