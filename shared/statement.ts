import { tidyName } from "./capture.ts";
import { addDays, type Day, isDay, makeDay } from "./dates.ts";
import { type Currency, MAX_AMOUNT, toMinor } from "./money.ts";

/** One payment out of the account. Nothing else from the statement is kept. */
export interface StatementPayment {
  amount: number;
  /** Null when the statement does not say, so he is asked. */
  currency: Currency | null;
  shop: string;
  toPerson: boolean;
  paidOn: Day;
  /** The bank's own number for this payment. */
  reference: string | null;
  /** The same 12-digit number that UPI texts carry. */
  isUpi: boolean;
}

export interface Statement {
  payments: StatementPayment[];
  /** Money that came in, which is left out. */
  credits: number;
  /** Rows that look like payments but could not be read. */
  unread: number;
  currency: Currency | null;
}

type Column = "date" | "description" | "debit" | "credit" | "amount" | "balance" | "type" | "either" | "reference" | "currency";
type Columns = Partial<Record<Column, number>>;

// ---- Files with commas ----

/** Splits CSV text into rows of cells. Finds out whether it uses commas, semicolons, tabs or bars. */
export function parseCsv(text: string): string[][] {
  const source = text.replace(/^\uFEFF/, "");
  let best: string[][] = [];
  let most = 0;
  for (const mark of [",", ";", "\t", "|"]) {
    const rows = splitCells(source, mark);
    // The right one gives many rows with several cells each.
    const score = rows.filter((row) => row.length >= 3).length;
    if (score > most) [best, most] = [rows, score];
  }
  return best;
}

function splitCells(text: string, mark: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  const endRow = () => {
    row.push(cell.trim());
    if (row.some((value) => value !== "")) rows.push(row);
    row = [];
    cell = "";
  };
  for (let i = 0; i < text.length; i++) {
    const letter = text.charAt(i);
    if (quoted) {
      if (letter !== '"') cell += letter;
      else if (text.charAt(i + 1) === '"') {
        cell += '"';
        i += 1;
      } else quoted = false;
    } else if (letter === '"' && cell.trim() === "") {
      cell = "";
      quoted = true;
    } else if (letter === mark) {
      row.push(cell.trim());
      cell = "";
    } else if (letter === "\n" || letter === "\r") endRow();
    else cell += letter;
  }
  endRow();
  return rows;
}

// ---- Cells ----

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
const fullYear = (text: string) => (text.length === 2 ? 2000 : 0) + Number(text);

const NUMBER_DATE = /^(\d{1,2})[-/. ](\d{1,2})[-/. ](\d{4}|\d{2})(?!\d)/;
const DATES: [RegExp, (found: string[], monthFirst: boolean) => Day][] = [
  [/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})(?!\d)/, ([, y = "", m, d]) => makeDay(Number(y), Number(m), Number(d))],
  [NUMBER_DATE, ([, a, b, y = ""], monthFirst) => makeDay(fullYear(y), Number(monthFirst ? a : b), Number(monthFirst ? b : a))],
  [/^(\d{1,2})[-/. ]?([a-z]{3})[a-z]*[-/., ]+(\d{4}|\d{2})(?!\d)/i, ([, d, m = "", y = ""]) => makeDay(fullYear(y), MONTHS.indexOf(m.toLowerCase()) + 1, Number(d))],
  [/^([a-z]{3})[a-z]*\.? (\d{1,2}),? (\d{4})(?!\d)/i, ([, m = "", d, y = ""]) => makeDay(Number(y), MONTHS.indexOf(m.toLowerCase()) + 1, Number(d))],
];

/** The date at the start of some text, and how many letters it takes up. */
function readDate(text: string, monthFirst: boolean): { day: Day; length: number } | null {
  for (const [pattern, make] of DATES) {
    const found = pattern.exec(text);
    if (!found) continue;
    const day = make(found, monthFirst);
    if (isDay(day)) return { day, length: found[0].length };
  }
  return null;
}

/** Banks in India and the UAE put the day first, unless the file itself shows otherwise. */
function isMonthFirst(texts: string[]): boolean {
  let first = 0;
  let second = 0;
  for (const text of texts) {
    const found = NUMBER_DATE.exec(text);
    if (Number(found?.[1]) > 12) first += 1;
    if (Number(found?.[2]) > 12) second += 1;
  }
  return second > 0 && first === 0;
}

interface AmountCell {
  minor: number;
  negative: boolean;
  mark: "out" | "in" | null;
}

const CURRENCY_WORD = /INR|AED|₹|\bRs\.?|\bDHS?\b/gi;

function readAmount(cell: string): AmountCell | null {
  let text = cell.replace(CURRENCY_WORD, "").replace(/[\s'’]/g, "").replace(/[−–]/g, "-");
  const mark = /\(?(dr|cr)\.?\)?$/i.exec(text);
  if (mark) text = text.slice(0, mark.index);
  const negative = /^\(.*\)$|^-|-$/.test(text);
  text = text.replace(/^\(|\)$|^[-+]|[-+]$/g, "");
  if (!/^\d[\d,]*(?:\.\d+)?$|^\.\d+$/.test(text)) return null;
  const minor = toMinor(text);
  if (minor === null || !Number.isSafeInteger(minor)) return null;
  return { minor, negative, mark: mark ? (mark[1]?.toLowerCase() === "dr" ? "out" : "in") : null };
}

const readType = (cell: string): AmountCell["mark"] =>
  /^\W*(?:d|dr|debit|withdrawal|out|purchase)\b/i.test(cell) ? "out" : /^\W*(?:c|cr|credit|deposit|in|refund)\b/i.test(cell) ? "in" : null;

function currencyIn(text: string): Currency | null {
  const rupees = text.match(/\bINR\b|₹|\bRs\b|rupee/gi)?.length ?? 0;
  const dirhams = text.match(/\bAED\b|dirham/gi)?.length ?? 0;
  return rupees === dirhams ? null : rupees > dirhams ? "INR" : "AED";
}

// ---- Column headings ----

const HEADINGS: [Column, RegExp][] = [
  ["date", /^(?:(?:tran|trans|transaction|txn|posting|posted|post|booking|value)\s*)?(?:date|dt)\b/],
  ["currency", /^(?:currency|ccy|curr)\b/],
  ["balance", /\bbal(?:ance)?\b/],
  ["reference", /\b(?:ref|reference|chq|chqno|cheque|check|instrument|utr|id)\b/],
  ["either", /\b(?:dr|debit)\b.*\b(?:cr|credit)\b|\b(?:cr|credit)\b.*\b(?:dr|debit)\b/],
  ["debit", /\b(?:dr|debits?|withdrawals?|withdrawn|paid out|money out)\b/],
  ["credit", /\b(?:cr|credits?|deposits?|paid in|money in)\b/],
  ["amount", /\b(?:amount|amt)\b/],
  ["type", /^(?:(?:transaction|txn|tran)\s+)?type\b/],
  ["description", /\b(?:particulars?|narration|descriptions?|details|remarks|merchant|payee|transaction)\b/],
];

/** Works out what each column holds from its heading, or null if this row is not the headings. */
function readHeadings(cells: string[]): Columns | null {
  const columns: Columns = {};
  cells.forEach((cell, index) => {
    const words = cell.toLowerCase().replace(/[^a-z]+/g, " ").trim();
    if (words === "" || words.length > 45) return;
    const column = HEADINGS.find(([, pattern]) => pattern.test(words))?.[0];
    if (!column) return;
    // The day he paid is better than the day the bank counted it.
    const better = column === "date" && /^value/.test(cells[columns.date ?? -1]?.toLowerCase() ?? "");
    if (columns[column] === undefined || better) columns[column] = index;
  });
  const { date, description, debit, amount, either } = columns;
  const isTable = date !== undefined && description !== undefined && (debit ?? amount ?? either) !== undefined;
  return isTable ? columns : null;
}

// ---- Who was paid ----

const BANK_WORDS =
  /^(?:upi|p2m|p2a|p2p|p2v|dr|cr|imps|neft|rtgs|ach|nach|ecs|mmt|inb|inft|ib|mb|mob|pos|ecom|pur|purchase|pos purchase|card|debit card|visa|mastercard|rupay|to|by|to transfer|by transfer|transfer|trf|payment|bank transfer|pay|paid via .*|collect|sent|na|null|\w)$/i;
const CASH = /\b(?:atm|nfs|cash\s*(?:wdl|withdrawal|wd)|atw|nwd|eaw)\b/i;

/** Takes the shop or person out of the bank's own line, without any account or card digits. */
export function readPayee(line: string): { shop: string; toPerson: boolean; reference: string | null; isUpi: boolean } {
  const text = line.replace(/\s+/g, " ").trim();
  const isUpi = /\bUPI\b/i.test(text);
  const upi = isUpi ? /(?<!\d)\d{12}(?!\d)/.exec(text)?.[0] : undefined;
  const rest = { toPerson: /\bP2[AP]\b/i.test(text), reference: upi ?? null, isUpi: upi !== undefined };
  if (CASH.test(text) && !isUpi) return { ...rest, shop: "Cash withdrawal", toPerson: false };
  const clean = (part: string) =>
    part
      .replace(/\S*@\S*/g, " ")
      // A card or account number, even with some of it hidden.
      .replace(/\b[X*]*\d*[X*]{2,}[\dX*]*|[*]+\d+/gi, " ")
      .replace(/\b\d{1,2}[-/.]\d{1,2}[-/.]\d{2,4}\b/g, " ")
      .replace(/\b[\d,]+\.\d{2}\b(?:\s*,?\s*(?:AED|INR))?/gi, " ")
      .replace(/\b[A-Z]{4}0[A-Z0-9]{6}\b/g, " ")
      .replace(/\b(?=\w*\d{4})\w+\b/g, " ")
      .replace(/^(?:\s*(?:POS|ECOM|PURCHASE|PUR|DEBIT|CARD|NO|TRANSACTION|AT|TO|TRANSFER|PAYMENT|ON)\b[\s.,:-]*)+/i, "")
      .replace(/\s+/g, " ")
      .replace(/^[\s\-–:,.*#]+|[\s\-–:,*#]+$/g, "");
  // UPI and transfer lines are lists split by slashes or dashes. The name is the first part that is not bank wording.
  const parts = /\//.test(text) ? text.split("/") : /^(?:UPI|IMPS|NEFT|RTGS|POS)\b.*-/i.test(text) ? text.split("-") : [text];
  const name = parts.map(clean).find((part) => /\p{L}{2}/u.test(part) && !BANK_WORDS.test(part)) ?? "";
  return { ...rest, shop: tidyName(name) };
}

// ---- Rows ----

/** Which way each amount went, worked out from the running balance. Null where it does not add up. */
function readBalances(rows: { minor: number; balance: number | null }[]): ("out" | "in" | null)[] | null {
  const read = (step: 1 | -1) =>
    rows.map(({ minor, balance }, i) => {
      const before = rows[i - step]?.balance ?? null;
      if (before === null || balance === null) return null;
      return balance - before === minor ? "in" : before - balance === minor ? "out" : null;
    });
  // Some statements put the newest payment first.
  const known = (list: unknown[]) => list.filter((way) => way !== null).length;
  const [down, up] = [read(1), read(-1)];
  const best = known(up) > known(down) ? up : down;
  return rows.length > 2 && known(best) >= (rows.length - 1) * 0.8 ? best : null;
}

/** Reads a table of cells that has a row of headings somewhere near the top. Null if there is no such table. */
export function readTable(rows: string[][], today: Day): Statement | null {
  const start = rows.findIndex((row) => readHeadings(row) !== null);
  const columns = readHeadings(rows[start] ?? []);
  if (!columns) return null;
  const headings = rows[start]?.join("|");
  const body = rows.slice(start + 1).filter((row) => row.join("|") !== headings);
  const cell = (row: string[], column: Column) => row[columns[column] ?? -1] ?? "";

  // "Debit/Credit" can hold the words, or the amounts.
  if (columns.either !== undefined) {
    const hasAmounts = body.some((row) => readAmount(cell(row, "either")) !== null);
    if (columns[hasAmounts ? "amount" : "type"] === undefined) columns[hasAmounts ? "amount" : "type"] = columns.either;
  }
  const monthFirst = isMonthFirst(body.map((row) => cell(row, "date")));

  const found: { day: Day; text: string; reference: string; currency: string; minor: number; way: "out" | "in" | null; negative: boolean; balance: number | null }[] = [];
  let unread = 0;
  for (const row of body) {
    const text = cell(row, "description");
    const date = readDate(cell(row, "date"), monthFirst);
    const [debit, credit, amount] = [readAmount(cell(row, "debit")), readAmount(cell(row, "credit")), readAmount(cell(row, "amount"))];
    const out = debit && debit.minor > 0 ? debit : null;
    const into = credit && credit.minor > 0 ? credit : null;
    const either = amount && amount.minor > 0 ? amount : null;
    const money = out ?? into ?? either;
    if (!date) {
      const last = found.at(-1);
      // A long description can carry on in the next row.
      if (text && row.every((value, i) => value === "" || i === columns.description) && last) last.text = join(last.text, text);
      else if (text && money && !/\b(?:total|balance|b\/f|c\/f|brought|carried)\b/i.test(row.join(" "))) unread += 1;
      continue;
    }
    if (!money) {
      if (!/\b(?:balance|b\/f|c\/f|brought|carried)\b/i.test(text)) unread += 1;
      continue;
    }
    if ((out && into) || money.minor > MAX_AMOUNT || date.day > addDays(today, 1)) {
      unread += 1;
      continue;
    }
    const balance = readAmount(cell(row, "balance"));
    found.push({
      day: date.day,
      text,
      reference: cell(row, "reference"),
      currency: cell(row, "currency"),
      minor: money.minor,
      way: out ? "out" : into ? "in" : (money.mark ?? readType(cell(row, "type"))),
      negative: money.negative,
      balance: balance && (balance.negative || balance.mark === "out" ? -balance.minor : balance.minor),
    });
  }

  const balances = readBalances(found);
  const unsure = found.filter((row, i) => (balances?.[i] ?? row.way) === null);
  // With only a sign to go on: most lines in any statement are money going out.
  const outIsNegative = unsure.filter((row) => row.negative).length * 2 >= unsure.length;
  const mixed = unsure.some((row) => row.negative) || balances === null;
  const heading = currencyIn(rows[start]?.join(" ") ?? "");

  const payments: StatementPayment[] = [];
  const back: string[] = [];
  let credits = 0;
  found.forEach((row, i) => {
    const way = balances?.[i] ?? row.way ?? (mixed ? (row.negative === outIsNegative ? "out" : "in") : null);
    const payee = readPayee(row.text);
    if (way === null) unread += 1;
    else if (way === "in") {
      credits += 1;
      if (payee.reference) back.push(`${payee.reference}|${row.minor}`);
    } else {
      const named = row.currency === "" ? heading : currencyIn(row.currency);
      if (row.currency !== "" && named === null) {
        unread += 1;
        return;
      }
      const own = /^(?=.*\d)[\w-]{6,}$/.test(row.reference) ? row.reference : null;
      payments.push({ ...payee, reference: payee.reference ?? own, amount: row.minor, currency: named, paidOn: row.day });
    }
  });
  // A UPI payment that failed comes straight back under the same number, so neither side is spending.
  const kept = payments.filter((payment) => {
    const at = payment.isUpi ? back.indexOf(`${payment.reference}|${payment.amount}`) : -1;
    if (at >= 0) back.splice(at, 1);
    return at < 0;
  });
  return { payments: kept, credits, unread, currency: heading ?? currencyIn(rows.flat().join(" ")) };
}

/** A line broken in the middle of a long number, or after a slash, had no space there. */
const join = (a: string, b: string) => (a === "" ? b : b === "" ? a : /\d$/.test(a) && /^\d/.test(b) ? a + b : /[/@-]$/.test(a) || /^[/@]/.test(b) ? a + b : `${a} ${b}`);

// ---- PDF pages ----

/** Some text on a page. `y` grows upwards, as PDFs measure it. */
export interface Piece {
  text: string;
  x: number;
  y: number;
  width: number;
  height: number;
}

interface Line {
  y: number;
  height: number;
  pieces: Piece[];
}

const MONEY = /^\(?[-−]?(?:(?:INR|AED|₹|Rs\.?)\s?)?\d[\d,]*\.\d{2}\)?-?(?:\s?\(?(?:dr|cr)\.?\)?)?$/i;

/** Puts the pieces of a page back into lines, and joins those that belong to the same cell. */
function toLines(page: Piece[]): Line[] {
  const lines: Line[] = [];
  const pieces = page.filter((piece) => piece.text.trim() !== "").sort((a, b) => b.y - a.y || a.x - b.x);
  for (const piece of pieces) {
    const line = lines.at(-1);
    if (line && line.y - piece.y <= Math.max(piece.height, line.height) * 0.45) line.pieces.push(piece);
    else lines.push({ y: piece.y, height: piece.height || 8, pieces: [piece] });
  }
  for (const line of lines) {
    const cells: Piece[] = [];
    for (const piece of line.pieces.flatMap(splitWide).sort((a, b) => a.x - b.x)) {
      const last = cells.at(-1);
      const gap = last ? piece.x - (last.x + last.width) : Infinity;
      const apart = [piece.text, last?.text ?? ""].some((text) => MONEY.test(text.trim()) || readDate(text.trim(), false)?.length === text.trim().length);
      if (last && gap < line.height * (apart ? 0.12 : 0.7)) {
        last.text = `${last.text}${gap > line.height * 0.12 ? " " : ""}${piece.text}`;
        last.width = piece.x + piece.width - last.x;
      } else cells.push({ ...piece });
    }
    line.pieces = cells.map((piece) => ({ ...piece, text: piece.text.trim() }));
  }
  return lines;
}

/** Some PDFs draw a whole row as one piece, with spaces to line it up. */
function splitWide(piece: Piece): Piece[] {
  if (!/\S\s{2,}\S/.test(piece.text)) return [piece];
  const each = piece.width / piece.text.length;
  return [...piece.text.matchAll(/\S+(?:\s\S+)*/g)].map((part) => ({
    ...piece,
    text: part[0],
    x: piece.x + part.index * each,
    width: part[0].length * each,
  }));
}

interface Heading extends Piece {
  column: Column;
}

/** Headings can be written over two or three lines, such as "Withdrawal" above "Amount". */
function findHeadings(lines: Line[], at: number): { headings: Heading[]; used: number } | null {
  for (let used = 1; used <= 3; used++) {
    const group = lines.slice(at, at + used);
    if (group.length < used) return null;
    const cells: Piece[] = [];
    for (const piece of group.flatMap((line) => line.pieces)) {
      const same = cells.find((cell) => piece.x < cell.x + cell.width && cell.x < piece.x + piece.width);
      if (!same) cells.push({ ...piece });
      else {
        same.text += ` ${piece.text}`;
        const right = Math.max(same.x + same.width, piece.x + piece.width);
        same.x = Math.min(same.x, piece.x);
        same.width = right - same.x;
      }
    }
    const columns = readHeadings(cells.map((cell) => cell.text));
    if (columns) {
      const headings = Object.entries(columns).flatMap(([column, index]) => {
        const cell = cells[index];
        return cell ? [{ ...cell, column: column as Column }] : [];
      });
      return { headings, used };
    }
  }
  return null;
}

const NUMERIC: Column[] = ["debit", "credit", "amount", "either", "balance"];

function nearest(piece: Piece, headings: Heading[]): Heading | undefined {
  const distance = (h: Heading) =>
    Math.min(Math.abs(piece.x + piece.width - h.x - h.width), Math.abs(piece.x + piece.width / 2 - h.x - h.width / 2), Math.abs(piece.x - h.x));
  return headings.reduce<Heading | undefined>((best, h) => (!best || distance(h) < distance(best) ? h : best), undefined);
}

/** Turns PDF pages into the same table a CSV gives, using where each piece sits under the headings. */
export function readPages(pages: Piece[][], today: Day): Statement | null {
  const all = pages.map(toLines);
  let headings: Heading[] | null = null;
  const order: Column[] = ["date", "description", "debit", "credit", "amount", "balance", "type", "reference", "currency"];
  const table: string[][] = [];

  for (const lines of all) {
    interface Row {
      cells: Map<Column, string>;
      y: number;
      /** Words written higher than its date. */
      above: string;
    }
    const rows: Row[] = [];
    const loose: { text: string; y: number; height: number }[] = [];
    let top: number | null = null;
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      if (!line) continue;
      const found = findHeadings(lines, i);
      if (found) {
        headings = found.headings;
        i += found.used - 1;
        top = lines[i]?.y ?? line.y;
        continue;
      }
      if (!headings) continue;
      const cells = new Map<Column, string>();
      const put = (column: Column, text: string) => cells.set(column, join(cells.get(column) ?? "", text));
      const numeric = headings.filter((h) => NUMERIC.includes(h.column));
      let afterMoney: Column | null = null;
      for (const [index, piece] of line.pieces.entries()) {
        let { text } = piece;
        const date = readDate(text, false) ?? readDate(text, true);
        if (date && !cells.has("description")) {
          // A second date is the bank's own, unless the headings say it comes first.
          const heading = nearest(piece, headings.filter((h) => h.column === "date"));
          const nextDate = line.pieces.slice(index + 1).find((other) => readDate(other.text, false) ?? readDate(other.text, true));
          const isLater = heading && nextDate && Math.abs(nextDate.x - heading.x) < Math.abs(piece.x - heading.x);
          if (!cells.has("date") && !isLater) cells.set("date", text.slice(0, date.length));
          text = text.slice(date.length).trim();
          if (text === "" || /^\d{1,2}:\d{2}/.test(text)) continue;
        }
        if (MONEY.test(text)) {
          const column: Column = nearest(piece, numeric)?.column ?? "amount";
          put(column, text);
          afterMoney = column;
        } else if (afterMoney && /^\(?(?:dr|cr)\.?\)?$/i.test(text)) {
          if (headings.some((h) => h.column === "type")) put("type", text);
          else put(afterMoney, text);
        } else if (/^(?:dr|cr|debit|credit)$/i.test(text)) put("type", text);
        // Anything after the amounts is a branch code or similar.
        else if (!afterMoney) put("description", text);
      }
      if (cells.has("date")) rows.push({ cells, y: line.y, above: "" });
      else if (cells.has("description") && afterMoney === null) loose.push({ text: cells.get("description") ?? "", y: line.y, height: line.height });
      else if (afterMoney) rows.push({ cells, y: line.y, above: "" });
    }

    // Some banks line the date up with the middle of a long description, so words can sit above it too.
    // The widest gap between two dated lines shows where one payment ends and the next begins.
    const centred = rows[0] !== undefined && loose.some((line) => line.y > (rows[0]?.y ?? 0));
    for (let i = -1; i < rows.length; i++) {
      const above = rows[i];
      const below = rows[i + 1];
      const start = above?.y ?? top ?? Infinity;
      const between = loose.filter((line) => line.y < start && line.y > (below?.y ?? -Infinity));
      if (between.length === 0) continue;
      const stops = [start, ...between.map((line) => line.y), ...(below ? [below.y] : [])];
      const gaps = stops.slice(1).map((y, n) => (stops[n] ?? 0) - y);
      const widest = Math.max(...gaps);
      let cut = below ? gaps.lastIndexOf(widest) : between.length;
      if (below && widest < Math.min(...gaps) * 1.2) cut = centred ? Math.floor(between.length / 2) : between.length;
      between.forEach((line, n) => {
        const near = line.height * 2.2;
        if (n >= cut) {
          if (below && (gaps[n + 1] ?? 0) < near) below.above = join(below.above, line.text);
        } else if (above && gaps.slice(0, n + 1).every((gap) => gap < near)) {
          above.cells.set("description", join(above.cells.get("description") ?? "", line.text));
        }
      });
    }
    for (const row of rows) {
      row.cells.set("description", join(row.above, row.cells.get("description") ?? ""));
      table.push(order.map((column) => row.cells.get(column) ?? (column === "amount" ? (row.cells.get("either") ?? "") : "")));
    }
  }
  if (!headings) return null;
  const present = new Set<Column>(headings.map((h) => (h.column === "either" ? "amount" : h.column)));
  const names = order.map((column) => (present.has(column) || column === "type" ? column : ""));
  const statement = readTable([names, ...table], today);
  return statement && { ...statement, currency: currencyIn(headings.map((h) => h.text).join(" ")) ?? currencyIn(pages.flat().map((piece) => piece.text).join(" ")) };
}
