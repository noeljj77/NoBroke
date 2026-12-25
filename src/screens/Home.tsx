import { type PointerEvent, useState } from "react";
import { addDays, addMonths, daysBetween, monthEnd, monthOf, monthStart, parts } from "../../shared/dates.ts";
import { type Currency, formatMoney, spokenMoney } from "../../shared/money.ts";
import { yearlyCost } from "../../shared/renewals.ts";
import type { Expense, Subscription } from "../../shared/schemas.ts";
import { compareMonths, monthSoFar, type SafeToSpend, spending, stillOwed, totalSpent } from "../../shared/stats.ts";
import { useWallet } from "../data/wallet.ts";
import { Amount, Choice, IconButton } from "../ui/bits.tsx";
import { ExpenseRow } from "../ui/ExpenseRow.tsx";
import type { Draft } from "../ui/ExpenseSheet.tsx";
import { InstallGuide } from "../ui/InstallGuide.tsx";
import { Review } from "../ui/Review.tsx";
import { Decisions, SubscriptionRow } from "./Subscriptions.tsx";
import { inMonth, justMonth, longDay, placeName, shortDay, zoneOf } from "../ui/text.ts";

const heading = "text-sm font-semibold text-soft";

export function Home({ safe, onForm, onOpen, onWrapped, onSubscription, onSettings, onExpenses, onImport }: {
  safe: SafeToSpend;
  onForm: (draft: Draft) => void;
  onOpen: (expense: Expense) => void;
  onWrapped: (month: string) => void;
  onSubscription: (subscription: Subscription) => void;
  onSettings: () => void;
  onExpenses: () => void;
  onImport: () => void;
}) {
  const wallet = useWallet();
  const { settings, today, rate, expenses, subscriptions } = wallet;
  const { home } = settings;
  // What he dated later this month is shown apart, so every total here is up to today.
  const month = expenses.filter((e) => inMonth(monthOf(today))(e) && e.spentOn <= today);
  const lastMonth = monthOf(addMonths(monthStart(today), -1));
  const other: Currency = settings.spending === "AED" ? "INR" : "AED";
  const upcoming = subscriptions.filter((s) => !s.cancelledOn).slice(0, 3);
  const debts = expenses
    .filter((e) => e.owed > 0)
    .map((e) => ({ expense: e, left: stillOwed(e, expenses.filter((p) => p.refundOf === e.id)) }))
    .filter(({ left }) => left > 0);
  const needsBackup =
    !wallet.isDemo && expenses.length >= 20 && (!settings.lastBackup || daysBetween(settings.lastBackup, today) >= 30);

  return (
    <div className="grid grid-cols-2 gap-x-12 lg:grid-cols-6">
      <header className="col-span-full flex items-center justify-between gap-3">
        <h1 className="text-lg font-bold leading-tight sm:text-xl">{longDay(today)}</h1>
        {settings.twoCurrencies && (
          <div className="w-28 shrink-0 sm:w-36">
            <Choice
              label="Show totals in"
              value={home}
              options={[
                ["INR", "₹"],
                ["AED", "AED"],
              ]}
              onChange={(value) => void wallet.saveSettings({ ...settings, home: value })}
            />
          </div>
        )}
      </header>

      {!wallet.isDemo && <InstallGuide />}
      <SafeTile safe={safe} currency={home} onSettings={onSettings} />
      <MonthTile month={month} />
      <Decisions onOpen={onSubscription} />
      <Review onForm={onForm} />

      {settings.twoCurrencies && (
        <section className="tile col-span-full flex items-center justify-between gap-4 py-3!">
          <p>You&apos;re in {placeName(settings.spending)}</p>
          <button type="button" className="btn" onClick={() => void wallet.saveSettings({ ...settings, spending: other, timeZone: zoneOf(other) })}>
            I&apos;m in {placeName(other)}
          </button>
        </section>
      )}

      {/* Two stacks on a wide screen. On a phone they dissolve into one list, in order of importance. */}
      <div className="contents lg:col-span-3 lg:grid lg:grid-cols-1 lg:content-start">
      {upcoming.length > 0 && (
        <section className="tile order-1 col-span-full">
          <h2 className={heading}>Next charges</h2>
          <ul className="mt-2 divide-y divide-line">
            {upcoming.map((s) => (
              <li key={s.id}>
                <SubscriptionRow subscription={s} onOpen={onSubscription} />
              </li>
            ))}
          </ul>
        </section>
      )}

      <CategoriesTile month={month} />

      {subscriptions.some((s) => !s.cancelledOn) && (
        <section className="tile order-6 col-span-full">
          <h2 className={heading}>Subscriptions and bills in a year</h2>
          <Amount amount={yearlyCost(subscriptions, home, rate)} currency={home} className="figure mt-3 block text-4xl" />
        </section>
      )}

      </div>
      <div className="contents lg:col-span-3 lg:grid lg:grid-cols-1 lg:content-start">
      <DaysTile month={month} onOpen={onOpen} />
      {debts.length > 0 && (
        <section className="tile order-4 col-span-full">
          <h2 className={heading}>Owed to you</h2>
          <ul className="mt-2 divide-y divide-line">
            {debts.map(({ expense, left }) => (
              <li key={expense.id}>
                <button type="button" onClick={() => onOpen(expense)} className="flex min-h-14 w-full items-center gap-4 py-2 text-left">
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-semibold">{expense.owedBy || "Someone"}</span>
                    <span className="block truncate text-sm text-soft">for {expense.note || expense.category}</span>
                  </span>
                  <Amount amount={left} currency={expense.currency} className="columns font-semibold" />
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}

      <section className="tile order-5 col-span-full">
        <h2 className={heading}>Recent</h2>
        {expenses.length === 0 ? (
          <>
            <p className="mt-3">Nothing here yet. Type something like &ldquo;18 shawarma&rdquo; in the box below, or bring in what you already spent.</p>
            <button type="button" className="btn mt-4" onClick={onImport}>
              Import a statement
            </button>
          </>
        ) : (
          <>
            <ul className="mt-2 divide-y divide-line">
              {expenses.slice(0, 5).map((e) => (
                <li key={e.id}>
                  <ExpenseRow expense={e} onOpen={onOpen} detail={e.spentOn === today ? "today" : shortDay(e.spentOn)} />
                </li>
              ))}
            </ul>
            <button type="button" className="btn-text mt-1" onClick={onExpenses}>
              See all expenses
            </button>
          </>
        )}
      </section>

      {expenses.length > 0 && (
        <section className="tile order-8 col-span-full">
          <h2 className="figure text-4xl">Wrapped</h2>
          <p className="mt-2 text-soft">Your month as a story, with a card you can share.</p>
          <div className="mt-4 flex flex-wrap gap-2">
            {[lastMonth, monthOf(today)]
              .filter((m) => expenses.some(inMonth(m)))
              .map((m) => (
                <button key={m} type="button" className="btn" onClick={() => onWrapped(m)}>
                  {justMonth(`${m}-01`)}
                  {m === monthOf(today) && " so far"}
                </button>
              ))}
          </div>
        </section>
      )}

      {needsBackup && (
        <section className="tile order-7 col-span-full flex flex-wrap items-center justify-between gap-3">
          <p>It&apos;s been a month without a backup.</p>
          <button type="button" className="btn" onClick={onSettings}>
            Save a backup
          </button>
        </section>
      )}
      </div>
    </div>
  );
}

function SafeTile({ safe, currency, onSettings }: { safe: SafeToSpend; currency: Currency; onSettings: () => void }) {
  const box = "tile col-span-full flex min-h-52 flex-col justify-between border-t-0! lg:col-span-4";
  if (safe.state === "no-budget") {
    return (
      <section className={box}>
        <h2 className="text-lg font-semibold">Safe to spend today</h2>
        <div>
          <p className="mb-4 max-w-sm text-soft">Set a monthly budget to see how much you can spend each day.</p>
          <button type="button" className="btn-main" onClick={onSettings}>
            Set a budget
          </button>
        </div>
      </section>
    );
  }
  const { state, amount, share, daysLeft } = safe;
  const title = { ok: "Safe to spend today", "over-today": "Over for today", "over-month": "Over budget this month" }[state];
  // Rounded down to whole rupees or dirhams, so it never promises more than there is.
  const shown = state === "ok" && amount >= 1000 ? amount - (amount % 100) : amount;
  const letters = formatMoney({ amount: shown, currency }).length;
  return (
    <section className={box}>
      <h2 className="text-lg font-semibold">{title}</h2>
      <div>
        <div style={{ fontSize: `min(${75 / Math.max(letters, 10)}rem, ${180 / Math.max(letters, 8)}vw)` }}>
          <Amount amount={shown} currency={currency} className="figure block" />
        </div>
        <p className="mt-4 text-soft">
          {state === "ok" && (
            <>
              {amount < share && (
                <>
                  Out of <Amount amount={share - (share % 100)} currency={currency} /> for today.{" "}
                </>
              )}
              {daysLeft === 1 ? "This is the last day of the month." : `${daysLeft} days left this month.`}
            </>
          )}
          {state === "over-today" && "The month is still on track. The coming days will be a little smaller."}
          {state === "over-month" && (daysLeft === 1 ? "A fresh budget starts tomorrow." : `A fresh budget starts in ${daysLeft} days.`)}
        </p>
      </div>
    </section>
  );
}

function MonthTile({ month }: { month: Expense[] }) {
  const { settings, today, expenses } = useWallet();
  const { home } = settings;
  const { spent, later } = monthSoFar(expenses, today, home);
  const { current, previous, days } = compareMonths(expenses, today, home);
  const change = current - previous;
  const native = (currency: Currency) =>
    month.filter((e) => e.currency === currency).reduce((sum, e) => sum + spending(e, currency), 0);
  const worth = (currency: Currency) =>
    Math.max(0, month.filter((e) => e.currency === currency).reduce((sum, e) => sum + spending(e, home), 0));
  const rupees = worth("INR");
  const dirhams = worth("AED");
  const both = rupees + dirhams;

  return (
    <section className="tile col-span-full flex flex-col justify-between gap-5 lg:col-span-2 lg:border-t-0!">
      <div>
        <h2 className={heading}>Spent this month</h2>
        <Amount amount={spent} currency={home} className="figure mt-3 block text-4xl" />
        {later !== 0 && (
          <p className="mt-3 text-sm">
            <Amount amount={later} currency={home} /> more is dated later this month.
          </p>
        )}
        <p className="mt-3 text-sm text-soft">
          {previous === 0 ? (
            "There was nothing by this point last month."
          ) : change === 0 ? (
            "The same as this point last month."
          ) : (
            <>
              <Amount amount={Math.abs(change)} currency={home} /> {change < 0 ? "less" : "more"} than the first {days === 1 ? "day" : `${days} days`} of last month.
            </>
          )}
        </p>
      </div>
      {settings.twoCurrencies && both > 0 && (
        <div>
          <div className="flex h-2 gap-0.5" aria-hidden="true">
            {rupees > 0 && <div className="rounded-full bg-text" style={{ flexGrow: rupees, minWidth: 4 }} />}
            {dirhams > 0 && <div className="rounded-full bg-bar" style={{ flexGrow: dirhams, minWidth: 4 }} />}
          </div>
          <ul className="mt-3 flex flex-wrap justify-between gap-x-4 gap-y-1 text-sm">
            {(["INR", "AED"] as const).map((currency) => (
              <li key={currency} className="flex items-center gap-2">
                <span aria-hidden="true" className={`size-2.5 rounded-full ${currency === "INR" ? "bg-text" : "bg-bar"}`} />
                <Amount amount={native(currency)} currency={currency} />
                <span className="text-soft">{Math.round(((currency === "INR" ? rupees : dirhams) / both) * 100)}%</span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}

function DaysTile({ month, onOpen }: { month: Expense[]; onOpen: (expense: Expense) => void }) {
  const { settings, today } = useWallet();
  const { home } = settings;
  const [picked, setPicked] = useState(today);
  const chosen = monthOf(picked) === monthOf(today) ? picked : today;
  const count = parts(monthEnd(today)).day;
  const days = Array.from({ length: count }, (_, i) => addDays(monthStart(today), i));
  const totals = days.map((day) => totalSpent(month, home, day, day));
  const most = Math.max(...totals, 1);
  const list = month.filter((e) => e.spentOn === chosen);

  /** Sliding a finger along the bars picks days, since each bar is too thin to aim at. */
  function slide(event: PointerEvent<HTMLDivElement>) {
    if (event.pointerType === "mouse" && event.buttons === 0) return;
    const box = event.currentTarget.getBoundingClientRect();
    const index = Math.floor(((event.clientX - box.left) / box.width) * count);
    const day = days[Math.min(count - 1, Math.max(0, index))];
    if (day && day <= today) setPicked(day);
  }

  return (
    <section className="tile order-2 col-span-full">
      <h2 className={heading}>Day by day</h2>
      <div role="group" aria-label="Spending each day" className="mt-4 flex h-28 touch-pan-y" onPointerDown={slide} onPointerMove={slide}>
        {days.map((day, i) => {
          const total = totals[i] ?? 0;
          const height = total > 0 ? Math.max(4, (total / most) * 100) : 0;
          return (
            <button
              key={day}
              type="button"
              disabled={day > today}
              tabIndex={day === chosen ? 0 : -1}
              aria-pressed={day === chosen}
              aria-label={`${longDay(day)}, ${spokenMoney({ amount: total, currency: home })}`}
              onClick={() => setPicked(day)}
              className="flex h-full min-w-0 flex-1 flex-col justify-end px-px"
            >
              <span className={`block w-full max-w-6 self-center rounded-t-sm ${day === chosen ? "bg-text" : "bg-bar"}`} style={{ height: `${height}%` }} />
              <span className={`mt-1 h-0.5 w-full rounded-full ${day === chosen ? "bg-text" : "bg-line"}`} />
            </button>
          );
        })}
      </div>
      <div className="mt-3 flex items-center gap-1">
        <div className="flex-1">
          <p className="font-semibold">{chosen === today ? "Today" : shortDay(chosen)}</p>
          <Amount amount={totals[parts(chosen).day - 1] ?? 0} currency={home} className="columns text-soft" />
        </div>
        <IconButton icon="left" label="Day before" disabled={chosen <= monthStart(today)} onClick={() => setPicked(addDays(chosen, -1))} />
        <IconButton icon="right" label="Day after" disabled={chosen >= today} onClick={() => setPicked(addDays(chosen, 1))} />
      </div>
      {list.length === 0 ? (
        <p className="mt-2 border-t border-line pt-4 text-soft">Nothing spent.</p>
      ) : (
        <ul className="mt-2 divide-y divide-line border-t border-line">
          {list.map((e) => (
            <li key={e.id}>
              <ExpenseRow expense={e} onOpen={onOpen} />
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function CategoriesTile({ month }: { month: Expense[] }) {
  const { settings } = useWallet();
  const { home } = settings;
  const totals = new Map<string, number>();
  for (const e of month) totals.set(e.category, (totals.get(e.category) ?? 0) + spending(e, home));
  const top = [...totals].filter(([, total]) => total > 0).sort((a, b) => b[1] - a[1]).slice(0, 5);
  const most = top[0]?.[1] ?? 1;
  return (
    <section className="tile order-3 col-span-full">
      <h2 className={heading}>Top categories</h2>
      {top.length === 0 ? (
        <p className="mt-3">Your biggest categories this month will show here.</p>
      ) : (
        <ul className="mt-4 grid gap-4">
          {top.map(([name, total]) => (
            <li key={name}>
              <div className="flex justify-between gap-4">
                <span>{name}</span>
                <Amount amount={total} currency={home} className="columns font-semibold" />
              </div>
              <div aria-hidden="true" className="mt-1.5 h-1.5 rounded-r-sm bg-bar" style={{ width: `${Math.max(1, (total / most) * 100)}%` }} />
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
