export type Severity = 'LOW' | 'MED' | 'HIGH';

export type Sensitivity = 'LOW' | 'MEDIUM' | 'HIGH';

export type SignalCode =
  | 'KNOWN_FINGERPRINT'
  | 'PERSISTENT_LARGE_OVERLAY'
  | 'FIXED_HIGH_Z_NODE'
  | 'FIXED_HIGH_Z_SCAN'
  | 'FOREIGN_ROOT_NODE'
  | 'OPEN_SHADOW_ROOT'
  | 'WINDOW_BLUR'
  | 'TAB_HIDDEN'
  | 'LARGE_PASTE'
  | 'POINTER_LEFT';

export interface SignalMeta {
  nodeKey?: string;
  fingerprintId?: string;
  [key: string]: unknown;
}

export interface RawSignal {
  code: string;
  t: number;
  meta?: SignalMeta;
  // Client may attempt to spoof these; server always ignores them.
  severity?: unknown;
  weight?: unknown;
}

export interface FingerprintConfig {
  id?: string;
  _id?: string;
  name: string;
  tool: string;
  matcherType: 'SELECTOR' | 'IFRAME_SRC' | 'GLOBAL_VAR';
  matcher: string;
  weight?: number;
  severity: Severity;
  isActive?: boolean;
}

export interface ThresholdConfig {
  sensitivity: Sensitivity;
  windowMs: number;
  flagScore: number;
  debounceMs: number;
}

export interface SanitizedSignal {
  code: SignalCode;
  t: number;
  weight: number;
  severityClass: Severity;
  meta: SignalMeta;
}

export interface FlagEvidence {
  signals: SanitizedSignal[];
  signature: string;
  summary: string;
}

export interface FlagCandidate {
  code: SignalCode;
  severity: Severity;
  score: number;
  nodeKey: string | null;
  isDomGroup: boolean;
  signature: string;
  evidence: FlagEvidence;
}

export const SEVERITY_RANK: Record<Severity, number> = {
  LOW: 1,
  MED: 2,
  HIGH: 3,
};

export interface StaticSignalRule {
  weight: number;
  severityClass: Severity;
  dedupePerNode?: boolean;
}

export const STATIC_SIGNAL_RULES: Record<Exclude<SignalCode, 'KNOWN_FINGERPRINT'>, StaticSignalRule> = {
  PERSISTENT_LARGE_OVERLAY: { weight: 10, severityClass: 'HIGH' },
  FIXED_HIGH_Z_NODE: { weight: 5, severityClass: 'MED', dedupePerNode: true },
  FIXED_HIGH_Z_SCAN: { weight: 5, severityClass: 'MED', dedupePerNode: true },
  FOREIGN_ROOT_NODE: { weight: 4, severityClass: 'MED' },
  OPEN_SHADOW_ROOT: { weight: 4, severityClass: 'MED' },
  WINDOW_BLUR: { weight: 2, severityClass: 'LOW' },
  TAB_HIDDEN: { weight: 2, severityClass: 'LOW' },
  LARGE_PASTE: { weight: 2, severityClass: 'LOW' },
  POINTER_LEFT: { weight: 1, severityClass: 'LOW' },
};

export const DEFAULT_FINGERPRINT_WEIGHT = 10;

export const DEFAULT_THRESHOLDS: Record<Sensitivity, ThresholdConfig> = {
  LOW: { sensitivity: 'LOW', windowMs: 15000, flagScore: 6, debounceMs: 30000 },
  MEDIUM: { sensitivity: 'MEDIUM', windowMs: 15000, flagScore: 4, debounceMs: 30000 },
  HIGH: { sensitivity: 'HIGH', windowMs: 15000, flagScore: 2, debounceMs: 30000 },
};
