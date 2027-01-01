import { useEffect, useRef, type RefObject } from "react";
import { coinStyle, signedPct } from "./format";
import type { Position } from "./live";

export type PanelId = "oport" | "stop" | "filtros" | "carimbo" | "baleias" | "aposta" | "graficos" | "pilhas";

type ArmTarget = {
  pid: PanelId;
  coinIdx: number;
  side: number;
  slot: number;
};

const TARGETS: ArmTarget[] = [
  { pid: "oport", coinIdx: 0, side: -1, slot: 0 },
  { pid: "stop", coinIdx: 1, side: 1, slot: 0 },
  { pid: "filtros", coinIdx: 1, side: -1, slot: 1 },
  { pid: "carimbo", coinIdx: 2, side: 1, slot: 1 },
  { pid: "baleias", coinIdx: 0, side: -1, slot: 2 },
  { pid: "aposta", coinIdx: 3, side: 1, slot: 2 },
  { pid: "graficos", coinIdx: 5, side: -1, slot: 3 },
  { pid: "pilhas", coinIdx: 4, side: 1, slot: 3 },
];

function clamp(n: number, min: number, max: number) {
  return Math.max(min, Math.min(max, n));
}

function buildTentacle(
  sx: number, sy: number, c1x: number, c1y: number, c2x: number, c2y: number, tx: number, ty: number,
  wStart: number, wEnd: number, steps = 18,
) {
  const left: [number, number][] = [];
  const right: [number, number][] = [];
  const spine: string[] = [];
  const cups: { x: number; y: number; r: number }[] = [];
  let mid: [number, number] = [(sx + tx) / 2, (sy + ty) / 2];
  for (let i = 0; i <= steps; i++) {
    const u = i / steps;
    const inv = 1 - u;
    const x = inv * inv * inv * sx + 3 * inv * inv * u * c1x + 3 * inv * u * u * c2x + u * u * u * tx;
    const y = inv * inv * inv * sy + 3 * inv * inv * u * c1y + 3 * inv * u * u * c2y + u * u * u * ty;
    if (i === Math.round(steps * 0.52)) mid = [x, y];
    const dx = 3 * inv * inv * (c1x - sx) + 6 * inv * u * (c2x - c1x) + 3 * u * u * (tx - c2x);
    const dy = 3 * inv * inv * (c1y - sy) + 6 * inv * u * (c2y - c1y) + 3 * u * u * (ty - c2y);
    const len = Math.hypot(dx, dy) || 1;
    const nx = -dy / len;
    const ny = dx / len;
    const half = (wStart * Math.pow(1 - u, 0.82) + wEnd * u) * 0.5;
    left.push([x + nx * half, y + ny * half]);
    right.push([x - nx * half, y - ny * half]);
    spine.push((i ? "L" : "M") + (x + nx * half * 0.42).toFixed(1) + " " + (y + ny * half * 0.42).toFixed(1));
    if (i >= 2 && i <= steps - 2 && i % 2 === 0) {
      cups.push({ x: x - nx * half * 0.34, y: y - ny * half * 0.34, r: Math.max(1.2, half * 0.35) });
    }
  }
  const ribbon = left.concat(right.reverse()).map((p, idx) => (idx ? "L" : "M") + p[0].toFixed(1) + " " + p[1].toFixed(1)).join(" ") + " Z";
  return { ribbon, spine: spine.join(" "), cups, mid };
}

export function OctopusLayer({
  arenaRef,
  positions,
  focus,
  wide,
}: {
  arenaRef: RefObject<HTMLDivElement | null>;
  positions: Position[];
  focus: PanelId;
  wide: boolean;
}) {
  const svgRef = useRef<SVGSVGElement | null>(null);
  const focusRef = useRef(focus);
  const posRef = useRef(positions);
  const wideRef = useRef(wide);
  focusRef.current = focus;
  posRef.current = positions;
  wideRef.current = wide;

  useEffect(() => {
    let raf = 0;
    let last = 0;
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const draw = (t: number) => {
      const svg = svgRef.current;
      const arena = arenaRef.current;
      if (!svg || !arena) return;
      const w = arena.offsetWidth;
      const h = arena.offsetHeight;
      if (w < 40 || h < 40) return;
      const wideNow = wideRef.current;
      const cx = w / 2;
      const cy = h / 2;
      const padX = wideNow ? 34 : 28;
      const padY = wideNow ? 26 : 22;
      const bodyR = Math.max(36, Math.min(w, h) * (wideNow ? 0.2 : 0.18));
      svg.setAttribute("width", String(w));
      svg.setAttribute("height", String(h));
      svg.setAttribute("viewBox", "0 0 " + w + " " + h);

      const arms = TARGETS.map((tg, k) => {
        const active = focusRef.current === tg.pid;
        const sway = Math.sin(t / 1150 + k * 0.95) * 7;
        const sway2 = Math.cos(t / 1450 + k * 1.2) * 5;
        const lane = padY + ((tg.slot + 0.5) / 4) * (h - 2 * padY);
        const tx = clamp((tg.side < 0 ? padX : w - padX) + sway * 0.35, padX, w - padX);
        const ty = clamp(lane + sway2, padY, h - padY);
        const ang = Math.atan2(ty - cy, tx - cx);
        const sx = cx + Math.cos(ang) * bodyR * 0.62;
        const sy = cy + Math.sin(ang) * bodyR * 0.62;
        const dx = tx - sx;
        const dy = ty - sy;
        const len = Math.hypot(dx, dy) || 1;
        const nx = -dy / len;
        const ny = dx / len;
        const wave = Math.sin(t / 980 + k * 1.35) * 10;
        const b1 = tg.side * 16 + wave;
        const b2 = -tg.side * 12 - wave * 0.6;
        const geo = buildTentacle(
          sx, sy,
          clamp(sx + dx * 0.34 + nx * b1, 8, w - 8), clamp(sy + dy * 0.34 + ny * b1, 8, h - 8),
          clamp(sx + dx * 0.7 + nx * b2, 8, w - 8), clamp(sy + dy * 0.7 + ny * b2, 8, h - 8),
          tx, ty, wideNow ? 16 : 13, 2.6, wideNow ? 16 : 14,
        );
        const pos = posRef.current.length ? posRef.current[tg.coinIdx % posRef.current.length] : null;
        return { tg, active, geo, pos, tx, ty };
      });

      const parts: string[] = [];
      parts.push(`<circle cx="${cx}" cy="${cy}" r="${bodyR * 1.55}" fill="none" stroke="rgba(45,168,200,0.22)" stroke-width="1.6"/>`);
      parts.push(`<circle cx="${cx}" cy="${cy}" r="${bodyR * 2.05}" fill="none" stroke="rgba(45,168,200,0.12)" stroke-width="1.2" stroke-dasharray="10 8"/>`);
      arms.forEach((a, idx) => {
        const tone = a.pos ? (a.pos.upnl > 0.005 ? "good" : a.pos.upnl < -0.005 ? "bad" : "neutral") : "neutral";
        const glow = tone === "good" ? "#10B981" : tone === "bad" ? "#EF4444" : "#22D3EE";
        const cup = tone === "good" ? "#6EE7B7" : tone === "bad" ? "#FCA5A5" : "#94A3B8";
        parts.push(`<g filter="url(#octoShadow)">`);
        parts.push(`<path d="${a.geo.ribbon}" fill="#141C23" stroke="#0B1015" stroke-width="0.8"/>`);
        parts.push(`<path d="${a.geo.ribbon}" fill="${glow}" opacity="${a.active ? 0.36 : 0.2}"/>`);
        parts.push(`<path d="${a.geo.spine}" fill="none" stroke="rgba(255,255,255,0.32)" stroke-width="1.5" stroke-linecap="round"/>`);
        for (const c of a.geo.cups) {
          parts.push(`<circle cx="${c.x.toFixed(1)}" cy="${c.y.toFixed(1)}" r="${c.r.toFixed(1)}" fill="#0A0F14" stroke="${cup}" stroke-width="1.15" opacity="0.92"/>`);
        }
        if (a.active) parts.push(`<circle cx="${a.tx.toFixed(1)}" cy="${a.ty.toFixed(1)}" r="4.5" fill="#22D3EE" stroke="#fff" stroke-width="1.4"/>`);
        if (a.pos && idx < 6) {
          const [bg, fg, glyph] = coinStyle(a.pos.coin);
          const pct = a.pos.entry ? ((a.pos.mid - a.pos.entry) / a.pos.entry) * 100 * (a.pos.szi < 0 ? -1 : 1) : 0;
          const good = a.pos.upnl >= 0;
          const badgeW = 62;
          const bx = clamp(a.geo.mid[0], 16, w - badgeW);
          const by = clamp(a.geo.mid[1], 16, h - 16);
          parts.push(`<g transform="translate(${bx.toFixed(1)},${by.toFixed(1)})">`);
          parts.push(`<circle r="12" fill="${bg}" stroke="#fff" stroke-width="2.2"/>`);
          parts.push(`<text y="4" text-anchor="middle" font-size="11" font-weight="800" fill="${fg}">${glyph}</text>`);
          parts.push(`<rect x="13" y="-11" width="46" height="17" rx="5" fill="${good ? "#10B981" : "#EF4444"}"/>`);
          parts.push(`<text x="36" y="1" text-anchor="middle" font-size="9.5" font-weight="800" fill="#fff" font-family="ui-monospace, monospace">${signedPct(pct)}</text>`);
          parts.push(`</g>`);
        }
        parts.push(`</g>`);
      });
      const eye = bodyR / 54;
      parts.push(`<g transform="translate(${cx.toFixed(1)},${cy.toFixed(1)})" filter="url(#octoShadow)">`);
      parts.push(`<circle r="${bodyR}" fill="url(#octoSphere)"/>`);
      parts.push(`<circle r="${bodyR}" fill="url(#octoRim)"/>`);
      parts.push(`<ellipse cx="${-18 * eye}" cy="${-23 * eye}" rx="${14 * eye}" ry="${7 * eye}" transform="rotate(-32)" fill="rgba(255,255,255,0.42)"/>`);
      parts.push(`<g transform="rotate(-26)" filter="url(#eyeGlow)">`);
      parts.push(`<rect x="${-17 * eye}" y="${-11 * eye}" width="${11.5 * eye}" height="${27 * eye}" rx="${5.75 * eye}" fill="#fff"/>`);
      parts.push(`<rect x="${5.5 * eye}" y="${-11 * eye}" width="${11.5 * eye}" height="${27 * eye}" rx="${5.75 * eye}" fill="#fff"/>`);
      parts.push(`</g></g>`);
      const layer = svg.querySelector("#octo-live");
      if (layer) layer.innerHTML = parts.join("");
    };

    const loop = (t: number) => {
      if (t - last >= (reduce ? 240 : 48)) {
        last = t;
        draw(t);
      }
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    const onResize = () => draw(performance.now());
    window.addEventListener("resize", onResize);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener("resize", onResize);
    };
  }, [arenaRef]);

  return (
    <svg ref={svgRef} className="octo-layer" aria-hidden="true">
      <defs>
        <filter id="octoShadow" x="-25%" y="-25%" width="150%" height="150%">
          <feDropShadow dx="0" dy="6" stdDeviation="6" floodColor="#0F2940" floodOpacity="0.28" />
        </filter>
        <filter id="eyeGlow" x="-40%" y="-40%" width="180%" height="180%">
          <feGaussianBlur stdDeviation="2" result="b" />
          <feMerge>
            <feMergeNode in="b" />
            <feMergeNode in="SourceGraphic" />
          </feMerge>
        </filter>
        <radialGradient id="octoSphere" cx="34%" cy="28%" r="72%">
          <stop offset="0%" stopColor="#465664" />
          <stop offset="35%" stopColor="#1D262E" />
          <stop offset="78%" stopColor="#0E141A" />
          <stop offset="100%" stopColor="#070A0D" />
        </radialGradient>
        <radialGradient id="octoRim" cx="68%" cy="76%" r="55%">
          <stop offset="0%" stopColor="#2DD4BF" stopOpacity="0.28" />
          <stop offset="100%" stopColor="#2DD4BF" stopOpacity="0" />
        </radialGradient>
      </defs>
      <g id="octo-live" />
    </svg>
  );
}
