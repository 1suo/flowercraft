import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { resolve } from 'node:path';

const DEFAULT_BRAVE = '/opt/brave.com/brave/brave';

function delay(ms) {
  return new Promise((resolveDelay) => setTimeout(resolveDelay, ms));
}

async function json(url, options) {
  const response = await fetch(url, options);
  if (!response.ok) throw new Error(`${response.status} ${response.statusText} ${url}`);
  return response.json();
}

async function waitForEndpoint(port) {
  const deadline = Date.now() + 10_000;
  while (Date.now() < deadline) {
    try {
      await json(`http://127.0.0.1:${port}/json/version`);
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
    const timer = setTimeout(() => rejectMessage(new Error(`${method} timed out`)), 10_000);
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

async function openCdpSession(wsUrl) {
  const socket = new WebSocket(wsUrl);
  await new Promise((resolveOpen, rejectOpen) => {
    socket.addEventListener('open', resolveOpen, { once: true });
    socket.addEventListener('error', rejectOpen, { once: true });
  });
  let nextId = 1;
  const pending = new Map();
  socket.addEventListener('message', (event) => {
    const message = JSON.parse(event.data);
    const request = pending.get(message.id);
    if (!request) return;
    pending.delete(message.id);
    clearTimeout(request.timer);
    if (message.error) request.reject(new Error(JSON.stringify(message.error)));
    else request.resolve(message.result);
  });
  return {
    call(method, params = {}) {
      const id = nextId++;
      return new Promise((resolveCall, rejectCall) => {
        const timer = setTimeout(() => {
          pending.delete(id);
          rejectCall(new Error(`${method} timed out`));
        }, 10_000);
        pending.set(id, { resolve: resolveCall, reject: rejectCall, timer });
        socket.send(JSON.stringify({ id, method, params }));
      });
    },
    close() {
      socket.close();
    },
  };
}

export async function runBrowserSmoke({
  page,
  marker,
  port,
  timeoutMs = 20_000,
  browserArgs = [],
  viewport = null,
}) {
  const braveBin = process.env.BRAVE_BIN || DEFAULT_BRAVE;
  const profile = mkdtempSync(`${tmpdir()}/edenica-browser-smoke-`);
  const pageUrl = `file://${resolve(page)}`;
  const brave = spawn(braveBin, [
    '--headless=new',
    '--no-sandbox',
    '--disable-gpu-sandbox',
    '--disable-crash-reporter',
    '--disable-breakpad',
    `--user-data-dir=${profile}`,
    '--allow-file-access-from-files',
    `--remote-debugging-port=${port}`,
    ...browserArgs,
    viewport ? 'about:blank' : pageUrl,
  ], { stdio: ['ignore', 'pipe', 'pipe'] });

  let stderr = '';
  let emulationSession = null;
  brave.stderr.on('data', (chunk) => {
    stderr += chunk.toString();
  });

  try {
    await waitForEndpoint(port);
    const pages = await json(`http://127.0.0.1:${port}/json`);
    const target = pages.find((item) => item.url === pageUrl) || pages[0];
    if (!target?.webSocketDebuggerUrl) throw new Error('No debuggable page found');
    if (viewport) {
      emulationSession = await openCdpSession(target.webSocketDebuggerUrl);
      await emulationSession.call('Emulation.setDeviceMetricsOverride', {
        width: viewport.width,
        height: viewport.height,
        deviceScaleFactor: viewport.deviceScaleFactor || 1,
        mobile: viewport.mobile !== false,
      });
      await emulationSession.call('Page.navigate', { url: pageUrl });
    }

    const deadline = Date.now() + timeoutMs;
    let text = '';
    while (Date.now() < deadline) {
      const result = await cdp(target.webSocketDebuggerUrl, 'Runtime.evaluate', {
        expression: 'document.getElementById("result")?.textContent || ""',
        returnByValue: true,
      });
      text = result.result?.value || '';
      if (text.startsWith(`${marker}_PASS`)) return text;
      if (text.startsWith(`${marker}_FAIL`)) throw new Error(text);
      await delay(250);
    }
    throw new Error(`${marker} smoke timed out with DOM marker: ${text || '<empty>'}`);
  } catch (error) {
    const details = stderr.trim();
    throw new Error(`${error?.stack || error?.message || String(error)}${details ? `\n${details}` : ''}`);
  } finally {
    emulationSession?.close();
    brave.kill('SIGTERM');
    await delay(250);
    rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  }
}
