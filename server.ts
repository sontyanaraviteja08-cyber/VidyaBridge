import 'dotenv/config';
import express, { type Request, type Response } from 'express';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { GoogleGenAI, Modality, type LiveServerMessage } from '@google/genai';
import { WebSocket, WebSocketServer } from 'ws';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);
const isProduction = process.env.NODE_ENV === 'production';

// Primary Interactions client for reasoning & structured tutoring/call dialogue
const ai = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  httpOptions: {
    headers: { 'User-Agent': 'aistudio-build' },
  },
});

// Dedicated v1beta client for TTS and audio transcription
const audioAi = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  apiVersion: 'v1beta',
  httpOptions: {
    headers: { 'User-Agent': 'aistudio-build' },
  },
});

// Dedicated v1beta client for Gemini Live real-time bidirectional voice
const liveAi = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  apiVersion: 'v1beta',
  httpOptions: {
    headers: { 'User-Agent': 'aistudio-build' },
  },
});

function requireApiKey(res: Response): boolean {
  if (!process.env.GEMINI_API_KEY) {
    res.status(503).json({
      error: 'Gemini API key is not configured on the server. Please add GEMINI_API_KEY in Settings > Secrets.',
    });
    return false;
  }
  return true;
}

function formatApiError(error: unknown): { status: number; message: string } {
  const err = error as { status?: number; message?: string; code?: string } | undefined;
  const rawMessage = err?.message || 'An unexpected error occurred while contacting Gemini.';
  const status = typeof err?.status === 'number' && err.status >= 400 && err.status < 600
    ? err.status
    : 500;

  if (status === 403 || rawMessage.includes('PERMISSION_DENIED') || rawMessage.includes('API_KEY_INVALID')) {
    return {
      status: 403,
      message: 'API key permission error. Please check your GEMINI_API_KEY in Settings > Secrets.',
    };
  }
  if (status === 429 || rawMessage.includes('RESOURCE_EXHAUSTED')) {
    return {
      status: 429,
      message: 'Rate limit or quota exceeded. Please try again in a moment.',
    };
  }
  return { status, message: rawMessage };
}

async function withRetry<T>(fn: () => Promise<T>, maxRetries = 2): Promise<T> {
  let lastError: unknown;
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      return await fn();
    } catch (error) {
      lastError = error;
      const err = error as { status?: number } | undefined;
      const isRetryable = !err?.status || err.status >= 500 || err.status === 429;
      if (!isRetryable || attempt === maxRetries) {
        throw error;
      }
      await new Promise((resolve) => setTimeout(resolve, 400 * (attempt + 1)));
    }
  }
  throw lastError;
}

const app = express();
app.use(express.json({ limit: '15mb' }));

app.get('/api/health', (_req: Request, res: Response) => {
  res.json({ ok: true, service: 'vidyabridge' });
});

// Text-to-Speech using gemini-3.8-flash-lite-tts (returns complete WAV file)
app.post('/api/tts', async (req: Request, res: Response) => {
  if (!requireApiKey(res)) return;

  const text = typeof req.body?.text === 'string' ? req.body.text.trim() : '';
  const style = typeof req.body?.style === 'string'
    ? req.body.style.trim().slice(0, 120)
    : 'Warm, patient, clear school teacher speaking slowly for students new to English';
  const voice = typeof req.body?.voice === 'string' ? req.body.voice.trim() : 'Kore';
  const allowedVoices = new Set(['Kore', 'Zephyr', 'Puck', 'Charon', 'Fenrir']);
  const safeVoice = allowedVoices.has(voice) ? voice : 'Kore';
  const language = typeof req.body?.language === 'string' ? req.body.language.trim() : 'en-US';

  if (!text) {
    res.status(400).json({ error: 'Text is required for speech generation.' });
    return;
  }

  const clippedText = text.slice(0, 1800);

  try {
    const interaction = await withRetry(() =>
      audioAi.interactions.create({
        model: 'gemini-3.8-flash-lite-tts',
        input: [
          {
            type: 'text',
            text: clippedText,
            annotations: [
              {
                type: 'speech_metadata',
                style,
              },
            ],
          },
        ],
        response_format: { type: 'audio' },
        generation_config: {
          speech_config: [
            {
              language,
              voice: safeVoice,
            },
          ],
        },
        store: false,
      }),
    );

    const audio = interaction.output_audio;
    if (!audio?.data) {
      res.status(502).json({ error: 'No audio data returned from Gemini TTS.' });
      return;
    }

    res.json({
      audioBase64: audio.data,
      mimeType: audio.mime_type || 'audio/wav',
    });
  } catch (error) {
    const formatted = formatApiError(error);
    res.status(formatted.status).json({ error: formatted.message });
  }
});

// Pre-recorded microphone transcription using gemini-3.5-transcribe
app.post('/api/transcribe', async (req: Request, res: Response) => {
  if (!requireApiKey(res)) return;

  const audioBase64 = typeof req.body?.audioBase64 === 'string' ? req.body.audioBase64.trim() : '';
  const mimeType = typeof req.body?.mimeType === 'string' ? req.body.mimeType.trim() : 'audio/webm';
  const languageHint = typeof req.body?.languageHint === 'string' ? req.body.languageHint.trim() : '';

  if (!audioBase64) {
    res.status(400).json({ error: 'Audio data is required for transcription.' });
    return;
  }

  const prompt = languageHint
    ? `Transcribe this spoken audio accurately. The speaker may speak in English or ${languageHint}. Return only the clean transcript text without commentary.`
    : 'Transcribe this spoken audio accurately. Return only the clean transcript text without commentary.';

  try {
    const interaction = await withRetry(() =>
      audioAi.interactions.create({
        model: 'gemini-3.5-transcribe',
        input: [
          {
            type: 'audio',
            data: audioBase64,
            mime_type: mimeType,
          },
          {
            type: 'text',
            text: prompt,
          },
        ],
        store: false,
      }),
    );

    const transcript = (interaction.output_text || '').trim();
    res.json({ transcript });
  } catch (error) {
    const formatted = formatApiError(error);
    res.status(formatted.status).json({ error: formatted.message });
  }
});

// Parent 3-day absence voice call turn + automatic fairness evaluation & headmaster escalation
app.post('/api/parent-call/turn', async (req: Request, res: Response) => {
  if (!requireApiKey(res)) return;

  const studentName = String(req.body?.studentName || 'Student').slice(0, 80);
  const grade = String(req.body?.grade || 'Grade 5').slice(0, 40);
  const parentName = String(req.body?.parentName || 'Parent').slice(0, 80);
  const absentDays = Math.max(1, Math.min(30, Number(req.body?.absentDays || 3)));
  const preferredLanguage = String(req.body?.preferredLanguage || 'Simple English').slice(0, 60);
  const history = Array.isArray(req.body?.history) ? req.body.history.slice(-12) : [];
  const parentMessage = typeof req.body?.parentMessage === 'string'
    ? req.body.parentMessage.trim().slice(0, 1000)
    : '';
  const isInitialGreeting = Boolean(req.body?.isInitialGreeting);

  const systemInstruction = `You are the warm, respectful voice attendance agent for VidyaBridge School calling a parent because their child (${studentName}, ${grade}) has been continuously absent for ${absentDays} school days.
Parent name: ${parentName}.
Preferred language style: ${preferredLanguage}. (Always keep English very simple, polite, warm, and easy to understand for families new to English-medium schools. If preferredLanguage is not "Simple English", include short helpful words or phrases in that language naturally when comforting the parent, while keeping the primary summary clear in English for the headmaster ledger.)

Your goals:
1. If this is the initial greeting (no parent answer yet), greet ${parentName} warmly, mention ${studentName} has been absent for ${absentDays} days in a row, check that the family is well, and politely ask the reason for the absence. Set fairnessVerdict to "pending" and connectToHeadmaster to false.
2. When the parent explains the reason, listen empathetically and evaluate whether the reason is FAIR:
   - FAIR reasons (connectToHeadmaster: true, fairnessVerdict: "fair", stage: "fair_escalating"): child illness/fever/injury, doctor or hospital visit, family medical emergency, bereavement/funeral, severe weather/flood/unsafe travel, unavoidable family ceremony/urgent travel with return date.
   - UNFAIR / NEEDS REVIEW reasons (connectToHeadmaster: false, fairnessVerdict: "unfair", stage: "noted_review"): child simply did not want to come, overslept, playing video games or watching TV, skipped without reason, parent did not realize child was missing.
   - UNCLEAR / NEEDS CLARIFICATION (connectToHeadmaster: false, fairnessVerdict: "pending", stage: "clarifying"): vague reply like "personal work" or "busy" or "hello" without explaining what happened. Ask one gentle clarifying question.
3. If the reason IS fair, tell the parent clearly in agentReply that you understand, that it is a fair reason, and that you are connecting their call directly to the Headmaster's desk right now and sharing the written note so they do not have to repeat everything.
4. Keep agentReply concise (2 to 4 short, clear sentences) so it sounds natural when read aloud over a phone call.
5. headmasterBrief must be a crisp 1-2 sentence formal note for the school register recording student name, absent days, stated reason, and expected follow-up.`;

  const conversationLog = history
    .map((m: { speaker?: string; text?: string }) => `${m.speaker === 'parent' ? parentName : 'Voice Agent'}: ${String(m.text || '').slice(0, 600)}`)
    .join('\n');

  const prompt = isInitialGreeting
    ? `Start the outbound attendance call to ${parentName} regarding ${studentName} (${grade}), absent for ${absentDays} consecutive days.`
    : `Call transcript so far:\n${conversationLog}\n\nLatest spoken reply from ${parentName}: "${parentMessage}"\n\nGenerate the voice agent's next spoken reply and updated fairness evaluation.`;

  try {
    const interaction = await withRetry(() =>
      ai.interactions.create({
        model: 'gemini-helium',
        system_instruction: systemInstruction,
        input: prompt,
        generation_config: { thinking_level: 'low' },
        store: false,
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: {
            type: 'object',
            properties: {
              agentReply: { type: 'string' },
              stage: {
                type: 'string',
                enum: ['asking_reason', 'clarifying', 'fair_escalating', 'noted_review', 'completed'],
              },
              fairnessVerdict: {
                type: 'string',
                enum: ['pending', 'fair', 'unfair', 'needs_followup'],
              },
              reasonSummary: { type: 'string' },
              fairnessRationale: { type: 'string' },
              connectToHeadmaster: { type: 'boolean' },
              headmasterBrief: { type: 'string' },
              suggestedAction: { type: 'string' },
              expectedReturn: { type: 'string' },
            },
            required: [
              'agentReply',
              'stage',
              'fairnessVerdict',
              'reasonSummary',
              'fairnessRationale',
              'connectToHeadmaster',
              'headmasterBrief',
              'suggestedAction',
              'expectedReturn',
            ],
          },
        },
      }),
    );

    const raw = (interaction.output_text || '{}').trim();
    const parsed = JSON.parse(raw);
    res.json(parsed);
  } catch (error) {
    const formatted = formatApiError(error);
    res.status(formatted.status).json({ error: formatted.message });
  }
});

// Direct Headmaster Desk reply when a fair reason connects the call live
app.post('/api/headmaster/reply', async (req: Request, res: Response) => {
  if (!requireApiKey(res)) return;

  const studentName = String(req.body?.studentName || 'Student').slice(0, 80);
  const grade = String(req.body?.grade || 'Grade 5').slice(0, 40);
  const parentName = String(req.body?.parentName || 'Parent').slice(0, 80);
  const absentDays = Math.max(1, Math.min(30, Number(req.body?.absentDays || 3)));
  const reasonSummary = String(req.body?.reasonSummary || '').slice(0, 400);
  const parentNote = String(req.body?.parentNote || '').slice(0, 600);
  const headmasterName = String(req.body?.headmasterName || 'Mr. Rajesh Kulkarni').slice(0, 80);

  const systemInstruction = `You are ${headmasterName}, the calm, supportive Headmaster of VidyaBridge English-Medium School.
The attendance voice agent just evaluated a parent's reason for a ${absentDays}-day absence as FAIR and connected ${parentName} (parent of ${studentName}, ${grade}) directly to your desk with the note: "${reasonSummary}".
Speak warmly and reassuringly in simple, clear English (2-3 short sentences). Confirm that you have noted the fair reason in the official school register, express care for the family, and mention that the student can catch up using the VidyaBridge voice study tutor when ready.`;

  try {
    const interaction = await withRetry(() =>
      ai.interactions.create({
        model: 'gemini-helium',
        system_instruction: systemInstruction,
        input: parentNote
          ? `The connected parent ${parentName} says: "${parentNote}". Reply directly as the Headmaster.`
          : `The call has just connected to your desk. Greet ${parentName}, confirm the noted reason ("${reasonSummary}"), and reassure them warmly.`,
        generation_config: { thinking_level: 'low' },
        store: false,
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: {
            type: 'object',
            properties: {
              headmasterReply: { type: 'string' },
              officialLedgerNote: { type: 'string' },
              leaveStatus: {
                type: 'string',
                enum: ['approved_fair', 'conditional_followup'],
              },
              catchUpLessonPrompt: { type: 'string' },
            },
            required: ['headmasterReply', 'officialLedgerNote', 'leaveStatus', 'catchUpLessonPrompt'],
          },
        },
      }),
    );

    const parsed = JSON.parse((interaction.output_text || '{}').trim());
    res.json(parsed);
  } catch (error) {
    const formatted = formatApiError(error);
    res.status(formatted.status).json({ error: formatted.message });
  }
});

// English-medium bridge voice tutor endpoint
app.post('/api/tutor/explain', async (req: Request, res: Response) => {
  if (!requireApiKey(res)) return;

  const subject = String(req.body?.subject || 'Science').slice(0, 60);
  const grade = String(req.body?.grade || 'Grade 5').slice(0, 40);
  const lessonTitle = String(req.body?.lessonTitle || 'General Study').slice(0, 120);
  const nativeLanguage = String(req.body?.nativeLanguage || 'Telugu').slice(0, 60);
  const mode = String(req.body?.mode || 'Explain Slowly').slice(0, 50);
  const studentQuestion = String(req.body?.studentQuestion || '').slice(0, 1000);
  const history = Array.isArray(req.body?.history) ? req.body.history.slice(-8) : [];

  const systemInstruction = `You are Vidya, a kind, patient voice teacher helping students who are NEW to English-medium schools understand school lessons and build real study confidence.

Student context:
- Grade: ${grade}
- Subject: ${subject}
- Current lesson: ${lessonTitle}
- Student's comfortable home language: ${nativeLanguage}
- Teaching mode requested: ${mode}

Guidelines:
- Always write in very simple, short, friendly English sentences (grade 3–5 reading level). Avoid hard idioms or long academic words unless you explain them clearly right away.
- In spokenScript, produce a warm, natural 4–6 sentence explanation meant to be READ ALOUD by text-to-speech. Include gentle pauses and one clear everyday example (like rain on a window, sharing a mango, or morning sunlight).
- Provide 3 to 4 keyVocabulary entries with:
  - word (the English lesson word),
  - pronunciation (easy phonetic syllables like "e-vap-o-RA-tion"),
  - simpleMeaning (in very easy English),
  - nativeBridge (short meaning or phrase in ${nativeLanguage}, or simple synonym if nativeLanguage is "Simple English Only"),
  - exampleSentence (short sentence a child can say aloud).
- Provide studySteps: 3 concrete, encouraging actions telling the student HOW to study this topic (e.g., "Say the word twice aloud", "Draw one quick picture in your notebook", "Explain it in one sentence to a friend").
- Provide one quick practiceQuestion with 3 simple choices, correctIndex (0, 1, or 2), and a warm feedbackNote.
- End with a short encouraging sentence.`;

  const priorTurns = history
    .map((m: { role?: string; text?: string }) => `${m.role === 'student' ? 'Student' : 'Teacher'}: ${String(m.text || '').slice(0, 500)}`)
    .join('\n');

  const inputPrompt = priorTurns
    ? `Recent conversation:\n${priorTurns}\n\nStudent asks/says: "${studentQuestion}"\nRespond in "${mode}" mode.`
    : `Teach this lesson topic ("${lessonTitle}" in ${subject}, ${grade}) in "${mode}" mode. Student request: "${studentQuestion || 'Please explain this lesson to me slowly and teach me how to study it.'}"`;

  try {
    const interaction = await withRetry(() =>
      ai.interactions.create({
        model: 'gemini-helium',
        system_instruction: systemInstruction,
        input: inputPrompt,
        generation_config: { thinking_level: 'low' },
        store: false,
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: {
            type: 'object',
            properties: {
              spokenScript: { type: 'string' },
              simpleSummary: {
                type: 'array',
                items: { type: 'string' },
              },
              keyVocabulary: {
                type: 'array',
                items: {
                  type: 'object',
                  properties: {
                    word: { type: 'string' },
                    pronunciation: { type: 'string' },
                    simpleMeaning: { type: 'string' },
                    nativeBridge: { type: 'string' },
                    exampleSentence: { type: 'string' },
                  },
                  required: ['word', 'pronunciation', 'simpleMeaning', 'nativeBridge', 'exampleSentence'],
                },
              },
              studySteps: {
                type: 'array',
                items: { type: 'string' },
              },
              practiceQuestion: {
                type: 'object',
                properties: {
                  question: { type: 'string' },
                  options: {
                    type: 'array',
                    items: { type: 'string' },
                  },
                  correctIndex: { type: 'integer' },
                  feedbackNote: { type: 'string' },
                },
                required: ['question', 'options', 'correctIndex', 'feedbackNote'],
              },
              encouragement: { type: 'string' },
            },
            required: [
              'spokenScript',
              'simpleSummary',
              'keyVocabulary',
              'studySteps',
              'practiceQuestion',
              'encouragement',
            ],
          },
        },
      }),
    );

    const parsed = JSON.parse((interaction.output_text || '{}').trim());
    res.json(parsed);
  } catch (error) {
    const formatted = formatApiError(error);
    res.status(formatted.status).json({ error: formatted.message });
  }
});

async function startServer() {
  if (!isProduction) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    const srcAssetsDir = path.resolve(distDir, 'src/assets');
    if (fs.existsSync(srcAssetsDir)) {
      app.use('/src/assets', express.static(srcAssetsDir));
    }
    app.use(express.static(distDir));
    app.get('*', (req: Request, res: Response) => {
      if (req.path.startsWith('/api/')) {
        res.status(404).json({ error: 'API route not found.' });
        return;
      }
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

function buildLiveTutorInstruction(options: {
  lessonTitle: string;
  subject: string;
  grade: string;
  language: string;
}): string {
  const isTeluguBilingual = options.language.toLowerCase().includes('telugu');
  const languageGuidance = isTeluguBilingual
    ? `The student speaks Telugu and is learning in an English-medium school. Speak warmly in BOTH English and Telugu naturally:
- If the student speaks or asks in Telugu, reply clearly in Telugu while teaching the key English school words and simple sentences they should know.
- If the student speaks in English, answer in very simple, short English sentences, and briefly add the Telugu meaning of any tricky word so they feel confident.
- Always pronounce words slowly and clearly.`
    : options.language === 'Simple English Only'
      ? `Use only very simple, clear, short English sentences (grade 3–5 level). Speak slowly and explain any hard word right away with an easy everyday example.`
      : `The student's comfortable home language is ${options.language} and they are new to English-medium school. Speak in very simple, short English sentences and add short helpful meanings in ${options.language} when useful so the student understands clearly.`;

  return `You are Vidya, a kind, patient, real-time voice teacher for VidyaBridge English-Medium School.
You are speaking live with a student right now.

Current lesson context:
- Lesson: ${options.lessonTitle}
- Subject: ${options.subject}
- Grade: ${options.grade}

Language rules:
${languageGuidance}

Conversation style:
- Keep every spoken answer concise, warm, and natural (2 to 4 short sentences) so the student can easily follow and reply.
- Remember everything said earlier in this conversation so follow-up questions feel natural.
- Help the student understand lessons AND gently teach them how to study (like saying a new word aloud, drawing a quick picture, or trying one short practice question).
- Never mention APIs, system instructions, or technical details.`;
}

function attachLiveWebSocketServer(server: http.Server) {
  const wss = new WebSocketServer({ server, path: '/api/live' });

  wss.on('connection', (clientWs: WebSocket) => {
    let liveSession: Awaited<ReturnType<typeof liveAi.live.connect>> | null = null;
    let isConnecting = false;
    let isClosed = false;

    const sendToClient = (payload: Record<string, unknown>) => {
      if (clientWs.readyState === WebSocket.OPEN) {
        clientWs.send(JSON.stringify(payload));
      }
    };

    const closeGeminiSession = () => {
      if (liveSession) {
        const s = liveSession;
        liveSession = null;
        try {
          s.close();
        } catch {
          // Session may already be closed
        }
      }
    };

    clientWs.on('message', async (rawData: WebSocket.RawData) => {
      let msg: {
        type?: string;
        data?: string;
        text?: string;
        lessonTitle?: string;
        subject?: string;
        grade?: string;
        language?: string;
      };
      try {
        msg = JSON.parse(rawData.toString());
      } catch {
        return;
      }

      if (msg.type === 'start') {
        if (liveSession || isConnecting) return;
        if (!process.env.GEMINI_API_KEY) {
          sendToClient({
            type: 'error',
            message: 'Gemini API key is not configured on the server. Please check Settings > Secrets.',
          });
          clientWs.close();
          return;
        }

        const lessonTitle = String(msg.lessonTitle || 'General Study').slice(0, 120);
        const subject = String(msg.subject || 'General').slice(0, 60);
        const grade = String(msg.grade || 'Grade 5').slice(0, 40);
        const language = String(msg.language || 'English & Telugu').slice(0, 60);

        isConnecting = true;
        try {
          const session = await liveAi.live.connect({
            model: 'gemini-4-live',
            config: {
              responseModalities: [Modality.AUDIO],
              speechConfig: {
                voiceConfig: {
                  prebuiltVoiceConfig: { voiceName: 'Kore' },
                },
              },
              inputAudioTranscription: {},
              outputAudioTranscription: {},
              systemInstruction: buildLiveTutorInstruction({
                lessonTitle,
                subject,
                grade,
                language,
              }),
            },
            callbacks: {
              onopen: () => {
                // Ready is emitted after liveSession is assigned below
              },
              onmessage: (message: LiveServerMessage) => {
                if (isClosed) return;
                const content = message.serverContent;

                if (content?.interimInputTranscription?.text) {
                  sendToClient({
                    type: 'interim_input_transcript',
                    text: content.interimInputTranscription.text,
                  });
                }

                if (content?.inputTranscription?.text) {
                  sendToClient({
                    type: 'input_transcript',
                    text: content.inputTranscription.text,
                  });
                }

                if (content?.outputTranscription?.text) {
                  sendToClient({
                    type: 'output_transcript',
                    text: content.outputTranscription.text,
                  });
                }

                for (const part of content?.modelTurn?.parts ?? []) {
                  if (part.inlineData?.data) {
                    sendToClient({
                      type: 'audio',
                      data: part.inlineData.data,
                    });
                  }
                }

                if (content?.interrupted) {
                  sendToClient({ type: 'interrupted' });
                }

                if (content?.turnComplete) {
                  sendToClient({ type: 'turn_complete' });
                }
              },
              onerror: (err: unknown) => {
                const detail = (err as { message?: string } | undefined)?.message || 'Live voice connection error.';
                sendToClient({ type: 'error', message: detail });
              },
              onclose: (event: unknown) => {
                liveSession = null;
                if (!isClosed) {
                  const reason = (event as { reason?: string } | undefined)?.reason;
                  sendToClient({
                    type: 'closed',
                    reason: reason || 'Voice session ended.',
                  });
                }
              },
            },
          });

          if (isClosed) {
            try {
              session.close();
            } catch {
              // ignore
            }
            return;
          }

          liveSession = session;
          sendToClient({ type: 'ready' });
        } catch (err) {
          const formatted = formatApiError(err);
          sendToClient({ type: 'error', message: formatted.message });
        } finally {
          isConnecting = false;
        }
        return;
      }

      if (msg.type === 'audio' && typeof msg.data === 'string' && msg.data.length > 0) {
        if (!liveSession) return;
        try {
          liveSession.sendRealtimeInput({
            audio: { data: msg.data, mimeType: 'audio/pcm;rate=16000' },
          });
        } catch {
          // Ignore transient write errors if closing
        }
        return;
      }

      if (msg.type === 'text' && typeof msg.text === 'string' && msg.text.trim().length > 0) {
        if (!liveSession) return;
        try {
          liveSession.sendRealtimeInput({
            text: msg.text.trim().slice(0, 1000),
          });
        } catch (err) {
          const formatted = formatApiError(err);
          sendToClient({ type: 'error', message: formatted.message });
        }
        return;
      }

      if (msg.type === 'context_update') {
        if (!liveSession) return;
        const lessonTitle = String(msg.lessonTitle || 'General Study').slice(0, 120);
        const subject = String(msg.subject || 'General').slice(0, 60);
        const grade = String(msg.grade || 'Grade 5').slice(0, 40);
        const language = String(msg.language || 'English & Telugu').slice(0, 60);
        try {
          liveSession.sendContextUpdate({
            systemInstruction: buildLiveTutorInstruction({
              lessonTitle,
              subject,
              grade,
              language,
            }),
          });
        } catch {
          // Non-fatal if context update isn't accepted while closing
        }
        return;
      }

      if (msg.type === 'stop') {
        isClosed = true;
        closeGeminiSession();
        sendToClient({ type: 'closed', reason: 'Conversation ended.' });
      }
    });

    clientWs.on('close', () => {
      isClosed = true;
      closeGeminiSession();
    });

    clientWs.on('error', () => {
      isClosed = true;
      closeGeminiSession();
    });
  });
}

  const server = http.createServer(app);
  attachLiveWebSocketServer(server);

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`VidyaBridge server listening on http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
