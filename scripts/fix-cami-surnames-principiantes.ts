// One-shot data fix: in the PRINCIPIANTES circuit the two different players
// were loaded with ambiguous short names, so the same "Cami" tokens mean
// different people depending on the circuit:
//   - "Cami"   = Camila Carnero
//   - "Cami C" = Camila Carrillo
//
// Rename them to their full surnames in Principiantes only. Intermedios 2026
// already stores "Cami Carnero" for all three of her teams (see
// scripts/fix-cami-carnero-intermedios.ts), so this script never touches it.
//
// Usage (from the repo root):
//   $env:ECLIPSE_DATABASE_URL = "libsql://..."
//   $env:ECLIPSE_DATABASE_AUTH_TOKEN = "..."
//   $env:DATABASE_URL = $env:ECLIPSE_DATABASE_URL   # remote-write guard target
//   npx tsx scripts/fix-cami-surnames-principiantes.ts --dry-run
//   npx tsx scripts/fix-cami-surnames-principiantes.ts --allow-remote
//
// Writes are refused on a remote database unless --allow-remote is passed.
// The affected rows are dumped to a JSON backup before the update.

import { writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { prisma } from "../src/lib/prisma";
import { assertRemoteWriteAllowed } from "./lib/remote-write-guard";

const CIRCUIT = "PRINCIPIANTES" as const;
const SEASON = 2026;
const EXPECTED_ROWS = 3;

/** Short name stored in the DB -> full surname to persist. */
const FULL_NAMES: Readonly<Record<string, string>> = {
  Cami: "Cami Carnero",
  "Cami C": "Cami Carrillo",
};

const LEGACY_SHORT_NAMES: ReadonlySet<string> = new Set(Object.keys(FULL_NAMES));

/**
 * Rewrites the female player's token inside a team name with her full surname.
 *
 * The token in `name` is not always the stored `femaleName`: Equipo "Cami y
 * David" carries femaleName "Cami C", so replacing by token text alone would
 * give Carnero to Carrillo's team. The male token anchors the pair (male names
 * never collide with the legacy "Cami" forms), and anything else that is either
 * the stored femaleName or a legacy short form is the female side.
 */
function renameTeamName(
  name: string,
  maleName: string | null,
  femaleName: string,
): string {
  const newFemale = FULL_NAMES[femaleName];
  return name
    .split(/(\s+y\s+|\s*\/\s*)/)
    .map((part) => {
      const token = part.trim();
      if (!token || token === "y" || token === "/") return part;
      if (maleName !== null && token === maleName.trim()) return part;
      if (token === femaleName || LEGACY_SHORT_NAMES.has(token)) {
        return part.replace(token, newFemale);
      }
      return part;
    })
    .join("");
}

async function main() {
  const dryRun = process.argv.includes("--dry-run");

  const teams = await prisma.team.findMany({
    where: {
      etapa: { circuit: CIRCUIT, season: SEASON },
      femaleName: { in: Object.keys(FULL_NAMES) },
    },
    select: {
      id: true,
      name: true,
      maleName: true,
      femaleName: true,
      etapa: { select: { id: true, name: true } },
    },
    orderBy: [{ etapa: { sortOrder: "asc" } }, { name: "asc" }],
  });

  if (teams.length === 0) {
    console.log(
      `${CIRCUIT} ${SEASON}: no rows with ${Object.keys(FULL_NAMES).join(" / ")} left — already fixed.`,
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
    const fullName = FULL_NAMES[team.femaleName ?? ""];
    console.log(
      `  ${team.etapa.name}: ` +
        `${team.name} [female=${team.femaleName}] -> ` +
        `${renameTeamName(team.name, team.maleName, team.femaleName ?? "")} [female=${fullName}]`,
    );
  }

  if (dryRun) {
    console.log("\n--dry-run: nothing written.");
    await prisma.$disconnect();
    return;
  }

  assertRemoteWriteAllowed({
    script: "fix-cami-surnames-principiantes.ts",
    action: `rename ${teams.length} Principiantes female player(s) to their full surnames`,
  });

  const backupPath = join(
    process.env.TEMP || tmpdir(),
    `cami-surnames-principiantes-backup-${Date.now()}.json`,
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
          name: renameTeamName(team.name, team.maleName, team.femaleName ?? ""),
          femaleName: FULL_NAMES[team.femaleName ?? ""],
        },
      }),
    ),
  );

  const remaining = await prisma.team.count({
    where: {
      etapa: { circuit: CIRCUIT, season: SEASON },
      femaleName: { in: Object.keys(FULL_NAMES) },
    },
  });
  console.log(`\nUpdated ${teams.length} row(s). Remaining short-name rows: ${remaining}.`);

  await prisma.$disconnect();
}

main().catch((err) => {
  console.error("FAILED:", err);
  process.exit(1);
});
