import express from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));

export const app = express();
// Serve Three.js straight from node_modules so the browser can import it via an import map.
app.use('/vendor/three', express.static(path.join(here, 'node_modules/three/build')));
app.use(express.static(path.join(here, 'public')));

// Only listen when run directly (`node server.js`), not when imported by tests.
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const port = process.env.PORT || 3000;
  app.listen(port, () => console.log(`Canyon Run ready at http://localhost:${port}`));
}
