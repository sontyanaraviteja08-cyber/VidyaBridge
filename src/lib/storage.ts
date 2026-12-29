import { INITIAL_CALL_RECORDS, INITIAL_STUDENTS } from '../data/seedData';
import type { CompletedStudyLog, ParentCallRecord, Student } from '../types';

const KEYS = {
  students: 'vidyabridge_students_v1',
  calls: 'vidyabridge_calls_v1',
  studies: 'vidyabridge_studies_v1',
};

function safeRead<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function safeWrite<T>(key: string, value: T): void {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Ignore storage quota errors gracefully
  }
}

export function loadStudents(): Student[] {
  const data = safeRead<Student[]>(KEYS.students, INITIAL_STUDENTS);
  return Array.isArray(data) && data.length > 0 ? data : INITIAL_STUDENTS;
}

export function saveStudents(students: Student[]): void {
  safeWrite(KEYS.students, students);
}

export function loadCalls(): ParentCallRecord[] {
  const data = safeRead<ParentCallRecord[]>(KEYS.calls, INITIAL_CALL_RECORDS);
  return Array.isArray(data) ? data : INITIAL_CALL_RECORDS;
}

export function saveCalls(calls: ParentCallRecord[]): void {
  safeWrite(KEYS.calls, calls);
}

export function loadStudyLogs(): CompletedStudyLog[] {
  const data = safeRead<CompletedStudyLog[]>(KEYS.studies, []);
  return Array.isArray(data) ? data : [];
}

export function saveStudyLogs(logs: CompletedStudyLog[]): void {
  safeWrite(KEYS.studies, logs);
}
