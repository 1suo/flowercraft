import crypto from 'node:crypto';
import { VercelRequest, VercelResponse } from '@vercel/node';
import { Bot } from 'grammy';
import { db } from './_utils/database.js';
import { PRODUCTS } from './_utils/economy.js';
import { ApiError, asString, bodyObject, requireMethod, requireTelegramUser, sendError } from './_utils/http.js';
import { rollUserRecord, userEnvelopeExtras } from './_utils/users.js';

export default async function handler(req: VercelRequest, res: VercelResponse) {
  try {
    requireMethod(req, 'POST');
    const telegram = requireTelegramUser(req);
    const body = bodyObject(req);
    const productId = asString(body.productId, 'product_id', 32) as keyof typeof PRODUCTS;
    const product = PRODUCTS[productId];
    if (!product || ('legacy' in product && product.legacy)) throw new ApiError(404, 'product_not_found', 'Payment product not found');
    const token = process.env.BOT_TOKEN;
    if (!token) throw new ApiError(503, 'payments_unconfigured', 'Telegram payments are not configured');

    const userRef = db.collection('users').doc(String(telegram.id));
    const userDoc = await userRef.get();
    if (!userDoc.exists) throw new ApiError(409, 'session_required', 'Sync the Telegram session first');
    const now = Date.now();
    if ('license' in product && product.license && rollUserRecord(userDoc.data() || {}).license.active) {
      throw new ApiError(409, 'license_active', 'The Edenica License is already active');
    }
    const userRecord = rollUserRecord(userDoc.data() || {}, now);
    const orderId = crypto.randomUUID();
    const payload = `fc:${orderId}`;
    const orderRef = db.collection('paymentOrders').doc(orderId);
    await orderRef.create({
      id: orderId,
      userId: String(telegram.id),
      productId,
      stars: product.stars,
      status: 'created',
      createdAt: Date.now(),
    });

    try {
      const bot = new Bot(token);
      const invoiceUrl = await bot.api.createInvoiceLink(
        product.title,
        product.description,
        payload,
        '',
        'XTR',
        [{ label: product.title, amount: product.stars }],
      );
      await orderRef.update({ status: 'invoiced', invoiceCreatedAt: Date.now() });
      return res.status(200).json({ orderId, invoiceUrl, product, ...userEnvelopeExtras(userRecord, now) });
    } catch (error) {
      await orderRef.update({ status: 'invoice-failed', failedAt: Date.now() });
      throw error;
    }
  } catch (error) {
    return sendError(res, error);
  }
}
