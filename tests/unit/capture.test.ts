import { describe, expect, it } from "vitest";
import { findTwin, readBankText, readWallet } from "../../shared/capture.ts";

// Every name and number here is made up.
const text = (change: { amount?: string; date?: string; upi?: string } = {}) =>
  `INR ${change.amount ?? "20.00"} debited
A/c no. XX0000
${change.date ?? "11-12-26, 19:20:03"}
${change.upi ?? "UPI/P2M/000000000001/EXAMPLE STORE"}
Not you? SMS BLOCKUPI Cust ID to 900000000000
Axis Bank`;
const today = "2026-12-12";

describe("bank texts", () => {
  it("reads a payment to a shop", () => {
    expect(readBankText(text(), today)).toEqual({
      ok: true,
      payment: {
        amount: 2000,
        currency: "INR",
        shop: "Example Store",
        toPerson: false,
        paidOn: "2026-12-11",
        reference: "000000000001",
      },
    });
  });

  it("knows a payment to a person, just after midnight, in India", () => {
    const reading = readBankText(text({ amount: "1,900.50", date: "12-12-26, 00:02:53", upi: "UPI/P2A/000000000002/Mr A SAMPLE" }), "2026-12-11");
    expect(reading).toMatchObject({
      ok: true,
      payment: { amount: 190050, toPerson: true, shop: "Mr A Sample", paidOn: "2026-12-12" },
    });
  });

  it("copes when the lines are joined together", () => {
    expect(readBankText(text().replaceAll("\n", " "), today)).toMatchObject({
      ok: true,
      payment: { shop: "Example Store", paidOn: "2026-12-11" },
    });
    expect(readBankText(text().replaceAll("\n", "\r\n"), today)).toMatchObject({ payment: { shop: "Example Store" } });
  });

  it("keeps slashes and symbols in a shop's name", () => {
    expect(readBankText(text({ upi: "UPI/P2M/000000000003/A/B & SONS" }), today)).toMatchObject({ payment: { shop: "A/B & Sons" } });
  });

  it("still takes a debit without UPI details, and ignores an impossible date", () => {
    expect(readBankText("INR 500.00 debited\nA/c no. XX0000\n45-19-26\nAxis Bank", today)).toMatchObject({
      ok: true,
      payment: { amount: 50000, shop: "", toPerson: false, paidOn: today, reference: null },
    });
  });

  it.each([
    "123456 is your OTP for INR 500.00 debited at EXAMPLE",
    "INR 500.00 credited\nA/c no. XX0000",
    "Your balance is INR 9,000.00",
    "INR 500.00 debited was reversed",
    "INR 499.00 will be debited on 20-12-26 for EXAMPLE",
  ])("ignores %j", (message) => expect(readBankText(message, today)).toEqual({ ok: false, reason: "ignored" }));

  it.each(["", "Hello", "INR 0.00 debited"])("cannot read %j", (message) =>
    expect(readBankText(message, today)).toEqual({ ok: false, reason: "unreadable" }),
  );
});

describe("Apple Pay", () => {
  const wallet = (amount: string, shop = "Example Cafe") => readWallet({ amount, shop }, "AED", today);

  it.each(["AED 45.00", "45.00 AED", "AED45", "AED\u00a045.00", "45.00", "د.إ.\u200f 45.00", "Dhs 45", "\u20C3 45", "AED ٤٥٫٠٠"])("reads %j", (amount) =>
    expect(wallet(amount)).toMatchObject({ ok: true, payment: { amount: 4500, currency: "AED", shop: "Example Cafe", paidOn: today } }),
  );

  it("reads rupees and thousands", () => {
    expect(wallet("₹1,250.00")).toMatchObject({ payment: { amount: 125000, currency: "INR" } });
    expect(wallet("AED 1,250.75")).toMatchObject({ payment: { amount: 125075, currency: "AED" } });
  });

  it("never guesses at other currencies or unclear amounts", () => {
    for (const amount of ["$12.00", "USD 12.00", "€9", "", "Tap to view", "AED 5 and AED 6", "AED 0.00"]) {
      expect(wallet(amount)).toEqual({ ok: false, reason: "unreadable" });
    }
  });

  it("ignores refunds and declined payments", () => {
    expect(wallet("Refund AED 45.00")).toEqual({ ok: false, reason: "ignored" });
    expect(wallet("AED 45.00 Declined")).toEqual({ ok: false, reason: "ignored" });
  });
});

it("spots a payment that was also typed in", () => {
  const payment = { id: "cap-1", amount: 4500, currency: "AED", paidOn: today } as const;
  const typed = { id: "a", amount: 4500, currency: "AED", spentOn: today } as const;
  const day = (item: { spentOn: string }) => item.spentOn;
  expect(findTwin(payment, [typed], day)).toBe(typed);
  expect(findTwin(payment, [{ ...typed, spentOn: "2026-12-11" }], day)).toBeUndefined();
  expect(findTwin(payment, [{ ...typed, id: "cap-1" }], day)).toBeUndefined();
});
