// @vitest-environment jsdom

import { afterEach, describe, expect, it, vi } from 'vitest';
import { api, setApiAccessToken } from './api';

afterEach(() => {
  setApiAccessToken(null);
  vi.restoreAllMocks();
});

describe('API authentication', () => {
  it('sends the current tab token without relying on shared cookies', async () => {
    setApiAccessToken('candidate-tab-token');
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      headers: { get: () => 'application/json' },
      json: async () => ({ success: true, data: { status: 'ENDED' } }),
    });
    vi.stubGlobal('fetch', fetchMock);

    await api.post('/sessions/session-id/end', { answers: [] });

    expect(fetchMock).toHaveBeenCalledWith(
      '/api/v1/sessions/session-id/end',
      expect.objectContaining({
        credentials: 'omit',
        headers: expect.objectContaining({
          Authorization: 'Bearer candidate-tab-token',
        }),
      }),
    );
  });
});
