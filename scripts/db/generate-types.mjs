/**
 * Generates src/types/database.ts from the migrations (in-process PostgreSQL).
 *
 * Row / Insert / Update / Relationships per table. Types describe what the
 * Neon drivers (pg, @neondatabase/serverless) return for each column.
 *
 * Usage: npm run db:types
 * tests/integration/db/types.test.ts fails if the committed file is stale.
 */
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { createMigratedDatabase, ROOT } from "./pglite.mjs";

export const TYPES_FILE = join(ROOT, "src", "types", "database.ts");

/**
 * PostgreSQL type -> TypeScript type, matching what the pg-protocol drivers
 * return. int8 (bigint) arrives as a decimal STRING: exact, never a float.
 * Convert money with minorFromJson() from src/lib/money.
 */
const TYPE_MAP = {
  uuid: "string",
  text: "string",
  varchar: "string",
  bpchar: "string",
  date: "string",
  timestamptz: "string",
  timestamp: "string",
  int2: "number",
  int4: "number",
  int8: "string",
  numeric: "number",
  float4: "number",
  float8: "number",
  bool: "boolean",
  json: "Json",
  jsonb: "Json",
};

async function introspect(db) {
  const tables = (
    await db.query(`
      select c.relname as table_name
      from pg_class c join pg_namespace n on n.oid = c.relnamespace
      where n.nspname = 'public' and c.relkind = 'r'
      order by c.relname`)
  ).rows.map((r) => r.table_name);

  const columns = (
    await db.query(`
      select c.relname as table_name, a.attname as column_name, t.typname as type_name,
             not a.attnotnull as nullable, a.atthasdef as has_default,
             a.attidentity as identity, a.attgenerated as generated
      from pg_attribute a
      join pg_class c on c.oid = a.attrelid
      join pg_namespace n on n.oid = c.relnamespace
      join pg_type t on t.oid = a.atttypid
      where n.nspname = 'public' and c.relkind = 'r' and a.attnum > 0 and not a.attisdropped
      order by c.relname, a.attname`)
  ).rows;

  // Foreign keys between public tables.
  const relationships = (
    await db.query(`
      select con.conname as name, src.relname as table_name, dst.relname as referenced_table,
             array(select att.attname from unnest(con.conkey) with ordinality k(attnum, ord)
                   join pg_attribute att on att.attrelid = con.conrelid and att.attnum = k.attnum
                   order by k.ord) as columns,
             array(select att.attname from unnest(con.confkey) with ordinality k(attnum, ord)
                   join pg_attribute att on att.attrelid = con.confrelid and att.attnum = k.attnum
                   order by k.ord) as referenced_columns,
             exists (
               select 1 from pg_index i
               where i.indrelid = con.conrelid and i.indisunique
                 and i.indpred is null
                 and (select array_agg(x order by x) from unnest(i.indkey::int2[]) x)
                     = (select array_agg(x order by x) from unnest(con.conkey) x)
             ) as one_to_one
      from pg_constraint con
      join pg_class src on src.oid = con.conrelid
      join pg_namespace sn on sn.oid = src.relnamespace
      join pg_class dst on dst.oid = con.confrelid
      join pg_namespace dn on dn.oid = dst.relnamespace
      where con.contype = 'f' and sn.nspname = 'public' and dn.nspname = 'public'
      order by src.relname, con.conname`)
  ).rows;

  return { tables, columns, relationships };
}

function tsType(column) {
  const base = TYPE_MAP[column.type_name];
  if (!base) throw new Error(`Unmapped type ${column.type_name} (${column.table_name}.${column.column_name})`);
  return column.nullable ? `${base} | null` : base;
}

const list = (items) => `[${items.map((i) => JSON.stringify(i)).join(", ")}]`;

function renderTable(name, columns, relationships) {
  const row = columns.map((c) => `          ${c.column_name}: ${tsType(c)}`);

  const insert = columns.map((c) => {
    if (c.identity === "a" || c.generated === "s") return `          ${c.column_name}?: never`;
    const optional = c.nullable || c.has_default || c.identity === "d";
    return `          ${c.column_name}${optional ? "?" : ""}: ${tsType(c)}`;
  });

  const update = columns.map((c) =>
    c.identity === "a" || c.generated === "s"
      ? `          ${c.column_name}?: never`
      : `          ${c.column_name}?: ${tsType(c)}`,
  );

  const rels = relationships.map(
    (r) => `          {
            foreignKeyName: ${JSON.stringify(r.name)}
            columns: ${list(r.columns)}
            isOneToOne: ${r.one_to_one}
            referencedRelation: ${JSON.stringify(r.referenced_table)}
            referencedColumns: ${list(r.referenced_columns)}
          },`,
  );

  return `      ${name}: {
        Row: {
${row.join("\n")}
        }
        Insert: {
${insert.join("\n")}
        }
        Update: {
${update.join("\n")}
        }
        Relationships: ${rels.length ? `[\n${rels.join("\n")}\n        ]` : "[]"}
      }`;
}

/** Render the full database.ts source from a migrated database. */
export async function renderDatabaseTypes(db) {
  const { tables, columns, relationships } = await introspect(db);
  const body = tables
    .map((t) =>
      renderTable(
        t,
        columns.filter((c) => c.table_name === t),
        relationships.filter((r) => r.table_name === t),
      ),
    )
    .join("\n");

  return `/**
 * GENERATED FILE: do not edit by hand. Run \`npm run db:types\`.
 * Source: db/migrations (introspected with scripts/db/generate-types.mjs).
 *
 * bigint (int8) columns are \`string\`: the Neon/pg drivers return them as exact
 * decimal strings. Convert money with minorFromJson() (src/lib/money).
 */

export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[]

export type Database = {
  public: {
    Tables: {
${body}
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      [_ in never]: never
    }
    Enums: {
      [_ in never]: never
    }
    CompositeTypes: {
      [_ in never]: never
    }
  }
}

type PublicSchema = Database["public"]

export type Tables<T extends keyof PublicSchema["Tables"]> =
  PublicSchema["Tables"][T]["Row"]
export type TablesInsert<T extends keyof PublicSchema["Tables"]> =
  PublicSchema["Tables"][T]["Insert"]
export type TablesUpdate<T extends keyof PublicSchema["Tables"]> =
  PublicSchema["Tables"][T]["Update"]
`;
}

async function main() {
  const db = await createMigratedDatabase();
  try {
    writeFileSync(TYPES_FILE, await renderDatabaseTypes(db));
    console.log(`Wrote ${TYPES_FILE}`);
  } finally {
    await db.close();
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  await main();
}
