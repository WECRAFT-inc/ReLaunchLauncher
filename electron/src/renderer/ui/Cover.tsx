// Vignette d'une instance : fond choisi, sinon dernière capture du jeu, sinon paysage en pixels.
import type { CSSProperties, ReactNode } from "react";
import { t } from "./i18n";
import type { Inst } from "./model";
import { landscapeUrl } from "./pixelArt";
import { useLastShot } from "./shots";
import { InstIcon } from "./symbols";

type Css = CSSProperties & Record<`--${string}`, string>;

/** `imgs` : images des instances autorisées (réglage « Format de l'image de fond »). */
export function Cover({ x, imgs, className = "", icon = 44, children }: { x: Inst; imgs: boolean; className?: string; icon?: number; children?: ReactNode }) {
  const shot = useLastShot(x.id, imgs && !x.bg);
  const img = imgs ? (x.bg ?? shot) : null;
  return (
    <button className={`cover ${className}`} style={{ "--px": `url("${landscapeUrl(x.n)}")` } as Css} data-act="openInst" data-id={x.id} aria-label={`${t("Ouvrir la page de l'instance")} ${x.n}`}>
      {img ? <img className="cover-img" src={img} alt="" loading="lazy" decoding="async" draggable={false} onError={(e) => ((e.target as HTMLImageElement).style.display = "none")} /> : null}
      {x.icon ? <InstIcon icon={x.icon} fallback={x.c} name={x.n} size={icon} className="on-cover" /> : null}
      {children}
    </button>
  );
}
