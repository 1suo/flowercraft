import crypto from 'node:crypto';
import { VercelRequest, VercelResponse } from '@vercel/node';
import { Bot, webhookCallback } from 'grammy';
import { db } from './_utils/database.js';
import { ECONOMY, PRODUCTS } from './_utils/economy.js';
import { bumpUserRevision, notificationWrite, rollUserRecord } from './_utils/users.js';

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
  const expectedBuf = Buffer.from(expected, 'utf8');
  const providedBuf = Buffer.from(provided, 'utf8');
  return constantTimeEqual(expectedBuf, providedBuf);
}

const token = process.env.BOT_TOKEN;
const bot = token ? new Bot(token) : null;

if (bot) {
  bot.command('start', async (ctx) => {
    const referral = String(ctx.match || '').trim().slice(0, 32);
    const appUrl = process.env.APP_URL || 'https://edenica.vercel.app';
    const url = referral ? `${appUrl}?ref=${encodeURIComponent(referral)}` : appUrl;
    await ctx.reply('Welcome to Edenica! Grow unique flowers, preserve chemical lineages, and trade DNA.', {
      reply_markup: { inline_keyboard: [[{ text: 'Play Edenica', web_app: { url } }]] },
    });
  });

  bot.command('terms', (ctx) => ctx.reply(process.env.PAYMENT_TERMS_TEXT || 'Edenica digital purchases are delivered in-app. Contact /paysupport for payment help.'));
  bot.command('support', (ctx) => ctx.reply(process.env.SUPPORT_TEXT || 'For Edenica support, contact the project team through the support address shown in the Mini App.'));
  bot.command('paysupport', (ctx) => ctx.reply(process.env.PAYMENT_SUPPORT_TEXT || 'For payment disputes or refunds, contact the Edenica operator and include the Telegram receipt charge id.'));

  bot.on('pre_checkout_query', async (ctx) => {
    const query = ctx.preCheckoutQuery;
    const orderId = query.invoice_payload.startsWith('fc:') ? query.invoice_payload.slice(3) : '';
    const [order, user] = await Promise.all([
      orderId ? db.collection('paymentOrders').doc(orderId).get() : Promise.resolve(null),
      db.collection('users').doc(String(query.from.id)).get(),
    ]);
    const data = order?.data();
    const product = data?.productId ? PRODUCTS[data.productId as keyof typeof PRODUCTS] : null;
    const licenseAlreadyActive = Boolean(product && 'license' in product && product.license && user.exists && rollUserRecord(user.data() || {}).license.active);
    const valid = Boolean(
      orderId
      && data
      && (!data.id || data.id === orderId)
      && product
      && user.exists
      && data.status === 'invoiced'
      && data.userId === String(query.from.id)
      && query.currency === 'XTR'
      && Number(data.stars) === product.stars
      && Number(query.total_amount) === product.stars
      && !licenseAlreadyActive
    );
    await ctx.answerPreCheckoutQuery(valid, valid ? undefined : 'This Edenica invoice is invalid or already used.');
  });

  bot.on('message:successful_payment', async (ctx) => {
    const payment = ctx.msg.successful_payment;
    const orderId = payment.invoice_payload.startsWith('fc:') ? payment.invoice_payload.slice(3) : '';
    if (!orderId || payment.currency !== 'XTR') return;
    const orderRef = db.collection('paymentOrders').doc(orderId);
    const initialOrder = await orderRef.get();
    const initial = initialOrder.data();
    if (!initial || initial.userId !== String(ctx.from.id)) return;
    const userRef = db.collection('users').doc(String(ctx.from.id));
    const initialUser = await userRef.get();
    const referrerRef = initialUser.data()?.referredBy
      ? db.collection('users').doc(String(initialUser.data()?.referredBy))
      : null;
    const chargeId = payment.telegram_payment_charge_id;
    const paymentRef = db.collection('payments').doc(chargeId);
    const now = Date.now();

    await db.runTransaction(async (tx) => {
      const [orderDoc, paidDoc, userDoc, referrerDoc] = await Promise.all([
        tx.get(orderRef),
        tx.get(paymentRef),
        tx.get(userRef),
        referrerRef ? tx.get(referrerRef) : Promise.resolve(null),
      ]);
      if (paidDoc.exists || orderDoc.data()?.status === 'paid') return;
      if (!userDoc.exists) throw new Error('Payment user is unavailable');
      if (!orderDoc.exists) throw new Error('Payment order is unavailable');
      const order: any = orderDoc.data() || {};
      const product = PRODUCTS[order.productId as keyof typeof PRODUCTS];
      if (!product
        || order.status !== 'invoiced'
        || (order.id && order.id !== orderId)
        || order.userId !== userRef.id
        || payment.currency !== 'XTR'
        || Number(order.stars) !== product.stars
        || product.stars !== payment.total_amount) {
        throw new Error('Successful payment does not match the server order');
      }

      const user = rollUserRecord(userDoc.data() || {}, now);
      if ('license' in product && product.license) {
        user.license = user.license?.active ? user.license : { active: true, source: 'telegram-stars', grantedAt: now };
      }
      if ('coins' in product && product.coins) user.coins += product.coins;
      user.unreadNotifications += 1;
      bumpUserRevision(user);
      tx.set(userRef, user);
      notificationWrite(tx, db, userRef.id, `payment-${chargeId}`, {
        type: 'payment', title: 'Purchase delivered', message: `${product.title} is now active.`
      }, now);

      if (referrerDoc?.exists) {
        const referrer = rollUserRecord(referrerDoc.data() || {}, now);
        const referralCoins = Math.floor(product.stars * ECONOMY.referredPaymentCoinPercent / 100);
        referrer.coins += referralCoins;
        referrer.unreadNotifications += 1;
        bumpUserRevision(referrer);
        tx.set(referrerDoc.ref, referrer);
        notificationWrite(tx, db, referrerDoc.id, `referral-payment-${chargeId}`, {
          type: 'referral', title: 'Referral purchase', message: `A referral purchase awarded ${referralCoins} coins.`
        }, now);
      }

      tx.create(paymentRef, {
        chargeId,
        providerChargeId: payment.provider_payment_charge_id,
        orderId,
        userId: userRef.id,
        productId: product.id,
        stars: product.stars,
        createdAt: now,
      });
      tx.update(orderRef, { status: 'paid', paidAt: now, chargeId });
    });
  });
}

const webhook = bot ? webhookCallback(bot, 'next-js') : null;

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (!verifyWebhookSecret(req)) return res.status(401).json({ error: 'unauthorized' });
  if (!webhook) return res.status(503).json({ error: 'bot_unconfigured' });
  return webhook(req, res);
}
