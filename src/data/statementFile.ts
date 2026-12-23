import type { Day } from "../../shared/dates.ts";
import { parseCsv, readPages, readTable, type Statement } from "../../shared/statement.ts";

export type FileReading =
  | { ok: true; statement: Statement }
  | { ok: false; problem: "locked" | "wrong-password" | "spreadsheet" | "picture" | "unknown" | "no-reader" | "too-big" | "empty" };

const BIGGEST = 15 * 1024 * 1024;
const startsWith = (data: Uint8Array, ...first: number[]) => first.every((byte, i) => data[i] === byte);

/** Older bank systems do not always write UTF-8. */
function toText(data: Uint8Array): string {
  if (startsWith(data, 0xff, 0xfe)) return new TextDecoder("utf-16le").decode(data);
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(data);
  } catch {
    return new TextDecoder("windows-1252").decode(data);
  }
}

/** Reads a statement on this device. Nothing in the file is sent anywhere. */
export async function readStatementFile(file: Blob, password: string, today: Day): Promise<FileReading> {
  if (file.size > BIGGEST) return { ok: false, problem: "too-big" };
  const data = new Uint8Array(await file.arrayBuffer());
  // Excel files are zip files, or the older kind before 2007.
  if (startsWith(data, 0x50, 0x4b) || startsWith(data, 0xd0, 0xcf)) return { ok: false, problem: "spreadsheet" };

  let statement: Statement | null;
  if (new TextDecoder("latin1").decode(data.subarray(0, 1024)).includes("%PDF-")) {
    const reader = await import("./pdf.ts").catch(() => null);
    if (!reader) return { ok: false, problem: "no-reader" };
    const pages = await reader.readPdf(data, password);
    if (typeof pages === "string") return { ok: false, problem: pages };
    if (pages.every((page) => page.length === 0)) return { ok: false, problem: "picture" };
    statement = readPages(pages, today);
  } else {
    statement = readTable(parseCsv(toText(data)), today);
  }
  if (!statement) return { ok: false, problem: "unknown" };
  return statement.payments.length === 0 ? { ok: false, problem: "empty" } : { ok: true, statement };
}
