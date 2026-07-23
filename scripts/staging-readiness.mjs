import assert from 'node:assert/strict';

const requestedUrl = process.argv[2] || process.env.STAGING_URL || process.env.APP_URL;
assert.ok(requestedUrl, 'Provide the staging origin as an argument or STAGING_URL');

const origin = new URL(requestedUrl);
assert.equal(origin.protocol, 'https:', 'Staging readiness must target an HTTPS origin');
origin.pathname = '/';
origin.search = '';
origin.hash = '';
const baseUrl = origin.toString().replace(/\/$/, '');

async function responseBody(path) {
  const response = await fetch(`${baseUrl}${path}`, {
    headers: { accept: path.endsWith('.png') ? 'image/*' : 'application/json, text/html' },
    signal: AbortSignal.timeout(30_000),
  });
  return { response, body: await response.text() };
}

const readinessResult = await responseBody('/api/readiness');
let readiness;
try {
  readiness = JSON.parse(readinessResult.body);
} catch {
  throw new Error(`Staging readiness returned non-JSON HTTP ${readinessResult.response.status}`);
}
const failedChecks = Object.entries(readiness?.checks || {})
  .filter(([, check]) => !check?.ready)
  .map(([name, check]) => `${name}:${check?.code || 'not_ready'}`);
assert.equal(
  readinessResult.response.ok && readiness?.ready,
  true,
  `Staging is not ready (${failedChecks.join(', ') || `HTTP ${readinessResult.response.status}`})`,
);
assert.equal(readiness.version, 1, 'Staging readiness contract version mismatch');
assert.equal(readiness.checks?.ton?.protocolVersion, 5, 'Staging DNA Store is not protocol v5');

const manifestResult = await responseBody('/api/tonconnect-manifest');
assert.equal(manifestResult.response.ok, true, `TonConnect manifest returned HTTP ${manifestResult.response.status}`);
const manifest = JSON.parse(manifestResult.body);
assert.equal(new URL(manifest.url).origin, origin.origin, 'TonConnect manifest URL does not match staging');
assert.equal(new URL(manifest.iconUrl).origin, origin.origin, 'TonConnect icon URL does not match staging');
assert.ok(String(manifest.name || '').trim(), 'TonConnect manifest name is missing');

const shellResult = await responseBody('/');
assert.equal(shellResult.response.ok, true, `Staging app shell returned HTTP ${shellResult.response.status}`);
assert.match(shellResult.body, /<div id="app"><\/div>/, 'Staging app shell is missing the Vue mount point');

const logoResult = await responseBody('/logo.png');
assert.equal(logoResult.response.ok, true, `Staging logo returned HTTP ${logoResult.response.status}`);
assert.match(logoResult.response.headers.get('content-type') || '', /^image\//, 'Staging logo is not an image');

console.log(JSON.stringify({
  origin: origin.origin,
  readiness,
  manifest: { url: manifest.url, name: manifest.name, iconUrl: manifest.iconUrl },
  appShell: 'ok',
  logo: 'ok',
}, null, 2));
console.log('staging readiness passed');
