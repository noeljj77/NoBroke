import { type ReactNode, useEffect, useId, useRef } from "react";
import { type Currency, formatMoney, spokenMoney } from "../../shared/money.ts";
import { useBackCloses } from "./back.ts";

export function Amount({ amount, currency, className }: { amount: number; currency: Currency; className?: string }) {
  return (
    <span className={`whitespace-nowrap ${className ?? ""}`}>
      <span aria-hidden="true">{formatMoney({ amount, currency })}</span>
      <span className="sr-only">{spokenMoney({ amount, currency })}</span>
    </span>
  );
}

const PATHS = {
  home: "M4 11.5 12 5l8 6.5V19a1 1 0 0 1-1 1h-4.5v-5h-5v5H5a1 1 0 0 1-1-1z",
  list: "M5 7h14M5 12h14M5 17h9",
  repeat: "M5 11V9.5A2.5 2.5 0 0 1 7.5 7H18m-3-3 3 3-3 3M19 13v1.5a2.5 2.5 0 0 1-2.5 2.5H6m3 3-3-3 3-3",
  settings: "M4 8h9m5 0h2M4 16h2m5 0h9M15.5 5.5v5M8.5 13.5v5",
  plus: "M12 5v14M5 12h14",
  left: "m14.5 6-6 6 6 6",
  right: "m9.5 6 6 6-6 6",
  close: "m6 6 12 12M18 6 6 18",
  form: "M5 19h14M6 15.5V13l8.5-8.5 2.5 2.5-8.5 8.5z",
} as const;

export function Icon({ name }: { name: keyof typeof PATHS }) {
  return (
    <svg viewBox="0 0 24 24" className="size-6 shrink-0" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={PATHS[name]} />
    </svg>
  );
}

export function IconButton(props: { icon: keyof typeof PATHS; label: string; onClick: () => void; disabled?: boolean }) {
  return (
    <button type="button" aria-label={props.label} onClick={props.onClick} disabled={props.disabled} className="grid size-11 shrink-0 place-items-center rounded-xl text-text disabled:opacity-30">
      <Icon name={props.icon} />
    </button>
  );
}

/** A few choices side by side, where exactly one is picked. */
export function Choice<T extends string>(props: {
  label: string;
  value: T;
  options: readonly (readonly [T, string])[];
  onChange: (value: T) => void;
  showLabel?: boolean;
}) {
  const name = useId();
  return (
    <fieldset className="min-w-0">
      <legend className={props.showLabel ? "mb-1.5 text-sm text-soft" : "sr-only"}>{props.label}</legend>
      <div className="flex rounded-full bg-raised p-1">
        {props.options.map(([value, text]) => (
          <label key={value} className="relative flex-1 cursor-pointer">
            <input type="radio" name={name} value={value} checked={props.value === value} onChange={() => props.onChange(value)} className="peer absolute inset-0 size-full cursor-pointer opacity-0" />
            <span className="grid min-h-11 place-items-center rounded-full px-3 text-center text-sm font-semibold leading-tight text-soft peer-checked:bg-text peer-checked:text-ink peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-text">
              {text}
            </span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}

export function Field({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return (
    <label className="block min-w-0">
      <span className="mb-1.5 block text-sm text-soft">{label}</span>
      {children}
      {hint && <span className="mt-1.5 block text-sm text-soft">{hint}</span>}
    </label>
  );
}

export function Switch(props: { label: string; checked: boolean; disabled?: boolean; onChange: (on: boolean) => void }) {
  return (
    <label className="flex min-h-11 cursor-pointer items-center justify-between gap-4 has-disabled:cursor-default has-disabled:opacity-50">
      <span>{props.label}</span>
      <input type="checkbox" role="switch" checked={props.checked} disabled={props.disabled} onChange={(e) => props.onChange(e.target.checked)} className="peer sr-only" />
      <span className="relative h-7 w-12 shrink-0 rounded-full bg-line after:absolute after:left-1 after:top-1 after:size-5 after:rounded-full after:bg-text after:transition-transform after:duration-150 after:motion-reduce:transition-none peer-checked:bg-text peer-checked:after:translate-x-5 peer-checked:after:bg-ink peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-text" />
    </label>
  );
}

/** The action sits in the header, so the keyboard can never cover it. */
export function Sheet(props: { title: string; onClose: () => void; action?: ReactNode; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  useBackCloses(ref);
  useEffect(() => {
    const dialog = ref.current;
    if (dialog && !dialog.open) dialog.showModal();
    dialog?.querySelector("h2")?.focus();
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = "";
    };
  }, []);
  return (
    <dialog ref={ref} className="sheet" aria-labelledby={titleId} onClose={props.onClose} onClick={(e) => e.target === e.currentTarget && ref.current?.close()}>
      <div className="px-5 pb-[calc(env(safe-area-inset-bottom)+1.5rem)]">
        <header className="sticky top-0 z-10 -mx-5 flex items-center gap-2 bg-tile px-3 py-3">
          <IconButton icon="close" label="Close" onClick={() => ref.current?.close()} />
          <h2 id={titleId} tabIndex={-1} className="flex-1 text-lg font-bold outline-none">
            {props.title}
          </h2>
          {props.action}
        </header>
        {props.children}
      </div>
    </dialog>
  );
}
