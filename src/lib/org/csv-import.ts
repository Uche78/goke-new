import type { ClientFields } from "@/lib/org/client-fields";

/**
 * CSV parsing and column mapping for client import. Runs in the browser for
 * the preview; the server re-validates everything before saving.
 */

export const MAX_IMPORT_ROWS = 500;
export const MAX_IMPORT_BYTES = 1024 * 1024;

type FieldKey = keyof ClientFields;

export const IMPORT_COLUMNS: { key: FieldKey; header: string; aliases: string[] }[] = [
  { key: "firstName", header: "first_name", aliases: ["first name", "firstname", "given name", "first"] },
  { key: "lastName", header: "last_name", aliases: ["last name", "lastname", "surname", "family name", "last"] },
  { key: "email", header: "email", aliases: ["email address", "e-mail", "e mail"] },
  { key: "phone", header: "phone", aliases: ["phone number", "mobile", "telephone", "cell"] },
  { key: "countryOfOrigin", header: "country_of_origin", aliases: ["country of origin", "origin country", "home country"] },
  { key: "currentLocation", header: "current_location", aliases: ["current location", "location", "city"] },
  { key: "targetRole", header: "target_role", aliases: ["target role", "desired role", "role", "job title"] },
  { key: "notes", header: "notes", aliases: ["note", "comments"] },
];

export const IMPORT_TEMPLATE =
  IMPORT_COLUMNS.map((c) => c.header).join(",") +
  "\r\n" +
  "Amina,Yusuf,amina@example.com,+1 416 555 0100,Nigeria,\"Toronto, Canada\",Data analyst,Referred by community centre\r\n";

/** One row as typed values keyed by field, plus the spreadsheet row number (header = row 1). */
export type RawImportRow = { line: number } & Partial<Record<FieldKey, string>>;

/** RFC 4180 parser: quoted fields, escaped quotes, commas and newlines inside quotes. */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let inQuotes = false;
  const src = text.replace(/^﻿/, "");

  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (inQuotes) {
      if (ch === '"') {
        if (src[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ",") {
      row.push(field);
      field = "";
    } else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && src[i + 1] === "\n") i++;
      row.push(field);
      rows.push(row);
      row = [];
      field = "";
    } else {
      field += ch;
    }
  }
  if (field !== "" || row.length) {
    row.push(field);
    rows.push(row);
  }
  return rows;
}

const normalizeHeader = (h: string) => h.trim().toLowerCase().replace(/[_\-]+/g, " ").replace(/\s+/g, " ");

export type MappedCsv =
  | { ok: true; rows: RawImportRow[]; ignoredHeaders: string[] }
  | { ok: false; error: string };

/** Maps CSV text to rows keyed by client field. Blank lines are skipped. */
export function mapCsv(text: string): MappedCsv {
  const table = parseCsv(text).filter((r) => r.some((c) => c.trim() !== ""));
  if (table.length === 0) return { ok: false, error: "That file is empty." };

  const headers = table[0];
  const keyByIndex = headers.map((h) => {
    const n = normalizeHeader(h);
    return IMPORT_COLUMNS.find((c) => normalizeHeader(c.header) === n || c.aliases.includes(n))?.key ?? null;
  });
  if (!keyByIndex.includes("firstName")) {
    return { ok: false, error: "The file needs a first_name column. Download the template to see the expected columns." };
  }
  const dataRows = table.slice(1);
  if (dataRows.length === 0) return { ok: false, error: "The file has a header row but no clients." };
  if (dataRows.length > MAX_IMPORT_ROWS) {
    return { ok: false, error: `Import up to ${MAX_IMPORT_ROWS} clients at a time.` };
  }

  // Line numbers count every line in the file, so they match the spreadsheet
  const allLines = parseCsv(text);
  let tableIndex = 0;
  const lineNumbers: number[] = [];
  allLines.forEach((r, i) => {
    if (r.some((c) => c.trim() !== "")) {
      if (tableIndex > 0) lineNumbers.push(i + 1);
      tableIndex++;
    }
  });

  const rows = dataRows.map((cells, i) => {
    const row: RawImportRow = { line: lineNumbers[i] ?? i + 2 };
    keyByIndex.forEach((key, col) => {
      if (key && row[key] === undefined) row[key] = (cells[col] ?? "").trim();
    });
    return row;
  });

  return {
    ok: true,
    rows,
    ignoredHeaders: headers.filter((h, i) => keyByIndex[i] === null && h.trim() !== ""),
  };
}
