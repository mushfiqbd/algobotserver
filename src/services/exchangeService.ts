import ccxt from 'ccxt';

const EXCHANGE_MAP: Record<string, string> = {
  binance: 'binance',
  coinbase: 'coinbaseadvanced',
  bybit: 'bybit',
  mexc: 'mexc',
  alpaca: 'alpaca',
};

const DEFAULT_SYMBOLS: Record<string, string> = {
  binance: 'BTC/USDT',
  coinbase: 'BTC/USD',
  bybit: 'BTC/USDT',
  mexc: 'BTC/USDT',
  alpaca: 'BTC/USD',
};

const TIMEFRAME_MAP: Record<string, string> = {
  '1m': '1m',
  '3m': '3m',
  '5m': '5m',
  '15m': '15m',
  '30m': '30m',
  '1h': '1h',
  '4h': '4h',
  '1d': '1d',
  '1wk': '1w',
  '1mo': '1M',
  // UI-only custom intervals remapped to nearest supported
  '23h': '1d',
  '15d': '1d',
  '30d': '1d',
  '45d': '1d',
  '1y': '1M',
};

export function normalizeSymbol(exchange: string, symbol?: string) {
  let value = symbol || DEFAULT_SYMBOLS[exchange] || 'BTC/USDT';
  value = value.trim();

  if (!value.includes('/') && !value.includes('-') && !value.includes('_')) {
    if (value.endsWith('USDT')) {
      value = `${value.slice(0, -4)}/USDT`;
    } else if (value.endsWith('USD')) {
      value = `${value.slice(0, -3)}/USD`;
    }
  }

  return value.replace('-', '/').replace('_', '/');
}

export function mapTimeframe(timeframe: string) {
  return TIMEFRAME_MAP[timeframe] || timeframe || '1h';
}

type ExchangeInstance = {
  fetchBalance?: (...args: unknown[]) => Promise<unknown>;
  fetchSymbols?: (...args: unknown[]) => Promise<string[]>;
  loadMarkets?: (...args: unknown[]) => Promise<unknown>;
  fetchOHLCV?: (...args: unknown[]) => Promise<number[][]>;
  [key: string]: unknown;
};

type ExchangeConstructor = new (config?: Record<string, unknown>) => ExchangeInstance;

export function createExchange(exchange: string, authenticated: boolean) {
  const ccxtName = EXCHANGE_MAP[exchange];
  if (!ccxtName) {
    throw createHttpError(`Unsupported exchange: ${exchange}`, 400);
  }

  const registry = ccxt as unknown as Record<string, ExchangeConstructor>;
  const ExchangeClass = registry[ccxtName];
  if (!ExchangeClass) {
    throw createHttpError(`Exchange not available in CCXT: ${exchange}`, 400);
  }

  const config: Record<string, unknown> = {
    enableRateLimit: true,
    timeout: 30000,
  };

  // Force spot markets to avoid futures/delivery endpoints like dapi.binance.com
  if (exchange === 'binance' || exchange === 'bybit' || exchange === 'mexc' || exchange === 'coinbase') {
    config.options = {
      ...(config.options as Record<string, unknown>),
      defaultType: 'spot',
    };
    // For binance specifically, restrict markets loaded to spot only to avoid fapi/dapi
    if (exchange === 'binance') {
      (config.options as Record<string, unknown>).fetchMarkets = ['spot'];
    }
  }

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

  const instance = new ExchangeClass(config);

  // Extra safety: set options on the instance as well (ccxt mutates/reads instance.options)
  if (exchange === 'binance') {
    const opts = (instance as Record<string, any>).options || {};
    (instance as Record<string, any>).options = {
      ...opts,
      defaultType: 'spot',
      fetchMarkets: ['spot'],
    };
    // Route public market data to Binance's dedicated market-data domain
    const urls = (instance as Record<string, any>).urls || {};
    const api = urls.api || {};
    (instance as Record<string, any>).urls = {
      ...urls,
      api: {
        ...api,
        public: 'https://data-api.binance.vision',
      },
    };
  }

  return instance;
}

export { DEFAULT_SYMBOLS };

function createHttpError(message: string, status: number) {
  return Object.assign(new Error(message), { status });
}

