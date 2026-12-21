import { createFileRoute } from "@tanstack/react-router";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AppShell, PageHeader } from "@/components/app-shell";
import {
  habitColor,
  isCheckedToday,
  markStrictDay,
  toggleCheckin,
  useDb,
  useMounted,
} from "@/lib/habits";
import { playCheckinFx } from "@/lib/fx";

export const Route = createFileRoute("/timer")({ component: TimerPage });

const PRESETS = [
  { label: "Quick · 10m", sec: 10 * 60 },
  { label: "Pomodoro · 25m", sec: 25 * 60 },
  { label: "Focus · 50m", sec: 50 * 60 },
  { label: "Deep work · 90m", sec: 90 * 60 },
];

const TIMER_KEY = "grovv.timer.state.v1";

type TimerState = {
  startedAt: number;
  endAt: number;
  durationSec: number;
  linkedHabitId?: string;
  paused: boolean;
  remainingAtPauseSec?: number;
};

function loadTimerState(): TimerState | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = localStorage.getItem(TIMER_KEY);
    if (!raw) return null;
    const value = JSON.parse(raw) as Partial<TimerState>;
    if (typeof value.endAt !== "number" || typeof value.durationSec !== "number") return null;
    return {
      startedAt: typeof value.startedAt === "number" ? value.startedAt : Date.now(),
      endAt: value.endAt,
      durationSec: value.durationSec,
      linkedHabitId: typeof value.linkedHabitId === "string" ? value.linkedHabitId : undefined,
      paused: Boolean(value.paused),
      remainingAtPauseSec:
        typeof value.remainingAtPauseSec === "number" ? value.remainingAtPauseSec : undefined,
    };
  } catch {
    return null;
  }
}

function saveTimerState(state: TimerState | null) {
  if (typeof window === "undefined") return;
  if (!state) localStorage.removeItem(TIMER_KEY);
  else localStorage.setItem(TIMER_KEY, JSON.stringify(state));
}

async function notifyComplete() {
  if (!("Notification" in window) || Notification.permission !== "granted") return;
  const reg = await navigator.serviceWorker?.getRegistration();
  if (reg?.active) {
    reg.active.postMessage({
      type: "timer-complete",
      title: "Focus session complete",
      body: "Take a short break and come back stronger.",
    });
    return;
  }
  new Notification("Focus session complete", {
    body: "Take a short break and come back stronger.",
  });
}

function TimerPage() {
  const db = useDb();
  const mounted = useMounted();

  const [duration, setDuration] = useState(25 * 60);
  const [remaining, setRemaining] = useState(25 * 60);
  const [running, setRunning] = useState(false);
  const [paused, setPaused] = useState(false);
  const [linkedHabitId, setLinkedHabitId] = useState<string>("");
  const endAtRef = useRef<number | null>(null);
  const completedRef = useRef(false);

  const finish = useCallback(
    (state: TimerState) => {
      if (completedRef.current) return;
      completedRef.current = true;
      saveTimerState(null);
      endAtRef.current = null;
      setRunning(false);
      setPaused(false);
      setRemaining(0);
      void notifyComplete();
      if (state.linkedHabitId && !isCheckedToday(db, state.linkedHabitId)) {
        const linked = db.habits.find((h) => h.id === state.linkedHabitId);
        if (linked?.strict) markStrictDay(state.linkedHabitId, new Date(), "done");
        else toggleCheckin(state.linkedHabitId);
        playCheckinFx(window.innerWidth / 2, window.innerHeight / 2, {
          size: 800,
          confetti: 28,
        });
      }
    },
    [db],
  );

  const syncFromClock = useCallback(() => {
    const state = loadTimerState();
    if (!state || state.paused) return;
    const left = Math.max(0, Math.round((state.endAt - Date.now()) / 1000));
    if (left <= 0) finish(state);
    else {
      endAtRef.current = state.endAt;
      setRemaining(left);
      setRunning(true);
      setPaused(false);
    }
  }, [finish]);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const hint = sessionStorage.getItem("grovv.timer.preset");
    if (hint) {
      const sec = parseInt(hint, 10);
      if (!isNaN(sec) && sec > 0) {
        setDuration(sec);
        setRemaining(sec);
      }
      sessionStorage.removeItem("grovv.timer.preset");
    }
    const persisted = loadTimerState();
    if (!persisted) return;
    setDuration(persisted.durationSec);
    setLinkedHabitId(persisted.linkedHabitId ?? "");
    if (persisted.paused) {
      setRunning(true);
      setPaused(true);
      setRemaining(persisted.remainingAtPauseSec ?? persisted.durationSec);
      return;
    }
    syncFromClock();
  }, [syncFromClock]);

  useEffect(() => {
    if (running) return;
    if (!linkedHabitId) return;
    const h = db.habits.find((x) => x.id === linkedHabitId);
    if (!h?.defaultTimerMin) return;
    const sec = h.defaultTimerMin * 60;
    setDuration(sec);
    setRemaining(sec);
  }, [linkedHabitId, db.habits, running]);

  useEffect(() => {
    if (!running || paused) return;
    const id = window.setInterval(() => syncFromClock(), 250);
    return () => window.clearInterval(id);
  }, [running, paused, syncFromClock]);

  useEffect(() => {
    const onVis = () => {
      if (document.visibilityState === "visible") syncFromClock();
    };
    document.addEventListener("visibilitychange", onVis);
    return () => document.removeEventListener("visibilitychange", onVis);
  }, [syncFromClock]);

  const start = () => {
    completedRef.current = false;
    const sec = Math.max(1, remaining || duration);
    const now = Date.now();
    const endAt = now + sec * 1000;
    endAtRef.current = endAt;
    setRunning(true);
    setPaused(false);
    saveTimerState({
      startedAt: now,
      endAt,
      durationSec: duration,
      linkedHabitId: linkedHabitId || undefined,
      paused: false,
    });
  };

  const pause = () => {
    setPaused(true);
    endAtRef.current = null;
    saveTimerState({
      startedAt: Date.now(),
      endAt: Date.now(),
      durationSec: duration,
      linkedHabitId: linkedHabitId || undefined,
      paused: true,
      remainingAtPauseSec: remaining,
    });
  };

  const reset = () => {
    completedRef.current = true;
    endAtRef.current = null;
    setRunning(false);
    setPaused(false);
    setRemaining(duration);
    saveTimerState(null);
  };

  const mmss = useMemo(() => {
    const mm = String(Math.floor(remaining / 60)).padStart(2, "0");
    const ss = String(remaining % 60).padStart(2, "0");
    return `${mm}:${ss}`;
  }, [remaining]);

  const progress = duration > 0 ? Math.round(((duration - remaining) / duration) * 100) : 0;
  const linkedHabit = db.habits.find((h) => h.id === linkedHabitId);

  if (!mounted) return <AppShell>{null}</AppShell>;

  return (
    <AppShell>
      <PageHeader
        eyebrow="Focus mode"
        title={
          <>
            Built-in <span className="text-gradient">timer</span>
          </>
        }
        subtitle="The timer keeps its end time, so locking the phone or leaving the app does not lose the session."
      />

      <div className="max-w-2xl space-y-4">
        <section
          className="rounded-3xl border border-border bg-[var(--surface)] p-6 sm:p-10 text-center relative overflow-hidden"
          style={
            linkedHabit
              ? {
                  background: `linear-gradient(180deg, color-mix(in oklab, ${habitColor(linkedHabit.color)} 6%, var(--surface)), var(--surface))`,
                }
              : {}
          }
        >
          {linkedHabit && (
            <div className="text-xs uppercase tracking-[0.14em] text-muted-foreground mb-2">
              Working on{" "}
              <span className="font-semibold text-foreground">
                {linkedHabit.icon} {linkedHabit.name}
              </span>
            </div>
          )}
          <p
            className="font-display tabular-nums"
            style={{ fontSize: "clamp(3.5rem, 12vw, 6rem)", lineHeight: 1 }}
          >
            {mmss}
          </p>
          <p className="mt-3 text-[0.7rem] uppercase tracking-[0.12em] text-muted-foreground">
            {running ? (paused ? "Paused" : "Running") : "Ready"}
          </p>
          <div className="mt-5 h-2 rounded-full bg-[var(--surface-2)] overflow-hidden">
            <div
              className="h-full bg-primary transition-all"
              style={{
                width: `${Math.min(100, progress)}%`,
                background: linkedHabit ? habitColor(linkedHabit.color) : "var(--primary)",
              }}
            />
          </div>
          <div className="mt-6 flex justify-center gap-2 flex-wrap">
            {!running && (
              <button
                type="button"
                onClick={start}
                className="rounded-full bg-primary px-6 py-3 text-sm font-semibold text-primary-foreground hover:shadow-glow transition-all"
              >
                Start
              </button>
            )}
            {running && !paused && (
              <button
                type="button"
                onClick={pause}
                className="rounded-full bg-primary px-6 py-3 text-sm font-semibold text-primary-foreground"
              >
                Pause
              </button>
            )}
            {running && paused && (
              <button
                type="button"
                onClick={start}
                className="rounded-full bg-primary px-6 py-3 text-sm font-semibold text-primary-foreground"
              >
                Resume
              </button>
            )}
            <button
              type="button"
              onClick={reset}
              className="rounded-full border border-border px-6 py-3 text-sm font-semibold"
            >
              Reset
            </button>
          </div>
        </section>

        <section className="rounded-2xl border border-border bg-[var(--surface)] p-5">
          <h3 className="font-display text-lg">Presets</h3>
          <div className="mt-3 flex flex-wrap gap-2">
            {PRESETS.map((preset) => (
              <button
                key={preset.label}
                type="button"
                disabled={running}
                onClick={() => {
                  setDuration(preset.sec);
                  setRemaining(preset.sec);
                }}
                className={
                  "rounded-full border px-4 py-2 text-sm transition-colors " +
                  (duration === preset.sec
                    ? "border-primary/60 bg-primary/15"
                    : "border-border bg-[var(--surface-2)]")
                }
              >
                {preset.label}
              </button>
            ))}
          </div>
        </section>

        {db.habits.length > 0 && (
          <section className="rounded-2xl border border-border bg-[var(--surface)] p-5">
            <h3 className="font-display text-lg">Link to a habit</h3>
            <p className="text-sm text-muted-foreground">
              When the session finishes, this habit will be marked done for today.
            </p>
            <select
              value={linkedHabitId}
              disabled={running}
              onChange={(e) => setLinkedHabitId(e.target.value)}
              className="mt-3 rounded-lg border border-border bg-[var(--surface-2)] px-3 py-2 text-sm w-full sm:w-auto"
            >
              <option value="">No linked habit</option>
              {db.habits.map((h) => (
                <option key={h.id} value={h.id}>
                  {h.icon} {h.name}
                  {h.defaultTimerMin ? ` · ${h.defaultTimerMin}m` : ""}
                </option>
              ))}
            </select>
          </section>
        )}
      </div>
    </AppShell>
  );
}
