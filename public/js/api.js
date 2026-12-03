async function request(path, { method = 'GET', body } = {}) {
  const response = await fetch(path, {
    method,
    credentials: 'same-origin',
    headers: body ? { 'content-type': 'application/json' } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  });
  let payload = null;
  try {
    payload = await response.json();
  } catch {
    payload = null;
  }
  if (!response.ok) {
    const error = new Error(payload?.message || `HTTP ${response.status}`);
    error.status = response.status;
    error.payload = payload;
    throw error;
  }
  return payload;
}

export const api = {
  state: () => request('/api/state'),
  login: (token) => request('/api/login', { method: 'POST', body: { token } }),
  logout: () => request('/api/logout', { method: 'POST' }),
  createAgent: (agent) => request('/api/agents', { method: 'POST', body: agent }),
  deleteAgent: (id) => request(`/api/agents/${encodeURIComponent(id)}`, { method: 'DELETE' }),
  models: ({ refresh } = {}) => request(`/api/models${refresh ? '?refresh=1' : ''}`),
  history: (agentId) => request(`/api/history?agent=${encodeURIComponent(agentId)}`),
  errors: () => request('/api/errors'),
  fs: (path) => request(`/api/fs${path ? `?path=${encodeURIComponent(path)}` : ''}`),
  setProject: (id, project) => request(`/api/agents/${encodeURIComponent(id)}`, { method: 'PATCH', body: { project } }),
  setJob: (id, job) => request(`/api/agents/${encodeURIComponent(id)}`, { method: 'PATCH', body: { job } }),
  /** PCM Int16 16 kHz -> { text }. */
  stt: async (pcm) => {
    const response = await fetch('/api/stt', { method: 'POST', credentials: 'same-origin', body: pcm });
    const payload = await response.json().catch(() => null);
    if (!response.ok) throw Object.assign(new Error(payload?.message || `HTTP ${response.status}`), { status: response.status, kind: payload?.kind });
    return payload;
  },
  voiceLog: (message) => request('/api/voice-log', { method: 'POST', body: { message } }),
  subscribePush: (subscription) => request('/api/push/subscribe', { method: 'POST', body: subscription }),
};
