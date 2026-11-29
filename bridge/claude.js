import { spawn } from 'node:child_process';
import { config } from './config.js';
import { BridgeError, ERROR_KINDS, ERROR_MESSAGES } from './nim.js';

/**
 * Agente "pesante": Claude Code headless sul PC (claude -p).
 * Segnaposto isolato: disattivato di default (CLAUDE_CODE_ENABLED=false).
 */
export async function runClaudeCode(prompt, { timeoutMs = 120000 } = {}) {
  if (!config.claude.enabled) {
    throw new BridgeError(ERROR_KINDS.CLAUDE, 'Claude Code headless è disattivato (CLAUDE_CODE_ENABLED=false).');
  }
  return new Promise((resolve, reject) => {
    const child = spawn(config.claude.bin, ['-p', prompt], { stdio: ['ignore', 'pipe', 'pipe'] });
    let stdout = '';
    let stderr = '';
    const timer = setTimeout(() => {
      child.kill();
      reject(new BridgeError(ERROR_KINDS.CLAUDE, 'Claude Code headless ha superato il tempo limite.', { retryable: true }));
    }, timeoutMs);

    child.stdout.on('data', (chunk) => {
      stdout += chunk.toString();
    });
    child.stderr.on('data', (chunk) => {
      stderr += chunk.toString();
    });
    child.on('error', (error) => {
      clearTimeout(timer);
      reject(new BridgeError(ERROR_KINDS.CLAUDE, `${ERROR_MESSAGES.claude} (${error.message})`));
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      if (code !== 0) {
        reject(new BridgeError(ERROR_KINDS.CLAUDE, `${ERROR_MESSAGES.claude} (exit ${code})`));
        return;
      }
      resolve(stdout.trim());
    });
  });
}
