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
  const show = (
    <>
      Add <B>Show Notification</B> and set its text to <B>Contents of URL</B>, so you see what arrived.
    </>
  );
  const allow = (
    <>
      Tap the play button once and allow what your iPhone asks. It should say NoBroke could not read this payment. That&apos;s right, because there isn&apos;t one yet.
    </>
  );
  return (
    <Sheet title="Set up your iPhone" onClose={onClose}>
      <div className="grid gap-5">
        <p>Copy these into the Shortcuts app. The key is only shown now, so paste it before you close this.</p>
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
                Set it to run when the message contains <B>debited</B>. If you see <B>Run Immediately</B>, choose it.
              </>,
              <>
                Add <B>Get Contents of URL</B> and paste the address. Tap its arrow and change the method to <B>POST</B>.
              </>,
              <>
                Under <B>Headers</B>, add one. Type <B>Authorization</B> on the left and paste the key on the right.
              </>,
              <>
                Set the request body to <B>JSON</B> and add a text field. Type <B>text</B> on the left. On the right, pick <B>Shortcut Input</B> above the keyboard.
              </>,
              show,
              allow,
              <>
                To test it, ask someone to text you <B>INR 1.00 debited</B>. It should turn up on Home, where you can tap Not spending.
              </>,
            ]}
          </Steps>
        ) : (
          <Steps>
            {[
              <>
                Set up UPI texts first. Then press and hold that shortcut, tap <B>Duplicate</B> and rename the copy. The address and key come with it.
              </>,
              <>
                In the copy, remove <B>When I receive a message</B>. Search for <B>notification</B>, add <B>When I receive a notification</B> and choose <B>Wallet</B>.
              </>,
              <>Drag it above Get Contents of URL if it isn&apos;t there already.</>,
              <>
                In the request body, remove <B>text</B> and add a text field named <B>shop</B>. Pick <B>Shortcut Input</B> for it, then tap that blue label and choose <B>Subtitle</B>.
              </>,
              <>
                Add another named <B>amount</B> in the same way, and choose <B>Body</B>.
              </>,
              allow,
              <>
                In iPhone Settings, check that notifications are on for <B>Wallet</B>. Without one, there is nothing to read.
              </>,
            ]}
          </Steps>
        )}
        <p className="text-sm text-soft">Your phone needs a signal when the payment arrives. If it has none, add that one yourself.</p>
      </div>
    </Sheet>
  );
}
