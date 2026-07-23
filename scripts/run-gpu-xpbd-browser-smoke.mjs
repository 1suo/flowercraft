import { runBrowserSmoke } from './browser-smoke-runner.mjs';

try {
  const output = await runBrowserSmoke({
    page: 'scripts/gpu-xpbd-browser-smoke.html',
    marker: 'GPU_XPBD',
    port: Number(process.env.GPU_XPBD_SMOKE_PORT || 9222),
    timeoutMs: 20_000,
    browserArgs: [
      '--enable-unsafe-webgpu',
      '--enable-features=Vulkan,WebGPUDeveloperFeatures',
    ],
  });
  console.log(output);
} catch (error) {
  console.error(error?.stack || error?.message || String(error));
  process.exitCode = 1;
}
