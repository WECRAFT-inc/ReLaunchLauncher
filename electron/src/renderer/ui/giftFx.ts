// Poussière et étincelles autour d'un cadeau, dessinées sur un canvas : lueurs lentes tant qu'il est fermé, aspirées
// vers la carte pendant l'ouverture, puis explosion à la révélation. Les temps suivent giftScore.ts et wecraft.css.
import { HUSH_AT, REVEAL_AT } from "./giftScore";

export type GiftPhase = "closed" | "opening" | "shown";
interface Dot {
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  life: number;
  max: number;
  /** 0 : couleur du cadeau, 1 : seconde couleur, 2 : or pâle. */
  tint: number;
  mode: "drift" | "pull" | "burst";
}

/** Lueur ronde préparée une fois par couleur : bien moins coûteux qu'un flou par grain. */
function glow(color: string): HTMLCanvasElement {
  const c = document.createElement("canvas");
  c.width = c.height = 32;
  const x = c.getContext("2d")!;
  const g = x.createRadialGradient(16, 16, 0, 16, 16, 16);
  g.addColorStop(0, "#fff");
  g.addColorStop(0.25, color);
  g.addColorStop(1, "transparent");
  x.fillStyle = g;
  x.fillRect(0, 0, 32, 32);
  return c;
}

/** Lance l'effet ; `center` donne le centre de la carte dans le canvas. */
export function startGiftFx(canvas: HTMLCanvasElement, colors: readonly [string, string], big: boolean, center: () => { x: number; y: number; r: number }) {
  const ctx = canvas.getContext("2d");
  if (!ctx) return { phase: () => undefined, stop: () => undefined };
  const sprites = [glow(colors[0]), glow(colors[1]), glow("#ffe2a0")];
  const dots: Dot[] = [];
  let phase: GiftPhase = "closed";
  let since = performance.now();
  let last = since;
  let burst = false;
  let raf = 0;
  const rnd = (a: number, b: number) => a + Math.random() * (b - a);
  const resize = () => {
    canvas.width = canvas.clientWidth;
    canvas.height = canvas.clientHeight;
  };
  resize();
  window.addEventListener("resize", resize);
  const add = (d: Omit<Dot, "tint" | "max">) => dots.length < 420 && dots.push({ ...d, max: d.life, tint: Math.floor(Math.random() * 3) });
  const explode = () => {
    burst = true;
    dots.length = 0;
    const c = center();
    for (let i = 0; i < (big ? 260 : 170); i++) {
      const a = Math.random() * Math.PI * 2;
      const v = rnd(80, big ? 900 : 700);
      add({ x: c.x, y: c.y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, size: rnd(3, 13), life: rnd(1, 2.8), mode: "burst" });
    }
  };
  const frame = (now: number) => {
    raf = requestAnimationFrame(frame);
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    const s = (now - since) / 1000;
    const c = center();
    if (phase === "opening") {
      if (s < HUSH_AT) {
        // de plus en plus de grains, de plus en plus vite
        const k = s / HUSH_AT;
        for (let i = Math.random() < 0.4 + k ? 1 + Math.floor(k * 4) : 0; i > 0; i--) {
          const a = Math.random() * Math.PI * 2;
          const d = c.r * rnd(1.5, 2.6);
          add({ x: c.x + Math.cos(a) * d, y: c.y + Math.sin(a) * d, vx: 0, vy: 0, size: rnd(3, 9), life: rnd(0.7, 1.2), mode: "pull" });
        }
      } else if (s >= REVEAL_AT && !burst) explode();
    } else if (Math.random() < dt * (phase === "shown" ? 16 : 11)) {
      const a = Math.random() * Math.PI * 2;
      const d = c.r * rnd(0.7, 1.5);
      add({ x: c.x + Math.cos(a) * d, y: c.y + Math.sin(a) * d * 0.8, vx: rnd(-9, 9), vy: rnd(-26, -8), size: rnd(3, 8), life: rnd(2.5, 5), mode: "drift" });
    }
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.globalCompositeOperation = "lighter";
    for (let i = dots.length - 1; i >= 0; i--) {
      const p = dots[i]!;
      p.life -= dt;
      if (p.life <= 0) {
        dots.splice(i, 1);
        continue;
      }
      if (p.mode === "pull") {
        // spirale vers la carte
        const dx = c.x - p.x;
        const dy = c.y - p.y;
        const d = Math.hypot(dx, dy) || 1;
        p.vx += ((dx - dy * 0.55) / d) * 1500 * dt;
        p.vy += ((dy + dx * 0.55) / d) * 1500 * dt;
        p.vx *= 0.97;
        p.vy *= 0.97;
        if (d < 34) p.life = 0;
      } else if (p.mode === "burst") {
        const drag = Math.exp(-1.9 * dt);
        p.vx *= drag;
        p.vy = p.vy * drag + 70 * dt;
      }
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      const t = p.life / p.max;
      ctx.globalAlpha = Math.max(0, p.mode === "burst" ? Math.min(1, t * 1.6) : Math.sin(Math.PI * t) * 0.85);
      ctx.drawImage(sprites[p.tint]!, p.x - p.size, p.y - p.size, p.size * 2, p.size * 2);
    }
    ctx.globalAlpha = 1;
  };
  raf = requestAnimationFrame(frame);
  return {
    phase(p: GiftPhase) {
      if (p === phase) return;
      if (p === "shown" && !burst) explode(); // ouverture passée : l'explosion a lieu quand même
      if (p === "closed") burst = false;
      phase = p;
      since = performance.now();
    },
    stop() {
      cancelAnimationFrame(raf);
      window.removeEventListener("resize", resize);
    },
  };
}
