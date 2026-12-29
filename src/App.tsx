import { useEffect, useState } from 'react';
import { AttendanceView } from './components/AttendanceView';
import { OverviewView } from './components/OverviewView';
import { ParentCallView } from './components/ParentCallView';
import { StudyTutorView } from './components/StudyTutorView';
import { TopBar } from './components/TopBar';
import { computeConsecutiveAbsent } from './lib/audioClient';
import {
  loadCalls,
  loadStudents,
  loadStudyLogs,
  saveCalls,
  saveStudents,
  saveStudyLogs,
} from './lib/storage';
import type {
  AppView,
  CompletedStudyLog,
  LessonItem,
  ParentCallRecord,
  Student,
} from './types';

export default function App() {
  const [activeView, setActiveView] = useState<AppView>('overview');
  const [students, setStudents] = useState<Student[]>(() => loadStudents());
  const [calls, setCalls] = useState<ParentCallRecord[]>(() => loadCalls());
  const [studyLogs, setStudyLogs] = useState<CompletedStudyLog[]>(() => loadStudyLogs());

  const [selectedCallStudentId, setSelectedCallStudentId] = useState<string | null>(null);
  const [selectedLessonId, setSelectedLessonId] = useState<string | null>(null);

  useEffect(() => {
    saveStudents(students);
  }, [students]);

  useEffect(() => {
    saveCalls(calls);
  }, [calls]);

  useEffect(() => {
    saveStudyLogs(studyLogs);
  }, [studyLogs]);

  function handleToggleAttendanceDay(studentId: string, dayIndex: number) {
    setStudents((prev) =>
      prev.map((student) => {
        if (student.id !== studentId) return student;
        const nextDays = [...student.recentDays];
        nextDays[dayIndex] = nextDays[dayIndex] === 'absent' ? 'present' : 'absent';
        const streak = computeConsecutiveAbsent(nextDays);
        let nextCallStatus = student.callStatus;
        if (streak < 3) {
          nextCallStatus = 'none';
        } else if (student.callStatus === 'none') {
          nextCallStatus = 'scheduled';
        }
        return {
          ...student,
          recentDays: nextDays,
          consecutiveAbsentDays: streak,
          callStatus: nextCallStatus,
        };
      }),
    );
  }

  function handleAddStudent(
    input: Omit<Student, 'id' | 'recentDays' | 'consecutiveAbsentDays' | 'callStatus'>,
  ) {
    const newStudent: Student = {
      ...input,
      id: `stu-${Date.now()}`,
      recentDays: ['present', 'present', 'present', 'present', 'present'],
      consecutiveAbsentDays: 0,
      callStatus: 'none',
    };
    setStudents((prev) => [newStudent, ...prev]);
  }

  function handleStartCallForStudent(student: Student) {
    setSelectedCallStudentId(student.id);
    setActiveView('calls');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  function handleOpenLesson(lesson: LessonItem) {
    setSelectedLessonId(lesson.id);
    setActiveView('tutor');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  function handleSaveCallRecord(record: ParentCallRecord) {
    setCalls((prev) => {
      const existingIdx = prev.findIndex(
        (c) => c.studentId === record.studentId && c.dateIso.slice(0, 10) === record.dateIso.slice(0, 10) && c.id === record.id,
      );
      if (existingIdx >= 0) {
        const copy = [...prev];
        copy[existingIdx] = record;
        return copy;
      }
      return [record, ...prev];
    });

    setStudents((prev) =>
      prev.map((student) => {
        if (student.id !== record.studentId) return student;
        return {
          ...student,
          callStatus: record.connectedToHeadmaster
            ? 'headmaster_connected'
            : record.fairnessVerdict === 'unfair'
              ? 'review_needed'
              : student.callStatus,
        };
      }),
    );
  }

  function handleLogStudySession(log: CompletedStudyLog) {
    setStudyLogs((prev) => [log, ...prev].slice(0, 50));
  }

  function handleNavigate(view: AppView) {
    setActiveView(view);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  return (
    <div className="min-h-screen flex flex-col bg-[#F7F9FB] text-slate-900">
      <TopBar activeView={activeView} onNavigate={handleNavigate} />

      <main className="flex-1">
        {activeView === 'overview' && (
          <OverviewView
            students={students}
            calls={calls}
            studyLogs={studyLogs}
            onNavigate={handleNavigate}
            onStartCallForStudent={handleStartCallForStudent}
            onOpenLesson={handleOpenLesson}
          />
        )}
        {activeView === 'attendance' && (
          <AttendanceView
            students={students}
            onToggleDay={handleToggleAttendanceDay}
            onAddStudent={handleAddStudent}
            onStartCallForStudent={handleStartCallForStudent}
          />
        )}
        {activeView === 'calls' && (
          <ParentCallView
            students={students}
            initialStudentId={selectedCallStudentId}
            calls={calls}
            onSaveCallRecord={handleSaveCallRecord}
          />
        )}
        {activeView === 'tutor' && (
          <StudyTutorView
            initialLessonId={selectedLessonId}
            onLogStudySession={handleLogStudySession}
          />
        )}
      </main>

      <footer className="border-t border-slate-200 bg-white mt-16">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6 flex flex-col sm:flex-row items-center justify-between gap-3 text-xs text-slate-500">
          <p>VidyaBridge · English-Medium Student Voice Tutor &amp; Parent Attendance Care</p>
          <p>Data saved locally in this browser</p>
        </div>
      </footer>
    </div>
  );
}
