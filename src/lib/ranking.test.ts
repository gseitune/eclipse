import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  POSITION_POINTS,
  positionPoints,
  computeFinalPositions,
  aggregateRankedPlayers,
} from "./ranking";

import { nextRoundPairings } from "./brackets";
import type { StandingRow } from "./standings";
import type { Zone } from "../generated/prisma/client";
import type { EtapaPositions } from "./ranking";

const A: Zone = "A";
const B: Zone = "B";
const C: Zone = "C";

function row(teamId: string, zone: Zone, won: number, setDiff = 0, maleName: string | null = null, femaleName: string | null = null): StandingRow {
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
    unresolvedTie: false,
  };
}

function groupMatch(p: {
  stage: string;
  a: string;
  b: string;
  winner?: string | null;
  resultStatus: "PENDING" | "WINNER_ONLY" | "COMPLETE";
}): {
  stage: string;
  teamAId: string | null;
  teamBId: string | null;
  winnerId: string | null;
  resultStatus: string;
} {
  return {
    stage: p.stage,
    teamAId: p.a,
    teamBId: p.b,
    winnerId: p.winner ?? null,
    resultStatus: p.resultStatus,
  };
}

describe("POSITION_POINTS", () => {
  it("has exactly 10 entries", () => {
    assert.equal(POSITION_POINTS.length, 10);
  });
  it("maps to the official scale", () => {
    assert.deepEqual(POSITION_POINTS, [100, 80, 65, 50, 40, 40, 30, 25, 10, 10]);
  });
});

describe("positionPoints", () => {
  it("1st=100", () => assert.equal(positionPoints(1), 100));
  it("2nd=80", () => assert.equal(positionPoints(2), 80));
  it("3rd=65", () => assert.equal(positionPoints(3), 65));
  it("4th=50", () => assert.equal(positionPoints(4), 50));
  it("5th=40", () => assert.equal(positionPoints(5), 40));
  it("6th=40", () => assert.equal(positionPoints(6), 40));
  it("7th=30", () => assert.equal(positionPoints(7), 30));
  it("8th=25", () => assert.equal(positionPoints(8), 25));
  it("9th=10", () => assert.equal(positionPoints(9), 10));
  it("10th=10", () => assert.equal(positionPoints(10), 10));
  it("11th+=10 floor", () => assert.equal(positionPoints(11), 10));
  it("100th=10 floor", () => assert.equal(positionPoints(100), 10));
});

describe("computeFinalPositions", () => {
  it("returns empty when no FINAL result (not finished)", () => {
    const matches = [
      groupMatch({ stage: "FINAL", a: "tA1", b: "tB1", winner: null, resultStatus: "PENDING" }),
    ];
    const standings = { A: [row("tA1", A, 2)], B: [row("tB1", B, 1)] };
    const positions = computeFinalPositions(matches, standings);
    assert.equal(positions.length, 0);
  });

  it("1st = FINAL winner, 2nd = FINAL loser", () => {
    const matches = [
      groupMatch({ stage: "SEMIFINAL_1", a: "tA1", b: "tB1", winner: "tA1", resultStatus: "COMPLETE" }),
      groupMatch({ stage: "SEMIFINAL_2", a: "tA2", b: "tB2", winner: "tB2", resultStatus: "COMPLETE" }),
      groupMatch({ stage: "FINAL", a: "tA1", b: "tB1", winner: "tA1", resultStatus: "COMPLETE" }),
    ];
    const standings = {
      A: [row("tA1", A, 2), row("tA2", A, 1)],
      B: [row("tB1", B, 2), row("tB2", B, 1)],
    };
    const positions = computeFinalPositions(matches, standings);
    assert.equal(positions.length, 4);
    assert.equal(positions[0].teamId, "tA1");
    assert.equal(positions[0].position, 1);
    assert.equal(positions[1].teamId, "tB1");
    assert.equal(positions[1].position, 2);
  });

  it("3rd/4th = semifinal losers ordered by setDiff desc", () => {
    // SEMIFINAL_1 loser = tB1 (setDiff 5), SEMIFINAL_2 loser = tA2 (setDiff 2)
    const matches = [
      groupMatch({ stage: "SEMIFINAL_1", a: "tA1", b: "tB1", winner: "tA1", resultStatus: "COMPLETE" }),
      groupMatch({ stage: "SEMIFINAL_2", a: "tA2", b: "tB2", winner: "tB2", resultStatus: "COMPLETE" }),
      groupMatch({ stage: "FINAL", a: "tA1", b: "tB1", winner: "tA1", resultStatus: "COMPLETE" }),
    ];
    const standings = {
      A: [row("tA1", A, 2, 5), row("tA2", A, 1, 2)],
      B: [row("tB1", B, 2, 5), row("tB2", B, 1, 2)],
    };
    const positions = computeFinalPositions(matches, standings);
    assert.equal(positions.length, 4);
    // tB1 (setDiff 5) is 3rd, tA2 (setDiff 2) is 4th
    assert.equal(positions[2].teamId, "tB1", "higher setDiff = 3rd");
    assert.equal(positions[3].teamId, "tA2");
  });

  it("5th+ = non-bracket teams ordered by zone position then setDiff", () => {
    // 2-zone format: bracket has 4 teams (tA1, tB1, tA2, tB2)
    // Non-bracket teams: tC1 and tC2 in zone C
    const matches = [
      groupMatch({ stage: "SEMIFINAL_1", a: "tA1", b: "tB2", winner: "tA1", resultStatus: "COMPLETE" }),
      groupMatch({ stage: "SEMIFINAL_2", a: "tB1", b: "tA2", winner: "tB1", resultStatus: "COMPLETE" }),
      groupMatch({ stage: "FINAL", a: "tA1", b: "tB1", winner: "tA1", resultStatus: "COMPLETE" }),
    ];
    const standings = {
      A: [row("tA1", A, 2, 5), row("tA2", A, 1, 2)],
      B: [row("tB1", B, 2, 5), row("tB2", B, 1, 2)],
      C: [row("tC1", C, 2, 3), row("tC2", C, 1, 1)],
    };
    const positions = computeFinalPositions(matches, standings);
    assert.equal(positions.length, 6);
    assert.equal(positions[4].teamId, "tC1", "zone C leader = 5th");
    assert.equal(positions[5].teamId, "tC2");
  });

  it("3rd/4th breaks a set-diff tie with point diff, never with the name", () => {
    const matches = [
      groupMatch({ stage: "SEMIFINAL_1", a: "tA1", b: "tB1", winner: "tA1", resultStatus: "COMPLETE" }),
      groupMatch({ stage: "SEMIFINAL_2", a: "tA2", b: "tB2", winner: "tB2", resultStatus: "COMPLETE" }),
      groupMatch({ stage: "FINAL", a: "tA1", b: "tB2", winner: "tA1", resultStatus: "COMPLETE" }),
    ];
    // Both semifinal losers have setDiff 3. tB1 has the better point diff but
    // loses the alphabetical comparison, so it must still take 3rd.
    const standings = {
      A: [row("tA1", A, 2, 5), { ...row("tA2", A, 1, 3), pointDiff: -2, pointsFor: 60 }],
      B: [{ ...row("tB1", B, 2, 3), pointDiff: 8, pointsFor: 70 }, row("tB2", B, 1, 5)],
    };
    const positions = computeFinalPositions(matches, standings);
    assert.equal(positions.length, 4);
    assert.equal(positions[2].teamId, "tB1", "point diff outranks the alphabet");
    assert.equal(positions[3].teamId, "tA2");
  });

  it("5th+ shares the position and the points on a total merit tie", () => {
    const matches = [
      groupMatch({ stage: "SEMIFINAL_1", a: "tA1", b: "tB2", winner: "tA1", resultStatus: "COMPLETE" }),
      groupMatch({ stage: "SEMIFINAL_2", a: "tB1", b: "tA2", winner: "tB1", resultStatus: "COMPLETE" }),
      groupMatch({ stage: "FINAL", a: "tA1", b: "tB1", winner: "tA1", resultStatus: "COMPLETE" }),
    ];
    const tiedThird = { setDiff: 2, pointDiff: 10, pointsFor: 70 };
    const tiedFourth = { setDiff: -1, pointDiff: 0, pointsFor: 50 };
    const standings = {
      A: [
        row("tA1", A, 2, 5),
        row("tA2", A, 1, 3),
        { ...row("tA3", A, 1, 2), ...tiedThird },
        { ...row("tA4", A, 0, -1), ...tiedFourth },
      ],
      B: [
        row("tB1", B, 2, 5),
        row("tB2", B, 1, 3),
        { ...row("tB3", B, 1, 2), ...tiedThird },
        { ...row("tB4", B, 0, -1), ...tiedFourth },
      ],
    };
    const positions = computeFinalPositions(matches, standings);
    const byTeam = (id: string) => positions.find((p) => p.teamId === id)!;
    assert.equal(byTeam("tA3").position, 5);
    assert.equal(byTeam("tB3").position, 5, "same merit = same position");
    assert.equal(byTeam("tA3").points, 40);
    assert.equal(byTeam("tB3").points, 40);
    assert.equal(byTeam("tA4").position, 7, "the next position skips the shared one");
    assert.equal(byTeam("tB4").position, 7);
    assert.equal(byTeam("tA4").points, 30);
  });

  it("BRONZE match overrides semifinal losers for 3rd/4th in REPECHAJE format", () => {
    // SEMIFINAL losers would be tB1 and tA2, but BRONZE determines final 3rd/4th
    const matches = [
      groupMatch({ stage: "SEMIFINAL_1", a: "tA1", b: "tB1", winner: "tA1", resultStatus: "COMPLETE" }),
      groupMatch({ stage: "SEMIFINAL_2", a: "tA2", b: "tB2", winner: "tB2", resultStatus: "COMPLETE" }),
      groupMatch({ stage: "BRONZE", a: "tB1", b: "tA2", winner: "tB1", resultStatus: "COMPLETE" }),
      groupMatch({ stage: "FINAL", a: "tA1", b: "tB2", winner: "tA1", resultStatus: "COMPLETE" }),
    ];
    const standings = {
      A: [row("tA1", A, 2, 5), row("tA2", A, 1, 2)],
      B: [row("tB1", B, 2, 5), row("tB2", B, 1, 2)],
    };
    const positions = computeFinalPositions(matches, standings);
    assert.equal(positions.length, 4);
    // BRONZE winner = tB1 is 3rd, loser = tA2 is 4th
    assert.equal(positions[2].teamId, "tB1", "BRONZE winner = 3rd");
    assert.equal(positions[3].teamId, "tA2", "BRONZE loser = 4th");
  });

  it("fallback to semifinal losers when BRONZE has no result", () => {
    // No BRONZE result yet — falls back to semifinal losers
    const matches = [
      groupMatch({ stage: "SEMIFINAL_1", a: "tA1", b: "tB1", winner: "tA1", resultStatus: "COMPLETE" }),
      groupMatch({ stage: "SEMIFINAL_2", a: "tA2", b: "tB2", winner: "tB2", resultStatus: "COMPLETE" }),
      groupMatch({ stage: "FINAL", a: "tA1", b: "tB1", winner: "tA1", resultStatus: "COMPLETE" }),
    ];
    const standings = {
      A: [row("tA1", A, 2, 5), row("tA2", A, 1, 2)],
      B: [row("tB1", B, 2, 5), row("tB2", B, 1, 2)],
    };
    const positions = computeFinalPositions(matches, standings);
    assert.equal(positions.length, 4);
    assert.equal(positions[2].teamId, "tB1", "semifinal loser = 3rd");
    assert.equal(positions[3].teamId, "tA2");
  });

  it("nextRoundPairings fills REPECHAJE flow: RE1/RE2 → semis → BRONZE/FINAL", () => {
    const standings = {
      A: [row("a1", A, 4), row("a2", A, 3)],
      B: [row("b1", B, 4), row("b2", B, 3)],
    };
    // REPECHAJE_1 and REPECHAJE_2 both decided → fill SEMIFINAL_1 and SEMIFINAL_2
    const semiPairings = nextRoundPairings(standings, {
      REPECHAJE_1: "a2",
      REPECHAJE_2: "b2",
    });
    assert.equal(semiPairings.length, 2);
    assert.equal(semiPairings[0].stage, "SEMIFINAL_1");
    assert.equal(semiPairings[0].teamAId, "a1");
    assert.equal(semiPairings[0].teamBId, "b2");
    assert.equal(semiPairings[1].stage, "SEMIFINAL_2");
    assert.equal(semiPairings[1].teamAId, "b1");
    assert.equal(semiPairings[1].teamBId, "a2");

    // Both semis have winners → fill BRONZE and FINAL
    const finalPairings = nextRoundPairings(standings, {
      REPECHAJE_1: "a2",
      REPECHAJE_2: "b2",
      SEMIFINAL_1: "a1",
      SEMIFINAL_2: "b1",
    });
    assert.equal(finalPairings.length, 2);
    const stages = finalPairings.map((p) => p.stage);
    assert.ok(stages.includes("BRONZE"), "BRONZE should be filled");
    assert.ok(stages.includes("FINAL"), "FINAL should be filled");
  });
});

function etapaPositions(id: string, name: string, sortOrder: number, positions: Array<{
  teamId: string;
  position: number;
  maleName: string | null;
  femaleName: string | null;
}>): EtapaPositions {
  return {
    id,
    name,
    date: null,
    sortOrder,
    finished: true,
    positions: positions.map((p) => ({
      ...p,
      teamName: p.teamId.toUpperCase(),
      points: positionPoints(p.position),
      zone: null,
    })),
  };
}

describe("aggregateRankedPlayers", () => {
  it("both players of a team earn the same position points", () => {
    const etapas = [
      etapaPositions("e1", "Etapa 1", 1, [
        { teamId: "tA1", position: 1, maleName: "Enzo", femaleName: "Roxi" },
        { teamId: "tA2", position: 2, maleName: "Santy", femaleName: "Vivi" },
      ]),
    ];
    const { female, male } = aggregateRankedPlayers(etapas);
    const roxi = female.find((p) => p.name === "Roxi");
    const enzo = male.find((p) => p.name === "Enzo");
    assert.ok(roxi, "Roxi in female ranking");
    assert.ok(enzo, "Enzo in male ranking");
    assert.equal(roxi!.points, 100, "1st = 100 pts for female");
    assert.equal(enzo!.points, 100, "1st = 100 pts for male");
    assert.equal(roxi!.bestPosition, 1);
    assert.equal(roxi!.appearances, 1);
    assert.equal(roxi!.etapas[0].etapaName, "Etapa 1");
  });

  it("same player across etapas accumulates points under one name", () => {
    const etapas = [
      etapaPositions("e1", "Etapa 1", 1, [
        { teamId: "tA1", position: 1, maleName: "Enzo", femaleName: null },
      ]),
      etapaPositions("e2", "Etapa 2", 2, [
        { teamId: "tB1", position: 2, maleName: "Enzo", femaleName: null },
      ]),
    ];
    const { male } = aggregateRankedPlayers(etapas);
    const enzo = male.find((p) => p.name === "Enzo");
    assert.ok(enzo, "Enzo appears once");
    assert.equal(enzo!.points, 180, "100 + 80 accumulated");
    assert.equal(enzo!.appearances, 2);
    assert.equal(enzo!.bestPosition, 1, "best position tracked");
    assert.equal(enzo!.etapas.length, 2);
  });

  it("sums confirmed aliases into their canonical player (Sebita/Seba, Gaso/Gastón, Gon/Gonza)", () => {
    const etapas = [
      etapaPositions("e1", "Etapa 1", 1, [
        { teamId: "tA1", position: 1, maleName: "Sebita", femaleName: "Roxi" },
        { teamId: "tA2", position: 2, maleName: "Gaso", femaleName: null },
        { teamId: "tA3", position: 3, maleName: "Gon", femaleName: null },
      ]),
      etapaPositions("e2", "Etapa 2", 2, [
        { teamId: "tB1", position: 2, maleName: "Seba", femaleName: "Roxi" },
        { teamId: "tB2", position: 3, maleName: "Gastón", femaleName: null },
        { teamId: "tB3", position: 4, maleName: "Gonza", femaleName: null },
      ]),
    ];
    const { female, male } = aggregateRankedPlayers(etapas);

    assert.equal(male.length, 3, "each alias group opens a single entry");
    const seba = male.find((p) => p.name === "Seba");
    const gaston = male.find((p) => p.name === "Gastón");
    const gonza = male.find((p) => p.name === "Gonza");
    assert.ok(seba && gaston && gonza, "the canonical names are the ones displayed");
    assert.equal(seba!.points, 100 + 80, "Sebita + Seba accumulate");
    assert.equal(gaston!.points, 80 + 65, "Gaso + Gastón accumulate");
    assert.equal(gonza!.points, 65 + 50, "Gon + Gonza accumulate");

    assert.equal(female.length, 1, "Roxi stays one entry");
    assert.equal(female[0].points, 180, "Roxi accumulates across etapas");
  });

  it("sums the 2026 variants confirmed by Andi's sheets (Santy/Santi, Alex/Alexander, Yuli/Yuliano)", () => {
    const etapas = [
      etapaPositions("e1", "Etapa 1", 1, [
        { teamId: "tA1", position: 4, maleName: "Santy", femaleName: null },
        { teamId: "tA2", position: 5, maleName: "Alex", femaleName: null },
        { teamId: "tA3", position: 7, maleName: "Yuli", femaleName: null },
      ]),
      etapaPositions("e2", "Etapa 2", 2, [
        { teamId: "tB1", position: 2, maleName: "Santi", femaleName: null },
        { teamId: "tB2", position: 6, maleName: "Alexander", femaleName: null },
        { teamId: "tB3", position: 7, maleName: "Yuliano", femaleName: null },
      ]),
    ];
    const { male } = aggregateRankedPlayers(etapas);

    assert.equal(male.length, 3, "each confirmed pair opens a single entry");
    const santi = male.find((p) => p.name === "Santi");
    const alex = male.find((p) => p.name === "Alex");
    const yuliano = male.find((p) => p.name === "Yuliano");
    assert.ok(santi && alex && yuliano, "the canonical names are the ones displayed");
    assert.equal(santi!.points, 50 + 80, "Santy + Santi accumulate");
    assert.equal(santi!.appearances, 2);
    assert.equal(alex!.points, 40 + 40, "Alex + Alexander accumulate");
    assert.equal(alex!.appearances, 2);
    assert.equal(yuliano!.points, 30 + 30, "Yuli + Yuliano accumulate");
    assert.equal(yuliano!.appearances, 2);
  });

  it("sums Deivid/David (same person, both with Cami C) under David", () => {
    const etapas = [
      etapaPositions("e3", "Etapa 3", 3, [
        { teamId: "tA1", position: 7, maleName: "Deivid", femaleName: "Cami C" },
      ]),
      etapaPositions("e8", "Etapa 8", 8, [
        { teamId: "tB1", position: 12, maleName: "David", femaleName: "Cami C" },
      ]),
    ];
    const { female, male } = aggregateRankedPlayers(etapas);

    const david = male.find((p) => p.name === "David");
    assert.ok(david, "the canonical name is David");
    assert.equal(
      male.some((p) => p.name === "Deivid"),
      false,
      "Deivid no longer opens a second entry",
    );
    assert.equal(david!.appearances, 2);
    assert.equal(david!.points, 30 + 10, "Etapa 3 + Etapa 8 accumulate");
    assert.equal(
      female.filter((p) => p.name === "Cami C").length,
      1,
      "Cami C stays one entry",
    );
  });

  it("keeps near-identical names that are different people apart (Gise/Giselle, Seba/Seba B)", () => {
    const etapas = [
      etapaPositions("e1", "Etapa 1", 1, [
        { teamId: "tA1", position: 4, maleName: "Seba", femaleName: "Gise" },
        { teamId: "tA2", position: 9, maleName: "Seba B", femaleName: "Giselle" },
      ]),
    ];
    const { female, male } = aggregateRankedPlayers(etapas);
    assert.deepEqual(male.map((p) => p.name).sort(), ["Seba", "Seba B"]);
    assert.deepEqual(female.map((p) => p.name).sort(), ["Gise", "Giselle"]);
  });

  it("does not merge similar-but-different players (Cami vs Cami C)", () => {
    const etapas = [
      etapaPositions("e1", "Etapa 1", 1, [
        { teamId: "tA1", position: 1, maleName: null, femaleName: "Cami" },
        { teamId: "tA2", position: 2, maleName: null, femaleName: "Cami C" },
      ]),
    ];
    const { female } = aggregateRankedPlayers(etapas);
    assert.equal(female.length, 2, "Cami and Cami C stay apart");
  });

  it("null-name positions are skipped", () => {
    const etapas = [
      etapaPositions("e1", "Etapa 1", 1, [
        { teamId: "tA1", position: 1, maleName: null, femaleName: null },
      ]),
    ];
    const { female, male } = aggregateRankedPlayers(etapas);
    assert.equal(female.length, 0);
    assert.equal(male.length, 0);
  });

  it("unfinished etapas are not aggregated", () => {
    const etapas = [
      { ...etapaPositions("e1", "Etapa 1", 1, [
        { teamId: "tA1", position: 1, maleName: "Sebita", femaleName: null },
      ]), finished: false },
    ];
    const { male } = aggregateRankedPlayers(etapas);
    assert.equal(male.length, 0);
  });

  it("sorts by points desc, then bestPosition asc, then name asc", () => {
    const etapas = [
      etapaPositions("e1", "Etapa 1", 1, [
        { teamId: "tA1", position: 1, maleName: "Zeta", femaleName: null },
        { teamId: "tA2", position: 2, maleName: "Alpha", femaleName: null },
      ]),
      etapaPositions("e2", "Etapa 2", 2, [
        { teamId: "tB1", position: 1, maleName: "Alpha", femaleName: null },
      ]),
    ];
    const { male } = aggregateRankedPlayers(etapas);
    // Alpha: 80 + 100 = 180; Zeta: 100
    assert.deepEqual(male.map((p) => p.name), ["Alpha", "Zeta"]);
  });
});
