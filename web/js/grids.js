/* Grids of 25 m cells (EPSG:5255, as the engine computes them) drawn on the web map (EPSG:3857): the heatmap computed
   here, the density layer and the "Planla" changes. A grid: {canvas (one pixel per cell), c0, r0 (its first column and
   row in the engine's grid), w, h, cell (m), tile (cells per drawn tile), edges (outline segments, optional)}. */
import { TM } from './engine.js';
import { state } from './shared.js';

// A colour of the page's CSS (a custom property such as --band-1, written #rrggbb) as one pixel of an ImageData's
// Uint32 view (little-endian: A B G R).
export function pixel(name) {
  const hex = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  const [r, g, b] = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16));
  return ((255 << 24) | (b << 16) | (g << 8) | r) >>> 0;
}

// A canvas of w x h pixels, transparent, then painted by paint(px), px a Uint32 view of its pixels. reuse: a canvas to
// draw on again, if any.
export function paintCanvas(reuse, w, h, paint) {
  const cv = reuse ?? document.createElement('canvas');
  cv.width = w; cv.height = h;
  const ctx = cv.getContext('2d'), img = ctx.createImageData(w, h);
  paint(new Uint32Array(img.data.buffer));
  ctx.putImageData(img, 0, 0);
  return cv;
}

// Draw a grid onto a 2D context. Inside a tile of T x T cells the projection is affine to well under a metre, so each
// tile is one transformed drawImage. toPixel([x, y]) turns an EPSG:3857 coordinate into a pixel of that context.
export function drawGrid(ctx, g, toPixel) {
  const m = state.engine.m, T = g.tile, cv = ctx.canvas;
  ctx.imageSmoothingEnabled = false;
  const px = (c, r) => toPixel(TM.to3857(m.origin[0] + (g.c0 + c) * g.cell, m.origin[1] - (g.r0 + r) * g.cell));
  for (let r = 0; r < g.h; r += T) for (let c = 0; c < g.w; c += T) {
    const p0 = px(c, r), p1 = px(c + T, r), p2 = px(c, r + T), p3 = px(c + T, r + T);
    const xs = [p0[0], p1[0], p2[0], p3[0]], ys = [p0[1], p1[1], p2[1], p3[1]];
    if (Math.max(...xs) < 0 || Math.min(...xs) > cv.width || Math.max(...ys) < 0 || Math.min(...ys) > cv.height) continue;
    ctx.setTransform((p1[0] - p0[0]) / T, (p1[1] - p0[1]) / T, (p2[0] - p0[0]) / T, (p2[1] - p0[1]) / T, p0[0], p0[1]);
    const w = Math.min(T + 1, g.w - c), h = Math.min(T + 1, g.h - r);   // one cell of overlap hides seams
    ctx.drawImage(g.canvas, c, r, w, h, 0, 0, w, h);
  }
  ctx.setTransform(1, 0, 0, 1, 0, 0);
}

// A map layer that draws the grid getGrid() returns (none: nothing), hidden at first.
export function gridLayer(zIndex, opacity, getGrid, className = 'ol-layer') {
  return new ol.layer.Image({ zIndex, className, opacity, visible: false, source: new ol.source.ImageCanvas({ ratio: 1,
    canvasFunction: (extent, resolution, pixelRatio, size) => {
      const cv = document.createElement('canvas');
      cv.width = size[0]; cv.height = size[1];
      const g = getGrid();
      if (!g) return cv;
      const ctx = cv.getContext('2d'), k = pixelRatio / resolution;
      drawGrid(ctx, g, ([x, y]) => [(x - extent[0]) * k, (extent[3] - y) * k]);
      // Outline of the changed cells (only where a cell is big enough on screen to tell it apart).
      if (g.edges && g.cell * k >= 2) {
        const path = new Path2D();
        for (let i = 0; i < g.edges.length; i += 4) {
          path.moveTo((g.edges[i] - extent[0]) * k, (extent[3] - g.edges[i + 1]) * k);
          path.lineTo((g.edges[i + 2] - extent[0]) * k, (extent[3] - g.edges[i + 3]) * k);
        }
        ctx.lineCap = 'round';
        ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 3 * pixelRatio; ctx.stroke(path);
        ctx.strokeStyle = '#1f1f1f'; ctx.lineWidth = 1.5 * pixelRatio; ctx.stroke(path);
      }
      return cv;
    } }) });
}
