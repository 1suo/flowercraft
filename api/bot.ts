import crypto from 'node:crypto';
import { VercelRequest, VercelResponse } from '@vercel/node';
import { Bot, webhookCallback } from 'grammy';

function constantTimeEqual(expectedBuf: Buffer, providedBuf: Buffer) {
  if (expectedBuf.length !== providedBuf.length) return false;
  if (typeof crypto.timingSafeEqual === 'function') {
    return crypto.timingSafeEqual(expectedBuf, providedBuf);
  }
  let diff = 0;
  for (let i = 0; i < expectedBuf.length; i++) {
    diff |= expectedBuf[i] ^ providedBuf[i];
  }
  return diff === 0;
}

function verifyWebhookSecret(req: VercelRequest) {
  const expected = String(process.env.BOT_WEBHOOK_SECRET || '').trim();
  if (!expected && process.env.VERCEL_ENV !== 'production') return true;
  if (!expected) return false;
  const header = req.headers['x-telegram-bot-api-secret-token'];
  const provided = Array.isArray(header) ? String(header[0] || '') : String(header || '');
  return constantTimeEqual(Buffer.from(expected, 'utf8'), Buffer.from(provided, 'utf8'));
}

const token = process.env.BOT_TOKEN;
const bot = token ? new Bot(token) : null;

if (bot) {
  bot.command('start', async (ctx) => {
    const appUrl = process.env.APP_URL || 'https://edenica.vercel.app';
    await ctx.reply(
      'Welcome to the Hanging Gardens of Babylon. Cultivate procedural molecular flora across stepped aqueduct terraces, guide natural and royal selection, and preserve prized DNA on TON.',
      {
        reply_markup: {
          inline_keyboard: [[{ text: 'Enter Hanging Gardens', web_app: { url: appUrl } }]],
        },
      },
    );
  });

  bot.command('support', (ctx) =>
    ctx.reply(process.env.SUPPORT_TEXT || 'Hanging Gardens of Babylon support is available via the project channel.'),
  );
}

const webhook = bot ? webhookCallback(bot, 'next-js') : null;

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (!verifyWebhookSecret(req)) return res.status(401).json({ error: 'unauthorized' });
  if (!webhook) return res.status(503).json({ error: 'bot_unconfigured' });
  return webhook(req, res);
}
