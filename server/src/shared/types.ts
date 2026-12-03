export type UserRole = "CANDIDATE" | "PROCTOR" | "ADMIN";
export type ExamSensitivity = "LOW" | "MEDIUM" | "HIGH";
export type QuestionType = "MCQ" | "TEXT";
export type SessionStatus = "ONLINE" | "OFFLINE" | "ENDED";
export type Severity = "LOW" | "MED" | "HIGH";
export type MaxSeverity = "NONE" | Severity;
export type FingerprintMatcherType = "SELECTOR" | "IFRAME_SRC" | "GLOBAL_VAR";
export type FlagVerdict = "PENDING" | "SUSPICIOUS" | "CLEARED";

export interface UserSummary {
  id: string;
  role: UserRole;
}

export interface Question {
  id: string;
  type: QuestionType;
  prompt: string;
  options: string[];
}

export interface ExamSummary {
  id: string;
  title: string;
  startAt: Date;
  endAt: Date;
  sensitivity: ExamSensitivity;
  candidateIds: string[];
  proctorIds: string[];
  fingerprintSetId?: string;
  createdBy: string;
  questions: Question[];
}

export interface SessionAnswer {
  questionId: string;
  value: string;
}

export interface SessionSummary {
  id: string;
  examId: string;
  candidateId: string;
  status: SessionStatus;
  focused: boolean;
  startedAt: Date;
  endedAt?: Date;
  lastHeartbeat?: Date;
  flagCount: number;
  maxSeverity: MaxSeverity;
  userAgent?: string;
  screen?: { width: number; height: number };
  answers: SessionAnswer[];
}

export interface SignalEvidence {
  signals: Signal[];
  signature: string;
  summary: string;
}

export interface FlagSummary {
  id: string;
  sessionId: string;
  examId: string;
  code: string;
  severity: Severity;
  score: number;
  evidence: SignalEvidence;
  raisedAt: Date;
  reviewed: boolean;
  reviewedBy?: string;
  note?: string;
  verdict: FlagVerdict;
}

export interface FingerprintSummary {
  id: string;
  name: string;
  tool: string;
  matcherType: FingerprintMatcherType;
  matcher: string;
  weight: number;
  severity: Severity;
  isActive: boolean;
}

export interface FingerprintSetSummary {
  id: string;
  name: string;
  fingerprintIds: string[];
}

export interface ThresholdSummary {
  sensitivity: ExamSensitivity;
  windowMs: number;
  flagScore: number;
  debounceMs: number;
}

export interface Signal {
  code: string;
  t: number;
  meta: Record<string, unknown>;
}

export interface SocketEventPayloads {
  "session:join": { sessionId: string; token: string };
  "signals:batch": { sessionId: string; signals: Signal[] };
  heartbeat: { sessionId: string; focused: boolean };
  "proctor:join": { examId: string };
  "flag:new": {
    flagId: string;
    sessionId: string;
    candidate: { id: string; name: string };
    severity: Severity;
    code: string;
    score: number;
    raisedAt: Date;
    evidence: SignalEvidence;
  };
  "session:status": {
    sessionId: string;
    status: SessionStatus;
    focused: boolean;
    flagCount: number;
    maxSeverity: MaxSeverity;
  };
  "exam:summary": {
    examId: string;
    online: number;
    flaggedCount: number;
    bySeverity: Record<Severity, number>;
  };
}
