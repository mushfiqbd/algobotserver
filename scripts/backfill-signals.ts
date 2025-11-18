import 'dotenv/config';
import fs from 'fs';
import path from 'path';
import readline from 'readline';
import fetch from 'node-fetch';

type CliArgs = {
	exchange: string;
	symbol: string;
	timeframe: string;
	file: string;
	url?: string;
	secret?: string;
	delimiter?: string;
	hasHeader?: boolean;
	maxWaitMs?: number;
};

function parseArgs(): CliArgs {
	const args = process.argv.slice(2);
	const opts: Record<string, string | boolean> = {};
	for (let i = 0; i < args.length; i++) {
		const a = args[i];
		if (a.startsWith('--')) {
			const key = a.slice(2);
			const next = args[i + 1];
			if (!next || next.startsWith('--')) {
				opts[key] = true;
			} else {
				opts[key] = next;
				i++;
			}
		}
	}
	const required = ['exchange', 'symbol', 'timeframe', 'file'];
	for (const r of required) {
		if (!opts[r]) {
			console.error(
				`Missing --${r}. Usage: tsx scripts/backfill-signals.ts --exchange binance --symbol BTCUSDT --timeframe 15m --file ./signals.csv [--url http://localhost:4000] [--secret XXX] [--delimiter ,] [--hasHeader]`,
			);
			process.exit(1);
		}
	}
	return {
		exchange: String(opts.exchange),
		symbol: String(opts.symbol),
		timeframe: String(opts.timeframe),
		file: String(opts.file),
		url: (opts.url as string) || `http://127.0.0.1:${Number(process.env.PORT) || 4000}`,
		secret: (opts.secret as string) || process.env.TRADINGVIEW_WEBHOOK_SECRET || '',
		delimiter: (opts.delimiter as string) || ',',
		hasHeader: Boolean(opts.hasHeader),
		maxWaitMs: opts.maxWaitMs ? Number(opts.maxWaitMs) : 10000,
	};
}

type Row = {
	timestamp: number;
	type: 'buy' | 'sell';
	price: number;
};

function sleep(ms: number) {
	return new Promise(res => setTimeout(res, ms));
}

async function waitForServer(baseUrl: string, maxWaitMs: number) {
	const deadline = Date.now() + Math.max(0, maxWaitMs);
	const health = `${baseUrl.replace(/\/+$/, '')}/health`;
	let attempt = 0;
	while (Date.now() < deadline) {
		attempt++;
		try {
			const res = await fetch(health, { method: 'GET' });
			if (res.ok) {
				return true;
			}
		} catch {
			// ignore
		}
		await sleep(300);
	}
	throw new Error(`Backend not reachable at ${health} after ${attempt} attempts (~${Math.round((attempt * 300) / 1000)}s)`);
}

async function* readRows(filePath: string, delimiter: string, hasHeader: boolean): AsyncGenerator<Row> {
	const abs = path.resolve(filePath);
	if (!fs.existsSync(abs)) {
		throw new Error(`File not found: ${abs}`);
	}
	const stream = fs.createReadStream(abs, { encoding: 'utf8' });
	const rl = readline.createInterface({ input: stream, crlfDelay: Infinity });
	let first = true;
	for await (const line of rl) {
		const trimmed = line.trim();
		if (!trimmed) continue;
		if (first && hasHeader) {
			first = false;
			continue;
		}
		first = false;
		const parts = trimmed.split(delimiter);
		if (parts.length < 3) continue;
		const ts = Number(parts[0]);
		const side = String(parts[1]).toLowerCase() as 'buy' | 'sell';
		const price = Number(parts[2]);
		if (!Number.isFinite(ts) || (side !== 'buy' && side !== 'sell') || !Number.isFinite(price)) continue;
		yield { timestamp: ts, type: side, price };
	}
}

async function main() {
	const args = parseArgs();
	const base = args.url!;
	await waitForServer(base, args.maxWaitMs!);
	const webhook = `${base.replace(/\/+$/, '')}/api/tradingview/webhook`;
	console.log(`[Backfill] Target webhook: ${webhook}`);
	console.log(
		`[Backfill] Importing from ${args.file} for ${args.exchange} ${args.symbol} ${args.timeframe} ...`,
	);
	let ok = 0;
	let total = 0;
	for await (const row of readRows(args.file, args.delimiter!, args.hasHeader!)) {
		total++;
		const body = {
			secret: args.secret,
			exchange: args.exchange,
			symbol: args.symbol,
			timeframe: args.timeframe,
			type: row.type,
			price: row.price,
			timestamp: row.timestamp,
		};
		try {
			const res = await fetch(webhook, {
				method: 'POST',
				headers: { 'content-type': 'application/json' },
				body: JSON.stringify(body),
			});
			if (!res.ok) {
				const text = await res.text();
				console.warn(`[Backfill] Row failed (${res.status}): ${text}`);
				continue;
			}
			ok++;
			if (ok % 100 === 0) {
				console.log(`[Backfill] Uploaded ${ok}/${total}`);
			}
		} catch (e) {
			console.warn('[Backfill] Request failed:', e);
		}
	}
	console.log(`[Backfill] Completed. Uploaded ${ok}/${total} signals.`);
}

main().catch(err => {
	console.error(err);
	process.exit(1);
});


