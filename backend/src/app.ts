import express from 'express';
import cors from 'cors';
import uploadRouter from './routes/upload.routes.js';
import designRouter from './routes/design.routes.js';
import joistRouter  from './routes/joist.routes.js';

const app = express();
const PORT = process.env.PORT ?? 3001;

app.use(cors({ origin: 'http://localhost:5173' }));
app.use(express.json({ limit: '10mb' }));

app.use('/api/upload', uploadRouter);
app.use('/api/design', designRouter);
app.use('/api/joist',  joistRouter);

app.get('/api/health', (_req, res) => res.json({ status: 'ok', timestamp: new Date().toISOString() }));

app.listen(PORT, () => {
  console.log(`\n🏗  Plataforma Despiece Vigas — Backend`);
  console.log(`   Servidor: http://localhost:${PORT}`);
  console.log(`   API:      http://localhost:${PORT}/api\n`);
});

export default app;
