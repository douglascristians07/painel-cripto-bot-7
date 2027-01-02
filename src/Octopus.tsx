import { useEffect, useRef, type RefObject } from "react";
import { coinStyle } from "./format";
import type { Position } from "./live";

export type PanelId = "oport" | "stop" | "filtros" | "carimbo" | "baleias" | "aposta" | "graficos" | "pilhas";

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

const PANELS: PanelId[] = ["oport", "stop", "filtros", "carimbo", "baleias", "aposta", "graficos", "pilhas"];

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
  const posRef = useRef(positions);
  const watchRef = useRef(watchCoins);
  const onRef = useRef(enabled);
  posRef.current = positions;
  watchRef.current = watchCoins;
  onRef.current = enabled;

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const phone = () => window.innerWidth < 780;
    let raf = 0;
    let boxes: Box[] = [];
    let coins: Box[] = [];
    let charts: Box[] = [];
    let numbers: Box[] = [];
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
      coins = [...document.querySelectorAll("[data-octo-coin]")].slice(0, 24).map((el) => {
        const r = el.getBoundingClientRect();
        return { x: r.left, y: r.top, w: r.width, h: r.height, el };
      }).filter((b) => b.w > 4 && b.y > -20 && b.y < window.innerHeight + 20);
      charts = [...document.querySelectorAll("[data-octo-chart]")].map((el) => {
        const r = el.getBoundingClientRect();
        return { x: r.left, y: r.top, w: r.width, h: r.height, el };
      }).filter((b) => b.w > 20);
      numbers = [...document.querySelectorAll("[data-octo-num]")].map((el) => {
        const r = el.getBoundingClientRect();
        return { x: r.left, y: r.top, w: r.width, h: r.height, el };
      }).filter((b) => b.w > 8);
    };

    const resize = () => {
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      const w = window.innerWidth;
      const h = window.innerHeight;
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
      canvas.style.width = w + "px";
      canvas.style.height = h + "px";
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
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
      if (boxes.length) {
        for (let i = 0; i < 8; i++) {
          const b = boxes[i % boxes.length];
          const side = i < 4 ? 0.12 : 0.88;
          const cornerX = i % 2 === 0 ? w * 0.06 : w * 0.94;
          const cornerY = i < 4 ? h * 0.12 : h * 0.9;
          spots.push({
            x: clamp(phone() ? cornerX * 0.35 + (b.x + b.w * side) * 0.65 : b.x + b.w * side, 16, w - 16),
            y: clamp(phone() ? cornerY * 0.25 + (b.y + b.h * 0.5) * 0.75 : b.y + b.h * (0.35 + (i % 3) * 0.18), 16, h - 16),
          });
        }
      } else {
        for (let i = 0; i < 8; i++) {
          const a = -Math.PI + (i / 7) * Math.PI * 2;
          spots.push({ x: w * 0.5 + Math.cos(a) * w * 0.42, y: h * 0.5 + Math.sin(a) * h * 0.38 });
        }
      }
      return spots.map((p, i) => ({
        x: p.x + Math.sin(t / 700 + i) * (phone() ? 6 : 10),
        y: p.y + Math.cos(t / 860 + i * 1.3) * (phone() ? 5 : 8),
      }));
    };

    const act = (t: number) => {
      if (reduce || !onRef.current) return;
      if (t < nextAct) return;
      const light = phone();
      nextAct = t + (light ? 2200 : 1400);
      actUntil = t + (light ? 900 : 780);
      actor = (actor + 1) % 8;
      const arm = arms[actor];
      const kind = actor % (light ? 3 : 5);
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
        arm.home = { x: card.x + card.w * 0.72, y: card.y + 18 };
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
      } else if (kind === 3 && charts.length) {
        const chart = charts[0];
        const u = 0.25 + Math.random() * 0.6;
        arm.home = { x: chart.x + chart.w * u, y: chart.y + chart.h * 0.45 };
        chartFocus = Math.round(u * 20);
        window.dispatchEvent(new CustomEvent("cb7-chart-focus", { detail: chartFocus }));
      } else if (numbers.length) {
        const n = numbers[actor % numbers.length];
        arm.home = centerOf(n);
        n.el.classList.add("octo-press");
      }
    };

    const drawTentacle = (sx: number, sy: number, tx: number, ty: number, phase: number, t: number, thick: number) => {
      const dx = tx - sx;
      const dy = ty - sy;
      const len = Math.hypot(dx, dy) || 1;
      const nx = -dy / len;
      const ny = dx / len;
      const wave = Math.sin(t / 420 + phase) * (phone() ? 16 : 28);
      const curl = Math.sin(t / 640 + phase * 1.4) * (phone() ? 22 : 42);
      const c1x = sx + dx * 0.32 + nx * (wave + curl * 0.4);
      const c1y = sy + dy * 0.32 + ny * (wave + curl * 0.4);
      const c2x = sx + dx * 0.7 - nx * (curl * 0.8);
      const c2y = sy + dy * 0.7 - ny * (curl * 0.8);
      const steps = phone() ? 16 : 26;
      const left: Pt[] = [];
      const right: Pt[] = [];
      const spine: Pt[] = [];
      for (let i = 0; i <= steps; i++) {
        const u = i / steps;
        const inv = 1 - u;
        const x = inv * inv * inv * sx + 3 * inv * inv * u * c1x + 3 * inv * u * u * c2x + u * u * u * tx;
        const y = inv * inv * inv * sy + 3 * inv * inv * u * c1y + 3 * inv * u * u * c2y + u * u * u * ty;
        const ddx = 3 * inv * inv * (c1x - sx) + 6 * inv * u * (c2x - c1x) + 3 * u * u * (tx - c2x);
        const ddy = 3 * inv * inv * (c1y - sy) + 6 * inv * u * (c2y - c1y) + 3 * u * u * (ty - c2y);
        const L = Math.hypot(ddx, ddy) || 1;
        const px = -ddy / L;
        const py = ddx / L;
        const half = thick * Math.pow(1 - u, 0.62) * 0.5 + 1.4;
        left.push({ x: x + px * half, y: y + py * half });
        right.push({ x: x - px * half, y: y - py * half });
        spine.push({ x: x - px * half * 0.42, y: y - py * half * 0.42 });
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
      ctx.fillStyle = dark ? "#2c333a" : "#141414";
      ctx.fill();
      ctx.shadowColor = "transparent";
      ctx.strokeStyle = dark ? "rgba(255,255,255,0.28)" : "rgba(0,0,0,0.35)";
      ctx.lineWidth = 1.4;
      ctx.stroke();
      ctx.beginPath();
      spine.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
      ctx.strokeStyle = "#f4f0e6";
      ctx.lineWidth = Math.max(2, thick * 0.13);
      ctx.lineCap = "round";
      ctx.stroke();
      for (let i = 2; i < spine.length - 1; i += phone() ? 3 : 2) {
        const p = spine[i];
        const u = i / steps;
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

    const drawHead = (x: number, y: number, r: number, t: number) => {
      const bob = reduce ? 0 : Math.sin(t / 520) * 5;
      const cy = y + bob;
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
        ctx.clearRect(0, 0, window.innerWidth, window.innerHeight);
        return;
      }
      if (t - lastMeasure > 280) {
        lastMeasure = t;
        measure();
      }
      const w = window.innerWidth;
      const h = window.innerHeight;
      const targetHead = { x: w / 2, y: h * (phone() ? 0.42 : 0.46) };
      head.x = lerp(head.x, targetHead.x, 0.08);
      head.y = lerp(head.y, targetHead.y, 0.08);
      const radius = clamp(h * 0.05, 28, 62);
      act(t);
      if (fxOn && t > actUntil) {
        clearFx();
        fxOn = false;
      }

      const rest = homes(t, w, h);
      arms.forEach((arm, i) => {
        const dest = i === actor && t < actUntil ? arm.home : rest[i];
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

      ctx.clearRect(0, 0, w, h);
      const thick = phone() ? 18 : 34;
      const bobY = head.y + (reduce ? 0 : Math.sin(t / 520) * 5);
      arms.forEach((arm) => {
        const ang = Math.atan2(arm.tip.y - bobY, arm.tip.x - head.x);
        const sx = head.x + Math.cos(ang) * radius * 0.72;
        const sy = bobY + Math.sin(ang) * radius * 0.55;
        drawTentacle(sx, sy, arm.tip.x, arm.tip.y, arm.phase, t, thick);
        if (arm.hold) {
          const [bg, fg, glyph] = coinStyle(arm.hold.coin);
          ctx.beginPath();
          ctx.arc(arm.tip.x, arm.tip.y, 12, 0, Math.PI * 2);
          ctx.fillStyle = bg;
          ctx.fill();
          ctx.strokeStyle = "#fff";
          ctx.lineWidth = 2;
          ctx.stroke();
          ctx.fillStyle = fg;
          ctx.font = "800 11px Inter, sans-serif";
          ctx.textAlign = "center";
          ctx.textBaseline = "middle";
          ctx.fillText(glyph, arm.tip.x, arm.tip.y + 0.5);
        }
      });
      drawHead(head.x, head.y, radius, t);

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
  return <canvas ref={canvasRef} className="octo-canvas" aria-hidden="true" />;
}
