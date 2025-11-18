import { Router } from 'express';
import { createExchange } from '../services/exchangeService.js';
const router = Router();
router.post('/', async (req, res, next) => {
    const { exchange } = req.body || {};
    if (!exchange) {
        return res.status(400).json({ error: 'exchange is required' });
    }
    try {
        const exchangeInstance = createExchange(exchange, false);
        const markets = await exchangeInstance.loadMarkets();
        const symbols = Object.keys(markets).filter((s) => s.includes('/'));
        res.json({ exchange, symbols });
    }
    catch (error) {
        next(error);
    }
});
export default router;
