// Audio playback (Gemini TTS WAV) and microphone capture (for Gemini Transcribe)

export interface SpeechRequestOptions {
  text: string;
  voice?: 'Kore' | 'Zephyr' | 'Puck' | 'Charon' | 'Fenrir';
  style?: string;
  language?: string;
}

export async function fetchTtsAudioUrl(options: SpeechRequestOptions): Promise<string> {
  const response = await fetch('/api/tts', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(options),
  });

  const data = await response.json().catch(() => ({}));
  if (!response.ok || !data?.audioBase64) {
    throw new Error(data?.error || 'Could not generate voice audio.');
  }

  const mimeType = data.mimeType || 'audio/wav';
  return `data:${mimeType};base64,${data.audioBase64}`;
}

export function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      const result = typeof reader.result === 'string' ? reader.result : '';
      const commaIdx = result.indexOf(',');
      resolve(commaIdx >= 0 ? result.slice(commaIdx + 1) : result);
    };
    reader.onerror = () => reject(new Error('Failed to read recorded audio.'));
    reader.readAsDataURL(blob);
  });
}

export async function transcribeAudioBlob(blob: Blob, languageHint?: string): Promise<string> {
  const audioBase64 = await blobToBase64(blob);
  const rawType = blob.type || 'audio/webm';
  const cleanMimeType = rawType.split(';')[0] || 'audio/webm';

  const response = await fetch('/api/transcribe', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      audioBase64,
      mimeType: cleanMimeType,
      languageHint: languageHint || '',
    }),
  });

  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(data?.error || 'Could not transcribe voice input.');
  }

  return typeof data?.transcript === 'string' ? data.transcript.trim() : '';
}

export function formatTimeNow(): string {
  return new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

export function computeConsecutiveAbsent(recentDays: Array<'present' | 'absent'>): number {
  let count = 0;
  for (let i = recentDays.length - 1; i >= 0; i--) {
    if (recentDays[i] === 'absent') {
      count += 1;
    } else {
      break;
    }
  }
  return count;
}
