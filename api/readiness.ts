import { VercelRequest, VercelResponse } from '@vercel/node';
import { requireMethod, sendError } from './_utils/http.js';
import { collectRuntimeReadiness } from './_utils/readiness.js';

const CACHE_MS = 30_000;
let cached: { expiresAt: number; report: Awaited<ReturnType<typeof collectRuntimeReadiness>> } | null = null;
let pending: Promise<Awaited<ReturnType<typeof collectRuntimeReadiness>>> | null = null;

async function currentReadiness() {
  const now = Date.now();
  if (cached && cached.expiresAt > now) return cached.report;
  if (!pending) {
    pending = collectRuntimeReadiness()
      .then((report) => {
        cached = { expiresAt: Date.now() + CACHE_MS, report };
        return report;
      })
      .finally(() => {
        pending = null;
      });
  }
  return pending;
}

export default async function handler(req: VercelRequest, res: VercelResponse) {
  try {
    requireMethod(req, 'GET');
    const report = await currentReadiness();
    return res.status(report.ready ? 200 : 503).json(report);
  } catch (error) {
    return sendError(res, error);
  }
}
