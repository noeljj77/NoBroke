import { daysBetween, monthEnd } from "../../shared/dates.ts";
import type { Cycle } from "../../shared/renewals.ts";
import { decideBy, stillToCharge, yearlyCost } from "../../shared/renewals.ts";
import type { Subscription } from "../../shared/schemas.ts";
import { useWallet } from "../data/wallet.ts";
import { Amount } from "../ui/bits.tsx";
import { plainDay, shortDay, whenIs } from "../ui/text.ts";

const PER: Record<Cycle, string> = { weekly: "a week", monthly: "a month", quarterly: "every 3 months", yearly: "a year" };

export function Subscriptions({ onOpen }: { onOpen: (subscription: Subscription) => void }) {
  const { subscriptions, settings, rate, today } = useWallet();
  const { home } = settings;
  const active = subscriptions.filter((s) => !s.cancelledOn);
  const cancelled = subscriptions.filter((s) => s.cancelledOn);
  const yearly = yearlyCost(active, home, rate);
  const left = stillToCharge(active, today, home, rate);

  return (
    <div className="grid grid-cols-1 gap-x-12 lg:grid-cols-2">
      <h1 className="col-span-full pb-5 text-xl font-bold">Subscriptions</h1>
      {subscriptions.length === 0 && (
        <section className="tile col-span-full">
          <p className="max-w-md">
            Add what you pay for regularly, like Netflix or your phone bill. NoBroke logs each charge on its day and warns you before a trial ends.
          </p>
        </section>
      )}
      <Decisions onOpen={onOpen} />
      {active.length > 0 && (
        <section className="tile col-span-full">
          <h2 className="text-sm font-semibold text-soft">What it all costs in a year</h2>
          <Amount amount={yearly} currency={home} className="figure mt-3 block text-5xl" />
          <p className="mt-3 text-sm text-soft">
            About <Amount amount={Math.round(yearly / 12)} currency={home} /> a month.{" "}
            {left > 0 ? (
              <>
                <Amount amount={left} currency={home} /> is still to come by {shortDay(monthEnd(today))}, and safe to spend already allows for it.
              </>
            ) : (
              "Nothing more is due this month."
            )}
          </p>
        </section>
      )}
      <List title="Subscriptions" items={active.filter((s) => s.kind === "subscription")} onOpen={onOpen} />
      <List title="Regular bills" items={active.filter((s) => s.kind === "bill")} onOpen={onOpen} />
      <List title="Cancelled" items={cancelled} onOpen={onOpen} />
    </div>
  );
}

function List({ title, items, onOpen }: { title: string; items: Subscription[]; onOpen: (subscription: Subscription) => void }) {
  if (items.length === 0) return null;
  return (
    <section className="tile">
      <h2 className="text-sm font-semibold text-soft">{title}</h2>
      <ul className="mt-2 divide-y divide-line">
        {items.map((s) => (
          <li key={s.id}>
            <SubscriptionRow subscription={s} onOpen={onOpen} />
          </li>
        ))}
      </ul>
    </section>
  );
}

export function SubscriptionRow({ subscription: s, onOpen }: { subscription: Subscription; onOpen: (subscription: Subscription) => void }) {
  const { today, sync } = useWallet();
  const days = daysBetween(today, s.nextRenewal);
  const when = whenIs(days, shortDay(s.nextRenewal));
  const about = s.cancelledOn
    ? `Cancelled ${plainDay(s.cancelledOn)}`
    : days < 0
      ? "Due, and logged when you're next online"
      : s.trial
        ? `Trial ends ${when}`
        : when.charAt(0).toUpperCase() + when.slice(1);
  return (
    <button type="button" onClick={() => onOpen(s)} className="flex min-h-14 w-full items-center gap-4 py-2 text-left">
      <span className="min-w-0 flex-1">
        <span className="block truncate font-semibold">{s.name}</span>
        <span className="block text-sm text-soft">
          {about}
          {sync.waiting.has(s.id) && ". Waiting to sync"}
        </span>
      </span>
      <span className="shrink-0 text-right">
        <Amount amount={s.amount} currency={s.currency} className="columns block font-semibold" />
        <span className="block text-sm text-soft">{PER[s.cycle]}</span>
      </span>
    </button>
  );
}

/** Trials and "cancel by" dates in the next week. The one thing here that should be hard to miss. */
export function Decisions({ onOpen }: { onOpen: (subscription: Subscription) => void }) {
  const wallet = useWallet();
  const { today } = wallet;
  const soon = wallet.subscriptions
    .map((s) => ({ s, by: decideBy(s, today) }))
    .filter((item): item is { s: Subscription; by: string } => item.by !== null && daysBetween(today, item.by) <= 7)
    .sort((a, b) => a.by.localeCompare(b.by));
  return soon.map(({ s, by }) => {
    const when = whenIs(daysBetween(today, by), shortDay(by));
    return (
      <section key={s.id} className="col-span-full mb-7 rounded-3xl bg-text p-5 text-ink" aria-label={`${s.name} needs a decision`}>
        <h2 className="text-lg font-bold wrap-anywhere">
          {by === s.nextRenewal ? `${s.name} ends ${when}` : `Cancel ${s.name} ${when === "today" || when === "tomorrow" ? when : `by ${shortDay(by)}`}`}
        </h2>
        <p className="mt-1">
          {s.trial ? "After the trial it costs" : "It charges"} <Amount amount={s.amount} currency={s.currency} className="font-semibold" /> {PER[s.cycle]}, from {shortDay(s.nextRenewal)}.
        </p>
        <div className="mt-4 flex flex-wrap gap-2">
          {s.cancelUrl && (
            <a href={s.cancelUrl} target="_blank" rel="noreferrer" className="inline-flex min-h-11 items-center rounded-full bg-ink px-5 font-semibold text-text focus-visible:outline-ink">
              Go to cancel page
            </a>
          )}
          <button type="button" className="min-h-11 rounded-full border-2 border-ink px-5 font-semibold focus-visible:outline-ink" onClick={() => void wallet.cancelSubscription(s)}>
            I cancelled it
          </button>
          <button type="button" className="min-h-11 px-2 font-semibold underline underline-offset-4 focus-visible:outline-ink" onClick={() => onOpen(s)}>
            Details
          </button>
        </div>
      </section>
    );
  });
}
