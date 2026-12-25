import { describe, expect, it } from "vitest";
import { guessCategory, wordToRemember } from "../../shared/categories.ts";
import { parseQuickAdd } from "../../shared/quick-add.ts";

const context = { currency: "AED", today: "2026-12-23" } as const;
const read = (text: string, extra = {}) => parseQuickAdd(text, { ...context, ...extra });

describe("quick add", () => {
  it.each([
    ["18 shawarma", 1800, "AED", "Food", "shawarma", "2026-12-23"],
    ["₹250 biryani", 25000, "INR", "Food", "biryani", "2026-12-23"],
    ["45 aed careem yesterday", 4500, "AED", "Transport", "careem", "2026-12-22"],
    ["2.5k inr shoes", 250000, "INR", "Shopping", "shoes", "2026-12-23"],
    ["ps5 game 200", 20000, "AED", "Fun", "ps5 game", "2026-12-23"],
    ["lulu 1,23,456.50 rs", 12345650, "INR", "Groceries", "lulu", "2026-12-23"],
    ["7up 3", 300, "AED", "Other", "7up", "2026-12-23"],
    ["day before yesterday 12 metro", 1200, "AED", "Transport", "metro", "2026-12-21"],
    ["dinner - 90", 9000, "AED", "Food", "dinner", "2026-12-23"],
  ])("%s", (text, amount, currency, category, note, day) => {
    expect(read(text)).toMatchObject({ ok: true, kind: "spend", amount, currency, category, note, day });
  });

  it.each(["₹99", "rs 99", "rs.99", "Rs99", "inr 99", "99 rupees", "99rs", "99 INR", "99₹"])(
    "reads %s as rupees",
    (text) => expect(read(text)).toMatchObject({ ok: true, amount: 9900, currency: "INR", note: "" }),
  );

  it.each(["aed 99", "99aed", "dh 99", "99 dhs", "dhs.99", "99 dirhams", "AED99"])(
    "reads %s as dirhams",
    (text) =>
      expect(read(text, { currency: "INR" })).toMatchObject({ ok: true, amount: 9900, currency: "AED", note: "" }),
  );

  it("does not mistake the start of a word for a currency or a thousand", () => {
    expect(read("20 dhokla")).toMatchObject({ amount: 2000, note: "dhokla" });
    expect(read("20 kebab")).toMatchObject({ amount: 2000, note: "kebab" });
  });

  it.each([
    ["2 lakh car", 20000000, "car"],
    ["rs 1.5 lakh rent", 15000000, "rent"],
    ["1.234 lac inr bike", 12340000, "bike"],
    ["1 crore house", 1000000000, "house"],
    ["1.2345k desk", 123450, "desk"],
  ])("counts the zeros in %s", (text, amount, note) => expect(read(text)).toMatchObject({ ok: true, amount, note }));

  it("is not confused by words that only look like lakh or crore", () => {
    expect(read("20 crab")).toMatchObject({ amount: 2000, note: "crab" });
    expect(read("30 lace")).toMatchObject({ amount: 3000, note: "lace" });
  });

  it.each(["$1,000.50 laptop", "20 usd game", "€15 lunch", "game 20 dollars", "steam $20 card 75", "2 lakh usd car"])("does not save %s as dirhams", (text) =>
    expect(read(text)).toEqual({ ok: false, problem: "other-currency" }),
  );
  it("still takes a rupee or dirham amount beside another currency", () => {
    expect(read("$5 steam card 20 aed")).toMatchObject({ ok: true, amount: 2000, currency: "AED" });
    expect(read("caesar 20 salad")).toMatchObject({ ok: true, amount: 2000 });
  });

  it("uses the last number, and can swap to another", () => {
    expect(read("2 coffee 30")).toMatchObject({ amount: 3000, note: "2 coffee", choices: 2, choice: 1 });
    expect(read("2 coffee 30", { choice: 0 })).toMatchObject({ amount: 200, note: "coffee 30" });
  });

  it("prefers a number with a currency", () => {
    expect(read("aed 30 coffee 2")).toMatchObject({ amount: 3000, note: "coffee 2" });
  });

  it("recognises money coming back", () => {
    expect(read("refund 80 zara")).toMatchObject({ kind: "refund", amount: 8000, note: "zara" });
    expect(read("Rahul paid me back ₹500")).toMatchObject({ kind: "payback", currency: "INR", note: "Rahul" });
  });

  it.each([
    ["", "empty"],
    ["   ", "empty"],
    ["shawarma", "no-amount"],
    ["ps5", "no-amount"],
    ["?!", "no-amount"],
    ["0 tea", "zero"],
    ["-5 tea", "negative"],
    ["-₹5 tea", "negative"],
    ["99999999999 house", "too-large"],
  ])("explains what is wrong with %j", (text, problem) => {
    expect(read(text)).toEqual({ ok: false, problem });
  });
});

describe("categories", () => {
  it("lets a correction win from then on", () => {
    expect(guessCategory("mess dinner")).toBe("Food");
    expect(guessCategory("mess dinner", { mess: "Bills" })).toBe("Bills");
    expect(read("40 mess", { rules: { mess: "Bills" } })).toMatchObject({ category: "Bills" });
  });

  it("is not confused by words that JavaScript objects already know", () => {
    expect(guessCategory("constructor")).toBe("Other");
  });

  it("picks a useful word to remember", () => {
    expect(wordToRemember("the careem home")).toBe("careem");
    expect(wordToRemember("for Asha")).toBe("asha");
    expect(wordToRemember("2")).toBeNull();
  });
});
