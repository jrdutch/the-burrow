import type { PrayerLeaders } from '../api.ts';
import { PersonMark } from '../wall/people/PersonMark.tsx';

const WEEKDAY_WORD = { Mon: 'Monday', Tue: 'Tuesday', Wed: 'Wednesday', Thu: 'Thursday', Fri: 'Friday' } as const;

/**
 * Who leads prayer each weekday (server/modules/liturgy/prayer.ts): drawn at random each week, the same
 * draw wherever it is read. Today's row says "today" in words and wears a heavier rule, not a colour alone.
 */
export function PrayerWeekList({ week }: { week: PrayerLeaders }) {
  return (
    <section className="lit-prayer" aria-label={`Who leads prayer, ${week.label.toLowerCase()}`}>
      <p className="label lit-prayer-head"><span>Who leads prayer</span><em>{week.label}</em></p>
      <ol className="lit-prayer-days">
        {week.days.map((d) => {
          const today = d.day === week.today;
          return (
            <li key={d.day} className={today ? 'is-today' : undefined}>
              <span className="lit-prayer-day">{WEEKDAY_WORD[d.weekday]}</span>
              <PersonMark shape="avatar" id={d.person.id} glyph={d.person.glyph} />
              <b className="lit-prayer-name">{d.person.name}</b>
              {today ? <i className="lit-prayer-today">today</i> : null}
            </li>
          );
        })}
      </ol>
    </section>
  );
}
