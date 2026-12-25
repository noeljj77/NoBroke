import { type KeyboardEvent, type ReactNode, useEffect, useMemo, useRef, useState } from "react";
import { addDays, addMonths, type Day, daysBetween, monthEnd, monthOf } from "../../shared/dates.ts";
import { type Currency, formatMoney } from "../../shared/money.ts";
import { type Wrapped, wrapUp } from "../../shared/wrapped.ts";
import { useWallet } from "../data/wallet.ts";
import { useBackCloses } from "../ui/back.ts";
import { Amount, Icon, IconButton, Switch } from "../ui/bits.tsx";
import { justMonth, longDay, monthName } from "../ui/text.ts";
import { count, drawCard } from "../ui/wrappedCard.ts";

/** Big type that always fits on one line, whatever it says. */
const fit = (text: string, most = 42) => ({ fontSize: `min(${Math.min(most, 215 / Math.max(text.length, 3))}cqw, 24cqh)` });

function Big({ children, className = "" }: { children: string; className?: string }) {
  return (
    <span className={`figure story-pop block whitespace-nowrap ${className}`} style={fit(children)}>
      {children}
    </span>
  );
}
function BigAmount({ amount, currency, className = "" }: { amount: number; currency: Currency; className?: string }) {
  return (
    <span className={`figure story-pop block ${className}`} style={fit(formatMoney({ amount, currency }))}>
      <Amount amount={amount} currency={currency} />
    </span>
  );
}

interface Slide {
  id: string;
  tone: string;
  body: ReactNode;
}
const INK = "bg-ink text-text";
const PAPER = "bg-text text-ink";
const PLAIN = "flex h-full flex-col justify-center gap-5";
const LEAD = "text-2xl font-semibold leading-snug";

function slidesFor(w: Wrapped, home: Currency): Slide[] {
  const name = justMonth(w.month);
  const last = justMonth(addMonths(w.month, -1));
  const [top] = w.categories;
  const slides: Slide[] = [
    {
      id: "total",
      tone: INK,
      body: (
        <div className={PLAIN}>
          <h2 className={LEAD}>{w.finished ? `In ${name} you spent` : `So far in ${name} you've spent`}</h2>
          <BigAmount amount={w.total} currency={home} />
          {w.change && (
            <p className={LEAD}>
              {w.change.amount === 0 ? (
                `Exactly the same as ${last}.`
              ) : (
                <>
                  That&apos;s <Amount amount={Math.abs(w.change.amount)} currency={home} /> {w.change.amount < 0 ? "less" : "more"} than{" "}
                  {w.change.days === null ? last : `the first ${count(w.change.days, "day")} of ${last}`}.
                </>
              )}
            </p>
          )}
        </div>
      ),
    },
  ];
  if (top) {
    slides.push({
      id: "category",
      tone: PAPER,
      body: (
        <div className={PLAIN}>
          <h2 className={LEAD}>Most of it went on</h2>
          <Big>{top.category}</Big>
          <p className={LEAD}>
            <Amount amount={top.amount} currency={home} />, or {top.share}% of everything.
            {w.worth && ` The same money buys ${w.worth.note} ${w.worth.times} times.`}
          </p>
        </div>
      ),
    });
  }
  if (w.biggest) {
    slides.push({
      id: "biggest",
      tone: INK,
      body: (
        <div className={PLAIN}>
          <h2 className={LEAD}>Your biggest single purchase</h2>
          <BigAmount amount={w.biggest.amount} currency={home} />
          <p className={`${LEAD} wrap-anywhere`}>
            {w.biggest.note || w.biggest.category}, on {longDay(w.biggest.day)}.
          </p>
        </div>
      ),
    });
  }
  if (w.split) {
    const { INR, AED, rupeeShare } = w.split;
    // Each side keeps enough room for its own words.
    const rupees = Math.max(30, Math.min(70, rupeeShare));
    slides.push({
      id: "split",
      tone: PAPER,
      body: (
        <div className="-mx-6 -mb-[calc(env(safe-area-inset-bottom)+1.5rem)] -mt-20 flex h-[calc(100%+6.5rem+env(safe-area-inset-bottom))] flex-col">
          <h2 className="sr-only">Rupees against dirhams</h2>
          <div className="story-grow flex flex-col justify-end gap-2 px-6 pb-6 pt-20" style={{ flexBasis: `${rupees}%` }}>
            <BigAmount amount={INR} currency="INR" />
            <p className={LEAD}>in rupees, {rupeeShare}%</p>
          </div>
          <div className="story-wide relative isolate flex flex-1 flex-col justify-start text-text gap-2 px-6 pt-6">
            <BigAmount amount={AED} currency="AED" />
            <p className={LEAD}>in dirhams, {100 - rupeeShare}%</p>
          </div>
        </div>
      ),
    });
  }
  if (w.days) slides.push({ id: "days", tone: INK, body: <Days wrapped={w} days={w.days} home={home} /> });
  if (w.subscriptions) {
    slides.push({
      id: "subscriptions",
      tone: PAPER,
      body: (
        <div className={PLAIN}>
          <h2 className={LEAD}>Subscriptions and bills took</h2>
          <BigAmount amount={w.subscriptions.amount} currency={home} />
          <p className={LEAD}>
            {w.subscriptions.share}% of the month, in {count(w.subscriptions.count, "charge")} that went out on their own.
          </p>
        </div>
      ),
    });
  }
  slides.push({ id: "card", tone: INK, body: <ShareCard wrapped={w} home={home} /> });
  return slides;
}

function Days({ wrapped, days, home }: { wrapped: Wrapped; days: NonNullable<Wrapped["days"]>; home: Currency }) {
  const { busiest, quiet, spent } = days;
  const all = Array.from({ length: daysBetween(wrapped.month, monthEnd(wrapped.month)) + 1 }, (_, i) => addDays(wrapped.month, i));
  // Weeks start on Monday. The first of January 2024 was one.
  const blanks = (((daysBetween("2024-01-01", wrapped.month) % 7) + 7) % 7);
  const look = (day: Day) => {
    if (day === busiest.day) return "bg-text text-ink";
    if (spent[day]) return "bg-bar text-text";
    const over = day >= days.from && (wrapped.finished ? day <= days.to : day < days.to);
    return over ? "border-2 border-text text-text" : "text-soft";
  };
  return (
    <div className="flex h-full flex-col justify-center gap-6">
      <h2 className="story-pop figure text-[min(17cqw,12cqh)]!">{quiet === 0 ? "You spent every day" : `${quiet} no-spend ${quiet === 1 ? "day" : "days"}`}</h2>
      <div className="grid grid-cols-7 gap-1.5" aria-hidden="true">
        {Array.from({ length: blanks }, (_, i) => (
          <span key={`blank-${i}`} />
        ))}
        {all.map((day) => (
          <span key={day} className={`columns grid aspect-square max-h-[7cqh] w-full place-items-center rounded-lg text-sm font-semibold ${look(day)}`}>
            {Number(day.slice(8))}
          </span>
        ))}
      </div>
      <p className={LEAD}>
        Your busiest was {longDay(busiest.day)}, with <Amount amount={busiest.amount} currency={home} /> across {count(busiest.purchases, "purchase")}.
      </p>
    </div>
  );
}

function ShareCard({ wrapped, home }: { wrapped: Wrapped; home: Currency }) {
  const [hidden, setHidden] = useState(true);
  const [card, setCard] = useState<{ file: File; url: string; hidden: boolean } | null>(null);
  const [problem, setProblem] = useState("");
  const name = monthName(wrapped.month);

  // iOS only shares straight from a tap, so the picture has to be ready before it.
  useEffect(() => {
    let url = "";
    let stale = false;
    drawCard(wrapped, home, hidden).then(
      (blob) => {
        if (stale) return;
        url = URL.createObjectURL(blob);
        setCard({ file: new File([blob], `NoBroke ${name}.png`, { type: "image/png" }), url, hidden });
      },
      () => !stale && setProblem("The card could not be drawn. Close this and try again."),
    );
    return () => {
      stale = true;
      if (url) URL.revokeObjectURL(url);
    };
  }, [wrapped, home, hidden, name]);

  // Never offer the old picture while the new one is being drawn. It may still show amounts.
  const ready = card?.hidden === hidden ? card : null;
  const canShare = ready !== null && typeof navigator.canShare === "function" && navigator.canShare({ files: [ready.file] });

  function share() {
    if (!ready) return;
    setProblem("");
    navigator.share({ files: [ready.file] }).catch((error: unknown) => {
      // Closing the share sheet counts as an error, but nothing went wrong.
      if (!(error instanceof DOMException && error.name === "AbortError")) setProblem("Sharing did not work. Press and hold the picture to save it instead.");
    });
  }

  return (
    <div className="flex h-full flex-col gap-4">
      <h2 className="sr-only">Your card to share</h2>
      <div className="relative min-h-0 flex-1">
        {ready && (
          <img
            src={ready.url}
            alt={`${name} card with ${hidden ? "amounts hidden" : "amounts showing"}`}
            className="absolute inset-0 z-10 m-auto max-h-full max-w-full rounded-2xl border border-line"
          />
        )}
      </div>
      <div className="relative z-10 grid gap-3">
        {problem && <p role="alert">{problem}</p>}
        <Switch label="Hide amounts" checked={hidden} onChange={setHidden} />
        {canShare || !ready ? (
          <button type="button" className="btn-main min-h-13" disabled={!ready} onClick={share}>
            Share card
          </button>
        ) : (
          <a className="btn-main min-h-13" href={ready.url} download={ready.file.name}>
            Save picture
          </a>
        )}
      </div>
    </div>
  );
}

/** Half the screen to tap. With a keyboard, a small arrow shows where the focus is. */
function Zone({ name, className, onClick }: { name: "Back" | "Next"; className: string; onClick: () => void }) {
  return (
    <button type="button" aria-label={name} className={`group absolute inset-y-0 outline-none! ${className}`} onClick={onClick}>
      <span className={`absolute bottom-4 hidden rounded-full border-2 border-current p-1.5 group-focus-visible:block ${name === "Back" ? "left-4" : "right-4"}`}>
        <Icon name={name === "Back" ? "left" : "right"} />
      </span>
    </button>
  );
}

export function WrappedStory({ month, onClose }: { month: string; onClose: () => void }) {
  const { expenses, today, settings, hasMonth, needMonth } = useWallet();
  const { home } = settings;
  const dialog = useRef<HTMLDialogElement>(null);
  const [at, setAt] = useState(0);
  const [failed, setFailed] = useState(false);
  const first = `${month}-01`;
  const before = monthOf(addMonths(first, -1));
  const ready = hasMonth(month) && hasMonth(before);
  useBackCloses(dialog);

  useEffect(() => {
    if (dialog.current && !dialog.current.open) dialog.current.showModal();
    // Otherwise the browser picks the first button, and draws a ring around the whole screen.
    dialog.current?.focus();
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = "";
    };
  }, []);
  useEffect(() => {
    if (ready) return;
    Promise.all([month, before].map(needMonth)).catch(() => setFailed(true));
  }, [ready, month, before, needMonth]);

  const wrapped = useMemo(() => (ready ? wrapUp(expenses, first, today, home) : null), [ready, expenses, first, today, home]);
  const slides = useMemo(() => (wrapped ? slidesFor(wrapped, home) : []), [wrapped, home]);
  const index = Math.min(at, Math.max(0, slides.length - 1));
  const slide = slides[index];
  const isLast = index === slides.length - 1;
  const go = (by: number) => setAt(Math.max(0, Math.min(slides.length - 1, index + by)));

  function onKey(event: KeyboardEvent) {
    if (event.key === "ArrowRight") go(1);
    if (event.key === "ArrowLeft") go(-1);
  }

  return (
    <dialog ref={dialog} tabIndex={-1} className={`story ${slide?.tone ?? INK}`} aria-label={`${monthName(first)} Wrapped`} onClose={onClose} onKeyDown={onKey}>
      <div className="story-frame">
        {slide && (
          <>
            {/* On the card, the picture is in the way, so Back is a button at the top instead. */}
            {index > 0 && !isLast && <Zone name="Back" className="left-0 w-1/3" onClick={() => go(-1)} />}
            {!isLast && <Zone name="Next" className={index > 0 ? "right-0 w-2/3" : "right-0 w-full"} onClick={() => go(1)} />}
          </>
        )}
        <header className="pointer-events-none relative z-20 flex items-center gap-3">
          {isLast && index > 0 && (
            <span className="pointer-events-auto -ml-3">
              <IconButton icon="left" label="Back" onClick={() => go(-1)} />
            </span>
          )}
          <div className="flex flex-1 gap-1" role="img" aria-label={slide ? `Part ${index + 1} of ${slides.length}` : ""}>
            {slides.map((s, i) => (
              <span key={s.id} className={`h-1 flex-1 rounded-full bg-current ${i <= index ? "" : "opacity-30"}`} />
            ))}
          </div>
          <span className="pointer-events-auto [&_button]:text-current">
            <IconButton icon="close" label="Close" onClick={() => dialog.current?.close()} />
          </span>
        </header>
        <div key={slide?.id} aria-live="polite" className="pointer-events-none min-h-0 flex-1 [&_a]:pointer-events-auto [&_button]:pointer-events-auto [&_img]:pointer-events-auto [&_label]:pointer-events-auto">
          {slide?.body ?? (
            <p className={`${PLAIN} ${LEAD}`}>
              {!ready ? (failed ? "Connect to the internet to see this month, then try again." : "Adding it all up") : `There isn't enough in ${monthName(first)} to tell a story yet.`}
            </p>
          )}
        </div>
      </div>
    </dialog>
  );
}
