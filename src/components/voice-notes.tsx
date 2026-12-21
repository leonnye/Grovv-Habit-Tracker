import { useEffect, useRef, useState } from "react";
import {
  addJournalVoice,
  appendJournalText,
  removeJournalVoice,
  type VoiceNote,
} from "@/lib/habits";
import { canTranscribe, startLiveTranscription } from "@/lib/transcribe";
import {
  deleteRemoteVoice,
  deleteVoiceBlob,
  formatVoiceDuration,
  getVoiceObjectUrl,
  pickRecorderMime,
  putVoiceBlob,
  uploadVoiceBlob,
} from "@/lib/voice";

const MAX_MS = 3 * 60 * 1000;

export function VoiceNotes({ date, voices }: { date: Date; voices: VoiceNote[] }) {
  const [recording, setRecording] = useState(false);
  const [elapsed, setElapsed] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const startedAtRef = useRef(0);
  const timerRef = useRef<number | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const stopTranscriptRef = useRef<(() => void) | null>(null);
  const transcriptRef = useRef("");

  const stopTracks = () => {
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
  };

  useEffect(() => {
    return () => {
      if (timerRef.current) window.clearInterval(timerRef.current);
      recorderRef.current?.stop();
      stopTracks();
    };
  }, []);

  const start = async () => {
    setError(null);
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === "undefined") {
      setError("Voice notes need a browser that can record audio.");
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      streamRef.current = stream;
      const mime = pickRecorderMime();
      const recorder = mime
        ? new MediaRecorder(stream, { mimeType: mime })
        : new MediaRecorder(stream);
      chunksRef.current = [];
      recorder.ondataavailable = (e) => {
        if (e.data.size > 0) chunksRef.current.push(e.data);
      };
      recorder.onstop = () => {
        void finish(recorder.mimeType || mime || "audio/webm");
      };
      recorderRef.current = recorder;
      startedAtRef.current = Date.now();
      transcriptRef.current = "";
      stopTranscriptRef.current = canTranscribe()
        ? startLiveTranscription((text) => {
            transcriptRef.current = text;
          })
        : null;
      setElapsed(0);
      setRecording(true);
      recorder.start();
      timerRef.current = window.setInterval(() => {
        const ms = Date.now() - startedAtRef.current;
        setElapsed(ms);
        if (ms >= MAX_MS) stop();
      }, 200);
    } catch {
      stopTracks();
      setError("Microphone permission is needed to record a voice note.");
    }
  };

  const stop = () => {
    if (timerRef.current) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
    stopTranscriptRef.current?.();
    stopTranscriptRef.current = null;
    const recorder = recorderRef.current;
    if (recorder && recorder.state !== "inactive") recorder.stop();
    setRecording(false);
  };

  const finish = async (mime: string) => {
    stopTracks();
    const durationMs = Math.max(0, Date.now() - startedAtRef.current);
    const blob = new Blob(chunksRef.current, { type: mime });
    chunksRef.current = [];
    if (blob.size < 200 || durationMs < 400) {
      setError("That recording was too short. Try again.");
      return;
    }
    const id = crypto.randomUUID();
    try {
      await putVoiceBlob(id, blob);
      const storagePath = (await uploadVoiceBlob(id, blob)) ?? undefined;
      addJournalVoice(date, {
        id,
        durationMs,
        createdAt: new Date().toISOString(),
        transcript: transcriptRef.current || undefined,
        storagePath,
      });
    } catch {
      setError("Could not save the voice note on this device.");
    }
  };

  const onDelete = async (voice: VoiceNote) => {
    removeJournalVoice(date, voice.id);
    await deleteVoiceBlob(voice.id);
    if (voice.storagePath) await deleteRemoteVoice(voice.storagePath);
  };

  return (
    <div className="mt-4">
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <div>
          <div className="text-[0.65rem] uppercase tracking-[0.1em] text-muted-foreground">
            Voice notes
          </div>
          <p className="text-xs text-muted-foreground mt-0.5">
            Record up to 3 minutes. Signed-in notes sync with your account.
          </p>
        </div>
        {recording ? (
          <button
            type="button"
            onClick={stop}
            className="rounded-full bg-[color:var(--destructive)] px-4 py-2 text-xs font-semibold text-white"
          >
            Stop · {formatVoiceDuration(elapsed)}
          </button>
        ) : (
          <button
            type="button"
            onClick={() => void start()}
            disabled={voices.length >= 20}
            className="rounded-full border border-border bg-[var(--surface-2)] px-4 py-2 text-xs font-semibold disabled:opacity-50"
          >
            Record voice note
          </button>
        )}
      </div>
      {error && <p className="mt-2 text-xs text-[color:var(--destructive)]">{error}</p>}
      {voices.length > 0 && (
        <ul className="mt-3 space-y-2">
          {voices.map((voice) => (
            <VoiceNoteRow
              key={voice.id}
              voice={voice}
              date={date}
              onDelete={() => void onDelete(voice)}
            />
          ))}
        </ul>
      )}
    </div>
  );
}

export function VoiceNoteRow({
  voice,
  date,
  onDelete,
}: {
  voice: VoiceNote;
  date?: Date;
  onDelete?: () => void;
}) {
  const [url, setUrl] = useState<string | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const [playing, setPlaying] = useState(false);

  useEffect(() => {
    let active = true;
    let current: string | null = null;
    void (async () => {
      const next = await getVoiceObjectUrl(voice.id, voice.storagePath);
      if (!active) {
        if (next) URL.revokeObjectURL(next);
        return;
      }
      current = next;
      setUrl(next);
    })();
    return () => {
      active = false;
      const audio = audioRef.current;
      audio?.pause();
      if (current) URL.revokeObjectURL(current);
    };
  }, [voice.id, voice.storagePath]);

  const toggle = () => {
    const audio = audioRef.current;
    if (!audio) return;
    if (playing) {
      audio.pause();
      setPlaying(false);
    } else {
      void audio.play();
      setPlaying(true);
    }
  };

  return (
    <li className="flex items-center gap-2 rounded-xl border border-border bg-[var(--surface-2)] px-3 py-2">
      <button
        type="button"
        onClick={toggle}
        disabled={!url}
        className="size-8 rounded-full bg-primary text-primary-foreground text-xs font-semibold disabled:opacity-50"
        aria-label={playing ? "Pause voice note" : "Play voice note"}
      >
        {playing ? "❚❚" : "▶"}
      </button>
      <div className="min-w-0 flex-1">
        <div className="text-sm font-medium">Voice note</div>
        <div className="text-[0.65rem] text-muted-foreground">
          {formatVoiceDuration(voice.durationMs)}
        </div>
        {voice.transcript && (
          <p className="text-xs text-muted-foreground mt-0.5 line-clamp-2">{voice.transcript}</p>
        )}
      </div>
      {url && (
        <audio ref={audioRef} src={url} onEnded={() => setPlaying(false)} className="hidden" />
      )}
      {voice.transcript && date && (
        <button
          type="button"
          onClick={() => appendJournalText(date, voice.transcript ?? "")}
          className="text-[0.7rem] text-primary hover:underline"
        >
          Add to journal
        </button>
      )}
      {onDelete && (
        <button
          type="button"
          onClick={onDelete}
          className="text-[0.7rem] text-[color:var(--destructive)] hover:underline"
        >
          Delete
        </button>
      )}
    </li>
  );
}
