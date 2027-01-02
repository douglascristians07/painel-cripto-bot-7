import { useEffect, useMemo, useState } from "react";
import { brt, coinStyle, px, signedUsd } from "./format";
import type { ClosedTrade } from "./live";

type Filter = "todos" | "acertos" | "erros";

function stampLabel(t: ClosedTrade): string {
  if (t.reason === "alvo") return "ALVO";
  if (t.reason === "stop") return "STOP";
  return "SAÍDA";
}

function CoinBadge({ coin, size = 22 }: { coin: string; size?: number }) {
  const [bg, fg, glyph] = coinStyle(coin);
  return (
    <span className="coin" style={{ width: size, height: size, background: bg, color: fg, fontSize: Math.round(size * 0.48) }}>
      {glyph}
    </span>
  );
}

export function ClosedTradesSheet({
  trades,
  onClose,
}: {
  trades: ClosedTrade[];
  onClose: () => void;
}) {
  const [filter, setFilter] = useState<Filter>("todos");
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  const wins = trades.filter((t) => t.pnl - t.fee > 0).length;
  const losses = trades.length - wins;
  const winRate = trades.length ? Math.round((wins / trades.length) * 100) : 0;
  const net = trades.reduce((s, t) => s + t.pnl - t.fee, 0);
  const shown = useMemo(() => {
    const newest = [...trades].sort((a, b) => b.t - a.t);
    if (filter === "acertos") return newest.filter((t) => t.pnl - t.fee > 0);
    if (filter === "erros") return newest.filter((t) => t.pnl - t.fee <= 0);
    return newest;
  }, [trades, filter]);

  return (
    <div className="sheet-back" onClick={onClose}>
      <div className="sheet" role="dialog" aria-modal="true" aria-labelledby="cb7-trades-title" onClick={(e) => e.stopPropagation()}>
        <div className="sheet-top">
          <button type="button" className="sheet-close" onClick={onClose} aria-label="Voltar">← Voltar</button>
          <div>
            <div id="cb7-trades-title" className="sheet-title">Operações fechadas</div>
            <div className="sub">acertos e erros desde a troca para a OKX</div>
          </div>
        </div>

        <div className="sheet-summary">
          <div><span>fechadas</span><b>{trades.length}</b></div>
          <div><span>acertos</span><b className="good">{wins}</b></div>
          <div><span>erros</span><b className="bad">{losses}</b></div>
          <div><span>taxa</span><b>{trades.length ? winRate + "%" : "—"}</b></div>
          <div><span>líquido</span><b className={net >= 0 ? "good" : "bad"}>{signedUsd(net)}</b></div>
        </div>

        <div className="sheet-filters">
          {([["todos", "Todos"], ["acertos", "Acertos"], ["erros", "Erros"]] as const).map(([id, label]) => (
            <button key={id} type="button" className={filter === id ? "on" : ""} onClick={() => setFilter(id)}>{label}</button>
          ))}
        </div>

        <div className="sheet-list">
          {shown.map((t) => {
            const pnl = t.pnl - t.fee;
            const good = pnl > 0;
            return (
              <div key={t.coin + "-" + t.t} className="trade-row">
                <div className="trade-main">
                  <CoinBadge coin={t.coin} />
                  <div>
                    <div className="trade-coin">
                      <b>{t.coin}</b>
                      <span className="mono trade-side">{t.side === "short" ? "Short" : t.side === "long" ? "Long" : "—"}</span>
                    </div>
                    <div className="mono trade-meta">
                      entrada {px(t.entry)} · saída {px(t.px)} · {brt(t.t, true)} BRT
                    </div>
                  </div>
                </div>
                <div className="trade-pnl">
                  <b className={good ? "good" : "bad"}>{signedUsd(pnl)}</b>
                  <span className={"stamp-mini " + (t.reason === "alvo" ? "alvo" : t.reason === "stop" ? "stop" : "saida")}>{stampLabel(t)}</span>
                </div>
              </div>
            );
          })}
          {!shown.length && <div className="empty">Nenhuma operação neste filtro.</div>}
        </div>
      </div>
    </div>
  );
}
