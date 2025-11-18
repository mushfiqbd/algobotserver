import { Router } from 'express';
import { createExchange } from '../services/exchangeService.js';

const router = Router();

async function withRetry<T>(fn: () => Promise<T>, attempts = 3, baseDelayMs = 500): Promise<T> {
  let lastErr: unknown;
  for (let i = 0; i < attempts; i++) {
    try {
      return await fn();
    } catch (err) {
      lastErr = err;
      const delay = baseDelayMs * Math.pow(2, i);
      await new Promise(r => setTimeout(r, delay));
    }
  }
  throw lastErr;
}

router.post('/', async (req, res, next) => {
  const { exchange } = req.body || {};

  if (!exchange) {
    return res.status(400).json({ error: 'exchange is required' });
  }

  try {
    if (exchange === 'binance') {
      // Use Binance public market-data domain directly for symbol list
      const info = await withRetry(async () => {
        const r = await fetch('https://data-api.binance.vision/api/v3/exchangeInfo');
        if (!r.ok) throw new Error(`Binance exchangeInfo ${r.status}`);
        return r.json() as Promise<{ symbols: Array<Record<string, any>> }>;
      });
      const spotSymbols = (info.symbols || [])
        .filter(s => s.status === 'TRADING' && (s.isSpotTradingAllowed ?? true))
        .map(s => `${s.baseAsset}/${s.quoteAsset}`);
      res.json({ exchange, symbols: spotSymbols });
    } else {
      const exchangeInstance = createExchange(exchange, false);
      const markets = await withRetry(() => exchangeInstance.loadMarkets?.() as Promise<Record<string, unknown>>);
      const symbols = Object.keys(markets).filter((s) => s.includes('/'));
      res.json({ exchange, symbols });
    }
  } catch (error) {
    next(error);
  }
});

export default router;

