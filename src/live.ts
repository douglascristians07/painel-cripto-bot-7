import { ACCOUNT, BOT_START, INFO_URL, WS_URL } from "./format";

export type Ohlc = [number, number, number, number];

export type Position = {
  coin: string;
  szi: number;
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

export type Fill = {
  tid: number;
  t: number;
  coin: string;
  dir: string;
  sz: number;
  px: number;
  pnl: number;
  fee: number;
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
};

export type WatchCoin = {
  coin: string;
  mark: number;
  prev: number;
  vol: number;
  changePct: number;
};

export type WhalePrint = {
  t: number;
  coin: string;
  buyer: string;
  px: number;
  sz: number;
  ntl: number;
};

export type RangeInfo = {
  coin: string;
  low: number;
  high: number;
  inside: boolean;
};

export type LiveStatus = "conectando" | "ao vivo" | "consulta" | "atrasado" | "sem sinal";

export type Snapshot = {
  at: number;
  status: LiveStatus;
  ws: boolean;
  spot: number | null;
  hold: number | null;
  acct: number | null;
  marginUsed: number | null;
  positions: Position[];
  fills: Fill[];
  closed: Closed[];
  watch: WatchCoin[];
  whales: WhalePrint[];
  ranges: Record<string, RangeInfo>;
  candles: Record<string, Ohlc[]>;
  error: string | null;
};

export type LiveEvent =
  | { kind: "open"; coin: string; t: number }
  | { kind: "close"; coin: string; t: number; net: number; px: number };

type RawFill = {
  tid?: number;
  time: number;
  coin: string;
  dir: string;
  sz: string;
  px: string;
  closedPnl: string;
  fee: string;
};

type RawOrder = {
  coin: string;
  orderType?: string;
  triggerPx?: string;
  isTrigger?: boolean;
  triggerCondition?: string;
  side?: string;
};

type Listener = (snap: Snapshot) => void;
type EventListener = (ev: LiveEvent) => void;

const WHALE_MIN = 25_000;
const POLL_MS = 5000;
const FILLS_MS = 15000;
const SLOW_MS = 30000;

async function postInfo<T>(body: object): Promise<T> {
  const r = await fetch(INFO_URL, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  if (!r.ok) throw new Error("Hyperliquid HTTP " + r.status);
  return r.json() as Promise<T>;
}

function num(v: string | number | null | undefined): number {
  const n = typeof v === "number" ? v : Number(v);
  return isFinite(n) ? n : 0;
}

function mapFill(f: RawFill): Fill {
  return {
    tid: f.tid ?? f.time,
    t: f.time,
    coin: f.coin,
    dir: f.dir,
    sz: num(f.sz),
    px: num(f.px),
    pnl: num(f.closedPnl),
    fee: num(f.fee),
  };
}

function isClose(dir: string): boolean {
  return dir.includes("Close") || dir.includes("Liquidat") || dir.includes(">");
}

export function groupClosed(fills: Fill[], exits: { coin: string; t: number; kind: "alvo" | "stop" }[]): Closed[] {
  const out: Closed[] = [];
  const sorted = [...fills].sort((a, b) => a.t - b.t || a.tid - b.tid);
  for (const f of sorted) {
    if (!isClose(f.dir)) continue;
    const last = out[out.length - 1];
    if (last && last.coin === f.coin && f.t - last.t < 120000) {
      last.pnl += f.pnl;
      last.fee += f.fee;
      last.t = f.t;
      last.px = f.px;
    } else {
      out.push({ t: f.t, coin: f.coin, pnl: f.pnl, fee: f.fee, px: f.px, reason: "perda" });
    }
  }
  for (const c of out) {
    if (c.t < BOT_START) {
      c.reason = "anterior";
      continue;
    }
    const hit = exits.find((e) => e.coin === c.coin && Math.abs(e.t - c.t) < 20000);
    if (hit) c.reason = hit.kind;
    else c.reason = c.pnl - c.fee >= 0 ? "lucro" : "perda";
  }
  return out;
}

export function enrichClosed(fills: Fill[], closed: Closed[]): ClosedTrade[] {
  const sorted = [...fills].sort((a, b) => a.t - b.t || a.tid - b.tid);
  return closed.map((c) => {
    const closeFill = [...sorted].reverse().find((f) => f.coin === c.coin && isClose(f.dir) && Math.abs(f.t - c.t) <= 120000);
    const side: ClosedTrade["side"] = closeFill?.dir.includes("Short") ? "short" : closeFill?.dir.includes("Long") ? "long" : "";
    const openFill = [...sorted].reverse().find((f) => f.coin === c.coin && f.dir.includes("Open") && f.t <= c.t);
    return { ...c, side, entry: openFill ? openFill.px : null };
  });
}

export class LiveFeed {
  private listeners = new Set<Listener>();
  private eventListeners = new Set<EventListener>();
  private snap: Snapshot = {
    at: 0,
    status: "conectando",
    ws: false,
    spot: null,
    hold: null,
    acct: null,
    marginUsed: null,
    positions: [],
    fills: [],
    closed: [],
    watch: [],
    whales: [],
    ranges: {},
    candles: {},
    error: null,
  };
  private mids: Record<string, number> = {};
  private orders: Record<string, { stop?: number; alvo?: number }> = {};
  private exits: { coin: string; t: number; kind: "alvo" | "stop" }[] = [];
  private fillMap = new Map<number, Fill>();
  private seenFillKeys = new Set<string>();
  private primed = false;
  private ws: WebSocket | null = null;
  private wsWanted = true;
  private reconnectMs = 1000;
  private pollTimer = 0;
  private fillsTimer = 0;
  private slowTimer = 0;
  private staleTimer = 0;
  private alive = true;
  private tradeCoins = new Set<string>();
  private candleBusy = false;
  private lastOk = 0;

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
    this.wsWanted = true;
    void this.refreshCore();
    void this.refreshFills();
    void this.refreshSlow();
    this.pollTimer = window.setInterval(() => void this.refreshCore(), POLL_MS);
    this.fillsTimer = window.setInterval(() => void this.refreshFills(), FILLS_MS);
    this.slowTimer = window.setInterval(() => void this.refreshSlow(), SLOW_MS);
    this.staleTimer = window.setInterval(() => this.markStale(), 2000);
    this.connectWs();
    document.addEventListener("visibilitychange", this.onVis);
  }

  stop(): void {
    this.alive = false;
    this.wsWanted = false;
    window.clearInterval(this.pollTimer);
    window.clearInterval(this.fillsTimer);
    window.clearInterval(this.slowTimer);
    window.clearInterval(this.staleTimer);
    document.removeEventListener("visibilitychange", this.onVis);
    this.ws?.close();
  }

  private onVis = () => {
    if (document.visibilityState === "visible") {
      void this.refreshCore();
      if (!this.ws || this.ws.readyState > 1) this.connectWs();
    }
  };

  private emit(): void {
    for (const fn of this.listeners) fn(this.snap);
  }

  private fire(ev: LiveEvent): void {
    for (const fn of this.eventListeners) fn(ev);
  }

  private markStale(): void {
    if (!this.lastOk) return;
    const age = Date.now() - this.lastOk;
    if (age > 20000 && this.snap.status !== "sem sinal") {
      this.snap = { ...this.snap, status: "atrasado" };
      this.emit();
    }
  }

  private touch(partial: Partial<Snapshot>): void {
    const at = Date.now();
    this.lastOk = at;
    const ws = this.ws?.readyState === WebSocket.OPEN;
    this.snap = {
      ...this.snap,
      ...partial,
      at,
      ws,
      status: ws ? "ao vivo" : "consulta",
      error: null,
      positions: this.decorate(partial.positions ?? this.snap.positions),
      closed: groupClosed(partial.fills ?? this.snap.fills, this.exits),
    };
    this.emit();
  }

  private decorate(positions: Position[]): Position[] {
    return positions.map((p) => {
      const mid = this.mids[p.coin] ?? p.mid;
      const upnl = p.szi * (mid - p.entry);
      return {
        ...p,
        mid,
        upnl,
        stop: this.orders[p.coin]?.stop ?? p.stop,
        alvo: this.orders[p.coin]?.alvo ?? p.alvo,
      };
    });
  }

  private applyMids(mids: Record<string, string>): void {
    for (const [coin, px] of Object.entries(mids)) {
      const n = Number(px);
      if (isFinite(n)) this.mids[coin] = n;
    }
    if (!this.snap.positions.length) return;
    this.snap = {
      ...this.snap,
      positions: this.decorate(this.snap.positions),
      at: Date.now(),
      status: this.ws?.readyState === WebSocket.OPEN ? "ao vivo" : this.snap.status,
    };
    this.lastOk = Date.now();
    this.emit();
  }

  private readOrders(list: RawOrder[]): void {
    const next: Record<string, { stop?: number; alvo?: number }> = {};
    for (const o of list) {
      const kind = (o.orderType || "") + " " + (o.triggerCondition || "");
      const px = num(o.triggerPx);
      if (!px) continue;
      next[o.coin] = next[o.coin] || {};
      if (/stop/i.test(kind) && !/take profit/i.test(kind)) next[o.coin].stop = px;
      else if (/take profit/i.test(kind)) next[o.coin].alvo = px;
    }
    this.orders = next;
  }

  private marginFromState(
    ch: {
      marginSummary?: { totalMarginUsed?: string };
      crossMarginSummary?: { totalMarginUsed?: string };
    },
    positions: Position[],
  ): number {
    if (ch.marginSummary?.totalMarginUsed != null) return num(ch.marginSummary.totalMarginUsed);
    const cross = num(ch.crossMarginSummary?.totalMarginUsed);
    const isolated = positions.filter((p) => p.margin !== "cross").reduce((s, p) => s + p.marginUsed, 0);
    if (ch.crossMarginSummary?.totalMarginUsed != null) return cross + isolated;
    return positions.reduce((s, p) => s + p.marginUsed, 0);
  }

  private readPositions(raw: { position: { coin: string; szi: string; entryPx: string; unrealizedPnl: string; positionValue: string; marginUsed: string; leverage: { type: string; value: number } } }[]): Position[] {
    return raw.map((ap) => {
      const p = ap.position;
      const entry = num(p.entryPx);
      const mid = this.mids[p.coin] ?? entry;
      return {
        coin: p.coin,
        szi: num(p.szi),
        entry,
        mid,
        upnl: num(p.unrealizedPnl),
        lev: p.leverage?.value ?? 0,
        margin: p.leverage?.type ?? "",
        value: num(p.positionValue),
        marginUsed: num(p.marginUsed),
        stop: this.orders[p.coin]?.stop ?? null,
        alvo: this.orders[p.coin]?.alvo ?? null,
        legacy: (p.leverage?.type ?? "") !== "cross",
      };
    });
  }

  private async refreshCore(): Promise<void> {
    if (!this.alive) return;
    try {
      const [ch, spot, oo, mids] = await Promise.all([
        postInfo<{
          marginSummary?: { accountValue: string; totalMarginUsed?: string };
          crossMarginSummary?: { totalMarginUsed?: string };
          assetPositions?: Parameters<LiveFeed["readPositions"]>[0];
        }>({ type: "clearinghouseState", user: ACCOUNT }),
        postInfo<{ balances?: { coin: string; total: string; hold: string }[] }>({ type: "spotClearinghouseState", user: ACCOUNT }),
        postInfo<RawOrder[]>({ type: "frontendOpenOrders", user: ACCOUNT }),
        postInfo<Record<string, string>>({ type: "allMids" }),
      ]);
      this.applyMidsQuiet(mids);
      this.readOrders(Array.isArray(oo) ? oo : []);
      const usdc = (spot.balances || []).find((b) => b.coin === "USDC");
      const positions = this.readPositions(ch.assetPositions || []);
      const spotTotal = usdc ? num(usdc.total) : Array.isArray(spot.balances) ? 0 : null;
      this.touch({
        spot: spotTotal != null && spotTotal >= 0 ? spotTotal : this.snap.spot,
        hold: usdc ? num(usdc.hold) : this.snap.hold,
        acct: num(ch.marginSummary?.accountValue),
        marginUsed: this.marginFromState(ch, positions),
        positions,
      });
      this.syncTradeSubs(positions.map((p) => p.coin));
      void this.refreshCandles(positions.map((p) => p.coin));
    } catch (err) {
      this.fail(err);
    }
  }

  private applyMidsQuiet(mids: Record<string, string>): void {
    for (const [coin, px] of Object.entries(mids)) {
      const n = Number(px);
      if (isFinite(n)) this.mids[coin] = n;
    }
  }

  private async refreshFills(): Promise<void> {
    if (!this.alive) return;
    try {
      const start = BOT_START - 2 * 86400000;
      const fills = await this.fetchFills(start);
      const mapped = fills.map(mapFill);
      for (const f of mapped) this.fillMap.set(f.tid, f);
      const all = [...this.fillMap.values()].sort((a, b) => a.t - b.t);
      if (this.primed) {
        for (const f of all) this.noteFill(f, false);
      } else {
        for (const f of all) this.seenFillKeys.add(f.tid + ":" + f.t);
        this.primed = true;
      }
      this.touch({ fills: all });
      void this.refreshExits();
    } catch (err) {
      this.fail(err);
    }
  }

  private async fetchFills(start: number): Promise<RawFill[]> {
    const out: RawFill[] = [];
    let cursor = start;
    for (let i = 0; i < 6; i++) {
      const batch = await postInfo<RawFill[]>({ type: "userFillsByTime", user: ACCOUNT, startTime: cursor });
      if (!Array.isArray(batch) || batch.length === 0) break;
      out.push(...batch);
      const maxT = Math.max(...batch.map((f) => f.time));
      if (batch.length < 2000 || maxT < cursor) break;
      cursor = maxT + 1;
    }
    return out;
  }

  private async refreshExits(): Promise<void> {
    try {
      const hist = await postInfo<{ status: string; statusTimestamp: number; order: { coin: string; orderType: string } }[]>({
        type: "historicalOrders",
        user: ACCOUNT,
      });
      if (!Array.isArray(hist)) return;
      this.exits = hist
        .filter((o) => o.status === "filled" && (o.order.orderType === "Stop Market" || o.order.orderType === "Take Profit Market"))
        .map((o) => ({
          coin: o.order.coin,
          t: o.statusTimestamp,
          kind: o.order.orderType === "Take Profit Market" ? "alvo" as const : "stop" as const,
        }));
      this.snap = { ...this.snap, closed: groupClosed(this.snap.fills, this.exits) };
      this.emit();
    } catch {
      /* exit labels stay inferred from P&L */
    }
  }

  private async refreshSlow(): Promise<void> {
    if (!this.alive) return;
    try {
      const packed = await postInfo<[{ universe: { name: string }[] }, { markPx: string; prevDayPx: string; dayNtlVlm: string; midPx: string }[]]>({
        type: "metaAndAssetCtxs",
      });
      const [meta, ctxs] = packed;
      const rows: WatchCoin[] = [];
      for (let i = 0; i < meta.universe.length; i++) {
        const coin = meta.universe[i].name;
        const ctx = ctxs[i];
        if (!ctx) continue;
        const mark = num(ctx.markPx || ctx.midPx);
        const prev = num(ctx.prevDayPx);
        const vol = num(ctx.dayNtlVlm);
        if (!mark || !vol) continue;
        rows.push({
          coin,
          mark,
          prev,
          vol,
          changePct: prev ? ((mark - prev) / prev) * 100 : 0,
        });
      }
      rows.sort((a, b) => b.vol - a.vol);
      const watch = rows.slice(0, 10);
      this.touch({ watch });
      const focus = this.snap.positions[0]?.coin || watch[0]?.coin;
      if (focus) void this.refreshRange(focus);
      this.syncTradeSubs([
        ...this.snap.positions.map((p) => p.coin),
        ...watch.slice(0, 4).map((w) => w.coin),
      ]);
    } catch (err) {
      this.fail(err);
    }
  }

  private async refreshRange(coin: string): Promise<void> {
    try {
      const end = Date.now();
      const start = end - 16 * 86400000;
      const candles = await postInfo<{ h: string; l: string; c: string }[]>({
        type: "candleSnapshot",
        req: { coin, interval: "1d", startTime: start, endTime: end },
      });
      if (!Array.isArray(candles) || candles.length < 2) return;
      const body = candles.slice(0, -1);
      const low = Math.min(...body.map((c) => num(c.l)));
      const high = Math.max(...body.map((c) => num(c.h)));
      const last = num(candles[candles.length - 1].c);
      const ranges = { ...this.snap.ranges, [coin]: { coin, low, high, inside: last >= low && last <= high } };
      this.snap = { ...this.snap, ranges };
      this.emit();
    } catch {
      /* range stays unknown */
    }
  }

  private async refreshCandles(coins: string[]): Promise<void> {
    if (this.candleBusy || !coins.length) return;
    this.candleBusy = true;
    try {
      const end = Date.now();
      const start = end - 12 * 3600 * 1000;
      const next = { ...this.snap.candles };
      await Promise.all(coins.slice(0, 15).map(async (coin) => {
        const k = await postInfo<{ o: string; h: string; l: string; c: string }[]>({
          type: "candleSnapshot",
          req: { coin, interval: "15m", startTime: start, endTime: end },
        });
        if (Array.isArray(k) && k.length) {
          next[coin] = k.slice(-32).map((x) => [num(x.o), num(x.h), num(x.l), num(x.c)]);
        }
      }));
      this.snap = { ...this.snap, candles: next };
      this.emit();
    } catch {
      /* keep previous candles */
    } finally {
      this.candleBusy = false;
    }
  }

  private noteFill(f: Fill, live: boolean): void {
    const key = f.tid + ":" + f.t;
    if (this.seenFillKeys.has(key)) return;
    this.seenFillKeys.add(key);
    this.fillMap.set(f.tid, f);
    if (!live && !this.primed) return;
    if (!this.primed) return;
    if (isClose(f.dir)) this.fire({ kind: "close", coin: f.coin, t: f.t, net: f.pnl - f.fee, px: f.px });
    else if (f.dir.includes("Open")) this.fire({ kind: "open", coin: f.coin, t: f.t });
  }

  private ingestWsFills(fills: RawFill[], snapshot: boolean): void {
    let changed = false;
    for (const raw of fills) {
      const f = mapFill(raw);
      const key = f.tid + ":" + f.t;
      if (this.seenFillKeys.has(key)) continue;
      changed = true;
      if (snapshot || !this.primed) {
        this.seenFillKeys.add(key);
        this.fillMap.set(f.tid, f);
      } else {
        this.noteFill(f, true);
      }
    }
    if (!changed && snapshot) return;
    const all = [...this.fillMap.values()].sort((a, b) => a.t - b.t);
    if (all.length) this.touch({ fills: all });
    if (!snapshot) void this.refreshCore();
  }

  private noteTrade(coin: string, px: number, sz: number, buyer: string, t: number, side: string): void {
    const ntl = px * sz;
    if (ntl < WHALE_MIN) return;
    if (side !== "B") return;
    const print: WhalePrint = { t, coin, buyer, px, sz, ntl };
    const whales = [print, ...this.snap.whales.filter((w) => !(w.t === t && w.buyer === buyer && w.coin === coin))].slice(0, 24);
    this.snap = { ...this.snap, whales };
    this.emit();
  }

  private fail(err: unknown): void {
    const message = err instanceof Error ? err.message : "falha de rede";
    if (!this.lastOk) {
      this.snap = { ...this.snap, status: "sem sinal", error: message };
      this.emit();
    }
  }

  private connectWs(): void {
    if (!this.alive || !this.wsWanted) return;
    try {
      this.ws?.close();
    } catch {
      /* ignore */
    }
    const ws = new WebSocket(WS_URL);
    this.ws = ws;
    ws.addEventListener("open", () => {
      this.reconnectMs = 1000;
      const send = (subscription: object) => ws.send(JSON.stringify({ method: "subscribe", subscription }));
      send({ type: "allMids" });
      send({ type: "userFills", user: ACCOUNT });
      send({ type: "orderUpdates", user: ACCOUNT });
      send({ type: "clearinghouseState", user: ACCOUNT, dex: "" });
      send({ type: "openOrders", user: ACCOUNT, dex: "" });
      send({ type: "spotState", user: ACCOUNT, isPortfolioMargin: false });
      send({ type: "webData2", user: ACCOUNT });
      send({ type: "webData3", user: ACCOUNT });
      for (const coin of this.tradeCoins) send({ type: "trades", coin });
      this.snap = { ...this.snap, ws: true, status: this.lastOk ? "ao vivo" : this.snap.status };
      this.emit();
    });
    ws.addEventListener("message", (ev) => this.onWs(String(ev.data)));
    ws.addEventListener("close", () => {
      if (this.ws === ws) {
        this.snap = { ...this.snap, ws: false, status: this.lastOk ? "consulta" : this.snap.status };
        this.emit();
        this.scheduleReconnect();
      }
    });
    ws.addEventListener("error", () => ws.close());
  }

  private scheduleReconnect(): void {
    if (!this.alive || !this.wsWanted) return;
    const wait = this.reconnectMs;
    this.reconnectMs = Math.min(15000, Math.round(this.reconnectMs * 1.7));
    window.setTimeout(() => {
      if (this.alive && (!this.ws || this.ws.readyState !== WebSocket.OPEN)) this.connectWs();
    }, wait);
  }

  private syncTradeSubs(coins: string[]): void {
    const next = new Set(coins.filter(Boolean).slice(0, 8));
    const ws = this.ws;
    if (!ws || ws.readyState !== WebSocket.OPEN) {
      this.tradeCoins = next;
      return;
    }
    for (const coin of next) {
      if (!this.tradeCoins.has(coin)) ws.send(JSON.stringify({ method: "subscribe", subscription: { type: "trades", coin } }));
    }
    for (const coin of this.tradeCoins) {
      if (!next.has(coin)) ws.send(JSON.stringify({ method: "unsubscribe", subscription: { type: "trades", coin } }));
    }
    this.tradeCoins = next;
  }

  private onWs(raw: string): void {
    let msg: { channel?: string; data?: unknown };
    try {
      msg = JSON.parse(raw);
    } catch {
      return;
    }
    const ch = msg.channel;
    const data = msg.data as Record<string, unknown> | undefined;
    if (!ch || ch === "subscriptionResponse" || ch === "pong") return;
    if (ch === "error") return;
    this.lastOk = Date.now();

    if (ch === "allMids" && data) {
      const mids = (data.mids as Record<string, string>) || (data as unknown as Record<string, string>);
      this.applyMids(mids);
      return;
    }
    if (ch === "userFills" && data) {
      const fills = (data.fills as RawFill[]) || [];
      this.ingestWsFills(fills, Boolean(data.isSnapshot));
      return;
    }
    if (ch === "clearinghouseState" && data) {
      const inner = (data.clearinghouseState as {
        assetPositions?: Parameters<LiveFeed["readPositions"]>[0];
        marginSummary?: { accountValue: string; totalMarginUsed?: string };
        crossMarginSummary?: { totalMarginUsed?: string };
      }) || data;
      const positions = this.readPositions((inner.assetPositions as Parameters<LiveFeed["readPositions"]>[0]) || []);
      this.touch({
        acct: num(inner.marginSummary?.accountValue),
        marginUsed: this.marginFromState(inner, positions),
        positions,
      });
      return;
    }
    if (ch === "spotState" && data) {
      const spot = (data.spotState as { balances?: { coin: string; total: string; hold: string }[] }) || data;
      const usdc = (spot.balances || []).find((b) => b.coin === "USDC");
      if (usdc) {
        const total = num(usdc.total);
        if (total >= 0) this.touch({ spot: total, hold: num(usdc.hold) });
      } else if (Array.isArray(spot.balances)) {
        this.touch({ spot: 0, hold: 0 });
      }
      return;
    }
    if (ch === "openOrders" && data) {
      const orders = (data.orders as RawOrder[]) || [];
      if (orders.some((o) => o.orderType)) this.readOrders(orders);
      else void this.refreshOrdersOnly();
      this.snap = { ...this.snap, positions: this.decorate(this.snap.positions), at: Date.now() };
      this.emit();
      return;
    }
    if (ch === "orderUpdates") {
      void this.refreshOrdersOnly();
      return;
    }
    if (ch === "trades" && Array.isArray(msg.data)) {
      for (const t of msg.data as { coin: string; px: string; sz: string; side: string; time: number; users?: [string, string] }[]) {
        this.noteTrade(t.coin, num(t.px), num(t.sz), t.users?.[0] || "", t.time, t.side);
      }
      return;
    }
    if (ch === "webData2" && data) {
      const state = data.clearinghouseState as {
        assetPositions?: Parameters<LiveFeed["readPositions"]>[0];
        marginSummary?: { accountValue: string; totalMarginUsed?: string };
        crossMarginSummary?: { totalMarginUsed?: string };
      } | undefined;
      if (state?.assetPositions) {
        const positions = this.readPositions(state.assetPositions);
        this.touch({
          acct: num(state.marginSummary?.accountValue),
          marginUsed: this.marginFromState(state, positions),
          positions,
        });
      }
    }
  }

  private async refreshOrdersOnly(): Promise<void> {
    try {
      const oo = await postInfo<RawOrder[]>({ type: "frontendOpenOrders", user: ACCOUNT });
      this.readOrders(Array.isArray(oo) ? oo : []);
      this.snap = { ...this.snap, positions: this.decorate(this.snap.positions), at: Date.now() };
      this.lastOk = Date.now();
      this.emit();
    } catch {
      /* next poll retries */
    }
  }
}
