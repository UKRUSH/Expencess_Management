/**
 * src/types/database.ts must match the migrations. If this fails, run
 * `npm run db:types` and commit the result.
 */
import { readFileSync } from "node:fs";
import type { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, expect, it } from "vitest";
import { renderDatabaseTypes, TYPES_FILE } from "../../../scripts/db/generate-types.mjs";
import { createMigratedDatabase } from "../../../scripts/db/pglite.mjs";

let db: PGlite;

beforeAll(async () => {
  db = await createMigratedDatabase();
});

afterAll(async () => {
  await db?.close();
});

it("generated database types are up to date (run `npm run db:types`)", async () => {
  const expected = await renderDatabaseTypes(db);
  const actual = readFileSync(TYPES_FILE, "utf8").replace(/\r\n/g, "\n");
  expect(actual).toBe(expected);
});
