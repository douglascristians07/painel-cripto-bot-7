export type Ohlc = [number, number, number, number];

export type Position = {
  coin: string;
  instId: string;
  szi: number;
  side: "long" | "short" | "";
  contracts: number;
  entry: number;
  mid: number;
  upnl: number;
  lev: number;
  margin: string;
  value: number;
  marginUsed: number;
  stop: number | null;
  alvo: number | null;
  legacy: boolean;
};

export type Closed = {
  t: number;
  coin: string;
  pnl: number;
  fee: number;
  px: number;
  reason: "alvo" | "stop" | "lucro" | "perda" | "anterior";
};

export type ClosedTrade = Closed & {
  side: "long" | "short" | "";
  entry: number | null;
  lev: number;
  openedAt: number;
  result: string;
};

export type WatchCoin = {
  coin: string;
  instId: string;
  mark: number;
  prev: number;
  vol: number;
  changePct: number;
};

export type AlertSource = "fast30" | "pre2h" | "";

export type LastAlert = {
  t: number;
  pair: string;
  coin: string;
  side: string;
  source: AlertSource;
};

export type LastFilter = {
  t: number;
  pair: string;
  coin: string;
  side: string;
  source: AlertSource;
  passed: boolean;
  pst: number | null;
  close: number | null;
  sma8: number | null;
  sma21: number | null;
  vol: number | null;
  volMa20: number | null;
  reason: string;
};

export type FeedStats = {
  trades: number;
  wins: number;
  losses: number;
  winRate: number;
  gain: number;
  loss: number;
  net: number;
};

export type LiveStatus = "conectando" | "ao vivo" | "consulta" | "atrasado" | "sem sinal";

export type Snapshot = {
  at: number;
  feedAt: number;
  status: LiveStatus;
  missing: boolean;
  equity: number | null;
  available: number | null;
  dayStart: number | null;
  hasTradeStats: boolean;
  nextMarginPct: number | null;
  lastResult: "gain" | "loss" | null;
  frozen: boolean;
  marginUsed: number | null;
  maxPositions: number;
  openCount: number;
  positions: Position[];
  closed: Closed[];
  trades: ClosedTrade[];
  watch: WatchCoin[];
  lastAlert: LastAlert | null;
  lastFilter: LastFilter | null;
  stats: FeedStats | null;
  equityCurve: { t: number; equity: number }[];
  candles: Record<string, Ohlc[]>;
  error: string | null;
};

export type LiveEvent =
  | { kind: "open"; coin: string; t: number }
  | { kind: "close"; coin: string; t: number; net: number; px: number };

type Listener = (snap: Snapshot) => void;
type EventListener = (ev: LiveEvent) => void;

type FeedPosition = {
  instId?: string;
  coin?: string;
  side?: string;
  contracts?: number;
  notional_usdt?: number;
  leverage?: number;
  entry?: number;
  mark?: number;
  upl_usdt?: number;
  margin_usdt?: number;
  sl?: number | null;
  tp?: number | null;
};

type FeedTrade = {
  instId?: string;
  coin?: string;
  side?: string;
  leverage?: number;
  entry?: number;
  exit?: number;
  pnl_usdt?: number;
  result?: string;
  opened_at?: string;
  closed_at?: string;
};

type FeedFile = {
  updated_at?: string;
  exchange?: string;
  equity_usdt?: number;
  available_usdt?: number;
  day_start_equity?: number;
  frozen?: boolean;
  max_positions?: number;
  open_count?: number;
  positions?: FeedPosition[];
  trades?: FeedTrade[];
  equity_curve?: [string, number][];
  stats?: {
    trades?: number;
    wins?: number;
    losses?: number;
    win_rate?: number;
    gain_usdt?: number;
    loss_usdt?: number;
    net_usdt?: number;
  };
  last_alert?: { time?: string; pair?: string; side?: string; source?: string } | null;
  last_filter?: {
    time?: string;
    pair?: string;
    side?: string;
    source?: string;
    passed?: boolean;
    pst?: number;
    close?: number;
    sma8?: number;
    sma21?: number;
    vol?: number;
    vol_ma20?: number;
    reason?: string;
  } | null;
  next_margin_pct?: number;
  last_result?: "gain" | "loss" | null;
};

const FEED_API = "https://api.github.com/repos/douglascristians07/painel-cripto-bot-7/contents/feed.json?ref=feed";
const FEED_RAW = "https://raw.githubusercontent.com/douglascristians07/painel-cripto-bot-7/feed/feed.json";
const POLL_MS = 90_000;
const MARKET_MS = 30_000;
const STALE_MS = 5 * 60_000;
const MAX_BACKOFF_MS = 15 * 60_000;

function num(v: unknown): number {
  const n = typeof v === "number" ? v : Number(v);
  return isFinite(n) ? n : 0;
}

function numOrNull(v: unknown): number | null {
  if (v == null || v === "") return null;
  const n = typeof v === "number" ? v : Number(v);
  return isFinite(n) ? n : null;
}

function alertSource(v: unknown): AlertSource {
  return v === "pre2h" || v === "fast30" ? v : "";
}

function parseTime(v: unknown): number {
  if (typeof v === "number" && isFinite(v)) return v < 1e12 ? v * 1000 : v;
  if (typeof v !== "string" || !v) return 0;
  const t = Date.parse(v);
  return isFinite(t) ? t : 0;
}

export function coinFromInst(instId: string, coin?: string): string {
  const raw = String(coin || instId || "").toUpperCase();
  return raw
    .replace(/\.P$/i, "")
    .replace(/-USDT-SWAP$/i, "")
    .replace(/-USDT$/i, "")
    .replace(/USDT$/i, "")
    .replace(/-SWAP$/i, "") || raw;
}

export function instFromCoin(coin: string, instId?: string): string {
  if (instId && instId.includes("-")) return instId;
  const base = coinFromInst(instId || coin, coin);
  return base + "-USDT-SWAP";
}

function winRatePct(rate: number | undefined, wins: number, trades: number): number {
  if (typeof rate === "number" && isFinite(rate)) return rate <= 1 ? Math.round(rate * 100) : Math.round(rate);
  return trades ? Math.round((wins / trades) * 100) : 0;
}

function emptySnap(): Snapshot {
  return {
    at: 0,
    feedAt: 0,
    status: "conectando",
    missing: true,
    equity: null,
    available: null,
    dayStart: null,
    hasTradeStats: false,
    nextMarginPct: null,
    lastResult: null,
    frozen: false,
    marginUsed: null,
    maxPositions: 3,
    openCount: 0,
    positions: [],
    closed: [],
    trades: [],
    watch: [],
    lastAlert: null,
    lastFilter: null,
    stats: null,
    equityCurve: [],
    candles: {},
    error: null,
  };
}

export class LiveFeed {
  private listeners = new Set<Listener>();
  private eventListeners = new Set<EventListener>();
  private snap: Snapshot = emptySnap();
  private pollTimer = 0;
  private marketTimer = 0;
  private staleTimer = 0;
  private alive = true;
  private primed = false;
  private seenTrades = new Set<string>();
  private seenOpens = new Set<string>();
  private backoffMs = POLL_MS;
  private nextPollAt = 0;
  private fetching = false;

  subscribe(fn: Listener): () => void {
    this.listeners.add(fn);
    fn(this.snap);
    return () => this.listeners.delete(fn);
  }

  onEvent(fn: EventListener): () => void {
    this.eventListeners.add(fn);
    return () => this.eventListeners.delete(fn);
  }

  start(): void {
    this.alive = true;
    void this.refreshFeed();
    void this.refreshMarket();
    this.pollTimer = window.setInterval(() => void this.refreshFeed(), 5000);
    this.marketTimer = window.setInterval(() => void this.refreshMarket(), MARKET_MS);
    this.staleTimer = window.setInterval(() => this.markStale(), 1000);
    document.addEventListener("visibilitychange", this.onVis);
  }

  stop(): void {
    this.alive = false;
    window.clearInterval(this.pollTimer);
    window.clearInterval(this.marketTimer);
    window.clearInterval(this.staleTimer);
    document.removeEventListener("visibilitychange", this.onVis);
  }

  private onVis = () => {
    if (document.visibilityState === "visible") {
      this.nextPollAt = 0;
      void this.refreshFeed();
      void this.refreshMarket();
    }
  };

  private emit(): void {
    for (const fn of this.listeners) fn(this.snap);
  }

  private fire(ev: LiveEvent): void {
    for (const fn of this.eventListeners) fn(ev);
  }

  private markStale(): void {
    if (!this.snap.feedAt) return;
    const age = Date.now() - this.snap.feedAt;
    const status: LiveStatus = age > STALE_MS ? "sem sinal" : "ao vivo";
    if (status !== this.snap.status) {
      this.snap = { ...this.snap, status };
      this.emit();
    }
  }

  private async refreshFeed(): Promise<void> {
    if (!this.alive || this.fetching) return;
    if (Date.now() < this.nextPollAt) return;
    this.fetching = true;
    try {
      const feed = await this.loadFeed();
      this.backoffMs = POLL_MS;
      this.nextPollAt = Date.now() + POLL_MS;
      this.applyFeed(feed);
      void this.refreshMarket();
    } catch (err) {
      const status = err instanceof FeedHttpError ? err.status : 0;
      if (status === 403 || status === 429) {
        this.backoffMs = Math.min(MAX_BACKOFF_MS, Math.max(POLL_MS, this.backoffMs * 2));
      } else {
        this.backoffMs = POLL_MS;
      }
      this.nextPollAt = Date.now() + this.backoffMs;
      const message = err instanceof Error ? err.message : "falha de rede";
      if (!this.snap.feedAt) {
        this.snap = { ...this.snap, missing: true, status: status === 404 ? "conectando" : "sem sinal", error: message };
        this.emit();
      }
    } finally {
      this.fetching = false;
    }
  }

  private async loadFeed(): Promise<FeedFile> {
    let primaryErr: unknown = null;
    try {
      const primary = await this.fetchFeed(FEED_API, true);
      if (primary) return primary;
    } catch (err) {
      primaryErr = err;
    }
    try {
      const fallback = await this.fetchFeed(FEED_RAW + "?t=" + Date.now(), false);
      if (fallback) return fallback;
    } catch (err) {
      if (!primaryErr) primaryErr = err;
    }
    if (primaryErr) throw primaryErr;
    throw new FeedHttpError(404, "feed ausente");
  }

  private async fetchFeed(url: string, api: boolean): Promise<FeedFile | null> {
    const headers: Record<string, string> = api ? { Accept: "application/vnd.github.raw" } : {};
    const r = await fetch(url, { headers, cache: "no-store" });
    if (r.status === 404) return null;
    if (r.status === 403 || r.status === 429) throw new FeedHttpError(r.status, "limite GitHub " + r.status);
    if (!r.ok) throw new FeedHttpError(r.status, "feed HTTP " + r.status);
    const data = await r.json() as FeedFile;
    if (!data || typeof data !== "object") throw new Error("feed inválido");
    return data;
  }

  private applyFeed(feed: FeedFile): void {
    const positions = (feed.positions || []).map((p) => this.mapPosition(p));
    const trades = (feed.trades || []).map((t, i) => this.mapTrade(t, i)).filter((t) => t.t > 0);
    const closed = trades.map(({ side: _s, entry: _e, ...c }) => c).sort((a, b) => a.t - b.t);
    const stats = feed.stats ? {
      trades: num(feed.stats.trades),
      wins: num(feed.stats.wins),
      losses: num(feed.stats.losses),
      winRate: winRatePct(feed.stats.win_rate, num(feed.stats.wins), num(feed.stats.trades)),
      gain: num(feed.stats.gain_usdt),
      loss: num(feed.stats.loss_usdt),
      net: num(feed.stats.net_usdt),
    } : null;
    const curve = (feed.equity_curve || [])
      .map(([iso, equity]) => ({ t: parseTime(iso), equity: num(equity) }))
      .filter((p) => p.t > 0);
    const alert = feed.last_alert && (feed.last_alert.pair || feed.last_alert.time) ? {
      t: parseTime(feed.last_alert.time),
      pair: String(feed.last_alert.pair || ""),
      coin: coinFromInst(String(feed.last_alert.pair || "")),
      side: String(feed.last_alert.side || ""),
      source: alertSource(feed.last_alert.source),
    } : null;
    const filter = feed.last_filter && (feed.last_filter.pair || feed.last_filter.time || feed.last_filter.reason) ? {
      t: parseTime(feed.last_filter.time),
      pair: String(feed.last_filter.pair || ""),
      coin: coinFromInst(String(feed.last_filter.pair || "")),
      side: String(feed.last_filter.side || ""),
      source: alertSource(feed.last_filter.source),
      passed: Boolean(feed.last_filter.passed),
      pst: numOrNull(feed.last_filter.pst),
      close: numOrNull(feed.last_filter.close),
      sma8: numOrNull(feed.last_filter.sma8),
      sma21: numOrNull(feed.last_filter.sma21),
      vol: numOrNull(feed.last_filter.vol),
      volMa20: numOrNull(feed.last_filter.vol_ma20),
      reason: String(feed.last_filter.reason || ""),
    } : null;
    const feedAt = parseTime(feed.updated_at) || Date.now();
    const age = Date.now() - feedAt;

    if (this.primed) {
      for (const p of positions) {
        const key = p.instId + ":" + p.entry;
        if (!this.seenOpens.has(key)) this.fire({ kind: "open", coin: p.coin, t: Date.now() });
      }
      for (const t of trades) {
        const key = t.coin + ":" + t.t;
        if (!this.seenTrades.has(key)) this.fire({ kind: "close", coin: t.coin, t: t.t, net: t.pnl, px: t.px });
      }
    }
    this.seenOpens = new Set(positions.map((p) => p.instId + ":" + p.entry));
    this.seenTrades = new Set(trades.map((t) => t.coin + ":" + t.t));
    this.primed = true;

    this.snap = {
      ...this.snap,
      at: Date.now(),
      feedAt,
      status: age > STALE_MS ? "sem sinal" : "ao vivo",
      missing: false,
      equity: numOrNull(feed.equity_usdt),
      available: numOrNull(feed.available_usdt),
      dayStart: numOrNull(feed.day_start_equity),
      hasTradeStats: Array.isArray(feed.trades) && Boolean(feed.stats && typeof feed.stats === "object"),
      nextMarginPct: numOrNull(feed.next_margin_pct),
      lastResult: feed.last_result === "gain" || feed.last_result === "loss" ? feed.last_result : null,
      frozen: Boolean(feed.frozen),
      marginUsed: positions.reduce((s, p) => s + p.marginUsed, 0),
      maxPositions: (() => {
        const n = numOrNull(feed.max_positions);
        return n != null && n > 0 ? n : 3;
      })(),
      openCount: (() => {
        const n = numOrNull(feed.open_count);
        return n != null && n >= 0 ? n : positions.length;
      })(),
      positions,
      closed,
      trades: [...trades].sort((a, b) => b.t - a.t),
      lastAlert: alert,
      lastFilter: filter,
      stats,
      equityCurve: curve,
      error: null,
    };
    this.emit();
  }

  private mapPosition(p: FeedPosition): Position {
    const instId = String(p.instId || instFromCoin(String(p.coin || "")));
    const coin = coinFromInst(instId, p.coin);
    const side = String(p.side || "").toLowerCase();
    const contracts = num(p.contracts);
    return {
      coin,
      instId,
      szi: side === "short" ? -Math.abs(contracts) : Math.abs(contracts),
      side: side === "short" ? "short" : side === "long" ? "long" : "",
      contracts: Math.abs(contracts),
      entry: num(p.entry),
      mid: num(p.mark) || num(p.entry),
      upnl: num(p.upl_usdt),
      lev: num(p.leverage),
      margin: "cross",
      value: num(p.notional_usdt),
      marginUsed: num(p.margin_usdt),
      stop: numOrNull(p.sl),
      alvo: numOrNull(p.tp),
      legacy: false,
    };
  }

  private mapTrade(t: FeedTrade, i: number): ClosedTrade {
    const instId = String(t.instId || instFromCoin(String(t.coin || "")));
    const coin = coinFromInst(instId, t.coin);
    const pnl = num(t.pnl_usdt);
    const result = String(t.result || "");
    const reason: Closed["reason"] = result === "gain" ? "alvo" : result === "stop" ? "stop" : pnl >= 0 ? "lucro" : "perda";
    const side = String(t.side || "").toLowerCase();
    return {
      t: parseTime(t.closed_at) || parseTime(t.opened_at) || i,
      coin,
      pnl,
      fee: 0,
      px: num(t.exit),
      reason,
      side: side === "short" ? "short" : side === "long" ? "long" : "",
      entry: numOrNull(t.entry),
      lev: num(t.leverage),
      openedAt: parseTime(t.opened_at),
      result,
    };
  }

  private async refreshMarket(): Promise<void> {
    if (!this.alive) return;
    const coins = new Map<string, string>();
    for (const p of this.snap.positions) coins.set(p.coin, p.instId);
    if (this.snap.lastAlert?.coin) coins.set(this.snap.lastAlert.coin, instFromCoin(this.snap.lastAlert.coin, this.snap.lastAlert.pair));
    if (this.snap.lastFilter?.coin) coins.set(this.snap.lastFilter.coin, instFromCoin(this.snap.lastFilter.coin, this.snap.lastFilter.pair));
    for (const t of this.snap.trades.slice(0, 8)) coins.set(t.coin, instFromCoin(t.coin));
    if (!coins.size) return;

    const watch: WatchCoin[] = [];
    const candles = { ...this.snap.candles };
    await Promise.all([...coins.entries()].slice(0, 10).map(async ([coin, instId]) => {
      try {
        const ticker = await fetch("https://www.okx.com/api/v5/market/ticker?instId=" + encodeURIComponent(instId)).then((r) => r.json()) as {
          data?: { last?: string; open24h?: string; volCcy24h?: string }[];
        };
        const row = ticker.data?.[0];
        if (row) {
          const mark = num(row.last);
          const prev = num(row.open24h);
          watch.push({
            coin,
            instId,
            mark,
            prev,
            vol: num(row.volCcy24h),
            changePct: prev ? ((mark - prev) / prev) * 100 : 0,
          });
        }
      } catch {
        /* keep previous watch row if the ticker fails */
      }
      try {
        const raw = await fetch("https://www.okx.com/api/v5/market/candles?instId=" + encodeURIComponent(instId) + "&bar=1m").then((r) => r.json()) as {
          data?: string[][];
        };
        if (Array.isArray(raw.data) && raw.data.length) {
          candles[coin] = raw.data.slice(0, 32).reverse().map((c) => [num(c[1]), num(c[2]), num(c[3]), num(c[4])]);
        }
      } catch {
        /* keep previous candles */
      }
    }));

    if (!this.alive) return;
    this.snap = {
      ...this.snap,
      watch: watch.length ? watch : this.snap.watch,
      candles,
    };
    this.emit();
  }
}

class FeedHttpError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}
