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
  subscribePush: (subscription) => request('/api/push/subscribe', { method: 'POST', body: subscription }),
};
