// Thin client for the Sign-Speak API. Docs: https://docs.sign-speak.com
import { randomUUID } from 'node:crypto';

export class ApiError extends Error {
  constructor(status, code, message) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

export function client({ key, base = 'https://api.sign-speak.com/v1', fetchImpl = fetch }) {
  async function call(method, path, body, headers = {}) {
    const res = await fetchImpl(base + path, {
      method,
      headers: {
        Authorization: `Bearer ${key}`,
        ...(body ? { 'Content-Type': 'application/json' } : {}),
        ...headers,
      },
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(body?.input?.data?.length > 20e6 ? 600_000 : 60_000),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new ApiError(res.status, data.error?.code ?? 'unknown', data.error?.message ?? `HTTP ${res.status}`);
    }
    return data;
  }

  return {
    // https://docs.sign-speak.com/api-reference/sign/translate-a-sign-language-video-to-text
    translate: (input, { model = 'iris.5.glance', hint } = {}) =>
      call('POST', '/sign/translations', { model, input, ...(hint ? { hint } : {}) }, { 'Idempotency-Key': randomUUID() }),
    translation: (id) => call('GET', `/sign/translations/${encodeURIComponent(id)}`),
    // https://docs.sign-speak.com/api-reference/feedback/rate-or-correct-a-segment
    feedback: (segmentId, rating, correction) =>
      call('POST', '/feedback', { segment_id: segmentId, rating, ...(correction ? { correction } : {}) }),
    models: () => call('GET', '/models'),
    usage: () => call('GET', '/usage'),
  };
}
