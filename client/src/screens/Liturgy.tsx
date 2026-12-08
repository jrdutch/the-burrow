import { useEffect, useState } from 'react';
import { api, type LiturgyToday } from '../api.ts';
import { Masthead } from '../ui.tsx';
import { SeasonEmblem } from '../liturgy/Emblem.tsx';
import { PrayerWeekList } from '../liturgy/PrayerWeek.tsx';

const COLOUR_WORD: Record<LiturgyToday['colour'], string> = {
  violet: 'Violet', rose: 'Rose', white: 'White and gold', red: 'Red', green: 'Green', blue: 'Blue, for Our Lady',
};

function dayWords(day: string): string {
  const [y, m, d] = day.split('-').map(Number) as [number, number, number];
  return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', timeZone: 'UTC' });
}

/** The Church year on a phone: today's season and feast, the saint, and the feasts coming up. */
export function Liturgy() {
  const [today, setToday] = useState<LiturgyToday | null>(null);
  const [problem, setProblem] = useState('');
  useEffect(() => {
    let live = true;
    api.liturgyToday().then((t) => { if (live) setToday(t); }, (e: unknown) => { if (live) setProblem(e instanceof Error ? e.message : 'The Church year did not answer.'); });
    return () => { live = false; };
  }, []);
  return (
    <main className="screen lit-page">
      <Masthead title="The Church Year" sub={today ? `${today.seasonLabel}${today.week > 0 && today.season !== 'christmas' && today.season !== 'triduum' ? ` · ${today.weekWords}` : ''}` : undefined} />
      {problem ? <p className="card" role="status">{problem}</p> : null}
      {today ? (
        <>
          <section className="card lit-today" aria-label="Today">
            <SeasonEmblem emblem={today.emblem} week={today.week} colour={today.colour} />
            <div>
              <h2>{today.feast ?? today.seasonLabel}</h2>
              <p><span className={`lit-swatch is-${today.colour}`} aria-hidden="true" />{COLOUR_WORD[today.colour]}</p>
            </div>
          </section>
          {today.saint ? (
            <section className="card lit-saint" aria-label="Saint of the day">
              {today.image ? <img src={today.image} alt="" /> : null}
              <div>
                <h3>{today.saint.name}</h3>
                {today.saint.bio ? <p>{today.saint.bio}</p> : null}
                {today.saint.link ? <a href={today.saint.link} target="_blank" rel="noreferrer">Read more</a> : null}
              </div>
            </section>
          ) : null}
          {today.prayer ? <section className="card"><PrayerWeekList week={today.prayer} /></section> : null}
          <section className="card" aria-label="Coming up">
            <h2 className="cap">Coming up</h2>
            {today.ahead.length ? (
              <ul className="lit-ahead">
                {today.ahead.map((f) => (
                  <li key={f.day}><time dateTime={f.day}>{dayWords(f.day)}</time><span><span className={`lit-swatch is-${f.colour}`} aria-hidden="true" />{f.feast}</span></li>
                ))}
              </ul>
            ) : <p>No feasts in the next three weeks.</p>}
          </section>
        </>
      ) : null}
    </main>
  );
}
