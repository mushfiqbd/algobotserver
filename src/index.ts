import 'dotenv/config';
import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import morgan from 'morgan';

import marketDataRouter from './routes/marketData.js';
import symbolsRouter from './routes/symbols.js';
import accountBalanceRouter from './routes/accountBalance.js';
import tradingViewRouter from './routes/tradingview.js';
import { errorHandler } from './middleware/errorHandler.js';

const app = express();

app.use(cors());
app.use(helmet());
app.use(express.json({ limit: '1mb' }));
app.use(morgan('dev'));

app.use('/api/market-data', marketDataRouter);
app.use('/api/symbols', symbolsRouter);
app.use('/api/account-balance', accountBalanceRouter);
app.use('/api/tradingview', tradingViewRouter);

app.get('/health', (_req, res) => {
  res.json({ status: 'ok', timestamp: Date.now() });
});

app.use(errorHandler);

const PORT = Number(process.env.PORT) || 4000;

app.listen(PORT, () => {
  console.log(`[Server] Listening on port ${PORT}`);
});

