import React, { useEffect, useState } from "react";
import {
  AbsoluteFill,
  Audio,
  Img,
  OffthreadVideo,
  Sequence,
  continueRender,
  delayRender,
  random,
  staticFile,
  useCurrentFrame,
} from "remotion";
import { CameraMotionBlur } from "@remotion/motion-blur";
import "@fontsource/ibm-plex-sans-arabic/300.css";
import "@fontsource/ibm-plex-sans-arabic/700.css";
import edl from "../edl.json";
import { Glass } from "./glass";

// ───────── constants ─────────
const W = 1080;
const H = 1920;
const FONT = '"IBM Plex Sans Arabic"';
const GREEN = "#6BFF1F";
const GREEN_GRAD = "linear-gradient(180deg,#E4FFC9 0%,#8CFF45 45%,#3FCB0A 100%)";
const SRC_W = 1060; // graded crop of the screen recording
const SRC_H = 945;
const CARD = { x: 90, y: 690, w: 900, h: 802, r: 44 };
const S0 = CARD.w / SRC_W;
const CAP_CY = 495;
const SHADOW = "0 2px 2.5px rgba(0,0,0,.55), 0 6px 11px rgba(0,0,0,.65)";

type Section = (typeof edl.sections)[number] & { thin2?: string; endCard?: boolean; thin?: string; bold?: string };
const SECTIONS = edl.sections as Section[];
type Kind = "circle" | "zoom" | "whip" | "slab" | "spin" | "leak";
const TRANS = edl.transitions as { at: number; kind: Kind }[];
const WIN: Record<Kind, [number, number]> = {
  circle: [9, 9], zoom: [5, 7], whip: [4, 6], slab: [5, 5], spin: [5, 7], leak: [8, 8],
};

// ───────── easing ─────────
const clamp = (x: number, a = 0, b = 1) => Math.min(b, Math.max(a, x));
const inExpo = (x: number) => (x <= 0 ? 0 : Math.pow(2, 10 * x - 10));
const outExpo = (x: number) => (x >= 1 ? 1 : 1 - Math.pow(2, -10 * x));
const inOutQuint = (x: number) => (x < 0.5 ? 16 * x ** 5 : 1 - Math.pow(-2 * x + 2, 5) / 2);
const inOutCubic = (x: number) => (x < 0.5 ? 4 * x ** 3 : 1 - Math.pow(-2 * x + 2, 3) / 2);
const outCubic = (x: number) => 1 - Math.pow(1 - x, 3);
const inCubic = (x: number) => x ** 3;
const outBack = (x: number, c1 = 1.70158) => {
  const c3 = c1 + 1;
  return 1 + c3 * Math.pow(x - 1, 3) + c1 * Math.pow(x - 1, 2);
};
const smooth = (x: number) => x * x * (3 - 2 * x);

// ───────── text measuring (after fonts are loaded) ─────────
let mctx: CanvasRenderingContext2D | null = null;
const measure = (text: string, weight: number, size: number) => {
  if (!mctx) mctx = document.createElement("canvas").getContext("2d");
  mctx!.font = `${weight} ${size}px ${FONT}`;
  mctx!.direction = "rtl";
  return mctx!.measureText(text).width;
};

// ───────── caption: thin lead + huge bold keyword on clear glass ─────────
const Words: React.FC<{
  text: string; weight: number; size: number; t: number; startIdx: number; accent?: boolean; lh: number;
}> = ({ text, weight, size, t, startIdx, accent, lh }) => {
  const words = text.split(" ");
  return (
    <div style={{ display: "flex", flexDirection: "row", direction: "rtl", justifyContent: "center",
      gap: size * 0.26, height: lh, alignItems: "center" }}>
      {words.map((w, i) => {
        const tw = (t - 4 - (startIdx + i) * 2.25) / 12; // 0.12s delay, 0.075s stagger
        const p = outCubic(clamp(tw));
        const common: React.CSSProperties = {
          display: "inline-block", fontFamily: FONT, fontWeight: weight, fontSize: size, lineHeight: 1,
          transform: `translateY(${(1 - p) * 50}px) scale(${0.92 + 0.08 * p})`, opacity: clamp(tw * 1.6),
          whiteSpace: "nowrap",
        };
        return accent ? (
          <span key={i} style={{ ...common, filter: "drop-shadow(0 2px 1.2px rgba(0,0,0,.5)) drop-shadow(0 6px 6px rgba(0,0,0,.45))" }}>
            <span style={{ background: GREEN_GRAD, WebkitBackgroundClip: "text", backgroundClip: "text", color: "transparent", padding: "0.12em 0.04em" }}>{w}</span>
          </span>
        ) : (
          <span key={i} style={{ ...common, color: "white", textShadow: SHADOW }}>{w}</span>
        );
      })}
    </div>
  );
};

const Caption: React.FC<{ sec: Section; idx: number; f: number }> = ({ sec, idx, f }) => {
  if (!sec.thin || !sec.bold) return null;
  const tIn = sec.start + 3;
  const tOutEnd = sec.end - 9;
  const tOut = tOutEnd - 7;
  if (f < tIn || f >= tOutEnd) return null;
  const t = f - tIn;
  const thinSize = 72;
  const boldW0 = measure(sec.bold, 700, 140);
  const boldSize = Math.min(140, (140 * 800) / boldW0);
  const thinW = measure(sec.thin, 300, thinSize);
  const boldW = measure(sec.bold, 700, boldSize);
  const lhThin = 86;
  const lhBold = boldSize * 1.1;
  const cw = Math.max(thinW, boldW) + 170;
  const ch = lhThin + lhBold + 110;
  // open: ease-out-back from 40%/50%, then liquid wobble
  const ts = t / 30;
  const o = clamp(t / 10);
  let sx = 0.4 + 0.6 * outBack(o, 1.5);
  let sy = 0.5 + 0.5 * outBack(o, 1.5);
  if (o >= 1) {
    const wob = 0.05 * Math.exp(-(ts - 1 / 3) / 0.3) * Math.sin(20 * (ts - 1 / 3));
    sx = 1 + wob;
    sy = 1 - wob;
  }
  // out: rise 60px + fade, card shrinks 15%
  const q = clamp((f - tOut) / 7);
  const qe = outCubic(q);
  const shrink = 1 - 0.15 * qe;
  const op = 1 - q;
  return (
    <div style={{ position: "absolute", left: 0, top: 0, width: W, height: H, transform: `translateY(${-60 * qe}px)` }}>
      <Glass id={`cap${idx}`} x={(W - cw * sx * shrink) / 2} y={CAP_CY - (ch * sy * shrink) / 2} w={cw * sx * shrink}
        h={ch * sy * shrink} radius={90} strength={0.85} opacity={op} backdrop={<Backdrop f={f} />} />
      <div style={{ position: "absolute", left: 0, width: W, top: CAP_CY - (lhThin + lhBold) / 2, opacity: op }}>
        <Words text={sec.thin} weight={300} size={thinSize} t={t} startIdx={0} lh={lhThin} />
        <Words text={sec.bold} weight={700} size={boldSize} t={t} startIdx={sec.thin.split(" ").length} accent lh={lhBold} />
      </div>
    </div>
  );
};

// ───────── one section = screen card (+ caption) ─────────
const subShot = (sec: Section, f: number) => {
  const b = [sec.start, ...sec.cuts, sec.end];
  let k = 0;
  for (let j = 0; j < b.length - 1; j++) if (f >= b[j]) k = j;
  k = Math.min(k, b.length - 2);
  return { k, b0: b[k], b1: b[k + 1] };
};

const shakeAt = (f: number, events: number[]) => {
  let dx = 0, dy = 0, rot = 0;
  for (const e of events) {
    const t = f - e;
    if (t >= 0 && t < 6) {
      const a = Math.exp(-t / 1.8);
      const ang = random(`sh${e}`) * Math.PI * 2;
      const sgn = t % 2 === 0 ? 1 : -1;
      dx += 10 * a * Math.cos(ang) * sgn;
      dy += 10 * a * Math.sin(ang) * sgn;
      rot += 0.6 * a * sgn * (random(`r${e}`) > 0.5 ? 1 : -1);
    }
  }
  return { dx, dy, rot };
};

let subCounter: number[] = [];
const subBase = (idx: number) => {
  if (!subCounter.length) {
    let n = 0;
    subCounter = SECTIONS.map((s) => { const v = n; n += s.cuts.length + 1; return v; });
  }
  return subCounter[idx];
};

const Layer: React.FC<{ idx: number }> = ({ idx }) => {
  const f = useCurrentFrame();
  const sec = SECTIONS[idx];
  const { k, b0, b1 } = subShot(sec, f);
  const punch = sec.endCard ? 1 : k % 2 === 0 ? 1 : 1.4;
  const u = (f - b0) / (b1 - b0);
  const dir = (subBase(idx) + k) % 2 === 0;
  const push = dir ? 1 + 0.08 * u : 1.08 - 0.08 * u;
  let bump = 1;
  if (k > 0) {
    const tb = f - sec.cuts[k - 1];
    if (tb >= 0 && tb < 5) bump = 1 + 0.07 * (1 - outCubic(tb / 5));
  }
  const Z = punch * push * bump;
  const [sxp, syp] = sec.subj;
  const tx = S0 * sxp * (1 - Z);
  const ty = S0 * syp * (1 - Z);
  const sh = shakeAt(f, [...(idx > 0 ? [sec.start] : []), ...sec.cuts]);
  let cardFilter = "none";
  if (sec.endCard) {
    const e = clamp((f - sec.start) / 20);
    cardFilter = `brightness(${1 - 0.75 * e}) saturate(${1 - 0.7 * e}) blur(${6 * e}px)`;
  }
  const PAD = 20;
  return (
    <AbsoluteFill>
      <div style={{
        position: "absolute", left: CARD.x, top: CARD.y, width: CARD.w, height: CARD.h, borderRadius: CARD.r,
        overflow: "hidden", background: "#fff",
        transform: `translate(${sh.dx}px, ${sh.dy}px) rotate(${sh.rot}deg)`,
        boxShadow: "0 40px 90px rgba(0,0,0,.55), 0 0 0 1.5px rgba(255,255,255,.18), 0 0 60px rgba(107,255,31,.12)",
        filter: cardFilter,
      }}>
        <div style={{ position: "absolute", left: 0, top: 0, width: SRC_W, height: SRC_H, transformOrigin: "0 0",
          transform: `translate(${tx}px, ${ty}px) scale(${S0 * Z})` }}>
          <Sequence from={sec.start - PAD} durationInFrames={sec.end - sec.start + 2 * PAD} layout="none">
            <OffthreadVideo src={staticFile("intro_crop.mp4")} startFrom={Math.round(sec.src * 30) - PAD} muted
              style={{ width: SRC_W, height: SRC_H, display: "block" }} />
          </Sequence>
        </div>
      </div>
      <Caption sec={sec} idx={idx} f={f} />
    </AbsoluteFill>
  );
};

// ───────── background, rings, dome ─────────
const Background: React.FC<{ f: number }> = ({ f }) => {
  const bx = 540 + Math.sin(f / 70) * 120;
  const by = 520 + Math.cos(f / 90) * 80;
  return (
    <AbsoluteFill style={{
      background: `radial-gradient(520px 520px at ${bx}px ${by}px, rgba(107,255,31,.22), rgba(107,255,31,0) 70%),
        radial-gradient(700px 600px at ${980 - bx * 0.3}px 1700px, rgba(40,140,20,.25), rgba(0,0,0,0) 70%),
        radial-gradient(1200px 1400px at 540px 900px, #0d1a0c 0%, #050806 70%)`,
    }} />
  );
};

const Ring: React.FC<{ cx: number; cy: number; r: number; f: number; ph: number }> = ({ cx, cy, r, f, ph }) => {
  const x = cx + Math.sin(f / 80 + ph) * 22;
  const y = cy + Math.cos(f / 95 + ph) * 18;
  const id = `ring${r}${Math.round(cx)}`;
  return (
    <svg width={W} height={H} style={{ position: "absolute", left: 0, top: 0 }}>
      <defs>
        <linearGradient id={id} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#fff" stopOpacity={0.85} />
          <stop offset="0.4" stopColor="#fff" stopOpacity={0.45} />
          <stop offset="1" stopColor="#fff" stopOpacity={0.3} />
        </linearGradient>
        <filter id={`${id}b`}><feGaussianBlur stdDeviation={14} /></filter>
      </defs>
      <circle cx={x} cy={y} r={r} fill="none" stroke="#fff" strokeOpacity={0.25} strokeWidth={8} filter={`url(#${id}b)`} />
      <circle cx={x} cy={y} r={r} fill="none" stroke={`url(#${id})`} strokeWidth={3} />
    </svg>
  );
};

const Backdrop: React.FC<{ f: number }> = ({ f }) => (
  <AbsoluteFill>
    <Background f={f} />
    <Ring cx={930} cy={330} r={250} f={f} ph={0} />
    <Ring cx={930} cy={330} r={300} f={f} ph={0.6} />
    <Ring cx={150} cy={1620} r={250} f={f} ph={2} />
    <Ring cx={150} cy={1620} r={300} f={f} ph={2.6} />
  </AbsoluteFill>
);

// what sits behind the end-card CTA: backdrop + the dimmed screen card + logo glow
const EndBackdrop: React.FC<{ f: number }> = ({ f }) => (
  <AbsoluteFill>
    <Backdrop f={f} />
    <Layer idx={SECTIONS.length - 1} />
  </AbsoluteFill>
);

const Dome: React.FC<{ f: number }> = ({ f }) => {
  const c0 = TRANS[0].at; // lands with the circle wipe
  const c1 = TRANS[1].at; // sinks before the next transition
  if (f < c0 || f >= c1) return null;
  const R = 1500;
  const upTop = 1520;
  let top: number;
  if (f < c0 + 10) top = H + 40 - (H + 40 - upTop) * outBack((f - c0) / 10, 1.3);
  else if (f >= c1 - 10) top = upTop + (H + 40 - upTop) * inCubic((f - (c1 - 10)) / 10);
  else top = upTop;
  const tw = f - (c0 + 10);
  const wob = tw >= 0 && tw < 10 ? 14 * Math.exp(-tw / 4) * Math.sin(tw * 1.6) : 0;
  return (
    <div style={{
      position: "absolute", left: W / 2 - R, top: top + wob, width: 2 * R, height: 2 * R, borderRadius: "50%",
      background: "radial-gradient(circle at 50% 0%, #9BFF5C 0%, #4BD612 6%, #1F7A06 14%, #0B2E04 26%)",
      boxShadow: "inset 0 1.5px 0 rgba(255,255,255,.9), 0 -20px 80px rgba(107,255,31,.35)",
      transform: `scaleX(${1 + wob / 400})`,
    }} />
  );
};

// ───────── brand pill ─────────
const BrandPill: React.FC<{ f: number }> = ({ f }) => {
  const endAt = TRANS[TRANS.length - 1].at;
  const t = (f - 9) / 14;
  if (t < 0) return null;
  const y = -140 + (205 + 140) * outBack(clamp(t), 1.6);
  const spin = 180 * (1 - outCubic(clamp(t * 1.2)));
  const q = clamp((f - endAt + 6) / 8);
  const w = 360, h = 96;
  return (
    <div style={{ position: "absolute", left: 0, top: 0, width: W, height: H, transform: `translateY(${-60 * q}px)` }}>
      <Glass id="pill" x={(W - w) / 2} y={y} w={w} h={h} radius={48} strength={0.85} opacity={1 - q}
        backdrop={<Backdrop f={f} />}>
        <div style={{ position: "absolute", inset: 0, display: "flex", direction: "rtl", alignItems: "center",
          justifyContent: "center", gap: 18, opacity: 1 - q }}>
          <Img src={staticFile("logo.png")} style={{ width: 66, height: 66, objectFit: "contain", transform: `rotate(${spin}deg)` }} />
          <span style={{ fontFamily: FONT, fontWeight: 700, fontSize: 40, color: "white", textShadow: SHADOW }}>علي عباس</span>
        </div>
      </Glass>
    </div>
  );
};

// ───────── end card ─────────
const EndCard: React.FC<{ f: number }> = ({ f }) => {
  const s = TRANS[TRANS.length - 1].at + 4;
  if (f < s) return null;
  const t = f - s;
  const lp = clamp(t / 16);
  const logoScale = outBack(lp, 2.2);
  const logoRot = -160 * (1 - outCubic(lp));
  const beat = (f % 15) / 15;
  const pulse = 1 + 0.35 * Math.exp(-beat * 4);
  const tc = t - 14;
  const cw = 640, ch = 300;
  const o = clamp(tc / 10);
  const sx = 0.4 + 0.6 * outBack(o, 1.5);
  const sy = 0.5 + 0.5 * outBack(o, 1.5);
  const az = clamp((t - 34) / 12);
  return (
    <AbsoluteFill>
      <div style={{ position: "absolute", left: 540 - 420, top: 700 - 420, width: 840, height: 840, borderRadius: "50%",
        background: "radial-gradient(circle, rgba(107,255,31,.55) 0%, rgba(107,255,31,.18) 35%, rgba(107,255,31,0) 65%)",
        opacity: lp * 0.9, transform: `scale(${pulse})` }} />
      <Img src={staticFile("logo.png")} style={{ position: "absolute", left: 540 - 190, top: 700 - 194, width: 380, height: 388,
        transform: `scale(${logoScale}) rotate(${logoRot}deg)`, filter: "drop-shadow(0 8px 20px rgba(0,0,0,.6))" }} />
      {tc >= 0 && (
        <>
          <Glass id="cta" x={(W - cw * sx) / 2} y={1150 - (ch * sy) / 2} w={cw * sx} h={ch * sy} radius={90}
            strength={0.85} backdrop={<EndBackdrop f={f} />} />
          <div style={{ position: "absolute", left: 0, width: W, top: 1150 - (86 + 165) / 2 }}>
            <Words text="سجّل بالكورس" weight={300} size={72} t={tc} startIdx={0} lh={86} />
            <Words text="هسه" weight={700} size={150} t={tc} startIdx={2} accent lh={165} />
          </div>
        </>
      )}
      <Img src={staticFile("acadzone.png")} style={{ position: "absolute", left: 540 - 130, top: 1360, width: 260,
        opacity: az * 0.9, transform: `translateY(${(1 - outCubic(az)) * 30}px)` }} />
    </AbsoluteFill>
  );
};


// Full-frame lens: the refraction map is computed in frame coordinates, so a
// lens that runs off-frame still refracts correctly (backdrop-filter does not).
type LensShape = { kind: "circle"; cx: number; cy: number; R: number } | { kind: "bar"; xc: number; w: number; deg: number };
const lensSdf = (sh: LensShape) => {
  if (sh.kind === "circle") return (x: number, y: number) => Math.hypot(x - sh.cx, y - sh.cy) - sh.R;
  const a = (sh.deg * Math.PI) / 180;
  const c = Math.cos(a), sn = Math.sin(a);
  return (x: number, y: number) => {
    const lx = (x - sh.xc) * c + (y - 960) * sn; // local x across the bar
    return Math.abs(lx) - sh.w / 2;
  };
};
const frameMap = (sh: LensShape, strength: number) => {
  const sdf = lensSdf(sh);
  const res = 0.5, mw = W * res, mh = H * res;
  const band = sh.kind === "circle" ? 120 : Math.min(120, 0.3 * sh.w);
  const vx = new Float32Array(mw * mh), vy = new Float32Array(mw * mh);
  let maxAbs = 1;
  for (let j = 0; j < mh; j++) for (let i = 0; i < mw; i++) {
    const x = (i + 0.5) / res, y = (j + 0.5) / res;
    const sd = sdf(x, y);
    if (sd >= 0) continue;
    const gx = sdf(x + 1, y) - sdf(x - 1, y), gy = sdf(x, y + 1) - sdf(x, y - 1);
    const gl = Math.hypot(gx, gy) || 1;
    const d = -sd, fct = d < band ? Math.pow(1 - d / band, 1.8) : 0;
    let dx = (-gx / gl) * fct * band * strength, dy = (-gy / gl) * fct * band * strength;
    if (sh.kind === "circle") { dx += (sh.cx - x) * 0.06; dy += (sh.cy - y) * 0.06; }
    vx[j * mw + i] = dx; vy[j * mw + i] = dy;
    maxAbs = Math.max(maxAbs, Math.abs(dx), Math.abs(dy));
  }
  const scale = maxAbs * 2;
  const cv = document.createElement("canvas"); cv.width = mw; cv.height = mh;
  const ctx = cv.getContext("2d")!; const img = ctx.createImageData(mw, mh);
  for (let k = 0; k < mw * mh; k++) {
    img.data[k * 4] = Math.round((0.5 + vx[k] / scale) * 255);
    img.data[k * 4 + 1] = Math.round((0.5 + vy[k] / scale) * 255);
    img.data[k * 4 + 2] = 128; img.data[k * 4 + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  return { url: cv.toDataURL("image/png"), scale, band };
};
const FrameLens: React.FC<{ id: string; shape: LensShape; strength: number; children: React.ReactNode }> = ({ id, shape, strength, children }) => {
  const { url, scale, band } = frameMap(shape, strength);
  const k = Math.min(0.25, 4 / Math.max(10, band * strength));
  let clip: string;
  let rim: React.ReactNode;
  if (shape.kind === "circle") {
    clip = `circle(${shape.R}px at ${shape.cx}px ${shape.cy}px)`;
    rim = (
      <>
        <circle cx={shape.cx} cy={shape.cy} r={shape.R - 2} fill="none" stroke="#fff" strokeOpacity={0.22} strokeWidth={10} filter={`url(#${id}-glow)`} />
        <circle cx={shape.cx} cy={shape.cy} r={shape.R - 7} fill="none" stroke="#fff" strokeOpacity={0.12} strokeWidth={1.5} />
        <circle cx={shape.cx} cy={shape.cy} r={shape.R - 0.8} fill="none" stroke={`url(#${id}-rim)`} strokeWidth={2} />
      </>
    );
  } else {
    const a = (shape.deg * Math.PI) / 180, c = Math.cos(a), sn = Math.sin(a);
    const pt = (lx: number, ly: number) => `${shape.xc + lx * c - ly * sn}px ${960 + lx * sn + ly * c}px`;
    const L = 1400, hw = shape.w / 2;
    clip = `polygon(${pt(-hw, -L)}, ${pt(hw, -L)}, ${pt(hw, L)}, ${pt(-hw, L)})`;
    rim = (
      <g transform={`rotate(${shape.deg} ${shape.xc} 960)`}>
        <line x1={shape.xc - hw + 0.7} y1={-500} x2={shape.xc - hw + 0.7} y2={2400} stroke="#fff" strokeOpacity={0.85} strokeWidth={1.4} />
        <line x1={shape.xc + hw - 0.7} y1={-500} x2={shape.xc + hw - 0.7} y2={2400} stroke="#fff" strokeOpacity={0.35} strokeWidth={1.4} />
        <line x1={shape.xc - hw + 7} y1={-500} x2={shape.xc - hw + 7} y2={2400} stroke="#fff" strokeOpacity={0.1} strokeWidth={1.5} />
      </g>
    );
  }
  return (
    <>
      <svg width={0} height={0} style={{ position: "absolute" }}>
        <filter id={id} x={0} y={0} width={W} height={H} filterUnits="userSpaceOnUse" primitiveUnits="userSpaceOnUse" colorInterpolationFilters="sRGB">
          <feGaussianBlur in="SourceGraphic" stdDeviation={2} result="b" />
          <feImage href={url} x={0} y={0} width={W} height={H} preserveAspectRatio="none" result="m" />
          <feDisplacementMap in="b" in2="m" scale={scale * (1 + k)} xChannelSelector="R" yChannelSelector="G" result="dr" />
          <feDisplacementMap in="b" in2="m" scale={scale} xChannelSelector="R" yChannelSelector="G" result="dg" />
          <feDisplacementMap in="b" in2="m" scale={scale * (1 - k)} xChannelSelector="R" yChannelSelector="G" result="db" />
          <feColorMatrix in="dr" values="1 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 1 0" result="r" />
          <feColorMatrix in="dg" values="0 0 0 0 0  0 1 0 0 0  0 0 0 0 0  0 0 0 1 0" result="g" />
          <feColorMatrix in="db" values="0 0 0 0 0  0 0 0 0 0  0 0 1 0 0  0 0 0 1 0" result="bl" />
          <feComposite in="r" in2="g" operator="arithmetic" k2={1} k3={1} result="rg" />
          <feComposite in="rg" in2="bl" operator="arithmetic" k2={1} k3={1} />
        </filter>
      </svg>
      <AbsoluteFill style={{ clipPath: clip }}>
        <AbsoluteFill style={{ filter: `url(#${id})` }}>
          <Background f={useCurrentFrame()} />
          {children}
        </AbsoluteFill>
      </AbsoluteFill>
      <svg width={W} height={H} style={{ position: "absolute", left: 0, top: 0 }}>
        <defs>
          <linearGradient id={`${id}-rim`} x1="0" y1="0" x2="1" y2="1">
            <stop offset="0" stopColor="#fff" stopOpacity={0.95} />
            <stop offset="0.5" stopColor="#fff" stopOpacity={0.3} />
            <stop offset="1" stopColor="#fff" stopOpacity={0.5} />
          </linearGradient>
          <filter id={`${id}-glow`} x="-10%" y="-10%" width="120%" height="120%"><feGaussianBlur stdDeviation={7} /></filter>
        </defs>
        {rim}
      </svg>
    </>
  );
};

// ───────── transition compositor ─────────
let radialMapUrl: string | null = null;
const radialMap = () => {
  if (radialMapUrl) return radialMapUrl;
  const mw = W / 4, mh = H / 4;
  const c = document.createElement("canvas");
  c.width = mw; c.height = mh;
  const ctx = c.getContext("2d")!;
  const img = ctx.createImageData(mw, mh);
  for (let j = 0; j < mh; j++) for (let i = 0; i < mw; i++) {
    const dx = i * 4 - 540, dy = j * 4 - 960;
    const d = Math.hypot(dx, dy) || 1;
    const m = Math.min(d / 600, 1);
    const k = (j * mw + i) * 4;
    img.data[k] = Math.round((0.5 + 0.5 * (dx / d) * m) * 255);
    img.data[k + 1] = Math.round((0.5 + 0.5 * (dy / d) * m) * 255);
    img.data[k + 2] = 128; img.data[k + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  radialMapUrl = c.toDataURL();
  return radialMapUrl;
};

const CAFilter: React.FC<{ id: string; amount: number; radial: boolean; blurX?: number }> = ({ id, amount, radial, blurX = 0 }) => (
  <svg width={0} height={0} style={{ position: "absolute" }}>
    <filter id={id} x={radial ? 0 : -W} y={0} width={radial ? W : 3 * W} height={H} filterUnits="userSpaceOnUse"
      primitiveUnits="userSpaceOnUse" colorInterpolationFilters="sRGB">
      <feGaussianBlur in="SourceGraphic" stdDeviation={`${blurX} 0`} result="b" />
      {radial ? (
        <>
          <feImage href={radialMap()} x={0} y={0} width={W} height={H} preserveAspectRatio="none" result="m" />
          <feDisplacementMap in="b" in2="m" scale={2 * amount} xChannelSelector="R" yChannelSelector="G" result="rr" />
          <feDisplacementMap in="b" in2="m" scale={-2 * amount} xChannelSelector="R" yChannelSelector="G" result="bb" />
        </>
      ) : (
        <>
          <feOffset in="b" dx={amount} result="rr" />
          <feOffset in="b" dx={-amount} result="bb" />
        </>
      )}
      <feColorMatrix in="rr" values="1 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 1 0" result="r" />
      <feColorMatrix in="b" values="0 0 0 0 0  0 1 0 0 0  0 0 0 0 0  0 0 0 1 0" result="g" />
      <feColorMatrix in="bb" values="0 0 0 0 0  0 0 0 0 0  0 0 1 0 0  0 0 0 1 0" result="bl" />
      <feComposite in="r" in2="g" operator="arithmetic" k2={1} k3={1} result="rg" />
      <feComposite in="rg" in2="bl" operator="arithmetic" k2={1} k3={1} />
    </filter>
  </svg>
);

const activeTransition = (f: number) => {
  for (const tr of TRANS) {
    const [pre, post] = WIN[tr.kind];
    if (f >= tr.at - pre && f < tr.at + post) return tr;
  }
  return null;
};
const sectionAt = (f: number) => {
  for (let i = 0; i < SECTIONS.length; i++) if (f < SECTIONS[i].end) return i;
  return SECTIONS.length - 1;
};
const sectionStarting = (at: number) => SECTIONS.findIndex((s) => s.start === at);

// zoom / spin layers: transform computed from the (possibly fractional) frame
const ZoomSpin: React.FC<{ at: number; kind: "zoom" | "spin"; a: number; b: number }> = ({ at, kind, a, b }) => {
  const f = useCurrentFrame();
  const d = f - at;
  let idx: number, sc: number, rot = 0;
  const ox = kind === "zoom" ? 540 : 540, oy = kind === "zoom" ? 820 : 960;
  if (d < 0) {
    const e = inExpo(clamp((d + 5) / 5));
    idx = a;
    sc = kind === "zoom" ? 1 + 0.6 * e : 1 + 0.45 * e;
    rot = kind === "spin" ? 20 * e : 0;
  } else {
    const u = clamp(d / 7);
    const e = outExpo(u);
    idx = b;
    sc = kind === "zoom" ? 1.6 - 0.6 * e : 1.45 - 0.45 * e;
    if (kind === "zoom" && u > 0.55) sc -= 0.015 * Math.sin((Math.PI * (u - 0.55)) / 0.45);
    rot = kind === "spin" ? -20 * (1 - e) : 0;
  }
  return (
    <AbsoluteFill style={{ transformOrigin: `${ox}px ${oy}px`, transform: `rotate(${rot}deg) scale(${sc})` }}>
      <Layer idx={idx} />
    </AbsoluteFill>
  );
};

const svgMask = (svgBody: string) =>
  `url("data:image/svg+xml;utf8,${encodeURIComponent(`<svg xmlns='http://www.w3.org/2000/svg' width='${W}' height='${H}'>${svgBody}</svg>`)}")`;

const Composite: React.FC<{ f: number }> = ({ f }) => {
  const tr = activeTransition(f);
  if (!tr) return <Layer idx={sectionAt(f)} />;
  const b = sectionStarting(tr.at);
  const a = b - 1;
  const d = f - tr.at;
  const ca = 6 * Math.exp(-((d / 2.2) ** 2));

  if (tr.kind === "circle") {
    const R = 0.7 * W;
    const u = clamp((f - (tr.at - 9)) / 18);
    const cy = H + R + (-R - (H + R)) * inOutQuint(u);
    const mask = svgMask(`<rect x='0' y='0' width='${W}' height='${Math.max(0, cy)}' fill='white'/><circle cx='540' cy='${cy}' r='${R}' fill='black'/>`);
    const lensOn = cy - R < H && cy + R > 0;
    return (
      <>
        <Layer idx={b} />
        <AbsoluteFill style={{ WebkitMaskImage: mask, maskImage: mask, WebkitMaskSize: "100% 100%" }}>
          <Layer idx={a} />
        </AbsoluteFill>
        {lensOn && (
          <FrameLens id={`lens-${f}`} shape={{ kind: "circle", cx: 540, cy, R }} strength={0.5}>
            <Layer idx={b} />
          </FrameLens>
        )}
      </>
    );
  }
  if (tr.kind === "zoom" || tr.kind === "spin") {
    return (
      <AbsoluteFill style={{ filter: `url(#ca-${tr.at})` }}>
        <CAFilter id={`ca-${tr.at}`} amount={ca} radial />
        <CameraMotionBlur shutterAngle={180} samples={10}>
          <ZoomSpin at={tr.at} kind={tr.kind} a={a} b={b} />
        </CameraMotionBlur>
      </AbsoluteFill>
    );
  }
  if (tr.kind === "whip") {
    const X = (fr: number) => {
      const dd = fr - tr.at;
      if (dd < 0) return 0.5 * W * inExpo(clamp((dd + 4) / 4));
      return 0.5 * W + 0.5 * W * outExpo(clamp(dd / 6));
    };
    const x = X(f);
    const smear = Math.abs(X(f + 0.25) - X(f - 0.25));
    const bell = Math.exp(-((d / 2) ** 2));
    return (
      <AbsoluteFill style={{ transform: `rotate(${-2.5 * bell}deg) scale(${1 + 0.08 * bell})`, transformOrigin: "540px 960px" }}>
        <CAFilter id={`wh-${tr.at}`} amount={ca} radial={false} blurX={smear / 2.5} />
        <div style={{ position: "absolute", left: 0, top: 0, width: 2 * W, height: H, transform: `translateX(${-x}px)`,
          filter: `url(#wh-${tr.at})` }}>
          <div style={{ position: "absolute", left: 0, top: 0, width: W, height: H }}><Layer idx={a} /></div>
          <div style={{ position: "absolute", left: W, top: 0, width: W, height: H }}><Layer idx={b} /></div>
        </div>
      </AbsoluteFill>
    );
  }
  if (tr.kind === "slab") {
    const u = clamp((f - (tr.at - 5)) / 10);
    const xc = 1500 + (-420 - 1500) * inOutCubic(u);
    const tan = Math.tan((6 * Math.PI) / 180);
    const xAt = (y: number) => xc - (y - 960) * tan;
    const clip = `polygon(-600px -300px, ${xAt(-300)}px -300px, ${xAt(2220)}px 2220px, -600px 2220px)`;
    const pair = (
      <>
        <Layer idx={b} />
        <AbsoluteFill style={{ clipPath: clip }}><Layer idx={a} /></AbsoluteFill>
      </>
    );
    return (
      <>
        {pair}
        <FrameLens id={`slab-${f}`} shape={{ kind: "bar", xc, w: 0.35 * W, deg: 6 }} strength={0.45}>{pair}</FrameLens>
      </>
    );
  }
  // leak: smoothstep dissolve
  const s = smooth(clamp((d + 4) / 8));
  return (
    <>
      <AbsoluteFill style={{ opacity: 1 - s }}><Layer idx={a} /></AbsoluteFill>
      <AbsoluteFill style={{ opacity: s }}><Layer idx={b} /></AbsoluteFill>
    </>
  );
};

const LightLeak: React.FC<{ f: number }> = ({ f }) => {
  const tr = TRANS.find((t) => t.kind === "leak");
  if (!tr) return null;
  const d = f - tr.at;
  if (d < -8 || d >= 8) return null;
  const I = 0.7 * Math.exp(-((d / 3) ** 2));
  const drift = (d + 8) * 5;
  const blobs = [
    { x: 300 + drift, y: 700, r: 700, c: "255,170,60" },
    { x: 850 - drift, y: 1150, r: 650, c: "255,120,30" },
    { x: 560, y: 380 + drift, r: 600, c: "255,225,150" },
  ];
  return (
    <AbsoluteFill style={{ mixBlendMode: "screen", opacity: I }}>
      {blobs.map((b, i) => (
        <div key={i} style={{ position: "absolute", left: b.x - b.r, top: b.y - b.r, width: 2 * b.r, height: 2 * b.r,
          background: `radial-gradient(circle, rgba(${b.c},1) 0%, rgba(${b.c},.45) 35%, rgba(${b.c},0) 70%)` }} />
      ))}
    </AbsoluteFill>
  );
};

const Grain: React.FC<{ f: number }> = ({ f }) => (
  <svg width={W} height={H} style={{ position: "absolute", left: 0, top: 0, mixBlendMode: "overlay", opacity: 0.11 }}>
    <filter id="grain">
      <feTurbulence type="fractalNoise" baseFrequency={0.85} numOctaves={1} seed={f % 6} />
      <feColorMatrix type="saturate" values="0" />
    </filter>
    <rect width={W} height={H} filter="url(#grain)" />
  </svg>
);

// ───────── main ─────────
export const AliReel: React.FC = () => {
  const f = useCurrentFrame();
  const [ready, setReady] = useState(false);
  const [handle] = useState(() => delayRender("fonts"));
  useEffect(() => {
    Promise.all([
      document.fonts.load(`300 72px ${FONT}`, "شلون"),
      document.fonts.load(`700 140px ${FONT}`, "شلون"),
      document.fonts.load(`700 140px ${FONT}`, "AI"),
    ]).then(() => { setReady(true); continueRender(handle); });
  }, [handle]);
  if (!ready) return null;

  const hit = f - edl.finalHitFrame;
  const finalBump = hit >= 0 && hit < 8 ? 1 + 0.03 * (1 - outCubic(hit / 8)) : 1;
  const fadeStart = edl.duration - Math.round(0.45 * 30);
  const black = clamp((f - fadeStart) / (edl.duration - fadeStart));

  return (
    <AbsoluteFill style={{ backgroundColor: "#050806", overflow: "hidden" }}>
      <Audio src={staticFile("music.wav")} />
      <AbsoluteFill style={{ transform: `scale(${finalBump})` }}>
        <Backdrop f={f} />
        <Dome f={f} />
        <Composite f={f} />
        <LightLeak f={f} />
        <BrandPill f={f} />
        <EndCard f={f} />
      </AbsoluteFill>
      <AbsoluteFill style={{ background: "radial-gradient(ellipse 75% 65% at 50% 50%, rgba(0,0,0,0) 55%, rgba(0,0,0,.3) 100%)" }} />
      <Grain f={f} />
      <AbsoluteFill style={{ backgroundColor: "black", opacity: black }} />
    </AbsoluteFill>
  );
};
