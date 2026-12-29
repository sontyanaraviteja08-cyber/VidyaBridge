import {
  BookOpen,
  CheckCircle2,
  Loader2,
  Pause,
  Play,
  RotateCcw,
  Send,
  Volume2,
} from 'lucide-react';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { HOME_LANGUAGES, LESSON_LIBRARY, STUDY_MODES } from '../data/seedData';
import { fetchTtsAudioUrl, formatTimeNow } from '../lib/audioClient';
import type { CompletedStudyLog, LessonItem, TutorExplanation, TutorMessage } from '../types';
import { LiveVoiceTutor } from './LiveVoiceTutor';
import { VoiceButton } from './VoiceButton';

interface StudyTutorViewProps {
  initialLessonId: string | null;
  onLogStudySession: (log: CompletedStudyLog) => void;
}

const SPEED_OPTIONS = [0.75, 0.85, 1, 1.15];

export function StudyTutorView({ initialLessonId, onLogStudySession }: StudyTutorViewProps) {
  const defaultLesson =
    LESSON_LIBRARY.find((l) => l.id === initialLessonId) || LESSON_LIBRARY[0];

  const [selectedLesson, setSelectedLesson] = useState<LessonItem>(defaultLesson);
  const [customTopic, setCustomTopic] = useState('');
  const [homeLanguage, setHomeLanguage] = useState('Telugu');
  const [studyMode, setStudyMode] = useState(STUDY_MODES[0]);
  const [studentQuestion, setStudentQuestion] = useState('');
  const [messages, setMessages] = useState<TutorMessage[]>([]);
  const [currentExplanation, setCurrentExplanation] = useState<TutorExplanation | null>(null);
  const [selectedQuizOption, setSelectedQuizOption] = useState<number | null>(null);

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const [audioUrl, setAudioUrl] = useState<string | null>(null);
  const [audioLoading, setAudioLoading] = useState(false);
  const [isPlaying, setIsPlaying] = useState(false);
  const [playbackRate, setPlaybackRate] = useState(0.85);
  const [wordSpeaking, setWordSpeaking] = useState<string | null>(null);

  const mainAudioRef = useRef<HTMLAudioElement | null>(null);
  const wordAudioRef = useRef<HTMLAudioElement | null>(null);

  useEffect(() => {
    if (initialLessonId) {
      const match = LESSON_LIBRARY.find((l) => l.id === initialLessonId);
      if (match) {
        setSelectedLesson(match);
        setCustomTopic('');
      }
    }
  }, [initialLessonId]);

  useEffect(() => {
    if (mainAudioRef.current) {
      mainAudioRef.current.playbackRate = playbackRate;
    }
  }, [playbackRate]);

  useEffect(() => {
    return () => {
      mainAudioRef.current?.pause();
      wordAudioRef.current?.pause();
    };
  }, []);

  async function generateAndPlayLessonAudio(scriptText: string) {
    setAudioLoading(true);
    setError('');
    try {
      mainAudioRef.current?.pause();
      const url = await fetchTtsAudioUrl({
        text: scriptText,
        voice: 'Kore',
        style:
          'Gentle, encouraging school teacher explaining slowly and clearly to a student new to English-medium classes',
      });
      setAudioUrl(url);

      const audio = new Audio(url);
      audio.playbackRate = playbackRate;
      mainAudioRef.current = audio;
      audio.onplay = () => setIsPlaying(true);
      audio.onpause = () => setIsPlaying(false);
      audio.onended = () => setIsPlaying(false);
      await audio.play().catch(() => {
        setIsPlaying(false);
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Voice playback failed.');
    } finally {
      setAudioLoading(false);
    }
  }

  function togglePlayPause() {
    if (!audioUrl) {
      if (currentExplanation?.spokenScript) {
        generateAndPlayLessonAudio(currentExplanation.spokenScript);
      }
      return;
    }
    if (!mainAudioRef.current) {
      const audio = new Audio(audioUrl);
      audio.playbackRate = playbackRate;
      mainAudioRef.current = audio;
      audio.onplay = () => setIsPlaying(true);
      audio.onpause = () => setIsPlaying(false);
      audio.onended = () => setIsPlaying(false);
    }
    if (isPlaying) {
      mainAudioRef.current.pause();
    } else {
      mainAudioRef.current.play().catch(() => setIsPlaying(false));
    }
  }

  function replayAudio() {
    if (!mainAudioRef.current) {
      if (currentExplanation?.spokenScript) {
        generateAndPlayLessonAudio(currentExplanation.spokenScript);
      }
      return;
    }
    mainAudioRef.current.currentTime = 0;
    mainAudioRef.current.playbackRate = playbackRate;
    mainAudioRef.current.play().catch(() => setIsPlaying(false));
  }

  async function speakWord(word: string, exampleSentence: string) {
    setWordSpeaking(word);
    try {
      wordAudioRef.current?.pause();
      const url = await fetchTtsAudioUrl({
        text: `${word}. ${exampleSentence}`,
        voice: 'Zephyr',
        style: 'Slow, crystal-clear English pronunciation teacher repeating one vocabulary word and example sentence',
      });
      const audio = new Audio(url);
      audio.playbackRate = 0.85;
      wordAudioRef.current = audio;
      audio.onended = () => setWordSpeaking(null);
      audio.onerror = () => setWordSpeaking(null);
      await audio.play();
    } catch {
      setWordSpeaking(null);
    }
  }

  async function askTutor(questionText: string, lessonOverride?: LessonItem) {
    const activeLesson = lessonOverride || selectedLesson;
    const topicTitle = customTopic.trim() || activeLesson.title;
    const trimmed = questionText.trim() || activeLesson.defaultPrompt;

    setLoading(true);
    setError('');
    setSelectedQuizOption(null);

    const studentMsg: TutorMessage = {
      id: `st-${Date.now()}`,
      role: 'student',
      text: trimmed,
      timestamp: formatTimeNow(),
    };
    const nextMessages = [...messages, studentMsg];
    setMessages(nextMessages);
    setStudentQuestion('');

    try {
      const response = await fetch('/api/tutor/explain', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          subject: customTopic.trim() ? 'School Lesson' : activeLesson.subject,
          grade: activeLesson.grade,
          lessonTitle: topicTitle,
          nativeLanguage: homeLanguage,
          mode: studyMode,
          studentQuestion: trimmed,
          history: messages.slice(-6).map((m) => ({ role: m.role, text: m.text })),
        }),
      });
      const data = (await response.json().catch(() => ({}))) as TutorExplanation & { error?: string };
      if (!response.ok) {
        throw new Error(data?.error || 'Could not load lesson explanation.');
      }

      setCurrentExplanation(data);
      const teacherMsg: TutorMessage = {
        id: `tc-${Date.now()}`,
        role: 'teacher',
        text: data.spokenScript,
        timestamp: formatTimeNow(),
        structured: data,
      };
      setMessages([...nextMessages, teacherMsg]);

      await generateAndPlayLessonAudio(data.spokenScript);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Something went wrong.');
    } finally {
      setLoading(false);
    }
  }

  function handleSelectLesson(lesson: LessonItem) {
    setSelectedLesson(lesson);
    setCustomTopic('');
    setMessages([]);
    setCurrentExplanation(null);
    setSelectedQuizOption(null);
    setAudioUrl(null);
    mainAudioRef.current?.pause();
    setIsPlaying(false);
    askTutor(lesson.defaultPrompt, lesson);
  }

  function handleQuizChoice(index: number) {
    if (!currentExplanation) return;
    setSelectedQuizOption(index);
    const isCorrect = index === currentExplanation.practiceQuestion.correctIndex;
    onLogStudySession({
      id: `study-${Date.now()}`,
      lessonId: customTopic.trim() ? `custom-${Date.now()}` : selectedLesson.id,
      lessonTitle: customTopic.trim() || selectedLesson.title,
      subject: customTopic.trim() ? 'Custom Topic' : selectedLesson.subject,
      homeLanguage,
      completedAt: new Date().toISOString(),
      quizCorrect: isCorrect,
    });
  }

  function handleQuestionSubmit(e: FormEvent) {
    e.preventDefault();
    if (!studentQuestion.trim()) return;
    askTutor(studentQuestion);
  }

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-10 space-y-8">
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4">
        <div className="space-y-1.5">
          <p className="text-xs font-medium text-slate-500">
            Patient Spoken Lessons for New English-Medium Students
          </p>
          <h1 className="font-display text-3xl sm:text-4xl font-semibold text-slate-900">
            Voice Study Tutor
          </h1>
          <p className="text-sm text-slate-600 max-w-2xl">
            Pick a school lesson or ask about any textbook topic. The tutor explains slowly in
            simple English, translates tricky words into your home language, and teaches you how to
            study step by step.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <label className="flex items-center gap-2 text-xs font-medium text-slate-600">
            <span>Home Language</span>
            <select
              value={homeLanguage}
              onChange={(e) => setHomeLanguage(e.target.value)}
              className="px-3 py-2 text-sm text-slate-900 bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-700"
            >
              {HOME_LANGUAGES.map((lang) => (
                <option key={lang} value={lang}>{lang}</option>
              ))}
            </select>
          </label>
          <label className="flex items-center gap-2 text-xs font-medium text-slate-600">
            <span>Style</span>
            <select
              value={studyMode}
              onChange={(e) => setStudyMode(e.target.value)}
              className="px-3 py-2 text-sm text-slate-900 bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-700"
            >
              {STUDY_MODES.map((m) => (
                <option key={m} value={m}>{m}</option>
              ))}
            </select>
          </label>
        </div>
      </div>

      {/* Two-Zone Educational Layout */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
        {/* Left Zone: Lesson Library + Custom Topic */}
        <aside className="lg:col-span-4 space-y-5">
          <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
            <p className="text-sm font-semibold text-slate-900">Ask Any Lesson Topic</p>
            <input
              type="text"
              value={customTopic}
              onChange={(e) => setCustomTopic(e.target.value)}
              placeholder="e.g. Solar System, Nouns, Addition"
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-700"
            />
            <button
              type="button"
              disabled={loading || !customTopic.trim()}
              onClick={() => askTutor(`Please explain "${customTopic.trim()}" slowly so I can understand and study it.`)}
              className="w-full px-4 py-2 text-sm font-medium text-white bg-slate-900 hover:bg-slate-800 rounded-lg transition-colors cursor-pointer disabled:opacity-40"
            >
              Explain My Topic
            </button>
          </div>

          <div className="space-y-2.5">
            <p className="text-xs font-medium text-slate-500 px-1">School Lessons</p>
            {LESSON_LIBRARY.map((lesson) => {
              const isSelected = !customTopic.trim() && selectedLesson.id === lesson.id;
              return (
                <button
                  key={lesson.id}
                  type="button"
                  disabled={loading}
                  onClick={() => handleSelectLesson(lesson)}
                  className={`w-full text-left rounded-xl border transition-colors p-4 flex items-center gap-3.5 cursor-pointer disabled:opacity-60 ${
                    isSelected
                      ? 'bg-teal-50/70 border-teal-700'
                      : 'bg-white border-slate-200 hover:border-slate-300'
                  }`}
                >
                  {lesson.imageUrl ? (
                    <img
                      src={lesson.imageUrl}
                      alt={lesson.title}
                      referrerPolicy="no-referrer"
                      className="w-14 h-14 rounded-lg object-cover shrink-0 bg-slate-100"
                    />
                  ) : (
                    <div className="w-14 h-14 rounded-lg shrink-0 bg-slate-100 text-slate-600 flex items-center justify-center">
                      <BookOpen className="w-5 h-5" />
                    </div>
                  )}
                  <div className="min-w-0">
                    <p className="text-xs text-slate-500">
                      {lesson.subject} · {lesson.grade}
                    </p>
                    <p className="text-sm font-semibold text-slate-900 truncate mt-0.5">
                      {lesson.title}
                    </p>
                  </div>
                </button>
              );
            })}
          </div>
        </aside>

        {/* Right Zone: Active Voice Stage & Structured Learning Deck */}
        <section className="lg:col-span-8 space-y-6">
          <LiveVoiceTutor
            lessonTitle={customTopic.trim() || selectedLesson.title}
            subject={customTopic.trim() ? 'School Lesson' : selectedLesson.subject}
            grade={selectedLesson.grade}
            homeLanguage={homeLanguage}
            onLanguageChange={setHomeLanguage}
          />

          <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-5">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div className="space-y-1">
                <p className="text-xs font-medium text-teal-800">
                  {customTopic.trim() ? 'Custom Topic' : `${selectedLesson.subject} · ${selectedLesson.grade}`} · {homeLanguage} Bridge
                </p>
                <h2 className="font-display text-2xl sm:text-3xl font-semibold text-slate-900">
                  {customTopic.trim() || selectedLesson.title}
                </h2>
              </div>

              <button
                type="button"
                disabled={loading}
                onClick={() =>
                  askTutor(
                    currentExplanation
                      ? `Please explain "${customTopic.trim() || selectedLesson.title}" again in "${studyMode}" mode with a fresh simple example.`
                      : selectedLesson.defaultPrompt,
                  )
                }
                className="inline-flex items-center justify-center gap-2 px-5 py-2.5 text-sm font-medium text-white bg-teal-700 hover:bg-teal-800 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
              >
                {loading ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>Preparing Lesson</span>
                  </>
                ) : (
                  <>
                    <Volume2 className="w-4 h-4" />
                    <span>{currentExplanation ? 'Explain Again' : 'Explain Aloud'}</span>
                  </>
                )}
              </button>
            </div>

            {selectedLesson.imageUrl && !customTopic.trim() && (
              <div className="h-56 sm:h-64 rounded-lg overflow-hidden border border-slate-200 bg-slate-50">
                <img
                  src={selectedLesson.imageUrl}
                  alt={selectedLesson.title}
                  referrerPolicy="no-referrer"
                  className="w-full h-full object-cover"
                />
              </div>
            )}

            {/* Playback Toolbar */}
            <div className="flex flex-wrap items-center justify-between gap-4 pt-2 border-t border-slate-200">
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={!currentExplanation || audioLoading}
                  onClick={togglePlayPause}
                  className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium text-white bg-slate-900 hover:bg-slate-800 rounded-lg transition-colors cursor-pointer disabled:opacity-40"
                >
                  {audioLoading ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : isPlaying ? (
                    <Pause className="w-3.5 h-3.5" />
                  ) : (
                    <Play className="w-3.5 h-3.5" />
                  )}
                  <span>{isPlaying ? 'Pause Voice' : 'Play Voice'}</span>
                </button>
                <button
                  type="button"
                  disabled={!currentExplanation || audioLoading}
                  onClick={replayAudio}
                  className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors cursor-pointer disabled:opacity-40"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>Replay</span>
                </button>
                {isPlaying && (
                  <div className="flex items-center gap-0.5 h-4 ml-2" aria-label="Teacher speaking">
                    <span className="w-1 h-full bg-teal-700 rounded-full voice-bar" style={{ animationDelay: '0ms' }} />
                    <span className="w-1 h-full bg-teal-700 rounded-full voice-bar" style={{ animationDelay: '150ms' }} />
                    <span className="w-1 h-full bg-teal-700 rounded-full voice-bar" style={{ animationDelay: '300ms' }} />
                    <span className="w-1 h-full bg-teal-700 rounded-full voice-bar" style={{ animationDelay: '450ms' }} />
                  </div>
                )}
              </div>

              <div className="flex items-center gap-1.5">
                <span className="text-xs text-slate-500 mr-1">Speed</span>
                {SPEED_OPTIONS.map((rate) => (
                  <button
                    key={rate}
                    type="button"
                    onClick={() => setPlaybackRate(rate)}
                    className={`px-2.5 py-1 text-xs font-mono rounded-md transition-colors cursor-pointer tabular-nums ${
                      playbackRate === rate
                        ? 'bg-teal-700 text-white'
                        : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                    }`}
                  >
                    {rate}x
                  </button>
                ))}
              </div>
            </div>

            {error && (
              <p className="text-sm text-rose-800 bg-rose-50 border border-rose-200 rounded-lg px-4 py-2.5">
                {error}
              </p>
            )}

            {/* Spoken Script & Simple Summary */}
            {currentExplanation ? (
              <div className="space-y-6 pt-2">
                <div className="bg-slate-50 border border-slate-200 rounded-xl p-5 space-y-2">
                  <p className="text-xs font-medium text-slate-500">Teacher Explanation</p>
                  <p className="text-base text-slate-900 leading-relaxed">
                    {currentExplanation.spokenScript}
                  </p>
                  <p className="text-sm text-teal-800 font-medium pt-1">
                    {currentExplanation.encouragement}
                  </p>
                </div>

                {/* Simple Points + Study Habits */}
                <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                  <div className="space-y-2.5">
                    <h3 className="font-display text-lg font-semibold text-slate-900">
                      Simple Summary
                    </h3>
                    <ul className="space-y-2 text-sm text-slate-700">
                      {currentExplanation.simpleSummary.map((point, idx) => (
                        <li key={idx} className="flex gap-2.5">
                          <span className="font-mono text-xs text-teal-700 pt-0.5 tabular-nums">
                            0{idx + 1}.
                          </span>
                          <span>{point}</span>
                        </li>
                      ))}
                    </ul>
                  </div>

                  <div className="space-y-2.5">
                    <h3 className="font-display text-lg font-semibold text-slate-900">
                      How to Study This
                    </h3>
                    <ul className="space-y-2 text-sm text-slate-700">
                      {currentExplanation.studySteps.map((step, idx) => (
                        <li key={idx} className="flex gap-2.5">
                          <span className="font-mono text-xs text-slate-400 pt-0.5 tabular-nums">
                            0{idx + 1}.
                          </span>
                          <span>{step}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                </div>

                {/* Key Vocabulary Bridge Cards */}
                <div className="space-y-3 pt-2 border-t border-slate-200">
                  <h3 className="font-display text-lg font-semibold text-slate-900">
                    English Words Made Easy ({homeLanguage})
                  </h3>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                    {currentExplanation.keyVocabulary.map((item) => (
                      <div
                        key={item.word}
                        className="border border-slate-200 rounded-xl p-4 space-y-2 bg-white"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div>
                            <p className="font-semibold text-slate-900 text-base">{item.word}</p>
                            <p className="text-xs font-mono text-slate-500">{item.pronunciation}</p>
                          </div>
                          <button
                            type="button"
                            onClick={() => speakWord(item.word, item.exampleSentence)}
                            disabled={wordSpeaking === item.word}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-teal-800 bg-teal-50 hover:bg-teal-100 rounded-lg cursor-pointer shrink-0 disabled:opacity-50"
                            aria-label={`Hear pronunciation of ${item.word}`}
                          >
                            <Volume2 className="w-3.5 h-3.5" />
                            <span>{wordSpeaking === item.word ? 'Playing' : 'Hear'}</span>
                          </button>
                        </div>
                        <p className="text-xs text-slate-700">{item.simpleMeaning}</p>
                        <p className="text-xs font-medium text-teal-800">
                          {homeLanguage}: {item.nativeBridge}
                        </p>
                        <p className="text-xs text-slate-500 italic">
                          &ldquo;{item.exampleSentence}&rdquo;
                        </p>
                      </div>
                    ))}
                  </div>
                </div>

                {/* Quick Practice Question */}
                {currentExplanation.practiceQuestion && (
                  <div className="border-t border-slate-200 pt-5 space-y-3">
                    <h3 className="font-display text-lg font-semibold text-slate-900">
                      Quick Practice Check
                    </h3>
                    <p className="text-sm text-slate-800">
                      {currentExplanation.practiceQuestion.question}
                    </p>
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                      {currentExplanation.practiceQuestion.options.map((option, idx) => {
                        const isPicked = selectedQuizOption === idx;
                        const isRight = idx === currentExplanation.practiceQuestion.correctIndex;
                        let style = 'bg-white border-slate-300 text-slate-800 hover:border-teal-600';
                        if (selectedQuizOption !== null) {
                          if (isRight) style = 'bg-teal-50 border-teal-700 text-teal-900';
                          else if (isPicked) style = 'bg-rose-50 border-rose-600 text-rose-900';
                        }
                        return (
                          <button
                            key={option}
                            type="button"
                            onClick={() => handleQuizChoice(idx)}
                            className={`text-left px-4 py-3 text-sm rounded-lg border transition-colors cursor-pointer ${style}`}
                          >
                            {option}
                          </button>
                        );
                      })}
                    </div>
                    {selectedQuizOption !== null && (
                      <p className="text-sm font-medium text-teal-800 inline-flex items-center gap-1.5 pt-1">
                        <CheckCircle2 className="w-4 h-4 shrink-0" />
                        <span>
                          {selectedQuizOption === currentExplanation.practiceQuestion.correctIndex
                            ? 'Great job! '
                            : 'Good try! '}
                          {currentExplanation.practiceQuestion.feedbackNote}
                        </span>
                      </p>
                    )}
                  </div>
                )}
              </div>
            ) : (
              <div className="py-10 text-center space-y-2">
                <p className="font-display text-xl text-slate-800">
                  Press &ldquo;Explain Aloud&rdquo; to begin this voice lesson
                </p>
                <p className="text-sm text-slate-500 max-w-md mx-auto">
                  Or click the microphone below and ask your doubt in English or {homeLanguage}.
                </p>
              </div>
            )}

            {/* Follow-up Voice / Text Question Bar */}
            <form
              onSubmit={handleQuestionSubmit}
              className="pt-4 border-t border-slate-200 flex items-center gap-2"
            >
              <input
                type="text"
                value={studentQuestion}
                onChange={(e) => setStudentQuestion(e.target.value)}
                disabled={loading}
                placeholder={`Ask a question or say "Explain more slowly in ${homeLanguage}"...`}
                className="flex-1 px-3.5 py-2.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-700"
              />
              <VoiceButton
                label="Ask by Voice"
                languageHint={homeLanguage}
                disabled={loading}
                onTranscript={(text) => askTutor(text)}
                onError={(msg) => setError(msg)}
              />
              <button
                type="submit"
                disabled={loading || !studentQuestion.trim()}
                className="inline-flex items-center justify-center px-3.5 py-2.5 bg-teal-700 hover:bg-teal-800 text-white rounded-lg transition-colors cursor-pointer disabled:opacity-40"
                aria-label="Send student question"
              >
                <Send className="w-4 h-4" />
              </button>
            </form>
          </div>
        </section>
      </div>
    </div>
  );
}
