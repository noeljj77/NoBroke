// Keeps a copy of the app on the device, so it opens at once and without a signal.
// The build fills in these two. Data from /api is never kept here.
const VERSION = "__VERSION__";
const FILES = ["__FILES__"];
const CACHE = `nobroke-app-${VERSION}`;

self.addEventListener("install", (event) => {
  event.waitUntil(keepFiles());
});

async function keepFiles() {
  const cache = await caches.open(CACHE);
  await cache.addAll(FILES.map((file) => new Request(file, { cache: "reload" })));
  // For a few seconds after a deploy, the page can still be the old one. Keeping that would open
  // blank, so give up here: the old version stays, and the browser tries again later.
  const page = await (await cache.match("/")).text();
  const wanted = page.match(/\/assets\/[^"]+/g) ?? [];
  if (wanted.length > 0 && wanted.every((file) => FILES.includes(file))) return;
  await caches.delete(CACHE);
  throw new Error("The new version has not fully arrived yet.");
}

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((names) => Promise.all(names.filter((name) => name.startsWith("nobroke-app-") && name !== CACHE).map((name) => caches.delete(name))))
      .then(() => self.clients.claim()),
  );
});

// A new version waits until he agrees to refresh, so the app never changes mid-task.
self.addEventListener("message", (event) => {
  if (event.data === "update") self.skipWaiting();
});

self.addEventListener("fetch", (event) => {
  const { request } = event;
  const url = new URL(request.url);
  if (request.method !== "GET" || url.origin !== self.location.origin || url.pathname.startsWith("/api/")) return;
  const wanted = request.mode === "navigate" ? "/" : request;
  event.respondWith(caches.open(CACHE).then(async (cache) => (await cache.match(wanted)) ?? fetch(request)));
});

// iOS takes back permission if a push arrives and nothing is shown, so something always is.
self.addEventListener("push", (event) => {
  let notice = {};
  try {
    notice = event.data.json().notification ?? {};
  } catch {
    // Shown with the words below instead.
  }
  const { title = "NoBroke", body = "Open the app to see what's coming up.", navigate = "/" } = notice;
  event.waitUntil(self.registration.showNotification(title, { body, icon: "/icon-192.png", data: { navigate } }));
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const url = new URL(event.notification.data?.navigate ?? "/", self.location.origin);
  if (url.origin !== self.location.origin) return;
  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then(async ([open]) => {
      if (!open) return self.clients.openWindow(url.href);
      await open.focus();
      open.postMessage({ open: url.hash.slice(1) });
    }),
  );
});
