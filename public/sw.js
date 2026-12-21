/* Grovv installable service worker.
 * Network-first for navigations (avoids stale HTML after redeploys).
 * Cache-first only for hashed build assets.
 *
 * Healing: when this worker replaces an older one (legacy caches present),
 * it reloads open tabs once — otherwise pages that were running the old
 * build are left frozen with their caches deleted out from under them.
 */
const CACHE = "grovv-v2";
const SHELL_KEY = "/__shell";
const ASSET_RE = /\/assets\//;

self.addEventListener("install", (event) => {
  self.skipWaiting();
  event.waitUntil(
    (async () => {
      try {
        const res = await fetch("/", { cache: "no-store" });
        if (res.ok) {
          const cache = await caches.open(CACHE);
          await cache.put(SHELL_KEY, res);
        }
      } catch (e) {
        /* offline install — fine */
      }
    })(),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      const keys = await caches.keys();
      const legacyKeys = keys.filter((k) => k !== CACHE);
      const takingOver = legacyKeys.length > 0;
      await Promise.all(legacyKeys.map((k) => caches.delete(k)));
      await self.clients.claim();

      // Old build was live in some tab — reload those tabs once so they pick
      // up the fresh app instead of sitting on a dead page.
      if (takingOver) {
        try {
          const clients = await self.clients.matchAll({
            type: "window",
            includeUncontrolled: true,
          });
          for (const client of clients) {
            if ("navigate" in client) client.navigate(client.url).catch(() => {});
          }
        } catch (e) {
          /* best effort */
        }
      }
    })(),
  );
});

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;

  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;

  // Always go to network for HTML / app shell so redeploys aren't masked.
  if (req.mode === "navigate" || req.headers.get("accept")?.includes("text/html")) {
    event.respondWith(
      (async () => {
        try {
          const res = await fetch(req);
          // Keep a fresh copy of the shell for offline launches.
          if (res.ok) {
            const cache = await caches.open(CACHE);
            cache.put(SHELL_KEY, res.clone());
          }
          return res;
        } catch (e) {
          const cached = await caches.match(SHELL_KEY);
          if (cached) return cached;
          return new Response(
            '<!doctype html><meta charset=utf-8><title>Grovv</title><body style="font-family:system-ui;display:grid;place-items:center;min-height:100vh;background:#f5f2eb;color:#1a1f1a"><div style="text-align:center;max-width:20rem"><h1 style="font-size:1.3rem">You\'re offline</h1><p style="opacity:.7">Grovv couldn\'t reach the network. Check your connection and try again.</p><button onclick="location.reload()" style="border:0;border-radius:999px;background:#2d5a27;color:#fff;font-weight:600;padding:.7rem 1.2rem;cursor:pointer">Retry</button></div>',
            { status: 503, headers: { "Content-Type": "text/html; charset=utf-8" } },
          );
        }
      })(),
    );
    return;
  }

  // Hashed Vite assets can be cached safely.
  if (ASSET_RE.test(url.pathname)) {
    event.respondWith(
      caches.open(CACHE).then(async (cache) => {
        const cached = await cache.match(req);
        if (cached) return cached;
        const res = await fetch(req);
        if (res.ok) cache.put(req, res.clone());
        return res;
      }),
    );
  }
});

const REMINDER_DB = "grovv-reminders";
const REMINDER_STORE = "schedule";

function openReminderDb() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(REMINDER_DB, 1);
    req.onupgradeneeded = () => {
      if (!req.result.objectStoreNames.contains(REMINDER_STORE)) {
        req.result.createObjectStore(REMINDER_STORE);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function readSchedule() {
  try {
    const db = await openReminderDb();
    return await new Promise((resolve) => {
      const tx = db.transaction(REMINDER_STORE, "readonly");
      const req = tx.objectStore(REMINDER_STORE).get("current");
      req.onsuccess = () => resolve(req.result || null);
      req.onerror = () => resolve(null);
    });
  } catch (e) {
    return null;
  }
}

async function writeSchedule(schedule) {
  const db = await openReminderDb();
  await new Promise((resolve, reject) => {
    const tx = db.transaction(REMINDER_STORE, "readwrite");
    tx.objectStore(REMINDER_STORE).put(schedule, "current");
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

function hhmm(date) {
  return `${String(date.getHours()).padStart(2, "0")}:${String(date.getMinutes()).padStart(2, "0")}`;
}

function ymd(date) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

async function fireDueReminders() {
  const schedule = await readSchedule();
  if (!schedule || !schedule.enabled) return;
  const now = new Date();
  const current = hhmm(now);
  const today = ymd(now);
  const sent = new Set(schedule.sent || []);

  for (const item of schedule.items || []) {
    if (item.time !== current) continue;
    if (item.doneDates && item.doneDates.includes(today)) continue;
    const tag = `${today}:${item.id}:${current}`;
    if (sent.has(tag)) continue;
    await self.registration.showNotification(item.title, {
      body: item.body,
      tag,
      icon: "/icon-192.png",
      badge: "/icon-192.png",
      data: { url: item.url || "/" },
    });
    sent.add(tag);
  }

  if (schedule.eveningTime === current && schedule.unmarkedStrict > 0) {
    const tag = `${today}:strict-evening`;
    if (!sent.has(tag)) {
      const n = schedule.unmarkedStrict;
      await self.registration.showNotification(
        n === 1 ? "1 strict day still unmarked" : `${n} strict days still unmarked`,
        {
          body: "Open Grovv and mark each missed day done or missed.",
          tag,
          icon: "/icon-192.png",
          data: { url: "/" },
        },
      );
      sent.add(tag);
    }
  }

  schedule.sent = Array.from(sent).slice(-80);
  await writeSchedule(schedule);
}

self.addEventListener("periodicsync", (event) => {
  if (event.tag === "grovv-reminders") event.waitUntil(fireDueReminders());
});

self.addEventListener("sync", (event) => {
  if (event.tag === "grovv-reminders") event.waitUntil(fireDueReminders());
});

self.addEventListener("push", (event) => {
  let payload = { title: "Grovv", body: "Time to check in.", url: "/" };
  try {
    if (event.data) payload = { ...payload, ...event.data.json() };
  } catch (e) {
    /* keep defaults */
  }
  event.waitUntil(
    self.registration.showNotification(payload.title, {
      body: payload.body,
      icon: "/icon-192.png",
      badge: "/icon-192.png",
      data: { url: payload.url || "/" },
    }),
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const target = event.notification.data?.url || "/";
  event.waitUntil(
    (async () => {
      const list = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
      for (const client of list) {
        if ("focus" in client) {
          await client.focus();
          if ("navigate" in client) {
            try {
              await client.navigate(target);
            } catch (e) {
              /* ignore */
            }
          }
          return;
        }
      }
      await self.clients.openWindow(target);
    })(),
  );
});

self.addEventListener("message", (event) => {
  const data = event.data || {};
  if (data.type === "reminder-schedule" && data.schedule) {
    event.waitUntil(writeSchedule(data.schedule).then(() => fireDueReminders()));
  }
  if (data.type === "fire-due-reminders") {
    event.waitUntil(fireDueReminders());
  }
  if (data.type === "timer-complete") {
    event.waitUntil(
      self.registration.showNotification(data.title || "Focus session complete", {
        body: data.body || "Take a short break and come back stronger.",
        tag: "grovv-timer",
        icon: "/icon-192.png",
        data: { url: "/timer" },
      }),
    );
  }
});

// Best-effort wake while the worker stays alive. Periodic sync covers the rest.
setInterval(() => {
  void fireDueReminders();
}, 30_000);
