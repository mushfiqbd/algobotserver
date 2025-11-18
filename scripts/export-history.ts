import "dotenv/config";
import fs from "fs";
import path from "path";
import ccxt from "ccxt";
import { createExchange, normalizeSymbol, mapTimeframe } from "../src/services/exchangeService.js";

type CliArgs = {
  exchange: string;
  symbol: string;
  timeframe: string;
  days?: number;
  since?: number;
  limit?: number;
  outfile: string;
};

function parseArgs(): CliArgs {
  const args = process.argv.slice(2);
  const opts: Record<string, string> = {};

  // 1) Parse flag-style args: --exchange binance ...
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a.startsWith("--")) {
      const key = a.slice(2);
      const next = args[i + 1];
      if (!next || next.startsWith("--")) {
        opts[key] = "true";
      } else {
        opts[key] = next;
        i++;
      }
    }
  }

  // 2) Support positional args when script invoked like:
  // tsx scripts/export-history.ts binance BTCUSDT 15m 365 ./history.csv
  if (!opts.exchange || !opts.symbol || !opts.timeframe) {
    const positional = args.filter(a => !a.startsWith("--"));
    // ignore first if it's the script path
    const startIndex = positional[0]?.includes("export-history") ? 1 : 0;
    const p = positional.slice(startIndex);
    if (p.length >= 3) {
      if (!opts.exchange) opts.exchange = p[0];
      if (!opts.symbol) opts.symbol = p[1];
      if (!opts.timeframe) opts.timeframe = p[2];
      if (!opts.days && p[3]) opts.days = p[3];
      if (!opts.outfile && p[4]) opts.outfile = p[4];
    }
  }

  if (!opts.exchange || !opts.symbol || !opts.timeframe) {
    console.error(
      'Usage: tsx scripts/export-history.ts --exchange binance --symbol BTCUSDT --timeframe 15m --days 365 --outfile ./history.csv [--limit 1000] [--since 1700000000000]',
    );
    process.exit(1);
  }

  const outfile = opts.outfile || `./history-${opts.exchange}-${opts.symbol}-${opts.timeframe}.csv`;

  return {
    exchange: String(opts.exchange),
    symbol: String(opts.symbol),
    timeframe: String(opts.timeframe),
    days: opts.days ? Number(opts.days) : undefined,
    since: opts.since ? Number(opts.since) : undefined,
    limit: opts.limit ? Number(opts.limit) : undefined,
    outfile,
  };
}

function ensureDir(filePath: string) {
  const dir = path.dirname(filePath);
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
}

async function main() {
  const args = parseArgs();
  const exh = args.exchange.toLowerCase();
  const tf = mapTimeframe(args.timeframe);
  const symbolNormalized = normalizeSymbol(exh, args.symbol);

  const exchangeInstance = createExchange(exh, false) as ccxt.Exchange;

  const days = args.days ?? 365;
  const now = Date.now();
  let since = args.since ?? now - days * 24 * 60 * 60 * 1000;

  const limit = args.limit ?? 1000;

  console.log(
    `[Export] Fetching OHLCV for ${exh} ${symbolNormalized} ${tf} starting ${new Date(since).toISOString()} (limit per request=${limit})`,
  );

  await exchangeInstance.loadMarkets();

  const all: number[][] = [];

  while (true) {
    const candles = (await exchangeInstance.fetchOHLCV(
      symbolNormalized,
      tf,
      since,
      limit,
    )) as number[][];

    if (!candles.length) {
      break;
    }

    all.push(...candles);

    const last = candles[candles.length - 1][0];
    const nextSince = last + 1;
    if (candles.length < limit || nextSince >= now) {
      break;
    }
    since = nextSince;
  }

  if (!all.length) {
    console.error("[Export] No candles fetched.");
    process.exit(1);
  }

  // ensure sorted and unique
  const unique = new Map<number, number[]>();
  for (const c of all) {
    unique.set(c[0], c);
  }
  const ordered = Array.from(unique.values()).sort((a, b) => a[0] - b[0]);

  const outPath = path.resolve(args.outfile);
  ensureDir(outPath);

  const header = "timestamp,open,high,low,close,volume\n";
  const rows = ordered
    .map(c => `${c[0]},${c[1]},${c[2]},${c[3]},${c[4]},${c[5]}`)
    .join("\n");

  fs.writeFileSync(outPath, header + rows + "\n", "utf8");

  console.log(`[Export] Wrote ${ordered.length} candles to ${outPath}`);
}

main().catch(err => {
  console.error(err);
  process.exit(1);
});


