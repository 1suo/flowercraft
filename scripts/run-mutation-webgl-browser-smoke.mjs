import { runBrowserSmoke } from './browser-smoke-runner.mjs';

try {
  const output = await runBrowserSmoke({
    page: 'scripts/mutation-webgl-browser-smoke.html',
    marker: 'MUTATION_WEBGL',
    port: Number(process.env.MUTATION_WEBGL_SMOKE_PORT || 9223),
    timeoutMs: 20_000,
    viewport: { width: 390, height: 844, deviceScaleFactor: 2, mobile: true },
    browserArgs: [
      '--enable-webgl',
      '--ignore-gpu-blocklist',
      '--use-gl=angle',
      '--use-angle=swiftshader',
    ],
  });
  console.log(output);
} catch (error) {
  console.error(error?.stack || error?.message || String(error));
  process.exitCode = 1;
}
