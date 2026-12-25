import { useEffect, useState } from "react";
import { CATEGORIES } from "../../shared/categories.ts";
import { addMonths, monthEnd, monthOf } from "../../shared/dates.ts";
import type { Expense } from "../../shared/schemas.ts";
import { monthSoFar, totalSpent } from "../../shared/stats.ts";
import { useWallet } from "../data/wallet.ts";
import { Amount, IconButton } from "../ui/bits.tsx";
import { ExpenseRow } from "../ui/ExpenseRow.tsx";
import { inMonth, monthName, plainDay, shortDay } from "../ui/text.ts";

export function Expenses({ onOpen, onWrapped, onImport }: { onOpen: (expense: Expense) => void; onWrapped: (month: string) => void; onImport: () => void }) {
  const wallet = useWallet();
  const { today, settings, needMonth, needEverything, hasEverything, failed } = wallet;
  const [month, setMonth] = useState(monthOf(today));
  const [search, setSearch] = useState("");
  const [category, setCategory] = useState("");
  const words = search.trim().toLowerCase();
  const searching = words !== "";
  const ready = searching ? hasEverything : wallet.hasMonth(month);

  useEffect(() => {
    if (ready) return;
    (searching ? needEverything() : needMonth(month)).catch(failed);
  }, [ready, searching, month, needMonth, needEverything, failed]);

  const list = wallet.expenses.filter(
    (e) =>
      (searching ? `${e.note} ${e.category} ${e.owedBy}`.toLowerCase().includes(words) : inMonth(month)(e)) &&
      (category === "" || e.category === category),
  );
  const days = [...new Set(list.map((e) => e.spentOn))];
  const move = (by: number) => setMonth(monthOf(addMonths(`${month}-01`, by)));
  const isNow = !searching && month === monthOf(today);
  const soFar = monthSoFar(list, today, settings.home);
  const total = searching
    ? totalSpent(list, settings.home, "2000-01-01", "9999-12-31")
    : isNow
      ? soFar.spent
      : totalSpent(list, settings.home, `${month}-01`, monthEnd(`${month}-01`));
  const counted = isNow ? list.filter((e) => e.spentOn <= today).length : list.length;

  return (
    <div className="grid grid-cols-1 gap-4">
      <header className="flex items-center gap-1">
        <h1 className="flex-1 text-xl font-bold">{searching ? "Search results" : monthName(`${month}-01`)}</h1>
        {!searching && (
          <>
            <IconButton icon="left" label="Month before" onClick={() => move(-1)} />
            <IconButton icon="right" label="Month after" disabled={month >= monthOf(today)} onClick={() => move(1)} />
          </>
        )}
      </header>
      <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)] gap-3">
        <input type="search" aria-label="Search all expenses" placeholder="Search all" className="field appearance-none" value={search} onChange={(e) => setSearch(e.target.value)} />
        <select aria-label="Category" className="field" value={category} onChange={(e) => setCategory(e.target.value)}>
          <option value="">All categories</option>
          {CATEGORIES.map((name) => (
            <option key={name}>{name}</option>
          ))}
        </select>
      </div>
      {!searching && category === "" && (
        <div className="flex flex-wrap justify-between gap-x-4">
          <button type="button" className="btn-text" onClick={onImport}>
            Import a statement
          </button>
          {ready && list.length > 0 && (
            <button type="button" className="btn-text" onClick={() => onWrapped(month)}>
              See it Wrapped
            </button>
          )}
        </div>
      )}
      {!ready ? (
        <p role="status" className="tile text-soft">
          Loading expenses
        </p>
      ) : list.length === 0 ? (
        <p className="tile">
          {searching || category ? "Nothing matches. Try another word or category." : "Nothing logged this month. Add something in the box below, or import a bank statement to fill it in."}
        </p>
      ) : (
        <>
          <p className="text-soft">
            <Amount amount={total} currency={settings.home} className="font-semibold text-text" /> across {counted} {counted === 1 ? "entry" : "entries"}
            {counted < list.length && (
              <>
                , and <Amount amount={soFar.later} currency={settings.home} /> dated later
              </>
            )}
          </p>
          {days.map((day) => (
            <section key={day} className="tile py-3!">
              <div className="flex justify-between gap-4 pt-1 text-sm text-soft">
                <h2>{day === today ? "Today" : searching ? plainDay(day) : shortDay(day)}</h2>
                <Amount amount={totalSpent(list, settings.home, day, day)} currency={settings.home} className="columns" />
              </div>
              <ul className="divide-y divide-line">
                {list
                  .filter((e) => e.spentOn === day)
                  .map((e) => (
                    <li key={e.id}>
                      <ExpenseRow expense={e} onOpen={onOpen} />
                    </li>
                  ))}
              </ul>
            </section>
          ))}
        </>
      )}
    </div>
  );
}
