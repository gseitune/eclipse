import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  cascadeImpact,
  matchScore,
  groupBracketColumns,
} from "./bracket";
import type { MatchPublic, Stage } from "./types";

function match(
  stage: Stage,
  overrides: Partial<MatchPublic> = {},
): MatchPublic {
  return {
    id: `m-${stage}`,
    stage,
    zone: null,
    slot: 0,
    timeLabel: null,
    teamAId: null,
    teamBId: null,
    teamA: null,
    teamB: null,
    setFormat: null,
    sets: null,
    resultStatus: "PENDING",
    winnerId: null,
    winner: null,
    recordedAt: null,
    ...overrides,
  };
}

describe("matchScore", () => {
  it("returns null when there are no recorded sets (winner only)", () => {
    assert.equal(matchScore({ sets: null }), null);
    assert.equal(matchScore({ sets: [] }), null);
  });

  it("returns the points of the single set", () => {
    assert.deepEqual(matchScore({ sets: [{ teamA: 21, teamB: 15 }] }), {
      a: 21,
      b: 15,
    });
  });

  it("returns the sets won when two or more sets were played (final)", () => {
    assert.deepEqual(
      matchScore({
        sets: [
          { teamA: 21, teamB: 18 },
          { teamA: 19, teamB: 21 },
          { teamA: 15, teamB: 12 },
        ],
      }),
      { a: 2, b: 1 },
    );
  });

  it("counts a 2-0 sweep as two sets for the winner", () => {
    assert.deepEqual(
      matchScore({
        sets: [
          { teamA: 21, teamB: 12 },
          { teamA: 21, teamB: 17 },
        ],
      }),
      { a: 2, b: 0 },
    );
  });
});

describe("groupBracketColumns", () => {
  it("orders columns left to right, earliest round first and final last", () => {
    const columns = groupBracketColumns([
      match("FINAL"),
      match("SEMIFINAL_1"),
      match("SEMIFINAL_2"),
      match("CUARTOS_1"),
      match("REPECHAJE_1"),
    ]);

    assert.deepEqual(
      columns.map((c) => c.key),
      ["repechaje", "cuartos", "semis", "final"],
    );
    assert.equal(columns[2].groups[0].matches.length, 2);
  });

  it("skips rounds the format does not create", () => {
    const columns = groupBracketColumns([match("SEMIFINAL_1"), match("FINAL")]);
    assert.deepEqual(
      columns.map((c) => c.key),
      ["semis", "final"],
    );
  });

  it("keeps bronze inside the final column, as its own labelled group", () => {
    const columns = groupBracketColumns([
      match("FINAL"),
      match("BRONZE"),
      match("SEMIFINAL_1"),
    ]);
    const final = columns[columns.length - 1];

    assert.equal(final.key, "final");
    assert.deepEqual(
      final.groups.map((g) => g.label),
      ["Final", "3er y 4to puesto"],
    );
  });

  it("returns an empty list when there are no brackets", () => {
    assert.deepEqual(groupBracketColumns([]), []);
  });
});

describe("cascadeImpact", () => {
  const played = (stage: string, resultStatus: string = "COMPLETE") => ({
    stage,
    resultStatus,
  });

  it("clears only the dependent results a CUARTOS_1 correction invalidates", () => {
    const impact = cascadeImpact("CUARTOS_1", [
      played("SEMIFINAL_1"),
      played("SEMIFINAL_2"), // independent side: its result must survive
      played("BRONZE"),
      played("FINAL", "PENDING"), // not played yet: nothing to clear
    ]);
    assert.deepEqual(
      impact.cleared.map((r) => r.stage),
      ["SEMIFINAL_1", "BRONZE"],
    );
  });

  it("keeps the independent quarter untouched when correcting REPECHAJE_1", () => {
    const impact = cascadeImpact("REPECHAJE_1", [
      played("CUARTOS_1"),
      played("CUARTOS_2"),
    ]);
    assert.deepEqual(
      impact.cleared.map((r) => r.stage),
      ["CUARTOS_1"],
    );
  });

  it("clears every elimination result when a GROUPS match is corrected", () => {
    const impact = cascadeImpact("GROUPS", [
      played("CUARTOS_1"),
      played("SEMIFINAL_2", "WINNER_ONLY"),
      played("FINAL", "PENDING"),
    ]);
    assert.deepEqual(
      impact.cleared.map((r) => r.stage),
      ["CUARTOS_1", "SEMIFINAL_2"],
    );
  });

  it("returns an empty impact for FINAL and BRONZE corrections", () => {
    for (const stage of ["FINAL", "BRONZE"]) {
      const impact = cascadeImpact(stage, [
        played("FINAL"),
        played("BRONZE"),
      ]);
      assert.equal(impact.cleared.length, 0);
      assert.equal(impact.nulledStages.length, 0);
    }
  });

  it("lists the bracket slots re-seeded from the corrected result", () => {
    assert.deepEqual(cascadeImpact("CUARTOS_1", []).nulledStages, [
      "SEMIFINAL_1",
      "SEMIFINAL_2",
      "BRONZE",
      "FINAL",
    ]);
    assert.deepEqual(cascadeImpact("GROUPS", []).nulledStages.length, 10);
  });
});
/* ---------------------------------------------------------------------------
 * World-Cup-style bracket layout (spec S9 / E6).
 * Structure rules mirror the backend pairings; see src/lib/front/bracket.ts.
 * ------------------------------------------------------------------------- */

import { bracketLayoutMode, buildBracketColumns } from "./bracket";

const mk = (stage: Stage): MatchPublic => ({
  id: `id-${stage}`,
  stage,
  zone: null,
  slot: 0,
  timeLabel: null,
  teamAId: null,
  teamBId: null,
  teamA: null,
  teamB: null,
  setFormat: null,
  sets: null,
  resultStatus: "WINNER_ONLY",
  winnerId: null,
  winner: null,
  recordedAt: null,
});

const stagesOf = (slots: Array<{ stage: Stage }>): string[] => slots.map((slot) => slot.stage);

const cuartosPayload = (): MatchPublic[] => [
  mk("REPECHAJE_1"),
  mk("CUARTOS_1"),
  mk("CUARTOS_2"),
  mk("CUARTOS_3"),
  mk("CUARTOS_4"),
  mk("SEMIFINAL_1"),
  mk("SEMIFINAL_2"),
  mk("BRONZE"),
  mk("FINAL"),
];

describe("bracketLayoutMode", () => {
  it("reads cuartos even though that format also has a repechaje row", () => {
    assert.equal(
      bracketLayoutMode([mk("REPECHAJE_1"), mk("CUARTOS_1"), mk("FINAL")]),
      "cuartos",
    );
  });

  it("reads repechaje when there are no CUARTOS rows", () => {
    assert.equal(
      bracketLayoutMode([mk("REPECHAJE_1"), mk("REPECHAJE_2"), mk("FINAL")]),
      "repechaje",
    );
  });

  it("falls back to standard with only semifinals", () => {
    assert.equal(
      bracketLayoutMode([mk("SEMIFINAL_1"), mk("SEMIFINAL_2"), mk("FINAL")]),
      "standard",
    );
  });
});

describe("buildBracketColumns", () => {
  it("cuartos: repechaje on top, then the cuartos in the order they feed the semis", () => {
    const columns = buildBracketColumns(cuartosPayload());
    assert.equal(columns.mode, "cuartos");
    assert.deepEqual(stagesOf(columns.left), [
      "REPECHAJE_1",
      "CUARTOS_1",
      "CUARTOS_4",
      "CUARTOS_2",
      "CUARTOS_3",
    ]);
  });

  it("cuartos: derives the quarter order from a manually re-paired bracket", () => {
    // Andi's Etapa 8: SF1 = Q3+Q4, SF2 = Q1+Q2. The top half must show Q3/Q4.
    const played: MatchPublic[] = [
      mk("REPECHAJE_1"),
      match("CUARTOS_1", { teamAId: "mateo", teamBId: "mati", winnerId: "mateo" }),
      match("CUARTOS_2", { teamAId: "yuliano", teamBId: "ariel", winnerId: "yuliano" }),
      match("CUARTOS_3", { teamAId: "seba", teamBId: "gaston", winnerId: "seba" }),
      match("CUARTOS_4", { teamAId: "santi", teamBId: "gus", winnerId: "santi" }),
      match("SEMIFINAL_1", { teamAId: "seba", teamBId: "santi" }),
      match("SEMIFINAL_2", { teamAId: "yuliano", teamBId: "mateo" }),
      mk("BRONZE"),
      mk("FINAL"),
    ];
    const columns = buildBracketColumns(played);
    assert.deepEqual(stagesOf(columns.left), [
      "REPECHAJE_1",
      "CUARTOS_3",
      "CUARTOS_4",
      "CUARTOS_1",
      "CUARTOS_2",
    ]);
  });

  it("cuartos: keeps Q1/Q4 + Q2/Q3 when the semis use the standard pairing", () => {
    const played: MatchPublic[] = [
      mk("REPECHAJE_1"),
      match("CUARTOS_1", { teamAId: "a", teamBId: "b", winnerId: "a" }),
      match("CUARTOS_2", { teamAId: "c", teamBId: "d", winnerId: "c" }),
      match("CUARTOS_3", { teamAId: "e", teamBId: "f", winnerId: "e" }),
      match("CUARTOS_4", { teamAId: "g", teamBId: "h", winnerId: "g" }),
      match("SEMIFINAL_1", { teamAId: "a", teamBId: "g" }),
      match("SEMIFINAL_2", { teamAId: "c", teamBId: "e" }),
      mk("BRONZE"),
      mk("FINAL"),
    ];
    const columns = buildBracketColumns(played);
    assert.deepEqual(stagesOf(columns.left), [
      "REPECHAJE_1",
      "CUARTOS_1",
      "CUARTOS_4",
      "CUARTOS_2",
      "CUARTOS_3",
    ]);
  });

  it("cuartos: semis go in the middle column", () => {
    const columns = buildBracketColumns(cuartosPayload());
    assert.deepEqual(stagesOf(columns.middle), ["SEMIFINAL_1", "SEMIFINAL_2"]);
  });

  it("cuartos: the right column holds the final and the 3rd/4th place match", () => {
    const columns = buildBracketColumns(cuartosPayload());
    assert.deepEqual(stagesOf(columns.right), ["FINAL", "BRONZE"]);
  });

  it("keeps slots and their match in display order", () => {
    const columns = buildBracketColumns(cuartosPayload());
    assert.equal(columns.left[0].match!.stage, "REPECHAJE_1");
    assert.equal(columns.left[1].match!.stage, "CUARTOS_1");
    assert.equal(columns.middle[1].match!.stage, "SEMIFINAL_2");
    assert.equal(columns.right[0].match!.stage, "FINAL");
  });

  it("keeps the skeleton slots when a row does not exist yet", () => {
    const columns = buildBracketColumns([mk("CUARTOS_1")]);
    assert.equal(columns.mode, "cuartos");
    assert.equal(columns.left.length, 5);
    assert.equal(columns.left[0].match, null);
    assert.equal(columns.left[1].match!.stage, "CUARTOS_1");
    assert.equal(columns.left[4].match, null);
    assert.equal(columns.right[0].match, null);
  });

  it("repechaje format: both repechaje rows share the left column", () => {
    const columns = buildBracketColumns([
      mk("REPECHAJE_1"),
      mk("REPECHAJE_2"),
      mk("SEMIFINAL_1"),
      mk("SEMIFINAL_2"),
      mk("FINAL"),
    ]);
    assert.equal(columns.mode, "repechaje");
    assert.deepEqual(stagesOf(columns.left), ["REPECHAJE_1", "REPECHAJE_2"]);
    assert.deepEqual(stagesOf(columns.middle), ["SEMIFINAL_1", "SEMIFINAL_2"]);
    assert.deepEqual(stagesOf(columns.right), ["FINAL", "BRONZE"]);
  });

  it("standard format: no left column, so only two frames are drawn", () => {
    const columns = buildBracketColumns([mk("SEMIFINAL_1"), mk("SEMIFINAL_2"), mk("FINAL")]);
    assert.equal(columns.mode, "standard");
    assert.deepEqual(columns.left, []);
    assert.deepEqual(stagesOf(columns.middle), ["SEMIFINAL_1", "SEMIFINAL_2"]);
  });

  it("keeps the shape with an empty payload", () => {
    const columns = buildBracketColumns([]);
    assert.equal(columns.mode, "standard");
    assert.deepEqual(columns.left, []);
    assert.equal(columns.right[0].match, null);
  });
});