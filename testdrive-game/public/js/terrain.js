// Terrain chunk meshes for OPEN ROAD: heights, normals, colours and UVs for one square of ground
// as plain typed arrays, so chunks can be built in a worker (see terrainworker.js). Pure JS.
import { vnoise, hash3, smooth } from './roads.js';

export const CHUNK = 256;            // chunk edge (m)
export const LOD_SP = [4, 8, 16, 32]; // vertex spacing for each level of detail (m)

// sRGB hex -> linear RGB (Three.js vertex colours are linear)
const lin = (hex) => {
  const v = parseInt(hex.slice(1), 16);
  return [(v >> 16) & 255, (v >> 8) & 255, v & 255].map((c) => {
    c /= 255;
    return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
  });
};
const PAL = {
  grassA: lin('#6b8a38'), grassB: lin('#94a34d'), forest: lin('#3e5a2b'), alpine: lin('#7f8b58'),
  rock: lin('#8e847b'), rockB: lin('#6c645d'), snow: lin('#eef2f6'), gravel: lin('#a89f8a'),
  fields: ['#c9b36a', '#8b6b47', '#5d8a33', '#aab95e', '#b99a56', '#76913f'].map(lin),
};

function mixInto(out, c, t) {
  out[0] += (c[0] - out[0]) * t;
  out[1] += (c[1] - out[1]) * t;
  out[2] += (c[2] - out[2]) * t;
}

// Ground colour: farmland patchwork in the flatlands, forest, rock on steep faces, snow up high.
export function terrainColor(x, z, h, ny, m, dEdge, seed, out) {
  const n1 = vnoise(x / 140, z / 140, seed + 51), n2 = vnoise(x / 31, z / 31, seed + 52);
  out[0] = PAL.grassA[0]; out[1] = PAL.grassA[1]; out[2] = PAL.grassA[2];
  mixInto(out, PAL.grassB, n1);
  if (m < 0.45) {
    const wx = x + 40 * Math.sin(z / 230), wz = z + 40 * Math.sin(x / 260);
    const f = hash3(Math.floor(wx / 160), Math.floor(wz / 120), seed + 53);
    if (f < 0.78) mixInto(out, PAL.fields[Math.floor((f / 0.78) * PAL.fields.length)], (1 - m / 0.45) * smooth(4, 12, dEdge));
  }
  if (m > 0.15) mixInto(out, h > 380 ? PAL.alpine : PAL.forest, smooth(0.15, 0.7, m) * 0.85);
  const rock = smooth(0.84, 0.66, ny);
  if (rock > 0) mixInto(out, n2 > 0.5 ? PAL.rock : PAL.rockB, rock);
  const line = 470 + (n1 - 0.5) * 140;
  const snow = smooth(line, line + 50, h) * smooth(0.45, 0.7, ny);
  if (snow > 0) mixInto(out, PAL.snow, snow);
  if (dEdge < 3) mixInto(out, PAL.gravel, smooth(3, 0.5, dEdge) * smooth(0.15, 0.5, m));
  const k = 0.92 + 0.16 * n2;
  out[0] *= k; out[1] *= k; out[2] *= k;
}

const tmpEdges = [];

// One chunk of ground at the given level of detail, with skirts that hide cracks between LODs.
// Positions are local to the chunk corner (ci * CHUNK, 0, cj * CHUNK).
export function buildChunkData(net, ci, cj, lod) {
  const sp = LOD_SP[lod], N = CHUNK / sp, V = N + 1, E = V + 2;
  const x0 = ci * CHUNK, z0 = cj * CHUNK;
  net.edgesNear(x0 + CHUNK / 2, z0 + CHUNK / 2, CHUNK * 0.71 + 260, tmpEdges); // roads that shape this chunk
  const H = new Float32Array(E * E), M = new Float32Array(V * V), DE = new Float32Array(V * V);
  const info = {};
  for (let r = 0; r < E; r++) {
    for (let c = 0; c < E; c++) {
      net.heightInfo(x0 + (c - 1) * sp, z0 + (r - 1) * sp, info);
      let h = info.h;
      // coarse triangles must not poke up through the road: hold the band beside it down to road level
      if (info.d > info.flat && info.d < info.flat + sp * 1.45 && h > info.ry) h = info.ry;
      H[r * E + c] = h;
      if (r >= 1 && r <= V && c >= 1 && c <= V) {
        const v = (r - 1) * V + (c - 1);
        M[v] = info.m;
        DE[v] = info.d - info.half;
      }
    }
  }
  const nv = V * V + 4 * V;
  const pos = new Float32Array(nv * 3), nor = new Float32Array(nv * 3), col = new Float32Array(nv * 3), uv = new Float32Array(nv * 2);
  const rgb = [0, 0, 0];
  for (let r = 0; r < V; r++) {
    for (let c = 0; c < V; c++) {
      const v = r * V + c, e = (r + 1) * E + (c + 1), h = H[e];
      let nx = H[e - 1] - H[e + 1], nz = H[e - E] - H[e + E], ny = 2 * sp;
      const l = Math.hypot(nx, ny, nz);
      nx /= l; ny /= l; nz /= l;
      pos[v * 3] = c * sp; pos[v * 3 + 1] = h; pos[v * 3 + 2] = r * sp;
      nor[v * 3] = nx; nor[v * 3 + 1] = ny; nor[v * 3 + 2] = nz;
      const wx = x0 + c * sp, wz = z0 + r * sp;
      terrainColor(wx, wz, h, ny, M[v], DE[v], net.seed, rgb);
      col[v * 3] = rgb[0]; col[v * 3 + 1] = rgb[1]; col[v * 3 + 2] = rgb[2];
      uv[v * 2] = wx / 20; uv[v * 2 + 1] = wz / 20;
    }
  }
  // skirts: each border vertex copied straight down
  const skirt = sp * 1.5 + 3;
  const border = (side, k) => (side === 0 ? k : side === 1 ? k * V + N : side === 2 ? N * V + k : k * V);
  for (let side = 0; side < 4; side++) {
    for (let k = 0; k < V; k++) {
      const src = border(side, k), dst = V * V + side * V + k;
      for (let a = 0; a < 3; a++) {
        pos[dst * 3 + a] = pos[src * 3 + a];
        nor[dst * 3 + a] = nor[src * 3 + a];
        col[dst * 3 + a] = col[src * 3 + a] * 0.8;
      }
      pos[dst * 3 + 1] -= skirt;
      uv[dst * 2] = uv[src * 2]; uv[dst * 2 + 1] = uv[src * 2 + 1];
    }
  }
  const idx = new Uint16Array(6 * N * N + 4 * N * 6);
  let q = 0;
  for (let r = 0; r < N; r++) {
    for (let c = 0; c < N; c++) {
      const a = r * V + c, b = a + 1, cc = a + V, d = cc + 1;
      idx[q++] = a; idx[q++] = cc; idx[q++] = b;
      idx[q++] = b; idx[q++] = cc; idx[q++] = d;
    }
  }
  for (let side = 0; side < 4; side++) {
    for (let k = 0; k < N; k++) {
      const t0 = border(side, k), t1 = border(side, k + 1);
      const s0 = V * V + side * V + k, s1 = s0 + 1;
      idx[q++] = t0; idx[q++] = s0; idx[q++] = t1;
      idx[q++] = t1; idx[q++] = s0; idx[q++] = s1;
    }
  }
  return { ci, cj, lod, pos, nor, col, uv, idx };
}
