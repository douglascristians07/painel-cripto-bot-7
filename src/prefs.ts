export type Theme = "light" | "dark";
export type Layout = "lista" | "painel";

export const THEME_KEY = "cripto-bot-7-theme";
export const LAYOUT_KEY = "cripto-bot-7-layout";
export const POLVO_KEY = "cripto-bot-7-polvo-anim";
export const STACK_CUT_KEY = "cripto-bot-7-stack-cut";
export const STACK_CUT_DEFAULT = Date.parse("2027-01-01T21:08:00-03:00");

export function readPolvo(): boolean {
  try {
    const v = localStorage.getItem(POLVO_KEY);
    if (v === "0") return false;
    if (v === "1") return true;
  } catch { /* ignore quota / private mode */ }
  return true;
}

export function readTheme(): Theme {
  try {
    const v = localStorage.getItem(THEME_KEY);
    if (v === "dark" || v === "light") return v;
  } catch { /* ignore quota / private mode */ }
  return "light";
}

export function readLayout(): Layout {
  try {
    const v = localStorage.getItem(LAYOUT_KEY);
    if (v === "painel" || v === "lista") return v;
  } catch { /* ignore quota / private mode */ }
  return "lista";
}

export function readStackCut(): number {
  try {
    const v = Number(localStorage.getItem(STACK_CUT_KEY));
    if (Number.isFinite(v) && v >= STACK_CUT_DEFAULT) return v;
  } catch { /* ignore quota / private mode */ }
  return STACK_CUT_DEFAULT;
}

export function writeStackCut(ms: number) {
  writePref(STACK_CUT_KEY, String(ms));
}

export function writePref(key: string, value: string) {
  try { localStorage.setItem(key, value); } catch { /* ignore quota / private mode */ }
}

export function applyChrome(theme: Theme, layout: Layout) {
  const root = document.documentElement;
  root.dataset.theme = theme;
  root.dataset.layout = layout;
  root.style.colorScheme = theme;
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute("content", theme === "dark" ? "#07090c" : "#E7F3F8");
  const bar = document.querySelector('meta[name="apple-mobile-web-app-status-bar-style"]');
  if (bar) bar.setAttribute("content", theme === "dark" ? "black-translucent" : "default");
}
