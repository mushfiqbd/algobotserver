import ccxt from 'ccxt';
const EXCHANGE_MAP = {
    binance: 'binance',
    coinbase: 'coinbasepro',
    bybit: 'bybit',
    mexc: 'mexc',
    alpaca: 'alpaca',
};
const DEFAULT_SYMBOLS = {
    binance: 'BTC/USDT',
    coinbase: 'BTC/USD',
    bybit: 'BTC/USDT',
    mexc: 'BTC/USDT',
    alpaca: 'BTC/USD',
};
const TIMEFRAME_MAP = {
    '1m': '1m',
    '5m': '5m',
    '15m': '15m',
    '30m': '30m',
    '1h': '1h',
    '4h': '4h',
    '1d': '1d',
    '1wk': '1w',
    '1mo': '1M',
};
export function normalizeSymbol(exchange, symbol) {
    let value = symbol || DEFAULT_SYMBOLS[exchange] || 'BTC/USDT';
    value = value.trim();
    if (!value.includes('/') && !value.includes('-') && !value.includes('_')) {
        if (value.endsWith('USDT')) {
            value = `${value.slice(0, -4)}/USDT`;
        }
        else if (value.endsWith('USD')) {
            value = `${value.slice(0, -3)}/USD`;
        }
    }
    return value.replace('-', '/').replace('_', '/');
}
export function mapTimeframe(timeframe) {
    return TIMEFRAME_MAP[timeframe] || timeframe || '1h';
}
export function createExchange(exchange, authenticated) {
    const ccxtName = EXCHANGE_MAP[exchange];
    if (!ccxtName) {
        throw createHttpError(`Unsupported exchange: ${exchange}`, 400);
    }
    const registry = ccxt;
    const ExchangeClass = registry[ccxtName];
    if (!ExchangeClass) {
        throw createHttpError(`Exchange not available in CCXT: ${exchange}`, 400);
    }
    const config = {
        enableRateLimit: true,
        timeout: 30000,
    };
    if (authenticated) {
        const prefix = exchange.toUpperCase();
        const apiKey = process.env[`${prefix}_API_KEY`] || process.env[`${prefix}_KEY`];
        const apiSecret = process.env[`${prefix}_API_SECRET`] || process.env[`${prefix}_SECRET`];
        const passphrase = process.env[`${prefix}_API_PASSPHRASE`];
        if (!apiKey || !apiSecret) {
            throw createHttpError(`API credentials not configured for ${exchange}`, 400);
        }
        config.apiKey = apiKey;
        config.secret = apiSecret;
        if (exchange === 'coinbase' && passphrase) {
            config.password = passphrase;
        }
    }
    return new ExchangeClass(config);
}
export { DEFAULT_SYMBOLS };
function createHttpError(message, status) {
    return Object.assign(new Error(message), { status });
}
