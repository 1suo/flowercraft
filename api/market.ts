import { VercelRequest, VercelResponse } from '@vercel/node';
import { ApiError, asInteger, requireMethod, requireTelegramUser, sendError } from './_utils/http.js';
import { syncTonCatalog } from './_utils/tonCatalog.js';
import { requireProvedWallet } from './_utils/tonProof.js';
import { canonicalTonAddress } from '../src/contracts/tonAddress.js';

export default async function handler(req: VercelRequest, res: VercelResponse) {
  res.setHeader('Cache-Control', 'no-store');
  try {
    requireMethod(req, 'GET');
    const telegram = requireTelegramUser(req);
    const userId = String(telegram.id);
    const mineOnly = req.query.mine === '1';
    const limit = asInteger(Array.isArray(req.query.limit) ? req.query.limit[0] : req.query.limit, 1, 48, 24);
    const offset = asInteger(Array.isArray(req.query.offset) ? req.query.offset[0] : req.query.offset, 0, 10_000, 0);

    let ownerFilter: string | null = null;
    if (mineOnly) {
      const proved = await requireProvedWallet(req, userId);
      ownerFilter = proved.walletAddress;
    }

    const { records, progress } = await syncTonCatalog();
    const filtered = records
      .filter((record) => {
        if (!ownerFilter) return true;
        try {
          return canonicalTonAddress(String(record.ownerAddress || '')) === ownerFilter;
        } catch {
          return false;
        }
      })
      .sort((a, b) => Number(b.dnaId) - Number(a.dnaId));

    const items = filtered.slice(offset, offset + limit).map((rec) => ({
      tonDnaId: Number(rec.dnaId),
      nodeId: rec.lineageNodeId,
      contextId: rec.effectiveContextId,
      genotypeHex: rec.genotypeHex,
      ownerAddress: rec.ownerAddress,
      forSale: Boolean(rec.forSale),
      priceNano: String(rec.priceNano || '0'),
      thumbnailUrl: rec.thumbnailUrl || null,
      generation: Number(rec.generation) || 0,
    }));

    return res.status(200).json({
      items,
      total: filtered.length,
      progress,
    });
  } catch (error) {
    if (error instanceof ApiError) return sendError(res, error);
    return sendError(res, error);
  }
}
