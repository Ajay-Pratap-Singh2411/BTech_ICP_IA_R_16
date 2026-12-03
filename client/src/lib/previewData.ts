import type { Exam, ExamSummary, Fingerprint, FlagRecord, SessionRecord, ThresholdConfig, User } from '../types';

export const PREVIEW_EXAMS: Exam[] = [
  {
    _id: 'demo-exam',
    title: 'DBMS Mid-Term',
    startAt: new Date(Date.now() - 20 * 60 * 1000).toISOString(),
    endAt: new Date(Date.now() + 40 * 60 * 1000).toISOString(),
    sensitivity: 'MEDIUM',
    candidateIds: new Array(120).fill('c'),
    proctorIds: ['p1', 'p2', 'p3'],
    createdBy: 'admin',
  },
  {
    _id: 'os-quiz',
    title: 'Operating Systems Quiz',
    startAt: new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString(),
    endAt: new Date(Date.now() + 25 * 60 * 60 * 1000).toISOString(),
    sensitivity: 'HIGH',
    candidateIds: new Array(60).fill('c'),
    proctorIds: ['p1', 'p2'],
    createdBy: 'admin',
  },
  {
    _id: 'networks-test',
    title: 'Networks Test',
    startAt: new Date(Date.now() - 48 * 60 * 60 * 1000).toISOString(),
    endAt: new Date(Date.now() - 47 * 60 * 60 * 1000).toISOString(),
    sensitivity: 'LOW',
    candidateIds: new Array(45).fill('c'),
    proctorIds: ['p1'],
    createdBy: 'admin',
  },
];

export const PREVIEW_SUMMARY: ExamSummary = {
  examId: 'demo-exam',
  online: 118,
  flaggedCount: 7,
  bySeverity: { LOW: 2, MED: 3, HIGH: 2 },
};

const mkSession = (
  id: string,
  name: string,
  email: string,
  maxSeverity: SessionRecord['maxSeverity'],
  flagCount: number,
  status: SessionRecord['status'] = 'ONLINE',
): SessionRecord => ({
  _id: id,
  examId: 'demo-exam',
  candidateId: { _id: `u-${id}`, name, email, role: 'CANDIDATE', isActive: true },
  status,
  focused: true,
  startedAt: new Date(Date.now() - 17 * 60 * 1000).toISOString(),
  lastHeartbeat: new Date(Date.now() - 5 * 1000).toISOString(),
  flagCount,
  maxSeverity,
});

export const PREVIEW_SESSIONS: SessionRecord[] = [
  mkSession('s1', 'Aarav Sharma', 'aarav@demo.com', 'HIGH', 2),
  mkSession('s2', 'Diya Patel', 'diya@demo.com', 'NONE', 0),
  mkSession('s3', 'Kabir Singh', 'kabir@demo.com', 'MED', 1),
  mkSession('s4', 'Ananya Rao', 'ananya@demo.com', 'NONE', 0),
  mkSession('s5', 'Rohan Das', 'rohan@demo.com', 'NONE', 0),
  mkSession('s6', 'Meera Iyer', 'meera@demo.com', 'LOW', 1),
  mkSession('s7', 'Ishaan Gupta', 'ishaan@demo.com', 'NONE', 0, 'OFFLINE'),
  mkSession('s8', 'Sara Khan', 'sara@demo.com', 'NONE', 0),
  mkSession('s9', 'Vivaan Joshi', 'vivaan@demo.com', 'HIGH', 3),
  mkSession('s10', 'Nisha Verma', 'nisha@demo.com', 'NONE', 0),
  mkSession('s11', 'Arjun Nair', 'arjun@demo.com', 'MED', 2),
  mkSession('s12', 'Tara Menon', 'tara@demo.com', 'NONE', 0),
];

export const PREVIEW_FLAGS: FlagRecord[] = [
  {
    _id: 'f1',
    sessionId: 's1',
    examId: 'demo-exam',
    code: 'KNOWN_FINGERPRINT',
    severity: 'HIGH',
    score: 15,
    evidence: { summary: '#demo-ai-overlay matched · fixed · z-index 2147483647 · area 32%' },
    raisedAt: new Date(Date.now() - 60 * 1000).toISOString(),
    reviewed: false,
    verdict: 'PENDING',
    candidate: { _id: 'u-s1', name: 'Aarav Sharma', email: 'aarav@demo.com' },
  },
  {
    _id: 'f2',
    sessionId: 's3',
    examId: 'demo-exam',
    code: 'FIXED_HIGH_Z_NODE',
    severity: 'MED',
    score: 8,
    evidence: { summary: 'Fixed high z-index node detected · area 24%' },
    raisedAt: new Date(Date.now() - 120 * 1000).toISOString(),
    reviewed: false,
    verdict: 'PENDING',
    candidate: { _id: 'u-s3', name: 'Kabir Singh', email: 'kabir@demo.com' },
  },
  {
    _id: 'f3',
    sessionId: 's9',
    examId: 'demo-exam',
    code: 'FIXED_HIGH_Z_SCAN',
    severity: 'HIGH',
    score: 12,
    evidence: { summary: 'Persistent large overlay · z-index 999999 · area 41%' },
    raisedAt: new Date(Date.now() - 240 * 1000).toISOString(),
    reviewed: false,
    verdict: 'PENDING',
    candidate: { _id: 'u-s9', name: 'Vivaan Joshi', email: 'vivaan@demo.com' },
  },
  {
    _id: 'f4',
    sessionId: 's6',
    examId: 'demo-exam',
    code: 'WINDOW_BLUR',
    severity: 'LOW',
    score: 4,
    evidence: { summary: '2 focus-loss events in 15 s' },
    raisedAt: new Date(Date.now() - 360 * 1000).toISOString(),
    reviewed: false,
    verdict: 'PENDING',
    candidate: { _id: 'u-s6', name: 'Meera Iyer', email: 'meera@demo.com' },
  },
];

export const PREVIEW_FINGERPRINTS: Fingerprint[] = [
  { _id: 'fp1', name: 'Demo AI', tool: 'Demo AI', matcherType: 'SELECTOR', matcher: '#demo-ai-overlay', weight: 10, severity: 'HIGH', isActive: true },
  { _id: 'fp2', name: 'Extension frame', tool: 'Extension frame', matcherType: 'IFRAME_SRC', matcher: 'chrome-extension://', weight: 10, severity: 'HIGH', isActive: true },
  { _id: 'fp3', name: 'Grammarly (verify)', tool: 'Grammarly (verify)', matcherType: 'SELECTOR', matcher: 'grammarly-desktop-integration', weight: 3, severity: 'LOW', isActive: true },
];

export const PREVIEW_THRESHOLDS: ThresholdConfig[] = [
  { sensitivity: 'LOW', windowMs: 15000, lowScore: 6, medScore: 10, highScore: 14, debounceMs: 30000 },
  { sensitivity: 'MEDIUM', windowMs: 15000, lowScore: 4, medScore: 7, highScore: 10, debounceMs: 30000 },
  { sensitivity: 'HIGH', windowMs: 15000, lowScore: 2, medScore: 5, highScore: 8, debounceMs: 30000 },
];

export const PREVIEW_USERS: Array<User & { examsCount: number; added: string }> = [
  { _id: 'u1', name: 'Priya Menon', email: 'priya@demo.com', role: 'PROCTOR', isActive: true, examsCount: 2, added: '01 Dec' },
  { _id: 'u2', name: 'Aarav Sharma', email: 'aarav@demo.com', role: 'CANDIDATE', isActive: true, examsCount: 1, added: '01 Dec' },
  { _id: 'u3', name: 'Neil Roy', email: 'neil@demo.com', role: 'PROCTOR', isActive: false, examsCount: 1, added: '28 Nov' },
];
