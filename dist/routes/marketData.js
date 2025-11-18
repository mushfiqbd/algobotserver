import { Router } from 'express';
import { createExchange, normalizeSymbol, mapTimeframe } from '../services/exchangeService.js';
const router = Router();
router.post('/', async (req, res, next) => {
    const { exchange, symbol, timeframe, limit } = req.body || {};
    if (!exchange) {
        return res.status(400).json({ error: 'exchange is required' });
    }
    try {
        const exchangeInstance = createExchange(exchange, false);
        const normalizedSymbol = normalizeSymbol(exchange, symbol);
        const ccxtTimeframe = mapTimeframe(timeframe);
        await exchangeInstance.loadMarkets();
        const candles = await exchangeInstance.fetchOHLCV(normalizedSymbol, ccxtTimeframe, undefined, limit || 500);
        const data = candles.map((candle) => ({
            timestamp: candle[0],
            open: Number(candle[1]),
            high: Number(candle[2]),
            low: Number(candle[3]),
            close: Number(candle[4]),
            volume: Number(candle[5]),
        }));
        res.json({ data });
    }
    catch (error) {
        next(error);
    }
});
export default router;
