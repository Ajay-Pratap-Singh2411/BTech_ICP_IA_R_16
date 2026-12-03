import type { SignalCode, RawSignal, SignalMeta } from '../scoring/types';

export const MAX_SIGNALS_PER_BATCH = 50;
export const MAX_BATCH_BYTES = 32 * 1024;
export const EXAM_CLOCK_SKEW_MS = 60_000;

const ALLOWED_SIGNAL_CODES = new Set<SignalCode>([
  'KNOWN_FINGERPRINT',
  'PERSISTENT_LARGE_OVERLAY',
  'FIXED_HIGH_Z_NODE',
  'FIXED_HIGH_Z_SCAN',
  'FOREIGN_ROOT_NODE',
  'OPEN_SHADOW_ROOT',
  'WINDOW_BLUR',
  'TAB_HIDDEN',
  'LARGE_PASTE',
  'POINTER_LEFT',
]);

const FORBIDDEN_META_KEYS = new Set([
  'text',
  'pastedtext',
  'value',
  'inputvalue',
  'html',
  'innerhtml',
  'outerhtml',
  'key',
  'keys',
  'keystroke',
  'keystrokes',
  'screenshot',
  'content',
  'dom',
]);

export type ValidationResult<T> =
  | { ok: true; data: T }
  | { ok: false; error: string };

function isNonEmptyString(value: unknown, maxLen = 256): value is string {
  return typeof value === 'string' && value.trim().length > 0 && value.length <= maxLen;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function sanitizeAndValidateMeta(rawMeta: unknown): ValidationResult<SignalMeta> {
  if (rawMeta === undefined) {
    return { ok: true, data: {} };
  }
  if (!isPlainObject(rawMeta)) {
    return { ok: false, error: 'signal.meta must be a plain object' };
  }

  const entries = Object.entries(rawMeta);
  if (entries.length > 20) {
    return { ok: false, error: 'signal.meta exceeds maximum field count' };
  }

  const clean: SignalMeta = {};
  for (const [key, val] of entries) {
    if (FORBIDDEN_META_KEYS.has(key.toLowerCase())) {
      return { ok: false, error: `forbidden metadata field: ${key}` };
    }
    if (typeof val === 'string') {
      if (val.length > 256) {
        return { ok: false, error: `meta.${key} exceeds max string length` };
      }
      if (/<[a-z][\s\S]*>/i.test(val)) {
        return { ok: false, error: `meta.${key} must not contain HTML` };
      }
      clean[key] = val;
    } else if (typeof val === 'number') {
      if (!Number.isFinite(val)) {
        return { ok: false, error: `meta.${key} must be finite` };
      }
      clean[key] = val;
    } else if (typeof val === 'boolean') {
      clean[key] = val;
    } else if (val !== undefined) {
      return { ok: false, error: `meta.${key} must be a scalar value` };
    }
  }

  return { ok: true, data: clean };
}

export function validateSessionJoinPayload(
  raw: unknown,
): ValidationResult<{ sessionId: string; token: string }> {
  if (!isPlainObject(raw)) {
    return { ok: false, error: 'Payload must be an object' };
  }
  if (!isNonEmptyString(raw.sessionId) || !isNonEmptyString(raw.token, 2048)) {
    return { ok: false, error: 'sessionId and token are required' };
  }
  return { ok: true, data: { sessionId: raw.sessionId.trim(), token: raw.token.trim() } };
}

export function validateProctorJoinPayload(
  raw: unknown,
): ValidationResult<{ examId: string }> {
  if (!isPlainObject(raw)) {
    return { ok: false, error: 'Payload must be an object' };
  }
  if (!isNonEmptyString(raw.examId)) {
    return { ok: false, error: 'examId is required' };
  }
  return { ok: true, data: { examId: raw.examId.trim() } };
}

export function validateHeartbeatPayload(
  raw: unknown,
): ValidationResult<{ sessionId: string; focused: boolean }> {
  if (!isPlainObject(raw)) {
    return { ok: false, error: 'Payload must be an object' };
  }
  if (!isNonEmptyString(raw.sessionId) || typeof raw.focused !== 'boolean') {
    return { ok: false, error: 'sessionId (string) and focused (boolean) are required' };
  }
  return { ok: true, data: { sessionId: raw.sessionId.trim(), focused: raw.focused } };
}

export function validateSignalsBatchPayload(
  raw: unknown,
  requireSessionId = true,
): ValidationResult<{ sessionId?: string; signals: RawSignal[] }> {
  if (!isPlainObject(raw)) {
    return { ok: false, error: 'Payload must be an object' };
  }

  let byteSize = 0;
  try {
    byteSize = Buffer.byteLength(JSON.stringify(raw), 'utf8');
  } catch {
    return { ok: false, error: 'Payload is not serializable' };
  }
  if (byteSize > MAX_BATCH_BYTES) {
    return { ok: false, error: `Payload exceeds ${MAX_BATCH_BYTES} bytes` };
  }

  let sessionId: string | undefined;
  if (requireSessionId) {
    if (!isNonEmptyString(raw.sessionId)) {
      return { ok: false, error: 'sessionId is required' };
    }
    sessionId = raw.sessionId.trim();
  } else if (raw.sessionId !== undefined) {
    if (!isNonEmptyString(raw.sessionId)) {
      return { ok: false, error: 'sessionId must be a non-empty string' };
    }
    sessionId = raw.sessionId.trim();
  }

  if (!Array.isArray(raw.signals)) {
    return { ok: false, error: 'signals must be an array' };
  }
  if (raw.signals.length > MAX_SIGNALS_PER_BATCH) {
    return { ok: false, error: `At most ${MAX_SIGNALS_PER_BATCH} signals allowed per batch` };
  }

  const cleanSignals: RawSignal[] = [];
  for (let i = 0; i < raw.signals.length; i += 1) {
    const item = raw.signals[i];
    if (!isPlainObject(item)) {
      return { ok: false, error: `signals[${i}] must be an object` };
    }
    if (typeof item.code !== 'string' || !ALLOWED_SIGNAL_CODES.has(item.code as SignalCode)) {
      return { ok: false, error: `signals[${i}].code is not allowlisted` };
    }
    if (typeof item.t !== 'number' || !Number.isFinite(item.t) || item.t <= 0) {
      return { ok: false, error: `signals[${i}].t must be a finite epoch-ms timestamp` };
    }

    const metaRes = sanitizeAndValidateMeta(item.meta);
    if (!metaRes.ok) {
      return { ok: false, error: `signals[${i}]: ${metaRes.error}` };
    }

    cleanSignals.push({
      code: item.code,
      t: item.t,
      meta: metaRes.data,
    });
  }

  return {
    ok: true,
    data: {
      ...(sessionId ? { sessionId } : {}),
      signals: cleanSignals,
    },
  };
}

export function isTimestampInExamWindow(
  tMs: number,
  examStartMs: number,
  examEndMs: number,
  skewMs: number = EXAM_CLOCK_SKEW_MS,
): boolean {
  return tMs >= examStartMs - skewMs && tMs <= examEndMs + skewMs;
}
