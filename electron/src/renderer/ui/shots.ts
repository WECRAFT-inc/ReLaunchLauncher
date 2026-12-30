// Dernière capture d'écran d'une instance (dossier « screenshots » du jeu), pour ses vignettes et l'accueil.
// Demandée une seule fois par instance et par session ; sans capture, l'interface garde le paysage en pixels.
import { useEffect, useState } from "react";

const known = new Map<string, Promise<string | null>>();

function lastShot(id: string): Promise<string | null> {
  let p = known.get(id);
  if (!p) {
    p = window.wecraft.instances.screenshots(id).then(
      (l) => l[0]?.url ?? null,
      () => null,
    );
    known.set(id, p);
  }
  return p;
}

export function useLastShot(id: string | undefined, on = true): string | null {
  const [got, setGot] = useState<{ id: string; url: string | null } | null>(null);
  useEffect(() => {
    if (!id || !on) return;
    let live = true;
    void lastShot(id).then((url) => live && setGot({ id, url }));
    return () => {
      live = false;
    };
  }, [id, on]);
  return on && got && got.id === id ? got.url : null;
}
