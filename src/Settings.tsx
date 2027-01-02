import { useEffect, useRef } from "react";
import type { Layout, Theme } from "./prefs";

export function SettingsButton({
  open,
  onToggle,
}: {
  open: boolean;
  onToggle: () => void;
}) {
  return (
    <button
      type="button"
      className={"gear-btn" + (open ? " open" : "")}
      aria-label="Configurações"
      aria-expanded={open}
      aria-controls="cb7-settings"
      onClick={onToggle}
    >
      <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true">
        <path
          fill="currentColor"
          d="M19.14 12.94c.04-.31.06-.63.06-.94s-.02-.63-.06-.94l2.03-1.58a.5.5 0 0 0 .12-.64l-1.92-3.32a.5.5 0 0 0-.6-.22l-2.39.96a7.03 7.03 0 0 0-1.63-.94l-.36-2.54A.5.5 0 0 0 13.9 2h-3.8a.5.5 0 0 0-.49.42l-.36 2.54c-.59.24-1.13.55-1.63.94l-2.39-.96a.5.5 0 0 0-.6.22L2.71 8.48a.5.5 0 0 0 .12.64L4.86 10.7c-.04.31-.06.63-.06.94s.02.63.06.94L2.83 14.16a.5.5 0 0 0-.12.64l1.92 3.32c.13.23.4.32.64.22l2.39-.96c.5.39 1.04.7 1.63.94l.36 2.54c.05.24.25.42.49.42h3.8c.24 0 .44-.18.49-.42l.36-2.54c.59-.24 1.13-.55 1.63-.94l2.39.96c.24.1.51 0 .64-.22l1.92-3.32a.5.5 0 0 0-.12-.64l-2.03-1.58ZM12 15.5A3.5 3.5 0 1 1 12 8.5a3.5 3.5 0 0 1 0 7Z"
        />
      </svg>
    </button>
  );
}

export function SettingsPanel({
  theme,
  layout,
  polvo,
  onTheme,
  onLayout,
  onPolvo,
  onResetStacks,
  onClose,
}: {
  theme: Theme;
  layout: Layout;
  polvo: boolean;
  onTheme: (t: Theme) => void;
  onLayout: (l: Layout) => void;
  onPolvo: (v: boolean) => void;
  onResetStacks: () => void;
  onClose: () => void;
}) {
  const ref = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    const onPointer = (e: PointerEvent) => {
      const el = ref.current;
      if (!el) return;
      const t = e.target as Node | null;
      if (t && (el.contains(t) || (t instanceof Element && t.closest(".gear-btn")))) return;
      onClose();
    };
    window.addEventListener("keydown", onKey);
    window.addEventListener("pointerdown", onPointer);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("pointerdown", onPointer);
    };
  }, [onClose]);

  return (
    <div ref={ref} id="cb7-settings" className="settings-panel" role="dialog" aria-label="Configurações">
      <div className="settings-title">Configurações</div>
      <div className="settings-group">
        <div className="settings-label">Fundo</div>
        <div className="settings-opts">
          <button type="button" className={theme === "light" ? "on" : ""} onClick={() => onTheme("light")}>Branco</button>
          <button type="button" className={theme === "dark" ? "on" : ""} onClick={() => onTheme("dark")}>Preto</button>
        </div>
      </div>
      <div className="settings-group">
        <div className="settings-label">Layout</div>
        <div className="settings-opts">
          <button type="button" className={layout === "lista" ? "on" : ""} onClick={() => onLayout("lista")}>Lista</button>
          <button type="button" className={layout === "painel" ? "on" : ""} onClick={() => onLayout("painel")}>Painel completo</button>
        </div>
      </div>
      <div className="settings-group">
        <div className="settings-label">Polvo animado</div>
        <div className="settings-opts">
          <button type="button" className={polvo ? "on" : ""} onClick={() => onPolvo(true)}>Ligado</button>
          <button type="button" className={!polvo ? "on" : ""} onClick={() => onPolvo(false)}>Desligado</button>
        </div>
      </div>
      <div className="settings-group">
        <div className="settings-label">Pilhas de moedas</div>
        <button
          type="button"
          className="settings-reset"
          onClick={() => {
            if (window.confirm("Zerar as pilhas de moedas? Ganhos, perdas e a contagem passam a valer só a partir de agora.")) onResetStacks();
          }}
        >
          Zerar pilhas
        </button>
      </div>
    </div>
  );
}
