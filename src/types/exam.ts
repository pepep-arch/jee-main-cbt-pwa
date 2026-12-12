export type SubjectName = 'Physics' | 'Chemistry' | 'Mathematics';
export type SectionCode = 'A' | 'B';
export type QuestionType = 'MCQ' | 'NUMERICAL';

export interface MarkingRule {
  correct: number;
  wrong: number;
}

export interface MarkingScheme {
  mcq: MarkingRule;
  numerical: MarkingRule;
}

export interface QuestionOption {
  key: 'A' | 'B' | 'C' | 'D';
  html: string;
}

export interface RawQuestion {
  id: string;
  qNo: number;
  subject: SubjectName;
  section: SectionCode;
  type: 'MCQ' | 'mcq' | 'NUMERICAL' | 'numerical';
  chapter: string;
  topic: string;
  sourceTag?: string;
  questionHtml: string;
  options?: QuestionOption[];
  correctAnswer: string | number;
  solutionHtml: string;
}

export interface Question {
  id: string;
  qNo: number;
  subject: SubjectName;
  section: SectionCode;
  type: QuestionType;
  chapter: string;
  topic: string;
  sourceTag: string;
  questionHtml: string;
  options: QuestionOption[];
  correctAnswer: string;
  solutionHtml: string;
}

export interface RawTestPaper {
  testId: string;
  title: string;
  durationMinutes?: number;
  markingScheme?: Partial<MarkingScheme>;
  questions: RawQuestion[];
}

export interface TestPaper {
  testId: string;
  title: string;
  durationMinutes: number;
  markingScheme: MarkingScheme;
  questions: Question[];
  importedAt: number;
  totalMarks: number;
  mcqCount: number;
  numericalCount: number;
}

export type PaletteStatus =
  | 'not_visited'
  | 'not_answered'
  | 'answered'
  | 'marked_for_review'
  | 'answered_and_marked';

export interface FocusExitEvent {
  exitedAt: number;
  returnedAt: number;
  durationSeconds: number;
}

export interface QuestionRuntimeState {
  selectedAnswer: string;
  status: PaletteStatus;
  activeTimeSeconds: number;
  visitCount: number;
  markedForReview: boolean;
}

export interface InProgressExam {
  id: 'active';
  sessionId: string;
  testId: string;
  paperTitle: string;
  startedAt: number;
  lastSavedAt: number;
  remainingSeconds: number;
  durationSeconds: number;
  currentQuestionIndex: number;
  activeSubject: SubjectName;
  strictMode: boolean;
  strictExitStartedAt: number | null;
  focusExitCount: number;
  focusExitEvents: FocusExitEvent[];
  questionStates: Record<string, QuestionRuntimeState>;
}

export type QuestionResultStatus = 'correct' | 'wrong' | 'unattempted';

export interface QuestionTelemetry {
  questionId: string;
  qNo: number;
  subject: SubjectName;
  section: SectionCode;
  type: QuestionType;
  chapter: string;
  topic: string;
  selectedAnswer: string;
  correctAnswer: string;
  status: QuestionResultStatus;
  marks: number;
  activeTimeSeconds: number;
  visitCount: number;
  markedForReview: boolean;
}

export interface SubjectStats {
  subject: SubjectName;
  score: number;
  maxMarks: number;
  correct: number;
  wrong: number;
  unattempted: number;
  accuracy: number;
  activeTimeSeconds: number;
}

export type AutoSubmitReason =
  | 'time_expired'
  | 'strict_mode_exit_timeout_30s'
  | 'strict_mode_internet_detected'
  | null;

export interface ExamAttempt {
  attemptId: string;
  testId: string;
  paperTitle: string;
  startedAt: number;
  submittedAt: number;
  totalScore: number;
  maxMarks: number;
  accuracy: number;
  totalCorrect: number;
  totalWrong: number;
  totalUnattempted: number;
  totalTimeSeconds: number;
  totalActiveQuestionTimeSeconds?: number;
  totalAwayTimeSeconds?: number;
  strictMode: boolean;
  autoSubmitted: boolean;
  autoSubmitReason: AutoSubmitReason;
  focusExitCount: number;
  focusExitEvents: FocusExitEvent[];
  subjectStats: SubjectStats[];
  questionTelemetry: QuestionTelemetry[];
  paperSnapshot: TestPaper;
}

export interface ImportedAnalysis {
  analysisId: string;
  attemptId: string;
  testId?: string;
  title: string;
  importedAt: number;
  summary?: string;
  predictedPercentile?: string;
  strengths?: string[];
  weaknesses?: string[];
  actionPlan?: Array<{
    priority?: string;
    subject?: string;
    chapter?: string;
    recommendation: string;
  }>;
  chapterBreakdown?: Array<{
    subject: string;
    chapter: string;
    accuracy?: number;
    avgTimeSeconds?: number;
    note?: string;
  }>;
  rawData: Record<string, unknown>;
}

export type BugReportCategory =
  | 'Question / Answer Key Error'
  | 'Math / Diagram Rendering'
  | 'Timer / Strict Mode'
  | 'Navigation / Scrolling'
  | 'Import / Export JSON'
  | 'UI / Layout'
  | 'Other';

export interface BugReportContext {
  view: 'dashboard' | 'instructions' | 'exam' | 'review';
  testId?: string;
  paperTitle?: string;
  qNo?: number;
  questionId?: string;
  viewport: string;
  timestamp: string;
}

export interface BugReport {
  reportId: string;
  category: BugReportCategory;
  description: string;
  stepsToReproduce?: string;
  context: BugReportContext;
  createdAt: number;
}

export interface StorageSummary {
  paperCount: number;
  attemptCount: number;
  analysisCount: number;
  bugReportCount: number;
  hasInProgress: boolean;
}

export interface SkippedBackupPaper {
  testId?: string;
  title?: string;
  reason: string;
}

export interface RestoreBackupResult extends StorageSummary {
  skippedPapers: SkippedBackupPaper[];
}

export interface BackupArchive {
  schemaVersion: 1;
  app: 'JEE Main CBT';
  exportedAt: string;
  papers: TestPaper[];
  attempts: ExamAttempt[];
  analyses: ImportedAnalysis[];
  bugReports?: BugReport[];
  inProgress: InProgressExam | null;
}

export interface DashboardKPIs {
  completedAttempts: number;
  latestScore: number | null;
  latestMaxMarks: number;
  averageAccuracy: number;
  meanFocusExits: number;
}

export interface DecisionNoulAnswer {
  type: 'noul';
  noul: number;
  confidence: number;
}

export interface DecisionChoiceAnswer {
  type: 'choice';
  choice: string;
  probabilities: Record<string, number>;
  confidence: number;
}

export interface DecisionScoreAnswer {
  type: 'score';
  score: number;
  legend: Record<string, string>;
  probabilities: Record<string, number>;
  confidence: number;
}

export interface AttemptDecisionResult {
  model: string;
  readinessCriteria: string[];
  answers: {
    readiness_band?: DecisionScoreAnswer;
    primary_bottleneck?: DecisionChoiceAnswer;
    strict_mode_ready?: DecisionNoulAnswer;
    subject_priority?: DecisionChoiceAnswer;
  };
}

export interface QuestionDecisionResult {
  model: string;
  answers: {
    error_category?: DecisionChoiceAnswer;
    needs_reattempt?: DecisionNoulAnswer;
    difficulty_estimate?: DecisionScoreAnswer;
  };
}
