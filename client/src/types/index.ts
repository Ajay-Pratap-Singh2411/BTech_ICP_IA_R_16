export type UserRole = 'CANDIDATE' | 'PROCTOR' | 'ADMIN';
export type Sensitivity = 'LOW' | 'MEDIUM' | 'HIGH';
export type SessionStatus = 'ONLINE' | 'OFFLINE' | 'ENDED';
export type Severity = 'NONE' | 'LOW' | 'MED' | 'HIGH';
export type FlagSeverity = 'LOW' | 'MED' | 'HIGH';
export type FlagVerdict = 'PENDING' | 'SUSPICIOUS' | 'CLEARED';

export interface User {
  _id: string;
  name: string;
  email: string;
  role: UserRole;
  isActive: boolean;
  approvalStatus?: 'NOT_REQUIRED' | 'PENDING' | 'APPROVED';
  examsCount?: number;
  createdAt?: string;
}

export interface Exam {
  _id: string;
  title: string;
  startAt: string;
  endAt: string;
  sensitivity: Sensitivity;
  candidateIds: string[] | User[];
  proctorIds: string[] | User[];
  createdBy: string;
  createdAt?: string;
  questionCount?: number;
  questions?: Array<{
    id: string;
    type: 'MCQ' | 'TEXT';
    prompt: string;
    options: string[];
  }>;
}

export interface ExamSummary {
  examId: string;
  online: number;
  flaggedCount: number;
  bySeverity: {
    LOW: number;
    MED: number;
    HIGH: number;
  };
}

export interface SessionRecord {
  _id: string;
  examId: string;
  candidateId: User | string;
  status: SessionStatus;
  focused: boolean;
  startedAt: string;
  endedAt?: string;
  lastHeartbeat?: string;
  flagCount: number;
  maxSeverity: Severity;
  screen?: { width: number; height: number };
}

export interface FlagEvidence {
  signals?: Array<{
    code: string;
    t: number;
    meta?: Record<string, string | number | boolean>;
  }>;
  signature?: string;
  summary?: string;
}

export interface FlagRecord {
  _id: string;
  sessionId: string;
  examId: string;
  code: string;
  severity: FlagSeverity;
  score: number;
  evidence: FlagEvidence;
  raisedAt: string;
  reviewed: boolean;
  reviewedBy?: string;
  note?: string;
  verdict: FlagVerdict;
  candidate?: {
    _id: string;
    name: string;
    email: string;
  };
}

export interface Fingerprint {
  _id: string;
  name: string;
  tool: string;
  matcherType: 'SELECTOR' | 'IFRAME_SRC' | 'GLOBAL_VAR';
  matcher: string;
  weight: number;
  severity: FlagSeverity;
  isActive: boolean;
}

export interface ThresholdConfig {
  _id?: string;
  sensitivity: Sensitivity;
  windowMs: number;
  flagScore: number;
  debounceMs: number;
}

export interface PaginatedResult<T> {
  items: T[];
  page: number;
  limit: number;
  total: number;
  totalPages: number;
}

export interface ApiSuccess<T> {
  success: true;
  data: T;
  message?: string;
}

export interface ApiErrorShape {
  success: false;
  error: {
    code: string;
    message: string;
    details?: unknown[];
  };
}
