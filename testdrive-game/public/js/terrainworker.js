// Builds OPEN ROAD terrain chunks off the main thread. The worker keeps its own copy of the road
// network: it is a pure function of the seed, so it matches the one the game drives on exactly.
import { RoadNetwork } from './roads.js';
import { buildChunkData, CHUNK } from './terrain.js';

let net = null;
let built = 0;

self.onmessage = (ev) => {
  const m = ev.data;
  if (m.type === 'init') {
    net = new RoadNetwork(m.seed);
    return;
  }
  if (m.type === 'chunk' && net) {
    const d = buildChunkData(net, m.ci, m.cj, m.lod);
    d.id = m.id;
    self.postMessage(d, [d.pos.buffer, d.nor.buffer, d.col.buffer, d.uv.buffer, d.idx.buffer]);
    if (++built % 40 === 0) net.evict((m.ci + 0.5) * CHUNK, (m.cj + 0.5) * CHUNK, 5000);
  }
};
