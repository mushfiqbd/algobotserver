import { Router } from 'express';
import { createExchange } from '../services/exchangeService.js';

const router = Router();

router.post('/', async (req, res, next) => {
  const { exchange } = req.body || {};

  if (!exchange) {
    return res.status(400).json({ error: 'exchange is required' });
  }

  try {
    const exchangeInstance = createExchange(exchange, true);
    
    if (!exchangeInstance.fetchBalance) {
      return res.status(400).json({ error: `Exchange ${exchange} does not support balance fetching` });
    }
    
    const balance = await exchangeInstance.fetchBalance() as BalanceResponse;

    const balances: Array<{ asset: string; free: number; locked: number; total: number }> = [];

    Object.entries(balance).forEach(([asset, details]) => {
      if (['info', 'free', 'used', 'total'].includes(asset)) {
        return;
      }

      if (isAssetBalance(details)) {
        const free = Number(details.free || 0);
        const used = Number(details.used || 0);
        const total = Number(details.total || 0);

        if (Number.isFinite(total) && total > 0) {
          balances.push({ asset, free, locked: used, total });
        }
      }
    });

    res.json({
      exchange,
      balances,
      totalUSD: balance.total?.USD,
      totalUSDT: balance.total?.USDT,
    });
  } catch (error) {
    next(error);
  }
});

export default router;

type AssetBalance = {
  free?: number | string;
  used?: number | string;
  total?: number | string;
};

type BalanceTotals = Record<string, number | undefined>;

type BalanceResponse = Record<string, AssetBalance | BalanceTotals | undefined> & {
  total?: BalanceTotals;
};

function isAssetBalance(value: unknown): value is AssetBalance {
  if (!value || typeof value !== 'object') {
    return false;
  }
  return 'free' in value || 'used' in value || 'total' in value;
}

