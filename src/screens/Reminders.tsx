import { useEffect, useState } from "react";
import { prepareReminders, remindersOn, reminderSupport, startReminders, stopReminders, testReminder } from "../data/reminders.ts";
import { useWallet } from "../data/wallet.ts";
import { Switch } from "../ui/bits.tsx";

export function Reminders() {
  const { backend, failed, say } = useWallet();
  const [support] = useState(reminderSupport);
  const [on, setOn] = useState(false);
  const [ready, setReady] = useState<Awaited<ReturnType<typeof prepareReminders>> | null>(null);
  const [offline, setOffline] = useState(false);
  const [blocked, setBlocked] = useState(() => support === "yes" && Notification.permission === "denied");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (support !== "yes") return;
    remindersOn().then(setOn, () => undefined);
    prepareReminders(backend).then(setReady, () => setOffline(true));
    // He may have just come back from changing this in iPhone Settings.
    const look = () => setBlocked(Notification.permission === "denied");
    document.addEventListener("visibilitychange", look);
    return () => document.removeEventListener("visibilitychange", look);
  }, [backend, support]);

  async function change(next: boolean) {
    if (!ready || busy) return;
    setBusy(true);
    setOn(next);
    try {
      // Nothing may be awaited before this, or iOS will not ask.
      await (next ? startReminders(backend, ready) : stopReminders(backend));
    } catch (error) {
      setOn(!next);
      if (Notification.permission === "denied") setBlocked(true);
      else if (error instanceof DOMException) say("Reminders could not be turned on. Try again.");
      else failed(error);
    }
    setBusy(false);
  }
  async function test() {
    setBusy(true);
    try {
      say((await testReminder(backend)) ? "Sent. It should arrive in a few seconds" : "It could not be sent. Turn reminders off and on, then try again");
    } catch (error) {
      failed(error);
    }
    setBusy(false);
  }

  return (
    <section className="tile grid grid-cols-1 content-start gap-3">
      <h2 className="text-lg font-bold">Reminders</h2>
      <p className="text-soft">A notification at 9am, 2 days before a charge, a trial ending or a cancel by date. Also when payments are waiting for you to review.</p>
      {support === "install" && <p>Add NoBroke to your Home Screen and open it from there. iPhones only send reminders to apps on the Home Screen.</p>}
      {support === "no" && <p>This browser can&apos;t receive reminders.</p>}
      {support === "yes" &&
        (blocked ? (
          <p>Notifications are blocked. On an iPhone, open Settings, then Notifications, then NoBroke, and turn on Allow Notifications. Then come back here.</p>
        ) : offline && !ready ? (
          <p>Connect to the internet to change this.</p>
        ) : (
          <>
            <Switch label="Remind me before charges" checked={on} disabled={!ready || busy} onChange={(next) => void change(next)} />
            {on && (
              <button type="button" className="btn justify-self-start" disabled={busy} onClick={() => void test()}>
                Send a test
              </button>
            )}
          </>
        ))}
    </section>
  );
}
