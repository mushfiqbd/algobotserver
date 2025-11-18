import 'dotenv/config';
import fetch from 'node-fetch';

const url = process.env.SIGNALS_WEBHOOK_URL || 'http://127.0.0.1:4000/api/tradingview/webhook';
const secret = process.env.TRADINGVIEW_WEBHOOK_SECRET || '9e4d2a6f3c7248e3b7a1d9c5f2a0b6cd';
const exchange = process.env.SIGNALS_EXCHANGE || 'binance';
const symbol = process.env.SIGNALS_SYMBOL || 'BTCUSDT';
const timeframe = process.env.SIGNALS_TIMEFRAME || '15m';

const now = Date.now();
const intervals = Array.from({ length: 12 }, (_, i) => now - i * 15 * 60 * 1000); // last 12 x 15m
const sides = ['buy', 'sell'];

async function main() {
  let ok = 0;
  for (let i = 0; i < intervals.length; i++) {
    const ts = intervals[i];
    const type = sides[i % sides.length];
    const price = 30000 + i * 5;
    const body = {
      secret,
      exchange,
      symbol,
      timeframe,
      type,
      price,
      timestamp: ts,
    };
    try {
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
      });
      if (res.ok) ok++;
      else {
        const t = await res.text();
        console.warn('Request failed', res.status, t);
      }
    } catch (e) {
      console.warn('Error posting signal:', e);
    }
  }
  console.log(`Posted ${ok}/${intervals.length} recent signals to ${url}`);
}

main().catch(err => {
  console.error(err);
  process.exit(1);
});


