import { useState } from "react";
import { dismissInstallGuide, needsInstallGuide } from "../data/install.ts";

export function InstallGuide() {
  const [shown, setShown] = useState(needsInstallGuide);
  if (!shown) return null;
  return (
    <section className="tile col-span-full" aria-labelledby="install-title">
      <h2 id="install-title" className="font-semibold">
        Put NoBroke on your Home Screen
      </h2>
      <p className="mt-2 text-soft">
        In Safari, tap Share, then Add to Home Screen. If you see Open as Web App, leave it on. You&apos;ll sign in once more there.
      </p>
      <button
        type="button"
        className="btn mt-4"
        onClick={() => {
          dismissInstallGuide();
          setShown(false);
        }}
      >
        Got it
      </button>
    </section>
  );
}
