type SpeechRecognitionLike = {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  start: () => void;
  stop: () => void;
  onresult: ((event: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
  onerror: (() => void) | null;
  onend: (() => void) | null;
};

function recognitionCtor(): (new () => SpeechRecognitionLike) | null {
  if (typeof window === "undefined") return null;
  const w = window as Window & {
    SpeechRecognition?: new () => SpeechRecognitionLike;
    webkitSpeechRecognition?: new () => SpeechRecognitionLike;
  };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

export function canTranscribe(): boolean {
  return Boolean(recognitionCtor());
}

/** Live transcription while the microphone is already in use for a voice note. */
export function startLiveTranscription(onText: (text: string) => void): () => void {
  const Ctor = recognitionCtor();
  if (!Ctor) return () => undefined;
  const recognition = new Ctor();
  recognition.lang = navigator.language || "en-US";
  recognition.continuous = true;
  recognition.interimResults = true;
  let finalText = "";
  recognition.onresult = (event) => {
    let interim = "";
    for (let i = 0; i < event.results.length; i++) {
      const piece = event.results[i]?.[0]?.transcript ?? "";
      interim += piece;
    }
    finalText = interim.trim();
    if (finalText) onText(finalText);
  };
  recognition.onerror = () => undefined;
  try {
    recognition.start();
  } catch {
    return () => undefined;
  }
  return () => {
    try {
      recognition.stop();
    } catch {
      /* ignore */
    }
  };
}
