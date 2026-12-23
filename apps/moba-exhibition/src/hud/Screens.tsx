import type { ReactElement } from "react";
import type { MobaTeam } from "@sim/moba/index";
import { formatClock, titleCase } from "../model";

export function LoadingScreen(): ReactElement {
  return (
    <div className="screen">
      <div className="card" role="status">
        <h1>Running the match…</h1>
        <p>Three lanes, minion waves, towers, economy and ten players.</p>
      </div>
    </div>
  );
}

export function ErrorCard({ message, onRetry, onDismiss }: { message: string; onRetry?: () => void; onDismiss?: () => void }): ReactElement {
  return (
    <div className="error" role="alert">
      <span>
        <b>Simulation error:</b> {message}
      </span>
      {onRetry ? (
        <button type="button" onClick={onRetry}>
          Try again
        </button>
      ) : null}
      {onDismiss ? (
        <button type="button" onClick={onDismiss}>
          Dismiss
        </button>
      ) : null}
    </div>
  );
}

export function EndScreen({
  winner,
  kills,
  length,
  onAgain,
  onNewMatch,
}: {
  winner: MobaTeam | "draw" | null;
  kills: Record<MobaTeam, number>;
  length: number;
  onAgain: () => void;
  onNewMatch: () => void;
}): ReactElement {
  const team = winner === "blue" || winner === "red" ? winner : null;
  return (
    <div className={`end card ${team ?? ""}`}>
      <h1>{team ? `${titleCase(team)} wins` : "Draw"}</h1>
      <p>
        Kills: blue {kills.blue}, red {kills.red}. Length {formatClock(length)}.
      </p>
      <div className="grid">
        <button type="button" onClick={onAgain}>
          Watch again
        </button>
        <button type="button" onClick={onNewMatch}>
          New match
        </button>
      </div>
    </div>
  );
}
