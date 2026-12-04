import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Plus } from 'lucide-react';
import { Layout } from '../../components/Layout';
import { SeverityBadge } from '../../components/StatusBadge';
import { api, ApiError } from '../../lib/api';
import type { Fingerprint, FlagSeverity, ThresholdConfig } from '../../types';

export default function FingerprintsPage() {
  const queryClient = useQueryClient();
  const [showAdd, setShowAdd] = useState(false);
  const [name, setName] = useState('');
  const [tool, setTool] = useState('');
  const [matcherType, setMatcherType] = useState<'SELECTOR' | 'IFRAME_SRC' | 'GLOBAL_VAR'>('SELECTOR');
  const [matcher, setMatcher] = useState('');
  const [weight, setWeight] = useState(10);
  const [severity, setSeverity] = useState<FlagSeverity>('HIGH');
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState('');
  const [savingSensitivity, setSavingSensitivity] = useState<string | null>(null);

  const { data, isLoading } = useQuery({
    queryKey: ['admin-fingerprints'],
    queryFn: () => api.get<{ fingerprints: Fingerprint[]; thresholds: ThresholdConfig[] }>('/admin/fingerprints'),
  });

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting || !name.trim() || !tool.trim() || !matcher.trim()) return;
    setFormError('');
    setSubmitting(true);
    try {
      await api.post('/admin/fingerprints', {
        name: name.trim(),
        tool: tool.trim(),
        matcherType,
        matcher: matcher.trim(),
        weight: Number(weight),
        severity,
      });
      setName('');
      setTool('');
      setMatcher('');
      setShowAdd(false);
      await queryClient.invalidateQueries({ queryKey: ['admin-fingerprints'] });
    } catch (err) {
      setFormError(err instanceof ApiError ? err.message : 'Failed to add fingerprint');
    } finally {
      setSubmitting(false);
    }
  };

  const toggleActive = async (fp: Fingerprint) => {
    setFormError('');
    try {
      await api.patch(`/admin/fingerprints/${fp._id}`, { isActive: !fp.isActive });
      await queryClient.invalidateQueries({ queryKey: ['admin-fingerprints'] });
    } catch (err) {
      setFormError(err instanceof ApiError ? err.message : 'Failed to update fingerprint');
    }
  };

  const saveThreshold = async (threshold: ThresholdConfig, form: HTMLFormElement) => {
    const formData = new FormData(form);
    const payload = {
      windowMs: Number(formData.get('windowMs')),
      flagScore: Number(formData.get('flagScore')),
      debounceMs: Number(formData.get('debounceMs')),
    };
    setFormError('');
    setSavingSensitivity(threshold.sensitivity);
    try {
      await api.patch(`/admin/thresholds/${threshold.sensitivity}`, payload);
      await queryClient.invalidateQueries({ queryKey: ['admin-fingerprints'] });
    } catch (err) {
      setFormError(err instanceof ApiError ? err.message : 'Failed to update thresholds');
    } finally {
      setSavingSensitivity(null);
    }
  };

  return (
    <Layout>
      <div className="space-y-6">
        <div className="flex items-center justify-between gap-4">
          <h1 className="text-lg font-semibold text-[#E2E8F0]">Fingerprints</h1>
          <button
            type="button"
            onClick={() => setShowAdd((v) => !v)}
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-md bg-[#6366F1] text-white text-xs font-medium hover:bg-[#5558E3]"
          >
            <Plus className="w-3.5 h-3.5" />
            Add fingerprint
          </button>
        </div>

        {formError && <p role="alert" className="text-xs text-[#EF4444]">{formError}</p>}

        {showAdd && (
          <form
            onSubmit={(e) => void handleAdd(e)}
            className="bg-[#161F33] border border-[#273249] rounded-lg p-4 grid grid-cols-1 sm:grid-cols-6 gap-3 items-end"
          >
            <div>
              <label htmlFor="fp-name" className="block text-[11px] text-[#94A3B8] mb-1">
                Tool
              </label>
              <input
                id="fp-name"
                value={name}
                onChange={(e) => {
                  setName(e.target.value);
                  setTool(e.target.value);
                }}
                placeholder="Demo AI"
                className="w-full bg-[#0B1120] border border-[#273249] rounded px-2.5 py-1.5 text-xs text-[#E2E8F0]"
              />
            </div>
            <div>
              <label htmlFor="fp-type" className="block text-[11px] text-[#94A3B8] mb-1">
                Matcher type
              </label>
              <select
                id="fp-type"
                value={matcherType}
                onChange={(e) => setMatcherType(e.target.value as typeof matcherType)}
                className="w-full bg-[#0B1120] border border-[#273249] rounded px-2.5 py-1.5 text-xs text-[#E2E8F0]"
              >
                <option value="SELECTOR">SELECTOR</option>
                <option value="IFRAME_SRC">IFRAME_SRC</option>
                <option value="GLOBAL_VAR">GLOBAL_VAR</option>
              </select>
            </div>
            <div className="sm:col-span-2">
              <label htmlFor="fp-matcher" className="block text-[11px] text-[#94A3B8] mb-1">
                Matcher
              </label>
              <input
                id="fp-matcher"
                value={matcher}
                onChange={(e) => setMatcher(e.target.value)}
                placeholder="#demo-ai-overlay"
                className="w-full bg-[#0B1120] border border-[#273249] rounded px-2.5 py-1.5 text-xs text-[#E2E8F0]"
              />
            </div>
            <div className="flex gap-2">
              <div className="w-16">
                <label htmlFor="fp-weight" className="block text-[11px] text-[#94A3B8] mb-1">
                  Weight
                </label>
                <input
                  id="fp-weight"
                  type="number"
                  min={1}
                  max={20}
                  value={weight}
                  onChange={(e) => setWeight(Number(e.target.value))}
                  className="w-full bg-[#0B1120] border border-[#273249] rounded px-2 py-1.5 text-xs text-[#E2E8F0]"
                />
              </div>
              <div className="flex-1">
                <label htmlFor="fp-sev" className="block text-[11px] text-[#94A3B8] mb-1">
                  Severity
                </label>
                <select
                  id="fp-sev"
                  value={severity}
                  onChange={(e) => setSeverity(e.target.value as FlagSeverity)}
                  className="w-full bg-[#0B1120] border border-[#273249] rounded px-2 py-1.5 text-xs text-[#E2E8F0]"
                >
                  <option value="LOW">LOW</option>
                  <option value="MED">MED</option>
                  <option value="HIGH">HIGH</option>
                </select>
              </div>
            </div>
            <button
              type="submit"
              disabled={submitting}
              className="px-3 py-1.5 rounded bg-[#6366F1] text-white text-xs font-medium"
            >
              Save
            </button>
          </form>
        )}

        {isLoading ? (
          <div className="h-40 rounded-lg bg-[#161F33] border border-[#273249] animate-pulse" />
        ) : (
          <div className="bg-[#161F33] border border-[#273249] rounded-lg overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-[#273249] text-[#94A3B8]">
                <tr>
                  <th className="px-4 py-3 font-medium">Tool</th>
                  <th className="px-4 py-3 font-medium">Matcher type</th>
                  <th className="px-4 py-3 font-medium">Matcher</th>
                  <th className="px-4 py-3 font-medium">Weight</th>
                  <th className="px-4 py-3 font-medium">Severity</th>
                  <th className="px-4 py-3 font-medium">Active</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#273249]">
                {(data?.fingerprints || []).map((fp) => (
                  <tr key={fp._id}>
                    <td className="px-4 py-3 font-medium text-[#E2E8F0]">{fp.name}</td>
                    <td className="px-4 py-3 font-mono text-[#CBD5E1]">{fp.matcherType}</td>
                    <td className="px-4 py-3 font-mono text-[#CBD5E1]">{fp.matcher}</td>
                    <td className="px-4 py-3 font-mono text-[#E2E8F0]">{fp.weight}</td>
                    <td className="px-4 py-3">
                      <SeverityBadge severity={fp.severity} />
                    </td>
                    <td className="px-4 py-3">
                      <button
                        type="button"
                        onClick={() => void toggleActive(fp)}
                        className="text-xs font-mono text-[#E2E8F0]"
                      >
                        {fp.isActive ? 'On' : 'Off'}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        <div className="space-y-3">
          <h2 className="text-sm font-semibold text-[#E2E8F0]">Thresholds</h2>
          <div className="bg-[#161F33] border border-[#273249] rounded-lg overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-[#273249] text-[#94A3B8]">
                <tr>
                  <th className="px-4 py-3 font-medium">Sensitivity</th>
                  <th className="px-4 py-3 font-medium">Window (ms)</th>
                  <th className="px-4 py-3 font-medium">Flag score</th>
                  <th className="px-4 py-3 font-medium">Debounce (ms)</th>
                  <th className="px-4 py-3 font-medium">Update</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#273249]">
                {(data?.thresholds || []).map((th) => (
                  <tr key={th.sensitivity}>
                    <td className="px-4 py-3 font-mono text-[#E2E8F0]">{th.sensitivity}</td>
                    <td colSpan={4} className="px-4 py-3">
                      <form onSubmit={(event) => {
                        event.preventDefault();
                        void saveThreshold(th, event.currentTarget);
                      }} className="flex flex-wrap items-center gap-2">
                        <label className="text-[10px] text-[#94A3B8]">Window
                          <input name="windowMs" type="number" min="1000" max="120000" defaultValue={th.windowMs} className="ml-1 w-24 bg-[#0B1120] border border-[#273249] rounded px-2 py-1 text-xs text-[#E2E8F0]" />
                        </label>
                        <label className="text-[10px] text-[#94A3B8]">Score
                          <input name="flagScore" type="number" min="1" max="100" defaultValue={th.flagScore} className="ml-1 w-16 bg-[#0B1120] border border-[#273249] rounded px-2 py-1 text-xs text-[#E2E8F0]" />
                        </label>
                        <label className="text-[10px] text-[#94A3B8]">Debounce
                          <input name="debounceMs" type="number" min="0" max="600000" defaultValue={th.debounceMs} className="ml-1 w-24 bg-[#0B1120] border border-[#273249] rounded px-2 py-1 text-xs text-[#E2E8F0]" />
                        </label>
                        <button type="submit" disabled={savingSensitivity === th.sensitivity} className="px-2.5 py-1 rounded bg-[#1E293B] border border-[#334155] text-xs text-[#E2E8F0] disabled:opacity-50">
                          {savingSensitivity === th.sensitivity ? 'Saving...' : 'Save'}
                        </button>
                      </form>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </Layout>
  );
}
