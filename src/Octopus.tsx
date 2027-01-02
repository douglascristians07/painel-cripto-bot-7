import { useEffect, useRef, type RefObject } from "react";
import { coinStyle } from "./format";
import type { Position } from "./live";

export type PanelId = "oport" | "stop" | "filtros" | "placar" | "carimbo" | "aposta" | "graficos" | "pilhas";

type Pt = { x: number; y: number };

type Arm = {
  tip: Pt;
  vel: Pt;
  home: Pt;
  phase: number;
  hold: null | { coin: string; until: number };
};

type Token = {
  coin: string;
  x: number;
  y: number;
  vx: number;
  vy: number;
  born: number;
  life: number;
};

type Box = { x: number; y: number; w: number; h: number; el: Element };

const PANELS: PanelId[] = ["oport", "stop", "filtros", "placar", "carimbo", "aposta", "graficos", "pilhas"];

function clamp(n: number, min: number, max: number) {
  return Math.max(min, Math.min(max, n));
}

function lerp(a: number, b: number, t: number) {
  return a + (b - a) * t;
}

export function OctopusLayer({
  enabled,
  positions,
  watchCoins,
  panelRefs,
}: {
  enabled: boolean;
  positions: Position[];
  watchCoins: string[];
  panelRefs: RefObject<Partial<Record<PanelId, HTMLDivElement | null>>>;
}) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const frontRef = useRef<HTMLCanvasElement | null>(null);
  const posRef = useRef(positions);
  const watchRef = useRef(watchCoins);
  const onRef = useRef(enabled);
  posRef.current = positions;
  watchRef.current = watchCoins;
  onRef.current = enabled;

  useEffect(() => {
    const canvas = canvasRef.current;
    const front = frontRef.current;
    if (!canvas || !front) return;
    const backCtx = canvas.getContext("2d");
    const frontCtx = front.getContext("2d");
    if (!backCtx || !frontCtx) return;
    let ctx = backCtx;

    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const phone = () => window.innerWidth < 780;
    let raf = 0;
    let boxes: Box[] = [];
    let coins: Box[] = [];
    let charts: Box[] = [];
    let arenaBox: Box | null = null;
    let lastMeasure = 0;
    let nextAct = 0;
    let actUntil = 0;
    let actor = 0;
    let chartFocus = -1;
    let fxOn = false;
    const tokens: Token[] = [];
    const arms: Arm[] = Array.from({ length: 8 }, (_, i) => ({
      tip: { x: 0, y: 0 },
      vel: { x: 0, y: 0 },
      home: { x: 0, y: 0 },
      phase: i * 0.8,
      hold: null,
    }));
    let head = { x: 0, y: 0 };
    let sized = false;

    const measure = () => {
      const nextBoxes: Box[] = [];
      for (const id of PANELS) {
        const el = panelRefs.current?.[id];
        if (!el) continue;
        const r = el.getBoundingClientRect();
        if (r.width < 8 || r.height < 8) continue;
        nextBoxes.push({ x: r.left, y: r.top, w: r.width, h: r.height, el });
      }
      const hero = document.querySelector(".hero");
      if (hero) {
        const r = hero.getBoundingClientRect();
        nextBoxes.push({ x: r.left, y: r.top, w: r.width, h: r.height, el: hero });
      }
      boxes = nextBoxes;
      const arena = document.querySelector(".arena");
      if (arena) {
        const r = arena.getBoundingClientRect();
        arenaBox = r.width > 40 ? { x: r.left, y: r.top, w: r.width, h: r.height, el: arena } : null;
      } else arenaBox = null;
      coins = [...document.querySelectorAll("[data-octo-coin]")].slice(0, 24).map((el) => {
        const r = el.getBoundingClientRect();
        return { x: r.left, y: r.top, w: r.width, h: r.height, el };
      }).filter((b) => b.w > 4 && b.y > -20 && b.y < window.innerHeight + 20);
      charts = [...document.querySelectorAll("[data-octo-chart]")].map((el) => {
        const r = el.getBoundingClientRect();
        return { x: r.left, y: r.top, w: r.width, h: r.height, el };
      }).filter((b) => b.w > 20);
    };

    const fit = (el: HTMLCanvasElement, c: CanvasRenderingContext2D) => {
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      const w = window.innerWidth;
      const h = window.innerHeight;
      el.width = Math.round(w * dpr);
      el.height = Math.round(h * dpr);
      el.style.width = w + "px";
      el.style.height = h + "px";
      c.setTransform(dpr, 0, 0, dpr, 0, 0);
    };

    const resize = () => {
      const w = window.innerWidth;
      const h = window.innerHeight;
      fit(canvas, backCtx);
      fit(front, frontCtx);
      if (!sized) {
        head = { x: w / 2, y: h * 0.46 };
        arms.forEach((arm, i) => {
          const a = -Math.PI * 0.85 + (i / 7) * Math.PI * 1.7;
          arm.tip = { x: head.x + Math.cos(a) * w * 0.28, y: head.y + Math.sin(a) * h * 0.28 };
          arm.home = { ...arm.tip };
        });
        sized = true;
      }
    };

    const centerOf = (b: Box) => ({ x: b.x + b.w / 2, y: b.y + b.h / 2 });

    const clearFx = () => {
      document.querySelectorAll(".octo-press, .octo-tilt").forEach((el) => {
        el.classList.remove("octo-press", "octo-tilt");
        if (el instanceof HTMLElement) el.style.transform = "";
      });
      window.dispatchEvent(new CustomEvent("cb7-chart-focus", { detail: -1 }));
      chartFocus = -1;
    };

    const homes = (t: number, w: number, h: number) => {
      const spots: Pt[] = [];
      const gap = arenaBox && arenaBox.w > 80 ? arenaBox : null;
      if (gap) {
        const cx = gap.x + gap.w / 2;
        const cy = gap.y + gap.h * 0.5;
        for (let i = 0; i < 8; i++) {
          const a = -Math.PI * 0.92 + (i / 7) * Math.PI * 1.84;
          const reachX = gap.w * (0.34 + (i % 3) * 0.05);
          const reachY = gap.h * (0.28 + (i % 2) * 0.08);
          spots.push({
            x: clamp(cx + Math.cos(a) * reachX, gap.x + 16, gap.x + gap.w - 16),
            y: clamp(cy + Math.sin(a) * reachY, gap.y + 14, Math.min(h - 16, gap.y + gap.h - 10)),
          });
        }
      } else {
        for (let i = 0; i < 8; i++) {
          const a = -Math.PI * 0.15 + (i / 7) * Math.PI * 1.3;
          spots.push({
            x: clamp(w * 0.5 + Math.cos(a) * w * 0.28, 16, w - 16),
            y: clamp(h * 0.78 + Math.sin(a) * h * 0.08, 16, h - 16),
          });
        }
      }
      return spots.map((p, i) => ({
        x: p.x + Math.sin(t / 700 + i) * (phone() ? 5 : 8),
        y: p.y + Math.cos(t / 860 + i * 1.3) * (phone() ? 4 : 7),
      }));
    };

    const act = (t: number) => {
      if (reduce || !onRef.current) return;
      if (t < nextAct) return;
      const light = phone();
      nextAct = t + (light ? 3200 : 2600);
      actUntil = t + (light ? 780 : 700);
      const heldCount = Math.min(3, posRef.current.length);
      const free = [];
      for (let i = heldCount; i < 8; i++) free.push(i);
      if (!free.length) return;
      actor = free[(free.indexOf(actor) + 1 + free.length) % free.length];
      const arm = arms[actor];
      const kind = actor % 4;
      clearFx();
      fxOn = true;

      if (kind === 0 && coins.length) {
        const coin = coins[Math.floor(Math.random() * coins.length)];
        const c = centerOf(coin);
        arm.home = c;
        const name = coin.el.getAttribute("data-octo-coin") || watchRef.current[0] || "BTC";
        arm.hold = { coin: name, until: t + 520 };
        coin.el.classList.add("octo-press");
        const drop = boxes.find((b) => b.el.getAttribute("data-panel") === "pilhas")
          || boxes.find((b) => b.el.getAttribute("data-panel") === "carimbo")
          || boxes[0];
        window.setTimeout(() => {
          if (!drop) return;
          const dest = centerOf(drop);
          tokens.push({
            coin: name,
            x: arm.tip.x,
            y: arm.tip.y,
            vx: (dest.x - arm.tip.x) / 28,
            vy: (dest.y - arm.tip.y) / 28 - 7,
            born: performance.now(),
            life: 900,
          });
          arm.hold = null;
          arm.home = dest;
          drop.el.classList.add("octo-press");
        }, 480);
      } else if (kind === 1 && boxes.length) {
        const card = boxes[actor % boxes.length];
        const gap = arenaBox;
        const towardGap = gap ? (card.x + card.w / 2 < gap.x + gap.w / 2 ? card.x + card.w - 8 : card.x + 8) : card.x + card.w * 0.5;
        arm.home = { x: towardGap, y: card.y + Math.min(28, card.h * 0.2) };
        if (!light && card.el instanceof HTMLElement) {
          card.el.classList.add("octo-tilt");
          card.el.style.transform = "translate(" + (actor % 2 ? 6 : -6) + "px, 4px) rotate(" + (actor % 2 ? 1.4 : -1.4) + "deg)";
        } else {
          card.el.classList.add("octo-press");
        }
      } else if (kind === 2) {
        const sw = document.querySelector(".layout-lista .track, .layout-painel .track, .chip");
        if (sw) {
          const r = sw.getBoundingClientRect();
          arm.home = { x: r.left + r.width / 2, y: r.top + r.height / 2 };
          sw.classList.add("octo-press");
        }
      } else if (charts.length) {
        const chart = charts[0];
        const u = 0.35 + Math.random() * 0.3;
        arm.home = { x: chart.x + chart.w * u, y: chart.y + chart.h - 6 };
        chartFocus = Math.round(u * 20);
        window.dispatchEvent(new CustomEvent("cb7-chart-focus", { detail: chartFocus }));
      }
    };

    const catmull = (pts: Pt[], samples: number) => {
      const out: Pt[] = [];
      if (pts.length < 2) return pts;
      for (let i = 0; i < pts.length - 1; i++) {
        const p0 = pts[Math.max(0, i - 1)];
        const p1 = pts[i];
        const p2 = pts[i + 1];
        const p3 = pts[Math.min(pts.length - 1, i + 2)];
        for (let s = 0; s < samples; s++) {
          const u = s / samples;
          const u2 = u * u;
          const u3 = u2 * u;
          out.push({
            x: 0.5 * ((2 * p1.x) + (-p0.x + p2.x) * u + (2 * p0.x - 5 * p1.x + 4 * p2.x - p3.x) * u2 + (-p0.x + 3 * p1.x - 3 * p2.x + p3.x) * u3),
            y: 0.5 * ((2 * p1.y) + (-p0.y + p2.y) * u + (2 * p0.y - 5 * p1.y + 4 * p2.y - p3.y) * u2 + (-p0.y + 3 * p1.y - 3 * p2.y + p3.y) * u3),
          });
        }
      }
      out.push(pts[pts.length - 1]);
      return out;
    };

    const drawTentacle = (sx: number, sy: number, tx: number, ty: number, phase: number, t: number, thick: number) => {
      const dx = tx - sx;
      const dy = ty - sy;
      const len = Math.hypot(dx, dy) || 1;
      const nx = -dy / len;
      const ny = dx / len;
      const amp = Math.min(phone() ? 22 : 48, Math.max(16, len * 0.13));
      const knots: Pt[] = [{ x: sx, y: sy }];
      for (let i = 1; i <= 7; i++) {
        const u = i / 8;
        const envelope = Math.sin(u * Math.PI);
        const wave = Math.sin(u * Math.PI * 2.6 - t / 320 + phase) * amp * envelope;
        const curl = u > 0.62 ? Math.sin(((u - 0.62) / 0.38) * Math.PI) * (phone() ? 14 : 26) * (phase > 2 ? 1 : -1) : 0;
        knots.push({
          x: sx + dx * u + nx * (wave + curl),
          y: sy + dy * u + ny * (wave + curl),
        });
      }
      knots.push({ x: tx, y: ty });
      const curve = catmull(knots, phone() ? 6 : 8);
      const left: Pt[] = [];
      const right: Pt[] = [];
      const belly: Pt[] = [];
      for (let i = 0; i < curve.length; i++) {
        const prev = curve[Math.max(0, i - 1)];
        const next = curve[Math.min(curve.length - 1, i + 1)];
        const ddx = next.x - prev.x;
        const ddy = next.y - prev.y;
        const L = Math.hypot(ddx, ddy) || 1;
        const px = -ddy / L;
        const py = ddx / L;
        const u = i / Math.max(1, curve.length - 1);
        const half = thick * Math.pow(1 - u, 0.85) * 0.5 + 0.7;
        left.push({ x: curve[i].x + px * half, y: curve[i].y + py * half });
        right.push({ x: curve[i].x - px * half, y: curve[i].y - py * half });
        belly.push({ x: curve[i].x - px * half * 0.55, y: curve[i].y - py * half * 0.55 });
      }
      ctx.save();
      ctx.shadowColor = "rgba(0,0,0,0.35)";
      ctx.shadowBlur = 12;
      ctx.shadowOffsetY = 5;
      ctx.beginPath();
      left.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
      for (let i = right.length - 1; i >= 0; i--) ctx.lineTo(right[i].x, right[i].y);
      ctx.closePath();
      const dark = document.documentElement.dataset.theme === "dark";
      ctx.fillStyle = "#121212";
      ctx.fill();
      ctx.shadowColor = "transparent";
      ctx.strokeStyle = dark ? "rgba(255,255,255,0.42)" : "rgba(0,0,0,0.28)";
      ctx.lineWidth = 1.2;
      ctx.stroke();
      const underside: Pt[] = [];
      const undersideInner: Pt[] = [];
      for (let i = 0; i < curve.length; i++) {
        const prev = curve[Math.max(0, i - 1)];
        const next = curve[Math.min(curve.length - 1, i + 1)];
        const ddx = next.x - prev.x;
        const ddy = next.y - prev.y;
        const L = Math.hypot(ddx, ddy) || 1;
        const px = -ddy / L;
        const py = ddx / L;
        const u = i / Math.max(1, curve.length - 1);
        const half = thick * Math.pow(1 - u, 0.85) * 0.5 + 0.7;
        underside.push({ x: curve[i].x - px * half * 0.92, y: curve[i].y - py * half * 0.92 });
        undersideInner.push({ x: curve[i].x - px * half * 0.28, y: curve[i].y - py * half * 0.28 });
      }
      ctx.beginPath();
      underside.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
      for (let i = undersideInner.length - 1; i >= 0; i--) ctx.lineTo(undersideInner[i].x, undersideInner[i].y);
      ctx.closePath();
      ctx.fillStyle = "#f7f3ea";
      ctx.fill();
      for (let i = 3; i < belly.length - 2; i += phone() ? 4 : 3) {
        const p = belly[i];
        const u = i / Math.max(1, belly.length - 1);
        const r = Math.max(1.3, thick * 0.13 * (1 - u * 0.55));
        ctx.beginPath();
        ctx.arc(p.x, p.y, r, 0, Math.PI * 2);
        ctx.fillStyle = "#1a1a1a";
        ctx.fill();
        ctx.strokeStyle = "rgba(255,255,255,0.35)";
        ctx.lineWidth = 0.6;
        ctx.stroke();
      }
      ctx.restore();
      return { x: tx, y: ty };
    };

    const drawHead = (x: number, y: number, r: number) => {
      const cy = y;
      ctx.save();
      ctx.shadowColor = "rgba(0,0,0,0.4)";
      ctx.shadowBlur = 18;
      ctx.shadowOffsetY = 8;
      const g = ctx.createRadialGradient(x - r * 0.28, cy - r * 0.34, r * 0.1, x, cy, r);
      g.addColorStop(0, "#3a3a3a");
      g.addColorStop(0.45, "#161616");
      g.addColorStop(1, "#050505");
      ctx.beginPath();
      ctx.ellipse(x, cy, r, r * 0.86, 0, 0, Math.PI * 2);
      ctx.fillStyle = g;
      ctx.fill();
      ctx.shadowColor = "transparent";
      ctx.beginPath();
      ctx.ellipse(x - r * 0.28, cy - r * 0.38, r * 0.28, r * 0.1, -0.5, 0, Math.PI * 2);
      ctx.fillStyle = "rgba(255,255,255,0.55)";
      ctx.fill();
      ctx.save();
      ctx.translate(x, cy);
      ctx.rotate(-0.42);
      ctx.fillStyle = "#fff";
      ctx.shadowColor = "rgba(255,255,255,0.55)";
      ctx.shadowBlur = 8;
      roundPill(-r * 0.28, -r * 0.02, r * 0.16, r * 0.42);
      roundPill(r * 0.12, -r * 0.02, r * 0.16, r * 0.42);
      ctx.restore();
      ctx.restore();
      return cy;
    };

    const roundPill = (x: number, y: number, w: number, h: number) => {
      const rr = w / 2;
      ctx.beginPath();
      ctx.moveTo(x, y + rr);
      ctx.arc(x + rr, y + rr, rr, Math.PI, 0);
      ctx.lineTo(x + w, y + h - rr);
      ctx.arc(x + rr, y + h - rr, rr, 0, Math.PI);
      ctx.closePath();
      ctx.fill();
    };

    const drawToken = (tok: Token, now: number) => {
      const age = (now - tok.born) / tok.life;
      if (age >= 1) return;
      const [bg, fg, glyph] = coinStyle(tok.coin);
      ctx.save();
      ctx.globalAlpha = age > 0.8 ? 1 - (age - 0.8) / 0.2 : 1;
      ctx.beginPath();
      ctx.arc(tok.x, tok.y, 13, 0, Math.PI * 2);
      ctx.fillStyle = bg;
      ctx.fill();
      ctx.lineWidth = 2;
      ctx.strokeStyle = "#fff";
      ctx.stroke();
      ctx.fillStyle = fg;
      ctx.font = "800 12px Inter, sans-serif";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(glyph, tok.x, tok.y + 0.5);
      ctx.restore();
    };

    const frame = (t: number) => {
      raf = requestAnimationFrame(frame);
      if (!onRef.current) {
        backCtx.clearRect(0, 0, window.innerWidth, window.innerHeight);
        frontCtx.clearRect(0, 0, window.innerWidth, window.innerHeight);
        return;
      }
      if (t - lastMeasure > 280) {
        lastMeasure = t;
        measure();
      }
      const w = window.innerWidth;
      const h = window.innerHeight;
      const arena = document.querySelector(".arena")?.getBoundingClientRect();
      const restHead = arena && arena.width > 40
        ? { x: arena.left + arena.width / 2, y: arena.top + arena.height * 0.48 }
        : { x: w / 2, y: h * 0.58 };
      const grabbing = fxOn && performance.now() < actUntil && !!arms[actor].hold;
      const targetHead = grabbing
        ? { x: lerp(restHead.x, arms[actor].home.x, 0.1), y: lerp(restHead.y, arms[actor].home.y, 0.08) }
        : restHead;
      head.x = lerp(head.x, targetHead.x, grabbing ? 0.1 : 0.07);
      head.y = lerp(head.y, targetHead.y, grabbing ? 0.1 : 0.07);
      const radius = clamp(h * 0.048, 26, 54);
      act(t);
      if (fxOn && t > actUntil) {
        clearFx();
        fxOn = false;
      }

      const rest = homes(t, w, h);
      const held = posRef.current.slice(0, 3);
      arms.forEach((arm, i) => {
        const dest = i >= held.length && i === actor && t < actUntil ? arm.home : rest[i];
        const whip = i === actor && t < actUntil ? 0.22 : 0.08;
        arm.vel.x = lerp(arm.vel.x, (dest.x - arm.tip.x) * whip, 0.35);
        arm.vel.y = lerp(arm.vel.y, (dest.y - arm.tip.y) * whip, 0.35);
        if (reduce) {
          arm.tip.x = dest.x;
          arm.tip.y = dest.y;
        } else {
          arm.tip.x += arm.vel.x;
          arm.tip.y += arm.vel.y;
        }
        arm.tip.x = clamp(arm.tip.x, 8, w - 8);
        arm.tip.y = clamp(arm.tip.y, 8, h - 8);
      });

      backCtx.clearRect(0, 0, w, h);
      frontCtx.clearRect(0, 0, w, h);
      const thick = Math.min(14, Math.max(8, w * 14 / 1920)) * (phone() ? 0.78 : 1);
      const bobY = head.y;
      arms.forEach((arm, i) => {
        const ang = Math.atan2(arm.tip.y - bobY, arm.tip.x - head.x);
        const sx = head.x + Math.cos(ang) * radius * 0.72;
        const sy = bobY + Math.sin(ang) * radius * 0.55;
        ctx = backCtx;
        ctx.globalAlpha = grabbing && i === actor ? 0.55 : 0.92;
        drawTentacle(sx, sy, arm.tip.x, arm.tip.y, arm.phase, t, thick);
        ctx.globalAlpha = 1;
        const heldCoin = held[i]?.coin || arm.hold?.coin;
        if (heldCoin) {
          const [bg, fg, glyph] = coinStyle(heldCoin);
          const r = held[i] ? 14 : 12;
          frontCtx.beginPath();
          frontCtx.arc(arm.tip.x, arm.tip.y, r, 0, Math.PI * 2);
          frontCtx.fillStyle = bg;
          frontCtx.fill();
          frontCtx.strokeStyle = "#fff";
          frontCtx.lineWidth = 2;
          frontCtx.stroke();
          frontCtx.fillStyle = fg;
          frontCtx.font = "800 11px Inter, sans-serif";
          frontCtx.textAlign = "center";
          frontCtx.textBaseline = "middle";
          frontCtx.fillText(glyph, arm.tip.x, arm.tip.y + 0.5);
        }
      });
      ctx = frontCtx;
      drawHead(head.x, head.y, radius);

      for (let i = tokens.length - 1; i >= 0; i--) {
        const tok = tokens[i];
        tok.x += tok.vx;
        tok.y += tok.vy;
        tok.vy += 0.28;
        drawToken(tok, t);
        if (t - tok.born > tok.life) tokens.splice(i, 1);
      }
    };

    resize();
    measure();
    raf = requestAnimationFrame(frame);
    const onResize = () => { resize(); measure(); };
    window.addEventListener("resize", onResize);
    window.addEventListener("scroll", measure, { passive: true });
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener("resize", onResize);
      window.removeEventListener("scroll", measure);
      clearFx();
    };
  }, [panelRefs]);

  if (!enabled) return null;
  return (
    <>
      <canvas ref={canvasRef} className="octo-canvas" aria-hidden="true" />
      <canvas ref={frontRef} className="octo-canvas-front" aria-hidden="true" />
    </>
  );
}
