import React from "react";

// Clear lens glass (ستايل علي): light blur, slight magnification, strong rim
// refraction with a chromatic split, crisp bright rim. Built as an SVG
// displacement filter used through CSS backdrop-filter.


const cache = new Map<string, { url: string; scale: number }>();

const sdfRRect = (px: number, py: number, w: number, h: number, r: number) => {
  const qx = Math.abs(px - w / 2) - (w / 2 - r);
  const qy = Math.abs(py - h / 2) - (h / 2 - r);
  const ox = Math.max(qx, 0);
  const oy = Math.max(qy, 0);
  return Math.hypot(ox, oy) + Math.min(Math.max(qx, qy), 0) - r;
};

const makeMap = (w: number, h: number, r: number, strength: number) => {
  const key = `${w}|${h}|${r}|${strength}`;
  const hit = cache.get(key);
  if (hit) return hit;
  const res = Math.max(w, h) > 700 ? 0.5 : 1;
  const mw = Math.max(2, Math.round(w * res));
  const mh = Math.max(2, Math.round(h * res));
  const band = Math.min(120, 0.3 * Math.min(w, h));
  const vx = new Float32Array(mw * mh);
  const vy = new Float32Array(mw * mh);
  let maxAbs = 1;
  for (let j = 0; j < mh; j++) {
    for (let i = 0; i < mw; i++) {
      const px = (i + 0.5) / res;
      const py = (j + 0.5) / res;
      const s = sdfRRect(px, py, w, h, r);
      let dx = 0;
      let dy = 0;
      if (s < 0) {
        const d = -s;
        const gx = sdfRRect(px + 1, py, w, h, r) - sdfRRect(px - 1, py, w, h, r);
        const gy = sdfRRect(px, py + 1, w, h, r) - sdfRRect(px, py - 1, w, h, r);
        const gl = Math.hypot(gx, gy) || 1;
        const nx = -gx / gl; // inward normal
        const ny = -gy / gl;
        const f = d < band ? Math.pow(1 - d / band, 1.8) : 0;
        dx = nx * f * band * strength + (w / 2 - px) * 0.06;
        dy = ny * f * band * strength + (h / 2 - py) * 0.06;
      }
      vx[j * mw + i] = dx;
      vy[j * mw + i] = dy;
      maxAbs = Math.max(maxAbs, Math.abs(dx), Math.abs(dy));
    }
  }
  const scale = maxAbs * 2;
  const c = document.createElement("canvas");
  c.width = mw;
  c.height = mh;
  const ctx = c.getContext("2d")!;
  const img = ctx.createImageData(mw, mh);
  for (let k = 0; k < mw * mh; k++) {
    img.data[k * 4] = Math.round((0.5 + vx[k] / scale) * 255);
    img.data[k * 4 + 1] = Math.round((0.5 + vy[k] / scale) * 255);
    img.data[k * 4 + 2] = 128;
    img.data[k * 4 + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  const out = { url: c.toDataURL("image/png"), scale };
  cache.set(key, out);
  return out;
};

const FW = 1080;
const FH = 1920;

// Glass that refracts a full-frame copy of `backdrop`, clipped to a rounded
// rect. No backdrop-filter, so renders are deterministic in headless Chrome.
export const Glass: React.FC<{
  id: string;
  x: number;
  y: number;
  w: number;
  h: number;
  radius?: number;
  strength?: number;
  opacity?: number;
  backdrop: React.ReactNode;
  children?: React.ReactNode;
}> = ({ id, x, y, w, h, radius = 40, strength = 0.85, opacity = 1, backdrop, children }) => {
  w = Math.max(4, Math.round(w));
  h = Math.max(4, Math.round(h));
  const r = Math.min(radius, w / 2, h / 2);
  const { url, scale } = makeMap(w, h, r, strength);
  const band = Math.min(120, 0.3 * Math.min(w, h));
  const k = Math.min(0.25, 4 / Math.max(10, band * strength));
  const fid = `g-${id}`;
  return (
    <div style={{ position: "absolute", left: 0, top: 0, width: FW, height: FH }}>
      <svg width={0} height={0} style={{ position: "absolute" }}>
        <filter id={fid} x={0} y={0} width={FW} height={FH} filterUnits="userSpaceOnUse"
          primitiveUnits="userSpaceOnUse" colorInterpolationFilters="sRGB">
          <feFlood floodColor="rgb(128,128,128)" result="neutral" />
          <feImage href={url} x={x} y={y} width={w} height={h} preserveAspectRatio="none" result="mi" />
          <feComposite in="mi" in2="neutral" operator="over" result="m" />
          <feGaussianBlur in="SourceGraphic" stdDeviation={2} result="b" />
          <feDisplacementMap in="b" in2="m" scale={scale * (1 + k)} xChannelSelector="R" yChannelSelector="G" result="dr" />
          <feDisplacementMap in="b" in2="m" scale={scale} xChannelSelector="R" yChannelSelector="G" result="dg" />
          <feDisplacementMap in="b" in2="m" scale={scale * (1 - k)} xChannelSelector="R" yChannelSelector="G" result="db" />
          <feColorMatrix in="dr" values="1 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 1 0" result="r" />
          <feColorMatrix in="dg" values="0 0 0 0 0  0 1 0 0 0  0 0 0 0 0  0 0 0 1 0" result="g" />
          <feColorMatrix in="db" values="0 0 0 0 0  0 0 0 0 0  0 0 1 0 0  0 0 0 1 0" result="bl" />
          <feComposite in="r" in2="g" operator="arithmetic" k2={1} k3={1} result="rg" />
          <feComposite in="rg" in2="bl" operator="arithmetic" k2={1} k3={1} result="rgb" />
          <feComponentTransfer in="rgb">
            <feFuncR type="linear" slope={1.02} />
            <feFuncG type="linear" slope={1.02} />
            <feFuncB type="linear" slope={1.02} />
          </feComponentTransfer>
        </filter>
      </svg>
      <div style={{ position: "absolute", inset: 0, opacity,
        clipPath: `inset(${y}px ${FW - x - w}px ${FH - y - h}px ${x}px round ${r}px)` }}>
        <div style={{ position: "absolute", inset: 0, filter: `url(#${fid})` }}>{backdrop}</div>
      </div>
      <div style={{ position: "absolute", left: x, top: y, width: w, height: h, opacity }}>
        <Rim id={fid} w={w} h={h} r={r} />
      </div>
      {children && <div style={{ position: "absolute", left: x, top: y, width: w, height: h }}>{children}</div>}
    </div>
  );
};

const Rim: React.FC<{ id: string; w: number; h: number; r: number }> = ({ id, w, h, r }) => {
  const ins = 7;
  return (
    <svg width={w} height={h} style={{ position: "absolute", left: 0, top: 0, overflow: "visible" }}>
      <defs>
        <linearGradient id={`${id}-rim`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#fff" stopOpacity={0.95} />
          <stop offset="0.45" stopColor="#fff" stopOpacity={0.35} />
          <stop offset="0.8" stopColor="#fff" stopOpacity={0.18} />
          <stop offset="1" stopColor="#fff" stopOpacity={0.5} />
        </linearGradient>
        <linearGradient id={`${id}-caus`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#fff" stopOpacity={0.1} />
          <stop offset="0.25" stopColor="#fff" stopOpacity={0} />
        </linearGradient>
        <linearGradient id={`${id}-glint`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0.7" stopColor="#fff" stopOpacity={0} />
          <stop offset="1" stopColor="#fff" stopOpacity={0.12} />
        </linearGradient>
        <linearGradient id={`${id}-sheen`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#fff" stopOpacity={0.07} />
          <stop offset="0.3" stopColor="#fff" stopOpacity={0} />
        </linearGradient>
      </defs>
      <rect x={0} y={0} width={w} height={h} rx={r} fill={`url(#${id}-sheen)`} />
      <rect x={ins} y={ins} width={w - 2 * ins} height={h - 2 * ins} rx={Math.max(0, r - ins)}
        fill="none" stroke={`url(#${id}-caus)`} strokeWidth={1.5} />
      <rect x={3} y={3} width={w - 6} height={h - 6} rx={Math.max(0, r - 3)}
        fill="none" stroke={`url(#${id}-glint)`} strokeWidth={3} />
      <rect x={0.6} y={0.6} width={w - 1.2} height={h - 1.2} rx={r}
        fill="none" stroke={`url(#${id}-rim)`} strokeWidth={1.2} />
    </svg>
  );
};
