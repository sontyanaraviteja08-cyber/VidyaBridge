export type AppView = 'overview' | 'attendance' | 'calls' | 'tutor';

export type AttendanceStatus = 'present' | 'absent';

export type FairnessVerdict = 'pending' | 'fair' | 'unfair' | 'needs_followup';

export type CallStage =
  | 'idle'
  | 'dialing'
  | 'asking_reason'
  | 'clarifying'
  | 'fair_escalating'
  | 'headmaster_connected'
  | 'noted_review'
  | 'completed';

export interface Student {
  id: string;
  rollNo: string;
  name: string;
  grade: string;
  section: string;
  parentName: string;
  parentPhone: string;
  homeLanguage: string;
  recentDays: AttendanceStatus[]; // Last 5 school days, oldest -> today
  consecutiveAbsentDays: number;
  lastLessonCompleted: string;
  callStatus: 'none' | 'scheduled' | 'headmaster_connected' | 'review_needed';
}

export interface CallTranscriptMessage {
  id: string;
  speaker: 'agent' | 'parent' | 'headmaster' | 'system';
  text: string;
  timestamp: string;
}

export interface ParentCallRecord {
  id: string;
  studentId: string;
  studentName: string;
  grade: string;
  parentName: string;
  parentPhone: string;
  homeLanguage: string;
  absentDays: number;
  dateIso: string;
  fairnessVerdict: FairnessVerdict;
  reasonSummary: string;
  fairnessRationale: string;
  connectedToHeadmaster: boolean;
  headmasterBrief: string;
  headmasterNote: string;
  leaveStatus: 'approved_fair' | 'conditional_followup' | 'review_required' | 'pending';
  suggestedAction: string;
  expectedReturn: string;
  transcript: CallTranscriptMessage[];
}

export interface LessonItem {
  id: string;
  subject: string;
  grade: string;
  title: string;
  shortDesc: string;
  durationLabel: string;
  imageUrl: string;
  defaultPrompt: string;
  keyWords: string[];
}

export interface VocabularyCard {
  word: string;
  pronunciation: string;
  simpleMeaning: string;
  nativeBridge: string;
  exampleSentence: string;
}

export interface TutorExplanation {
  spokenScript: string;
  simpleSummary: string[];
  keyVocabulary: VocabularyCard[];
  studySteps: string[];
  practiceQuestion: {
    question: string;
    options: string[];
    correctIndex: number;
    feedbackNote: string;
  };
  encouragement: string;
}

export interface TutorMessage {
  id: string;
  role: 'student' | 'teacher';
  text: string;
  timestamp: string;
  structured?: TutorExplanation;
}

export interface CompletedStudyLog {
  id: string;
  lessonId: string;
  lessonTitle: string;
  subject: string;
  homeLanguage: string;
  completedAt: string;
  quizCorrect: boolean;
}
