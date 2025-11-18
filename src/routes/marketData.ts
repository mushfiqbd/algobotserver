import { Router } from 'express';
import { createExchange, normalizeSymbol, mapTimeframe } from '../services/exchangeService.js';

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
  const { exchange, symbol, timeframe, limit } = req.body || {};

  if (!exchange) {
    return res.status(400).json({ error: 'exchange is required' });
  }

  try {
    const normalizedSymbol = normalizeSymbol(exchange, symbol);
    const tf = mapTimeframe(timeframe);
    
    // Log symbol and exchange for debugging
    console.log(`[MarketData] Fetching data - Exchange: ${exchange}, Symbol: ${symbol}, Normalized: ${normalizedSymbol}, Timeframe: ${timeframe}`);

    if (exchange === 'binance') {
      // Use Binance public market-data domain directly for klines (real historical data)
      const compact = normalizedSymbol.replace('/', '');
      const requestedLimit = limit || 500;
      const allCandles: any[] = [];
      
      // Binance supports up to 1000 candles per request
      // For more data, we need to make multiple requests with pagination
      if (requestedLimit <= 1000) {
        const url = new URL('https://data-api.binance.vision/api/v3/klines');
        url.searchParams.set('symbol', compact);
        url.searchParams.set('interval', tf);
        url.searchParams.set('limit', String(requestedLimit));

        const raw = await withRetry(async () => {
          const r = await fetch(url.toString());
          if (!r.ok) throw new Error(`Binance klines ${r.status}`);
          return r.json() as Promise<any[]>;
        });
        allCandles.push(...raw);
      } else {
        // Fetch in chunks of 1000 (Binance limit) for more historical data
        let remaining = requestedLimit;
        let endTime: number | undefined = undefined;
        const chunks: any[][] = [];
        
        while (remaining > 0 && chunks.reduce((sum, chunk) => sum + chunk.length, 0) < requestedLimit) {
          const chunkSize = Math.min(remaining, 1000);
          const url = new URL('https://data-api.binance.vision/api/v3/klines');
          url.searchParams.set('symbol', compact);
          url.searchParams.set('interval', tf);
          url.searchParams.set('limit', String(chunkSize));
          if (endTime) {
            url.searchParams.set('endTime', String(endTime));
          }

          const raw = await withRetry(async () => {
            const r = await fetch(url.toString());
            if (!r.ok) throw new Error(`Binance klines ${r.status}`);
            return r.json() as Promise<any[]>;
          });

          if (raw.length === 0) break;
          
          // Binance returns [newest, ..., oldest], reverse to get chronological order
          const reversed = [...raw].reverse(); // Create copy before reversing
          chunks.push(reversed);
          
          // Set endTime for next request (go back in time - use oldest candle's timestamp from original)
          const oldestCandle = raw[raw.length - 1]; // This is the oldest in original order
          endTime = oldestCandle?.[0] ? Number(oldestCandle[0]) - 1 : undefined;
          remaining -= raw.length;
          
          // Small delay to avoid rate limiting
          if (remaining > 0) {
            await new Promise(r => setTimeout(r, 100));
          }
        }
        
        // Combine chunks in chronological order (oldest to newest)
        // Each chunk is already reversed, so we need to reverse the order of chunks
        chunks.reverse();
        chunks.forEach(chunk => allCandles.push(...chunk));
        
        // Take only the requested amount (most recent)
        if (allCandles.length > requestedLimit) {
          allCandles.splice(0, allCandles.length - requestedLimit);
        }
      }

      const data = allCandles.map((k: any[]) => {
        // Binance klines format: [timestamp, open, high, low, close, volume, ...]
        const candle = {
          timestamp: Number(k[0]),
          open: Number(k[1]),   // Real open price from API
          high: Number(k[2]),   // Real high price from API
          low: Number(k[3]),    // Real low price from API
          close: Number(k[4]),  // Real close price from API
          volume: Number(k[5]),  // Real volume from API
        };
        
        // Validate all prices are real numbers
        if (!Number.isFinite(candle.open) || !Number.isFinite(candle.high) || 
            !Number.isFinite(candle.low) || !Number.isFinite(candle.close)) {
          console.warn(`[MarketData] Invalid price data for timestamp ${candle.timestamp}`);
        }
        
        return candle;
      });
      
      // Log sample data to verify real prices
      if (data.length > 0) {
        const first = data[0];
        const last = data[data.length - 1];
        console.log(`[MarketData] Binance real prices for ${normalizedSymbol} - First candle: O=$${first.open}, H=$${first.high}, L=$${first.low}, C=$${first.close}`);
        console.log(`[MarketData] Binance real prices for ${normalizedSymbol} - Last candle: O=$${last.open}, H=$${last.high}, L=$${last.low}, C=$${last.close}`);
        
        // Warn if prices seem too low (might be wrong quote currency)
        if (last.close < 1 && normalizedSymbol.includes('ETH')) {
          console.warn(`[MarketData] WARNING: ETH price seems too low ($${last.close}). Check if symbol is correct (should be ETH/USDT or ETH/USD, not ETH/BTC)`);
        }
      }
      
      return res.json({ data });
    }

    // Alpaca requires API keys even for public market data
    const needsAuth = exchange === 'alpaca';
    const exchangeInstance = createExchange(exchange, needsAuth);

    await withRetry(() => exchangeInstance.loadMarkets?.() as Promise<unknown>);

    // Fetch real historical OHLCV data from exchange
    // CCXT fetchOHLCV supports limit parameter for historical data
    const requestLimit = Math.min(limit || 500, 5000); // Most exchanges support up to 5000
    
    const candles = await withRetry(() => exchangeInstance.fetchOHLCV?.(
      normalizedSymbol,
      tf,
      undefined, // since parameter (undefined = most recent historical data)
      requestLimit,
    ) as Promise<number[][]>);

    const data = candles.map((candle: number[]) => {
      // CCXT fetchOHLCV format: [timestamp, open, high, low, close, volume]
      const ohlcv = {
        timestamp: candle[0],
        open: Number(candle[1]),   // Real open price from exchange API
        high: Number(candle[2]),   // Real high price from exchange API
        low: Number(candle[3]),    // Real low price from exchange API
        close: Number(candle[4]),  // Real close price from exchange API
        volume: Number(candle[5]), // Real volume from exchange API
      };
      
      // Validate all prices are real numbers
      if (!Number.isFinite(ohlcv.open) || !Number.isFinite(ohlcv.high) || 
          !Number.isFinite(ohlcv.low) || !Number.isFinite(ohlcv.close)) {
        console.warn(`[MarketData] Invalid price data for timestamp ${ohlcv.timestamp}`);
      }
      
      return ohlcv;
    });
    
    // Log sample data to verify real prices
    if (data.length > 0) {
      const first = data[0];
      const last = data[data.length - 1];
      console.log(`[MarketData] ${exchange} real prices for ${normalizedSymbol} - First candle: O=$${first.open}, H=$${first.high}, L=$${first.low}, C=$${first.close}`);
      console.log(`[MarketData] ${exchange} real prices for ${normalizedSymbol} - Last candle: O=$${last.open}, H=$${last.high}, L=$${last.low}, C=$${last.close}`);
      
      // Warn if prices seem too low (might be wrong quote currency)
      if (last.close < 1 && normalizedSymbol.includes('ETH')) {
        console.warn(`[MarketData] WARNING: ETH price seems too low ($${last.close}). Check if symbol is correct (should be ETH/USDT or ETH/USD, not ETH/BTC)`);
      }
    }

    res.json({ data });
  } catch (error) {
    next(error);
  }
});

export default router;

