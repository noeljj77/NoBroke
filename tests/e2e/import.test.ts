import { expect, type Page, test } from "@playwright/test";
import { addDays, todayIn } from "../../shared/dates.ts";
import { add, onServer, openSignedIn } from "./signed-in.ts";

const today = todayIn("Asia/Dubai");
const bankDay = (back: number) => addDays(today, -back).split("-").reverse().join("-");
const bankLine = (back: number, ref: string, name: string, amount: string, kind = "P2M") => `${bankDay(back)},,UPI/${kind}/${ref}/${name}/UPI/SAMPLE BANK,${amount},,,001`;

/** Made up, in the shape a bank might use. `tag` keeps each test's payments apart, because they share one database. */
const NUMBERS: Record<string, string> = { Amber: "4101", Birch: "4202", Cedar: "4303", Delta: "4404" };
/** Each test has its own week too, or the same amount on the same day would look like one payment. A bank text can be 60 days old at most. */
const weekOf = (tag: string) => 30 + Object.keys(NUMBERS).indexOf(tag) * 7;
const statement = (tag: string) => `Name :- SAMPLE PERSON,,,,,,
Account No :- 000111222333,,,,,,
Tran Date,CHQNO,PARTICULARS,DR,CR,BAL,SOL
${bankLine(weekOf(tag) + 4, `11${NUMBERS[tag]}000001`, `${tag.toUpperCase()} STALL`, "20.00")}
${bankLine(weekOf(tag) + 3, `11${NUMBERS[tag]}000002`, `${tag.toUpperCase()} STALL`, "30.00")}
${bankLine(weekOf(tag) + 3, `11${NUMBERS[tag]}000003`, `ZEPTO ${tag.toUpperCase()}`, "412.00")}
${bankLine(weekOf(tag) + 2, `11${NUMBERS[tag]}000004`, `Asha ${tag}`, "250.00", "P2A")}
${bankLine(weekOf(tag) + 1, `11${NUMBERS[tag]}000005`, `Own Account ${tag}`, "9000.00", "P2A")}
${bankDay(weekOf(tag))},,NEFT/SMPL00000001/SAMPLE EMPLOYER,,5000.00,,001`;

const csv = (tag: string) => ({ name: "statement.csv", mimeType: "text/csv", buffer: Buffer.from(statement(tag)) });
const sheet = (page: Page) => page.getByRole("dialog");
async function choose(page: Page, file: string | ReturnType<typeof csv>) {
  await page.getByRole("link", { name: "Settings" }).click();
  await page.getByRole("button", { name: "Import a statement" }).click();
  await sheet(page).getByLabel("Choose a file").setInputFiles(file);
}
const pick = (page: Page, name: string) => sheet(page).getByRole("group", { name: "Category" }).getByRole("button", { name, exact: true }).click();
const asks = (page: Page, question: string) => expect(sheet(page).getByRole("heading", { name: question })).toBeFocused();

test("a statement: asked once per name, added once, and never sent anywhere", async ({ page }) => {
  const sent: string[] = [];
  page.on("request", (request) => sent.push(`${request.url()} ${request.postData() ?? ""}`));
  await openSignedIn(page);
  await choose(page, csv("Amber"));
  await expect(sheet(page).getByText("5 new payments")).toBeVisible();
  await expect(sheet(page).getByText("1 payment coming in, left out")).toBeVisible();
  // The file never names its currency, so it starts on the one he is spending in.
  await sheet(page).getByRole("radio", { name: "₹ Rupees" }).check();
  await sheet(page).getByRole("button", { name: "Answer 3 questions" }).click();

  await asks(page, "What was Amber Stall?");
  await expect(sheet(page).getByText("in 2 payments")).toBeVisible();
  await pick(page, "Food");
  await asks(page, "What did you pay Own Account Amber for?");
  await sheet(page).getByRole("button", { name: "Not spending, leave it out" }).click();
  await asks(page, "What did you pay Asha Amber for?");
  await sheet(page).getByRole("button", { name: "Back" }).click();
  await expect(sheet(page).getByRole("button", { name: "Not spending, leave it out" })).toHaveAttribute("aria-pressed", "true");
  await sheet(page).getByRole("button", { name: "Not spending, leave it out" }).click();
  await sheet(page).getByText("Rename it, or say it was for a friend").click();
  await sheet(page).getByLabel("Call it").fill("Asha's lunch Amber");
  await sheet(page).getByText("Someone still has to pay me back").click();
  await sheet(page).getByLabel("Who?").fill("Asha");
  await pick(page, "Food");

  await expect(sheet(page).getByLabel("Category for Zepto Amber")).toHaveValue("Groceries");
  await expect(sheet(page).getByText("Asha owes you")).toBeVisible();
  await sheet(page).getByRole("button", { name: "Add 4" }).click();
  await expect(page.getByText("Added 4 expenses")).toBeVisible();
  expect(await onServer(page, "Amber Stall")).toEqual([3000, 2000]);
  expect(await onServer(page, "Asha's lunch Amber")).toEqual([25000]);
  expect(await onServer(page, "Own Account Amber")).toEqual([]);
  expect(sent.filter((text) => /000111222333|SAMPLE PERSON|SAMPLE EMPLOYER|SAMPLE BANK|114101000001/i.test(text))).toEqual([]);

  await test.step("the same file again changes nothing", async () => {
    await choose(page, csv("Amber"));
    await expect(sheet(page).getByText("There's nothing new in this statement.")).toBeVisible();
    await expect(sheet(page).getByText("4 payments already in NoBroke")).toBeVisible();
    await expect(sheet(page).getByText("1 payment you left out before")).toBeVisible();
    await sheet(page).getByRole("button", { name: "Ask about it again" }).click();
    await expect(sheet(page).getByRole("button", { name: "Answer 1 question" })).toBeVisible();
    await sheet(page).getByRole("button", { name: "Close" }).click();
    expect(await onServer(page, "Amber Stall")).toEqual([3000, 2000]);
  });

  await test.step("a shop answered once is known next time", async () => {
    await choose(page, { ...csv(""), buffer: Buffer.from(statement("Amber").replaceAll("114101", "224101")) });
    await sheet(page).getByRole("radio", { name: "₹ Rupees" }).check();
    // Another number and the same day and amount: that is one already here, so only a new day is new.
    await expect(sheet(page).getByText("4 payments already in NoBroke")).toBeVisible();
    await sheet(page).getByRole("button", { name: "Choose another file" }).click();
    await sheet(page).getByLabel("Choose a file").setInputFiles({ ...csv(""), buffer: Buffer.from(`Date,Details,Debit (INR)\n${bankDay(weekOf("Amber") + 5)},AMBER STALL,45`) });
    await sheet(page).getByRole("button", { name: "Check them" }).click();
    await expect(sheet(page).getByLabel("Category for Amber Stall")).toHaveValue("Food");
  });
});

test("adding can fail part-way or the app can close, and nothing is lost or doubled", async ({ page }) => {
  await openSignedIn(page);
  await choose(page, csv("Birch"));
  await sheet(page).getByRole("radio", { name: "₹ Rupees" }).check();
  await sheet(page).getByRole("button", { name: "Answer 3 questions" }).click();
  await asks(page, "What was Birch Stall?");
  await sheet(page).getByRole("button", { name: "They were different things" }).click();
  await expect(sheet(page).getByText("Question 1 of 4")).toBeVisible();
  await pick(page, "Study");

  await page.reload();
  await page.getByRole("button", { name: "Import a statement" }).click();
  await sheet(page).getByRole("button", { name: "Carry on" }).click();
  await sheet(page).getByRole("button", { name: "Answer 3 questions" }).click();
  await expect(sheet(page).getByText("Question 2 of 4")).toBeVisible();
  await pick(page, "Food");
  await pick(page, "Other");
  await pick(page, "Other");

  // The server saves it, but the answer never arrives.
  await page.route("**/api/batch", async (route) => {
    await route.fetch();
    await route.abort();
  });
  await sheet(page).getByRole("button", { name: "Add 5" }).click();
  await expect(sheet(page).getByRole("alert")).toContainText("Your answers are still here.");
  await page.unroute("**/api/batch");
  await sheet(page).getByRole("button", { name: "Add 5" }).click();
  await expect(page.getByText("Added 5 expenses")).toBeVisible();
  expect(await onServer(page, "Birch Stall")).toEqual([3000, 2000]);

  await page.getByRole("button", { name: "Undo" }).click();
  await expect(page.getByText("Took them back out")).toBeVisible();
  expect(await onServer(page, "Birch Stall")).toEqual([]);
  // Undone ones can be brought back.
  await choose(page, csv("Birch"));
  await sheet(page).getByRole("radio", { name: "₹ Rupees" }).check();
  await sheet(page).getByRole("button", { name: "Ask about them again" }).click();
  await expect(sheet(page).getByText("5 new payments")).toBeVisible();
});

test("the import button stays put while Settings fills in", async ({ page }) => {
  await openSignedIn(page);
  await page.request.post("/api/capture-key");
  await page.getByRole("link", { name: "Settings" }).click();
  await expect(page.getByRole("button", { name: "Turn it off" })).toBeVisible();
  let answer = () => {};
  const answered = new Promise<void>((resolve) => (answer = resolve));
  await page.route("**/api/capture-key", async (route) => {
    await answered;
    await route.continue();
  });
  await page.reload();
  const top = () => page.getByRole("button", { name: "Import a statement" }).evaluate((button) => button.getBoundingClientRect().top + scrollY);
  await expect(page.getByRole("heading", { name: "Automatic payments" })).toBeVisible();
  const before = await top();
  answer();
  await expect(page.getByRole("button", { name: "Turn it off" })).toBeVisible();
  expect(await top()).toBe(before);
});

test("a payment that also came as a text is only counted once", async ({ page }) => {
  await openSignedIn(page);
  const { key } = (await (await page.request.post("/api/capture-key")).json()) as { key: string };
  const [day = "", month = "", year = ""] = bankDay(weekOf("Cedar") + 1).split("-");
  const text = `INR 9000.00 debited\nA/c no. XX0000\n${day}-${month}-${year.slice(2)}, 19:20:03\nUPI/P2A/114303000005/Own Account Cedar\nNot you?`;
  expect(await (await page.request.post("/api/capture", { data: { text }, headers: { authorization: `Bearer ${key}` } })).text()).toContain("ready to review");
  await add(page, "250 inr lunch with Cedar");
  await page.reload();
  await expect(page.getByRole("heading", { name: "Own Account Cedar" })).toBeVisible();
  await choose(page, csv("Cedar"));
  await sheet(page).getByRole("radio", { name: "₹ Rupees" }).check();
  await sheet(page).getByRole("button", { name: "Answer 3 questions" }).click();
  await pick(page, "Food");
  await sheet(page).getByRole("button", { name: "Not spending, leave it out" }).click();
  await pick(page, "Food");
  await sheet(page).getByRole("button", { name: "Add 4" }).click();
  await expect(page.getByText("Added 4 expenses")).toBeVisible();
  await page.getByRole("link", { name: "Home" }).click();
  await expect(page.getByRole("heading", { name: "Safe to spend today" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Own Account Cedar" })).toHaveCount(0);
  await page.request.delete("/api/capture-key");
});

test("a PDF with a password, read under the app's own security rules", async ({ page }) => {
  const problems: string[] = [];
  page.on("pageerror", (error) => problems.push(error.message));
  page.on("console", (message) => message.type() === "error" && problems.push(message.text()));
  await openSignedIn(page);
  await choose(page, "tests/files/made-up-statement.pdf");
  await sheet(page).getByLabel("Statement password").fill("wrong");
  await sheet(page).getByRole("button", { name: "Open it" }).click();
  await expect(sheet(page).getByRole("alert")).toContainText("That password didn't open it.");
  await sheet(page).getByLabel("Statement password").fill("SAMP0111");
  await sheet(page).getByRole("button", { name: "Open it" }).click();
  await expect(sheet(page).getByText("59 new payments, 1 Nov 2026 to 30 Nov 2026")).toBeVisible();
  // The statement says rupees, so that is already picked.
  await expect(sheet(page).getByRole("radio", { name: "₹ Rupees" })).toBeChecked();
  await sheet(page).getByRole("button", { name: "Answer 3 questions" }).click();
  for (const name of ["Fun", "Shopping", "Food"]) await pick(page, name);
  await sheet(page).getByRole("button", { name: "Add 59" }).click();
  await expect(page.getByText("Added 59 expenses")).toBeVisible();
  expect(await onServer(page, "Sample Cafe")).toHaveLength(18);

  await choose(page, "tests/files/made-up-statement.pdf");
  await sheet(page).getByLabel("Statement password").fill("SAMP0111");
  await sheet(page).getByRole("button", { name: "Open it" }).click();
  await expect(sheet(page).getByText("There's nothing new in this statement.")).toBeVisible();
  expect(problems).toEqual([]);
});

test("says what is wrong with a file it cannot use", async ({ page }) => {
  await openSignedIn(page);
  const file = (text: string | Buffer) => ({ name: "file", mimeType: "text/plain", buffer: Buffer.from(text) });
  await choose(page, file("just some words"));
  const alert = sheet(page).getByRole("alert");
  await expect(alert).toContainText("couldn't find a table of payments");
  for (const [content, words] of [
    [Buffer.from([0x50, 0x4b, 3, 4]), "That is an Excel file."],
    ["%PDF-1.7 not really", "It may be damaged."],
    ["Date,Details,Debit,Credit\n01/11/2026,Salary,,5", "no payments going out"],
  ] as const) {
    await sheet(page).getByLabel("Choose a file").setInputFiles(file(content));
    await expect(alert).toContainText(words);
  }
  // Offline: the file is read, and comparing waits for a connection.
  await page.route("**/api/history*", (route) => route.abort());
  await sheet(page).getByLabel("Choose a file").setInputFiles(csv("Delta"));
  await expect(alert).toContainText("You seem to be offline.");
  await page.unroute("**/api/history*");
  await sheet(page).getByRole("button", { name: "Try again" }).click();
  await expect(sheet(page).getByText("5 new payments")).toBeVisible();
});

test("starting empty after setup", async ({ page }) => {
  await openSignedIn(page);
  await page.route("**/api/state", async (route) => {
    const response = await route.fetch();
    await route.fulfill({ response, json: { ...((await response.json()) as object), settings: null } });
  });
  await page.evaluate(() => indexedDB.deleteDatabase("nobroke"));
  await page.reload();
  await expect(page.getByLabel("Your name")).toBeVisible();
  for (let i = 0; i < 4; i++) await page.getByRole("button", { name: "Next" }).click();
  await page.unroute("**/api/state");
  await page.getByRole("button", { name: "Skip the budget" }).click();
  await page.getByRole("button", { name: "Start empty" }).click();
  await expect(page.getByLabel("Add an expense")).toBeVisible();
});
