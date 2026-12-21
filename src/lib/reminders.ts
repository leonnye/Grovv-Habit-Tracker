import { useEffect, useRef } from "react";
import { adaptiveReminderTimeFor, pendingStrictReviews, ymd, type HabitDb } from "@/lib/habits";
import { publishReminderSchedule } from "@/lib/reminder-schedule";

const QUOTES = [
  "Small steps still move you forward.",
  "Consistency beats intensity.",
  "Show up for yourself today.",
  "Growth happens one check-in at a time.",
  "You don't need motivation, you need a system.",
  "Discipline is freedom.",
];

function quote() {
  return QUOTES[Math.floor(Math.random() * QUOTES.length)];
}

function hhmm(now: Date) {
  return `${String(now.getHours()).padStart(2, "0")}:${String(now.getMinutes()).padStart(2, "0")}`;
}

export async function requestNotificationPermission() {
  if (typeof window === "undefined" || !("Notification" in window)) return "unsupported" as const;
  if (Notification.permission === "granted") return "granted" as const;
  if (Notification.permission === "denied") return "denied" as const;
  return Notification.requestPermission();
}

async function showReminder(title: string, body: string, tag: string, url = "/") {
  if (!("Notification" in window) || Notification.permission !== "granted") return;
  const reg = await navigator.serviceWorker?.getRegistration();
  if (reg?.showNotification) {
    await reg.showNotification(title, {
      body,
      tag,
      icon: "/icon-192.png",
      data: { url },
    });
    return;
  }
  new Notification(title, { body, tag });
}

export function useReminderEngine(db: HabitDb) {
  const lastSentRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    void publishReminderSchedule(db);
  }, [db]);

  useEffect(() => {
    if (typeof window === "undefined") return;
    if (!db.profile.remindersEnabled) return;
    if (!("Notification" in window)) return;

    const tick = () => {
      if (Notification.permission !== "granted") return;
      const now = new Date();
      const current = hhmm(now);
      const todayKey = ymd(now);

      for (const habit of db.habits) {
        const targetTime = db.profile.adaptiveReminders
          ? (adaptiveReminderTimeFor(db, habit.id) ?? habit.reminderTime)
          : habit.reminderTime;
        if (!targetTime || targetTime !== current) continue;
        if (db.checkins[habit.id]?.includes(todayKey)) continue;
        if (db.failures[habit.id]?.includes(todayKey)) continue;

        const dedupe = `${todayKey}:${habit.id}:${current}`;
        if (lastSentRef.current.has(dedupe)) continue;

        void showReminder(
          `Time for ${habit.name}`,
          habit.identity ? `${habit.identity}. ${quote()}` : quote(),
          dedupe,
        );
        lastSentRef.current.add(dedupe);
      }

      const evening = db.profile.eveningReminderTime || "20:00";
      if (current === evening) {
        const unmarked = pendingStrictReviews(db, now).length;
        const dedupe = `${todayKey}:strict-evening`;
        if (unmarked > 0 && !lastSentRef.current.has(dedupe)) {
          void showReminder(
            unmarked === 1
              ? "1 strict day still unmarked"
              : `${unmarked} strict days still unmarked`,
            "Open Grovv and mark each missed day done or missed.",
            dedupe,
          );
          lastSentRef.current.add(dedupe);
        }
      }
    };

    tick();
    const id = window.setInterval(tick, 30_000);
    const onVis = () => {
      if (document.visibilityState === "visible") tick();
    };
    document.addEventListener("visibilitychange", onVis);
    return () => {
      window.clearInterval(id);
      document.removeEventListener("visibilitychange", onVis);
    };
  }, [db]);
}
