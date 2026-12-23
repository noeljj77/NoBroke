import { useSyncExternalStore } from "react";
import { ONLY_DEMO } from "./demo.ts";

let waiting: ServiceWorker | null = null;
const listeners = new Set<() => void>();
const announce = (worker: ServiceWorker | null) => {
  waiting = worker;
  for (const listener of listeners) listener();
};

/** Keeps the app on this device, and notices when a new version is ready. */
export function startServiceWorker() {
  if (!import.meta.env.PROD || ONLY_DEMO || !("serviceWorker" in navigator)) return;
  let refreshing = false;
  navigator.serviceWorker.addEventListener("controllerchange", () => {
    if (waiting && !refreshing) {
      refreshing = true;
      location.reload();
    }
  });
  navigator.serviceWorker
    .register("/sw.js", { updateViaCache: "none" })
    .then((registration) => {
      const check = () => {
        // With no controller this is the first visit, not an update.
        if (registration.waiting && navigator.serviceWorker.controller) announce(registration.waiting);
      };
      check();
      registration.addEventListener("updatefound", () => {
        registration.installing?.addEventListener("statechange", check);
      });
      // Installed apps stay open for days, so look for updates when he comes back.
      document.addEventListener("visibilitychange", () => {
        if (document.visibilityState === "visible") void registration.update().catch(() => undefined);
      });
    })
    .catch((error: unknown) => console.warn("The app could not be kept for offline use.", error));
  // Asks the browser not to clear unsent expenses when space runs low.
  void navigator.storage?.persist?.();
}

export function useUpdate(): (() => void) | null {
  const worker = useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => waiting,
  );
  return worker && (() => worker.postMessage("update"));
}

export const isApple = () => /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
export const isInstalled = () => matchMedia("(display-mode: standalone)").matches || (navigator as { standalone?: boolean }).standalone === true;

const DISMISSED = "nobroke-install-guide";
export const needsInstallGuide = () => isApple() && !isInstalled() && localStorage.getItem(DISMISSED) === null;
export const dismissInstallGuide = () => localStorage.setItem(DISMISSED, "done");
