/**
 * Headless smoke test for the packaged build over file://.
 * Launches Edge/Chrome (Chromium), loads dist/index.html and reports
 * console errors, uncaught exceptions and the boot status text.
 *
 * Usage: node scripts/smoke.mjs [file|http] [path-or-url]
 */
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, rmSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const candidates = [
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
];
const browser = candidates.find((p) => existsSync(p));
if (!browser) {
  console.error('No Chromium browser found');
  process.exit(2);
}

const mode = process.argv[2] ?? 'file';
const target =
  process.argv[3] ??
  (mode === 'file'
    ? pathToFileURL(resolve('dist/index.html')).href
    : 'http://127.0.0.1:4173/');

const port = 9333;
const profile = resolve('../.edge-smoke-profile');
rmSync(profile, { recursive: true, force: true });
mkdirSync(profile, { recursive: true });

const child = spawn(
  browser,
  [
    '--headless=new',
    '--disable-gpu',
    '--no-sandbox',
    '--no-first-run',
    '--disable-extensions',
    '--allow-file-access-from-files',
    '--autoplay-policy=no-user-gesture-required',
    `--remote-debugging-port=${port}`,
    `--user-data-dir=${profile}`,
    'about:blank',
  ],
  { stdio: 'ignore' },
);

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function getJson(path) {
  const res = await fetch(`http://127.0.0.1:${port}${path}`);
  return res.json();
}

let version;
for (let i = 0; i < 50; i++) {
  try {
    version = await getJson('/json/version');
    if (version?.webSocketDebuggerUrl) break;
  } catch {
    /* not ready */
  }
  await sleep(200);
}
if (!version?.webSocketDebuggerUrl) {
  console.error('Browser did not start');
  child.kill();
  process.exit(2);
}

const browserWs = new WebSocket(version.webSocketDebuggerUrl);
await new Promise((res, rej) => {
  browserWs.onopen = res;
  browserWs.onerror = rej;
});

let nextId = 1;
const pending = new Map();
function send(method, params = {}, sessionId) {
  const id = nextId++;
  const msg = { id, method, params };
  if (sessionId) msg.sessionId = sessionId;
  browserWs.send(JSON.stringify(msg));
  return new Promise((resolve, reject) => {
    pending.set(id, { resolve, reject });
  });
}

const events = [];
browserWs.onmessage = (event) => {
  const data = JSON.parse(event.data);
  if (data.id && pending.has(data.id)) {
    const { resolve, reject } = pending.get(data.id);
    pending.delete(data.id);
    if (data.error) reject(new Error(JSON.stringify(data.error)));
    else resolve(data.result);
  } else if (data.method) {
    events.push(data);
  }
};

const { targetId } = await send('Target.createTarget', { url: 'about:blank' });
const { sessionId } = await send('Target.attachToTarget', { targetId, flatten: true });

await send('Runtime.enable', {}, sessionId);
await send('Log.enable', {}, sessionId);
await send('Page.enable', {}, sessionId);
await send('Page.navigate', { url: target }, sessionId);

await sleep(9000);

const state = await send(
  'Runtime.evaluate',
  {
    expression: `(() => ({
      sub: document.getElementById('boot-sub')?.textContent ?? null,
      err: document.getElementById('boot-error')?.textContent ?? null,
      errVisible: document.getElementById('boot-error')?.style.display ?? null,
      app: !!document.getElementById('app'),
      title: document.title,
      body: document.body.innerText.slice(0, 500)
    }))()`,
    returnByValue: true,
  },
  sessionId,
);

const problems = [];
for (const ev of events) {
  if (ev.method === 'Runtime.exceptionThrown') {
    const d = ev.params.exceptionDetails;
    problems.push(`EXCEPTION: ${d.text} ${d.exception?.description ?? ''}`);
  }
  if (ev.method === 'Log.entryAdded' && ev.params.entry.level === 'error') {
    problems.push(`LOG: ${ev.params.entry.text}`);
  }
  if (ev.method === 'Runtime.consoleAPICalled' && ev.params.type === 'error') {
    problems.push(
      `CONSOLE: ${ev.params.args.map((a) => a.value ?? a.description ?? '').join(' ')}`,
    );
  }
}

console.log('TARGET:', target);
console.log('STATE:', JSON.stringify(state.result.value, null, 2));
console.log('PROBLEMS:', problems.length);
for (const p of problems) console.log(' -', p);

await send('Target.closeTarget', { targetId });
browserWs.close();
child.kill();
setTimeout(() => process.exit(problems.length ? 1 : 0), 300);
