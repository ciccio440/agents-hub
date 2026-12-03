import crypto from 'node:crypto';

// Se ACCESS_TOKEN manca in .env ne generiamo uno casuale (valido solo per questa sessione).
const generatedToken = crypto.randomBytes(16).toString('hex');

export const config = {
  port: Number(process.env.PORT || 8080),
  host: process.env.HOST || '0.0.0.0',
  accessToken: process.env.ACCESS_TOKEN || generatedToken,
  accessTokenGenerated: !process.env.ACCESS_TOKEN,
  projectsRoot: process.env.PROJECTS_ROOT || '',
  nim: {
    apiKey: process.env.NVIDIA_API_KEY || '',
    baseUrl: (process.env.NIM_BASE_URL || 'https://integrate.api.nvidia.com/v1').replace(/\/+$/, ''),
    defaultModel: process.env.NIM_MODEL || 'z-ai/glm-5.3-flash',
    reasoningEffort: process.env.NIM_REASONING_EFFORT || 'low',
    timeoutMs: Number(process.env.NIM_TIMEOUT_MS || 60000),
  },
  push: {
    publicKey: process.env.VAPID_PUBLIC_KEY || '',
    privateKey: process.env.VAPID_PRIVATE_KEY || '',
    subject: process.env.VAPID_SUBJECT || 'mailto:hub@example.com',
  },
  claude: {
    enabled: process.env.CLAUDE_CODE_ENABLED === 'true',
    bin: process.env.CLAUDE_CODE_BIN || 'claude',
  },
};

export const pushEnabled = Boolean(config.push.publicKey && config.push.privateKey);
