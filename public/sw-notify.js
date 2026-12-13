// Loaded into the Workbox service worker (vite.config.ts -> workbox.importScripts).
//
// Tapping one of our order notifications ("Your order is ready", "Your bill
// is ready") brings the customer back to their order page: focus the tab if
// it's still open, otherwise open it.
//
// Security: the URL comes from the notification's own data, but we only ever
// navigate within this site — anything pointing at another origin falls
// back to the home page.
self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  let target = "/";
  try {
    const raw = event.notification.data && event.notification.data.url;
    const url = new URL(raw || "/", self.location.origin);
    if (url.origin === self.location.origin) target = url.pathname + url.search;
  } catch (_) {
    target = "/";
  }

  event.waitUntil(
    (async () => {
      const windows = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
      for (const client of windows) {
        const u = new URL(client.url);
        if (u.pathname + u.search === target && "focus" in client) return client.focus();
      }
      return self.clients.openWindow(target);
    })(),
  );
});
