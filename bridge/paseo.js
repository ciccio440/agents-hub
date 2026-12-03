// CLI di Paseo e Claude Code lanciate senza shell: gli argomenti (anche il
// testo dell'utente) passano come array, mai interpretati come comandi.
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';

// Su Windows `paseo` e' uno shim .cmd che spawn senza shell non puo' avviare:
// si lancia direttamente lo script Node del pacchetto.
function paseoCommand() {
  const explicit = process.env.PASEO_BIN;
  const npmScript = process.env.APPDATA && path.join(process.env.APPDATA, 'npm', 'node_modules', '@getpaseo', 'cli', 'bin', 'paseo');
  const script = explicit || (process.platform === 'win32' && npmScript && fs.existsSync(npmScript) ? npmScript : '');
  if (script && !/\.(exe|cmd)$/i.test(script)) return [process.execPath, ['--disable-warning=DEP0040', script]];
  return [script || 'paseo', []];
}

export function spawnCli(bin, args, prefix = []) {
  return spawn(bin, [...prefix, ...args], { stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
}

export function spawnPaseo(args) {
  const [bin, prefix] = paseoCommand();
  return spawnCli(bin, args, prefix);
}

/** Esegue e raccoglie l'output; non lancia mai: errori di avvio -> code -1. */
export function collect(child, { timeoutMs = 60000 } = {}) {
  return new Promise((resolve) => {
    let stdout = '';
    let stderr = '';
    const timer = setTimeout(() => child.kill(), timeoutMs);
    child.stdout.on('data', (chunk) => (stdout += chunk));
    child.stderr.on('data', (chunk) => (stderr += chunk));
    child.on('error', (error) => {
      clearTimeout(timer);
      resolve({ code: -1, stdout, stderr: stderr || error.message });
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      resolve({ code: code ?? -1, stdout, stderr });
    });
  });
}

export const paseo = (args, options) => collect(spawnPaseo(args), options);
