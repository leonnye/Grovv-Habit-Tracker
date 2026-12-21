import { useMemo, useState } from "react";
import { DayPhotos } from "@/components/day-photos";
import {
  addDays,
  clearStrictDay,
  habitColor,
  markStrictDay,
  pendingStrictReviews,
  streakFor,
  strictDayStatus,
  ymd,
  type Habit,
  type HabitDb,
} from "@/lib/habits";

export function StrictCatchUp({ db }: { db: HabitDb }) {
  const pending = useMemo(() => pendingStrictReviews(db), [db]);
  if (pending.length === 0) return null;

  return (
    <section className="mb-6 rounded-2xl border border-[color:var(--destructive)]/30 bg-[var(--surface)] p-5 grovv-fade-up">
      <p className="text-[0.65rem] uppercase tracking-[0.14em] text-[color:var(--destructive)] font-semibold">
        Catch up
      </p>
      <h2 className="font-display text-lg font-semibold mt-1">Review the days you missed</h2>
      <p className="text-sm text-muted-foreground mt-1 mb-4">
        You were away, so these strict habits were never marked. Tick green if you did it, or cross
        red if you did not.
      </p>
      <ul className="space-y-2">
        {pending.map(({ habit, date }) => (
          <li
            key={`${habit.id}:${date}`}
            className="flex items-center justify-between gap-3 rounded-xl border border-border bg-[var(--surface-2)] px-3 py-2.5"
          >
            <div className="min-w-0">
              <div className="text-sm font-medium truncate">
                {habit.icon} {habit.name}
              </div>
              <div className="text-[0.7rem] text-muted-foreground">
                {new Date(date + "T12:00:00").toLocaleDateString(undefined, {
                  weekday: "short",
                  month: "short",
                  day: "numeric",
                })}
              </div>
            </div>
            <StrictMarks habitId={habit.id} date={date} />
          </li>
        ))}
      </ul>
    </section>
  );
}

export function StrictHabitsSection({ db, today }: { db: HabitDb; today: Date }) {
  const strict = db.habits.filter((h) => h.strict);
  if (strict.length === 0) return null;

  return (
    <section className="rounded-2xl border border-border bg-[var(--surface)] p-5 sm:p-6 mb-6">
      <div className="flex items-center justify-between mb-1 gap-3">
        <h2 className="font-display text-lg font-semibold">Strict habits</h2>
        <span className="text-xs text-muted-foreground">
          {strict.filter((h) => strictDayStatus(db, h, today) === "done").length}/{strict.length}{" "}
          marked done
        </span>
      </div>
      <p className="text-xs text-muted-foreground mb-4">
        Every due day needs a mark. Green means you did it. Red means you missed it.
      </p>
      <ul className="flex flex-col gap-3">
        {strict.map((habit) => (
          <StrictHabitRow key={habit.id} db={db} habit={habit} today={today} />
        ))}
      </ul>
    </section>
  );
}

function StrictHabitRow({ db, habit, today }: { db: HabitDb; habit: Habit; today: Date }) {
  const status = strictDayStatus(db, habit, today);
  const streak = streakFor(db, habit.id, today);
  const days = Array.from({ length: 14 }, (_, i) => addDays(today, -(13 - i)));

  return (
    <li className="rounded-xl border border-border bg-[var(--surface-2)] px-4 py-3">
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <div
            className="size-10 rounded-xl grid place-items-center text-base shrink-0"
            style={{
              background: `color-mix(in oklab, ${habitColor(habit.color)} 15%, transparent)`,
            }}
          >
            {habit.icon}
          </div>
          <div className="min-w-0">
            <div className="text-sm font-medium truncate">{habit.name}</div>
            <div className="text-[0.7rem] text-muted-foreground">
              {status === "done"
                ? "Done today"
                : status === "missed"
                  ? "Missed today"
                  : status === "off"
                    ? "Not due today"
                    : "Mark today"}
              {streak > 0 ? ` · ${streak} day streak` : ""}
            </div>
          </div>
        </div>
        {status !== "off" && <StrictMarks habitId={habit.id} date={ymd(today)} status={status} />}
      </div>
      {status === "missed" && db.checkinMeta[habit.id]?.[ymd(today)]?.missReason && (
        <p className="mt-2 text-xs text-muted-foreground">
          Missed because: {db.checkinMeta[habit.id]?.[ymd(today)]?.missReason}
        </p>
      )}
      <DayPhotos date={ymd(today)} habitId={habit.id} label="habit" />
      <div className="mt-3 flex gap-1">
        {days.map((d) => {
          const s = strictDayStatus(db, habit, d);
          return (
            <span
              key={ymd(d)}
              title={`${ymd(d)} · ${s}`}
              className={
                "flex-1 h-2 rounded-full " +
                (s === "done"
                  ? "bg-[color:var(--success)]"
                  : s === "missed"
                    ? "bg-[color:var(--destructive)]"
                    : s === "open"
                      ? "bg-[color:var(--warning)]/70"
                      : "bg-border")
              }
            />
          );
        })}
      </div>
    </li>
  );
}

function StrictMarks({
  habitId,
  date,
  status,
}: {
  habitId: string;
  date: string;
  status?: "done" | "missed" | "open" | "off";
}) {
  const when = new Date(date + "T12:00:00");
  const [asking, setAsking] = useState(false);
  const [reason, setReason] = useState("");
  return (
    <div className="flex flex-col items-end gap-2">
      <div className="flex items-center gap-1.5 shrink-0">
        <button
          type="button"
          aria-label="Mark done"
          aria-pressed={status === "done"}
          onClick={() =>
            status === "done" ? clearStrictDay(habitId, when) : markStrictDay(habitId, when, "done")
          }
          className={
            "size-9 rounded-full grid place-items-center text-sm font-bold " +
            (status === "done"
              ? "bg-[color:var(--success)] text-white"
              : "border border-[color:var(--success)]/40 text-[color:var(--success)]")
          }
        >
          ✓
        </button>
        <button
          type="button"
          aria-label="Mark missed"
          aria-pressed={status === "missed"}
          onClick={() => {
            if (status === "missed") clearStrictDay(habitId, when);
            else setAsking(true);
          }}
          className={
            "size-9 rounded-full grid place-items-center text-sm font-bold " +
            (status === "missed"
              ? "bg-[color:var(--destructive)] text-white"
              : "border border-[color:var(--destructive)]/40 text-[color:var(--destructive)]")
          }
        >
          ✕
        </button>
      </div>
      {asking && (
        <form
          className="flex w-full max-w-xs gap-1"
          onSubmit={(e) => {
            e.preventDefault();
            markStrictDay(habitId, when, "missed", reason);
            setAsking(false);
            setReason("");
          }}
        >
          <input
            autoFocus
            value={reason}
            onChange={(e) => setReason(e.target.value.slice(0, 140))}
            placeholder="Why was it missed?"
            className="min-w-0 flex-1 rounded-lg border border-border bg-[var(--surface)] px-2 py-1 text-xs"
          />
          <button
            type="submit"
            className="rounded-full bg-[color:var(--destructive)] px-2 py-1 text-xs text-white"
          >
            Save
          </button>
        </form>
      )}
    </div>
  );
}
