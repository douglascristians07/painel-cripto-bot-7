import type { Ohlc, Position } from "./live";

const OKX = "https://www.okx.com/api/v5";

function num(v: unknown): number {
  const n = typeof v === "number" ? v : Number(v);
  return isFinite(n) ? n : 0;
}

export function instFromCoin(coin: string): string {
  return coin.toUpperCase() + "-USDT-SWAP";
}

export async function fetchMark(instId: string): Promise<number | null> {
  const r = await fetch(OKX + "/public/mark-price?instType=SWAP&instId=" + encodeURIComponent(instId), { cache: "no-store" });
  if (!r.ok) throw new Error("mark " + r.status);
  const data = await r.json() as { data?: { markPx?: string }[] };
  const mark = num(data.data?.[0]?.markPx);
  return mark > 0 ? mark : null;
}

export async function fetchCtVal(instId: string): Promise<number | null> {
  const r = await fetch(OKX + "/public/instruments?instType=SWAP&instId=" + encodeURIComponent(instId), { cache: "no-store" });
  if (!r.ok) throw new Error("instruments " + r.status);
  const data = await r.json() as { data?: { ctVal?: string; ctMult?: string }[] };
  const row = data.data?.[0];
  const ctVal = num(row?.ctVal) * (num(row?.ctMult) || 1);
  return ctVal > 0 ? ctVal : null;
}

export async function fetchCandles(instId: string, bar: "1m" | "5m" | "30m", limit = 60): Promise<Ohlc[]> {
  const r = await fetch(
    OKX + "/market/candles?instId=" + encodeURIComponent(instId) + "&bar=" + bar + "&limit=" + limit,
    { cache: "no-store" },
  );
  if (!r.ok) throw new Error("candles " + r.status);
  const data = await r.json() as { data?: string[][] };
  if (!Array.isArray(data.data) || !data.data.length) return [];
  return data.data.slice().reverse().map((c) => [num(c[1]), num(c[2]), num(c[3]), num(c[4])]);
}

export function smaSeries(closes: number[], period: number): (number | null)[] {
  return closes.map((_, i) => {
    if (i + 1 < period) return null;
    let sum = 0;
    for (let k = i - period + 1; k <= i; k++) sum += closes[k];
    return sum / period;
  });
}

export function fallbackCtVal(p: Position): number | null {
  if (p.contracts > 0 && p.mid > 0 && p.value > 0) return p.value / (p.contracts * p.mid);
  if (p.contracts > 0 && p.entry > 0 && p.value > 0) return p.value / (p.contracts * p.entry);
  return null;
}

export function positionPnl(p: Position, mark: number, ctVal: number): number {
  const raw = (mark - p.entry) * p.contracts * ctVal;
  return p.side === "short" || p.szi < 0 ? -raw : raw;
}

export function pnlPctMargin(pnl: number, margin: number): number | null {
  if (!(margin > 0)) return null;
  return (pnl / margin) * 100;
}

export function formatPnlUsdt(n: number): string {
  const digits = Math.abs(n) > 0 && Math.abs(n) < 0.01 ? 4 : 2;
  const body = Math.abs(n).toLocaleString("pt-BR", { minimumFractionDigits: digits, maximumFractionDigits: digits });
  return (n > 0 ? "+" : n < 0 ? "-" : "") + body + " USDT";
}
