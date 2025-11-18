import { Router } from 'express';
import { createExchange } from '../services/exchangeService.js';
const router = Router();
router.post('/', async (req, res, next) => {
    const { exchange } = req.body || {};
    if (!exchange) {
        return res.status(400).json({ error: 'exchange is required' });
    }
    try {
        const exchangeInstance = createExchange(exchange, true);
        const balance = await exchangeInstance.fetchBalance();
        const balances = [];
        Object.entries(balance).forEach(([asset, details]) => {
            if (['info', 'free', 'used', 'total'].includes(asset)) {
                return;
            }
            if (isAssetBalance(details)) {
                const free = Number(details.free || 0);
                const used = Number(details.used || 0);
                const total = Number(details.total || 0);
                if (Number.isFinite(total) && total > 0) {
                    balances.push({ asset, free, locked: used, total });
                }
            }
        });
        res.json({
            exchange,
            balances,
            totalUSD: balance.total?.USD,
            totalUSDT: balance.total?.USDT,
        });
    }
    catch (error) {
        next(error);
    }
});
export default router;
function isAssetBalance(value) {
    if (!value || typeof value !== 'object') {
        return false;
    }
    return 'free' in value || 'used' in value || 'total' in value;
}
