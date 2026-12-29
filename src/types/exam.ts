export type SubjectName = string;
export type SectionCode = string;
export type QuestionType = 'MCQ' | 'MSQ' | 'NUMERICAL' | 'TEXT';
export type ExamType = string;
export type TimerMode = 'default' | 'custom' | 'untimed';

export interface MarkingRule {
  correct: number;
  wrong: number;
  unattempted?: number;
  partial?: boolean | number;
}

export interface SectionRule {
  name: string;
  subject?: string;
  maxAttempt?: number;
  durationMinutes?: number;
  markingScheme?: Partial<MarkingRule>;
  instructions?: string[];
}

export interface MarkingScheme {
  mcq: MarkingRule;
  msq?: MarkingRule;
  numerical: MarkingRule;
  text?: MarkingRule;
  default?: MarkingRule;
}

export interface NumericalRange {
  min: number;
  max: number;
}

export interface PassageItem {
  id: string;
  title?: string;
  html: string;
}

export interface QuestionOption {
  id: string;
  key: string;
  html: string;
}

export interface RawQuestionOption {
  id?: string | number;
  key?: string | number;
  html?: string;
  text?: string;
}

export interface RawQuestion {
  id?: string;
  qNo?: number;
  subject?: string;
  section?: string;
  type?: string;
  chapter?: string;
  topic?: string;
  sourceTag?: string;
  passageId?: string;
  passageHtml?: string;
  originMetaId?: string;
  originTestId?: string;
  originQuestionId?: string;
  questionHtml?: string;
  image?: string;
  options?: Array<RawQuestionOption | string>;
  correctAnswer: string | number | Array<string | number> | NumericalRange;
  solutionHtml?: string;
  marks?: number;
  negativeMarks?: number;
  markingScheme?: Partial<MarkingRule>;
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
  passageId?: string;
  passageHtml?: string;
  questionHtml: string;
  options: QuestionOption[];
  correctAnswer: string;
  correctAnswers?: string[];
  acceptedNumericalValues?: number[];
  numericalRange?: NumericalRange;
  acceptedTextAnswers?: string[];
  markingScheme?: Partial<MarkingRule>;
  marks?: number;
  negativeMarks?: number;
  solutionHtml: string;
  originMetaId?: string;
  originTestId?: string;
  originQuestionId?: string;
}

export interface RawSectionRule {
  name: string;
  subject?: string;
  maxAttempt?: number;
  durationMinutes?: number;
  markingScheme?: Partial<MarkingRule>;
  instructions?: string | string[];
}

export type RawPassageEntry =
  | string
  | {
      id?: string;
      title?: string;
      html: string;
    };

export interface PercentileAnchorPoint {
  marks: number;
  percentile: number;
  rank?: number;
  rankLow?: number;
  rankHigh?: number;
}

export interface PaperPercentileData {
  label?: string;
  totalCandidates?: number;
  points: PercentileAnchorPoint[];
}

export interface RawTestPaper {
  testId?: string;
  title: string;
  subtitle?: string;
  syllabus?: string;
  instructions?: string | string[];
  examType?: string;
  tags?: string[];
  durationMinutes?: number | null;
  subjects?: string[];
  sections?: RawSectionRule[];
  passages?: RawPassageEntry[] | Record<string, RawPassageEntry>;
  markingScheme?: {
    mcq?: Partial<MarkingRule>;
    msq?: Partial<MarkingRule>;
    numerical?: Partial<MarkingRule>;
    text?: Partial<MarkingRule>;
    default?: Partial<MarkingRule>;
  };
  allowCalculator?: boolean;
  /** Optional marks-vs-percentile mapping (array, map, or wrapper object) */
  percentileData?: unknown;
  marksVsPercentile?: unknown;
  percentileTable?: unknown;
  percentiles?: unknown;
  questions: RawQuestion[];
}

export interface TestPaper {
  testId: string;
  title: string;
  subtitle?: string;
  instructions?: string[];
  examType?: string;
  tags?: string[];
  durationMinutes: number | null;
  subjects: string[];
  hasSubjects?: boolean;
  sections?: SectionRule[];
  passages?: Record<string, PassageItem>;
  markingScheme: MarkingScheme;
  allowCalculator?: boolean;
  /** Normalized marks-vs-percentile data present only when provided in paper JSON */
  percentileData?: PaperPercentileData;
  questions: Question[];
  importedAt: number;
  updatedAt?: number;
  totalMarks: number;
  maxMarks?: number;
  mcqCount: number;
  msqCount?: number;
  numericalCount: number;
  textCount?: number;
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

export type EntryMethod =
  | 'TEST_START'
  | 'NEXT_BUTTON'
  | 'PREV_BUTTON'
  | 'PALETTE_CLICK'
  | 'SUBJECT_TAB'
  | 'REVIEW_NAV';

export type ExitAction =
  | 'SAVE_AND_NEXT'
  | 'MARK_FOR_REVIEW_AND_NEXT'
  | 'PREVIOUS'
  | 'PALETTE_JUMP'
  | 'SUBJECT_SWITCH'
  | 'SUBMIT';

export interface QuestionVisitEntry {
  visitNo: number;
  enteredAtSec: number;
  exitedAtSec: number;
  durationSec: number;
  entryMethod: EntryMethod;
  exitAction: ExitAction;
  optionAtEntry: string | null;
  optionAtExit: string | null;
}

export interface QuestionVisitTelemetry {
  visits: QuestionVisitEntry[];
  globalVisitSteps: number[];
}

export type SelectionEventAction = 'SELECT' | 'CHANGE' | 'CLEAR';

export interface QuestionSelectionEvent {
  step: number;
  action: SelectionEventAction;
  from: string | null;
  to: string | null;
  atSec: number;
  visitNo: number;
}

export interface QuestionAnswerTelemetry {
  selectionSequence: Array<string | null>;
  selectionEvents: QuestionSelectionEvent[];
  firstSelected: string | null;
  finalSelected: string | null;
  optionChangeCount: number;
  clearCount: number;
  timeToFirstClickSec: number | null;
  timeAfterLastClickSec: number | null;
}

export interface QuestionReviewTelemetry {
  markedForReviewCount: number;
  wasEverMarkedForReview: boolean;
  endedMarkedForReview: boolean;
  skippedWithoutAttemptCount: number;
}

export type ChangeOutcome =
  | 'UNATTEMPTED'
  | 'UNCHANGED_RIGHT'
  | 'UNCHANGED_WRONG'
  | 'RIGHT_TO_WRONG'
  | 'WRONG_TO_RIGHT'
  | 'WRONG_TO_WRONG'
  | 'CLEARED_FROM_RIGHT'
  | 'CLEARED_FROM_WRONG'
  | 'RIGHT_TO_RIGHT';

export interface SubjectSequenceBlock {
  subject: string;
  enteredAtSec: number;
  exitedAtSec: number;
  durationSec: number;
}

export type RawTelemetryEventType =
  | 'TEST_START'
  | 'VISIT_START'
  | 'VISIT_END'
  | 'OPTION_SELECT'
  | 'OPTION_CHANGE'
  | 'OPTION_CLEAR'
  | 'MARK_REVIEW'
  | 'UNMARK_REVIEW'
  | 'SUBJECT_SWITCH'
  | 'TAB_HIDDEN'
  | 'TAB_VISIBLE'
  | 'TEST_SUBMIT'
  | 'CALC_OPEN'
  | 'CALC_CLOSE';

export type RawTelemetryTuple = [
  number,
  RawTelemetryEventType,
  string | null,
  string | Record<string, unknown> | null,
];

export interface CalculatorQuestionUsage {
  openCount: number;
  openTimeSec: number;
  evaluationsCount: number;
}

export interface CalculatorTelemetry {
  enabled: boolean;
  openCount: number;
  totalOpenTimeSec: number;
  evaluationsCount: number;
  usedOnQuestions: Record<string, CalculatorQuestionUsage>;
}

export interface BehaviorSummary {
  totalQuestions: number;
  visitedCount: number;
  notVisitedCount: number;
  totalVisits: number;
  totalOptionChanges: number;
  totalClears: number;
  rightToWrongSwitches: number;
  wrongToRightSwitches: number;
  wrongToWrongSwitches: number;
  clearedFromRight: number;
  subjectSwitchCount: number;
  subjectSequence: SubjectSequenceBlock[];
  avgTimeCorrectSec: number | null;
  avgTimeIncorrectSec: number | null;
  avgTimeSkippedSec: number | null;
  wastedTimeSec: number;
  tabSwitchCount: number;
  totalAwaySec: number;
}

export interface InProgressAnswerRuntime {
  selectionSequence: Array<string | null>;
  selectionEvents: QuestionSelectionEvent[];
  firstSelected: string | null;
  optionChangeCount: number;
  clearCount: number;
  timeToFirstClickSec: number | null;
  lastClickActiveSec: number | null;
  lastRecordedValue: string | null;
}

export interface InProgressReviewRuntime {
  markedForReviewCount: number;
  wasEverMarkedForReview: boolean;
  lastMarkedState: boolean;
}

export interface InProgressTelemetrySession {
  globalVisitStep: number;
  openVisit: {
    questionId: string;
    visitNo: number;
    globalStep: number;
    enteredAtSec: number;
    entryMethod: EntryMethod;
    optionAtEntry: string | null;
  } | null;
  openSubject: {
    subject: string;
    enteredAtSec: number;
  } | null;
  visitsByQuestion: Record<string, QuestionVisitTelemetry>;
  answersByQuestion: Record<string, InProgressAnswerRuntime>;
  reviewByQuestion: Record<string, InProgressReviewRuntime>;
  subjectSequence: SubjectSequenceBlock[];
  subjectSwitchCount: number;
  tabSwitchCount: number;
  totalAwaySec: number;
  tabHiddenAtSec: number | null;
  rawEventLog: RawTelemetryTuple[];
  calculator: {
    enabled: boolean;
    openCount: number;
    totalOpenTimeSec: number;
    evaluationsCount: number;
    usedOnQuestions: Record<string, CalculatorQuestionUsage>;
    openSinceSec: number | null;
    openQuestionId: string | null;
  };
}

export type AttemptCategory = 'gtm_official' | 'gtm_igtm' | 'pyq' | 'misc';

export interface InProgressExam {
  id: 'active';
  sessionId: string;
  testId: string;
  paperTitle: string;
  startedAt: number;
  lastSavedAt: number;
  remainingSeconds: number;
  durationSeconds: number;
  timerMode?: TimerMode;
  allowCalculator?: boolean;
  allowScratchpad?: boolean;
  softPacingAlert?: boolean;
  pausedAt?: number | null;
  totalPausedMs?: number;
  strictPauseUsed?: boolean;
  pauseCount?: number;
  sectionRemainingSeconds?: Record<string, number>;
  lockedSections?: Record<string, boolean>;
  currentQuestionIndex: number;
  activeSubject: SubjectName;
  strictMode: boolean;
  isPartialSubjectAttempt?: boolean;
  attemptedSubjects?: string[];
  attemptCategory?: AttemptCategory;
  includeInAnalysis?: boolean;
  includeInOverallAnalysis?: boolean;
  includeInSubjectAnalysis?: boolean;
  strictExitStartedAt: number | null;
  focusExitCount: number;
  focusExitEvents: FocusExitEvent[];
  questionStates: Record<string, QuestionRuntimeState>;
  telemetrySession?: InProgressTelemetrySession;
  paperSnapshot?: TestPaper;
}

export type QuestionResultStatus = 'correct' | 'wrong' | 'partial' | 'unattempted';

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
  maxMarks?: number;
  activeTimeSeconds: number;
  visitCount: number;
  markedForReview: boolean;
  firstSelected?: string | null;
  finalSelected?: string | null;
  finalStatus?: PaletteStatus;
  changeOutcome?: ChangeOutcome;
  visitTelemetry?: QuestionVisitTelemetry;
  answerTelemetry?: QuestionAnswerTelemetry;
  reviewTelemetry?: QuestionReviewTelemetry;
}

export interface SubjectStats {
  subject: SubjectName;
  score: number;
  maxMarks: number;
  correct: number;
  wrong: number;
  partial?: number;
  unattempted: number;
  accuracy: number;
  activeTimeSeconds: number;
}

export interface SectionStats {
  subject?: SubjectName;
  section: SectionCode;
  score: number;
  maxMarks: number;
  correct: number;
  wrong: number;
  partial: number;
  unattempted: number;
  accuracy: number;
  activeTimeSeconds: number;
}

export interface ChapterStats {
  subject: SubjectName;
  chapter: string;
  score: number;
  maxMarks: number;
  correct: number;
  wrong: number;
  partial: number;
  unattempted: number;
  accuracy: number;
  activeTimeSeconds: number;
}

export interface TopicStats {
  subject: SubjectName;
  chapter: string;
  topic: string;
  score: number;
  maxMarks: number;
  correct: number;
  wrong: number;
  partial: number;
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
  sessionId?: string;
  testId: string;
  paperTitle: string;
  examType?: string;
  tags?: string[];
  durationMinutes?: number | null;
  actualMode?: TimerMode;
  timerMode?: TimerMode;
  allowCalculator?: boolean;
  subjects?: string[];
  startedAt: number;
  submittedAt: number;
  totalScore: number;
  maxMarks: number;
  accuracy: number;
  totalCorrect: number;
  totalWrong: number;
  totalPartial?: number;
  totalUnattempted: number;
  totalTimeSeconds: number;
  totalActiveQuestionTimeSeconds?: number;
  totalAwayTimeSeconds?: number;
  strictMode: boolean;
  strictPauseUsed?: boolean;
  pauseCount?: number;
  totalPausedMs?: number;
  isPartialSubjectAttempt?: boolean;
  attemptedSubjects?: string[];
  attemptCategory?: AttemptCategory;
  includeInAnalysis?: boolean;
  includeInOverallAnalysis?: boolean;
  includeInSubjectAnalysis?: boolean;
  autoSubmitted: boolean;
  autoSubmitReason: AutoSubmitReason;
  focusExitCount: number;
  focusExitEvents: FocusExitEvent[];
  subjectStats: SubjectStats[];
  questionTelemetry: QuestionTelemetry[];
  behaviorSummary?: BehaviorSummary;
  rawEventLog?: RawTelemetryTuple[];
  calculatorTelemetry?: CalculatorTelemetry;
  reflectionNote?: string;
  errorTags?: AttemptErrorTag[];
  updatedAt?: number;
  paperSnapshot: TestPaper;
}

export type AttemptErrorTag =
  | 'Silly Mistake'
  | 'Time Pressure'
  | 'Concept Gap'
  | 'Guessed Wrong'
  | 'Misread Question'
  | 'Formula Forgotten';

export const ATTEMPT_ERROR_TAGS: readonly AttemptErrorTag[] = [
  'Silly Mistake',
  'Time Pressure',
  'Concept Gap',
  'Guessed Wrong',
  'Misread Question',
  'Formula Forgotten',
] as const;

export interface ImportedAnalysis {
  analysisId: string;
  attemptId: string;
  testId?: string;
  title: string;
  importedAt: number;
  updatedAt?: number;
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
  mistakeMetaCount?: number;
  offlineAnalysisCount?: number;
  folderCount?: number;
  hasInProgress: boolean;
}

export type ExamFontScale = 'sm' | 'md' | 'lg' | 'xl';

export type StorageMode = 'local' | 'cloud';

export type FourthStatKind =
  | 'best_score'
  | 'study_streak'
  | 'focus_exits'
  | 'target_score';

export type TargetExamType = 'JEE Main' | 'JEE Advanced';

export type SrsDailyLimit = 10 | 20 | 30 | 'all';

export type SrsScope = 'starred' | 'all';

export interface UserPreferences {
  displayName: string;
  username: string;
  email: string;
  storageMode: StorageMode;
  cloudSignedIn: boolean;
  fourthStatKind: FourthStatKind;
  targetExam: TargetExamType;
  targetYear: number;
  targetScore: number;
  targetExamDate?: string;
  keyboardShortcutsEnabled: boolean;
  defaultTimerMode?: TimerMode;
  defaultAllowScratchpad?: boolean;
  softPacingAlertEnabled?: boolean;
  mistakeSrsEnabled?: boolean;
  srsDailyLimit?: SrsDailyLimit;
  srsScope?: SrsScope;
  srsIntroDismissed?: boolean;
  themeMode?: ThemeMode;
  chapterStatusMap?: Record<string, SyllabusChapterStatus>;
  dailyRetryGoal?: number;
  prefsUpdatedAt?: number;
  hasCompletedOnboarding: boolean;
  hasUsedSampleTemplates: boolean;
  readNotificationIds: string[];
}

export type SyllabusChapterStatus = 'not_started' | 'revising' | 'confident';

export type ThemeMode = 'light' | 'dark' | 'system' | 'warm';

export interface OfflineAnalysisChapter {
  subject: string;
  chapter: string;
  score?: number;
  maxMarks?: number;
  correct?: number;
  wrong?: number;
  unattempted?: number;
  accuracy: number;
}

export interface OfflineAnalysisTopic {
  subject: string;
  chapter?: string;
  topic: string;
  accuracy: number;
  missed?: boolean;
}

export interface OfflineAnalysisSubject {
  subject: string;
  score: number;
  maxMarks: number;
  correct?: number;
  wrong?: number;
  unattempted?: number;
  accuracy: number;
  missedCount?: number;
}

export interface OfflineAnalysisQuestion {
  questionId: string;
  testId?: string;
  qNo?: number;
  subject: string;
  section?: string;
  chapter: string;
  topic?: string;
  type?: QuestionType;
  status: QuestionResultStatus;
  selectedAnswer?: string;
  correctAnswer?: string;
  questionHtml?: string;
  options?: QuestionOption[];
  solutionHtml?: string;
  reasonTag?: MistakeReasonTag;
  remark?: string;
  bookmarked?: boolean;
  starRating?: StarRating;
  toRevise?: boolean;
}

export interface OfflineTestAnalysis {
  id: string;
  source: 'offline';
  title: string;
  testDate: number;
  importedAt: number;
  examType?: string;
  className?: string;
  batch?: string;
  rank?: string | number;
  percentile?: string | number;
  teacherNote?: string;
  overallSummary?: string;
  totalScore: number;
  maxMarks: number;
  accuracy: number;
  totalCorrect?: number;
  totalWrong?: number;
  totalUnattempted?: number;
  notes?: string;
  subjects: OfflineAnalysisSubject[];
  chapters: OfflineAnalysisChapter[];
  topics: OfflineAnalysisTopic[];
  missedTopics: Array<{ subject: string; topic: string }>;
  questions?: OfflineAnalysisQuestion[];
  rawData?: Record<string, unknown>;
}

export type DeveloperNotificationBadge = 'NEW PYQ' | 'FEATURE' | 'UPDATE';

export interface DeveloperNotification {
  id: string;
  badge: DeveloperNotificationBadge;
  title: string;
  body: string;
  createdAt: string;
  relativeTime: string;
}

export type UserRequestKind = 'qp' | 'feature';
export type UserRequestStatus = 'open' | 'planned' | 'done' | 'declined';

export interface UserRequestItem {
  id: string;
  kind: UserRequestKind;
  title: string;
  details: string;
  examMeta?: string;
  status: UserRequestStatus;
  requesterUid: string;
  requesterName: string;
  requesterEmail?: string;
  adminNote?: string;
  createdAtMs: number;
  updatedAtMs: number;
  relativeTime: string;
}

export interface PyqCatalogEntry {
  id: string;
  year: number;
  session?: string;
  shiftLabel: string;
  title: string;
  badge: string;
  questionCount: number;
  durationMinutes: number;
  markingLabel: string;
  filePath?: string;
  paper?: TestPaper;
}

export type PublicPaperCategory = 'pyq' | 'public_mock';

export interface PublicPaperEntry {
  id: string;
  category: PublicPaperCategory;
  year: number;
  shiftLabel: string;
  title: string;
  badge: string;
  questionCount: number;
  durationMinutes: number;
  markingLabel: string;
  maxMarks: number;
  subjects: string[];
  isHidden: boolean;
  isChunked: boolean;
  chunkCount: number;
  sizeBytes: number;
  publishedAtMs: number;
  /** Present immediately for inline docs or after assembling chunks / local cache */
  paper?: TestPaper;
}

export type MistakeReasonTag =
  | 'Concept Gap'
  | 'Silly Mistake'
  | 'Calculation Error'
  | 'Time Shortage'
  | 'Forgot Formula'
  | 'Misread Question'
  | 'Frightening Questions'
  | 'Left Intentionally'
  | 'Other';

export const MISTAKE_REASON_TAGS: readonly MistakeReasonTag[] = [
  'Concept Gap',
  'Silly Mistake',
  'Calculation Error',
  'Time Shortage',
  'Forgot Formula',
  'Misread Question',
  'Frightening Questions',
  'Left Intentionally',
  'Other',
] as const;

export interface MistakeSrsState {
  enabled: boolean;
  intervalDays: number;
  easeFactor: number;
  reps: number;
  dueAt: number;
  lastReviewedAt: number;
}

export type MistakeSrsRating = 'again' | 'hard' | 'good' | 'easy';

export type StarRating = 0 | 1 | 2 | 3 | 4 | 5;

export interface MistakeMeta {
  metaId: string;
  testId: string;
  questionId: string;
  bookmarked: boolean;
  starRating?: StarRating;
  syllabusPending?: boolean;
  mastered: boolean;
  note: string;
  reasonTag?: MistakeReasonTag;
  remark?: string;
  srs?: MistakeSrsState;
  updatedAt: number;
}

export interface SkippedBackupPaper {
  testId?: string;
  title?: string;
  reason: string;
}

export interface RestoreBackupResult extends StorageSummary {
  skippedPapers: SkippedBackupPaper[];
}

export type FolderColorKey = 'indigo' | 'amber' | 'rose' | 'emerald' | 'slate';

export interface CustomFolderQuestionSnapshot {
  text: string;
  options?: Array<{ id?: string; label?: string; text: string }>;
  correctAnswer?: string | number;
  correctAnswers?: string[];
  acceptedNumericalValues?: number[];
  numericalRange?: NumericalRange;
  acceptedTextAnswers?: string[];
  solution?: string;
  images?: string[];
  type?: QuestionType;
  section?: string;
  topic?: string;
}

export interface CustomFolderItem {
  metaId: string;
  testId: string;
  questionId: string;
  questionNumber: number;
  subject: string;
  chapter?: string;
  sourceTitle: string;
  sourceKind: 'cbt' | 'offline';
  addedAt: number;
  questionSnapshot?: CustomFolderQuestionSnapshot;
}

export interface CustomFolder {
  folderId: string;
  name: string;
  color: FolderColorKey;
  items: CustomFolderItem[];
  createdAt: number;
  updatedAt: number;
}

export interface BackupArchive {
  schemaVersion: 1;
  app: 'JEE Main CBT';
  exportedAt: string;
  papers: TestPaper[];
  attempts: ExamAttempt[];
  analyses: ImportedAnalysis[];
  bugReports?: BugReport[];
  mistakeMeta?: MistakeMeta[];
  offlineAnalyses?: OfflineTestAnalysis[];
  customFolders?: CustomFolder[];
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
