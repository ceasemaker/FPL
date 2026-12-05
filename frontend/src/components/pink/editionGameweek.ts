// Which gameweek this edition of the paper is about. One rule, shared by the
// edition line in the shell and the Home banner so they never disagree:
// while a gameweek is being played, it is that one; once it has finished,
// it is the next one.
//
// /api/landing/ always names the NEXT deadline. The gameweek being played
// (or last played) is the one whose deadline is the latest that has passed.
// It counts as live while it has an unfinished match today, or any match
// under way.

export interface Deadline { gameweek: number; time: string }
export interface GameweekFixture { kickoff_time: string | null; started: boolean; finished: boolean }

const sameDay = (a: Date, b: Date) => a.toDateString() === b.toDateString();

// The gameweek being played or last played, or null without a deadline.
export function playedGameweek(deadline: Deadline | null, now: number): number | null {
  if (!deadline) return null;
  const at = Date.parse(deadline.time);
  const passed = Number.isFinite(at) && at <= now;
  return passed ? deadline.gameweek : deadline.gameweek - 1;
}

// The next gameweek to be played, or null without a deadline.
export function nextGameweek(deadline: Deadline | null, now: number): number | null {
  const played = playedGameweek(deadline, now);
  return played === null ? null : played + 1;
}

// Is the played gameweek live, given its fixtures?
export function isLive(fixtures: GameweekFixture[], now: number): boolean {
  const today = new Date(now);
  return fixtures.some((f) =>
    (f.started && !f.finished) ||
    (!f.finished && f.kickoff_time !== null && sameDay(new Date(f.kickoff_time), today)));
}

// The edition's gameweek. `fixtures` are the played gameweek's fixtures:
// pass undefined while they load (the answer is then unknown, so null), and
// null if they failed (then it can't be live, as on the Home banner).
export function editionGameweek(
  deadline: Deadline | null,
  fixtures: GameweekFixture[] | null | undefined,
  now: number,
): { gameweek: number; live: boolean } | null {
  const played = playedGameweek(deadline, now);
  if (played === null) return null;
  if (played < 1) return { gameweek: played + 1, live: false };
  if (fixtures === undefined) return null;
  const live = fixtures !== null && isLive(fixtures, now);
  return live ? { gameweek: played, live } : { gameweek: played + 1, live };
}
