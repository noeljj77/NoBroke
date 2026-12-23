import { describe, expect, it } from "vitest";
import { toCsv, toRestore } from "../../shared/backup.ts";
import type { Expense } from "../../shared/schemas.ts";
import { findUsuals } from "../../shared/usuals.ts";

const expense = (change: Partial<Expense> = {}): Expense => ({
  id: "expense-0001",
  kind: "spend",
  amount: 200,
  currency: "AED",
  rate: 25,
  category: "Food",
  note: "karak",
  spentOn: "2026-12-20",
  pace: "normal",
  refundOf: null,
  owed: 0,
  owedBy: "",
  subscriptionId: null,
  updatedAt: 1,
  deleted: false,
  ...change,
});

describe("CSV", () => {
  it("quotes notes and defuses spreadsheet formulas", () => {
    const csv = toCsv([expense({ note: 'tea, "large"' }), expense({ note: "=1+1" })]);
    expect(csv).toContain('2026-12-20,spend,2.00,AED,25,Food,"tea, ""large""",0.00,');
    expect(csv).toContain(",'=1+1,");
  });
});

describe("restoring a backup", () => {
  it("brings back what is missing and never overwrites newer changes", () => {
    const backup = [expense({ id: "missing-01" }), expense({ id: "older-0001" }), expense({ id: "newer-0001", updatedAt: 9 })];
    const current = [expense({ id: "older-0001", updatedAt: 5 }), expense({ id: "newer-0001", updatedAt: 5 })];
    expect(toRestore(backup, current, 100).map((e) => [e.id, e.updatedAt])).toEqual([
      ["missing-01", 100],
      ["newer-0001", 9],
    ]);
  });
});

describe("usual expenses", () => {
  it("offers what he bought at least three times lately", () => {
    const karak = [expense(), expense({ note: "Karak" }), expense({ spentOn: "2026-12-21" })];
    const twice = [expense({ note: "metro" }), expense({ note: "metro" })];
    const old = Array.from({ length: 5 }, () => expense({ note: "old", spentOn: "2026-10-01" }));
    const bill = Array.from({ length: 5 }, () => expense({ note: "Netflix", subscriptionId: "netflix-0001" }));
    expect(findUsuals([...karak, ...twice, ...old, ...bill], "2026-12-23")).toEqual([
      { note: "karak", amount: 200, currency: "AED", category: "Food" },
    ]);
  });
});
