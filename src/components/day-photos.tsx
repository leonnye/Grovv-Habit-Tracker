import { useEffect, useRef, useState } from "react";
import { useAuth } from "@/lib/auth";
import { listPhotos, uploadPhoto, type PhotoWithUrl } from "@/lib/photos";
import { isSupabaseConfigured } from "@/lib/supabase";

export function DayPhotos({
  date,
  habitId,
  label,
}: {
  date: string;
  habitId?: string;
  label: string;
}) {
  const auth = useAuth();
  const configured = isSupabaseConfigured();
  const inputRef = useRef<HTMLInputElement>(null);
  const [photos, setPhotos] = useState<PhotoWithUrl[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const refresh = async () => {
    if (!configured || !auth.user) return;
    try {
      const all = await listPhotos();
      setPhotos(
        all.filter((photo) => photo.logged_on === date && (!habitId || photo.habit_id === habitId)),
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't load photos.");
    }
  };

  useEffect(() => {
    void refresh();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [date, habitId, auth.user, configured]);

  if (!configured || !auth.user) {
    return (
      <p className="mt-3 text-xs text-muted-foreground">
        Sign in to attach a photo to this {label}.
      </p>
    );
  }

  return (
    <div className="mt-3">
      <div className="flex items-center justify-between gap-2">
        <span className="text-[0.65rem] uppercase tracking-[0.1em] text-muted-foreground">
          Photos
        </span>
        <button
          type="button"
          disabled={busy}
          onClick={() => inputRef.current?.click()}
          className="rounded-full border border-border px-3 py-1 text-xs font-semibold"
        >
          {busy ? "Uploading…" : "Attach photo"}
        </button>
        <input
          ref={inputRef}
          type="file"
          accept="image/*"
          className="sr-only"
          onChange={(e) => {
            const file = e.target.files?.[0];
            e.currentTarget.value = "";
            if (!file) return;
            setBusy(true);
            setError(null);
            void uploadPhoto({ file, habitId, loggedOn: date })
              .then(() => refresh())
              .catch((err: unknown) =>
                setError(err instanceof Error ? err.message : "Upload failed."),
              )
              .finally(() => setBusy(false));
          }}
        />
      </div>
      {error && <p className="mt-2 text-xs text-[color:var(--destructive)]">{error}</p>}
      {photos.length > 0 && (
        <div className="mt-2 grid grid-cols-3 gap-2">
          {photos.map((photo) => (
            <img
              key={photo.id}
              src={photo.signedUrl}
              alt={photo.caption ?? "Attached photo"}
              className="aspect-square w-full rounded-lg object-cover"
            />
          ))}
        </div>
      )}
    </div>
  );
}
