import { Mic, Square, Loader2 } from 'lucide-react';
import { useRef, useState } from 'react';
import { transcribeAudioBlob } from '../lib/audioClient';

interface VoiceButtonProps {
  languageHint?: string;
  disabled?: boolean;
  label?: string;
  onTranscript: (text: string) => void;
  onError: (message: string) => void;
}

export function VoiceButton({
  languageHint,
  disabled,
  label = 'Speak',
  onTranscript,
  onError,
}: VoiceButtonProps) {
  const [isRecording, setIsRecording] = useState(false);
  const [isTranscribing, setIsTranscribing] = useState(false);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const chunksRef = useRef<BlobPart[]>([]);

  async function startRecording() {
    if (disabled || isTranscribing) return;
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
      onError('Microphone recording is not supported in this browser. Please type your message instead.');
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      streamRef.current = stream;

      const preferredTypes = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4'];
      const chosenType = preferredTypes.find((type) => MediaRecorder.isTypeSupported(type));
      const recorder = chosenType ? new MediaRecorder(stream, { mimeType: chosenType }) : new MediaRecorder(stream);

      chunksRef.current = [];
      recorder.ondataavailable = (event) => {
        if (event.data && event.data.size > 0) {
          chunksRef.current.push(event.data);
        }
      };

      recorder.onstop = async () => {
        const mimeType = recorder.mimeType || 'audio/webm';
        const blob = new Blob(chunksRef.current, { type: mimeType });
        streamRef.current?.getTracks().forEach((track) => track.stop());
        streamRef.current = null;

        if (blob.size < 400) {
          setIsTranscribing(false);
          onError('Recording was too short. Please hold or speak clearly and try again.');
          return;
        }

        setIsTranscribing(true);
        try {
          const transcript = await transcribeAudioBlob(blob, languageHint);
          if (transcript) {
            onTranscript(transcript);
          } else {
            onError('Could not hear clear speech. Please try speaking again or type your answer.');
          }
        } catch (err) {
          onError(err instanceof Error ? err.message : 'Transcription failed.');
        } finally {
          setIsTranscribing(false);
        }
      };

      mediaRecorderRef.current = recorder;
      recorder.start();
      setIsRecording(true);
    } catch {
      onError('Microphone permission was denied. Please allow microphone access or type your message.');
      setIsRecording(false);
    }
  }

  function stopRecording() {
    if (mediaRecorderRef.current && isRecording) {
      mediaRecorderRef.current.stop();
      setIsRecording(false);
    }
  }

  return (
    <button
      type="button"
      onClick={isRecording ? stopRecording : startRecording}
      disabled={disabled || isTranscribing}
      className={`inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-medium rounded-lg transition-colors duration-150 whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-700 disabled:opacity-50 disabled:cursor-not-allowed ${
        isRecording
          ? 'bg-rose-700 hover:bg-rose-800 text-white'
          : 'bg-slate-900 hover:bg-slate-800 text-white'
      }`}
      aria-label={isRecording ? 'Stop recording voice' : 'Start recording voice'}
    >
      {isTranscribing ? (
        <>
          <Loader2 className="w-4 h-4 animate-spin" />
          <span>Transcribing</span>
        </>
      ) : isRecording ? (
        <>
          <Square className="w-3.5 h-3.5 fill-current" />
          <span>Stop</span>
        </>
      ) : (
        <>
          <Mic className="w-4 h-4" />
          <span>{label}</span>
        </>
      )}
    </button>
  );
}
