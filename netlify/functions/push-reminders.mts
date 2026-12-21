import type { Config } from "@netlify/functions";

/**
 * Sends due habit reminders through Web Push.
 * Needs VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY, VAPID_SUBJECT,
 * SUPABASE_URL, and SUPABASE_SERVICE_ROLE_KEY.
 * Without those, the function exits quietly and local reminders still work.
 */
export default async function handler() {
  const publicKey = process.env.VAPID_PUBLIC_KEY;
  const privateKey = process.env.VAPID_PRIVATE_KEY;
  const subject = process.env.VAPID_SUBJECT || "mailto:support@grovv.app";
  const supabaseUrl = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!publicKey || !privateKey || !supabaseUrl || !serviceKey) {
    return new Response("Push is not configured.", { status: 200 });
  }

  const webpush = await import("web-push");
  webpush.setVapidDetails(subject, publicKey, privateKey);

  const res = await fetch(`${supabaseUrl}/rest/v1/push_subscriptions?select=subscription,schedule`, {
    headers: {
      apikey: serviceKey,
      Authorization: `Bearer ${serviceKey}`,
    },
  });
  if (!res.ok) return new Response("Could not load subscriptions.", { status: 500 });
  const rows = (await res.json()) as { subscription: unknown; schedule: ReminderSchedule | null }[];

  const now = new Date();
  const current = `${String(now.getUTCHours()).padStart(2, "0")}:${String(now.getUTCMinutes()).padStart(2, "0")}`;

  for (const row of rows) {
    const schedule = row.schedule;
    if (!schedule?.enabled) continue;
    for (const item of schedule.items ?? []) {
      if (item.utcTime !== current) continue;
      await webpush.sendNotification(
        row.subscription as never,
        JSON.stringify({ title: item.title, body: item.body, url: item.url || "/" }),
      );
    }
  }

  return new Response("ok", { status: 200 });
}

type ReminderSchedule = {
  enabled?: boolean;
  items?: { title: string; body: string; url?: string; utcTime?: string }[];
};

export const config: Config = {
  schedule: "* * * * *",
};
