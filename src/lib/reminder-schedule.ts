import { adaptiveReminderTimeFor, pendingStrictReviews, ymd, type HabitDb } from "@/lib/habits";

export type ReminderSchedule = {
  enabled: boolean;
  eveningTime: string;
  unmarkedStrict: number;
  sent: string[];
  items: {
    id: string;
    time: string;
    title: string;
    body: string;
    url: string;
    doneDates: string[];
    utcTime: string;
  }[];
};

export function buildReminderSchedule(db: HabitDb, today = new Date()): ReminderSchedule {
  const todayKey = ymd(today);
  const items = db.habits
    .filter((habit) => habit.reminderTime || db.profile.adaptiveReminders)
    .map((habit) => {
      const time = db.profile.adaptiveReminders
        ? (adaptiveReminderTimeFor(db, habit.id) ?? habit.reminderTime)
        : habit.reminderTime;
      const doneDates = [...(db.checkins[habit.id] ?? []), ...(db.failures[habit.id] ?? [])].filter(
        (date) => date === todayKey,
      );
      const [hh, mm] = (time ?? "00:00").split(":").map((part) => parseInt(part, 10));
      const local = new Date(today);
      local.setHours(hh || 0, mm || 0, 0, 0);
      return {
        id: habit.id,
        time: time ?? "",
        utcTime: `${String(local.getUTCHours()).padStart(2, "0")}:${String(local.getUTCMinutes()).padStart(2, "0")}`,
        title: `Time for ${habit.name}`,
        body: habit.identity ? `${habit.identity}. One small step today.` : "One small step today.",
        url: "/",
        doneDates,
      };
    })
    .filter((item) => item.time);

  return {
    enabled: db.profile.remindersEnabled,
    eveningTime: db.profile.eveningReminderTime || "20:00",
    unmarkedStrict: pendingStrictReviews(db, today).length,
    sent: [],
    items,
  };
}

export async function publishReminderSchedule(db: HabitDb) {
  if (typeof window === "undefined" || !("serviceWorker" in navigator)) return;
  const schedule = buildReminderSchedule(db);
  const reg = await navigator.serviceWorker.ready.catch(() => null);
  reg?.active?.postMessage({ type: "reminder-schedule", schedule });
  const raw = localStorage.getItem("grovv.push.subscription");
  if (raw && reg) {
    const sub = await reg.pushManager.getSubscription();
    if (sub) void savePushSubscription(sub, schedule);
  }

  const periodic = reg as ServiceWorkerRegistration & {
    periodicSync?: { register: (tag: string, opts: { minInterval: number }) => Promise<void> };
  };
  try {
    await periodic?.periodicSync?.register("grovv-reminders", { minInterval: 15 * 60 * 1000 });
  } catch {
    /* Periodic sync needs an installed app and permission on some browsers. */
  }
}

export async function subscribeToPush(): Promise<"subscribed" | "unsupported" | "missing-key"> {
  if (
    typeof window === "undefined" ||
    !("serviceWorker" in navigator) ||
    !("PushManager" in window)
  ) {
    return "unsupported";
  }
  const key = (import.meta.env.VITE_VAPID_PUBLIC_KEY as string | undefined)?.trim();
  if (!key) return "missing-key";
  const reg = await navigator.serviceWorker.ready;
  const existing = await reg.pushManager.getSubscription();
  const sub =
    existing ??
    (await reg.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: urlBase64ToUint8Array(key),
    }));
  localStorage.setItem("grovv.push.subscription", JSON.stringify(sub));
  await savePushSubscription(sub, null);
  return "subscribed";
}

export async function savePushSubscription(
  subscription: PushSubscription,
  schedule: ReminderSchedule | null,
) {
  try {
    const { getSupabase, initSupabase } = await import("@/lib/supabase");
    const sb = (await initSupabase()) ?? getSupabase();
    if (!sb) return;
    const { data } = await sb.auth.getSession();
    const user = data.session?.user;
    if (!user) return;
    await sb.from("push_subscriptions").upsert(
      {
        user_id: user.id,
        endpoint: subscription.endpoint,
        subscription: subscription.toJSON(),
        schedule,
        updated_at: new Date().toISOString(),
      },
      { onConflict: "endpoint" },
    );
  } catch {
    /* Cloud push is optional until the migration and VAPID keys are in place. */
  }
}

function urlBase64ToUint8Array(base64: string) {
  const padding = "=".repeat((4 - (base64.length % 4)) % 4);
  const raw = atob((base64 + padding).replace(/-/g, "+").replace(/_/g, "/"));
  const out = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
  return out;
}
