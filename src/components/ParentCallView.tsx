import {
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Loader2,
  PhoneCall,
  PhoneOff,
  Send,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { HEADMASTER_NAME } from '../data/seedData';
import { fetchTtsAudioUrl, formatTimeNow } from '../lib/audioClient';
import type {
  CallStage,
  CallTranscriptMessage,
  FairnessVerdict,
  ParentCallRecord,
  Student,
} from '../types';
import { VoiceButton } from './VoiceButton';

interface ParentCallViewProps {
  students: Student[];
  initialStudentId: string | null;
  calls: ParentCallRecord[];
  onSaveCallRecord: (record: ParentCallRecord) => void;
}

const SAMPLE_REPLIES = [
  'My child has a high fever since two days and the doctor told him to rest until Thursday.',
  'There is a medical emergency in our family and we had to travel to the hospital.',
  'He woke up late and stayed home playing games and watching television.',
  'We had some personal work at home.',
];

export function ParentCallView({
  students,
  initialStudentId,
  calls,
  onSaveCallRecord,
}: ParentCallViewProps) {
  const defaultStudent =
    students.find((s) => s.id === initialStudentId) ||
    students.find((s) => s.consecutiveAbsentDays >= 3) ||
    students[0];

  const [selectedStudentId, setSelectedStudentId] = useState<string>(defaultStudent?.id || '');
  const [stage, setStage] = useState<CallStage>('idle');
  const [transcript, setTranscript] = useState<CallTranscriptMessage[]>([]);
  const [parentInput, setParentInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [voiceEnabled, setVoiceEnabled] = useState(true);
  const [isSpeaking, setIsSpeaking] = useState(false);
  const [expandedCallId, setExpandedCallId] = useState<string | null>(calls[0]?.id || null);

  const [evaluation, setEvaluation] = useState<{
    fairnessVerdict: FairnessVerdict;
    reasonSummary: string;
    fairnessRationale: string;
    headmasterBrief: string;
    headmasterNote: string;
    suggestedAction: string;
    expectedReturn: string;
    connectedToHeadmaster: boolean;
    leaveStatus: 'approved_fair' | 'conditional_followup' | 'review_required' | 'pending';
  }>({
    fairnessVerdict: 'pending',
    reasonSummary: '',
    fairnessRationale: '',
    headmasterBrief: '',
    headmasterNote: '',
    suggestedAction: '',
    expectedReturn: '',
    connectedToHeadmaster: false,
    leaveStatus: 'pending',
  });

  const audioRef = useRef<HTMLAudioElement | null>(null);
  const transcriptEndRef = useRef<HTMLDivElement | null>(null);

  const activeStudent = students.find((s) => s.id === selectedStudentId) || defaultStudent;

  useEffect(() => {
    if (initialStudentId && students.some((s) => s.id === initialStudentId)) {
      setSelectedStudentId(initialStudentId);
    }
  }, [initialStudentId, students]);

  useEffect(() => {
    transcriptEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }, [transcript]);

  useEffect(() => {
    return () => {
      if (audioRef.current) {
        audioRef.current.pause();
        audioRef.current = null;
      }
    };
  }, []);

  async function speakText(
    text: string,
    voice: 'Kore' | 'Charon' = 'Kore',
    style?: string,
  ) {
    if (!voiceEnabled || !text.trim()) return;
    try {
      if (audioRef.current) {
        audioRef.current.pause();
      }
      setIsSpeaking(true);
      const dataUrl = await fetchTtsAudioUrl({
        text,
        voice,
        style:
          style ||
          (voice === 'Charon'
            ? 'Calm, dignified, supportive school headmaster speaking clearly'
            : 'Polite, caring school attendance assistant calling a parent in simple, warm English'),
      });
      const audio = new Audio(dataUrl);
      audioRef.current = audio;
      audio.onended = () => setIsSpeaking(false);
      audio.onerror = () => setIsSpeaking(false);
      await audio.play();
    } catch {
      setIsSpeaking(false);
    }
  }

  function stopAudio() {
    if (audioRef.current) {
      audioRef.current.pause();
      audioRef.current = null;
    }
    setIsSpeaking(false);
  }

  function resetCallState() {
    stopAudio();
    setStage('idle');
    setTranscript([]);
    setParentInput('');
    setError('');
    setEvaluation({
      fairnessVerdict: 'pending',
      reasonSummary: '',
      fairnessRationale: '',
      headmasterBrief: '',
      headmasterNote: '',
      suggestedAction: '',
      expectedReturn: '',
      connectedToHeadmaster: false,
      leaveStatus: 'pending',
    });
  }

  async function startCall() {
    if (!activeStudent) return;
    resetCallState();
    setStage('dialing');
    setBusy(true);
    setError('');

    try {
      const response = await fetch('/api/parent-call/turn', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          studentName: activeStudent.name,
          grade: activeStudent.grade,
          parentName: activeStudent.parentName,
          absentDays: Math.max(3, activeStudent.consecutiveAbsentDays),
          preferredLanguage: activeStudent.homeLanguage,
          isInitialGreeting: true,
          history: [],
        }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        throw new Error(data?.error || 'Could not start parent call.');
      }

      const greetingMsg: CallTranscriptMessage = {
        id: `msg-${Date.now()}`,
        speaker: 'agent',
        text: data.agentReply,
        timestamp: formatTimeNow(),
      };

      setTranscript([
        {
          id: `sys-${Date.now()}`,
          speaker: 'system',
          text: `Connected to ${activeStudent.parentName} (${activeStudent.parentPhone}) · ${Math.max(3, activeStudent.consecutiveAbsentDays)} consecutive absent days`,
          timestamp: formatTimeNow(),
        },
        greetingMsg,
      ]);
      setStage('asking_reason');
      await speakText(data.agentReply, 'Kore');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Call could not connect.');
      setStage('idle');
    } finally {
      setBusy(false);
    }
  }

  async function sendParentReply(textToSend: string) {
    if (!activeStudent || !textToSend.trim() || busy) return;
    const trimmed = textToSend.trim();
    setParentInput('');
    setError('');
    stopAudio();

    const parentMsg: CallTranscriptMessage = {
      id: `p-${Date.now()}`,
      speaker: 'parent',
      text: trimmed,
      timestamp: formatTimeNow(),
    };
    const nextHistory = [...transcript, parentMsg];
    setTranscript(nextHistory);
    setBusy(true);

    try {
      if (stage === 'headmaster_connected') {
        const hmRes = await fetch('/api/headmaster/reply', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            studentName: activeStudent.name,
            grade: activeStudent.grade,
            parentName: activeStudent.parentName,
            absentDays: Math.max(3, activeStudent.consecutiveAbsentDays),
            reasonSummary: evaluation.reasonSummary,
            parentNote: trimmed,
            headmasterName: HEADMASTER_NAME,
          }),
        });
        const hmData = await hmRes.json().catch(() => ({}));
        if (!hmRes.ok) {
          throw new Error(hmData?.error || 'Headmaster desk could not respond.');
        }

        const hmMsg: CallTranscriptMessage = {
          id: `hm-${Date.now()}`,
          speaker: 'headmaster',
          text: hmData.headmasterReply,
          timestamp: formatTimeNow(),
        };
        const updatedTranscript = [...nextHistory, hmMsg];
        setTranscript(updatedTranscript);

        const nextEval = {
          ...evaluation,
          headmasterNote: hmData.officialLedgerNote || evaluation.headmasterNote,
          leaveStatus: hmData.leaveStatus || 'approved_fair',
        };
        setEvaluation(nextEval);

        onSaveCallRecord({
          id: `call-${Date.now()}`,
          studentId: activeStudent.id,
          studentName: activeStudent.name,
          grade: activeStudent.grade,
          parentName: activeStudent.parentName,
          parentPhone: activeStudent.parentPhone,
          homeLanguage: activeStudent.homeLanguage,
          absentDays: Math.max(3, activeStudent.consecutiveAbsentDays),
          dateIso: new Date().toISOString(),
          fairnessVerdict: 'fair',
          reasonSummary: nextEval.reasonSummary,
          fairnessRationale: nextEval.fairnessRationale,
          connectedToHeadmaster: true,
          headmasterBrief: nextEval.headmasterBrief,
          headmasterNote: nextEval.headmasterNote,
          leaveStatus: nextEval.leaveStatus,
          suggestedAction: nextEval.suggestedAction,
          expectedReturn: nextEval.expectedReturn,
          transcript: updatedTranscript,
        });

        await speakText(hmData.headmasterReply, 'Charon');
        setBusy(false);
        return;
      }

      const response = await fetch('/api/parent-call/turn', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          studentName: activeStudent.name,
          grade: activeStudent.grade,
          parentName: activeStudent.parentName,
          absentDays: Math.max(3, activeStudent.consecutiveAbsentDays),
          preferredLanguage: activeStudent.homeLanguage,
          parentMessage: trimmed,
          history: nextHistory
            .filter((m) => m.speaker === 'agent' || m.speaker === 'parent')
            .map((m) => ({ speaker: m.speaker, text: m.text })),
        }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        throw new Error(data?.error || 'Could not process parent response.');
      }

      const agentMsg: CallTranscriptMessage = {
        id: `a-${Date.now()}`,
        speaker: 'agent',
        text: data.agentReply,
        timestamp: formatTimeNow(),
      };
      let updatedTranscript = [...nextHistory, agentMsg];
      setTranscript(updatedTranscript);

      const isFairEscalation = Boolean(data.connectToHeadmaster) || data.fairnessVerdict === 'fair';

      const baseEval = {
        fairnessVerdict: (data.fairnessVerdict || 'pending') as FairnessVerdict,
        reasonSummary: data.reasonSummary || '',
        fairnessRationale: data.fairnessRationale || '',
        headmasterBrief: data.headmasterBrief || '',
        headmasterNote: '',
        suggestedAction: data.suggestedAction || '',
        expectedReturn: data.expectedReturn || 'To be confirmed',
        connectedToHeadmaster: isFairEscalation,
        leaveStatus: isFairEscalation
          ? ('approved_fair' as const)
          : data.fairnessVerdict === 'unfair'
            ? ('review_required' as const)
            : ('pending' as const),
      };
      setEvaluation(baseEval);

      if (isFairEscalation) {
        setStage('fair_escalating');
        await speakText(data.agentReply, 'Kore');

        const bridgeMsg: CallTranscriptMessage = {
          id: `sys-bridge-${Date.now()}`,
          speaker: 'system',
          text: `Fair reason confirmed · Bridging call directly to ${HEADMASTER_NAME} with written note`,
          timestamp: formatTimeNow(),
        };
        updatedTranscript = [...updatedTranscript, bridgeMsg];
        setTranscript(updatedTranscript);

        const hmRes = await fetch('/api/headmaster/reply', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            studentName: activeStudent.name,
            grade: activeStudent.grade,
            parentName: activeStudent.parentName,
            absentDays: Math.max(3, activeStudent.consecutiveAbsentDays),
            reasonSummary: data.reasonSummary || trimmed,
            headmasterName: HEADMASTER_NAME,
          }),
        });
        const hmData = await hmRes.json().catch(() => ({}));
        if (hmRes.ok && hmData?.headmasterReply) {
          const hmMsg: CallTranscriptMessage = {
            id: `hm-join-${Date.now()}`,
            speaker: 'headmaster',
            text: hmData.headmasterReply,
            timestamp: formatTimeNow(),
          };
          updatedTranscript = [...updatedTranscript, hmMsg];
          setTranscript(updatedTranscript);
          setStage('headmaster_connected');

          const finalEval = {
            ...baseEval,
            headmasterNote: hmData.officialLedgerNote || data.headmasterBrief || '',
            leaveStatus: hmData.leaveStatus || ('approved_fair' as const),
          };
          setEvaluation(finalEval);

          const savedRecord: ParentCallRecord = {
            id: `call-${Date.now()}`,
            studentId: activeStudent.id,
            studentName: activeStudent.name,
            grade: activeStudent.grade,
            parentName: activeStudent.parentName,
            parentPhone: activeStudent.parentPhone,
            homeLanguage: activeStudent.homeLanguage,
            absentDays: Math.max(3, activeStudent.consecutiveAbsentDays),
            dateIso: new Date().toISOString(),
            fairnessVerdict: 'fair',
            reasonSummary: finalEval.reasonSummary,
            fairnessRationale: finalEval.fairnessRationale,
            connectedToHeadmaster: true,
            headmasterBrief: finalEval.headmasterBrief,
            headmasterNote: finalEval.headmasterNote,
            leaveStatus: finalEval.leaveStatus,
            suggestedAction: finalEval.suggestedAction,
            expectedReturn: finalEval.expectedReturn,
            transcript: updatedTranscript,
          };
          onSaveCallRecord(savedRecord);
          setExpandedCallId(savedRecord.id);

          await speakText(hmData.headmasterReply, 'Charon');
        }
      } else if (data.fairnessVerdict === 'unfair') {
        setStage('noted_review');
        const savedRecord: ParentCallRecord = {
          id: `call-${Date.now()}`,
          studentId: activeStudent.id,
          studentName: activeStudent.name,
          grade: activeStudent.grade,
          parentName: activeStudent.parentName,
          parentPhone: activeStudent.parentPhone,
          homeLanguage: activeStudent.homeLanguage,
          absentDays: Math.max(3, activeStudent.consecutiveAbsentDays),
          dateIso: new Date().toISOString(),
          fairnessVerdict: 'unfair',
          reasonSummary: baseEval.reasonSummary || trimmed,
          fairnessRationale: baseEval.fairnessRationale,
          connectedToHeadmaster: false,
          headmasterBrief: baseEval.headmasterBrief,
          headmasterNote: 'Flagged for teacher follow-up; not bridged live to Headmaster.',
          leaveStatus: 'review_required',
          suggestedAction: baseEval.suggestedAction,
          expectedReturn: baseEval.expectedReturn,
          transcript: updatedTranscript,
        };
        onSaveCallRecord(savedRecord);
        setExpandedCallId(savedRecord.id);
        await speakText(data.agentReply, 'Kore');
      } else {
        setStage('clarifying');
        await speakText(data.agentReply, 'Kore');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Something went wrong during the call.');
    } finally {
      setBusy(false);
    }
  }

  function handleFormSubmit(e: FormEvent) {
    e.preventDefault();
    sendParentReply(parentInput);
  }

  function verdictLabel(verdict: FairnessVerdict) {
    if (verdict === 'fair') return { text: 'Fair · Connected to Headmaster', cls: 'text-teal-800' };
    if (verdict === 'unfair') return { text: 'Not Fair · Needs Review', cls: 'text-rose-700' };
    if (verdict === 'needs_followup') return { text: 'Follow-up Needed', cls: 'text-amber-700' };
    return { text: 'Waiting for Reason', cls: 'text-slate-500' };
  }

  const orderedStudents = [...students].sort(
    (a, b) => b.consecutiveAbsentDays - a.consecutiveAbsentDays,
  );

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-10 space-y-12">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div className="space-y-1.5">
          <p className="text-xs font-medium text-slate-500">
            Parent Outreach &amp; Direct Headmaster Bridge
          </p>
          <h1 className="font-display text-3xl sm:text-4xl font-semibold text-slate-900">
            3-Day Absence Voice Call Desk
          </h1>
          <p className="text-sm text-slate-600 max-w-2xl">
            Place a spoken call to the parent when a child reaches 3 consecutive absent days. Speak
            or type the parent&apos;s answer to hear how the agent evaluates fairness and automatically
            connects fair reasons directly to {HEADMASTER_NAME}.
          </p>
        </div>

        <button
          type="button"
          onClick={() => {
            if (voiceEnabled) stopAudio();
            setVoiceEnabled((v) => !v);
          }}
          className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium bg-white border border-slate-300 hover:bg-slate-50 text-slate-800 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          {voiceEnabled ? <Volume2 className="w-4 h-4 text-teal-700" /> : <VolumeX className="w-4 h-4 text-slate-500" />}
          <span>{voiceEnabled ? 'Voice Audio On' : 'Voice Audio Off'}</span>
        </button>
      </div>

      {/* Interactive Split: Live Voice Call Console + Live Headmaster Note Panel */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
        {/* Left: Call Stage */}
        <section className="lg:col-span-7 bg-white border border-slate-200 rounded-xl overflow-hidden flex flex-col min-h-[540px]">
          <div className="p-5 sm:p-6 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-4 bg-slate-50/60">
            <div className="flex-1 min-w-0">
              <label className="block text-xs font-medium text-slate-500 mb-1.5">
                Select Student to Call
              </label>
              <select
                value={selectedStudentId}
                onChange={(e) => {
                  setSelectedStudentId(e.target.value);
                  resetCallState();
                }}
                disabled={busy}
                className="w-full max-w-md px-3 py-2 text-sm font-medium text-slate-900 bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-700"
              >
                {orderedStudents.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name} ({s.grade}) — {s.consecutiveAbsentDays} days absent · {s.homeLanguage}
                  </option>
                ))}
              </select>
            </div>

            {stage === 'idle' ? (
              <button
                type="button"
                onClick={startCall}
                disabled={busy || !activeStudent}
                className="inline-flex items-center justify-center gap-2 px-5 py-2.5 text-sm font-medium text-white bg-teal-700 hover:bg-teal-800 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
              >
                <PhoneCall className="w-4 h-4" />
                <span>Call Parent Now</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={resetCallState}
                className="inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-medium text-white bg-rose-700 hover:bg-rose-800 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <PhoneOff className="w-4 h-4" />
                <span>End Call</span>
              </button>
            )}
          </div>

          {/* Call Status Bar */}
          {stage !== 'idle' && activeStudent && (
            <div className="px-6 py-3 border-b border-slate-200 flex items-center justify-between gap-4 bg-white">
              <div className="min-w-0">
                <p className="text-xs font-medium text-slate-900 truncate">
                  {stage === 'headmaster_connected'
                    ? `Live Bridge · ${activeStudent.parentName} ↔ ${HEADMASTER_NAME}`
                    : stage === 'fair_escalating'
                      ? 'Fair reason confirmed — connecting to Headmaster...'
                      : stage === 'dialing'
                        ? `Dialing ${activeStudent.parentPhone}...`
                        : stage === 'noted_review'
                          ? 'Call logged for teacher follow-up'
                          : `Speaking with ${activeStudent.parentName} (${activeStudent.homeLanguage})`}
                </p>
              </div>
              {isSpeaking && (
                <div className="flex items-center gap-0.5 h-4 shrink-0" aria-label="Voice playing">
                  <span className="w-1 h-full bg-teal-700 rounded-full voice-bar" style={{ animationDelay: '0ms' }} />
                  <span className="w-1 h-full bg-teal-700 rounded-full voice-bar" style={{ animationDelay: '150ms' }} />
                  <span className="w-1 h-full bg-teal-700 rounded-full voice-bar" style={{ animationDelay: '300ms' }} />
                  <span className="w-1 h-full bg-teal-700 rounded-full voice-bar" style={{ animationDelay: '450ms' }} />
                </div>
              )}
            </div>
          )}

          {/* Transcript Area */}
          <div className="flex-1 p-6 space-y-4 overflow-y-auto max-h-[380px]">
            {stage === 'idle' ? (
              <div className="h-full min-h-[260px] flex flex-col items-center justify-center text-center space-y-3 px-4">
                <div className="w-12 h-12 rounded-xl bg-teal-50 text-teal-800 flex items-center justify-center border border-teal-100">
                  <PhoneCall className="w-5 h-5" />
                </div>
                <p className="font-display text-xl font-semibold text-slate-900">
                  Ready to call {activeStudent?.parentName}
                </p>
                <p className="text-sm text-slate-600 max-w-md">
                  Press <span className="font-medium text-slate-900">Call Parent Now</span> to hear
                  the voice agent politely ask why {activeStudent?.name} has been absent. You can
                  answer using your microphone, text, or quick test replies.
                </p>
              </div>
            ) : (
              <>
                {transcript.map((msg) => {
                  if (msg.speaker === 'system') {
                    return (
                      <p
                        key={msg.id}
                        className="text-center text-xs text-slate-500 py-1.5 border-y border-slate-100"
                      >
                        {msg.text} · {msg.timestamp}
                      </p>
                    );
                  }
                  const isParent = msg.speaker === 'parent';
                  const isHeadmaster = msg.speaker === 'headmaster';
                  return (
                    <div
                      key={msg.id}
                      className={`flex flex-col ${isParent ? 'items-end' : 'items-start'}`}
                    >
                      <p className="text-[11px] font-medium text-slate-500 mb-1">
                        {isParent
                          ? `${activeStudent?.parentName} (Parent)`
                          : isHeadmaster
                            ? `${HEADMASTER_NAME} (Headmaster)`
                            : 'VidyaBridge Voice Agent'}{' '}
                        · {msg.timestamp}
                      </p>
                      <div
                        className={`max-w-[85%] rounded-xl px-4 py-3 text-sm leading-relaxed border ${
                          isParent
                            ? 'bg-slate-900 text-white border-slate-900'
                            : isHeadmaster
                              ? 'bg-teal-50 text-slate-900 border-teal-200'
                              : 'bg-slate-50 text-slate-800 border-slate-200'
                        }`}
                      >
                        {msg.text}
                      </div>
                    </div>
                  );
                })}
                {busy && (
                  <div className="flex items-center gap-2 text-xs text-slate-500 py-2">
                    <Loader2 className="w-3.5 h-3.5 animate-spin text-teal-700" />
                    <span>
                      {stage === 'fair_escalating'
                        ? 'Connecting call to Headmaster desk...'
                        : 'Listening and preparing response...'}
                    </span>
                  </div>
                )}
                <div ref={transcriptEndRef} />
              </>
            )}
          </div>

          {error && (
            <div className="mx-6 mb-3 px-4 py-2.5 text-sm text-rose-800 bg-rose-50 border border-rose-200 rounded-lg">
              {error}
            </div>
          )}

          {/* Reply Input Controls */}
          {stage !== 'idle' && (
            <div className="p-5 border-t border-slate-200 bg-slate-50/50 space-y-3">
              <div className="flex flex-wrap gap-1.5">
                {SAMPLE_REPLIES.map((sample) => (
                  <button
                    key={sample}
                    type="button"
                    disabled={busy}
                    onClick={() => sendParentReply(sample)}
                    className="text-left text-xs text-slate-700 bg-white border border-slate-200 hover:border-teal-600 px-3 py-1.5 rounded-lg transition-colors cursor-pointer disabled:opacity-50"
                  >
                    &ldquo;{sample.length > 52 ? `${sample.slice(0, 52)}...` : sample}&rdquo;
                  </button>
                ))}
              </div>
              <form onSubmit={handleFormSubmit} className="flex items-center gap-2">
                <input
                  type="text"
                  value={parentInput}
                  onChange={(e) => setParentInput(e.target.value)}
                  disabled={busy}
                  placeholder={
                    stage === 'headmaster_connected'
                      ? 'Speak or type a message to the Headmaster...'
                      : 'Speak or type the parent’s reason for absence...'
                  }
                  className="flex-1 px-3.5 py-2.5 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-700"
                />
                <VoiceButton
                  label="Speak"
                  languageHint={activeStudent?.homeLanguage}
                  disabled={busy}
                  onTranscript={(text) => sendParentReply(text)}
                  onError={(msg) => setError(msg)}
                />
                <button
                  type="submit"
                  disabled={busy || !parentInput.trim()}
                  className="inline-flex items-center justify-center px-3.5 py-2.5 bg-teal-700 hover:bg-teal-800 text-white rounded-lg transition-colors cursor-pointer disabled:opacity-40"
                  aria-label="Send parent response"
                >
                  <Send className="w-4 h-4" />
                </button>
              </form>
            </div>
          )}
        </section>

        {/* Right: Live Fairness Assessment & Headmaster Register Note */}
        <aside className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-6 space-y-6">
          <div className="space-y-1">
            <p className="text-xs font-medium text-slate-500">Headmaster Live Desk</p>
            <h2 className="font-display text-2xl font-semibold text-slate-900">
              {HEADMASTER_NAME}
            </h2>
            <p className="text-xs text-slate-600">
              Fair reasons automatically bridge the call and record an official note here.
            </p>
          </div>

          <div className="divide-y divide-slate-200 border-t border-slate-200 text-sm">
            <div className="py-3.5 flex items-center justify-between gap-4">
              <span className="text-slate-500">Fairness Check</span>
              <span className={`font-medium ${verdictLabel(evaluation.fairnessVerdict).cls}`}>
                {verdictLabel(evaluation.fairnessVerdict).text}
              </span>
            </div>
            <div className="py-3.5 flex items-center justify-between gap-4">
              <span className="text-slate-500">Headmaster Line</span>
              <span className="font-medium text-slate-900">
                {stage === 'headmaster_connected'
                  ? 'Connected Now'
                  : stage === 'fair_escalating'
                    ? 'Bridging...'
                    : 'Standby'}
              </span>
            </div>
            <div className="py-3.5 space-y-1">
              <p className="text-xs font-medium text-slate-500">Noted Absence Reason</p>
              <p className="text-slate-800 leading-relaxed">
                {evaluation.reasonSummary || 'Will appear once the parent explains the absence.'}
              </p>
            </div>
            {evaluation.fairnessRationale && (
              <div className="py-3.5 space-y-1">
                <p className="text-xs font-medium text-slate-500">Evaluation Note</p>
                <p className="text-slate-700 leading-relaxed">{evaluation.fairnessRationale}</p>
              </div>
            )}
            {evaluation.headmasterBrief && (
              <div className="py-3.5 space-y-1">
                <p className="text-xs font-medium text-slate-500">Register Brief Sent to Headmaster</p>
                <p className="text-slate-900 leading-relaxed bg-teal-50/70 border border-teal-200 rounded-lg p-3">
                  {evaluation.headmasterBrief}
                </p>
              </div>
            )}
            {evaluation.headmasterNote && (
              <div className="py-3.5 space-y-1.5">
                <p className="text-xs font-medium text-teal-800 inline-flex items-center gap-1.5">
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  <span>Saved Official Headmaster Note</span>
                </p>
                <p className="text-slate-800 leading-relaxed">{evaluation.headmasterNote}</p>
                {evaluation.expectedReturn && (
                  <p className="text-xs text-slate-500">
                    Expected Return: {evaluation.expectedReturn}
                  </p>
                )}
              </div>
            )}
          </div>
        </aside>
      </div>

      {/* Saved Call Ledger */}
      <section className="space-y-4">
        <div className="space-y-1">
          <p className="text-xs font-medium text-slate-500">Saved School Records</p>
          <h2 className="font-display text-2xl font-semibold text-slate-900">
            Parent Call &amp; Headmaster Ledger
          </h2>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl divide-y divide-slate-200">
          {calls.length === 0 && (
            <p className="p-8 text-center text-sm text-slate-500">
              No absence calls recorded yet. Place a call above to log the first entry.
            </p>
          )}
          {calls.map((call) => {
            const expanded = expandedCallId === call.id;
            const verdict = verdictLabel(call.fairnessVerdict);
            return (
              <div key={call.id} className="p-5 sm:p-6">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="min-w-0 space-y-1">
                    <p className="text-xs text-slate-500 tabular-nums">
                      {new Date(call.dateIso).toLocaleDateString()} · {call.grade} · {call.absentDays} days absent · {call.homeLanguage}
                    </p>
                    <h3 className="text-base font-semibold text-slate-900">
                      {call.studentName} — Parent: {call.parentName}
                    </h3>
                    <p className="text-sm text-slate-600">{call.reasonSummary}</p>
                  </div>
                  <div className="flex items-center gap-4 shrink-0">
                    <span className={`text-xs font-medium ${verdict.cls}`}>{verdict.text}</span>
                    <button
                      type="button"
                      onClick={() => setExpandedCallId(expanded ? null : call.id)}
                      className="inline-flex items-center gap-1 text-xs font-medium text-slate-700 hover:text-slate-900 cursor-pointer whitespace-nowrap"
                    >
                      <span>{expanded ? 'Hide log' : 'View note'}</span>
                      {expanded ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
                    </button>
                  </div>
                </div>

                {expanded && (
                  <div className="mt-4 pt-4 border-t border-slate-100 space-y-4">
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-sm">
                      <div className="space-y-1">
                        <p className="text-xs font-medium text-slate-500">Headmaster Note</p>
                        <p className="text-slate-800">{call.headmasterNote || call.headmasterBrief}</p>
                      </div>
                      <div className="space-y-1">
                        <p className="text-xs font-medium text-slate-500">Suggested Follow-Up</p>
                        <p className="text-slate-800">{call.suggestedAction}</p>
                      </div>
                    </div>
                    <div className="space-y-2 border-t border-slate-100 pt-3">
                      <p className="text-xs font-medium text-slate-500">Transcript</p>
                      {call.transcript.map((m) => (
                        <p key={m.id} className="text-xs text-slate-600 leading-relaxed">
                          <span className="font-medium text-slate-800">
                            {m.speaker === 'parent'
                              ? call.parentName
                              : m.speaker === 'headmaster'
                                ? HEADMASTER_NAME
                                : m.speaker === 'system'
                                  ? 'Log'
                                  : 'Voice Agent'}
                            :
                          </span>{' '}
                          {m.text}
                        </p>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </section>
    </div>
  );
}
