import type ExcelJS from "exceljs";
import { brt, saoPauloParts } from "./format";
import type { ClosedTrade, Snapshot } from "./live";

const NAVY = "FF002060";
const BLACK = "FF0B0B0B";
const INK = "FF171411";
const GOLD_FILL = "FF4A3A17";
const GOLD = "FFF3D98A";
const GREEN = "FF00B050";
const GREEN_SOFT = "FF92D050";
const RED = "FFFF0000";
const WHITE = "FFFFFFFF";
const MONEY = '"$"#,##0.00';
const PCT = "0.00%";

function fill(cell: ExcelJS.Cell, argb: string) {
  cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb } };
}

function font(cell: ExcelJS.Cell, opts: { bold?: boolean; size?: number; color?: string }) {
  cell.font = { name: "Calibri", bold: opts.bold ?? false, size: opts.size ?? 12, color: { argb: opts.color ?? WHITE } };
}

function resultLabel(trade: ClosedTrade): string {
  if (trade.reason === "alvo" || trade.result === "gain") return "TAKE PROFIT";
  if (trade.reason === "stop" || trade.result === "stop") return "STOP LOSS";
  return trade.pnl >= 0 ? "TAKE PROFIT" : "STOP LOSS";
}

function stampName(ms: number): string {
  const p = saoPauloParts(ms);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${p.y}-${pad(p.m)}-${pad(p.d)}`;
}

export async function downloadReport(snap: Snapshot, stackCut: number): Promise<string> {
  const trades = [...(snap.trades ?? [])]
    .filter((t) => t.t >= stackCut)
    .sort((a, b) => a.t - b.t);
  const startBanca = snap.equityCurve[0]?.equity
    ?? ((snap.equity ?? 0) - trades.reduce((s, t) => s + t.pnl, 0));
  const wins = trades.filter((t) => t.pnl > 0).length;
  const gains = trades.filter((t) => resultLabel(t) === "TAKE PROFIT").length;
  const stops = trades.filter((t) => resultLabel(t) === "STOP LOSS").length;
  const lucro = trades.reduce((s, t) => s + t.pnl, 0);
  const bancaAtual = snap.equity ?? startBanca + lucro;

  const ExcelJS = (await import("exceljs")).default;
  const wb = new ExcelJS.Workbook();
  wb.creator = "CRIPTO BOT 7";
  const ws = wb.addWorksheet("AGUIA SPREAD NOVO", { views: [{ showGridLines: false }] });
  ws.columns = [
    { width: 28 }, { width: 16 }, { width: 16 }, { width: 16 }, { width: 22 },
    { width: 20 }, { width: 18 }, { width: 14 }, { width: 20 }, { width: 12 },
    { width: 14 }, { width: 14 }, { width: 14 }, { width: 18 },
  ];

  ws.mergeCells("A1:G2");
  const title = ws.getCell("A1");
  title.value = "AGUIA SPREAD";
  fill(title, NAVY);
  font(title, { bold: true, size: 18, color: GOLD });
  title.alignment = { horizontal: "center", vertical: "middle" };

  ws.mergeCells("H1:I1");
  const bancaLabel = ws.getCell("H1");
  bancaLabel.value = "BANCA ATUAL";
  fill(bancaLabel, BLACK);
  font(bancaLabel, { bold: true, size: 16, color: GOLD });
  bancaLabel.alignment = { horizontal: "center" };

  ws.mergeCells("H3:H4");
  const bancaVal = ws.getCell("H3");
  bancaVal.value = bancaAtual;
  bancaVal.numFmt = MONEY;
  fill(bancaVal, GOLD_FILL);
  font(bancaVal, { bold: true, size: 18, color: GOLD });
  bancaVal.alignment = { horizontal: "center", vertical: "middle" };

  ws.mergeCells("I3:I4");
  const lucroPct = ws.getCell("I3");
  lucroPct.value = startBanca ? (bancaAtual - startBanca) / startBanca : 0;
  lucroPct.numFmt = "0.00%";
  fill(lucroPct, NAVY);
  font(lucroPct, { bold: true, size: 18, color: GOLD });
  lucroPct.alignment = { horizontal: "center", vertical: "middle" };

  const cfgTitle = ws.getCell("A3");
  cfgTitle.value = "CONFIGURAÇÕES";
  fill(cfgTitle, BLACK);
  font(cfgTitle, { bold: true, size: 13, color: GOLD });

  const summaryTitle = ws.getCell("E3");
  summaryTitle.value = "PAINEL RESUMO";
  fill(summaryTitle, BLACK);
  font(summaryTitle, { bold: true, size: 13, color: GOLD });

  const configRows: [string, number | string, string][] = [
    ["Banca inicial", startBanca, MONEY],
    ["Entrada operação 001", 0.05, PCT],
    ["Entrada operações seguintes", 0.02, PCT],
    ["Fator de perda (Stop Loss)", 0.25, "0%"],
    ["Fator de ganho (Take Profit)", 0.5, "0%"],
    ["Quantidade de operações", trades.length, "0"],
  ];
  configRows.forEach((row, i) => {
    const r = 4 + i;
    const label = ws.getCell(r, 1);
    label.value = row[0];
    fill(label, INK);
    font(label, { bold: true, size: 12, color: WHITE });
    const value = ws.getCell(r, 2);
    value.value = row[1];
    value.numFmt = row[2];
    fill(value, GOLD_FILL);
    font(value, { bold: true, size: 13, color: i === 3 ? RED : i === 4 ? GREEN : GOLD });
  });

  const summary: [string, number, string][] = [
    ["Banca final- faturada", bancaAtual, MONEY],
    ["Lucro", lucro, MONEY],
    ["Gerenc.Risco- OPERANDO", snap.marginUsed ?? 0, MONEY],
  ];
  summary.forEach((row, i) => {
    const r = 4 + i;
    const label = ws.getCell(r, 5);
    label.value = row[0];
    fill(label, INK);
    font(label, { bold: true, size: 12, color: WHITE });
    const value = ws.getCell(r, 6);
    value.value = row[1];
    value.numFmt = row[2];
    fill(value, "FF302817");
    font(value, { bold: true, size: 13, color: GOLD });
  });

  const chips: [number, string, number, string][] = [
    [8, "OPERAÇÕES", trades.length, GOLD],
    [8, "ACERTOS", wins, GOLD],
    [8, "STOP", stops, RED],
    [8, "GAIN", gains, GREEN_SOFT],
  ];
  chips.forEach((chip, i) => {
    const label = ws.getCell(8, 5 + i);
    label.value = chip[1];
    fill(label, NAVY);
    font(label, { size: 11, color: chip[3] });
    label.alignment = { horizontal: "center" };
    const value = ws.getCell(9, 5 + i);
    value.value = chip[2];
    fill(value, NAVY);
    font(value, { bold: true, size: 20, color: chip[3] });
    value.alignment = { horizontal: "center" };
  });
  const rate = ws.getCell("F9");
  rate.value = trades.length ? wins / trades.length : 0;
  rate.numFmt = "0%";

  const headers = [
    "Operação", "Entrada (%)", "Resultado", "Posição ($)", "P/L ($)",
    "Banca anterior ($)", "Banca final ($)", "MOEDA", "DATA",
    "Lado", "Alavancagem", "Entrada", "Saída", "Próxima entrada (%)",
  ];
  headers.forEach((h, i) => {
    const cell = ws.getCell(11, i + 1);
    cell.value = h;
    fill(cell, BLACK);
    font(cell, { bold: true, size: 12, color: GOLD });
    cell.alignment = { horizontal: "center" };
  });

  let banca = startBanca;
  let entryPct = 0.05;
  const rows: {
    n: string;
    entryPct: number;
    result: string;
    pos: number;
    pnl: number | null;
    before: number;
    after: number;
    coin: string;
    when: string;
    side: string;
    lev: number;
    entry: number | null;
    exit: number | null;
    nextPct: number | null;
    open?: boolean;
  }[] = [];

  trades.forEach((trade, i) => {
    const before = banca;
    const pos = before * entryPct;
    const after = before + trade.pnl;
    const won = resultLabel(trade) === "TAKE PROFIT";
    const nextPct = won ? 0.05 : 0.02;
    rows.push({
      n: String(i).padStart(3, "0"),
      entryPct,
      result: resultLabel(trade),
      pos,
      pnl: trade.pnl,
      before,
      after,
      coin: trade.coin,
      when: brt(trade.t, true),
      side: trade.side || "—",
      lev: trade.lev,
      entry: trade.entry,
      exit: trade.px,
      nextPct,
    });
    banca = after;
    entryPct = nextPct;
  });

  for (const pos of snap.positions ?? []) {
    rows.push({
      n: String(rows.length).padStart(3, "0"),
      entryPct,
      result: "aberta",
      pos: pos.marginUsed,
      pnl: pos.upnl,
      before: banca,
      after: snap.equity ?? banca + pos.upnl,
      coin: pos.coin,
      when: "aberta",
      side: pos.szi < 0 ? "short" : "long",
      lev: pos.lev,
      entry: pos.entry,
      exit: pos.mid,
      nextPct: null,
      open: true,
    });
  }

  rows.forEach((row, i) => {
    const r = 12 + i;
    const values: (string | number | null)[] = [
      row.n, row.entryPct, row.result, row.pos, row.pnl, row.before, row.after,
      row.coin, row.when, row.side, row.lev || null, row.entry, row.exit, row.nextPct,
    ];
    values.forEach((value, c) => {
      const cell = ws.getCell(r, c + 1);
      cell.value = value;
      fill(cell, row.open ? "FF12324A" : NAVY);
      const gain = row.result === "TAKE PROFIT";
      const loss = row.result === "STOP LOSS";
      font(cell, {
        bold: c === 0 || c === 2,
        size: 12,
        color: c === 2 ? (gain ? GREEN_SOFT : loss ? RED : GOLD) : c === 4 ? (Number(row.pnl) >= 0 ? GREEN_SOFT : RED) : GOLD,
      });
      cell.alignment = { horizontal: "center" };
    });
    ws.getCell(r, 2).numFmt = PCT;
    ws.getCell(r, 4).numFmt = MONEY;
    ws.getCell(r, 5).numFmt = MONEY;
    ws.getCell(r, 6).numFmt = MONEY;
    ws.getCell(r, 7).numFmt = MONEY;
    ws.getCell(r, 14).numFmt = PCT;
  });

  const evo = wb.addWorksheet("Evolução");
  evo.columns = [{ width: 28 }, { width: 18 }];
  evo.mergeCells("A1:B1");
  const evoTitle = evo.getCell("A1");
  evoTitle.value = "EVOLUÇÃO DA BANCA";
  fill(evoTitle, NAVY);
  font(evoTitle, { bold: true, size: 16, color: GOLD });
  evo.getCell("A3").value = "O gráfico acompanha o saldo após cada operação.";
  font(evo.getCell("A3"), { size: 12, color: "FF334155" });
  ["Data/hora", "Banca ($)"].forEach((h, i) => {
    const cell = evo.getCell(5, i + 1);
    cell.value = h;
    fill(cell, BLACK);
    font(cell, { bold: true, size: 12, color: GOLD });
  });
  (snap.equityCurve ?? []).forEach((pt, i) => {
    const r = 6 + i;
    evo.getCell(r, 1).value = brt(pt.t, true);
    evo.getCell(r, 2).value = pt.equity;
    evo.getCell(r, 2).numFmt = MONEY;
    fill(evo.getCell(r, 1), NAVY);
    fill(evo.getCell(r, 2), NAVY);
    font(evo.getCell(r, 1), { size: 12, color: GOLD });
    font(evo.getCell(r, 2), { size: 12, color: WHITE });
  });

  const filename = `relatorio-cripto-bot-7-${stampName(Date.now())}.xlsx`;
  const buf = await wb.xlsx.writeBuffer();
  const blob = new Blob([buf], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
  return filename;
}
