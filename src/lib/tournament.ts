/**
 * Tournament group rules (Gabriel's spec).
 *
 * - Minimum 6 teams to run a tournament.
 * - 6–10 teams  -> 2 zones.
 * - >10 teams   -> 3 zones.
 * - CUARTOS always runs 3 zones: its quarterfinal bracket needs three
 *   champions, three runners-up, the best third and the repechaje winner, so
 *   9 teams (3/3/3) are enough to fill it and up to 15 still fit (zones of
 *   five). More teams only make the group phase longer: the bracket is the
 *   same rule at 9 and at 15.
 * - Sizes are BALANCED (max difference 1): 11 teams / 3 zones -> 4/4/3,
 *   13 -> 5/4/4, 14 -> 5/5/4, 15 -> 5/5/5. When the split is uneven, randomly
 *   chosen zone(s) carry the extra team(s).
 */

export const MIN_TEAMS = 6;
export const MAX_TEAMS_TWO_GROUPS = 10;

export type GroupId = "A" | "B" | "C";

/** Bracket formats that change how the zones are carved (see groupCountFor). */
export type ZoneFormat = "STANDARD" | "REPECHAJE" | "CUARTOS";

export interface TeamGroup {
  group: GroupId;
  teams: string[];
}

/**
 * Zones a team count needs under a given bracket format.
 *
 * CUARTOS always runs three zones: its bracket consumes the three champions,
 * the three runners-up, the best third and the repechaje winner, so nine teams
 * (3/3/3) are the minimum that can feed a quarterfinal. Every other format
 * keeps the historical split: 6–10 teams -> 2 zones, more -> 3.
 */
export function groupCountFor(
  teamCount: number,
  bracketFormat: ZoneFormat = "STANDARD",
): 2 | 3 {
  if (!Number.isInteger(teamCount) || teamCount < MIN_TEAMS) {
    throw new Error(
      `Tournament requires at least ${MIN_TEAMS} teams, got ${teamCount}.`,
    );
  }
  if (bracketFormat === "CUARTOS") return 3;
  return teamCount <= MAX_TEAMS_TWO_GROUPS ? 2 : 3;
}

/**
 * Splits team names into zones. Teams keep their input order (a later
 * registration "draw" step may shuffle). Sizes differ by at most one team;
 * which zone(s) get the extra is random. Inject `rng` for tests.
 */
export function distributeTeams(
  teamNames: readonly string[],
  rng: () => number = Math.random,
  bracketFormat: ZoneFormat = "STANDARD",
): TeamGroup[] {
  const count = teamNames.length;
  const groupCount = groupCountFor(count, bracketFormat);
  const groupIds: GroupId[] =
    groupCount === 2 ? ["A", "B"] : ["A", "B", "C"];

  const baseSize = Math.floor(count / groupCount);
  const remainder = count % groupCount;

  // Balanced sizes; randomly pick which groups carry the extras.
  const indices = groupIds.map((_, i) => i);
  for (let i = indices.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [indices[i], indices[j]] = [indices[j], indices[i]];
  }
  const extraGroups = new Set(indices.slice(0, remainder));

  const groups: TeamGroup[] = groupIds.map((group) => ({
    group,
    teams: [],
  }));

  let cursor = 0;
  for (const [index, group] of groups.entries()) {
    const size = baseSize + (extraGroups.has(index) ? 1 : 0);
    group.teams = teamNames.slice(cursor, cursor + size);
    cursor += size;
  }

  return groups;
}

/**
 * Round-robin pairings for one group (circle method): every team plays every
 * other team exactly once. Deterministic; returns n*(n-1)/2 pairs ordered in
 * the canonical "fixed wheel" sequence. Used to generate the group fixture of
 * a newly created etapa (single court, slots assigned later).
 */
export function roundRobinPairs(
  teamIds: readonly string[],
): Array<[string, string]> {
  const n = teamIds.length;
  if (n < 2) return [];
  // Odd counts add a "bye" so the circle has an even number of seats: with
  // n teams the rounds are n (odd) or n-1 (even), each team playing once
  // per round except the bye. Total pairs stay n*(n-1)/2.
  const arr = n % 2 === 1 ? [...teamIds, null] : [...teamIds];
  const full = arr.length;
  const [fixed, ...rest] = arr;
  const pairs: Array<[string, string]> = [];
  let rot = [...rest];
  for (let round = 0; round < full - 1; round++) {
    const lineup = [fixed, ...rot];
    for (let i = 0; i < Math.floor(full / 2); i++) {
      const a = lineup[i];
      const b = lineup[full - 1 - i];
      if (a === null || b === null) continue;
      if (a !== b) pairs.push([a, b]);
    }
    rot = [rot[rot.length - 1], ...rot.slice(0, rot.length - 1)];
  }
  return pairs;
}

export interface GroupPairing {
  group: GroupId;
  teamAId: string;
  teamBId: string;
}

/**
 * Interleaves the zones' round-robin fixtures one match at a time
 * (A, B, C, A, B, C, …) and assigns the fixture order of a single court.
 *
 * Playing a whole zone back-to-back would make teams play consecutive
 * matches; rotating zones lets each team rest while the other zones play.
 * Zones that run out of pairs are skipped and the rotation continues until
 * every pair is placed. Each zone's internal round-robin order is preserved.
 */
export function interleaveGroupPairs(
  groups: ReadonlyArray<{ group: GroupId; teamIds: readonly string[] }>,
): GroupPairing[] {
  const queues = groups.map((g) => ({
    group: g.group,
    pairs: roundRobinPairs(g.teamIds),
  }));
  const placed: GroupPairing[] = [];
  let progressed = true;
  while (progressed) {
    progressed = false;
    for (const queue of queues) {
      const next = queue.pairs.shift();
      if (next) {
        placed.push({
          group: queue.group,
          teamAId: next[0],
          teamBId: next[1],
        });
        progressed = true;
      }
    }
  }
  return placed;
}
