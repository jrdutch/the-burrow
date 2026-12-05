/**
 * The chore rules The Burrow needs to DRAW the Home Assistant Chore Tracker's
 * data, ported from `custom_components/chore_tracker/logic.py`
 * (github.com/jrdutch/Chore-Tracker-Card). Pure: no clock, no network, no DB.
 *
 * The Burrow never decides an outcome here. Every change (a tick, an approval,
 * a claim, a reward, a cash out) is a `chore_tracker.*` service call, and Home
 * Assistant's own copy of these rules settles points, dollars and streaks.
 * These functions only answer "what is due today", "is she done", "what can
 * she claim" and "how long is her run" for the screen, the same way the card
 * answers them.
 */

export type ChoreMemberState = {
  completed?: boolean;
  pending?: boolean;
  archived?: boolean;
  completedDate?: string;
};

export type Chore = {
  id: string;
  title: string;
  emoji?: string;
  points?: number;
  dollars?: number;
  recurrence?: 'none' | 'daily' | 'weekdays' | 'weekly' | string;
  recurrenceDays?: number[];
  assignedTo?: string[];
  memberStates?: Record<string, ChoreMemberState>;
  /** Set when the chore is an extra claimed from the pool. */
  _poolRef?: string;
};

export type PoolChore = {
  id: string;
  title: string;
  emoji?: string;
  points?: number;
  dollars?: number;
  claimedBy?: string | null;
  doneDate?: string;
  weekly?: boolean;
};

export type ChoreMember = {
  id: string;
  name: string;
  avatar?: string;
  points?: number;
  dollars?: number;
  perfectDays?: string[];
};

export type ChoreReward = { id: string; label: string; emoji?: string; cost?: number };

export type ChoreHistoryEntry = {
  id: string;
  date: string;
  memberId?: string;
  type?: string;
  label?: string;
  emoji?: string;
  points?: number;
  dollars?: number;
};

export type ChoreSettings = { require_approval?: boolean; streak_days?: number; streak_bonus?: number };

export type ChoreData = {
  members: ChoreMember[];
  chores: Chore[];
  pool: PoolChore[];
  rewards: ChoreReward[];
  settings: ChoreSettings;
  history: ChoreHistoryEntry[];
};

/** One chore on one person's list today. */
export type ChoreItem = {
  id: string;
  title: string;
  emoji: string;
  points: number;
  dollars: number;
  done: boolean;
  pending: boolean;
  extra: boolean;
};

export type PoolItem = { id: string; title: string; emoji: string; points: number; dollars: number; choose: boolean };

/** Anything to a finite number; garbage is 0 (logic.py `num`). */
export function num(value: unknown): number {
  const n = typeof value === 'number' ? value : typeof value === 'string' ? Number(value) : NaN;
  return Number.isFinite(n) ? n : 0;
}

/** Cents, without float drift (logic.py `round2`). */
export function round2(value: unknown): number {
  return Math.round(num(value) * 100) / 100;
}

/** 0 = Sunday .. 6 = Saturday for a `YYYY-MM-DD` key, as JavaScript's getDay() and logic.py count. */
export function dowOf(key: string): number {
  return new Date(`${key}T12:00:00Z`).getUTCDay();
}

function keyMinus(key: string, days: number): string {
  const d = new Date(`${key}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() - days);
  return d.toISOString().slice(0, 10);
}

/** Daily and one-time chores are always due; weekdays is Mon-Fri; weekly is its picked days (none picked = every day). */
export function dueOn(chore: Chore, dow: number): boolean {
  const r = chore.recurrence || 'none';
  if (r === 'weekdays') return dow >= 1 && dow <= 5;
  if (r === 'weekly') {
    const days = chore.recurrenceDays ?? [];
    return days.length === 0 || days.includes(dow);
  }
  return true;
}

function stateOf(chore: Chore, memberId: string): ChoreMemberState {
  return chore.memberStates?.[memberId] ?? {};
}

function assignedLive(data: ChoreData, memberId: string): Chore[] {
  return data.chores.filter((c) => (c.assignedTo ?? []).includes(memberId) && !stateOf(c, memberId).archived);
}

function emojiOf(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

/** Her chores today, in the card's order, with done and waiting-for-approval resolved. */
export function memberToday(data: ChoreData, memberId: string, dow: number): ChoreItem[] {
  const approval = Boolean(data.settings.require_approval);
  return assignedLive(data, memberId)
    .filter((c) => dueOn(c, dow))
    .map((c) => {
      const s = stateOf(c, memberId);
      const done = Boolean(s.completed);
      return {
        id: c.id,
        title: String(c.title ?? ''),
        emoji: emojiOf(c.emoji),
        points: num(c.points),
        dollars: round2(c.dollars),
        done,
        pending: approval && Boolean(s.pending) && !done,
        extra: Boolean(c._poolRef),
      };
    });
}

/** Every chore on her list today is done (extras included), the pool's claim rule. */
export function allDone(items: readonly ChoreItem[]): boolean {
  return items.length > 0 && items.every((i) => i.done);
}

/** Her assigned chores (extras left out) are all done, the streak rule. */
export function mainDone(items: readonly ChoreItem[]): boolean {
  const main = items.filter((i) => !i.extra);
  return main.length > 0 && main.every((i) => i.done);
}

/** The Saturday that opens the chore week holding `key` (once-a-week extras come back Saturday morning). */
export function weekStart(key: string): string {
  return keyMinus(key, (dowOf(key) + 1) % 7);
}

/** Extras anyone may claim today: unclaimed, and a once-a-week one not already done this chore week. */
export function poolOpen(data: ChoreData, today: string): PoolItem[] {
  return data.pool
    .filter((p) => !p.claimedBy)
    .filter((p) => !(p.weekly && p.doneDate && weekStart(p.doneDate) === weekStart(today)))
    .map((p) => {
      const points = num(p.points), dollars = round2(p.dollars);
      return { id: p.id, title: String(p.title ?? ''), emoji: emojiOf(p.emoji), points, dollars, choose: points > 0 && dollars > 0 };
    });
}

/**
 * Her run of perfect chore days ending today (logic.py `streak_run`): days with
 * nothing scheduled are skipped, and today never breaks a run before it ends.
 */
export function streakLength(data: ChoreData, member: ChoreMember, today: string): number {
  const perfect = new Set(member.perfectDays ?? []);
  const scheduled = assignedLive(data, member.id).filter((c) => !c._poolRef);
  if (scheduled.length === 0) return 0;
  let length = 0;
  for (let offset = 0; offset < 120; offset++) {
    const key = keyMinus(today, offset);
    const dow = dowOf(key);
    if (!scheduled.some((c) => dueOn(c, dow))) continue;
    if (perfect.has(key)) { length++; continue; }
    if (offset === 0) continue;
    break;
  }
  return length;
}

/** Normalize whatever the sensor's attributes hold into the shape above; anything missing becomes empty. */
export function choreDataFrom(attributes: unknown): ChoreData {
  const a = (attributes && typeof attributes === 'object' ? attributes : {}) as Record<string, unknown>;
  const list = <T>(v: unknown): T[] => (Array.isArray(v) ? (v as T[]).filter((x) => x && typeof x === 'object') : []);
  const settings = (a.settings && typeof a.settings === 'object' ? a.settings : {}) as ChoreSettings;
  return {
    members: list<ChoreMember>(a.members).filter((m) => typeof m.id === 'string'),
    chores: list<Chore>(a.chores).filter((c) => typeof c.id === 'string'),
    pool: list<PoolChore>(a.pool).filter((p) => typeof p.id === 'string'),
    rewards: list<ChoreReward>(a.rewards).filter((r) => typeof r.id === 'string'),
    settings: {
      require_approval: Boolean(settings.require_approval),
      streak_days: num(settings.streak_days) || 7,
      streak_bonus: num(settings.streak_bonus),
    },
    history: list<ChoreHistoryEntry>(a.history),
  };
}
