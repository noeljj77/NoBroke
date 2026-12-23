import { describe, expect, it } from "vitest";
import { convert, formatMoney, spokenMoney, toMinor } from "../../shared/money.ts";

describe("toMinor", () => {
  it.each([
    ["18", 1800],
    ["1,23,456", 12345600],
    ["1.5", 150],
    ["0.07", 7],
    [".5", 50],
    ["1.005", 101],
    ["19.99", 1999],
  ])("reads %s", (text, minor) => expect(toMinor(text)).toBe(minor));

  it.each(["", ".", "abc", "-5", "1.2.3"])("refuses %j", (text) => expect(toMinor(text)).toBeNull());
});

describe("convert", () => {
  it("turns dirhams into rupees and back", () => {
    const rupees = convert({ amount: 4500, currency: "AED" }, "INR", 25.2753);
    expect(rupees).toBe(113739);
    expect(convert({ amount: rupees, currency: "INR" }, "AED", 25.2753)).toBe(4500);
  });

  it("leaves an amount alone in its own currency", () => {
    expect(convert({ amount: 25001, currency: "INR" }, "INR", 25)).toBe(25001);
  });

  it.each([0, -1, Number.NaN, Infinity])("refuses a rate of %s", (rate) => {
    expect(() => convert({ amount: 1, currency: "AED" }, "INR", rate)).toThrow(RangeError);
  });
});

describe("formatMoney", () => {
  it.each([
    [12345600, "INR", "₹1,23,456"],
    [25050, "INR", "₹250.50"],
    [123450, "AED", "AED\u00a01,234.50"],
    [4500, "AED", "AED\u00a045"],
    [-1205, "AED", "−AED\u00a012.05"],
    [0, "INR", "₹0"],
  ] as const)("%i %s", (amount, currency, text) => expect(formatMoney({ amount, currency })).toBe(text));
});

it("says amounts in words", () => {
  expect(spokenMoney({ amount: 4500, currency: "AED" })).toBe("45 dirhams");
  expect(spokenMoney({ amount: -25050, currency: "INR" })).toBe("minus 250.50 rupees");
});
