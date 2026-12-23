import { type ReactNode, useCallback, useEffect, useState } from "react";
import type { CaptureStatus } from "../data/api.ts";
import { useWallet } from "../data/wallet.ts";
import { Choice, Sheet } from "../ui/bits.tsx";
import { plainDay } from "../ui/text.ts";

const RESULTS: Record<NonNullable<CaptureStatus["lastResult"]>, string> = {
  saved: "a payment, ready to review",
  repeat: "a payment it already had",
  ignored: "a message that was not a payment",
  unreadable: "a payment it could not read",
  test: "a test, and it worked",
  full: "a payment, but too many were waiting",
};

export function CaptureSetup() {
  const wallet = useWallet();
  const { backend, failed } = wallet;
  /** Undefined until the server answers. Null when it is turned off. */
  const [status, setStatus] = useState<CaptureStatus | null>();
  const [key, setKey] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const check = useCallback(() => backend.captureKey.status().then(setStatus, () => setStatus(undefined)), [backend]);
  useEffect(() => {
    void check();
    document.addEventListener("visibilitychange", check);
    return () => document.removeEventListener("visibilitychange", check);
  }, [check]);

  async function run(work: () => Promise<void>) {
    setBusy(true);
    await work().then(check).catch(failed);
    setBusy(false);
  }
  const make = () => run(async () => setKey(await backend.captureKey.create()));
  const when = (time: number) => {
    const date = new Date(time);
    const clock = new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit", timeZone: wallet.settings.timeZone }).format(date);
    return `${plainDay(new Intl.DateTimeFormat("en-CA", { timeZone: wallet.settings.timeZone }).format(date))}, ${clock}`;
  };

  return (
    <section className="tile grid grid-cols-1 content-start gap-4">
      <h2 className="text-lg font-bold">Automatic payments</h2>
      <p className="text-soft">Your iPhone can send UPI texts and Apple Pay payments here. They wait on Home until you review them.</p>
      {status === undefined && <p className="text-soft">Connect to the internet to see or change this.</p>}
      {status === null && (
        <button type="button" className="btn-main justify-self-start" disabled={busy} onClick={() => void make()}>
          Set it up
        </button>
      )}
      {status && (
        <>
          <p role="status">{status.lastAt && status.lastResult ? `Last received ${when(status.lastAt)}: ${RESULTS[status.lastResult]}.` : "It's on. Nothing has arrived yet."}</p>
          <div className="flex flex-wrap gap-3">
            <button type="button" className="btn" disabled={busy} onClick={() => void make()}>
              Make a new key
            </button>
            <button type="button" className="btn" disabled={busy} onClick={() => void run(() => backend.captureKey.remove())}>
              Turn it off
            </button>
          </div>
          <p className="text-sm text-soft">A new key stops the old one, so you would update your shortcuts too.</p>
        </>
      )}
      {key && <Guide keyText={key} onClose={() => setKey(null)} />}
    </section>
  );
}

function Copy({ label, text, secret = false }: { label: string; text: string; secret?: boolean }) {
  const [done, setDone] = useState(false);
  return (
    <div className="flex items-center gap-3 rounded-xl bg-raised py-1.5 pl-3.5 pr-1.5">
      <div className="min-w-0 flex-1">
        <p className="text-sm text-soft">{label}</p>
        <p className="truncate font-semibold">{secret ? `${text.slice(0, 13)}…` : text}</p>
      </div>
      <button type="button" className="btn bg-line" aria-label={`Copy ${label.toLowerCase()}`} onClick={() => void navigator.clipboard.writeText(text).then(() => setDone(true), () => setDone(false))}>
        {done ? "Copied" : "Copy"}
      </button>
    </div>
  );
}

function Steps({ children }: { children: ReactNode[] }) {
  return (
    <ol className="grid list-decimal gap-3 pl-6 marker:font-semibold marker:text-soft">
      {children.map((step, i) => (
        <li key={i} className="pl-1">
          {step}
        </li>
      ))}
    </ol>
  );
}

const B = ({ children }: { children: ReactNode }) => <strong className="font-semibold">{children}</strong>;

function Guide({ keyText, onClose }: { keyText: string; onClose: () => void }) {
  const [which, setWhich] = useState<"upi" | "wallet">("upi");
  const send = (
    <>
      Add the action <B>Get Contents of URL</B>. Paste the address, open its options, and set the method to <B>POST</B>.
    </>
  );
  const header = (
    <>
      Under <B>Headers</B>, add one named <B>Authorization</B> and paste the key as its value.
    </>
  );
  const show = (
    <>
      Add <B>Show Notification</B> with <B>Contents of URL</B> as its text, so you see what arrived. Then tap <B>Done</B>.
    </>
  );
  return (
    <Sheet title="Set up your iPhone" onClose={onClose}>
      <div className="grid gap-5">
        <p>Copy these into the Shortcuts app. The key is only shown now, so finish both shortcuts before you close this.</p>
        <div className="grid gap-2">
          <Copy label="Address" text={`${location.origin}/api/capture`} />
          <Copy label="Key" text={`Bearer ${keyText}`} secret />
        </div>
        <p className="text-sm text-soft">The key can only add payments to your review list. It can&apos;t see your data.</p>
        <Choice
          label="Which one?"
          value={which}
          options={[
            ["upi", "UPI texts"],
            ["wallet", "Apple Pay"],
          ]}
          onChange={setWhich}
        />
        {which === "upi" ? (
          <Steps>
            {[
              <>
                In Shortcuts, open <B>Automation</B>, tap <B>+</B> and choose <B>Message</B>.
              </>,
              <>
                Set <B>Message Contains</B> to <B>debited</B>. Choose <B>Run Immediately</B>, then start a new blank automation.
              </>,
              send,
              header,
              <>
                Set the request body to <B>JSON</B>. Add a text field named <B>text</B>, and set it to the <B>Shortcut Input</B> variable.
              </>,
              show,
            ]}
          </Steps>
        ) : (
          <Steps>
            {[
              <>
                In Shortcuts, open <B>Automation</B>, tap <B>+</B> and choose <B>Notification</B>.
              </>,
              <>
                Choose <B>Wallet</B> as the app and <B>Run Immediately</B>, then start a new blank automation.
              </>,
              send,
              header,
              <>
                Set the request body to <B>JSON</B>. Add a text field named <B>shop</B>, set to <B>Shortcut Input</B>. Tap the variable and pick <B>Subtitle</B>.
              </>,
              <>
                Add another text field named <B>amount</B>, set to <B>Shortcut Input</B> with <B>Body</B> picked.
              </>,
              show,
            ]}
          </Steps>
        )}
        <p className="text-sm text-soft">Your phone needs a signal when the payment arrives. If it has none, add that one yourself.</p>
      </div>
    </Sheet>
  );
}
