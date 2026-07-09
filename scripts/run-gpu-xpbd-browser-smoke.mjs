import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { resolve } from 'node:path';

const BRAVE = process.env.BRAVE_BIN || '/opt/brave.com/brave/brave';
const PORT = Number(process.env.GPU_XPBD_SMOKE_PORT || 9222);
const PROFILE = mkdtempSync(`${tmpdir()}/flowercraft-gpu-xpbd-`);
const PAGE_URL = `file://${resolve('scripts/gpu-xpbd-browser-smoke.html')}`;

function delay(ms) {
  return new Promise((resolveDelay) => setTimeout(resolveDelay, ms));
}

async function json(url, options) {
  const response = await fetch(url, options);
  if (!response.ok) throw new Error(`${response.status} ${response.statusText} ${url}`);
  return response.json();
}

async function waitForEndpoint() {
  const deadline = Date.now() + 10000;
  while (Date.now() < deadline) {
    try {
      await json(`http://127.0.0.1:${PORT}/json/version`);
      return;
    } catch {
      await delay(100);
    }
  }
  throw new Error('Chrome DevTools endpoint did not start');
}

async function cdp(wsUrl, method, params = {}, id = 1) {
  const socket = new WebSocket(wsUrl);
  await new Promise((resolveOpen, rejectOpen) => {
    socket.addEventListener('open', resolveOpen, { once: true });
    socket.addEventListener('error', rejectOpen, { once: true });
  });
  const response = await new Promise((resolveMessage, rejectMessage) => {
    const timer = setTimeout(() => rejectMessage(new Error(`${method} timed out`)), 10000);
    socket.addEventListener('message', (event) => {
      const message = JSON.parse(event.data);
      if (message.id !== id) return;
      clearTimeout(timer);
      if (message.error) rejectMessage(new Error(JSON.stringify(message.error)));
      else resolveMessage(message.result);
    });
    socket.send(JSON.stringify({ id, method, params }));
  });
  socket.close();
  return response;
}

const brave = spawn(BRAVE, [
  '--headless=new',
  '--no-sandbox',
  '--disable-gpu-sandbox',
  '--disable-crash-reporter',
  '--disable-breakpad',
  `--user-data-dir=${PROFILE}`,
  '--allow-file-access-from-files',
  '--enable-unsafe-webgpu',
  '--enable-features=Vulkan,WebGPUDeveloperFeatures',
  `--remote-debugging-port=${PORT}`,
  PAGE_URL,
], { stdio: ['ignore', 'pipe', 'pipe'] });

let stderr = '';
brave.stderr.on('data', (chunk) => { stderr += chunk.toString(); });

try {
  await waitForEndpoint();
  const pages = await json(`http://127.0.0.1:${PORT}/json`);
  const page = pages.find((item) => item.url === PAGE_URL) || pages[0];
  if (!page?.webSocketDebuggerUrl) throw new Error('No debuggable page found');

  const deadline = Date.now() + 20000;
  let text = '';
  while (Date.now() < deadline) {
    const result = await cdp(page.webSocketDebuggerUrl, 'Runtime.evaluate', {
      expression: 'document.getElementById("result")?.textContent || ""',
      returnByValue: true,
    });
    text = result.result?.value || '';
    if (text.startsWith('GPU_XPBD_PASS')) {
      console.log(text);
      process.exitCode = 0;
      break;
    }
    if (text.startsWith('GPU_XPBD_FAIL')) {
      throw new Error(text);
    }
    await delay(250);
  }
  if (!text.startsWith('GPU_XPBD_PASS')) throw new Error(`GPU smoke timed out with DOM marker: ${text || '<empty>'}`);
} catch (error) {
  console.error(error?.stack || error?.message || String(error));
  if (stderr.trim()) console.error(stderr.trim());
  process.exitCode = 1;
} finally {
  brave.kill('SIGTERM');
  await delay(250);
  rmSync(PROFILE, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
}
