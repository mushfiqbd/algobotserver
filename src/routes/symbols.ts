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
  const { exchange, includeCrypto, includeStocks } = req.body || {};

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
    } else if (exchange === 'alpaca') {
      // Alpaca requires API keys for symbol discovery
      // Support fetching crypto and/or stock symbols separately
      const exchangeInstance = createExchange(exchange, true); // Alpaca needs authenticated access
      
      try {
        // Load all markets from Alpaca
        const allMarkets = await withRetry(async () => {
          const markets = await exchangeInstance.loadMarkets?.() as Promise<Record<string, any>>;
          return markets;
        });
        
        const allSymbols: string[] = [];
        
        // Process all markets and categorize them
        Object.keys(allMarkets || {}).forEach(symbol => {
          const market = allMarkets[symbol];
          if (!market || market.active === false) return;
          
          // Check if it's a crypto symbol
          // Alpaca crypto symbols typically have /USD or /USDT format
          const isCrypto = symbol.includes('/USD') || symbol.includes('/USDT') || 
                          market.type === 'crypto' || 
                          (market.base && market.quote && ['USD', 'USDT'].includes(market.quote));
          
          // Check if it's a stock symbol
          // Stock symbols typically don't have / separator (e.g., AAPL, TSLA)
          const isStock = !symbol.includes('/') || 
                         market.type === 'stock' ||
                         (market.base && !market.quote);
          
          // Add crypto symbols if requested
          if (includeCrypto !== false && isCrypto) {
            allSymbols.push(symbol);
          }
          
          // Add stock symbols if requested
          if (includeStocks !== false && isStock && !isCrypto) {
            allSymbols.push(symbol);
          }
        });
        
        // Remove duplicates and sort
        const uniqueSymbols = Array.from(new Set(allSymbols)).sort();
        
        console.log(`[Symbols] Loaded ${uniqueSymbols.length} symbols from Alpaca (crypto: ${includeCrypto !== false}, stocks: ${includeStocks !== false})`);
        
        if (uniqueSymbols.length === 0) {
          throw new Error('No symbols found for Alpaca. Make sure ALPACA_KEY and ALPACA_SECRET are configured correctly.');
        }
        
        res.json({ exchange, symbols: uniqueSymbols });
      } catch (error) {
        const errorMsg = error instanceof Error ? error.message : String(error);
        if (errorMsg.includes('API credentials') || errorMsg.includes('401') || errorMsg.includes('Unauthorized')) {
          throw new Error('Alpaca API keys not configured. Please add ALPACA_KEY and ALPACA_SECRET to backend environment variables.');
        }
        throw error;
      }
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

