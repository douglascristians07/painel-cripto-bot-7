import { useEffect, useRef, type RefObject } from "react";

export type PanelId = "oport" | "stop" | "filtros" | "placar" | "carimbo" | "aposta" | "graficos" | "pilhas";

type Pt = { x: number; y: number };

function clamp(n: number, min: number, max: number) {
  return Math.max(min, Math.min(max, n));
}

export function OctopusLayer({
  enabled,
}: {
  enabled: boolean;
  positions?: unknown;
  watchCoins?: unknown;
  panelRefs?: RefObject<Partial<Record<PanelId, HTMLDivElement | null>>>;
}) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const frontRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    const front = frontRef.current;
    if (!canvas || !front) return;
    const backCtx = canvas.getContext("2d");
    const frontCtx = front.getContext("2d");
    if (!backCtx || !frontCtx) return;

    const phone = () => window.innerWidth < 780;

    const fit = (el: HTMLCanvasElement, c: CanvasRenderingContext2D) => {
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      el.width = Math.round(window.innerWidth * dpr);
      el.height = Math.round(window.innerHeight * dpr);
      el.style.width = window.innerWidth + "px";
      el.style.height = window.innerHeight + "px";
      c.setTransform(dpr, 0, 0, dpr, 0, 0);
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

    const drawTentacle = (ctx: CanvasRenderingContext2D, sx: number, sy: number, tx: number, ty: number, phase: number, thick: number) => {
      const dx = tx - sx;
      const dy = ty - sy;
      const len = Math.hypot(dx, dy) || 1;
      const nx = -dy / len;
      const ny = dx / len;
      const amp = Math.min(phone() ? 16 : 28, Math.max(12, len * 0.1));
      const knots: Pt[] = [{ x: sx, y: sy }];
      for (let i = 1; i <= 7; i++) {
        const u = i / 8;
        const envelope = Math.sin(u * Math.PI);
        const wave = Math.sin(u * Math.PI * 2.2 + phase) * amp * envelope;
        const curl = u > 0.62 ? Math.sin(((u - 0.62) / 0.38) * Math.PI) * (phone() ? 10 : 18) * (phase > 2 ? 1 : -1) : 0;
        knots.push({ x: sx + dx * u + nx * (wave + curl), y: sy + dy * u + ny * (wave + curl) });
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
      ctx.beginPath();
      left.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
      for (let i = right.length - 1; i >= 0; i--) ctx.lineTo(right[i].x, right[i].y);
      ctx.closePath();
      ctx.fillStyle = "#121212";
      ctx.fill();
      ctx.beginPath();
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
        const x = curve[i].x - px * half * 0.92;
        const y = curve[i].y - py * half * 0.92;
        if (i) ctx.lineTo(x, y); else ctx.moveTo(x, y);
      }
      for (let i = curve.length - 1; i >= 0; i--) {
        const prev = curve[Math.max(0, i - 1)];
        const next = curve[Math.min(curve.length - 1, i + 1)];
        const ddx = next.x - prev.x;
        const ddy = next.y - prev.y;
        const L = Math.hypot(ddx, ddy) || 1;
        const px = -ddy / L;
        const py = ddx / L;
        const u = i / Math.max(1, curve.length - 1);
        const half = thick * Math.pow(1 - u, 0.85) * 0.5 + 0.7;
        ctx.lineTo(curve[i].x - px * half * 0.28, curve[i].y - py * half * 0.28);
      }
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
      }
      ctx.restore();
    };

    const drawHead = (ctx: CanvasRenderingContext2D, x: number, y: number, r: number) => {
      const g = ctx.createRadialGradient(x - r * 0.28, y - r * 0.34, r * 0.1, x, y, r);
      g.addColorStop(0, "#3a3a3a");
      g.addColorStop(0.45, "#161616");
      g.addColorStop(1, "#050505");
      ctx.beginPath();
      ctx.ellipse(x, y, r, r * 0.86, 0, 0, Math.PI * 2);
      ctx.fillStyle = g;
      ctx.fill();
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(-0.42);
      ctx.fillStyle = "#fff";
      const pill = (px: number, py: number, w: number, h: number) => {
        const rr = w / 2;
        ctx.beginPath();
        ctx.moveTo(px, py + rr);
        ctx.arc(px + rr, py + rr, rr, Math.PI, 0);
        ctx.lineTo(px + w, py + h - rr);
        ctx.arc(px + rr, py + h - rr, rr, 0, Math.PI);
        ctx.closePath();
        ctx.fill();
      };
      pill(-r * 0.28, -r * 0.02, r * 0.16, r * 0.42);
      pill(r * 0.12, -r * 0.02, r * 0.16, r * 0.42);
      ctx.restore();
    };

    const draw = () => {
      fit(canvas, backCtx);
      fit(front, frontCtx);
      backCtx.clearRect(0, 0, window.innerWidth, window.innerHeight);
      frontCtx.clearRect(0, 0, window.innerWidth, window.innerHeight);
      const arena = document.querySelector(".arena")?.getBoundingClientRect();
      const head = arena && arena.width > 40
        ? { x: arena.left + arena.width / 2, y: arena.top + arena.height * 0.48 }
        : { x: window.innerWidth / 2, y: window.innerHeight * 0.52 };
      const radius = clamp(window.innerHeight * 0.048, 26, 54);
      const thick = Math.min(14, Math.max(8, window.innerWidth * 14 / 1920)) * (phone() ? 0.78 : 1);
      const gap = arena && arena.width > 80 ? arena : null;
      for (let i = 0; i < 8; i++) {
        const a = -Math.PI * 0.92 + (i / 7) * Math.PI * 1.84;
        const reachX = (gap ? gap.width : window.innerWidth * 0.5) * (0.34 + (i % 3) * 0.04);
        const reachY = (gap ? gap.height : window.innerHeight * 0.4) * (0.26 + (i % 2) * 0.06);
        const tip = {
          x: clamp(head.x + Math.cos(a) * reachX, 16, window.innerWidth - 16),
          y: clamp(head.y + Math.sin(a) * reachY, 16, window.innerHeight - 16),
        };
        const ang = Math.atan2(tip.y - head.y, tip.x - head.x);
        drawTentacle(backCtx, head.x + Math.cos(ang) * radius * 0.72, head.y + Math.sin(ang) * radius * 0.55, tip.x, tip.y, i * 0.8, thick);
      }
      drawHead(frontCtx, head.x, head.y, radius);
    };

    draw();
    const later = [120, 400, 1200].map((ms) => window.setTimeout(draw, ms));
    const onResize = () => draw();
    window.addEventListener("resize", onResize);
    window.addEventListener("scroll", onResize, { passive: true });
    return () => {
      later.forEach((id) => window.clearTimeout(id));
      window.removeEventListener("resize", onResize);
      window.removeEventListener("scroll", onResize);
    };
  }, [enabled]);

  return (
    <>
      <canvas ref={canvasRef} className="octo-canvas" aria-hidden="true" />
      <canvas ref={frontRef} className="octo-canvas-front" aria-hidden="true" />
    </>
  );
}
