import { useCallback, useEffect, useRef, useState } from 'react';
import type { AskResponse } from '@crcibuzz/contracts';
import { httpClient } from '../../shared/httpClient';

interface AskPanelProps {
  matchId: string;
  isAuthenticated: boolean;
  onRequireAuth: () => void;
  onClose?: () => void;
  variant?: 'panel' | 'popup';
}

interface QaItem {
  id: string;
  question: string;
  answer: string;
  source: AskResponse['source'];
}

const QUICK_PROMPTS = [
  'Live score & run rate?',
  'Upcoming matches?',
  'Last completed match result?',
  'Summary of the last over?',
];

const SOURCE_LABELS: Record<AskResponse['source'], string> = {
  deterministic: 'Live Stats',
  llm: 'Groq AI',
  fallback: 'Match Facts',
};

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      const result = String(reader.result ?? '');
      const commaIdx = result.indexOf(',');
      resolve(commaIdx >= 0 ? result.slice(commaIdx + 1) : result);
    };
    reader.onerror = () => reject(new Error('Could not read audio recording'));
    reader.readAsDataURL(blob);
  });
}

export function AskPanel({
  matchId,
  isAuthenticated,
  onRequireAuth,
  onClose,
  variant = 'panel',
}: AskPanelProps) {
  const [question, setQuestion] = useState('');
  const [thread, setThread] = useState<QaItem[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [voiceNote, setVoiceNote] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [recording, setRecording] = useState(false);
  const [transcribing, setTranscribing] = useState(false);
  const [speakingId, setSpeakingId] = useState<string | null>(null);
  const [autoSpeak, setAutoSpeak] = useState(false);

  const recorderRef = useRef<MediaRecorder | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const speakSeqRef = useRef(0);
  const chunksRef = useRef<BlobPart[]>([]);
  const bottomRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!isAuthenticated || !matchId) return;
    let active = true;
    httpClient
      .getAskHistory(matchId)
      .then((history) => {
        if (!active) return;
        setThread(
          history.map((item) => ({
            id: item.id ?? `${matchId}-${item.question ?? ''}`,
            question: item.question ?? '',
            answer: item.answer,
            source: item.source,
          })),
        );
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [isAuthenticated, matchId]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [thread.length, loading]);

  useEffect(() => {
    return () => {
      audioRef.current?.pause();
      if (recorderRef.current && recorderRef.current.state !== 'inactive') {
        recorderRef.current.stop();
      }
    };
  }, []);

  const stopSpeaking = useCallback(() => {
    speakSeqRef.current += 1;
    if (audioRef.current) {
      audioRef.current.pause();
      audioRef.current.currentTime = 0;
      audioRef.current = null;
    }
    setSpeakingId(null);
  }, []);

  const speakAnswer = useCallback(
    async (id: string, text: string) => {
      if (speakingId === id) {
        stopSpeaking();
        return;
      }
      setVoiceNote(null);
      stopSpeaking();
      const seq = speakSeqRef.current;
      setSpeakingId(id);
      try {
        const res = await httpClient.speakAskAnswer(matchId, text);
        if (speakSeqRef.current !== seq) return;
        const audio = new Audio(`data:${res.mimeType};base64,${res.audioBase64}`);
        audioRef.current = audio;
        audio.onended = () => {
          audioRef.current = null;
          setSpeakingId(null);
        };
        audio.onerror = () => {
          audioRef.current = null;
          setSpeakingId(null);
        };
        await audio.play();
      } catch (err) {
        if (speakSeqRef.current !== seq) return;
        audioRef.current = null;
        setSpeakingId(null);
        setVoiceNote((err as Error).message);
      }
    },
    [matchId, speakingId, stopSpeaking],
  );

  async function submitQuestion(rawQuestion: string) {
    const trimmed = rawQuestion.trim();
    if (!trimmed) return;
    if (!isAuthenticated) {
      onRequireAuth();
      return;
    }
    setLoading(true);
    setError(null);
    setVoiceNote(null);
    try {
      const res = await httpClient.askMatch(matchId, trimmed);
      const id = res.id ?? `${matchId}-${trimmed.slice(0, 16)}`;
      setThread((prev) => [
        ...prev.slice(-24),
        {
          id,
          question: trimmed,
          answer: res.answer,
          source: res.source,
        },
      ]);
      setQuestion('');
      if (autoSpeak) {
        void speakAnswer(id, res.answer);
      }
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  }

  async function toggleRecording() {
    if (!isAuthenticated) {
      onRequireAuth();
      return;
    }
    setVoiceNote(null);

    if (recording) {
      recorderRef.current?.stop();
      setRecording(false);
      return;
    }

    if (!navigator.mediaDevices?.getUserMedia) {
      setVoiceNote('Microphone recording is not supported in this browser.');
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const recorder = new MediaRecorder(stream);
      chunksRef.current = [];
      recorderRef.current = recorder;

      recorder.ondataavailable = (event) => {
        if (event.data.size > 0) chunksRef.current.push(event.data);
      };

      recorder.onstop = () => {
        stream.getTracks().forEach((t) => t.stop());
        const mimeType = recorder.mimeType || 'audio/webm';
        const blob = new Blob(chunksRef.current, { type: mimeType });
        if (blob.size === 0) return;

        setTranscribing(true);
        void blobToBase64(blob)
          .then((audioBase64) =>
            httpClient.transcribeAskAudio(matchId, audioBase64, mimeType),
          )
          .then((res) => {
            setQuestion(res.transcript);
          })
          .catch((err) => {
            setVoiceNote((err as Error).message);
          })
          .finally(() => {
            setTranscribing(false);
          });
      };

      recorder.start();
      setRecording(true);
    } catch {
      setVoiceNote('Microphone permission denied.');
    }
  }

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    void submitQuestion(question);
  }

  const isPopup = variant === 'popup';

  return (
    <div
      className={
        isPopup
          ? 'flex h-full flex-col bg-surface'
          : 'flex max-h-[500px] flex-col overflow-hidden rounded-2xl border border-secondary/25 bg-surface shadow-sm'
      }
    >
      {/* Header */}
      <div className="flex shrink-0 items-center justify-between gap-2 bg-secondary px-3 py-2 text-white">
        <div className="flex min-w-0 items-center gap-2">
          <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-white/20">
            <svg
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
              className="h-4 w-4"
            >
              <path d="M12 2a4 4 0 0 0-4 4v2H6a2 2 0 0 0-2 2v6a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-6a2 2 0 0 0-2-2h-2V6a4 4 0 0 0-4-4z" />
              <circle cx="9" cy="13" r="1" fill="currentColor" />
              <circle cx="15" cy="13" r="1" fill="currentColor" />
            </svg>
          </div>
          <div className="min-w-0">
            <h3 className="truncate text-sm font-bold leading-tight">Match Agent</h3>
            <p className="truncate text-[10px] text-white/80">
              Live • Upcoming • Completed stats
            </p>
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-1.5">
          {speakingId !== null && (
            <button
              type="button"
              onClick={stopSpeaking}
              title="Mute / stop speaking"
              aria-label="Mute chatbot voice"
              className="inline-flex items-center gap-1 rounded-full bg-white px-2 py-0.5 text-[10px] font-semibold text-danger shadow-sm transition hover:opacity-90"
            >
              <svg
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.2"
                strokeLinecap="round"
                strokeLinejoin="round"
                className="h-3 w-3"
              >
                <polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5" />
                <line x1="23" y1="9" x2="17" y2="15" />
                <line x1="17" y1="9" x2="23" y2="15" />
              </svg>
              Mute
            </button>
          )}
          <button
            type="button"
            onClick={() => {
              setAutoSpeak((prev) => {
                if (prev) stopSpeaking();
                return !prev;
              });
            }}
            title="Auto-play voice replies"
            className={`rounded-full px-2 py-0.5 text-[10px] font-semibold transition ${
              autoSpeak
                ? 'bg-white text-secondary'
                : 'bg-white/15 text-white hover:bg-white/25'
            }`}
          >
            {autoSpeak ? 'Voice On' : 'Voice'}
          </button>
          {onClose && (
            <button
              type="button"
              onClick={onClose}
              aria-label="Close Match Agent"
              className="rounded-full p-1 text-white/80 transition hover:bg-white/20 hover:text-white"
            >
              <svg
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.2"
                strokeLinecap="round"
                className="h-4 w-4"
              >
                <path d="M6 6l12 12M18 6L6 18" />
              </svg>
            </button>
          )}
        </div>
      </div>

      {/* Scrollable conversation body */}
      <div className="flex-1 space-y-2.5 overflow-y-auto bg-canvas/50 px-3 py-2.5">
        {thread.length === 0 ? (
          <div className="flex h-full flex-col justify-center space-y-2 py-1">
            <div className="rounded-xl border border-soft bg-surface p-2.5 text-center shadow-sm">
              <p className="text-[11px] font-semibold text-ink">
                Ask about match stats
              </p>
              <p className="mt-0.5 text-[10px] leading-snug text-ink-secondary">
                Live, upcoming &amp; completed stats only. Type or tap mic below.
              </p>
            </div>

            <div className="flex flex-col gap-1">
              {QUICK_PROMPTS.map((prompt) => (
                <button
                  key={prompt}
                  type="button"
                  disabled={loading}
                  onClick={() => void submitQuestion(prompt)}
                  className="rounded-lg border border-soft bg-surface px-2.5 py-1.5 text-left text-[11px] font-medium text-ink transition hover:border-secondary/50 hover:bg-secondary-soft/60 hover:text-secondary disabled:opacity-50"
                >
                  {prompt}
                </button>
              ))}
            </div>
          </div>
        ) : (
          <>
            {thread.map((item) => (
              <div key={item.id} className="space-y-2 text-xs">
                <div className="flex justify-end">
                  <div className="max-w-[85%] rounded-2xl rounded-br-sm bg-primary px-3 py-2 font-medium text-white shadow-sm">
                    {item.question}
                  </div>
                </div>
                <div className="flex justify-start">
                  <div className="max-w-[90%] rounded-2xl rounded-bl-sm border border-soft bg-surface px-3 py-2.5 text-ink shadow-sm">
                    <p className="whitespace-pre-line leading-relaxed">{item.answer}</p>
                    <div className="mt-2 flex items-center justify-between gap-2 border-t border-soft/70 pt-1.5">
                      <span className="rounded-full bg-secondary-soft px-2 py-0.5 text-[9px] font-bold uppercase tracking-wider text-secondary">
                        {SOURCE_LABELS[item.source]}
                      </span>
                      <button
                        type="button"
                        onClick={() => void speakAnswer(item.id, item.answer)}
                        aria-label={
                          speakingId === item.id ? 'Stop speaking' : 'Listen to answer'
                        }
                        className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-semibold transition ${
                          speakingId === item.id
                            ? 'bg-danger-soft text-danger hover:opacity-90'
                            : 'text-secondary hover:bg-secondary-soft'
                        }`}
                      >
                        {speakingId === item.id ? (
                          <svg
                            viewBox="0 0 24 24"
                            fill="none"
                            stroke="currentColor"
                            strokeWidth="2.2"
                            strokeLinecap="round"
                            strokeLinejoin="round"
                            className="h-3 w-3"
                          >
                            <polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5" />
                            <line x1="23" y1="9" x2="17" y2="15" />
                            <line x1="17" y1="9" x2="23" y2="15" />
                          </svg>
                        ) : (
                          <svg
                            viewBox="0 0 24 24"
                            fill="none"
                            stroke="currentColor"
                            strokeWidth="2"
                            strokeLinecap="round"
                            strokeLinejoin="round"
                            className="h-3 w-3"
                          >
                            <polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5" />
                            <path d="M15.54 8.46a5 5 0 0 1 0 7.07" />
                          </svg>
                        )}
                        {speakingId === item.id ? 'Mute' : 'Listen'}
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            ))}

            {loading && (
              <div className="flex justify-start">
                <div className="rounded-2xl rounded-bl-sm border border-soft bg-surface px-3.5 py-2 text-xs text-ink-muted shadow-sm">
                  Checking match stats...
                </div>
              </div>
            )}

            <div className="flex gap-1.5 overflow-x-auto pt-1 pb-0.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
              {QUICK_PROMPTS.map((prompt) => (
                <button
                  key={prompt}
                  type="button"
                  disabled={loading}
                  onClick={() => void submitQuestion(prompt)}
                  className="shrink-0 rounded-full border border-soft bg-surface px-2.5 py-1 text-[10px] font-medium text-ink-secondary transition hover:border-secondary/50 hover:text-secondary disabled:opacity-50"
                >
                  {prompt}
                </button>
              ))}
            </div>
            <div ref={bottomRef} />
          </>
        )}
      </div>

      {/* Inline status / errors */}
      {(voiceNote || error) && (
        <div className="shrink-0 border-t border-soft bg-surface px-3.5 py-1.5">
          {voiceNote && (
            <p role="status" className="text-[11px] font-medium text-warm">
              {voiceNote}
            </p>
          )}
          {error && (
            <p role="alert" className="text-[11px] font-medium text-danger">
              {error}
            </p>
          )}
        </div>
      )}

      {/* Pinned bottom composer */}
      <form
        onSubmit={handleSubmit}
        className="flex shrink-0 items-center gap-1.5 border-t border-soft bg-surface px-2.5 py-2"
      >
        <button
          type="button"
          onClick={() => void toggleRecording()}
          disabled={transcribing}
          title={recording ? 'Stop recording' : 'Speak question'}
          aria-label={recording ? 'Stop recording' : 'Record voice question'}
          className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full border transition ${
            recording
              ? 'border-danger bg-danger text-white animate-pulse'
              : 'border-soft bg-subtle text-ink-secondary hover:border-secondary/50 hover:bg-secondary-soft hover:text-secondary'
          } disabled:opacity-50`}
        >
          <svg
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
            className="h-3.5 w-3.5"
          >
            <path d="M12 1a3 3 0 0 0-3 3v8a3 3 0 0 0 6 0V4a3 3 0 0 0-3-3z" />
            <path d="M19 10v2a7 7 0 0 1-14 0v-2" />
            <line x1="12" y1="19" x2="12" y2="23" />
          </svg>
        </button>

        <input
          type="text"
          maxLength={400}
          value={question}
          onChange={(e) => setQuestion(e.target.value)}
          placeholder={
            recording
              ? 'Listening...'
              : transcribing
                ? 'Transcribing...'
                : 'Ask about match stats...'
          }
          className="min-w-0 flex-1 rounded-full border border-soft bg-subtle px-3 py-1.5 text-[11px] text-ink placeholder:text-ink-muted focus:border-secondary focus:bg-surface focus:outline-none"
        />

        <button
          type="submit"
          disabled={loading || !question.trim()}
          aria-label="Send question"
          className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-secondary text-white transition hover:opacity-90 disabled:opacity-40"
        >
          <svg
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.2"
            strokeLinecap="round"
            strokeLinejoin="round"
            className="h-3.5 w-3.5"
          >
            <line x1="22" y1="2" x2="11" y2="13" />
            <polygon points="22 2 15 22 11 13 2 9 22 2" />
          </svg>
        </button>
      </form>
    </div>
  );
}
