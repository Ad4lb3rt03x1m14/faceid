import { existsSync } from 'node:fs';
import { spawn } from 'node:child_process';
import path from 'node:path';

// Sempre usa Edge: não depende do navegador padrão nem de comandos interpretados por shell.
export function openInEdge(url, { env = process.env, exists = existsSync, launch = spawn, warn = console.warn } = {}) {
  if (!/^http:\/\/127\.0\.0\.1:\d+\/?$/.test(url)) throw new Error('URL local inválida para o Edge.');
  const candidates = [env['ProgramFiles(x86)'], env.ProgramFiles, env.LOCALAPPDATA]
    .filter(Boolean).map(root => path.join(root, 'Microsoft', 'Edge', 'Application', 'msedge.exe'));
  const executable = candidates.find(candidate => exists(candidate)) || 'msedge.exe';
  try {
    const child = launch(executable, [url], { detached: true, stdio: 'ignore', windowsHide: false, shell: false });
    child.on('error', () => warn(`Não foi possível abrir o Microsoft Edge. Abra o Edge e acesse ${url}.`));
    child.unref();
    return executable;
  } catch {
    warn(`Não foi possível abrir o Microsoft Edge. Abra o Edge e acesse ${url}.`);
    return undefined;
  }
}
