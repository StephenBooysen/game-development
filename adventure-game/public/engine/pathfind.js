// Grid pathfinding over a scene's walk area (polygon minus blockers).
// The area is rasterised into CELL-px cells; A* with 8-neighbour moves and
// an octile heuristic finds a path, then line-of-sight smoothing removes
// the staircase. DOM-free.

import { inWalkArea } from '../shared/geometry.js';

export const CELL = 2;

export function buildGrid(walkArea, width = 320, height = 200, cell = CELL) {
  const cols = Math.ceil(width / cell);
  const rows = Math.ceil(height / cell);
  const walk = new Uint8Array(cols * rows);
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      if (inWalkArea(walkArea, c * cell + cell / 2, r * cell + cell / 2)) walk[r * cols + c] = 1;
    }
  }
  return { cols, rows, cell, walk };
}

const toCell = (g, x, y) => [
  Math.max(0, Math.min(g.cols - 1, Math.floor(x / g.cell))),
  Math.max(0, Math.min(g.rows - 1, Math.floor(y / g.cell))),
];
const center = (g, c, r) => ({ x: c * g.cell + g.cell / 2, y: r * g.cell + g.cell / 2 });

export function isWalkable(g, x, y) {
  if (x < 0 || y < 0) return false;
  const c = Math.floor(x / g.cell);
  const r = Math.floor(y / g.cell);
  if (c >= g.cols || r >= g.rows) return false;
  return g.walk[r * g.cols + c] === 1;
}

/** Nearest walkable point to (x, y); returns the point itself when walkable. */
export function nearestWalkable(g, x, y) {
  if (isWalkable(g, x, y)) return { x, y };
  const [c0, r0] = toCell(g, x, y);
  let best = null;
  let bestD = Infinity;
  for (let r = 0; r < g.rows; r++) {
    for (let c = 0; c < g.cols; c++) {
      if (!g.walk[r * g.cols + c]) continue;
      const d = (c - c0) * (c - c0) + (r - r0) * (r - r0);
      if (d < bestD) { bestD = d; best = [c, r]; }
    }
  }
  return best ? center(g, best[0], best[1]) : null;
}

/** Bresenham walk between two cells; true if every cell is walkable. */
function lineOfSight(g, c0, r0, c1, r1) {
  let dx = Math.abs(c1 - c0), dy = -Math.abs(r1 - r0);
  const sx = c0 < c1 ? 1 : -1, sy = r0 < r1 ? 1 : -1;
  let err = dx + dy;
  for (;;) {
    if (!g.walk[r0 * g.cols + c0]) return false;
    if (c0 === c1 && r0 === r1) return true;
    const e2 = 2 * err;
    if (e2 >= dy) { err += dy; c0 += sx; }
    if (e2 <= dx) { err += dx; r0 += sy; }
  }
}

// Binary min-heap keyed by f-score.
class Heap {
  constructor() { this.items = []; }
  get size() { return this.items.length; }
  push(node, f) {
    const a = this.items;
    a.push([f, node]);
    let i = a.length - 1;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (a[p][0] <= a[i][0]) break;
      [a[p], a[i]] = [a[i], a[p]];
      i = p;
    }
  }
  pop() {
    const a = this.items;
    const top = a[0];
    const last = a.pop();
    if (a.length) {
      a[0] = last;
      let i = 0;
      for (;;) {
        const l = 2 * i + 1, r = l + 1;
        let m = i;
        if (l < a.length && a[l][0] < a[m][0]) m = l;
        if (r < a.length && a[r][0] < a[m][0]) m = r;
        if (m === i) break;
        [a[m], a[i]] = [a[i], a[m]];
        i = m;
      }
    }
    return top[1];
  }
}

/**
 * Path from `from` to `to` (logical pixels). Both ends snap to the walk area.
 * Returns an array of waypoints (excluding the start), possibly empty.
 */
export function findPath(g, from, to) {
  const start = nearestWalkable(g, from.x, from.y);
  const goal = nearestWalkable(g, to.x, to.y);
  if (!start || !goal) return [];
  const [sc, sr] = toCell(g, start.x, start.y);
  const [gc, gr] = toCell(g, goal.x, goal.y);
  if (sc === gc && sr === gr) return [goal];
  if (lineOfSight(g, sc, sr, gc, gr)) return [goal];

  const N = g.cols * g.rows;
  const gScore = new Float32Array(N).fill(Infinity);
  const came = new Int32Array(N).fill(-1);
  const closed = new Uint8Array(N);
  const startIdx = sr * g.cols + sc;
  const goalIdx = gr * g.cols + gc;
  const h = (c, r) => {
    const dx = Math.abs(c - gc), dy = Math.abs(r - gr);
    return dx + dy + (Math.SQRT2 - 2) * Math.min(dx, dy);
  };
  const heap = new Heap();
  gScore[startIdx] = 0;
  heap.push(startIdx, h(sc, sr));
  const dirs = [[1, 0, 1], [-1, 0, 1], [0, 1, 1], [0, -1, 1], [1, 1, Math.SQRT2], [1, -1, Math.SQRT2], [-1, 1, Math.SQRT2], [-1, -1, Math.SQRT2]];
  let found = false;
  while (heap.size) {
    const cur = heap.pop();
    if (closed[cur]) continue;
    if (cur === goalIdx) { found = true; break; }
    closed[cur] = 1;
    const c = cur % g.cols, r = (cur / g.cols) | 0;
    for (const [dc, dr, cost] of dirs) {
      const nc = c + dc, nr = r + dr;
      if (nc < 0 || nr < 0 || nc >= g.cols || nr >= g.rows) continue;
      const ni = nr * g.cols + nc;
      if (!g.walk[ni] || closed[ni]) continue;
      // no corner cutting through blocked cells
      if (dc && dr && (!g.walk[r * g.cols + nc] || !g.walk[nr * g.cols + c])) continue;
      const tentative = gScore[cur] + cost;
      if (tentative < gScore[ni]) {
        gScore[ni] = tentative;
        came[ni] = cur;
        heap.push(ni, tentative + h(nc, nr));
      }
    }
  }
  if (!found) return [];

  const cells = [];
  for (let i = goalIdx; i !== -1; i = came[i]) cells.push(i);
  cells.reverse();

  // String-pulling: keep a waypoint only when line of sight breaks.
  const out = [];
  let anchor = cells[0];
  for (let i = 1; i < cells.length; i++) {
    const a = anchor, b = cells[i];
    if (!lineOfSight(g, a % g.cols, (a / g.cols) | 0, b % g.cols, (b / g.cols) | 0)) {
      const prev = cells[i - 1];
      out.push(center(g, prev % g.cols, (prev / g.cols) | 0));
      anchor = prev;
    }
  }
  out.push(goal);
  return out;
}
