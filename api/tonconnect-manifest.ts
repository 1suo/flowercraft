import { VercelRequest, VercelResponse } from '@vercel/node';
import { requireMethod, sendError } from './_utils/http.js';
import { currentRuntimeReadiness } from './_utils/readiness.js';

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (req.query.readiness === '1') {
    try {
      requireMethod(req, 'GET');
      const report = await currentRuntimeReadiness();
      return res.status(report.ready ? 200 : 503).json(report);
    } catch (error) {
      return sendError(res, error);
    }
  }

  const appUrl = String(process.env.APP_URL || 'https://edenica.vercel.app').replace(/\/$/, '');
  return res.status(200).json({
    url: appUrl,
    name: process.env.APP_NAME || 'EDENICA',
    iconUrl: `${appUrl}/logo.png`,
  });
}
