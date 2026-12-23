import type { ReactElement } from "react";

/** A champion's face; the initial shows through when there is no portrait. */
export function Portrait({ champ, className = "" }: { champ: string; className?: string }): ReactElement {
  return (
    <span className={`portrait ${className}`}>
      {champ.slice(0, 1).toUpperCase()}
      <img
        key={champ}
        src={`/champions/${champ}/portrait.png`}
        alt=""
        onError={(e) => {
          e.currentTarget.style.display = "none";
        }}
      />
    </span>
  );
}
