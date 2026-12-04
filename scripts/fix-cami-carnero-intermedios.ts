// One-shot data fix: in the INTERMEDIOS circuit the same player (Camila
// Carnero) was loaded under two different names — "Cami" in Etapa 3 and
// "Cami C" in Etapas 7 and 8 — so the annual table showed her twice
// ("Cami C" 130 pts + "Cami" 30 pts) instead of once.
//
// The PRINCIPIANTES circuit is correct and must stay untouched: there
// "Cami C" is Camila Carrillo and "Cami" is Camila Carnero, two different
// people. That is why this fix belongs in the Intermedios rows and NOT in
// src/lib/player-names.ts (a global alias would merge Carrillo and Carnero
// in Principiantes).
//
// Usage (from the repo root):
//   $env:ECLIPSE_DATABASE_URL = "libsql://..."
//   $env:ECLIPSE_DATABASE_AUTH_TOKEN = "..."
//   $env:DATABASE_URL = $env:ECLIPSE_DATABASE_URL   # remote-write guard target
//   npx tsx scripts/fix-cami-carnero-intermedios.ts --dry-run
//   npx tsx scripts/fix-cami-carnero-intermedios.ts --allow-remote
//
// Writes are refused on a remote database unless --allow-remote is passed.
// The affected rows are dumped to a JSON backup before the update.

import { writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { prisma } from "../src/lib/prisma";
import { assertRemoteWriteAllowed } from "./lib/remote-write-guard";

const CANONICAL_FEMALE = "Cami Carnero";
const CIRCUIT = "INTERMEDIOS" as const;
const SEASON = 2026;
const LEGACY_FEMALE_NAMES = ["Cami", "Cami C"] as const;
const EXPECTED_ROWS = 3;

/** Rewrites the ambiguous "Cami" / "Cami C" token inside a team name. */
function renameTeamName(name: string): string {
  // One pass with the longer alternative first: "Cami C" must win over "Cami",
  // otherwise the replacement text gets rewritten again ("Cami Carnero Carnero").
  return name.replace(/\bCami C\b|\bCami\b/g, CANONICAL_FEMALE);
}

async function main() {
  const dryRun = process.argv.includes("--dry-run");

  const teams = await prisma.team.findMany({
    where: {
      etapa: { circuit: CIRCUIT, season: SEASON },
      femaleName: { in: [...LEGACY_FEMALE_NAMES] },
    },
    select: {
      id: true,
      name: true,
      maleName: true,
      femaleName: true,
      etapa: { select: { id: true, name: true, sortOrder: true } },
    },
    orderBy: [{ etapa: { sortOrder: "asc" } }, { name: "asc" }],
  });

  if (teams.length === 0) {
    console.log(
      `${CIRCUIT} ${SEASON}: no rows with ${LEGACY_FEMALE_NAMES.join(" / ")} left — already fixed.`,
    );
    await prisma.$disconnect();
    return;
  }

  if (teams.length !== EXPECTED_ROWS) {
    throw new Error(
      `Expected ${EXPECTED_ROWS} rows to fix in ${CIRCUIT} ${SEASON}, found ${teams.length}. ` +
        "Refusing to guess; inspect the rows before writing.",
    );
  }

  console.log(`Planned changes (${CIRCUIT} ${SEASON}):`);
  for (const team of teams) {
    console.log(
      `  ${team.etapa.name}: ` +
        `${team.name} [female=${team.femaleName}] -> ` +
        `${renameTeamName(team.name)} [female=${CANONICAL_FEMALE}]`,
    );
  }

  if (dryRun) {
    console.log("\n--dry-run: nothing written.");
    await prisma.$disconnect();
    return;
  }

  assertRemoteWriteAllowed({
    script: "fix-cami-carnero-intermedios.ts",
    action: `rename the female player of ${teams.length} Intermedios team(s) to "${CANONICAL_FEMALE}"`,
  });

  const backupPath = join(
    process.env.TEMP || tmpdir(),
    `cami-carnero-backup-${Date.now()}.json`,
  );
  writeFileSync(
    backupPath,
    JSON.stringify(
      {
        circuit: CIRCUIT,
        season: SEASON,
        affected: teams,
      },
      null,
      2,
    ),
    "utf8",
  );
  console.log(`\nBackup written: ${backupPath}`);

  await prisma.$transaction(
    teams.map((team) =>
      prisma.team.update({
        where: { id: team.id },
        data: {
          name: renameTeamName(team.name),
          femaleName: CANONICAL_FEMALE,
        },
      }),
    ),
  );

  const remaining = await prisma.team.count({
    where: {
      etapa: { circuit: CIRCUIT, season: SEASON },
      femaleName: { in: [...LEGACY_FEMALE_NAMES] },
    },
  });
  console.log(`\nUpdated ${teams.length} row(s). Remaining ambiguous rows: ${remaining}.`);

  await prisma.$disconnect();
}

main().catch((err) => {
  console.error("FAILED:", err);
  process.exit(1);
});
