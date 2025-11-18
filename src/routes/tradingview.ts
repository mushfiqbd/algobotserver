import { Router } from 'express';
import { normalizeSymbol, mapTimeframe } from '../services/exchangeService.js';

type TVSignal = {
  timestamp: number;
  type: 'buy' | 'sell';
  price: number;
};

// In-memory store: key => list of signals
// key format: `${exchange}|${symbolNormalized}|${timeframeMapped}`
const signalStore = new Map<string, TVSignal[]>();

const router = Router();

function getKey(exchange: string, symbol?: string, timeframe?: string) {
  const sym = normalizeSymbol(exchange, symbol);
  const tf = mapTimeframe(timeframe || '1h');
  return `${exchange}|${sym}|${tf}`;
}

// POST /api/tradingview/webhook
// Accepts multiple payload shapes from TradingView:
// - type/action/side: "buy" | "sell"
// - symbol/ticker: "BTCUSDT" or "BINANCE:BTCUSDT" or "BTC/USDT"
// - timestamp/time: Unix ms or s
// - timeframe/interval/resolution/tf
router.post('/webhook', (req, res) => {
  const body = req.body || {};
  const secret = body.secret;
  const exchange = (body.exchange || '').toString().toLowerCase();
  const rawSymbol: string | undefined =
    body.symbol || body.ticker || body.tickerid || body.ticker_symbol;
  const rawType: string | undefined = body.type || body.action || body.side || body.signal;
  const rawPrice = body.price;
  const rawTimeframe: string | undefined =
    body.timeframe || body.interval || body.resolution || body.tf;
  const rawTs = body.timestamp ?? body.time ?? body.ts ?? body.t;

  const expected = process.env.TRADINGVIEW_WEBHOOK_SECRET || '';
  if (!expected) {
    return res.status(500).json({ error: 'Webhook secret is not configured on the server' });
  }
  if (secret !== expected) {
    return res.status(401).json({ error: 'Invalid webhook secret' });
  }

  if (!exchange || !rawType || rawPrice == null) {
    return res.status(400).json({ error: 'exchange, type/action, and price are required' });
  }
  const side = String(rawType).toLowerCase();
  if (side !== 'buy' && side !== 'sell') {
    return res.status(400).json({ error: 'type must be "buy" or "sell"' });
  }

  // Normalize symbol from variants like "BINANCE:SOLUSDT.P"
  let symbol = typeof rawSymbol === 'string' ? rawSymbol : undefined;
  if (symbol) {
    const colonIdx = symbol.indexOf(':');
    if (colonIdx >= 0) symbol = symbol.slice(colonIdx + 1);
    symbol = symbol.replace(/\.P(ERP)?$/i, ''); // remove .P / .PERP suffix
    symbol = symbol.replace(/\s/g, '');
    symbol = symbol.toUpperCase();
  }

  const timeframe = typeof rawTimeframe === 'string' ? rawTimeframe : undefined;

  const key = getKey(exchange, symbol, timeframe);
  const list = signalStore.get(key) || [];

  // Normalize timestamp (accept seconds or ms)
  let ts = Number(rawTs);
  if (!Number.isFinite(ts)) ts = Date.now();
  if (ts < 1e12) ts = ts * 1000; // seconds -> ms

  const price = Number(rawPrice);
  if (!Number.isFinite(price)) {
    return res.status(400).json({ error: 'price must be a number' });
  }

  const record: TVSignal = { timestamp: ts, type: side as 'buy' | 'sell', price };
  list.push(record);
  // Keep only a reasonable number to avoid unbounded memory usage
  if (list.length > 50000) {
    list.splice(0, list.length - 50000);
  }
  signalStore.set(key, list);

  console.log(`[TV] Stored signal key=${key} total=${list.length} t=${ts} side=${side} price=${price}`);
  return res.json({ ok: true, count: list.length, key });
});

// POST /api/tradingview/signals
// { exchange, symbol, timeframe, since?: number }
router.post('/signals', (req, res) => {
  const { exchange, symbol, timeframe, since } = req.body || {};
  if (!exchange) {
    return res.status(400).json({ error: 'exchange is required' });
  }
  const key = getKey(exchange, symbol, timeframe);
  let list = signalStore.get(key) || [];

  // If no exact match, try to gather all for the exchange+symbol regardless of timeframe
  if (list.length === 0 && symbol) {
    const normalizedSymbol = normalizeSymbol(exchange, symbol);
    const prefix = `${exchange}|${normalizedSymbol}|`;
    for (const [k, v] of signalStore.entries()) {
      if (k.startsWith(prefix)) list = list.concat(v);
    }
    // keep sorted
    list.sort((a, b) => a.timestamp - b.timestamp);
  }

  const sinceTs = Number.isFinite(Number(since)) ? Number(since) : 0;
  const data = sinceTs > 0 ? list.filter(s => s.timestamp >= sinceTs) : list.slice();
  return res.json({ exchange, symbol: normalizeSymbol(exchange, symbol), timeframe: mapTimeframe(timeframe || '1h'), signals: data });
});

// POST /api/tradingview/clear (optional helper)
// { exchange, symbol, timeframe }
router.post('/clear', (req, res) => {
  const { exchange, symbol, timeframe } = req.body || {};
  if (!exchange) {
    return res.status(400).json({ error: 'exchange is required' });
  }
  const key = getKey(exchange, symbol, timeframe);
  signalStore.delete(key);
  return res.json({ ok: true });
});

export default router;


