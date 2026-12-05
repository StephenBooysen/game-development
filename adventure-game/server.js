import { createApp } from './src/app.js';

const PORT = Number(process.env.PORT) || 3000;
const HOST = process.env.HOST || '127.0.0.1';

const app = createApp({ logger: process.env.LOG ? console.log : null });

app.listen(PORT, HOST, () => {
  console.log(`Scenewright running at http://${HOST === '0.0.0.0' ? 'localhost' : HOST}:${PORT}`);
  console.log(`  Play     http://localhost:${PORT}/play/five-nines`);
  console.log(`  Designer http://localhost:${PORT}/designer/five-nines`);
});
