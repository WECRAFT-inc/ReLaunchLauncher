// Décor vivant (scene.ts) : paysage d'une instance, ou braises seules. Une seule image si les animations sont réduites.
import { useEffect, useRef } from "react";
import type { LandSize } from "./pixelArt";
import { startScene } from "./scene";

export function LiveScene({ seed, size = "wide", embers = false }: { seed: string; size?: LandSize; embers?: boolean }) {
  const ref = useRef<HTMLCanvasElement | null>(null);
  useEffect(() => {
    const c = ref.current;
    if (!c) return;
    const still = matchMedia("(prefers-reduced-motion: reduce)").matches || !!document.querySelector(".reduce-motion");
    const css = getComputedStyle(c);
    const colors = embers ? [css.getPropertyValue("--acc").trim(), css.getPropertyValue("--acc-2").trim()].filter(Boolean) : undefined;
    return startScene(c, seed, { size, still, ...(embers ? { only: "braises" as const } : {}), ...(colors?.length ? { colors } : {}) });
  }, [seed, size, embers]);
  return <canvas ref={ref} className={`live-scene${embers ? " embers" : ""}`} aria-hidden="true"></canvas>;
}
