export const ACCOUNT = "0x5f391324837EE99d4753893DE44275A3c154dBb3";
export const BOT_START = Date.parse("2026-12-30T22:38:00-03:00");
export const INFO_URL = "https://api.hyperliquid.xyz/info";
export const WS_URL = "wss://api.hyperliquid.xyz/ws";

export function saoPauloParts(ms: number): { y: number; m: number; d: number; hh: number; mm: number; ss: number } {
  const fmt = new Intl.DateTimeFormat("en-GB", {
    timeZone: "America/Sao_Paulo",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
  });
  const parts = Object.fromEntries(fmt.formatToParts(new Date(ms)).map((p) => [p.type, p.value]));
  return {
    y: Number(parts.year),
    m: Number(parts.month),
    d: Number(parts.day),
    hh: Number(parts.hour),
    mm: Number(parts.minute),
    ss: Number(parts.second),
  };
}

export function brt(ms: number, withDate = false): string {
  const p = saoPauloParts(ms);
  const pad = (n: number) => String(n).padStart(2, "0");
  const hm = pad(p.hh) + ":" + pad(p.mm) + ":" + pad(p.ss);
  return withDate ? pad(p.d) + "/" + pad(p.m) + " " + hm.slice(0, 5) : hm;
}

export function brtDayStart(ms: number): number {
  const p = saoPauloParts(ms);
  const guess = Date.UTC(p.y, p.m - 1, p.d, 3, 0, 0);
  const check = saoPauloParts(guess);
  if (check.hh === 0 && check.d === p.d) return guess;
  return guess - check.hh * 3600 * 1000;
}

export function usd(n: number, d = 2): string {
  const s = Math.abs(n).toLocaleString("en-US", { minimumFractionDigits: d, maximumFractionDigits: d });
  return (n < 0 ? "-$" : "$") + s;
}

export function signedUsd(n: number, d = 2): string {
  return (n > 0 ? "+$" : n < 0 ? "-$" : "$") + Math.abs(n).toFixed(d);
}

export function signedPct(n: number, d = 1): string {
  return (n > 0 ? "+" : n < 0 ? "-" : "") + Math.abs(n).toFixed(d) + "%";
}

export function px(n: number | null | undefined): string {
  if (n === null || n === undefined || !isFinite(n)) return "—";
  if (n >= 100) return n.toFixed(2);
  if (n >= 1) return n.toFixed(4);
  return n.toFixed(6);
}

export function fmtK(n: number): string {
  if (n >= 1_000_000) return "$" + (n / 1_000_000).toFixed(1) + "M";
  if (n >= 1000) return "$" + Math.round(n / 1000) + "K";
  return "$" + Math.round(n);
}

export function shortAddr(addr: string): string {
  if (!addr || addr.length < 10) return addr || "—";
  return addr.slice(0, 6);
}

const COIN_STYLE: Record<string, [string, string, string]> = {
  BNB: ["#F3BA2F", "#1B1E23", "B"],
  DOGE: ["#C2A633", "#FFFFFF", "Ð"],
  LINK: ["#2A5ADA", "#FFFFFF", "⬡"],
  BCH: ["#0AC18E", "#FFFFFF", "Ƀ"],
  ADA: ["#0033AD", "#FFFFFF", "✦"],
  TRUMP: ["#D9383A", "#FFFFFF", "T"],
  XPL: ["#7C3AED", "#FFFFFF", "X"],
  SUI: ["#38BDF8", "#0F172A", "S"],
  HYPE: ["#10B981", "#052E2B", "H"],
  XRP: ["#1F2937", "#FFFFFF", "✕"],
  ARB: ["#28A0F0", "#FFFFFF", "A"],
  AVAX: ["#E84142", "#FFFFFF", "▲"],
  LTC: ["#345D9D", "#FFFFFF", "Ł"],
  kSHIB: ["#F97316", "#FFFFFF", "K"],
  kPEPE: ["#22C55E", "#052E16", "P"],
  SOL: ["#8B5CF6", "#FFFFFF", "◎"],
  ETH: ["#6366F1", "#FFFFFF", "◆"],
  BTC: ["#F7931A", "#FFFFFF", "₿"],
  JUP: ["#14B8A6", "#FFFFFF", "J"],
  PAXG: ["#D97706", "#FFFFFF", "G"],
  HBAR: ["#111827", "#FFFFFF", "Ħ"],
  APT: ["#0F172A", "#FFFFFF", "A"],
  CRV: ["#E11D48", "#FFFFFF", "C"],
  INJ: ["#0EA5E9", "#FFFFFF", "I"],
  ATOM: ["#4F46E5", "#FFFFFF", "⚛"],
  FARTCOIN: ["#84CC16", "#14532D", "F"],
};

export function coinStyle(coin: string): [string, string, string] {
  if (COIN_STYLE[coin]) return COIN_STYLE[coin];
  let h = 0;
  for (let i = 0; i < coin.length; i++) h = (h * 31 + coin.charCodeAt(i)) % 360;
  return ["hsl(" + h + ",62%,44%)", "#FFFFFF", coin.slice(0, 1).toUpperCase()];
}
