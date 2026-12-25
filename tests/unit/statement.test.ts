import { describe, expect, test } from "vitest";
import { parseCsv, type Piece, readPages, readPayee, readTable } from "../../shared/statement.ts";

// Every statement here is made up. The layouts follow what banks publish, not a real export.
const TODAY = "2026-12-18";
const read = (text: string) => {
  const statement = readTable(parseCsv(text), TODAY);
  if (!statement) throw new Error("No table was found.");
  return statement;
};
const brief = (text: string) => read(text).payments.map((p) => [p.paidOn, p.amount, p.currency, p.shop]);

describe("CSV", () => {
  test("splits quotes, commas inside quotes and doubled quotes", () => {
    expect(parseCsv('\uFEFFa,"b, ""c""",d\r\n\r\n1,"two\nlines",3\n')).toEqual([["a", 'b, "c"', "d"], ["1", "two\nlines", "3"]]);
  });
  test.each([[";"], ["\t"], ["|"]])("finds out that cells are split by %j", (mark) => {
    expect(parseCsv(`a,x${mark}b${mark}c\n1${mark}2${mark}3`)).toEqual([["a,x", "b", "c"], ["1", "2", "3"]]);
  });

  test("an account statement with lines above the table, debits, credits and a balance", () => {
    const statement = read(`Name :- SAMPLE PERSON,,,,,,
Account No :- 000000000000,,,,,,
Statement in INR from 01-11-2026 to 30-11-2026,,,,,,
Tran Date,CHQNO,PARTICULARS,DR,CR,BAL,SOL
01-11-2026,,UPI/P2M/000000000001/EXAMPLE STORE/UPI/SAMPLE BANK,20.00,,"1,980.00",001
02-11-2026,,NEFT/SMPL0000000001/SAMPLE EMPLOYER,,"5,000.00","6,980.00",001
12-11-2026,,UPI/P2A/000000000002/Mr A Sample/rent/SAMPLE BANK,"1,500.50",,"5,479.50",001
13-11-2026,,ATM-CASH/EXAMPLE ROAD/131126,500,,"4,979.50",001
,,TOTAL,"2,020.50","5,000.00",,`);
    expect(statement).toMatchObject({ credits: 1, unread: 0, currency: "INR" });
    expect(statement.payments).toEqual([
      { paidOn: "2026-11-01", amount: 2000, currency: null, shop: "Example Store", toPerson: false, reference: "000000000001", isUpi: true },
      { paidOn: "2026-11-12", amount: 150050, currency: null, shop: "Mr A Sample", toPerson: true, reference: "000000000002", isUpi: true },
      { paidOn: "2026-11-13", amount: 50000, currency: null, shop: "Cash withdrawal", toPerson: false, reference: null, isUpi: false },
    ]);
  });

  test("a decimal comma is left for him to read, not made 100 times bigger", () => {
    const statement = read('Date,Description,Debit (AED)\n05/11/2026,EXAMPLE CAFE,"12,50"\n06/11/2026,EXAMPLE MARKET,"1,250.00"');
    expect(statement).toMatchObject({ unread: 1 });
    expect(statement.payments.map((p) => p.amount)).toEqual([125000]);
  });

  test("one amount column with a debit or credit column beside it", () => {
    expect(brief("Date,Description,Amount (AED),Dr/Cr\n05/11/2026,EXAMPLE MARKET,45.00,DR\n06/11/2026,SALARY,900.00,CR")).toEqual([["2026-11-05", 4500, "AED", "Example Market"]]);
  });
  test("Dr and Cr written after the amount", () => {
    expect(brief("Transaction Date;Details;Amount\n5 Nov 2026;Example Cafe;12.50 Dr\n6 Nov 2026;Top up;50.00 Cr")).toEqual([["2026-11-05", 1250, null, "Example Cafe"]]);
  });
  test("minus for money going out", () => {
    expect(brief("Date,Description,Amount\n2026-11-05,Example Cafe,-12.50\n2026-11-06,Example Shop,-3\n2026-11-07,Salary,900")).toEqual([
      ["2026-11-05", 1250, null, "Example Cafe"],
      ["2026-11-06", 300, null, "Example Shop"],
    ]);
  });
  test("a card statement, where buying is a plus and paying the card is a minus", () => {
    expect(brief("Date,Merchant,Amount\n2026-11-05,Example Cafe,12.50\n2026-11-06,Example Shop,3\n2026-11-07,PAYMENT THANK YOU,-900").map((p) => p[1])).toEqual([1250, 300]);
  });
  test("no signs at all, so the balance decides, whichever way round the rows are", () => {
    const rows = ["2026-11-05,Example Cafe,10,90", "2026-11-06,Salary,50,140", "2026-11-07,Example Shop,40,100", "2026-11-08,Example Bar,5,95"];
    const heading = "Date,Description,Amount,Balance\n";
    expect(brief(heading + rows.join("\n")).map((p) => p[3])).toEqual(["Example Shop", "Example Bar"]);
    // The oldest one has nothing before it to compare with, so it is counted as unread instead of guessed.
    expect(read(heading + rows.toReversed().join("\n"))).toMatchObject({ credits: 1, unread: 1, payments: [{ shop: "Example Bar" }, { shop: "Example Shop" }] });
  });

  test("dates: day first, unless the file shows that the month comes first", () => {
    const days = (...dates: string[]) => brief(`Date,Details,Debit\n${dates.map((d) => `"${d}",Shop,5`).join("\n")}`).map((p) => p[0]);
    expect(days("03/11/2026", "04/11/26")).toEqual(["2026-11-03", "2026-11-04"]);
    expect(days("11/03/2026", "11/25/2026")).toEqual(["2026-11-03", "2026-11-25"]);
    expect(days("3-Nov-26", "03 November 2026", "Nov 3, 2026", "2026-11-03 19:20:03")).toEqual(Array(4).fill("2026-11-03"));
  });

  test("says how many rows it could not read, and never takes a date that has not happened", () => {
    expect(read("Date,Details,Debit\n31/02/2026,Shop,5\n05/11/2026,Shop,five\n05/11/2030,Shop,5\n05/11/2026,Shop,5")).toMatchObject({ unread: 3, payments: [{ amount: 500 }] });
  });
  test("a payment in another currency is not taken as rupees or dirhams", () => {
    expect(read("Date,Details,Currency,Debit\n05/11/2026,Shop,USD,5\n05/11/2026,Shop,AED,6")).toMatchObject({ unread: 1, payments: [{ amount: 600, currency: "AED" }] });
  });
  test("a UPI payment that failed and came back is not spending", () => {
    expect(
      read("Date,Details,Debit,Credit\n05/11/2026,UPI/P2M/000000000001/EXAMPLE STORE,5,\n05/11/2026,UPI/P2M/000000000001/EXAMPLE STORE/REVERSAL,,5\n06/11/2026,UPI/P2M/000000000002/EXAMPLE STORE,5,").payments,
    ).toHaveLength(1);
  });
  test("a file that is not a statement", () => {
    expect(readTable(parseCsv("name,age\nSam,20"), TODAY)).toBeNull();
    expect(readTable(parseCsv(""), TODAY)).toBeNull();
    expect(readTable(parseCsv("hello"), TODAY)).toBeNull();
  });
});

describe("who was paid", () => {
  test.each([
    ["UPI/P2M/000000000001/EXAMPLE STORE/UPI/SAMPLE BANK", "Example Store"],
    ["UPI-EXAMPLE STORE-SHOP@SAMPLE-SMPL0000001-000000000001-UPI", "Example Store"],
    ["TO TRANSFER-UPI/DR/000000000001/EXAMPLE STORE/SMPL/shop@sample/Pay", "Example Store"],
    ["UPI/000000000001/Pay/shop@sample/SAMPLE BANK", "Sample Bank"],
    ["POS 000000XXXXXX0000 EXAMPLE STORE", "Example Store"],
    ["POS-PURCHASE CARD NO.0000XXXXXXXX0000 20-11-2026 45.00,AED EXAMPLE MARKET DUBAI", "Example Market Dubai"],
    ["PURCHASE AT EXAMPLE MARKET", "Example Market"],
    ["IMPS/P2A/000000000003/Mr A Sample/SAMPLE BANK", "Mr A Sample"],
    ["NFS/CASH WDL/EXAMPLE ROAD", "Cash withdrawal"],
    ["Example Cafe", "Example Cafe"],
    ["000000000000", ""],
  ])("%s", (line, shop) => expect(readPayee(line).shop).toBe(shop));

  test("never keeps account or card digits in the name", () => {
    for (const line of ["TRF TO 123456789012 EXAMPLE", "EXAMPLE A/C XX1234", "CARD 4000XXXXXXXX1234 EXAMPLE", "EXAMPLE 98765432"]) {
      expect(readPayee(line).shop, line).toMatch(/Example/);
      expect(readPayee(line).shop, line).not.toMatch(/\d{3}/);
    }
  });
});

/** Draws a page: each piece of text, where it starts and how far down. Every letter is 5 wide. */
const page = (...rows: [number, ...[number, string][]][]): Piece[] =>
  rows.flatMap(([down, ...cells]) => cells.map(([x, text]) => ({ text, x, y: 800 - down, width: text.length * 5, height: 9 })));
const endAt = (right: number, text: string): [number, string] => [right - text.length * 5, text];

describe("PDF pages", () => {
  const top: [number, ...[number, string][]] = [60, [30, "Tran Date"], [90, "Chq No"], [200, "Particulars"], endAt(400, "Debit"), endAt(470, "Credit"), endAt(550, "Balance"), [560, "Branch"]];
  const pages = [
    page(
      [20, [30, "Statement for SAMPLE PERSON"]],
      [40, [30, "Currency: INR"]],
      top,
      [75, [130, "OPENING BALANCE"], endAt(550, "1,000.00")],
      [90, [30, "01-11-2026"], [130, "UPI/P2M/0000000"], endAt(400, "20.00"), endAt(550, "980.00"), [560, "001"]],
      [100, [130, "00001/EXAMPLE STORE/UPI/"]],
      [110, [130, "SAMPLE BANK"]],
      [125, [30, "02-11-2026"], [130, "SALARY"], endAt(470, "5,000.00"), endAt(550, "5,980.00"), [560, "001"]],
    ),
    page(
      top,
      [75, [30, "03-11-2026"], [130, "UPI/P2A/000000000002/Mr A Sample/Lunch"], endAt(400, "1,500.50"), endAt(550, "4,479.50"), [560, "001"]],
      [700, [30, "This is a made-up page footer about charges"]],
    ),
  ];
  const wanted = [
    { paidOn: "2026-11-01", amount: 2000, currency: "INR", shop: "Example Store", reference: "000000000001" },
    { paidOn: "2026-11-03", amount: 150050, currency: "INR", shop: "Mr A Sample", toPerson: true },
  ];

  test("reads columns by where they sit, over two pages, with long lines carried on", () => {
    const statement = readPages(pages, TODAY);
    expect(statement?.payments.map((p) => ({ ...p, currency: statement.currency }))).toMatchObject(wanted);
    expect(statement).toMatchObject({ credits: 1, unread: 0 });
    expect(JSON.stringify(statement)).not.toContain("footer");
  });

  test("a date lined up with the middle of a long description", () => {
    const statement = readPages(
      [
        page(
          top,
          [80, [130, "UPI/P2M/000000000001/"]],
          [90, [30, "01-11-2026"], [130, "EXAMPLE STORE/UPI/"], endAt(400, "20.00"), endAt(550, "980.00")],
          [100, [130, "SAMPLE BANK"]],
          [115, [130, "UPI/P2M/000000000002/"]],
          [125, [30, "02-11-2026"], [130, "EXAMPLE CAFE/UPI/"], endAt(400, "30.00"), endAt(550, "950.00")],
          [135, [130, "SAMPLE BANK"]],
        ),
      ],
      TODAY,
    );
    expect(statement?.payments.map((p) => [p.shop, p.reference])).toEqual([["Example Store", "000000000001"], ["Example Cafe", "000000000002"]]);
  });

  test("headings over two lines, two dates, and Dr or Cr on its own", () => {
    const statement = readPages(
      [
        page(
          [50, [30, "Transaction"], [100, "Value"], [250, "Transaction"], [380, "Amount"]],
          [60, [35, "Date"], [100, "Date"], [255, "Details"], [380, "(AED)"]],
          [80, [30, "01/11/2026"], [100, "03/11/2026"], [180, "EXAMPLE MARKET"], [375, "45.00"], [405, "Dr"]],
          [95, [30, "02/11/2026"], [100, "03/11/2026"], [180, "REFUND EXAMPLE"], [375, "10.00"], [405, "Cr"]],
        ),
      ],
      TODAY,
    );
    expect(statement).toMatchObject({ credits: 1, unread: 0, currency: "AED", payments: [{ paidOn: "2026-11-01", amount: 4500, shop: "Example Market" }] });
  });

  test("a whole row drawn as one piece, lined up with spaces", () => {
    const line = (down: number, text: string): [number, [number, string]] => [down, [30, text]];
    const statement = readPages(
      [
        page(
          line(50, "Date        Narration                 Withdrawal    Deposit    Balance"),
          line(62, "01/11/26    EXAMPLE STORE                  20.00                 980.00"),
          line(74, "02/11/26    SAMPLE EMPLOYER                           500.00   1,480.00"),
          line(86, "03/11/26    EXAMPLE CAFE                   30.00               1,450.00"),
        ),
      ],
      TODAY,
    );
    expect(statement).toMatchObject({ credits: 1, unread: 0, payments: [{ amount: 2000, shop: "Example Store" }, { amount: 3000, shop: "Example Cafe" }] });
  });

  test("a page with no table", () => expect(readPages([page([10, [30, "Hello"]])], TODAY)).toBeNull());
});
