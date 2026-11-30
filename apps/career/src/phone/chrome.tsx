import type { ReactNode } from "react";

export function StatusBar() {
  return (
    <div className="sb" aria-hidden>
      <span>9:41</span>
      <span className="r">
        <svg width="18" height="12" viewBox="0 0 18 12">
          <path d="M1 11h2V8H1zM5 11h2V6H5zM9 11h2V3H9zM13 11h2V1h-2z" fill="#EEF2F8" />
        </svg>
        <svg width="27" height="13" viewBox="0 0 27 13">
          <rect x=".5" y=".5" width="23" height="12" rx="3" fill="none" stroke="#EEF2F8" opacity=".5" />
          <rect x="2" y="2" width="17" height="9" rx="1.5" fill="#EEF2F8" />
          <rect x="24.5" y="4" width="2" height="5" rx="1" fill="#EEF2F8" opacity=".5" />
        </svg>
      </span>
    </div>
  );
}

export function Island() {
  return <div className="island" aria-hidden />;
}

export function HomeIndicator() {
  return <div className="home" aria-hidden />;
}

export function AppBar({
  title,
  subtitle,
  onBack,
  trailing,
}: {
  title: string;
  subtitle?: string;
  onBack?: () => void;
  trailing?: ReactNode;
}) {
  return (
    <header className="appbar" style={onBack ? { paddingLeft: 4 } : undefined}>
      {onBack ? (
        <button type="button" className="ib" aria-label="Back" onClick={onBack}>
          <svg viewBox="0 0 24 24" aria-hidden>
            <path d="m15 5-7 7 7 7" fill="none" stroke="currentColor" strokeWidth="2" />
          </svg>
        </button>
      ) : null}
      <div className="t">
        <b>{title}</b>
        {subtitle ? <span>{subtitle}</span> : null}
      </div>
      {trailing ?? <span className="ib" aria-hidden />}
    </header>
  );
}

export function TabBar({
  active,
  onChange,
}: {
  active: "home" | "squad" | "season" | "awards" | "more";
  onChange: (id: "home" | "squad" | "season" | "awards" | "more") => void;
}) {
  const tabs = [
    ["home", "Home"],
    ["squad", "Squad"],
    ["season", "Season"],
    ["awards", "Awards"],
    ["more", "More"],
  ] as const;
  return (
    <nav className="tabbar" data-testid="phone-tabbar">
      {tabs.map(([id, label]) => (
        <button key={id} type="button" className={active === id ? "on" : ""} onClick={() => onChange(id)}>
          {label}
        </button>
      ))}
    </nav>
  );
}

export function Dock({ children }: { children: ReactNode }) {
  return (
    <div className="dock" data-testid="phone-dock">
      {children}
    </div>
  );
}

export function Toast({
  kind = "info",
  children,
  onClose,
}: {
  kind?: "info" | "good" | "bad";
  children: ReactNode;
  onClose?: () => void;
}) {
  return (
    <div className={`toast ${kind}`} data-testid="phone-toast" role="status">
      <span>{children}</span>
      {onClose ? (
        <button type="button" className="ib" aria-label="Dismiss" onClick={onClose}>
          ×
        </button>
      ) : null}
    </div>
  );
}

export function Note({
  kind = "info",
  children,
}: {
  kind?: "info" | "good" | "bad";
  children: ReactNode;
}) {
  return (
    <div className={`note ${kind}`} data-testid="phone-note">
      {kind === "bad" ? (
        <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden>
          <circle cx="8" cy="8" r="7" fill="none" stroke="currentColor" strokeWidth="1.5" />
          <path d="M8 4v5M8 11.5v.5" stroke="currentColor" strokeWidth="1.5" />
        </svg>
      ) : null}
      <span>{children}</span>
    </div>
  );
}
