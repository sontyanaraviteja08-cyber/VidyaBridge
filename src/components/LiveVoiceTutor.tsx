import {
  Loader2,
  Mic,
  MicOff,
  PhoneOff,
  RotateCcw,
  Send,
  Square,
  Volume2,
} from 'lucide-react';
import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { formatTimeNow } from '../lib/audioClient';

type LivePhase = 'idle' | 'connecting' | 'listening' | 'thinking' | 'speaking';

interface LiveTurnMessage {
  id: string;
  role: 'student' | 'teacher';
  text: string;
  timestamp: string;
}

interface LiveVoiceTutorProps {
  lessonTitle: string;
  subject: string;
  grade: string;
  homeLanguage: string;
  onLanguageChange: (language: string) => void;
}

const LIVE_LANGUAGE_OPTIONS = [
  { value: 'English & Telugu', label: 'English & Telugu' },
  { value: 'Simple English Only', label: 'English Only' },
  { value: 'Hindi', label: 'English & Hindi' },
  { value: 'Tamil', label: 'English & Tamil' },
  { value: 'Kannada', label: 'English & Kannada' },
  { value: 'Marathi', label: 'English & Marathi' },
  { value: 'Bengali', label: 'English & Bengali' },
  { value: 'Spanish', label: 'English & Spanish' },
];

function normalizeLiveLanguage(homeLanguage: string): string {
  if (homeLanguage === 'Telugu') return 'English & Telugu';
  if (homeLanguage === 'Simple English Only') return 'Simple English Only';
  return homeLanguage;
}

function downsampleTo16k(input: Float32Array, sourceRate: number): Float32Array {
  if (sourceRate === 16000) return input;
  const ratio = sourceRate / 16000;
  const outLength = Math.floor(input.length / ratio);
  const result = new Float32Array(outLength);
  for (let i = 0; i < outLength; i++) {
    const start = Math.floor(i * ratio);
    const end = Math.min(input.length, Math.floor((i + 1) * ratio));
    let sum = 0;
    let count = 0;
    for (let j = start; j < end; j++) {
      sum += input[j];
      count += 1;
    }
    result[i] = count > 0 ? sum / count : input[start] || 0;
  }
  return result;
}

function float32ToPcm16Base64(float32: Float32Array): string {
  const pcm16 = new Int16Array(float32.length);
  for (let i = 0; i < float32.length; i++) {
    const clamped = Math.max(-1, Math.min(1, float32[i]));
    pcm16[i] = clamped < 0 ? clamped * 0x8000 : clamped * 0x7fff;
  }
  const bytes = new Uint8Array(pcm16.buffer);
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

function base64Pcm16ToFloat32(base64: string): Float32Array {
  const binary = atob(base64);
  const len = binary.length;
  const bytes = new Uint8Array(len);
  for (let i = 0; i < len; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  const int16 = new Int16Array(bytes.buffer, 0, Math.floor(bytes.byteLength / 2));
  const float32 = new Float32Array(int16.length);
  for (let i = 0; i < int16.length; i++) {
    float32[i] = int16[i] / 32768;
  }
  return float32;
}

export function LiveVoiceTutor({
  lessonTitle,
  subject,
  grade,
  homeLanguage,
  onLanguageChange,
}: LiveVoiceTutorProps) {
  const [phase, setPhase] = useState<LivePhase>('idle');
  const [liveLanguage, setLiveLanguage] = useState<string>(() =>
    normalizeLiveLanguage(homeLanguage),
  );
  const [isConnected, setIsConnected] = useState(false);
  const [isReplaying, setIsReplaying] = useState(false);
  const [hasReplayAudio, setHasReplayAudio] = useState(false);
  const [error, setError] = useState('');
  const [micLevel, setMicLevel] = useState(0);
  const [typedFollowUp, setTypedFollowUp] = useState('');

  const [messages, setMessages] = useState<LiveTurnMessage[]>([]);
  const [liveStudentDraft, setLiveStudentDraft] = useState('');
  const [liveTeacherDraft, setLiveTeacherDraft] = useState('');

  // Mutable refs for audio graph & callbacks (avoid stale closures)
  const wsRef = useRef<WebSocket | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const inputCtxRef = useRef<AudioContext | null>(null);
  const processorRef = useRef<ScriptProcessorNode | null>(null);
  const sourceNodeRef = useRef<MediaStreamAudioSourceNode | null>(null);
  const silenceGainRef = useRef<GainNode | null>(null);

  const outputCtxRef = useRef<AudioContext | null>(null);
  const nextStartTimeRef = useRef(0);
  const activeSourcesRef = useRef<Set<AudioBufferSourceNode>>(new Set());

  const currentTurnChunksRef = useRef<Float32Array[]>([]);
  const lastTurnChunksRef = useRef<Float32Array[]>([]);
  const studentDraftRef = useRef('');
  const teacherDraftRef = useRef('');
  const phaseRef = useRef<LivePhase>('idle');
  const isConnectedRef = useRef(false);
  const isReplayingRef = useRef(false);
  const muteCurrentTurnRef = useRef(false);
  const userSpokeRecentlyRef = useRef(false);
  const lastSpeechAtRef = useRef(0);
  const scrollEndRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    phaseRef.current = phase;
  }, [phase]);

  useEffect(() => {
    isConnectedRef.current = isConnected;
  }, [isConnected]);

  useEffect(() => {
    isReplayingRef.current = isReplaying;
  }, [isReplaying]);

  useEffect(() => {
    scrollEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }, [messages, liveStudentDraft, liveTeacherDraft]);

  // Sync language dropdown if changed in parent toolbar
  useEffect(() => {
    const normalized = normalizeLiveLanguage(homeLanguage);
    setLiveLanguage(normalized);
  }, [homeLanguage]);

  // Push live context updates whenever lesson or language changes during an active session
  useEffect(() => {
    if (isConnectedRef.current && wsRef.current?.readyState === WebSocket.OPEN) {
      wsRef.current.send(
        JSON.stringify({
          type: 'context_update',
          lessonTitle,
          subject,
          grade,
          language: liveLanguage,
        }),
      );
    }
  }, [lessonTitle, subject, grade, liveLanguage]);

  const ensureOutputAudioContext = useCallback((): AudioContext => {
    let ctx = outputCtxRef.current;
    if (!ctx || ctx.state === 'closed') {
      ctx = new AudioContext({ sampleRate: 24000 });
      outputCtxRef.current = ctx;
    }
    if (ctx.state === 'suspended') {
      ctx.resume().catch(() => {
        // Autoplay policy will resume on gesture
      });
    }
    return ctx;
  }, []);

  const stopPlayback = useCallback((returnToListening: boolean, muteRemainingTurn = false) => {
    for (const source of activeSourcesRef.current) {
      try {
        source.onended = null;
        source.stop();
        source.disconnect();
      } catch {
        // Ignore already-stopped nodes
      }
    }
    activeSourcesRef.current.clear();
    nextStartTimeRef.current = 0;
    setIsReplaying(false);
    isReplayingRef.current = false;
    if (muteRemainingTurn) {
      muteCurrentTurnRef.current = true;
    }

    if (returnToListening && isConnectedRef.current) {
      setPhase('listening');
      phaseRef.current = 'listening';
    } else if (!isConnectedRef.current) {
      setPhase('idle');
      phaseRef.current = 'idle';
    }
  }, []);

  const stopMicrophone = useCallback(() => {
    if (processorRef.current) {
      try {
        processorRef.current.onaudioprocess = null;
        processorRef.current.disconnect();
      } catch {
        // ignore
      }
      processorRef.current = null;
    }
    if (sourceNodeRef.current) {
      try {
        sourceNodeRef.current.disconnect();
      } catch {
        // ignore
      }
      sourceNodeRef.current = null;
    }
    if (silenceGainRef.current) {
      try {
        silenceGainRef.current.disconnect();
      } catch {
        // ignore
      }
      silenceGainRef.current = null;
    }
    if (mediaStreamRef.current) {
      mediaStreamRef.current.getTracks().forEach((track) => track.stop());
      mediaStreamRef.current = null;
    }
    if (inputCtxRef.current) {
      inputCtxRef.current.close().catch(() => {
        // ignore
      });
      inputCtxRef.current = null;
    }
    setMicLevel(0);
  }, []);

  const commitStudentDraft = useCallback(() => {
    const text = studentDraftRef.current.trim();
    if (!text) return;
    studentDraftRef.current = '';
    setLiveStudentDraft('');
    setMessages((prev) => [
      ...prev,
      {
        id: `stu-live-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        role: 'student',
        text,
        timestamp: formatTimeNow(),
      },
    ]);
  }, []);

  const commitTeacherDraft = useCallback(() => {
    const text = teacherDraftRef.current.trim();
    if (!text) return;
    teacherDraftRef.current = '';
    setLiveTeacherDraft('');
    setMessages((prev) => [
      ...prev,
      {
        id: `tch-live-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        role: 'teacher',
        text,
        timestamp: formatTimeNow(),
      },
    ]);
  }, []);

  const endConversation = useCallback(() => {
    commitStudentDraft();
    commitTeacherDraft();

    if (currentTurnChunksRef.current.length > 0) {
      lastTurnChunksRef.current = [...currentTurnChunksRef.current];
      currentTurnChunksRef.current = [];
      setHasReplayAudio(true);
    }

    stopMicrophone();
    stopPlayback(false);

    if (wsRef.current) {
      const ws = wsRef.current;
      wsRef.current = null;
      try {
        if (ws.readyState === WebSocket.OPEN) {
          ws.send(JSON.stringify({ type: 'stop' }));
        }
        ws.close();
      } catch {
        // ignore
      }
    }

    setIsConnected(false);
    isConnectedRef.current = false;
    muteCurrentTurnRef.current = false;
    setPhase('idle');
    phaseRef.current = 'idle';
    userSpokeRecentlyRef.current = false;
  }, [commitStudentDraft, commitTeacherDraft, stopMicrophone, stopPlayback]);

  // Cleanup everything on unmount
  useEffect(() => {
    return () => {
      stopMicrophone();
      stopPlayback(false);
      if (wsRef.current) {
        try {
          wsRef.current.close();
        } catch {
          // ignore
        }
        wsRef.current = null;
      }
      if (outputCtxRef.current && outputCtxRef.current.state !== 'closed') {
        outputCtxRef.current.close().catch(() => {
          // ignore
        });
      }
    };
  }, [stopMicrophone, stopPlayback]);

  const scheduleAudioChunk = useCallback(
    (float32: Float32Array, isReplay = false) => {
      const ctx = ensureOutputAudioContext();
      const buffer = ctx.createBuffer(1, float32.length, 24000);
      buffer.getChannelData(0).set(float32);

      const source = ctx.createBufferSource();
      source.buffer = buffer;
      source.connect(ctx.destination);

      const startAt = Math.max(ctx.currentTime + 0.01, nextStartTimeRef.current);
      source.start(startAt);
      nextStartTimeRef.current = startAt + buffer.duration;

      activeSourcesRef.current.add(source);
      setPhase('speaking');
      phaseRef.current = 'speaking';

      source.onended = () => {
        activeSourcesRef.current.delete(source);
        if (activeSourcesRef.current.size === 0) {
          nextStartTimeRef.current = 0;
          if (isReplay) {
            setIsReplaying(false);
            isReplayingRef.current = false;
          }
          if (isConnectedRef.current) {
            setPhase('listening');
            phaseRef.current = 'listening';
          } else {
            setPhase('idle');
            phaseRef.current = 'idle';
          }
        }
      };
    },
    [ensureOutputAudioContext],
  );

  const handleReplayLastAnswer = useCallback(() => {
    const chunks =
      lastTurnChunksRef.current.length > 0
        ? lastTurnChunksRef.current
        : currentTurnChunksRef.current;
    if (chunks.length === 0) return;

    stopPlayback(false);
    setError('');
    setIsReplaying(true);
    isReplayingRef.current = true;
    nextStartTimeRef.current = 0;

    // Combine into one seamless buffer for clean gapless replay
    let totalSamples = 0;
    for (const chunk of chunks) totalSamples += chunk.length;
    const merged = new Float32Array(totalSamples);
    let offset = 0;
    for (const chunk of chunks) {
      merged.set(chunk, offset);
      offset += chunk.length;
    }

    scheduleAudioChunk(merged, true);
  }, [scheduleAudioChunk, stopPlayback]);

  const startTalking = useCallback(async () => {
    if (phaseRef.current === 'connecting' || isConnectedRef.current) return;

    setError('');
    stopPlayback(false);

    if (!navigator.mediaDevices?.getUserMedia) {
      setError('Microphone access is not supported in this browser. Please use Chrome, Edge, or Safari.');
      return;
    }

    setPhase('connecting');
    phaseRef.current = 'connecting';

    // 1. Request microphone permission first on user gesture
    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
      });
      mediaStreamRef.current = stream;
    } catch (err) {
      const domErr = err as { name?: string } | undefined;
      if (domErr?.name === 'NotAllowedError' || domErr?.name === 'PermissionDeniedError') {
        setError('Microphone permission was denied. Please allow microphone access in your browser address bar and try again.');
      } else if (domErr?.name === 'NotFoundError') {
        setError('No microphone was found on this device. Please connect a microphone and try again.');
      } else {
        setError('Could not access your microphone. Please check device permissions and try again.');
      }
      setPhase('idle');
      phaseRef.current = 'idle';
      return;
    }

    // Unlock output audio context right inside the user gesture
    ensureOutputAudioContext();

    // 2. Open secure WebSocket to server-side Gemini Live bridge
    const protocol = window.location.protocol === 'https:' ? 'wss' : 'ws';
    const wsUrl = `${protocol}://${window.location.host}/api/live`;
    let ws: WebSocket;
    try {
      ws = new WebSocket(wsUrl);
      wsRef.current = ws;
    } catch {
      stopMicrophone();
      setError('Could not connect to the voice server. Please refresh and try again.');
      setPhase('idle');
      phaseRef.current = 'idle';
      return;
    }

    ws.onopen = () => {
      ws.send(
        JSON.stringify({
          type: 'start',
          lessonTitle,
          subject,
          grade,
          language: liveLanguage,
        }),
      );
    };

    ws.onmessage = (event) => {
      let msg: { type?: string; data?: string; text?: string; message?: string; reason?: string };
      try {
        msg = JSON.parse(event.data);
      } catch {
        return;
      }

      if (msg.type === 'ready') {
        setIsConnected(true);
        isConnectedRef.current = true;
        setPhase('listening');
        phaseRef.current = 'listening';

        // Start 16kHz PCM mic capture
        try {
          const inputCtx = new AudioContext({ sampleRate: 16000 });
          inputCtxRef.current = inputCtx;
          if (inputCtx.state === 'suspended') {
            inputCtx.resume().catch(() => {});
          }

          const source = inputCtx.createMediaStreamSource(stream);
          sourceNodeRef.current = source;

          const processor = inputCtx.createScriptProcessor(4096, 1, 1);
          processorRef.current = processor;

          // Zero-gain sink keeps ScriptProcessor running without speaker echo
          const zeroGain = inputCtx.createGain();
          zeroGain.gain.value = 0;
          silenceGainRef.current = zeroGain;

          source.connect(processor);
          processor.connect(zeroGain);
          zeroGain.connect(inputCtx.destination);

          processor.onaudioprocess = (e) => {
            if (!wsRef.current || wsRef.current.readyState !== WebSocket.OPEN) return;
            if (!isConnectedRef.current) return;

            const raw = e.inputBuffer.getChannelData(0);

            // Compute RMS for subtle live amplitude feedback & Thinking detection
            let sumSq = 0;
            for (let i = 0; i < raw.length; i++) {
              sumSq += raw[i] * raw[i];
            }
            const rms = Math.sqrt(sumSq / raw.length);
            const scaled = Math.min(1, rms * 10);
            setMicLevel(scaled);

            const now = Date.now();
            if (rms > 0.025 && activeSourcesRef.current.size === 0 && !isReplayingRef.current) {
              userSpokeRecentlyRef.current = true;
              lastSpeechAtRef.current = now;
              if (phaseRef.current !== 'listening') {
                setPhase('listening');
                phaseRef.current = 'listening';
              }
            } else if (
              userSpokeRecentlyRef.current &&
              now - lastSpeechAtRef.current > 1000 &&
              activeSourcesRef.current.size === 0 &&
              !isReplayingRef.current
            ) {
              userSpokeRecentlyRef.current = false;
              if (phaseRef.current === 'listening') {
                setPhase('thinking');
                phaseRef.current = 'thinking';
              }
            }

            // Avoid streaming mic feedback when user clicked Replay of local buffer
            if (isReplayingRef.current) return;

            const pcm16k = downsampleTo16k(raw, inputCtx.sampleRate);
            const base64 = float32ToPcm16Base64(pcm16k);
            wsRef.current.send(JSON.stringify({ type: 'audio', data: base64 }));
          };
        } catch {
          setError('Could not initialize microphone audio processing.');
          endConversation();
        }
        return;
      }

      if (msg.type === 'interim_input_transcript' && msg.text) {
        setLiveStudentDraft(msg.text);
        return;
      }

      if (msg.type === 'input_transcript' && msg.text) {
        commitTeacherDraft();
        studentDraftRef.current = `${studentDraftRef.current}${msg.text}`;
        setLiveStudentDraft(studentDraftRef.current.trim());
        if (activeSourcesRef.current.size === 0 && !isReplayingRef.current) {
          setPhase('thinking');
          phaseRef.current = 'thinking';
        }
        return;
      }

      if (msg.type === 'output_transcript' && msg.text) {
        commitStudentDraft();
        teacherDraftRef.current = `${teacherDraftRef.current}${msg.text}`;
        setLiveTeacherDraft(teacherDraftRef.current.trim());
        return;
      }

      if (msg.type === 'audio' && msg.data) {
        commitStudentDraft();
        userSpokeRecentlyRef.current = false;

        const float32 = base64Pcm16ToFloat32(msg.data);
        // Save chunks even if muted so Replay still repeats the full answer
        if (phaseRef.current !== 'speaking' || activeSourcesRef.current.size === 0) {
          if (currentTurnChunksRef.current.length > 0 && !isReplayingRef.current && !muteCurrentTurnRef.current) {
            lastTurnChunksRef.current = [...currentTurnChunksRef.current];
            currentTurnChunksRef.current = [];
          }
        }
        currentTurnChunksRef.current.push(float32);
        setHasReplayAudio(true);

        if (muteCurrentTurnRef.current) return;
        scheduleAudioChunk(float32, false);
        return;
      }

      if (msg.type === 'interrupted') {
        muteCurrentTurnRef.current = false;
        stopPlayback(true);
        commitTeacherDraft();
        if (currentTurnChunksRef.current.length > 0) {
          lastTurnChunksRef.current = [...currentTurnChunksRef.current];
          currentTurnChunksRef.current = [];
          setHasReplayAudio(true);
        }
        return;
      }

      if (msg.type === 'turn_complete') {
        muteCurrentTurnRef.current = false;
        commitStudentDraft();
        commitTeacherDraft();
        if (currentTurnChunksRef.current.length > 0) {
          lastTurnChunksRef.current = [...currentTurnChunksRef.current];
          currentTurnChunksRef.current = [];
          setHasReplayAudio(true);
        }
        userSpokeRecentlyRef.current = false;
        if (activeSourcesRef.current.size === 0 && isConnectedRef.current) {
          setPhase('listening');
          phaseRef.current = 'listening';
        }
        return;
      }

      if (msg.type === 'error') {
        setError(msg.message || 'Voice connection failed. Please try again.');
        stopMicrophone();
        stopPlayback(false);
        setIsConnected(false);
        isConnectedRef.current = false;
        setPhase('idle');
        phaseRef.current = 'idle';
        return;
      }

      if (msg.type === 'closed') {
        if (isConnectedRef.current || phaseRef.current === 'connecting') {
          stopMicrophone();
          stopPlayback(false);
          setIsConnected(false);
          isConnectedRef.current = false;
          setPhase('idle');
          phaseRef.current = 'idle';
        }
      }
    };

    ws.onerror = () => {
      setError('Lost connection to the real-time voice service. Please check your connection and try again.');
      stopMicrophone();
      stopPlayback(false);
      setIsConnected(false);
      isConnectedRef.current = false;
      setPhase('idle');
      phaseRef.current = 'idle';
    };

    ws.onclose = () => {
      if (isConnectedRef.current || phaseRef.current === 'connecting') {
        stopMicrophone();
        stopPlayback(false);
        setIsConnected(false);
        isConnectedRef.current = false;
        setPhase('idle');
        phaseRef.current = 'idle';
      }
    };
  }, [
    commitStudentDraft,
    commitTeacherDraft,
    endConversation,
    ensureOutputAudioContext,
    grade,
    lessonTitle,
    liveLanguage,
    scheduleAudioChunk,
    stopMicrophone,
    stopPlayback,
    subject,
  ]);

  function handleTypedSubmit(e: FormEvent) {
    e.preventDefault();
    const text = typedFollowUp.trim();
    if (!text || !wsRef.current || wsRef.current.readyState !== WebSocket.OPEN) return;

    commitTeacherDraft();
    setTypedFollowUp('');
    setMessages((prev) => [
      ...prev,
      {
        id: `stu-txt-${Date.now()}`,
        role: 'student',
        text,
        timestamp: formatTimeNow(),
      },
    ]);
    setPhase('thinking');
    phaseRef.current = 'thinking';
    wsRef.current.send(JSON.stringify({ type: 'text', text }));
  }

  function handleLanguageSelect(nextValue: string) {
    setLiveLanguage(nextValue);
    if (nextValue === 'English & Telugu') onLanguageChange('Telugu');
    else if (nextValue === 'Simple English Only') onLanguageChange('Simple English Only');
    else onLanguageChange(nextValue);
  }

  const stateMeta: Record<LivePhase, { title: string; subtitle: string; color: string }> = {
    idle: {
      title: 'Ready to Talk',
      subtitle: 'Click "Start Talking" and speak in English or Telugu.',
      color: 'text-slate-700',
    },
    connecting: {
      title: 'Connecting',
      subtitle: 'Opening your live voice tutor session...',
      color: 'text-slate-700',
    },
    listening: {
      title: 'Listening',
      subtitle: 'Go ahead — ask your question or read a sentence aloud.',
      color: 'text-teal-800',
    },
    thinking: {
      title: 'Thinking',
      subtitle: 'Preparing a simple, friendly answer for you...',
      color: 'text-amber-700',
    },
    speaking: {
      title: 'Speaking',
      subtitle: isReplaying ? 'Replaying the last answer aloud.' : 'Vidya is speaking — you can interrupt or stop anytime.',
      color: 'text-teal-800',
    },
  };

  const currentMeta = stateMeta[phase];

  return (
    <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
      {/* Header */}
      <div className="p-5 sm:p-6 border-b border-slate-200 bg-slate-50/70 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="space-y-1">
          <p className="text-xs font-medium text-teal-800">
            Live Two-Way Voice Tutor · {lessonTitle}
          </p>
          <h2 className="font-display text-2xl font-semibold text-slate-900">
            Speak Directly With Vidya
          </h2>
        </div>

        <label className="flex items-center gap-2 text-xs font-medium text-slate-600 shrink-0">
          <span>Conversation</span>
          <select
            value={liveLanguage}
            onChange={(e) => handleLanguageSelect(e.target.value)}
            className="px-3 py-2 text-sm text-slate-900 bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-700"
          >
            {LIVE_LANGUAGE_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>
        </label>
      </div>

      {/* Central Voice Stage */}
      <div className="p-6 sm:p-7 space-y-6">
        <div className="flex flex-col items-center text-center space-y-4 py-2">
          {/* Primary Start Talking / Active Mic Orb */}
          <div className="relative flex items-center justify-center">
            {phase === 'listening' && (
              <span
                className="absolute inset-0 rounded-full bg-teal-600/20 listening-ring pointer-events-none"
                style={{
                  transform: `scale(${1.12 + micLevel * 0.3})`,
                }}
              />
            )}
            {phase === 'speaking' && (
              <span className="absolute -inset-2 rounded-full border-2 border-teal-600/35 listening-ring pointer-events-none" />
            )}

            {!isConnected && phase !== 'connecting' ? (
              <button
                type="button"
                onClick={startTalking}
                className="relative z-10 inline-flex items-center justify-center gap-3 px-8 py-4 min-h-[64px] text-base font-semibold text-white bg-teal-700 hover:bg-teal-800 rounded-full transition-transform duration-150 active:scale-[0.98] cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-700 focus-visible:ring-offset-2 shadow-sm"
              >
                <Mic className="w-5 h-5" />
                <span>Start Talking</span>
              </button>
            ) : phase === 'connecting' ? (
              <button
                type="button"
                disabled
                className="relative z-10 inline-flex items-center justify-center gap-3 px-8 py-4 min-h-[64px] text-base font-semibold text-white bg-slate-800 rounded-full opacity-90"
              >
                <Loader2 className="w-5 h-5 animate-spin" />
                <span>Connecting...</span>
              </button>
            ) : (
              <div className="relative z-10 flex items-center justify-center w-20 h-20 rounded-full bg-teal-700 text-white shadow-sm">
                {phase === 'speaking' ? (
                  <div className="flex items-center gap-1 h-7" aria-label="AI speaking animation">
                    <span className="w-1.5 h-full bg-white rounded-full voice-bar" style={{ animationDelay: '0ms' }} />
                    <span className="w-1.5 h-full bg-white rounded-full voice-bar" style={{ animationDelay: '140ms' }} />
                    <span className="w-1.5 h-full bg-white rounded-full voice-bar" style={{ animationDelay: '280ms' }} />
                    <span className="w-1.5 h-full bg-white rounded-full voice-bar" style={{ animationDelay: '420ms' }} />
                  </div>
                ) : phase === 'thinking' ? (
                  <div className="flex items-center gap-1.5" aria-label="AI thinking animation">
                    <span className="w-2.5 h-2.5 bg-white rounded-full thinking-dot" style={{ animationDelay: '0ms' }} />
                    <span className="w-2.5 h-2.5 bg-white rounded-full thinking-dot" style={{ animationDelay: '180ms' }} />
                    <span className="w-2.5 h-2.5 bg-white rounded-full thinking-dot" style={{ animationDelay: '360ms' }} />
                  </div>
                ) : (
                  <Mic className="w-8 h-8" />
                )}
              </div>
            )}
          </div>

          {/* Live State Caption */}
          <div className="space-y-1">
            <p className={`text-sm font-semibold ${currentMeta.color} inline-flex items-center gap-2`}>
              {phase === 'listening' && (
                <span className="inline-flex items-end gap-0.5 h-3.5" aria-hidden="true">
                  <span
                    className="w-1 bg-teal-700 rounded-full transition-all duration-75"
                    style={{ height: `${Math.max(28, micLevel * 100)}%` }}
                  />
                  <span
                    className="w-1 bg-teal-700 rounded-full transition-all duration-75"
                    style={{ height: `${Math.max(40, micLevel * 130)}%` }}
                  />
                  <span
                    className="w-1 bg-teal-700 rounded-full transition-all duration-75"
                    style={{ height: `${Math.max(24, micLevel * 90)}%` }}
                  />
                </span>
              )}
              {phase === 'thinking' && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
              {phase === 'speaking' && <Volume2 className="w-3.5 h-3.5" />}
              <span>{currentMeta.title}</span>
            </p>
            <p className="text-xs text-slate-500 max-w-md">{currentMeta.subtitle}</p>
          </div>

          {/* Action Control Buttons (Always clear & functional) */}
          <div className="flex flex-wrap items-center justify-center gap-2.5 pt-1">
            <button
              type="button"
              onClick={handleReplayLastAnswer}
              disabled={!hasReplayAudio}
              className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium text-slate-800 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Replay</span>
            </button>

            <button
              type="button"
              onClick={() => stopPlayback(true, !isReplaying)}
              disabled={phase !== 'speaking' && !isReplaying}
              className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium text-slate-800 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
            >
              <Square className="w-3.5 h-3.5 fill-current" />
              <span>Stop Speaking</span>
            </button>

            <button
              type="button"
              onClick={endConversation}
              disabled={!isConnected && phase !== 'connecting'}
              className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium text-white bg-rose-700 hover:bg-rose-800 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
            >
              <PhoneOff className="w-3.5 h-3.5" />
              <span>End Conversation</span>
            </button>
          </div>
        </div>

        {/* Error Display */}
        {error && (
          <div
            role="alert"
            className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 px-4 py-3 text-sm text-rose-800 bg-rose-50 border border-rose-200 rounded-lg"
          >
            <span className="inline-flex items-center gap-2">
              <MicOff className="w-4 h-4 shrink-0" />
              <span>{error}</span>
            </span>
            <button
              type="button"
              onClick={startTalking}
              className="text-xs font-medium text-rose-900 underline underline-offset-2 whitespace-nowrap shrink-0 cursor-pointer"
            >
              Try Again
            </button>
          </div>
        )}

        {/* Live Transcript Conversation Log */}
        <div className="border-t border-slate-200 pt-5 space-y-3">
          <div className="flex items-center justify-between">
            <p className="text-xs font-medium text-slate-500">Live Conversation Transcript</p>
            {messages.length > 0 && (
              <span className="text-xs text-slate-400 tabular-nums">
                {messages.length} {messages.length === 1 ? 'message' : 'messages'}
              </span>
            )}
          </div>

          <div className="bg-slate-50 border border-slate-200 rounded-xl p-4 space-y-3 max-h-72 overflow-y-auto min-h-[120px]">
            {messages.length === 0 && !liveStudentDraft && !liveTeacherDraft ? (
              <p className="text-sm text-slate-500 text-center py-6">
                Your spoken questions and Vidya&apos;s answers in English or Telugu will appear here
                as you talk.
              </p>
            ) : (
              <>
                {messages.map((msg) => {
                  const isStudent = msg.role === 'student';
                  return (
                    <div
                      key={msg.id}
                      className={`flex flex-col ${isStudent ? 'items-end' : 'items-start'}`}
                    >
                      <span className="text-[11px] font-medium text-slate-500 mb-1">
                        {isStudent ? 'You' : 'Vidya Tutor'} · {msg.timestamp}
                      </span>
                      <div
                        className={`max-w-[85%] rounded-xl px-4 py-2.5 text-sm leading-relaxed border ${
                          isStudent
                            ? 'bg-slate-900 text-white border-slate-900'
                            : 'bg-white text-slate-900 border-slate-200'
                        }`}
                      >
                        {msg.text}
                      </div>
                    </div>
                  );
                })}

                {liveStudentDraft && (
                  <div className="flex flex-col items-end">
                    <span className="text-[11px] font-medium text-teal-800 mb-1">You (speaking)</span>
                    <div className="max-w-[85%] rounded-xl px-4 py-2.5 text-sm leading-relaxed bg-slate-800/90 text-white border border-slate-800">
                      {liveStudentDraft}
                    </div>
                  </div>
                )}

                {liveTeacherDraft && (
                  <div className="flex flex-col items-start">
                    <span className="text-[11px] font-medium text-teal-800 mb-1">
                      Vidya Tutor (speaking)
                    </span>
                    <div className="max-w-[85%] rounded-xl px-4 py-2.5 text-sm leading-relaxed bg-white text-slate-900 border border-teal-200">
                      {liveTeacherDraft}
                    </div>
                  </div>
                )}
              </>
            )}
            <div ref={scrollEndRef} />
          </div>

          {/* Optional Follow-Up Text Input While Live Session Is Active */}
          {isConnected && (
            <form onSubmit={handleTypedSubmit} className="flex items-center gap-2 pt-1">
              <input
                type="text"
                value={typedFollowUp}
                onChange={(e) => setTypedFollowUp(e.target.value)}
                placeholder="Or type a follow-up question in English or Telugu..."
                className="flex-1 px-3.5 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-700"
              />
              <button
                type="submit"
                disabled={!typedFollowUp.trim()}
                className="inline-flex items-center justify-center px-3.5 py-2 bg-teal-700 hover:bg-teal-800 text-white rounded-lg transition-colors cursor-pointer disabled:opacity-40"
                aria-label="Send typed follow-up"
              >
                <Send className="w-4 h-4" />
              </button>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}
