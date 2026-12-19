import crypto from 'node:crypto';
import { VercelRequest, VercelResponse } from '@vercel/node';
import { Bot, webhookCallback } from 'grammy';
import { getStonePack } from '../src/contracts/stonePacks.js';
import { formatReferralCode, parseReferralCode } from '../src/contracts/userState.js';
import { db } from './_utils/database.js';
import { bumpUserRevision, rollUserRecord } from './_utils/users.js';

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
    const baseUrl = String(process.env.APP_URL || 'https://edenica.vercel.app').replace(/\/$/, '');
    const inviterId = parseReferralCode(ctx.match);
    const senderId = String(ctx.from?.id || '');
    const refCode = inviterId && inviterId !== senderId ? formatReferralCode(inviterId) : null;
    const appUrl = refCode ? `${baseUrl}?startapp=${encodeURIComponent(refCode)}` : baseUrl;
    const welcome = refCode
      ? 'Welcome to Edenica! Your invitation is ready — enter to claim +25 Stone and begin your sunlit Hanging Garden.'
      : 'Welcome to Edenica. Build sunlit Hanging Gardens with modular aqueducts and waterfall sluices, cultivate procedural molecular flora, breed evolved lineages, and preserve prized DNA on TON.';
    await ctx.reply(
      welcome,
      {
        reply_markup: {
          inline_keyboard: [[{ text: 'Enter Edenica', web_app: { url: appUrl } }]],
        },
      },
    );
  });

  bot.command('support', (ctx) =>
    ctx.reply(process.env.SUPPORT_TEXT || 'Edenica support is available via the project channel.'),
  );

  // Telegram Stars (XTR) pre-checkout validation for Stone packs.
  bot.on('pre_checkout_query', async (ctx) => {
    try {
      const payload = JSON.parse(ctx.preCheckoutQuery.invoice_payload || '{}');
      const pack = getStonePack(payload.packId);
      const valid = Boolean(
        pack
        && ctx.preCheckoutQuery.currency === 'XTR'
        && ctx.preCheckoutQuery.total_amount === pack.stars
        && String(payload.userId) === String(ctx.from?.id),
      );
      await ctx.answerPreCheckoutQuery(valid, valid ? undefined : 'Invalid Stone pack order.');
    } catch {
      await ctx.answerPreCheckoutQuery(false, 'Unable to verify order.');
    }
  });

  // Idempotent server-side crediting of purchased Stone onto users/{id}.purchasedStone.
  bot.on('message:successful_payment', async (ctx) => {
    const payment = ctx.message?.successful_payment;
    if (!payment || payment.currency !== 'XTR') return;
    let payload: any;
    try {
      payload = JSON.parse(payment.invoice_payload || '{}');
    } catch {
      return;
    }
    const pack = getStonePack(payload.packId);
    const userId = String(ctx.from?.id || '');
    if (!pack || !userId || String(payload.userId) !== userId || payment.total_amount !== pack.stars) return;

    const now = Date.now();
    const userRef = db.collection('users').doc(userId);
    const payRef = userRef.collection('payments').doc(payment.telegram_payment_charge_id);

    await db.runTransaction(async (tx) => {
      const userDoc = await tx.get(userRef);
      tx.create(payRef, {
        packId: pack.id,
        stone: pack.stone,
        stars: pack.stars,
        currency: payment.currency,
        chargeId: payment.telegram_payment_charge_id,
        createdAt: now,
      });
      if (userDoc.exists) {
        const user = rollUserRecord(userDoc.data() || {}, now);
        user.purchasedStone += pack.stone;
        bumpUserRevision(user, now);
        tx.set(userRef, user);
      }
    }).catch(() => {
      // Duplicate chargeId fails tx.create cleanly (idempotent replay).
    });
  });
}

const webhook = bot ? webhookCallback(bot, 'next-js') : null;

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (!verifyWebhookSecret(req)) return res.status(401).json({ error: 'unauthorized' });
  if (!webhook) return res.status(503).json({ error: 'bot_unconfigured' });
  return webhook(req, res);
}
