import { ArrowRight, BookOpen, PhoneCall } from 'lucide-react';
import { useState } from 'react';
import { HEADMASTER_DESK_IMAGE, HEADMASTER_NAME, HERO_IMAGE, LESSON_LIBRARY } from '../data/seedData';
import type { AppView, CompletedStudyLog, LessonItem, ParentCallRecord, Student } from '../types';

interface OverviewViewProps {
  students: Student[];
  calls: ParentCallRecord[];
  studyLogs: CompletedStudyLog[];
  onNavigate: (view: AppView) => void;
  onStartCallForStudent: (student: Student) => void;
  onOpenLesson: (lesson: LessonItem) => void;
}

export function OverviewView({
  students,
  calls,
  studyLogs,
  onNavigate,
  onStartCallForStudent,
  onOpenLesson,
}: OverviewViewProps) {
  const [heroImgFailed, setHeroImgFailed] = useState(false);
  const [deskImgFailed, setDeskImgFailed] = useState(false);

  const urgentStudents = students.filter((s) => s.consecutiveAbsentDays >= 3);
  const connectedCalls = calls.filter((c) => c.connectedToHeadmaster);
  const featuredLessons = LESSON_LIBRARY.filter((l) => Boolean(l.imageUrl)).slice(0, 3);

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-10 lg:py-14 space-y-14">
      {/* Hero Split */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-12 items-stretch">
        <div className="lg:col-span-6 flex flex-col justify-center space-y-6">
          <p className="text-xs font-medium text-teal-800 tracking-wide">
            English-Medium Learning &amp; Family Attendance Care
          </p>
          <h1
            className="font-display text-4xl sm:text-5xl font-semibold text-slate-900 leading-[1.12] tracking-tight"
            style={{ textWrap: 'balance' }}
          >
            A calm voice guide for students and parents alike.
          </h1>
          <p className="text-base text-slate-600 leading-relaxed max-w-xl">
            VidyaBridge speaks slowly to help students new to English-medium schools understand
            their lessons and build study habits. When a child is absent for 3 consecutive days,
            the voice agent calls parents, checks the reason, and connects fair cases directly to
            the Headmaster with a written note.
          </p>
          <div className="flex flex-wrap items-center gap-3 pt-1">
            <button
              type="button"
              onClick={() => onNavigate('tutor')}
              className="inline-flex items-center gap-2 px-5 py-3 text-sm font-medium text-white bg-teal-700 hover:bg-teal-800 rounded-lg transition-colors duration-150 whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-700 focus-visible:ring-offset-2"
            >
              <BookOpen className="w-4 h-4" />
              <span>Start Voice Study Tutor</span>
            </button>
            <button
              type="button"
              onClick={() => onNavigate('calls')}
              className="inline-flex items-center gap-2 px-5 py-3 text-sm font-medium text-slate-900 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg transition-colors duration-150 whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-700 focus-visible:ring-offset-2"
            >
              <PhoneCall className="w-4 h-4" />
              <span>Open Parent Call Desk</span>
            </button>
          </div>
        </div>

        <div className="lg:col-span-6">
          <div className="h-72 sm:h-88 lg:h-full min-h-[320px] rounded-xl overflow-hidden border border-slate-200 bg-slate-100">
            {!heroImgFailed ? (
              <img
                src={HERO_IMAGE}
                alt="Sunlit school classroom with an open English notebook on a wooden desk"
                referrerPolicy="no-referrer"
                onError={() => setHeroImgFailed(true)}
                className="w-full h-full object-cover"
              />
            ) : (
              <div className="w-full h-full bg-gradient-to-br from-teal-900 via-slate-800 to-slate-900 flex flex-col items-center justify-center p-8 text-white text-center">
                <BookOpen className="w-10 h-10 mb-3 opacity-80" />
                <p className="font-display text-2xl">VidyaBridge Classroom</p>
                <p className="text-sm text-slate-200 mt-1">Spoken lessons and warm parent care</p>
              </div>
            )}
          </div>
        </div>
      </section>

      {/* Full-Width 4-Column Metric Strip */}
      <section className="grid grid-cols-2 lg:grid-cols-4 border-y border-slate-200 divide-y lg:divide-y-0 lg:divide-x divide-slate-200 bg-white rounded-xl border">
        <div className="p-6">
          <p className="text-xs font-medium text-slate-500">Enrolled Students</p>
          <p className="font-display text-3xl font-semibold text-slate-900 mt-2 tabular-nums">
            {students.length}
          </p>
          <p className="text-xs text-slate-500 mt-1">Daily attendance monitored</p>
        </div>
        <div className="p-6">
          <p className="text-xs font-medium text-slate-500">3+ Days Absent</p>
          <p className="font-display text-3xl font-semibold text-rose-700 mt-2 tabular-nums">
            {urgentStudents.length}
          </p>
          <p className="text-xs text-slate-500 mt-1">Auto parent call rule triggered</p>
        </div>
        <div className="p-6">
          <p className="text-xs font-medium text-slate-500">Connected to Headmaster</p>
          <p className="font-display text-3xl font-semibold text-teal-700 mt-2 tabular-nums">
            {connectedCalls.length}
          </p>
          <p className="text-xs text-slate-500 mt-1">Fair reasons noted in register</p>
        </div>
        <div className="p-6">
          <p className="text-xs font-medium text-slate-500">Voice Study Sessions</p>
          <p className="font-display text-3xl font-semibold text-slate-900 mt-2 tabular-nums">
            {studyLogs.length}
          </p>
          <p className="text-xs text-slate-500 mt-1">Saved on this device</p>
        </div>
      </section>

      {/* Two-Column Action Workflows */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
        {/* Left: 3-Day Absence Escalation Queue */}
        <div className="lg:col-span-6 bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="h-52 w-full bg-slate-100 overflow-hidden">
            {!deskImgFailed ? (
              <img
                src={HEADMASTER_DESK_IMAGE}
                alt="School headmaster desk with attendance register book and telephone"
                referrerPolicy="no-referrer"
                onError={() => setDeskImgFailed(true)}
                className="w-full h-full object-cover"
              />
            ) : (
              <div className="w-full h-full bg-gradient-to-br from-slate-800 to-teal-900 flex items-center justify-center text-white">
                <PhoneCall className="w-8 h-8 opacity-80" />
              </div>
            )}
          </div>
          <div className="p-6 sm:p-7 space-y-5">
            <div className="space-y-1.5">
              <p className="text-xs font-medium text-slate-500">
                Attendance Bridge · {HEADMASTER_NAME}
              </p>
              <h2 className="font-display text-2xl font-semibold text-slate-900">
                Automatic 3-Day Absence Calls
              </h2>
            </div>

            <ol className="space-y-2.5 text-sm text-slate-600 border-b border-slate-200 pb-5">
              <li className="flex gap-3">
                <span className="font-mono text-xs text-slate-400 pt-0.5 tabular-nums">01.</span>
                <span>When a student misses 3 school days in a row, the call queue flags them immediately.</span>
              </li>
              <li className="flex gap-3">
                <span className="font-mono text-xs text-slate-400 pt-0.5 tabular-nums">02.</span>
                <span>The voice agent greets parents kindly and asks the reason in simple language.</span>
              </li>
              <li className="flex gap-3">
                <span className="font-mono text-xs text-slate-400 pt-0.5 tabular-nums">03.</span>
                <span>If the reason is fair, the call connects straight to the Headmaster and logs the note.</span>
              </li>
            </ol>

            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <p className="text-sm font-medium text-slate-900">Students Ready for Parent Call</p>
                <button
                  type="button"
                  onClick={() => onNavigate('attendance')}
                  className="text-xs font-medium text-teal-700 hover:text-teal-800 inline-flex items-center gap-1 cursor-pointer whitespace-nowrap shrink-0"
                >
                  <span>Full roster</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              </div>

              {urgentStudents.length === 0 ? (
                <p className="text-sm text-slate-500 py-3">
                  No students have 3 consecutive absent days right now.
                </p>
              ) : (
                <div className="divide-y divide-slate-200 border-t border-slate-200">
                  {urgentStudents.slice(0, 3).map((student) => (
                    <div
                      key={student.id}
                      className="py-3.5 flex items-center justify-between gap-4"
                    >
                      <div className="min-w-0">
                        <p className="text-sm font-semibold text-slate-900 truncate">
                          {student.name}
                        </p>
                        <p className="text-xs text-slate-500 mt-0.5 truncate">
                          {student.grade} · {student.consecutiveAbsentDays} days absent · {student.homeLanguage}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => onStartCallForStudent(student)}
                        className="px-3.5 py-2 text-xs font-medium text-white bg-slate-900 hover:bg-slate-800 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                      >
                        {student.callStatus === 'headmaster_connected' ? 'Call Again' : 'Call Parent'}
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Right: Featured Voice Study Lessons */}
        <div className="lg:col-span-6 space-y-6">
          <div className="flex items-end justify-between gap-4">
            <div className="space-y-1">
              <p className="text-xs font-medium text-slate-500">Guided Spoken Lessons</p>
              <h2 className="font-display text-2xl font-semibold text-slate-900">
                Learn Slowly in Simple English
              </h2>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('tutor')}
              className="text-xs font-medium text-teal-700 hover:text-teal-800 inline-flex items-center gap-1 cursor-pointer whitespace-nowrap shrink-0"
            >
              <span>All lessons</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>

          <div className="space-y-4">
            {featuredLessons.map((lesson) => (
              <button
                key={lesson.id}
                type="button"
                onClick={() => onOpenLesson(lesson)}
                className="w-full text-left bg-white border border-slate-200 hover:border-teal-600 rounded-xl overflow-hidden transition-colors duration-150 flex flex-col sm:flex-row items-stretch cursor-pointer group focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-700"
              >
                <div className="sm:w-44 h-40 sm:h-auto shrink-0 bg-slate-100 overflow-hidden">
                  <img
                    src={lesson.imageUrl}
                    alt={`${lesson.title} illustration`}
                    referrerPolicy="no-referrer"
                    className="w-full h-full object-cover group-hover:scale-[1.03] transition-transform duration-200"
                  />
                </div>
                <div className="p-5 flex flex-col justify-between gap-2 min-w-0">
                  <div>
                    <p className="text-xs text-slate-500">
                      {lesson.subject} · {lesson.grade} · {lesson.durationLabel}
                    </p>
                    <h3 className="font-display text-lg font-semibold text-slate-900 mt-1">
                      {lesson.title}
                    </h3>
                    <p className="text-sm text-slate-600 mt-1 line-clamp-2">
                      {lesson.shortDesc}
                    </p>
                  </div>
                  <p className="text-xs font-medium text-teal-700 inline-flex items-center gap-1 pt-1">
                    <span>Open voice lesson</span>
                    <ArrowRight className="w-3.5 h-3.5" />
                  </p>
                </div>
              </button>
            ))}
          </div>
        </div>
      </section>
    </div>
  );
}
