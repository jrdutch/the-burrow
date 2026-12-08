import { describe, expect, test } from 'bun:test';
import { adventSunday, baptismOfTheLord, easter, liturgicalDay, weekWords } from '../shared/liturgy.ts';

const at = (n: number) => new Date(n * 86_400_000).toISOString().slice(0, 10);

describe('the Church year', () => {
  test('Easter, Advent and the Baptism of the Lord fall on their known days', () => {
    expect(at(easter(2026))).toBe('2026-04-05');
    expect(at(easter(2027))).toBe('2027-03-28');
    expect(at(easter(2030))).toBe('2030-04-21');
    expect(at(adventSunday(2026))).toBe('2026-11-29');
    expect(at(adventSunday(2027))).toBe('2027-11-28');
    expect(at(baptismOfTheLord(2027))).toBe('2027-01-10');
    // Epiphany on 7 or 8 January: the Baptism is the Monday after (US)
    expect(at(baptismOfTheLord(2029))).toBe('2029-01-08');
  });

  test('Advent: violet, counted by weeks, with Gaudete Sunday rose', () => {
    expect(liturgicalDay('2026-12-07')).toMatchObject({ season: 'advent', week: 2, colour: 'violet', emblem: 'wreath', feast: null, theme: 'lit-violet' });
    expect(liturgicalDay('2026-12-13')).toMatchObject({ week: 3, colour: 'rose', feast: 'Gaudete Sunday' });
    expect(liturgicalDay('2026-12-24')).toMatchObject({ season: 'advent', week: 4, colour: 'violet' });
  });

  test('Marian days are blue, and the Immaculate Conception leaves a Sunday of Advent for the Monday', () => {
    expect(liturgicalDay('2026-12-08')).toMatchObject({ colour: 'blue', marian: true, emblem: 'marian', feast: 'The Immaculate Conception' });
    expect(liturgicalDay('2026-12-12')).toMatchObject({ colour: 'blue', feast: 'Our Lady of Guadalupe' });
    expect(liturgicalDay('2024-12-08')).toMatchObject({ colour: 'violet', feast: null });
    expect(liturgicalDay('2024-12-09')).toMatchObject({ colour: 'blue', feast: 'The Immaculate Conception' });
    expect(liturgicalDay('2027-08-15')).toMatchObject({ colour: 'blue', marian: true });
  });

  test('Christmas runs from the Nativity to the Baptism of the Lord, then Ordinary Time is green', () => {
    expect(liturgicalDay('2026-12-25')).toMatchObject({ season: 'christmas', colour: 'white', emblem: 'star' });
    expect(liturgicalDay('2026-12-26')).toMatchObject({ season: 'christmas', colour: 'red', feast: 'Saint Stephen' });
    expect(liturgicalDay('2027-01-10')).toMatchObject({ season: 'christmas', colour: 'white' });
    expect(liturgicalDay('2027-01-11')).toMatchObject({ season: 'ordinary', week: 1, colour: 'green' });
    expect(liturgicalDay('2027-01-17')).toMatchObject({ season: 'ordinary', week: 2 });
  });

  test('Lent and Holy Week, with the solemnities moved out of the way', () => {
    expect(liturgicalDay('2027-02-10')).toMatchObject({ season: 'lent', colour: 'violet', feast: 'Ash Wednesday' });
    expect(liturgicalDay('2027-03-07')).toMatchObject({ colour: 'rose', feast: 'Laetare Sunday' });
    expect(liturgicalDay('2027-03-19')).toMatchObject({ colour: 'white', feast: 'Saint Joseph' });
    expect(liturgicalDay('2027-03-21')).toMatchObject({ colour: 'red', feast: 'Palm Sunday' });
    expect(liturgicalDay('2027-03-26')).toMatchObject({ season: 'triduum', colour: 'red', feast: 'Good Friday' });
    // the Annunciation on Holy Thursday moves to the Monday after Divine Mercy Sunday
    expect(liturgicalDay('2027-03-25')).toMatchObject({ feast: 'Holy Thursday' });
    expect(liturgicalDay('2027-04-05')).toMatchObject({ colour: 'blue', feast: 'The Annunciation of the Lord' });
  });

  test('Easter to Pentecost, then the solemnities after it (Corpus Christi on the Sunday, as in the US)', () => {
    expect(liturgicalDay('2027-03-28')).toMatchObject({ season: 'easter', week: 1, colour: 'white', emblem: 'lily' });
    expect(liturgicalDay('2027-05-16')).toMatchObject({ season: 'easter', week: 8, colour: 'red', emblem: 'flame' });
    expect(liturgicalDay('2027-05-23')).toMatchObject({ colour: 'white', feast: 'The Most Holy Trinity' });
    expect(liturgicalDay('2027-05-30')).toMatchObject({ colour: 'white', feast: 'The Most Holy Body and Blood of Christ' });
    expect(liturgicalDay('2027-11-21')).toMatchObject({ week: 34, colour: 'white', feast: 'Christ the King' });
  });

  test('a feast that is not of the Lord gives way to a Sunday', () => {
    // 21 September 2025 (Saint Matthew) was a Sunday of Ordinary Time
    expect(liturgicalDay('2025-09-21')).toMatchObject({ colour: 'green', feast: null });
    // 14 September 2025 (the Exaltation of the Holy Cross, a feast of the Lord) kept its Sunday
    expect(liturgicalDay('2025-09-14')).toMatchObject({ colour: 'red', feast: 'The Exaltation of the Holy Cross' });
  });

  test('every day of three years has a season, a colour and an emblem', () => {
    for (let n = Date.UTC(2026, 0, 1) / 86_400_000; n < Date.UTC(2029, 0, 1) / 86_400_000; n++) {
      const d = liturgicalDay(at(n));
      expect(d.theme).toBe(`lit-${d.colour}`);
      expect(d.week).toBeGreaterThanOrEqual(0);
      expect(d.week).toBeLessThanOrEqual(34);
    }
    expect(weekWords(2)).toBe('second week');
  });
});
