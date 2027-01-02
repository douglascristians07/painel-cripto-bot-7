import { useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import {
  BOT_START, brt, brtDayStart, coinStyle, displaySma, fmtK, px, signedPct, signedUsd, usd,
} from "./format";
import { LiveFeed, type Closed, type LiveEvent, type Ohlc, type Position, type Snapshot } from "./live";
import {
  fallbackCtVal, fetchCandles, fetchCtVal, fetchMark, formatPnlUsdt, instFromCoin,
  pnlPctMargin, positionPnl, smaSeries,
} from "./market";
import { OctopusLayer, type PanelId } from "./Octopus";
import { applyChrome, LAYOUT_KEY, POLVO_KEY, readLayout, readPolvo, readStackCut, readTheme, THEME_KEY, writePref, writeStackCut, type Layout, type Theme } from "./prefs";
import { SettingsButton, SettingsPanel } from "./Settings";
import { ClosedTradesSheet } from "./ClosedTrades";
import { downloadReport } from "./report";

function CoinBadge({ coin, size = 24 }: { coin: string; size?: number }) {
  const [bg, fg, glyph] = coinStyle(coin);
  return (
    <span className="coin" data-octo-coin={coin} style={{ width: size, height: size, background: bg, color: fg, fontSize: Math.round(size * 0.48) }}>
      {glyph}
    </span>
  );
}

function useCountUp(target: number | null, ms = 750): number | null {
  const [v, setV] = useState<number | null>(target);
  const from = useRef<number | null>(target);
  useEffect(() => {
    if (target == null) return;
    if (from.current == null) {
      from.current = target;
      setV(target);
      return;
    }
    const start = performance.now();
    const a = from.current;
    let raf = 0;
    const step = (now: number) => {
      const k = Math.min(1, (now - start) / ms);
      const e = 1 - Math.pow(1 - k, 3);
      const next = a + (target - a) * e;
      setV(next);
      if (k < 1) raf = requestAnimationFrame(step);
      else from.current = target;
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [target, ms]);
  return v;
}

function smaPath(vals: (number | null)[], y: (v: number) => number, x: (i: number) => number): string {
  let d = "";
  let started = false;
  vals.forEach((v, i) => {
    if (v == null) { started = false; return; }
    d += (started ? " L " : "M ") + x(i) + " " + y(v);
    started = true;
  });
  return d;
}

function Candles({
  ohlc, entry, stop, alvo, sma8, sma21, h = 112,
}: {
  ohlc: [number, number, number, number][];
  entry?: number;
  stop?: number | null;
  alvo?: number | null;
  sma8?: (number | null)[];
  sma21?: (number | null)[];
  h?: number;
}) {
  if (!ohlc.length) return <div className="empty">Sem velas ainda</div>;
  const w = 260;
  const vals: number[] = [];
  for (const c of ohlc) vals.push(c[1], c[2]);
  if (entry !== undefined) vals.push(entry);
  if (stop != null) vals.push(stop);
  if (alvo != null) vals.push(alvo);
  for (const v of sma8 ?? []) if (v != null) vals.push(v);
  for (const v of sma21 ?? []) if (v != null) vals.push(v);
  let mn = Math.min(...vals);
  let mx = Math.max(...vals);
  if (mx - mn < 1e-12) { mx += 1; mn -= 1; }
  const padX = 6;
  const padY = 8;
  const y = (v: number) => padY + (1 - (v - mn) / (mx - mn)) * (h - 2 * padY);
  const step = (w - 2 * padX) / Math.max(1, ohlc.length);
  const xAt = (i: number) => padX + (i + 0.5) * step;
  const bw = Math.max(2.2, Math.min(6, step * 0.62));
  const last = ohlc[ohlc.length - 1];
  const white = sma8 ? smaPath(sma8, y, xAt) : "";
  const yellow = sma21 ? smaPath(sma21, y, xAt) : "";
  return (
    <svg data-octo-chart="candles" viewBox={"0 0 " + w + " " + h} width="100%" height={h} preserveAspectRatio="xMidYMid meet" style={{ display: "block" }}>
      <text x={padX} y={12} fontSize="11" fontFamily="ui-monospace, monospace" fill="var(--muted)">{mx >= 100 ? mx.toFixed(2) : mx.toFixed(4)}</text>
      <text x={padX} y={h - 2} fontSize="11" fontFamily="ui-monospace, monospace" fill="var(--muted)">{mn >= 100 ? mn.toFixed(2) : mn.toFixed(4)}</text>
      {entry !== undefined && <line x1={padX} x2={w - padX} y1={y(entry)} y2={y(entry)} stroke="#94A3B8" strokeDasharray="3 3" />}
      {alvo != null && <line x1={padX} x2={w - padX} y1={y(alvo)} y2={y(alvo)} stroke="#10B981" strokeDasharray="4 3" strokeWidth="1.4" opacity="0.85" />}
      {ohlc.map((c, i) => {
        const cx = xAt(i);
        const up = c[3] >= c[0];
        const col = up ? "#10B981" : "#EF4444";
        const top = y(Math.max(c[0], c[3]));
        const bot = y(Math.min(c[0], c[3]));
        return (
          <g key={i}>
            <line x1={cx} x2={cx} y1={y(c[1])} y2={y(c[2])} stroke={col} strokeWidth="1.4" />
            <rect x={cx - bw / 2} y={top} width={bw} height={Math.max(1.8, bot - top)} rx="0.8" fill={col} />
          </g>
        );
      })}
      {white && <path d={white} fill="none" stroke="#111827" strokeWidth="3.2" strokeLinejoin="round" strokeLinecap="round" opacity="0.35" />}
      {white && <path d={white} fill="none" stroke="#FFFFFF" strokeWidth="1.8" strokeLinejoin="round" strokeLinecap="round" />}
      {yellow && <path d={yellow} fill="none" stroke="#F5C518" strokeWidth="1.8" strokeLinejoin="round" strokeLinecap="round" />}
      {stop != null && (
        <g>
          <line x1={padX + (w - 2 * padX) * 0.35} x2={w - padX - 8} y1={y(stop)} y2={y(stop)} stroke="#2563EB" strokeWidth="2" strokeLinecap="round" />
          <rect x={w - padX - 18} y={y(stop) - 4} width="18" height="8" rx="4" fill="#2563EB" />
        </g>
      )}
      <circle cx={padX + (ohlc.length - 0.5) * step} cy={y(last[3])} r="4" fill={last[3] >= (entry ?? last[0]) ? "#10B981" : "#EF4444"} stroke="var(--card)" strokeWidth="1.4" />
    </svg>
  );
}

function HeroChart({ pts, labels }: { pts: number[]; labels: string[] }) {
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const [box, setBox] = useState({ w: 640, h: 168 });
  const [hover, setHover] = useState<number | null>(null);
  const [focus, setFocus] = useState(-1);

  useEffect(() => {
    const el = wrapRef.current;
    if (!el) return;
    const measure = () => {
      const w = Math.max(240, Math.round(el.clientWidth));
      const h = window.innerWidth < 780 ? 132 : 176;
      setBox({ w, h });
    };
    measure();
    const ro = typeof ResizeObserver !== "undefined" ? new ResizeObserver(measure) : null;
    ro?.observe(el);
    window.addEventListener("resize", measure);
    const onFocus = (ev: Event) => setFocus((ev as CustomEvent<number>).detail);
    window.addEventListener("cb7-chart-focus", onFocus);
    return () => {
      ro?.disconnect();
      window.removeEventListener("resize", measure);
      window.removeEventListener("cb7-chart-focus", onFocus);
    };
  }, []);

  if (pts.length < 2) return <div className="empty">Curva começa quando o feed da OKX chegar</div>;
  const { w, h } = box;
  let mn = Math.min(...pts);
  let mx = Math.max(...pts);
  if (mx - mn < 1e-6) { mx += 1; mn -= 1; }
  const padL = 52;
  const padR = 16;
  const padT = 16;
  const padB = 28;
  const x = (i: number) => padL + (i / (pts.length - 1)) * (w - padL - padR);
  const y = (v: number) => padT + (1 - (v - mn) / (mx - mn)) * (h - padT - padB);
  const zeroY = y(0);
  const last = pts[pts.length - 1];
  const active = hover ?? (focus >= 0 ? Math.round((focus / 20) * (pts.length - 1)) : pts.length - 1);
  const tip = pts[Math.max(0, Math.min(pts.length - 1, active))];
  const tipLabel = labels[Math.max(0, Math.min(labels.length - 1, active))] || "";

  const segs: { d: string; up: boolean }[] = [];
  for (let i = 1; i < pts.length; i++) {
    const up = pts[i] >= 0 && pts[i - 1] >= 0 ? true : pts[i] < 0 && pts[i - 1] < 0 ? false : pts[i] >= 0;
    segs.push({
      d: "M" + x(i - 1).toFixed(1) + " " + y(pts[i - 1]).toFixed(1) + " L" + x(i).toFixed(1) + " " + y(pts[i]).toFixed(1),
      up,
    });
  }

  return (
    <div
      ref={wrapRef}
      className="hero-chart"
      data-octo-chart="pnl"
      onMouseMove={(e) => {
        const r = e.currentTarget.getBoundingClientRect();
        const px = ((e.clientX - r.left) / r.width) * w;
        const i = Math.round(((px - padL) / Math.max(1, w - padL - padR)) * (pts.length - 1));
        setHover(Math.max(0, Math.min(pts.length - 1, i)));
      }}
      onMouseLeave={() => setHover(null)}
      onTouchStart={(e) => {
        const touch = e.touches[0];
        if (!touch) return;
        const r = e.currentTarget.getBoundingClientRect();
        const px = ((touch.clientX - r.left) / r.width) * w;
        const i = Math.round(((px - padL) / Math.max(1, w - padL - padR)) * (pts.length - 1));
        setHover(Math.max(0, Math.min(pts.length - 1, i)));
      }}
    >
      <svg viewBox={"0 0 " + w + " " + h} width={w} height={h} style={{ display: "block", width: "100%", height: "auto" }}>
        {[0, 0.5, 1].map((k) => {
          const v = mn + (mx - mn) * (1 - k);
          const yy = padT + k * (h - padT - padB);
          return (
            <g key={k}>
              <line x1={padL} x2={w - padR} y1={yy} y2={yy} stroke="var(--line)" strokeWidth="1" />
              <text x={padL - 8} y={yy + 4} textAnchor="end" fontSize="12" fontFamily="ui-monospace, monospace" fill="var(--muted)">{signedUsd(v)}</text>
            </g>
          );
        })}
        {mn < 0 && mx > 0 && <line x1={padL} x2={w - padR} y1={zeroY} y2={zeroY} stroke="var(--ink)" strokeWidth="1.2" strokeDasharray="4 3" opacity="0.55" />}
        {segs.map((s, i) => (
          <path key={i} d={s.d} fill="none" stroke={pts[i + 1] >= pts[i] ? "#10B981" : "#EF4444"} strokeWidth="2.6" strokeLinecap="round" />
        ))}
        <circle cx={x(pts.length - 1)} cy={y(last)} r="5" fill={last >= pts[0] ? "#10B981" : "#EF4444"} stroke="var(--card)" strokeWidth="2" />
        <text x={Math.min(w - padR - 4, x(pts.length - 1) - 8)} y={Math.max(14, y(last) - 10)} textAnchor="end" fontSize="13" fontWeight="800" fontFamily="ui-monospace, monospace" fill={last >= pts[0] ? "#059669" : "#EF4444"}>
          {usd(last)}
        </text>
        {hover != null || focus >= 0 ? (
          <g>
            <line x1={x(active)} x2={x(active)} y1={padT} y2={h - padB} stroke="var(--muted)" strokeDasharray="3 3" />
            <circle cx={x(active)} cy={y(tip)} r="5.5" fill="var(--card)" stroke={tip >= 0 ? "#10B981" : "#EF4444"} strokeWidth="2" />
          </g>
        ) : null}
        <text x={padL} y={h - 8} fontSize="12" fontFamily="ui-monospace, monospace" fill="var(--muted)">{labels[0] || "início"}</text>
        <text x={w - padR} y={h - 8} textAnchor="end" fontSize="12" fontFamily="ui-monospace, monospace" fill="var(--muted)">{labels[labels.length - 1] || "agora"}</text>
      </svg>
      {(hover != null || focus >= 0) && (
        <div className="chart-tip" style={{ left: Math.min(w - 120, Math.max(8, x(active) - 40)) }}>
          <b>{signedUsd(tip)}</b>
          <span>{tipLabel}</span>
        </div>
      )}
    </div>
  );
}

const RULES: [string, string][] = [
  ["1. Sinais Águia", "Opera os alertas FAST de 30 min e analisa também o gráfico dos pré-alertas de 2 horas, com preferência pelos de maior volume primeiro. Compra (long) e venda (short)."],
  ["2. Uma por vez", "Apenas uma posição aberta; quando fecha, entra no próximo alerta novo."],
  ["3. Entrada", "A mercado logo que o alerta aparece. Alertas com mais de 10 min são ignorados."],
  ["4. Margem e alavancagem", "Alavancagem mínima de 20x e até 50x, margem cruzada, 5% da banca de margem por operação. Moedas abaixo de 20x ficam de fora."],
  ["5. Stop e alvo na corretora", "Alvo +50% e stop -25% da margem, registrados na própria OKX."],
  ["6. Saídas", "Sai no alvo ou no stop."],
  ["7. Freio do dia", "Se o prejuízo do dia chegar a 30% da banca (saldo no início do dia), novas entradas congelam."],
  ["8. Somente leitura", "Este painel só acompanha a conta. Não envia ordens, não saca e não pede chave."],
  ["9. Ciclo contínuo", "Até 3 operações ao mesmo tempo. Fechou uma (stop ou gain), abre outra no próximo alerta com 5% da banca após gain ou 2% após loss."],
  ["10. Gain e stop", "Gain de 50% e stop loss de 25% sobre a margem."],
  ["11. Margem após resultado", "Se deu gain, mantém entrada de 5% da banca; se deu loss, a próxima entrada é de 2%."],
  ["12. Filtro TradingView", "Só entra se o PST (Pivot SuperTrend), a SMA branca (8), a SMA amarela (21) e o volume confirmarem a direção do alerta. Os indicadores são lidos em 30 min nos alertas FAST e em 2 h nos pré-alertas. Senão, pula e espera o próximo."],
];

function sourceChip(source?: string): string {
  if (source === "fast30") return "FAST 30m";
  if (source === "pre2h") return "Pré 2h";
  return "";
}

function fmtVol(n: number): string {
  if (n >= 1000) return fmtK(n).replace("$", "");
  if (n >= 10) return n.toFixed(1);
  return n.toFixed(2);
}

function agoLabel(feedAt: number, now: number): string {
  if (!feedAt) return "aguardando feed";
  const sec = Math.max(0, Math.round((now - feedAt) / 1000));
  if (sec < 60) return "atualizado há " + sec + "s";
  const min = Math.round(sec / 60);
  return "atualizado há " + min + " min";
}

function statusLabel(s: Snapshot["status"], feedAt: number, now: number): string {
  if (s === "sem sinal") return "bot sem sinal";
  if (!feedAt) return "aguardando feed";
  return agoLabel(feedAt, now);
}

export default function App() {
  const [snap, setSnap] = useState<Snapshot | null>(null);
  const [now, setNow] = useState(Date.now());
  const [theme, setTheme] = useState<Theme>(() => readTheme());
  const [layout, setLayout] = useState<Layout>(() => readLayout());
  const [polvo, setPolvo] = useState(() => readPolvo());
  const [stackCut, setStackCut] = useState(() => readStackCut());
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [tradesOpen, setTradesOpen] = useState(false);
  const [painelScale, setPainelScale] = useState(1);
  const [painelH, setPainelH] = useState(0);
  const [painelFluid, setPainelFluid] = useState(() => readLayout() === "painel" && window.innerWidth >= 1056);
  const [stampIdx, setStampIdx] = useState(0);
  const [stopIdx, setStopIdx] = useState(0);
  const [floats, setFloats] = useState<{ id: number; text: string; good: boolean; dx: number }[]>([]);
  const [chartCoin, setChartCoin] = useState("BTC");
  const [marks, setMarks] = useState<Record<string, number>>({});
  const [ctVals, setCtVals] = useState<Record<string, number>>({});
  const ctRef = useRef<Record<string, number>>({});
  const [markLive, setMarkLive] = useState(false);
  const [chartBars, setChartBars] = useState<Record<"1m" | "5m" | "30m", Ohlc[]>>({ "1m": [], "5m": [], "30m": [] });
  const [slamKey, setSlamKey] = useState(0);

  const deckRef = useRef<HTMLDivElement | null>(null);
  const deckBoxRef = useRef<HTMLDivElement | null>(null);
  const arenaRef = useRef<HTMLDivElement | null>(null);
  const panelRefs = useRef<Partial<Record<PanelId, HTMLDivElement | null>>>({});
  const closedRef = useRef<Closed[]>([]);

  useEffect(() => {
    const feed = new LiveFeed();
    const off = feed.subscribe(setSnap);
    const offEv = feed.onEvent((ev: LiveEvent) => {
      if (ev.kind === "open") {
        const id = Date.now();
        setFloats((f) => [...f.slice(-2), { id, text: "abriu " + ev.coin, good: true, dx: -36 }]);
        window.setTimeout(() => setFloats((f) => f.filter((x) => x.id !== id)), 2600);
      } else {
        setStampIdx(0);
        setSlamKey((k) => k + 1);
        const id = Date.now();
        setFloats((f) => [...f.slice(-2), { id, text: signedUsd(ev.net), good: ev.net >= 0, dx: 28 }]);
        window.setTimeout(() => setFloats((f) => f.filter((x) => x.id !== id)), 2600);
      }
    });
    feed.start();
    return () => { off(); offEv(); feed.stop(); };
  }, []);

  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), 1000);
    return () => { window.clearInterval(id); };
  }, []);

  useEffect(() => {
    applyChrome(theme, layout);
    writePref(THEME_KEY, theme);
    writePref(LAYOUT_KEY, layout);
    writePref(POLVO_KEY, polvo ? "1" : "0");
  }, [theme, layout, polvo]);

  useEffect(() => {
    const measure = () => {
      if (layout !== "painel") {
        setPainelScale(1);
        setPainelH(0);
        setPainelFluid(false);
        return;
      }
      const avail = Math.max(280, window.innerWidth - 16);
      if (avail >= 1040) {
        setPainelFluid(true);
        setPainelScale(1);
        setPainelH(0);
        return;
      }
      setPainelFluid(false);
      const next = avail / 1040;
      setPainelScale(next);
      const box = deckBoxRef.current;
      if (box) setPainelH(box.offsetHeight * next);
    };
    measure();
    const box = deckBoxRef.current;
    const ro = typeof ResizeObserver !== "undefined" && box ? new ResizeObserver(measure) : null;
    if (box && ro) ro.observe(box);
    window.addEventListener("resize", measure);
    return () => {
      window.removeEventListener("resize", measure);
      ro?.disconnect();
    };
  }, [layout, snap, theme]);

  const positions = snap?.positions ?? [];
  const closed = useMemo(() => (snap?.closed ?? []).filter((c) => c.t >= BOT_START), [snap]);
  closedRef.current = [...closed].reverse();
  const wins = snap?.stats?.wins ?? closed.filter((c) => c.pnl - c.fee > 0).length;
  const tradeCount = snap?.stats?.trades ?? closed.length;
  const winRate = snap?.stats?.winRate ?? (closed.length ? Math.round((wins / closed.length) * 100) : 0);
  const stackClosed = useMemo(() => closed.filter((c) => c.t >= stackCut), [closed, stackCut]);
  const placarTrades = useMemo(() => (snap?.trades ?? []).filter((t) => t.t >= stackCut), [snap, stackCut]);
  const placarGains = placarTrades.filter((t) => t.reason === "alvo" || t.result === "gain").length;
  const placarStops = placarTrades.filter((t) => t.reason === "stop" || t.result === "stop").length;
  const placarWins = placarTrades.filter((t) => t.pnl > 0).length;
  const placarLosses = placarTrades.filter((t) => t.pnl <= 0).length;
  const placarRate = placarTrades.length ? Math.round((placarWins / placarTrades.length) * 100) : 0;
  const placarWinPct = placarTrades.length ? ((placarWins / placarTrades.length) * 100).toFixed(1) + "%" : "—";
  const placarLossPct = placarTrades.length ? ((placarLosses / placarTrades.length) * 100).toFixed(1) + "%" : "—";
  const totalWon = stackClosed.filter((c) => c.pnl - c.fee > 0).reduce((s, c) => s + c.pnl - c.fee, 0);
  const totalLost = stackClosed.filter((c) => c.pnl - c.fee <= 0).reduce((s, c) => s + c.pnl - c.fee, 0);
  const todayNet = (() => {
    if (!snap || snap.missing) return null;
    if (snap.hasTradeStats) {
      const start = brtDayStart(now);
      const closedToday = (snap.trades ?? []).filter((t) => t.t >= start).reduce((s, t) => s + t.pnl, 0);
      return closedToday + positions.reduce((s, p) => s + p.upnl, 0);
    }
    if (snap.equity != null && snap.dayStart != null) return snap.equity - snap.dayStart;
    return null;
  })();
  const unreal = positions.reduce((s, p) => s + p.upnl, 0);
  const marginUsed = positions.reduce((s, p) => s + p.marginUsed, 0) || (snap?.marginUsed ?? 0);
  const maxPositions = snap?.maxPositions && snap.maxPositions > 0 ? snap.maxPositions : 3;
  const openCount = snap?.openCount != null ? snap.openCount : positions.length;
  const walletValue = snap?.equity ?? 0;
  const inPlay = walletValue > 0 ? (marginUsed / walletValue) * 100 : 0;
  const ringPct = Math.max(0, Math.min(100, inPlay));
  const frozen = Boolean(snap?.frozen);
  const equity = useMemo(() => (snap?.equityCurve ?? []).map((p) => p.equity), [snap]);
  const equityLabels = useMemo(() => (snap?.equityCurve ?? []).map((p) => brt(p.t, true)), [snap]);

  const recentClosed = useMemo(() => [...closed].reverse(), [closed]);
  const closedTrades = snap?.trades ?? [];
  const stamp = recentClosed.length ? recentClosed[stampIdx % recentClosed.length] : null;
  const sortedPos = useMemo(() => [...positions].sort((a, b) => b.upnl - a.upnl), [positions]);
  const best = sortedPos[0];
  const stopPos = positions.length ? positions[stopIdx % positions.length] : undefined;
  const lastTrade = closedTrades[0];
  const watch = snap?.watch ?? [];
  const held = new Set(positions.map((p) => p.coin));
  const feedReady = Boolean(snap && !snap.missing && snap.equity != null);

  const balanceShown = useCountUp(feedReady ? snap?.equity ?? null : null);
  const todayShown = useCountUp(todayNet);

  useEffect(() => {
    const panels: PanelId[] = ["stop", "carimbo", "aposta", "pilhas", "graficos", "filtros", "oport"];
    let i = 0;
    const id = window.setInterval(() => {
      i += 1;
      const p = panels[i % panels.length];
      if (p === "stop") setStopIdx((k) => k + 1);
      if (p === "carimbo" && closedRef.current.length) {
        setStampIdx((k) => (k + 1) % closedRef.current.length);
        setSlamKey((k) => k + 1);
      }
    }, 3400);
    return () => window.clearInterval(id);
  }, []);

  const setPanel = (id: PanelId) => (el: HTMLDivElement | null) => { panelRefs.current[id] = el; };
  const focusClass = () => "card";

  const filters = [
    { code: "3 POS", ok: openCount <= maxPositions },
    { code: "CRUZ", ok: positions.every((p) => p.margin === "cross") },
    { code: "ALAV", ok: positions.every((p) => p.lev >= 20) },
    { code: "STOP", ok: positions.every((p) => p.stop != null) },
    { code: "ALVO", ok: positions.every((p) => p.alvo != null) },
    { code: "FREIO", ok: !frozen },
  ];
  const filtersOk = filters.every((f) => f.ok);

  const stopPct = stopPos && stopPos.entry ? ((stopPos.mid - stopPos.entry) / stopPos.entry) * 100 * (stopPos.szi < 0 ? -1 : 1) : 0;
  const stopDistPct = stopPos && stopPos.stop !== null && stopPos.entry ? ((stopPos.stop - stopPos.entry) / stopPos.entry) * 100 : null;
  const filledBars = Math.round((ringPct / 100) * 10);

  const openKey = positions.map((p) => p.instId).join(",");
  useEffect(() => {
    if (!positions.length) {
      setChartCoin("BTC");
      return;
    }
    setChartCoin((cur) => positions.some((p) => p.coin === cur) ? cur : positions[0].coin);
  }, [openKey]);

  useEffect(() => {
    let alive = true;
    const tick = async () => {
      if (!positions.length) {
        if (alive) setMarkLive(false);
        return;
      }
      try {
        const nextMarks: Record<string, number> = {};
        const nextCt: Record<string, number> = {};
        await Promise.all(positions.map(async (p) => {
          const mark = await fetchMark(p.instId);
          if (mark != null) nextMarks[p.instId] = mark;
          const cached = ctRef.current[p.instId];
          if (cached) nextCt[p.instId] = cached;
          else {
            const ct = await fetchCtVal(p.instId);
            if (ct != null) {
              ctRef.current[p.instId] = ct;
              nextCt[p.instId] = ct;
            }
          }
        }));
        if (!alive) return;
        if (Object.keys(nextMarks).length) {
          setMarks((prev) => ({ ...prev, ...nextMarks }));
          setMarkLive(true);
        } else setMarkLive(false);
        if (Object.keys(nextCt).length) setCtVals((prev) => ({ ...prev, ...nextCt }));
      } catch {
        if (alive) setMarkLive(false);
      }
    };
    void tick();
    const id = window.setInterval(() => { void tick(); }, 1500);
    return () => { alive = false; window.clearInterval(id); };
  }, [openKey]);

  const chartPos = positions.find((p) => p.coin === chartCoin);
  const chartInst = chartPos?.instId || instFromCoin(chartCoin || "BTC");
  useEffect(() => {
    let alive = true;
    const tick = async () => {
      try {
        const [m1, m5, m30] = await Promise.all([
          fetchCandles(chartInst, "1m"),
          fetchCandles(chartInst, "5m"),
          fetchCandles(chartInst, "30m"),
        ]);
        if (!alive) return;
        setChartBars({ "1m": m1, "5m": m5, "30m": m30 });
      } catch {
        /* keep previous candles */
      }
    };
    void tick();
    const id = window.setInterval(() => { void tick(); }, 5000);
    return () => { alive = false; window.clearInterval(id); };
  }, [chartInst]);

  const liveRows = positions.map((p) => {
    const mark = marks[p.instId];
    const ct = ctVals[p.instId] ?? fallbackCtVal(p);
    const live = markLive && mark != null && ct != null;
    const pnl = live ? positionPnl(p, mark, ct) : p.upnl;
    return { p, pnl, pct: pnlPctMargin(pnl, p.marginUsed), live };
  });
  const liveTotal = liveRows.reduce((s, r) => s + r.pnl, 0);

  const stackBuckets = useMemo(() => {
    const map = new Map<string, { label: string; wins: Closed[]; losses: Closed[] }>();
    for (const c of stackClosed) {
      const label = brt(c.t).slice(0, 2) + "h";
      const day = brt(c.t, true).slice(0, 5);
      const key = day + " " + label;
      const cur = map.get(key) || { label, wins: [], losses: [] };
      if (c.pnl - c.fee >= 0) cur.wins.push(c); else cur.losses.push(c);
      map.set(key, cur);
    }
    return Array.from(map.values()).slice(-8);
  }, [stackClosed]);

  const live = snap?.status ?? "conectando";
  const dotClass = "dot" + (live === "ao vivo" ? " on" : live === "sem sinal" ? " bad" : "");

  return (
    <div className={"page layout-" + layout + " theme-" + theme}>
      <div className="topbar">
        <div className="brand">
          <svg width="24" height="24" viewBox="0 0 24 24" aria-hidden="true">
            <circle cx="12" cy="12" r="11" fill="#12161C" />
            <g transform="rotate(-26 12 12)">
              <rect x="7.5" y="7.5" width="3.2" height="9" rx="1.6" fill="#FFFFFF" />
              <rect x="13.3" y="7.5" width="3.2" height="9" rx="1.6" fill="#FFFFFF" />
            </g>
          </svg>
          <strong>CRIPTO BOT 7</strong>
          <span>painel polvo · dinheiro real</span>
        </div>
        <div className="settings-wrap">
          <SettingsButton open={settingsOpen} onToggle={() => setSettingsOpen((v) => !v)} />
          {settingsOpen && (
            <SettingsPanel
              theme={theme}
              layout={layout}
              polvo={polvo}
              onTheme={setTheme}
              onLayout={setLayout}
              onPolvo={setPolvo}
              onResetStacks={() => {
                const next = Date.now();
                writeStackCut(next);
                setStackCut(next);
              }}
              onClose={() => setSettingsOpen(false)}
            />
          )}
        </div>
        <div className="livebox">
          <span className="mono clock">{brt(now)} BRT</span>
          <span className="livepill"><span className={dotClass} />{statusLabel(live, snap?.feedAt ?? 0, now)}</span>
        </div>
      </div>
      <div
        className="scale-slot"
        style={layout === "painel" && painelScale < 1 ? { height: painelH || undefined } : undefined}
      >
      <div
        className="deck"
        ref={deckBoxRef}
        style={layout === "painel" ? (painelFluid ? {
          width: "100%",
          maxWidth: "none",
        } : {
          width: 1040,
          maxWidth: 1040,
          transform: painelScale < 1 ? "scale(" + painelScale + ")" : undefined,
          transformOrigin: "top left",
        }) : undefined}
      >
        <div className="card hero">
          <div>
            <div className="balance" data-octo-num="saldo">{balanceShown == null ? "—" : usd(balanceShown)}</div>
            <div className="hero-meta">
              <span className="chip" style={{ background: (todayNet ?? 0) >= 0 ? "#10B981" : "#EF4444" }}>{todayShown == null ? "—" : signedUsd(todayShown)}</span>
              <span className="mono" style={{ fontSize: 14, color: "var(--muted)" }}>hoje · aberto {feedReady ? signedUsd(unreal) : "—"}</span>
            </div>
            <div className="mono" style={{ fontSize: 13, color: "var(--muted)", marginTop: 6 }}>
              OKX · disponível {snap?.available == null ? "—" : usd(snap.available)}
            </div>
          </div>
          <div className="hero-chart-wrap">
            <button
              type="button"
              className="report-btn"
              disabled={!feedReady || !snap}
              onClick={() => { if (snap) void downloadReport(snap, stackCut); }}
            >
              Baixar relatório
            </button>
            <HeroChart pts={equity} labels={equityLabels} />
          </div>
          <div className="stats">
            <div><span>acertos</span><b data-octo-num="acertos">{feedReady ? wins : "—"}<span style={{ color: "#A1AAB6", fontWeight: 600 }}>/{feedReady ? tradeCount : "—"}</span></b></div>
            <div><span>taxa</span><b data-octo-num="taxa">{feedReady && tradeCount ? winRate + "%" : "—"}</b></div>
            <div><span>abertas</span><b data-octo-num="abertas">{feedReady ? openCount : "—"}<span style={{ color: "#A1AAB6", fontWeight: 600 }}>/{feedReady ? maxPositions : "—"}</span></b></div>
          </div>
        </div>

        {snap?.missing && <div className="card" style={{ marginTop: 10 }}>Aguardando o feed da OKX. Os números aparecem quando o bot publicar feed.json.</div>}

        <div ref={deckRef} style={{ position: "relative" }}>

          <div className="row1">
            <div ref={setPanel("oport")} data-panel="oport" className={focusClass()}>
              <div className="head">
                <span className="title">Novas oportunidades</span>
                <span className="sub">{watch.length} no radar · <b style={{ color: "#059669" }}>{openCount} abertas</b></span>
              </div>
              {(snap?.lastFilter || snap?.lastAlert) && (
                <div style={{ marginBottom: 8 }}>
                  <div className="mono" style={{ fontSize: 13, display: "flex", flexWrap: "wrap", gap: 8, alignItems: "center" }}>
                    <span>
                      último alerta {(snap.lastFilter?.coin || snap.lastAlert?.coin || snap.lastFilter?.pair || snap.lastAlert?.pair || "—")}
                      {" · "}
                      {snap.lastFilter?.side || snap.lastAlert?.side || "—"}
                      {(snap.lastFilter?.t || snap.lastAlert?.t) ? " · " + brt(snap.lastFilter?.t || snap.lastAlert?.t || 0, true) : ""}
                    </span>
                    {sourceChip(snap.lastFilter?.source || snap.lastAlert?.source) && (
                      <span className="chip" style={{ background: "#2563EB" }}>{sourceChip(snap.lastFilter?.source || snap.lastAlert?.source)}</span>
                    )}
                    {snap.lastFilter && (
                      <span className="chip" style={{ background: snap.lastFilter.passed ? "#10B981" : "#EF4444" }}>
                        {snap.lastFilter.passed ? "filtro ok" : "pulado: " + displaySma(snap.lastFilter.reason || "sem motivo")}
                      </span>
                    )}
                  </div>
                  {snap.lastFilter && (
                    <div className="mono filter-inds">
                      <span>PST {snap.lastFilter.pst == null ? "—" : px(snap.lastFilter.pst)}</span>
                      <span>SMA branca {snap.lastFilter.sma8 == null ? "—" : px(snap.lastFilter.sma8)}</span>
                      <span>SMA amarela {snap.lastFilter.sma21 == null ? "—" : px(snap.lastFilter.sma21)}</span>
                      <span>vol {snap.lastFilter.vol == null ? "—" : fmtVol(snap.lastFilter.vol)}{snap.lastFilter.volMa20 != null ? " / " + fmtVol(snap.lastFilter.volMa20) : ""}</span>
                    </div>
                  )}
                </div>
              )}
              <div className="tiles">
                {(watch.length ? watch : []).map((c) => (
                  <div key={c.coin} className={"tile" + (held.has(c.coin) ? " held" : "")}>
                    <CoinBadge coin={c.coin} size={22} />
                    <b style={{ color: held.has(c.coin) ? "#059669" : "var(--ink)" }}>{c.coin}</b>
                    <span className="mono" style={{ fontSize: 12, color: c.changePct >= 0 ? "#059669" : "#EF4444" }}>{signedPct(c.changePct)}</span>
                    <div className="bar" style={{ background: held.has(c.coin) ? "#10B981" : "#CBD5E1" }} />
                  </div>
                ))}
              </div>
              {!watch.length && <div className="empty">{snap?.lastAlert ? "Sem cotação ainda para o último alerta." : "Aguardando o próximo alerta FAST."}</div>}
            </div>

            <div ref={setPanel("stop")} data-panel="stop" className={focusClass()}>
              <div className="head">
                <span className="title">Braço move o stop</span>
                <span className="sub">{positions.length ? openCount + "/" + maxPositions + " abertas" : "sem posição"}</span>
              </div>
              {stopPos ? (
                <div className="stopgrid">
                  <div style={{ position: "relative" }}>
                    <Candles ohlc={snap?.candles[stopPos.coin] ?? []} entry={stopPos.entry} stop={stopPos.stop} alvo={stopPos.alvo} h={116} />
                    <span className="mono" style={{
                      position: "absolute", right: 2, top: 2, background: stopPct >= 0 ? "#10B981" : "#EF4444", color: "#fff",
                      fontSize: 10, fontWeight: 800, padding: "2px 6px", borderRadius: 6,
                    }}>{signedPct(stopPct)}</span>
                  </div>
                  <div>
                    <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                      <CoinBadge coin={stopPos.coin} size={22} />
                      <b style={{ fontSize: 14 }}>{stopPos.coin}</b>
                    </div>
                    <div style={{ fontSize: 22, fontWeight: 900, marginTop: 4, color: stopPos.upnl >= 0 ? "#10B981" : "#EF4444" }}>{signedUsd(stopPos.upnl)}</div>
                    <div className="kv">
                      <div><span>entrada</span><b>{px(stopPos.entry)}</b></div>
                      <div><span>agora</span><b>{px(stopPos.mid)}</b></div>
                      <div><span>stop</span><b style={{ color: "#2563EB" }}>{stopDistPct !== null ? signedPct(stopDistPct) : px(stopPos.stop)}</b></div>
                      <div><span>alvo</span><b style={{ color: "#059669" }}>{px(stopPos.alvo)}</b></div>
                    </div>
                  </div>
                </div>
              ) : <div className="empty">Nenhuma posição aberta agora.</div>}
              {positions.length > 1 && (
                <div className="stop-list">
                  {positions.map((p, i) => (
                    <button
                      key={p.instId + ":" + p.entry}
                      type="button"
                      className={"stop-chip" + (stopPos && p.coin === stopPos.coin && p.entry === stopPos.entry ? " on" : "")}
                      onClick={() => setStopIdx(i)}
                    >
                      <CoinBadge coin={p.coin} size={16} />
                      <b>{p.coin}</b>
                      <span style={{ color: p.upnl >= 0 ? "#10B981" : "#EF4444" }}>{signedUsd(p.upnl)}</span>
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>

          <div className="mid">
            <div className="col">
              <div ref={setPanel("filtros")} data-panel="filtros" className={focusClass()}>
                <div className="head">
                  <span className="title">Seis chaves</span>
                  <span className="sub">{filters.filter((f) => !f.ok).length} desligadas</span>
                </div>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 10 }}>
                  <div>
                    <div style={{ fontWeight: 800, fontSize: 13 }}>{stopPos ? stopPos.coin : "—"}</div>
                    <span className="mono" style={{
                      display: "inline-block", marginTop: 3, background: filtersOk ? "#10B981" : "#EF4444", color: "#fff",
                      fontSize: 9.5, fontWeight: 800, padding: "2px 7px", borderRadius: 6,
                    }}>{filtersOk ? "REGRAS OK" : "ATENÇÃO"}</span>
                  </div>
                  {stopPos && <CoinBadge coin={stopPos.coin} size={28} />}
                </div>
                <div className="switches">
                  {filters.map((f) => (
                    <div key={f.code} className="sw">
                      <div className={"track" + (f.ok ? " on" : "")}><div className="knob" /></div>
                      <small>{f.code}</small>
                    </div>
                  ))}
                </div>
              </div>

              <div ref={setPanel("placar")} data-panel="placar" className={focusClass()}>
                <div className="head">
                  <span className="title">Placar</span>
                  <span className="sub">{feedReady ? placarTrades.length + " operações" : "—"}</span>
                </div>
                <div className="placar">
                  <div><span>Gains</span><b className="good">{feedReady ? placarGains : "—"}</b></div>
                  <div><span>Stops</span><b className="bad">{feedReady ? placarStops : "—"}</b></div>
                  <div><span>Acertos</span><b className="good">{feedReady ? placarWinPct : "—"}</b></div>
                  <div><span>Erros</span><b className="bad">{feedReady ? placarLossPct : "—"}</b></div>
                  <div className="placar-rate"><span>Taxa</span><b>{feedReady && placarTrades.length ? placarRate + "%" : "—"}</b></div>
                </div>
              </div>

              <div data-panel="pnl" className={focusClass()}>
                <div className="head">
                  <span className="title">PNL</span>
                  <span className="sub">{positions.length ? (markLive ? "ao vivo" : "feed") : "sem posição"}</span>
                </div>
                {!positions.length ? (
                  <div className="empty">sem posição</div>
                ) : (
                  <>
                    <div className="pnl-big" style={{ color: liveTotal >= 0 ? "#10B981" : "#EF4444" }}>
                      {feedReady ? formatPnlUsdt(liveTotal) : "—"}
                    </div>
                    <div className="pnl-rows">
                      {liveRows.map(({ p, pnl, pct }) => (
                        <div key={p.instId + ":" + p.entry} className="pnl-row">
                          <span className="pnl-coin">
                            <CoinBadge coin={p.coin} size={18} />
                            <b>{p.coin}</b>
                          </span>
                          <span className="mono">{(p.side || (p.szi < 0 ? "short" : "long"))} · {p.lev}x</span>
                          <span className="mono pnl-val" style={{ color: pnl >= 0 ? "#10B981" : "#EF4444" }}>
                            {formatPnlUsdt(pnl)}{pct == null ? "" : " · " + signedPct(pct)}
                          </span>
                        </div>
                      ))}
                    </div>
                  </>
                )}
              </div>

            </div>

            <div ref={arenaRef} className="arena">
              {floats.map((f) => (
                <div key={f.id} className="float-pnl" style={{ left: "calc(50% + " + f.dx + "px)", top: "24%", background: f.good ? "#10B981" : "#EF4444" }}>
                  {f.text}
                </div>
              ))}
            </div>

            <div className="col">
              <div
                ref={setPanel("carimbo")}
                data-panel="carimbo"
                className={focusClass() + " clickable"}
                role="button"
                tabIndex={0}
                aria-label="Abrir operações fechadas"
                onClick={() => setTradesOpen(true)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    setTradesOpen(true);
                  }
                }}
              >
                <div className="head">
                  <span className="title">Carimbo de saída</span>
                  <span className="sub">{closed.length} carimbadas · toque para ver</span>
                </div>
                {stamp ? (() => {
                  const net = stamp.pnl - stamp.fee;
                  const good = net >= 0;
                  const word = stamp.reason === "alvo" ? "ALVO" : stamp.reason === "stop" ? "STOP" : good ? "LUCRO" : "PERDA";
                  return (
                    <div className="stamp-ticket">
                      <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                        <CoinBadge coin={stamp.coin} size={18} />
                        <b style={{ fontSize: 12 }}>{stamp.coin}</b>
                      </div>
                      <div style={{ fontSize: 22, fontWeight: 900, color: good ? "#10B981" : "#EF4444", marginTop: 4 }}>{signedUsd(net)}</div>
                      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginTop: 8 }}>
                        <div key={slamKey + "-" + stamp.t} className="stamp-word" style={{
                          border: "2.5px solid " + (good ? "#10B981" : "#EF4444"),
                          color: good ? "#10B981" : "#EF4444",
                          background: good ? "rgba(16,185,129,0.08)" : "rgba(239,68,68,0.08)",
                        }}>{word}</div>
                        <svg width="46" height="44" viewBox="0 0 46 44" aria-hidden="true">
                          <ellipse cx="23" cy="8" rx="7" ry="6" fill="#C68A4B" />
                          <path d="M18 11 L28 11 L26 24 L20 24 Z" fill="#A96E35" />
                          <rect x="8" y="24" width="30" height="7" rx="3" fill="#D49B5A" />
                          <rect x="5" y="31" width="36" height="6" rx="2" fill="#1E252D" />
                        </svg>
                      </div>
                      <div className="mono" style={{ fontSize: 9.5, color: "var(--muted)", marginTop: 6 }}>{brt(stamp.t, true)} · saída {px(stamp.px)}</div>
                    </div>
                  );
                })() : <div className="empty">Nenhuma saída desde o início do bot.</div>}
              </div>

              <div ref={setPanel("aposta")} data-panel="aposta" className={focusClass()}>
                <div className="head">
                  <span className="title">Tamanho da aposta</span>
                  <span className="sub">{feedReady ? Math.round(inPlay) + "% da carteira" : "—"}</span>
                </div>
                <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                  <svg className="aposta-gauge" viewBox="0 0 96 96" width="168" height="168">
                    <circle cx="48" cy="48" r="40" fill="none" stroke="var(--track)" strokeWidth="7" />
                    <circle cx="48" cy="48" r="40" fill="none" stroke="#2563EB" strokeWidth="7" strokeLinecap="round" strokeDasharray={(ringPct / 100) * 251 + " 260"} transform="rotate(-90 48 48)" />
                    <circle cx="48" cy="48" r="30" fill="var(--tile)" stroke="var(--line)" />
                    <text x="48" y="46" textAnchor="middle" fontSize="16" fontWeight="800" fill="var(--ink)">{feedReady ? Math.round(inPlay) + "%" : "—"}</text>
                    <text x="48" y="60" textAnchor="middle" fontSize="8" fontWeight="700" fill="var(--muted)">da carteira</text>
                  </svg>
                  <div style={{ minWidth: 0 }}>
                    <div className="mono" style={{ fontSize: 10, color: "var(--muted)" }}>Margem em uso</div>
                    <div style={{ fontSize: 21, fontWeight: 900 }}>{feedReady ? usd(marginUsed) : "—"}</div>
                    <div className="mono" style={{ fontSize: 10, color: "var(--muted)", marginTop: 2 }}>
                      {feedReady ? openCount + "/" + maxPositions + " posições" : "—"}
                    </div>
                    <div className="mono" style={{ fontSize: 11, marginTop: 3 }}>
                      PNL aberto{" "}
                      <b style={{ color: unreal >= 0 ? "#10B981" : "#EF4444" }}>{feedReady ? signedUsd(unreal) : "—"}</b>
                    </div>
                    <div className="mono" style={{ fontSize: 10, color: "var(--muted)", marginTop: 2 }}>
                      carteira {feedReady && snap?.equity != null ? usd(snap.equity) : "—"}
                    </div>
                    {snap?.nextMarginPct != null && (
                      <div className="mono" style={{ fontSize: 11, color: "var(--ink)", marginTop: 3, fontWeight: 700 }}>
                        próxima entrada: {snap.nextMarginPct}% da banca
                      </div>
                    )}
                    {lastTrade && (
                      <div className="mono" style={{ fontSize: 10, color: "var(--muted)", marginTop: 3 }}>
                        última saída {lastTrade.coin} · {signedUsd(lastTrade.pnl)}
                      </div>
                    )}
                  </div>
                </div>
                <div style={{ display: "grid", gridTemplateColumns: "repeat(10, 1fr)", gap: 4, marginTop: 10 }}>
                  {Array.from({ length: 10 }).map((_, i) => (
                    <div key={i} style={{ height: 16, borderRadius: 3, background: i < filledBars ? (i === filledBars - 1 ? "#2563EB" : "#93B4E8") : "var(--track)" }} />
                  ))}
                </div>
              </div>
            </div>
          </div>

          <div className="bot">
            <div className="col">
              <div ref={setPanel("graficos")} data-panel="graficos" className={focusClass()}>
                <div className="head">
                  <span className="title">Gráficos rápidos</span>
                  <span className="sub">{chartCoin} · 1m / 5m / 30m</span>
                </div>
                <div className="coin-pick">
                  {(positions.length ? positions : [{ coin: "BTC", instId: "BTC-USDT-SWAP" } as Position]).map((p) => (
                    <button
                      key={p.coin}
                      type="button"
                      className={"coin-chip" + (chartCoin === p.coin ? " on" : "")}
                      onClick={() => setChartCoin(p.coin)}
                    >
                      <CoinBadge coin={p.coin} size={16} />
                      <b>{p.coin}</b>
                    </button>
                  ))}
                </div>
                <div className="charts">
                  {(["1m", "5m", "30m"] as const).map((bar) => {
                    const all = chartBars[bar];
                    const ohlc = all.slice(-22);
                    const closes = all.map((c) => c[3]);
                    const sma8 = smaSeries(closes, 8).slice(-22);
                    const sma21 = smaSeries(closes, 21).slice(-22);
                    const last = ohlc[ohlc.length - 1];
                    const ch = chartPos?.entry && last
                      ? ((last[3] - chartPos.entry) / chartPos.entry) * 100 * (chartPos.szi < 0 ? -1 : 1)
                      : null;
                    return (
                      <div key={bar} className="chartlet">
                        <Candles
                          ohlc={ohlc}
                          entry={chartPos?.entry}
                          stop={chartPos?.stop}
                          alvo={chartPos?.alvo}
                          sma8={sma8}
                          sma21={sma21}
                          h={86}
                        />
                        <div className="chart-foot">
                          <span className="chart-foot-coin">
                            <CoinBadge coin={chartCoin} size={18} />
                            <b>{bar}</b>
                          </span>
                          <span className="mono" style={{ fontWeight: 800, fontSize: 11.5, color: (ch ?? 0) >= 0 ? "#10B981" : "#EF4444" }}>
                            {ch == null ? "—" : signedPct(ch)}
                          </span>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              <div className="card">
                <div className="head">
                  <span className="title">Maiores altas</span>
                  <span className="sub">maior {best ? <b style={{ color: "var(--ink)" }}>{best.coin} <span style={{ color: best.upnl >= 0 ? "#059669" : "#EF4444" }}>{signedUsd(best.upnl)}</span></b> : "—"}</span>
                </div>
                <LiftRow positions={positions} />
              </div>
            </div>

            <div ref={setPanel("pilhas")} data-panel="pilhas" className={focusClass()} style={{ display: "flex", flexDirection: "column", justifyContent: "space-between" }}>
              <div className="head">
                <span className="title">Pilhas de moedas</span>
                <span className="sub">{stackClosed.length} operações</span>
              </div>
              <div style={{ position: "relative" }}>
                <div className="watermark">{stackClosed.length}</div>
                <div className="stacks" style={{ gridTemplateColumns: "repeat(" + Math.max(1, stackBuckets.length) + ", minmax(0, 1fr))" }}>
                  {stackBuckets.map((b, idx) => (
                    <div key={idx} className={"bucket" + (idx === stackBuckets.length - 1 ? " now" : "")}>
                      <div style={{ display: "flex", flexDirection: "column-reverse", alignItems: "center", gap: 2 }}>
                        {b.wins.slice(-5).map((c, j) => <CoinBadge key={j} coin={c.coin} size={18} />)}
                      </div>
                      <span className="mono" style={{ fontSize: 8.5, color: "var(--muted)" }}>{b.label}</span>
                      <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 2, minHeight: 48 }}>
                        {b.losses.slice(-3).map((c, j) => <CoinBadge key={j} coin={c.coin} size={16} />)}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", marginTop: 10, paddingTop: 8, borderTop: "1px solid var(--line)" }}>
                <div><span style={{ fontSize: 20, fontWeight: 900, color: "#10B981" }}>{signedUsd(totalWon)}</span> <span className="mono" style={{ fontSize: 11, color: "var(--muted)" }}>ganho</span></div>
                <div className="mono" style={{ fontSize: 11, color: "var(--muted)" }}>stops/saídas <b style={{ color: "#EF4444", fontSize: 13 }}>{signedUsd(totalLost)}</b></div>
              </div>
            </div>
          </div>
        </div>

        <div className="card" style={{ marginTop: 12 }}>
          <div className="head">
            <span className="title">Posições abertas na OKX</span>
            <span className="sub">{feedReady ? positions.length : "—"} abertas · aberto {feedReady ? signedUsd(unreal) : "—"}</span>
          </div>
          <div className="pos-cards">
            {positions.map((p) => <PosCard key={p.coin} p={p} />)}
            {!positions.length && <div className="empty">Nenhuma posição aberta.</div>}
          </div>
          <div className="desk-table">
            <table>
              <thead>
                <tr><th>Moeda</th><th>Qtd</th><th>Entrada</th><th>Agora</th><th>Stop</th><th>Alvo</th><th>Aberto</th><th>Margem</th></tr>
              </thead>
              <tbody>
                {positions.map((p) => (
                  <tr key={p.coin}>
                    <td style={{ fontWeight: 700 }}><span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}><CoinBadge coin={p.coin} size={18} />{p.coin}{p.legacy ? " · antiga" : ""}</span></td>
                    <td>{p.szi}</td><td>{px(p.entry)}</td><td>{px(p.mid)}</td>
                    <td style={{ color: "#EF4444" }}>{px(p.stop)}</td>
                    <td style={{ color: "#059669" }}>{px(p.alvo)}</td>
                    <td style={{ color: p.upnl >= 0 ? "#10B981" : "#EF4444", fontWeight: 800 }}>{signedUsd(p.upnl)}</td>
                    <td>{p.lev}x {p.margin === "cross" ? "cruz." : "isol."}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        <div className="card" style={{ marginTop: 12 }}>
          <div style={{ fontWeight: 800, fontSize: 16, marginBottom: 8 }}>Como funciona o CRIPTO BOT 7</div>
          <div className="rules">
            {RULES.map(([t, d]) => (
              <div key={t} className="rule"><b>{displaySma(t)}</b><p>{displaySma(d)}</p></div>
            ))}
          </div>
        </div>

        <div className="foot">
          Painel pessoal de acompanhamento do CRIPTO BOT 7, somente leitura. Os números vêm do feed da OKX publicado pelo bot e se atualizam sozinhos.
          Última leitura {snap?.feedAt ? brt(snap.feedAt) + " (Brasília)" : "ainda não chegou"}.
          Não é um produto oficial da OKX. Taxa de acerto desde 01/01/2027 21:08, horário de Brasília.
        </div>
      </div>
      </div>
      <OctopusLayer
        enabled={polvo}
        positions={positions}
        watchCoins={watch.map((c) => c.coin)}
        panelRefs={panelRefs}
      />
      {tradesOpen && <ClosedTradesSheet trades={closedTrades} onClose={() => setTradesOpen(false)} />}
    </div>
  );
}

function PosCard({ p }: { p: Position }) {
  return (
    <div className="pos-card">
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
        <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
          <CoinBadge coin={p.coin} size={20} />
          <b style={{ fontSize: 13 }}>{p.coin}</b>
          {p.legacy && <span className="mono" style={{ fontSize: 10, color: "var(--muted)" }}>antiga</span>}
        </div>
        <span className="mono" style={{ fontWeight: 800, color: p.upnl >= 0 ? "#10B981" : "#EF4444" }}>{signedUsd(p.upnl)}</span>
      </div>
      <div className="mono" style={{ fontSize: 10.5, color: "var(--muted)", marginTop: 4 }}>
        {p.szi} @ {px(p.entry)} · agora {px(p.mid)} · {p.lev}x {p.margin === "cross" ? "cruzada" : "isolada"}
      </div>
      <div className="mono" style={{ fontSize: 10.5, marginTop: 2 }}>
        <span style={{ color: "#EF4444" }}>stop {px(p.stop)}</span> · <span style={{ color: "#059669" }}>alvo {px(p.alvo)}</span>
      </div>
    </div>
  );
}

function LiftRow({ positions }: { positions: Position[] }) {
  const mx = Math.max(0.08, ...positions.map((p) => Math.abs(p.upnl)), 0.08);
  const style: CSSProperties = { gridTemplateColumns: "repeat(" + Math.max(1, positions.length) + ", minmax(0, 1fr))" };
  if (!positions.length) return <div className="empty">Sem posições para comparar.</div>;
  return (
    <div className="lifts" style={style}>
      {positions.map((p) => {
        const good = p.upnl >= 0;
        const bh = Math.max(10, Math.round((Math.abs(p.upnl) / mx) * 58));
        return (
          <div key={p.coin} style={{ display: "flex", flexDirection: "column", alignItems: "center" }}>
            <div className="lift">
              <span className="mono" style={{ fontSize: 9.5, fontWeight: 700, color: good ? "#059669" : "#EF4444" }}>{signedUsd(p.upnl)}</span>
              <div style={{
                width: "70%", height: good ? bh : 14, borderRadius: "10px 10px 4px 4px",
                background: good ? "linear-gradient(180deg, rgba(16,185,129,0.85), rgba(16,185,129,0.18))" : "linear-gradient(180deg, rgba(239,68,68,0.22), rgba(239,68,68,0.75))",
                display: "flex", justifyContent: "center", paddingTop: 2,
              }}>
                <CoinBadge coin={p.coin} size={20} />
              </div>
            </div>
            <span className="mono" style={{ fontSize: 9, fontWeight: 700, marginTop: 4 }}>{p.coin}</span>
          </div>
        );
      })}
    </div>
  );
}
