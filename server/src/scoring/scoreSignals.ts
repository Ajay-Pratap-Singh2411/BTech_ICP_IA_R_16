import {
  DEFAULT_FINGERPRINT_WEIGHT,
  SEVERITY_RANK,
  STATIC_SIGNAL_RULES,
} from './types';
import type {
  FingerprintConfig,
  FlagCandidate,
  RawSignal,
  SanitizedSignal,
  Severity,
  SignalCode,
  SignalMeta,
  ThresholdConfig,
} from './types';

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

function isValidSeverity(value: unknown): value is Severity {
  return value === 'LOW' || value === 'MED' || value === 'HIGH';
}

function sanitizeMeta(meta: unknown): SignalMeta {
  if (!meta || typeof meta !== 'object' || Array.isArray(meta)) {
    return {};
  }

  const out: SignalMeta = {};
  for (const [key, val] of Object.entries(meta as Record<string, unknown>)) {
    if (FORBIDDEN_META_KEYS.has(key.toLowerCase())) {
      continue;
    }
    if (
      typeof val === 'string' ||
      typeof val === 'number' ||
      typeof val === 'boolean'
    ) {
      out[key] = val;
    }
  }
  return out;
}

function buildFingerprintIndex(
  fingerprints: readonly FingerprintConfig[],
): Map<string, FingerprintConfig> {
  const index = new Map<string, FingerprintConfig>();
  for (const fp of fingerprints) {
    if (fp.isActive === false) {
      continue;
    }
    const fpId = fp.id ?? fp._id;
    if (typeof fpId === 'string' && fpId.length > 0) {
      index.set(fpId, fp);
    }
  }
  return index;
}

interface ResolvedSignal {
  sanitized: SanitizedSignal;
  nodeKey: string | null;
  isKnownFingerprint: boolean;
  fingerprintLabel?: string;
}

function resolveSignal(
  raw: RawSignal,
  fingerprintIndex: Map<string, FingerprintConfig>,
): ResolvedSignal | null {
  if (!raw || typeof raw.code !== 'string' || typeof raw.t !== 'number' || !Number.isFinite(raw.t)) {
    return null;
  }

  const meta = sanitizeMeta(raw.meta);
  const rawNodeKey = typeof meta.nodeKey === 'string' ? meta.nodeKey.trim() : '';
  const nodeKey = rawNodeKey.length > 0 ? rawNodeKey : null;
  if (nodeKey) {
    meta.nodeKey = nodeKey;
  } else {
    delete meta.nodeKey;
  }

  if (raw.code === 'KNOWN_FINGERPRINT') {
    const fingerprintId = typeof meta.fingerprintId === 'string' ? meta.fingerprintId.trim() : '';
    if (!fingerprintId) {
      return null;
    }
    const fp = fingerprintIndex.get(fingerprintId);
    if (!fp) {
      return null;
    }
    const weight = typeof fp.weight === 'number' && Number.isFinite(fp.weight) && fp.weight >= 0
      ? fp.weight
      : DEFAULT_FINGERPRINT_WEIGHT;
    const severityClass: Severity = isValidSeverity(fp.severity) ? fp.severity : 'HIGH';

    return {
      sanitized: {
        code: 'KNOWN_FINGERPRINT',
        t: raw.t,
        weight,
        severityClass,
        meta,
      },
      nodeKey,
      isKnownFingerprint: true,
      fingerprintLabel: fp.name || fp.tool,
    };
  }

  if (!(raw.code in STATIC_SIGNAL_RULES)) {
    return null;
  }

  const code = raw.code as Exclude<SignalCode, 'KNOWN_FINGERPRINT'>;
  const rule = STATIC_SIGNAL_RULES[code];

  return {
    sanitized: {
      code,
      t: raw.t,
      weight: rule.weight,
      severityClass: rule.severityClass,
      meta,
    },
    nodeKey,
    isKnownFingerprint: false,
  };
}

interface SignalGroup {
  isDomGroup: boolean;
  nodeKey: string | null;
  items: ResolvedSignal[];
}

function pickHighestClassSignal(items: readonly ResolvedSignal[]): {
  severity: Severity;
  code: SignalCode;
} {
  let best = items[0];

  for (let i = 1; i < items.length; i += 1) {
    const current = items[i];
    const currentRank = SEVERITY_RANK[current.sanitized.severityClass];
    const bestRank = SEVERITY_RANK[best.sanitized.severityClass];

    if (currentRank > bestRank) {
      best = current;
      continue;
    }
    if (currentRank === bestRank) {
      // Deterministic tie-breaker: known fingerprint first, then higher weight.
      if (current.isKnownFingerprint && !best.isKnownFingerprint) {
        best = current;
      } else if (
        current.isKnownFingerprint === best.isKnownFingerprint &&
        current.sanitized.weight > best.sanitized.weight
      ) {
        best = current;
      }
    }
  }

  return {
    severity: best.sanitized.severityClass,
    code: best.sanitized.code,
  };
}

function computeGroupScore(items: readonly ResolvedSignal[], isDomGroup: boolean): number {
  let score = 0;
  let countedFixedHighZForNode = false;

  for (const item of items) {
    const { code, weight } = item.sanitized;
    if (
      isDomGroup &&
      (code === 'FIXED_HIGH_Z_NODE' || code === 'FIXED_HIGH_Z_SCAN')
    ) {
      if (countedFixedHighZForNode) {
        continue;
      }
      countedFixedHighZForNode = true;
    }
    score += weight;
  }

  return score;
}

function buildSummary(
  code: SignalCode,
  severity: Severity,
  score: number,
  group: SignalGroup,
): string {
  const uniqueCodes = Array.from(new Set(group.items.map((item) => item.sanitized.code)));
  const fpNames = Array.from(
    new Set(
      group.items
        .map((item) => item.fingerprintLabel)
        .filter((label): label is string => Boolean(label)),
    ),
  );

  const target = group.isDomGroup && group.nodeKey ? `node ${group.nodeKey}` : 'behaviour window';
  const fpSuffix = fpNames.length > 0 ? ` [${fpNames.join(', ')}]` : '';
  return `${code}${fpSuffix} (${uniqueCodes.join(' + ')}) on ${target}: score ${score}, ${severity}`;
}

/**
 * Pure scoring engine following CONTRACT.md Sections 8 and 9.
 * - Ignores client-supplied severity or weight.
 * - Groups signals by meta.nodeKey; signals without nodeKey form one 'behaviour' group.
 * - FIXED_HIGH_Z_NODE / FIXED_HIGH_Z_SCAN count at most once per DOM node.
 * - Raises a candidate when group score >= threshold.flagScore or on an active KNOWN_FINGERPRINT.
 * - Candidate severity is the highest signal class in the group (score alone never upgrades severity).
 */
export function scoreSignals(
  signals: readonly RawSignal[],
  fingerprints: readonly FingerprintConfig[],
  threshold: ThresholdConfig,
): FlagCandidate[] {
  if (!Array.isArray(signals) || signals.length === 0) {
    return [];
  }

  const fingerprintIndex = buildFingerprintIndex(fingerprints);
  const domGroups = new Map<string, SignalGroup>();
  const behaviourGroup: SignalGroup = {
    isDomGroup: false,
    nodeKey: null,
    items: [],
  };

  for (const raw of signals) {
    const resolved = resolveSignal(raw, fingerprintIndex);
    if (!resolved) {
      continue;
    }

    if (resolved.nodeKey) {
      let group = domGroups.get(resolved.nodeKey);
      if (!group) {
        group = { isDomGroup: true, nodeKey: resolved.nodeKey, items: [] };
        domGroups.set(resolved.nodeKey, group);
      }
      group.items.push(resolved);
    } else {
      behaviourGroup.items.push(resolved);
    }
  }

  const groups: SignalGroup[] = [...domGroups.values()];
  if (behaviourGroup.items.length > 0) {
    groups.push(behaviourGroup);
  }

  const candidates: FlagCandidate[] = [];

  for (const group of groups) {
    const score = computeGroupScore(group.items, group.isDomGroup);
    const hasKnownFingerprint = group.items.some((item) => item.isKnownFingerprint);

    if (!hasKnownFingerprint && score < threshold.flagScore) {
      continue;
    }

    const { severity, code } = pickHighestClassSignal(group.items);
    const signature = group.isDomGroup && group.nodeKey ? `node:${group.nodeKey}` : 'behaviour';

    candidates.push({
      code,
      severity,
      score,
      nodeKey: group.nodeKey,
      isDomGroup: group.isDomGroup,
      signature,
      evidence: {
        signals: group.items.map((item) => item.sanitized),
        signature,
        summary: buildSummary(code, severity, score, group),
      },
    });
  }

  return candidates;
}
