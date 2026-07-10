import { VercelRequest, VercelResponse } from '@vercel/node';

export default function handler(_req: VercelRequest, res: VercelResponse) {
  const appUrl = String(process.env.APP_URL || 'https://flowercraft.vercel.app').replace(/\/$/, '');
  return res.status(200).json({
    url: appUrl,
    name: process.env.APP_NAME || 'FLOWERCRAFT',
    iconUrl: `${appUrl}/logo.png`,
  });
}
