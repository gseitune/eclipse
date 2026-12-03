import assert from "node:assert/strict";
import { describe, it } from "node:test";

import type { Zone } from "../generated/prisma/client";
import type { BestThirdStats, StandingRow } from "./standings";
import { buildBrackets, buildCuartosBrackets, isGroupPhaseComplete, selectBestSecond, selectBestThird, unresolvedSeedRows } from "./brackets";

const A: Zone = "A";
const B: Zone = "B";
const C: Zone = "C";

function row(teamId: string, zone: Zone, won: number, setDiff = 0, unresolvedTie = false, maleName: string | null = null, femaleName: string | null = null): StandingRow {
  return {
    teamId,
    teamName: teamId.toUpperCase(),
    zone,
    played: won,
    won,
    lost: 0,
    setDiff,
    pointDiff: 0,
    pointsFor: 0,
    maleName,
    femaleName,
    unresolvedTie,
  };
}

describe("isGroupPhaseComplete", () => {
  it("is complete only when every group match has a result", () => {
    assert.equal(isGroupPhaseComplete(20, 19), false);
    assert.equal(isGroupPhaseComplete(20, 20), true);
  });
});

describe("selectBestSecond", () => {
  it("picks the strongest runner-up by wins then setDiff (direct)", () => {
    const standings = {
      A: [row("a1", A, 4), row("a2", A, 3, 2)],
      B: [row("b1", B, 4), row("b2", B, 3, 4)],
      C: [row("c1", C, 4), row("c2", C, 3, 2)],
    };
    const selection = selectBestSecond(standings);
    assert.deepEqual(selection, { kind: "direct", teamId: "b2" });
  });

  it("generates a DESEMPATE match when exactly two seconds tie", () => {
    const standings = {
      A: [row("a1", A, 4), row("a2", A, 2, 2)],
      B: [row("b1", B, 4), row("b2", B, 2, 2)],
      C: [row("c1", C, 4), row("c2", C, 2, 0)],
    };
    const selection = selectBestSecond(standings);
    assert.deepEqual(selection, { kind: "playoff", teamAId: "a2", teamBId: "b2" });
  });

  it("detects and reports 3+ seconds tied for the spot (blocked edge)", () => {
    const standings = {
      A: [row("a1", A, 4), row("a2", A, 2, 2)],
      B: [row("b1", B, 4), row("b2", B, 2, 2)],
      C: [row("c1", C, 4), row("c2", C, 2, 2)],
    };
    const selection = selectBestSecond(standings);
    assert.deepEqual(selection, {
      kind: "blocked",
      teamIds: ["a2", "b2", "c2"],
    });
  });
});

describe("buildBrackets - 2 zones", () => {
  it("yields A1 vs B2 and B1 vs A2", () => {
    const standings = {
      A: [row("a1", A, 4), row("a2", A, 3)],
      B: [row("b1", B, 4), row("b2", B, 3)],
    };
    const { pairings, missing } = buildBrackets(standings);
    assert.deepEqual(missing, []);
    assert.deepEqual(pairings, [
      { stage: "SEMIFINAL_1", teamAId: "a1", teamBId: "b2" },
      { stage: "SEMIFINAL_2", teamAId: "b1", teamBId: "a2" },
    ]);
  });

  it("reports missing slots when a zone lacks a runner-up", () => {
    const standings = {
      A: [row("a1", A, 4)],
      B: [row("b1", B, 4), row("b2", B, 3)],
    };
    const { pairings, missing } = buildBrackets(standings);
    assert.deepEqual(pairings, []);
    assert.deepEqual(missing, ["A2"]);
  });
});

describe("buildBrackets - 3 zones", () => {
  it("yields A1 vs best second and B1 vs C1", () => {
    const standings = {
      A: [row("a1", A, 3), row("a2", A, 2, 3)],
      B: [row("b1", B, 3), row("b2", B, 2, 1)],
      C: [row("c1", C, 3), row("c2", C, 2, 0)],
    };
    const { pairings, missing } = buildBrackets(standings);
    assert.deepEqual(missing, []);
    assert.deepEqual(pairings, [
      { stage: "SEMIFINAL_1", teamAId: "a1", teamBId: "a2" },
      { stage: "SEMIFINAL_2", teamAId: "b1", teamBId: "c1" },
    ]);
  });

  it("does NOT build while the best second is tied (desempate pending)", () => {
    const standings = {
      A: [row("a1", A, 3), row("a2", A, 2, 2)],
      B: [row("b1", B, 3), row("b2", B, 2, 2)],
      C: [row("c1", C, 3), row("c2", C, 2, 0)],
    };
    const { pairings, missing } = buildBrackets(standings);
    assert.deepEqual(pairings, [], "brackets wait for the desempate result");
    assert.deepEqual(missing, ["Best second (desempate)"]);
  });

  it("builds once the desempate winner resolves the second spot", () => {
    const standings = {
      A: [row("a1", A, 3), row("a2", A, 2, 2)],
      B: [row("b1", B, 3), row("b2", B, 2, 2)],
      C: [row("c1", C, 3), row("c2", C, 2, 0)],
    };
    const { pairings, missing } = buildBrackets(standings, {
      resolvedSecondId: "a2",
    });
    assert.deepEqual(missing, []);
    assert.deepEqual(pairings, [
      { stage: "SEMIFINAL_1", teamAId: "a1", teamBId: "a2" },
      { stage: "SEMIFINAL_2", teamAId: "b1", teamBId: "c1" },
    ]);
  });

  it("reports the 3+ blocked edge without breaking the flow", () => {
    const standings = {
      A: [row("a1", A, 3), row("a2", A, 2, 2)],
      B: [row("b1", B, 3), row("b2", B, 2, 2)],
      C: [row("c1", C, 3), row("c2", C, 2, 2)],
    };
    const { pairings, missing } = buildBrackets(standings);
    assert.deepEqual(pairings, []);
    assert.deepEqual(missing, ["Best second (3+ tied)"]);
  });
});

describe("buildBrackets - REPECHAJE format (2 zones)", () => {
  it("yields REPECHAJE_1 = A2 vs B3 and REPECHAJE_2 = B2 vs A3", () => {
    const standings = {
      A: [row("a1", A, 4), row("a2", A, 3), row("a3", A, 2)],
      B: [row("b1", B, 4), row("b2", B, 3), row("b3", B, 2)],
    };
    const { pairings, missing } = buildBrackets(standings, { format: "REPECHAJE" });
    assert.deepEqual(missing, []);
    assert.deepEqual(pairings, [
      { stage: "REPECHAJE_1", teamAId: "a2", teamBId: "b3" },
      { stage: "REPECHAJE_2", teamAId: "b2", teamBId: "a3" },
    ]);
  });

  it("reports missing slots when a zone lacks a 2nd or 3rd place", () => {
    const standings = {
      A: [row("a1", A, 4), row("a2", A, 3)],
      B: [row("b1", B, 4), row("b2", B, 3), row("b3", B, 2)],
    };
    const { pairings, missing } = buildBrackets(standings, { format: "REPECHAJE" });
    assert.deepEqual(pairings, []);
    assert.deepEqual(missing, ["A3"]);
  });
});

describe("buildCuartosBrackets", () => {
  it("11 teams (4/4/3): seeding 1v8/2v7/3v6/4v5 — A1 waits for RE1 in QF1, best 3rd vs B1 in QF2", () => {
    const standings = {
      A: [row("a1", A, 5, 8), row("a2", A, 4, 5), row("a3", A, 3, 2), row("a4", A, 0, -5)],
      B: [row("b1", B, 5, 7), row("b2", B, 4, 3), row("b3", B, 2, 1), row("b4", B, 0, -6)],
      C: [row("c1", C, 5, 6), row("c2", C, 3, 2), row("c3", C, 1, -1)],
    };
    // Andi's real numbers: A3 33+/42-, B3 25+/42-, C3 23+/43- -> A3 direct.
    standings.A[2].bestThirdStats = { won: 0, pointsFor: 33, pointsAgainst: 42, needsScores: false };
    standings.B[2].bestThirdStats = { won: 0, pointsFor: 25, pointsAgainst: 42, needsScores: false };
    standings.C[2].bestThirdStats = { won: 0, pointsFor: 23, pointsAgainst: 43, needsScores: false };
    const { pairings, missing } = buildCuartosBrackets(standings);
    assert.deepEqual(missing, []);
    assert.deepEqual(pairings, [
      { stage: "REPECHAJE_1", teamAId: "b3", teamBId: "c3" },
      { stage: "CUARTOS_1", teamAId: "a1", teamBId: null },
      { stage: "CUARTOS_2", teamAId: "b1", teamBId: "a3" },
      { stage: "CUARTOS_3", teamAId: "c1", teamBId: "c2" },
      { stage: "CUARTOS_4", teamAId: "a2", teamBId: "b2" },
    ]);
  });

  it("two undefeated zone champions land on opposite halves (regression)", () => {
    // 12 teams, 4/4/4. A1 and C1 both finished 4-0; they are the top two by
    // merit and must not meet before the final.
    const standings = {
      A: [row("a1", A, 4, 6), row("a2", A, 3, 2), row("a3", A, 1, -2), row("a4", A, 0, -6)],
      B: [row("b1", B, 2, 1), row("b2", B, 1, 0), row("b3", B, 1, -1), row("b4", B, 0, -2)],
      C: [row("c1", C, 4, 5), row("c2", C, 3, 3), row("c3", C, 2, 1), row("c4", C, 1, -3)],
    };
    standings.A[2].bestThirdStats = { won: 0, pointsFor: 30, pointsAgainst: 40, needsScores: false };
    standings.B[2].bestThirdStats = { won: 0, pointsFor: 25, pointsAgainst: 40, needsScores: false };
    standings.C[2].bestThirdStats = { won: 1, pointsFor: 40, pointsAgainst: 30, needsScores: false };
    const { pairings, missing } = buildCuartosBrackets(standings);
    assert.deepEqual(missing, []);
    assert.deepEqual(pairings, [
      { stage: "REPECHAJE_1", teamAId: "a3", teamBId: "b3" },
      { stage: "CUARTOS_1", teamAId: "a1", teamBId: null },
      { stage: "CUARTOS_2", teamAId: "c1", teamBId: "b2" },
      { stage: "CUARTOS_3", teamAId: "c2", teamBId: "c3" },
      { stage: "CUARTOS_4", teamAId: "a2", teamBId: "b1" },
    ]);
    const qfOf = (teamId: string) =>
      pairings.find(
        (p) =>
          p.stage.startsWith("CUARTOS_") &&
          (p.teamAId === teamId || p.teamBId === teamId),
      )!.stage;
    // SF1 <- QF1 + QF4 ; SF2 <- QF2 + QF3.
    const half = (stage: string) =>
      stage === "CUARTOS_1" || stage === "CUARTOS_4" ? "top" : "bottom";
    assert.notEqual(
      half(qfOf("a1")),
      half(qfOf("c1")),
      "the two 4-0 champions cannot meet before the final",
    );
  });

  it("best 3rd is seeded by merit, not fixed to the 2v7 quarter", () => {
    const standings = {
      A: [row("a1", A, 5, 8), row("a2", A, 4, 5), row("a3", A, 4, 3), row("a4", A, 0, -5)],
      B: [row("b1", B, 5, 7), row("b2", B, 4, 3), row("b3", B, 2, 1), row("b4", B, 0, -6)],
      C: [row("c1", C, 5, 6), row("c2", C, 3, 2), row("c3", C, 2, -1)],
    };
    standings.A[2].bestThirdStats = { won: 1, pointsFor: 42, pointsAgainst: 33, needsScores: false };
    standings.B[2].bestThirdStats = { won: 0, pointsFor: 25, pointsAgainst: 42, needsScores: false };
    standings.C[2].bestThirdStats = { won: 0, pointsFor: 23, pointsAgainst: 43, needsScores: false };
    const { pairings, missing } = buildCuartosBrackets(standings);
    assert.deepEqual(missing, []);
    assert.deepEqual(pairings, [
      { stage: "REPECHAJE_1", teamAId: "b3", teamBId: "c3" },
      { stage: "CUARTOS_1", teamAId: "a1", teamBId: null },
      { stage: "CUARTOS_2", teamAId: "b1", teamBId: "c2" },
      { stage: "CUARTOS_3", teamAId: "c1", teamBId: "a3" },
      { stage: "CUARTOS_4", teamAId: "a2", teamBId: "b2" },
    ]);
    const qf2 = pairings.find((p) => p.stage === "CUARTOS_2");
    assert.ok(qf2 && qf2.teamBId === "c2", "seed 7 is the weakest qualifier by merit");
    const qf3 = pairings.find((p) => p.stage === "CUARTOS_3");
    assert.ok(qf3 && qf3.teamBId === "a3", "the best 3rd is seed 6 by merit");
  });

  it("reports best_third_tie when two thirds tie to the end of the points chain", () => {
    const standings = {
      A: [row("a1", A, 5, 8), row("a2", A, 4, 5), row("a3", A, 3, 2), row("a4", A, 0, -5)],
      B: [row("b1", B, 5, 7), row("b2", B, 4, 5), row("b3", B, 3, 2), row("b4", B, 0, -6)],
      C: [row("c1", C, 5, 6), row("c2", C, 3, 1), row("c3", C, 2, -1)],
    };
    standings.A[2].bestThirdStats = { won: 0, pointsFor: 38, pointsAgainst: 42, needsScores: false };
    standings.B[2].bestThirdStats = { won: 0, pointsFor: 38, pointsAgainst: 42, needsScores: false };
    standings.C[2].bestThirdStats = { won: 0, pointsFor: 40, pointsAgainst: 45, needsScores: false };
    const { pairings, missing } = buildCuartosBrackets(standings);
    assert.deepEqual(pairings, []);
    assert.deepEqual(missing, ["Best third (tied)"]);
  });

  it("reports missing when fewer than 3 zones", () => {
    const standings = {
      A: [row("a1", A, 4), row("a2", A, 3)],
      B: [row("b1", B, 4), row("b2", B, 3)],
    };
    const { pairings, missing } = buildCuartosBrackets(standings);
    assert.deepEqual(missing, [`CUARTOS needs 3 zones, got 2`]);
  });

  it("9 teams (3/3/3): the repechaje plays the two thirds that do not advance", () => {
    const standings = {
      A: [row("a1", A, 2, 4), row("a2", A, 1, 1), row("a3", A, 0, -5)],
      B: [row("b1", B, 2, 3), row("b2", B, 1, 0), row("b3", B, 0, -3)],
      C: [row("c1", C, 2, 2), row("c2", C, 1, -1), row("c3", C, 0, -4)],
    };
    standings.A[2].bestThirdStats = { won: 0, pointsFor: 40, pointsAgainst: 44, needsScores: false };
    standings.B[2].bestThirdStats = { won: 0, pointsFor: 38, pointsAgainst: 44, needsScores: false };
    standings.C[2].bestThirdStats = { won: 0, pointsFor: 36, pointsAgainst: 44, needsScores: false };
    const { pairings, missing } = buildCuartosBrackets(standings);
    assert.deepEqual(missing, []);
    assert.deepEqual(pairings, [
      { stage: "REPECHAJE_1", teamAId: "b3", teamBId: "c3" },
      { stage: "CUARTOS_1", teamAId: "a1", teamBId: null },
      { stage: "CUARTOS_2", teamAId: "b1", teamBId: "a3" },
      { stage: "CUARTOS_3", teamAId: "c1", teamBId: "c2" },
      { stage: "CUARTOS_4", teamAId: "a2", teamBId: "b2" },
    ]);
  });

  it("reports missing below 9 teams even with three zones", () => {
    const standings = {
      A: [row("a1", A, 2), row("a2", A, 1), row("a3", A, 0)],
      B: [row("b1", B, 2), row("b2", B, 1), row("b3", B, 0)],
      C: [row("c1", C, 2), row("c2", C, 1)],
    };
    const { pairings, missing } = buildCuartosBrackets(standings);
    assert.deepEqual(pairings, []);
    assert.deepEqual(missing, ["CUARTOS needs 9-15 teams, got 8"]);
  });
});

describe("selectBestThird (Andi's rule: restricted to the zone top 2, points)", () => {
  function thirdStandings(stats: Record<"a3" | "b3" | "c3", BestThirdStats>) {
    const standings = {
      A: [row("a1", A, 4), row("a2", A, 3), row("a3", A, 1)],
      B: [row("b1", B, 4), row("b2", B, 3), row("b3", B, 1)],
      C: [row("c1", C, 4), row("c2", C, 3), row("c3", C, 0)],
    };
    standings.A[2].bestThirdStats = stats.a3;
    standings.B[2].bestThirdStats = stats.b3;
    standings.C[2].bestThirdStats = stats.c3;
    return standings;
  }

  it("picks the best third by point difference vs the zone top 2 (real example)", () => {
    const standings = thirdStandings({
      a3: { won: 0, pointsFor: 33, pointsAgainst: 42, needsScores: false },
      b3: { won: 0, pointsFor: 25, pointsAgainst: 42, needsScores: false },
      c3: { won: 0, pointsFor: 23, pointsAgainst: 43, needsScores: false },
    });
    const selection = selectBestThird(standings);
    assert.deepEqual(selection, { kind: "direct", teamId: "a3" });
  });

  it("prefers wins over point difference", () => {
    const standings = thirdStandings({
      a3: { won: 1, pointsFor: 25, pointsAgainst: 42, needsScores: false },
      b3: { won: 0, pointsFor: 33, pointsAgainst: 42, needsScores: false },
      c3: { won: 0, pointsFor: 23, pointsAgainst: 43, needsScores: false },
    });
    const selection = selectBestThird(standings);
    assert.deepEqual(selection, { kind: "direct", teamId: "a3" });
  });

  it("breaks a point-difference tie with points for", () => {
    const standings = thirdStandings({
      a3: { won: 0, pointsFor: 40, pointsAgainst: 42, needsScores: false },
      b3: { won: 0, pointsFor: 39, pointsAgainst: 41, needsScores: false },
      c3: { won: 0, pointsFor: 23, pointsAgainst: 43, needsScores: false },
    });
    const selection = selectBestThird(standings);
    assert.deepEqual(selection, { kind: "direct", teamId: "a3" });
  });

  it("reports best_third_tie when thirds tie to the end of the points chain", () => {
    const standings = thirdStandings({
      a3: { won: 0, pointsFor: 38, pointsAgainst: 42, needsScores: false },
      b3: { won: 0, pointsFor: 38, pointsAgainst: 42, needsScores: false },
      c3: { won: 0, pointsFor: 40, pointsAgainst: 45, needsScores: false },
    });
    const selection = selectBestThird(standings);
    assert.deepEqual(selection, {
      kind: "blocked",
      reason: "best_third_tie",
      teamIds: ["a3", "b3"],
    });
  });

  it("reports best_third_needs_scores when a vs-top-2 match lacks a score", () => {
    const standings = thirdStandings({
      a3: { won: 0, pointsFor: 33, pointsAgainst: 42, needsScores: false },
      b3: { won: 0, pointsFor: 25, pointsAgainst: 42, needsScores: true },
      c3: { won: 0, pointsFor: 23, pointsAgainst: 43, needsScores: false },
    });
    const selection = selectBestThird(standings);
    assert.deepEqual(selection, {
      kind: "blocked",
      reason: "best_third_needs_scores",
      teamIds: ["a3", "b3", "c3"],
    });
  });

  it("returns blocked when a third row lacks restricted stats (cannot compare)", () => {
    const standings = {
      A: [row("a1", A, 4), row("a2", A, 3), row("a3", A, 1)],
      B: [row("b1", B, 4), row("b2", B, 3), row("b3", B, 1)],
      C: [row("c1", C, 4), row("c2", C, 3), row("c3", C, 0)],
    };
    const selection = selectBestThird(standings);
    assert.deepEqual(selection, {
      kind: "blocked",
      reason: "best_third_needs_scores",
      teamIds: ["a3", "b3", "c3"],
    });
  });

  it("returns null when fewer than 3 zones have a third", () => {
    const standings = {
      A: [row("a1", A, 4), row("a2", A, 3), row("a3", A, 1)],
      B: [row("b1", B, 4), row("b2", B, 3), row("b3", B, 1)],
    };
    const selection = selectBestThird(standings);
    assert.equal(selection, null);
  });
});

describe("buildCuartosBrackets with an organizer-resolved best third", () => {
  // Andi's points rule ties two thirds to the end of the chain, so the
  // organizer names the best third and the repechage takes the other two.
  const tied = {
    A: [row("a1", A, 3), row("a2", A, 2), row("a3", A, 1, -1), row("a4", A, 0, -3)],
    B: [row("b1", B, 3), row("b2", B, 2), row("b3", B, 1, -1), row("b4", B, 0, -3)],
    C: [row("c1", C, 2), row("c2", C, 1), row("c3", C, 0, -2)],
  };
  tied.A[2].bestThirdStats = { won: 0, pointsFor: 38, pointsAgainst: 42, needsScores: false };
  tied.B[2].bestThirdStats = { won: 0, pointsFor: 38, pointsAgainst: 42, needsScores: false };
  tied.C[2].bestThirdStats = { won: 0, pointsFor: 40, pointsAgainst: 45, needsScores: false };

  it("stays blocked without a resolved third", () => {
    const result = buildCuartosBrackets(tied, { format: "CUARTOS" });
    assert.deepEqual(result.pairings, []);
    assert.deepEqual(result.missing, ["Best third (tied)"]);
  });

  it("fills the repechage with the two thirds that lost the pick", () => {
    const result = buildCuartosBrackets(tied, {
      format: "CUARTOS",
      resolvedThirdId: "b3",
    });
    assert.deepEqual(result.missing, []);
    const re = result.pairings.find((p) => p.stage === "REPECHAJE_1");
    assert.ok(re, "repechage is filled");
    assert.deepEqual(
      [re!.teamAId, re!.teamBId].sort(),
      ["a3", "c3"],
      "repechage holds the two thirds that were not picked",
    );
    const qfsWithPick = result.pairings.filter(
      (p) =>
        p.stage.startsWith("CUARTOS_") &&
        (p.teamAId === "b3" || p.teamBId === "b3"),
    );
    assert.equal(
      qfsWithPick.length,
      1,
      "the picked third enters exactly one quarterfinal, seeded by merit",
    );
  });
});
describe("unresolved zone ties", () => {
  it("refuses to seed a zone whose tie survived the whole chain", () => {
    const standings = {
      A: [row("tA1", A, 2, 4, true), row("tA2", A, 2, 4, true), row("tA3", A, 1), row("tA4", A, 0)],
      B: [row("tB1", B, 3), row("tB2", B, 2), row("tB3", B, 1), row("tB4", B, 0)],
    };
    const { pairings, missing } = buildBrackets(standings);
    assert.deepEqual(pairings, [], "no invented order");
    assert.ok(missing.includes("Zone A: tie unresolved"));
  });

  it("still seeds a zone whose lower places tie but the top two are clear", () => {
    const standings = {
      A: [row("tA1", A, 3), row("tA2", A, 2), row("tA3", A, 1, 0, true), row("tA4", A, 1, 0, true)],
      B: [row("tB1", B, 3), row("tB2", B, 2), row("tB3", B, 1), row("tB4", B, 0)],
    };
    const { pairings, missing } = buildBrackets(standings);
    assert.deepEqual(missing, []);
    assert.equal(pairings.length, 2);
  });
});
describe("unresolvedSeedRows (state snapshot gating)", () => {
  it("reports nothing before the group phase is over", () => {
    const standings = {
      A: [row("tA1", A, 0, 0, true), row("tA2", A, 0, 0, true)],
      B: [row("tB1", B, 0, 0, true)],
    };
    assert.deepEqual(unresolvedSeedRows(standings, "STANDARD", false), []);
    assert.equal(unresolvedSeedRows(standings, "STANDARD", true).length, 3);
  });

  it("ignores a tie that sits below the places the format seeds", () => {
    const standings = {
      A: [row("tA1", A, 3), row("tA2", A, 2), row("tA3", A, 1, 0, true), row("tA4", A, 1, 0, true)],
    };
    assert.deepEqual(unresolvedSeedRows(standings, "STANDARD", true), []);
    assert.equal(unresolvedSeedRows(standings, "REPECHAJE", true).length, 1);
    assert.equal(unresolvedSeedRows(standings, "CUARTOS", true).length, 1);
  });
});

/**
 * 13-15 teams (zones of five): the SAME bracket rule as 9-12. The best third
 * qualifies directly and the other two play the repechaje, so the only thing
 * that changes with more teams is the size of the group phase.
 */
describe("buildCuartosBrackets with 13-15 teams", () => {
  function zonesWith(sizeA: number, sizeB: number, sizeC: number) {
    const make = (prefix: string, zone: Zone, size: number): StandingRow[] =>
      Array.from({ length: size }, (_, i) =>
        row(`${prefix}${i + 1}`, zone, size - i, size - i),
      );
    const standings = {
      A: make("a", A, sizeA),
      B: make("b", B, sizeB),
      C: make("c", C, sizeC),
    };
    standings.A[2].bestThirdStats = { won: 1, pointsFor: 42, pointsAgainst: 30, needsScores: false };
    standings.B[2].bestThirdStats = { won: 0, pointsFor: 38, pointsAgainst: 42, needsScores: false };
    standings.C[2].bestThirdStats = { won: 0, pointsFor: 30, pointsAgainst: 42, needsScores: false };
    return standings;
  }

  it("14 teams (5/5/4): best third direct, the other two play the repechaje", () => {
    const { pairings, missing } = buildCuartosBrackets(zonesWith(5, 5, 4));
    assert.deepEqual(missing, []);
    assert.deepEqual(pairings, [
      { stage: "REPECHAJE_1", teamAId: "b3", teamBId: "c3" },
      { stage: "CUARTOS_1", teamAId: "a1", teamBId: null },
      { stage: "CUARTOS_2", teamAId: "b1", teamBId: "a3" },
      { stage: "CUARTOS_3", teamAId: "c1", teamBId: "c2" },
      { stage: "CUARTOS_4", teamAId: "a2", teamBId: "b2" },
    ]);
  });

  it("15 teams (5/5/5) use the same rule", () => {
    const { pairings, missing } = buildCuartosBrackets(zonesWith(5, 5, 5));
    assert.deepEqual(missing, []);
    assert.equal(pairings.length, 5);
    assert.equal(
      pairings.find((p) => p.stage === "REPECHAJE_1")!.teamBId,
      "c3",
      "the two thirds that are not the best one play the repechaje",
    );
    assert.equal(
      pairings.find((p) => p.stage === "CUARTOS_2")!.teamBId,
      "a3",
      "the best third is seed 7 next to B1",
    );
    assert.equal(
      pairings.find((p) => p.stage === "CUARTOS_1")!.teamBId,
      null,
      "QF1 waits for the repechaje winner",
    );
  });

  it("13 teams (5/4/4) is accepted", () => {
    const { pairings, missing } = buildCuartosBrackets(zonesWith(5, 4, 4));
    assert.deepEqual(missing, []);
    assert.equal(pairings.length, 5);
  });

  it("rejects 16 teams", () => {
    const { pairings, missing } = buildCuartosBrackets(zonesWith(6, 5, 5));
    assert.deepEqual(pairings, []);
    assert.deepEqual(missing, ["CUARTOS needs 9-15 teams, got 16"]);
  });
});
