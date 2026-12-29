import { PhoneCall, Plus, UserCheck, X } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { HOME_LANGUAGES } from '../data/seedData';
import type { Student } from '../types';

interface AttendanceViewProps {
  students: Student[];
  onToggleDay: (studentId: string, dayIndex: number) => void;
  onAddStudent: (input: Omit<Student, 'id' | 'recentDays' | 'consecutiveAbsentDays' | 'callStatus'>) => void;
  onStartCallForStudent: (student: Student) => void;
}

const DAY_LABELS = ['Mon', 'Tue', 'Wed', 'Thu', 'Today'];

type FilterMode = 'all' | 'urgent' | 'warning' | 'present';

export function AttendanceView({
  students,
  onToggleDay,
  onAddStudent,
  onStartCallForStudent,
}: AttendanceViewProps) {
  const [filter, setFilter] = useState<FilterMode>('all');
  const [showAddForm, setShowAddForm] = useState(false);

  const [name, setName] = useState('');
  const [rollNo, setRollNo] = useState('');
  const [grade, setGrade] = useState('Grade 5');
  const [section, setSection] = useState('A');
  const [parentName, setParentName] = useState('');
  const [parentPhone, setParentPhone] = useState('');
  const [homeLanguage, setHomeLanguage] = useState('Telugu');
  const [formError, setFormError] = useState('');

  const filtered = students.filter((s) => {
    if (filter === 'urgent') return s.consecutiveAbsentDays >= 3;
    if (filter === 'warning') return s.consecutiveAbsentDays === 2;
    if (filter === 'present') return s.recentDays[s.recentDays.length - 1] === 'present';
    return true;
  });

  function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (!name.trim() || !parentName.trim() || !parentPhone.trim()) {
      setFormError('Please enter student name, parent name, and phone number.');
      return;
    }
    setFormError('');
    onAddStudent({
      rollNo: rollNo.trim() || `05-${section}-${Math.floor(10 + Math.random() * 89)}`,
      name: name.trim(),
      grade,
      section,
      parentName: parentName.trim(),
      parentPhone: parentPhone.trim(),
      homeLanguage,
      lastLessonCompleted: 'Not started yet',
    });
    setName('');
    setRollNo('');
    setParentName('');
    setParentPhone('');
    setShowAddForm(false);
  }

  function renderStatusLabel(student: Student) {
    if (student.callStatus === 'headmaster_connected') {
      return <span className="text-xs font-medium text-teal-800">Fair · Connected to Headmaster</span>;
    }
    if (student.consecutiveAbsentDays >= 3) {
      return (
        <span className="text-xs font-medium text-rose-700">
          ▲ Call Required · {student.consecutiveAbsentDays} days
        </span>
      );
    }
    if (student.consecutiveAbsentDays === 2) {
      return <span className="text-xs font-medium text-amber-700">Warning · 2 days absent</span>;
    }
    if (student.consecutiveAbsentDays === 1) {
      return <span className="text-xs font-medium text-slate-600">1 day absent</span>;
    }
    return <span className="text-xs font-medium text-teal-700">● Regular</span>;
  }

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-10 space-y-8">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div className="space-y-1.5">
          <p className="text-xs font-medium text-slate-500">3-Day Auto-Call Attendance Register</p>
          <h1 className="font-display text-3xl sm:text-4xl font-semibold text-slate-900">
            Student Attendance Roster
          </h1>
          <p className="text-sm text-slate-600 max-w-2xl">
            Click any day cell (<span className="font-mono">P</span> for Present,{' '}
            <span className="font-mono">A</span> for Absent) to update attendance. Students absent
            for 3 or more consecutive days automatically unlock the parent voice call trigger.
          </p>
        </div>

        <button
          type="button"
          onClick={() => setShowAddForm((prev) => !prev)}
          className="inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-medium text-white bg-teal-700 hover:bg-teal-800 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          {showAddForm ? <X className="w-4 h-4" /> : <Plus className="w-4 h-4" />}
          <span>{showAddForm ? 'Close Form' : 'Add Student'}</span>
        </button>
      </div>

      {showAddForm && (
        <form
          onSubmit={handleSubmit}
          className="bg-white border border-slate-200 rounded-xl p-6 space-y-5"
        >
          <h2 className="font-display text-xl font-semibold text-slate-900">
            Register New Student
          </h2>
          {formError && (
            <p className="text-sm text-rose-700 bg-rose-50 border border-rose-200 rounded-lg px-4 py-2.5">
              {formError}
            </p>
          )}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <label className="block space-y-1.5 text-sm">
              <span className="text-slate-700 font-medium">Student Name</span>
              <input
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g. Kavya Nair"
                className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-teal-700"
              />
            </label>
            <label className="block space-y-1.5 text-sm">
              <span className="text-slate-700 font-medium">Roll Number</span>
              <input
                type="text"
                value={rollNo}
                onChange={(e) => setRollNo(e.target.value)}
                placeholder="e.g. 05-A-25"
                className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm font-mono focus:outline-none focus:ring-2 focus:ring-teal-700"
              />
            </label>
            <label className="block space-y-1.5 text-sm">
              <span className="text-slate-700 font-medium">Grade</span>
              <select
                value={grade}
                onChange={(e) => setGrade(e.target.value)}
                className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm bg-white focus:outline-none focus:ring-2 focus:ring-teal-700"
              >
                {['Grade 3', 'Grade 4', 'Grade 5', 'Grade 6', 'Grade 7'].map((g) => (
                  <option key={g} value={g}>{g}</option>
                ))}
              </select>
            </label>
            <label className="block space-y-1.5 text-sm">
              <span className="text-slate-700 font-medium">Section</span>
              <select
                value={section}
                onChange={(e) => setSection(e.target.value)}
                className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm bg-white focus:outline-none focus:ring-2 focus:ring-teal-700"
              >
                {['A', 'B', 'C'].map((sec) => (
                  <option key={sec} value={sec}>{sec}</option>
                ))}
              </select>
            </label>
            <label className="block space-y-1.5 text-sm">
              <span className="text-slate-700 font-medium">Parent Name</span>
              <input
                type="text"
                value={parentName}
                onChange={(e) => setParentName(e.target.value)}
                placeholder="e.g. Mrs. Radha Nair"
                className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-teal-700"
              />
            </label>
            <label className="block space-y-1.5 text-sm">
              <span className="text-slate-700 font-medium">Parent Phone</span>
              <input
                type="tel"
                value={parentPhone}
                onChange={(e) => setParentPhone(e.target.value)}
                placeholder="+91 98400 12345"
                className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm font-mono focus:outline-none focus:ring-2 focus:ring-teal-700"
              />
            </label>
            <label className="block space-y-1.5 text-sm">
              <span className="text-slate-700 font-medium">Home Language</span>
              <select
                value={homeLanguage}
                onChange={(e) => setHomeLanguage(e.target.value)}
                className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm bg-white focus:outline-none focus:ring-2 focus:ring-teal-700"
              >
                {HOME_LANGUAGES.map((lang) => (
                  <option key={lang} value={lang}>{lang}</option>
                ))}
              </select>
            </label>
            <div className="flex items-end">
              <button
                type="submit"
                className="w-full inline-flex items-center justify-center gap-2 px-4 py-2 text-sm font-medium text-white bg-slate-900 hover:bg-slate-800 rounded-lg transition-colors cursor-pointer"
              >
                <UserCheck className="w-4 h-4" />
                <span>Save Student</span>
              </button>
            </div>
          </div>
        </form>
      )}

      {/* Segmented filter tabs */}
      <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-200/70 rounded-lg w-fit">
        {(
          [
            { id: 'all', label: `All (${students.length})` },
            { id: 'urgent', label: `3+ Days Absent (${students.filter((s) => s.consecutiveAbsentDays >= 3).length})` },
            { id: 'warning', label: `2 Days Warning (${students.filter((s) => s.consecutiveAbsentDays === 2).length})` },
            { id: 'present', label: `Present Today (${students.filter((s) => s.recentDays[4] === 'present').length})` },
          ] as Array<{ id: FilterMode; label: string }>
        ).map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => setFilter(tab.id)}
            className={`px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              filter === tab.id
                ? 'bg-white text-slate-900 shadow-sm'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {/* Attendance Table */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-x-auto">
        <table className="w-full text-left border-collapse min-w-[820px]">
          <thead>
            <tr className="border-b border-slate-200 bg-slate-50/70 text-xs font-medium text-slate-600">
              <th className="py-3.5 px-5">Student</th>
              <th className="py-3.5 px-4">Parent Contact</th>
              <th className="py-3.5 px-4 text-center">Last 5 School Days</th>
              <th className="py-3.5 px-4">Status</th>
              <th className="py-3.5 px-5 text-right">Action</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-200 text-sm">
            {filtered.map((student) => (
              <tr key={student.id} className="hover:bg-slate-50/50 transition-colors">
                <td className="py-4 px-5">
                  <p className="font-semibold text-slate-900">{student.name}</p>
                  <p className="text-xs text-slate-500 mt-0.5 tabular-nums">
                    {student.rollNo} · {student.grade}-{student.section} · {student.homeLanguage}
                  </p>
                </td>
                <td className="py-4 px-4">
                  <p className="text-slate-800">{student.parentName}</p>
                  <p className="text-xs font-mono text-slate-500 mt-0.5 tabular-nums">
                    {student.parentPhone}
                  </p>
                </td>
                <td className="py-4 px-4">
                  <div className="flex items-center justify-center gap-1.5">
                    {student.recentDays.map((status, idx) => (
                      <button
                        key={DAY_LABELS[idx]}
                        type="button"
                        onClick={() => onToggleDay(student.id, idx)}
                        title={`Toggle ${student.name} on ${DAY_LABELS[idx]}`}
                        className={`w-10 h-10 rounded-lg text-xs font-medium border transition-colors cursor-pointer flex flex-col items-center justify-center leading-tight ${
                          status === 'absent'
                            ? 'bg-rose-50 border-rose-300 text-rose-800 hover:bg-rose-100'
                            : 'bg-teal-50 border-teal-200 text-teal-800 hover:bg-teal-100'
                        }`}
                      >
                        <span className="text-[10px] opacity-75">{DAY_LABELS[idx]}</span>
                        <span className="font-mono font-semibold">
                          {status === 'absent' ? 'A' : 'P'}
                        </span>
                      </button>
                    ))}
                  </div>
                </td>
                <td className="py-4 px-4 whitespace-nowrap">{renderStatusLabel(student)}</td>
                <td className="py-4 px-5 text-right whitespace-nowrap">
                  {student.consecutiveAbsentDays >= 3 ? (
                    <button
                      type="button"
                      onClick={() => onStartCallForStudent(student)}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-slate-900 hover:bg-slate-800 rounded-lg transition-colors cursor-pointer whitespace-nowrap shrink-0"
                    >
                      <PhoneCall className="w-3.5 h-3.5" />
                      <span>Call Parent</span>
                    </button>
                  ) : (
                    <span className="text-xs text-slate-400">Under 3 days</span>
                  )}
                </td>
              </tr>
            ))}
            {filtered.length === 0 && (
              <tr>
                <td colSpan={5} className="py-10 text-center text-sm text-slate-500">
                  No students match this filter.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
