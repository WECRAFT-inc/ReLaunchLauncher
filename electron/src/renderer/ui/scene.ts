// Paysages vivants : le décor de pixelArt.ts, avec des nuages, de l'eau, des étoiles, ce qui vit dans chaque biome,
// et le phénix qui traverse le ciel de temps en temps. Dessiné en petit (1 pixel du décor = 1 pixel du canevas) puis
// agrandi par le navigateur : 12 images par seconde, arrêté quand la fenêtre est cachée ou le décor hors de l'écran.
import { biomeOf, landscape, landSize, type Biome, type LandSize } from "./pixelArt";

export type Life = Biome["life"] | "feuilles" | "feux";

export interface SceneOpts {
  size?: LandSize;
  /** Seulement des particules, sur fond transparent (par-dessus une image, ou derrière les pages). */
  only?: Life;
  /** Couleurs des braises. */
  colors?: string[];
  /** Animations réduites : une seule image. */
  still?: boolean;
}

const FPS = 12;
const CLOUDS = [
  ["..####....", ".########.", "##########"],
  ["...###..", "########"],
  ["....####.....", ".##########..", "#############"],
];
const PHOENIX = [
  ["#.........#", "##.......##", ".##..#..##.", "..#######..", "....###....", ".....#.....", "....#.#...."],
  ["...........", ".....#.....", "..#######..", ".#########.", "##..###..##", "#....#....#", "....#.#...."],
];

interface Bit {
  x: number;
  y: number;
  vx: number;
  vy: number;
  c: string;
  /** Déphasage : balancement, clignotement. */
  p: number;
  life: number;
}

const pick = <T>(l: readonly T[]): T => l[Math.floor(Math.random() * l.length)]!;

export function startScene(canvas: HTMLCanvasElement, seed: string, opts: SceneOpts = {}): () => void {
  const size = opts.size ?? "wide";
  const [W, H] = opts.only ? [256, 160] : landSize(size);
  const big = size === "wide";
  const ctx = canvas.getContext("2d");
  if (!ctx) return () => undefined;
  canvas.width = W;
  canvas.height = H;
  const b = biomeOf(seed);
  const life: Life = opts.only ?? b.life;

  // décor fixe, dessiné une fois ; le ciel est repéré pour que nuages et phénix passent derrière le relief
  let base: HTMLCanvasElement | null = null;
  const sky: boolean[] = [];
  const stars: [number, number, string][] = [];
  const water: [number, number][] = [];
  if (!opts.only) {
    base = document.createElement("canvas");
    base.width = W;
    base.height = H;
    const g = base.getContext("2d")!;
    landscape(seed, size).forEach((row, y) =>
      row.forEach((c, x) => {
        const star = !!b.stars && (c === "#d9dde4" || c === "#6f7688");
        g.fillStyle = c;
        g.fillRect(x, y, 1, 1);
        sky[y * W + x] = star || b.sky.includes(c);
        if (star) stars.push([x, y, b.sky[y < H * 0.27 ? 0 : y < H * 0.5 ? 1 : 2]!]);
        if (b.deco === "vague" && (c === b.a || c === b.b)) water.push([x, y]);
      }),
    );
  }

  const clouds = b.cloud && !opts.only ? Array.from({ length: big ? 6 : 2 }, () => ({ s: pick(CLOUDS), x: Math.random() * W, y: Math.floor(H * (0.06 + Math.random() * 0.24)), v: 0.02 + Math.random() * 0.05 })) : [];

  const make = (first: boolean): Bit => {
    const p = Math.random() * 6.28;
    const x = Math.random() * W;
    const y = Math.random() * H;
    switch (life) {
      case "neige":
        return { x, y: first ? y : -1, vx: -0.08, vy: 0.25 + Math.random() * 0.3, c: "#ffffff", p, life: 1e9 };
      case "petales":
        return { x, y: first ? y : -1, vx: 0.22, vy: 0.12 + Math.random() * 0.18, c: pick(["#f7c6d6", "#eaa3bd", "#fbe3ea"]), p, life: 1e9 };
      case "feuilles":
        return { x, y: first ? y : -1, vx: -0.14, vy: 0.2 + Math.random() * 0.22, c: pick(["#d9702c", "#e8a33a", "#a8452a", "#c98a2e"]), p, life: 1e9 };
      case "sable":
        return { x: first ? x : -1, y: H * (0.45 + Math.random() * 0.5), vx: 0.5 + Math.random() * 0.7, vy: 0, c: "#f6e2bd", p, life: 1e9 };
      case "lucioles":
        return { x, y: H * (0.5 + Math.random() * 0.4), vx: 0.05, vy: 0.03, c: "#ffe28a", p, life: 60 + Math.random() * 120 };
      case "ender":
        return { x, y, vx: 0, vy: -0.08 - Math.random() * 0.1, c: pick(["#b07fd0", "#7d4fa3", "#dcb8f0"]), p, life: 50 + Math.random() * 80 };
      case "oiseaux":
        return { x: first ? x : -4, y: H * (0.12 + Math.random() * 0.28), vx: 0.25 + Math.random() * 0.15, vy: 0, c: "#2c3a44", p, life: 1e9 };
      default:
        return { x, y: first ? y : H + 1, vx: 0.05, vy: -0.18 - Math.random() * 0.3, c: pick(opts.colors ?? ["#ff8a3d", "#ffb347", "#ffd98a"]), p, life: 90 + Math.random() * 260 };
    }
  };
  const area = big ? 1 : 0.3;
  const count = opts.only === "feux" ? 0 : opts.only ? (life === "neige" ? 110 : 44) : Math.round({ neige: 90, petales: 46, feuilles: 46, feux: 1, sable: 26, lucioles: 24, ender: 40, oiseaux: 5, braises: 60 }[life] * area) || 1;
  const bits = Array.from({ length: count }, () => make(true));

  // feu d'artifice : des fusées qui montent, puis éclatent
  const rockets: { x: number; y: number; top: number; c: string }[] = [];
  const sparks: Bit[] = [];

  let bird = { x: -20, y: 0, t: 0, wait: FPS * (4 + Math.random() * 8) };
  const trail: Bit[] = [];
  let n = 0;

  const draw = (): void => {
    n++;
    ctx.clearRect(0, 0, W, H);
    if (base) ctx.drawImage(base, 0, 0);
    const dot = (x: number, y: number, c: string, onlySky = false): void => {
      const X = Math.round(x);
      const Y = Math.round(y);
      if (X < 0 || Y < 0 || X >= W || Y >= H || (onlySky && !sky[Y * W + X])) return;
      ctx.fillStyle = c;
      ctx.fillRect(X, Y, 1, 1);
    };
    // étoiles qui clignotent, eau qui bouge
    stars.forEach(([x, y, c], i) => (n + i * 7) % 40 < 6 && dot(x, y, c));
    water.forEach(([x, y]) => dot(x + (Math.floor(n / 6 + y) % 4), y, Math.floor(n / 6 + x + y) % 5 ? b.a : b.b));
    for (const c of clouds) {
      c.x += c.v;
      const w = c.s[c.s.length - 1]!.length;
      if (c.x > W) c.x = -w;
      c.s.forEach((row, dy) => [...row].forEach((v, dx) => v === "#" && dot(Math.floor(c.x) + dx, c.y + dy, b.cloud!, true)));
    }
    // phénix
    if (big && !opts.only) {
      if (bird.wait > 0) {
        bird.wait--;
        if (bird.wait <= 0) bird = { x: -12, y: H * (0.1 + Math.random() * 0.18), t: 0, wait: 0 };
      } else {
        bird.t++;
        bird.x += 0.75;
        const y = bird.y + Math.sin(bird.t / 9) * 2;
        PHOENIX[Math.floor(bird.t / 4) % 2]!.forEach((row, dy) => [...row].forEach((v, dx) => v === "#" && dot(bird.x + dx, y + dy, dy > 4 ? "#ffb347" : "#f3eee7", true)));
        if (bird.t % 2 === 0) trail.push({ x: bird.x + 4 + Math.random() * 3, y: y + 7, vx: 0, vy: 0.15, c: pick(["#ff8a3d", "#ffb347"]), p: 0, life: 14 + Math.random() * 14 });
        if (bird.x > W + 2) bird = { x: -20, y: 0, t: 0, wait: FPS * (22 + Math.random() * 25) };
      }
      for (let i = trail.length - 1; i >= 0; i--) {
        const k = trail[i]!;
        k.y += k.vy;
        dot(k.x, k.y, k.c, true);
        if (--k.life < 0) trail.splice(i, 1);
      }
    }
    if (life === "feux") {
      if (n % 14 === 0 && rockets.length < 4) rockets.push({ x: W * (0.1 + Math.random() * 0.8), y: H, top: H * (0.12 + Math.random() * 0.35), c: pick(["#6fa0ff", "#ffffff", "#ff5a5a", "#ffd27a"]) });
      for (let i = rockets.length - 1; i >= 0; i--) {
        const k = rockets[i]!;
        k.y -= 3;
        dot(k.x, k.y, k.c);
        if (k.y > k.top) continue;
        rockets.splice(i, 1);
        for (let a = 0; a < 26; a++) {
          const v = 0.7 + (a % 2) * 0.7;
          sparks.push({ x: k.x, y: k.y, vx: Math.cos((a / 26) * 6.28) * v, vy: Math.sin((a / 26) * 6.28) * v, c: k.c, p: 0, life: 16 + Math.random() * 12 });
        }
      }
      for (let i = sparks.length - 1; i >= 0; i--) {
        const k = sparks[i]!;
        k.x += k.vx;
        k.y += k.vy;
        k.vx *= 0.93;
        k.vy = k.vy * 0.93 + 0.03;
        ctx.globalAlpha = Math.min(1, k.life / 12);
        dot(k.x, k.y, k.c);
        if (--k.life < 0) sparks.splice(i, 1);
      }
      ctx.globalAlpha = 1;
    }
    bits.forEach((k, i) => {
      k.life--;
      k.x += k.vx + (life === "sable" || life === "oiseaux" ? 0 : Math.sin(n / 11 + k.p) * 0.12);
      k.y += k.vy + (life === "lucioles" ? Math.sin(n / 17 + k.p) * 0.12 : 0);
      if (k.life < 0 || k.y > H + 1 || k.y < -2 || k.x > W + 4) return void (bits[i] = make(false));
      if (life === "oiseaux") {
        const up = Math.floor((n + k.p * 5) / 4) % 2 ? 1 : -1;
        dot(k.x, k.y, k.c, true);
        dot(k.x - 1, k.y - up, k.c, true);
        dot(k.x + 1, k.y - up, k.c, true);
      } else if (life === "lucioles") {
        if (Math.sin(n / 8 + k.p) > -0.2) dot(k.x, k.y, k.c);
      } else {
        // les braises s'éteignent en montant
        ctx.globalAlpha = life === "braises" ? Math.max(0.15, Math.min(1, k.life / 90)) * (opts.only ? 0.7 : 1) : life === "sable" ? 0.55 : 1;
        dot(k.x, k.y, k.c);
        ctx.globalAlpha = 1;
      }
    });
  };

  draw();
  if (opts.still) return () => undefined;
  let raf = 0;
  let last = 0;
  let seen = true;
  const loop = (now: number): void => {
    raf = requestAnimationFrame(loop);
    if (!seen || document.hidden || now - last < 1000 / FPS) return;
    last = now;
    draw();
  };
  raf = requestAnimationFrame(loop);
  const io = new IntersectionObserver((e) => (seen = e[e.length - 1]!.isIntersecting));
  io.observe(canvas);
  return () => {
    cancelAnimationFrame(raf);
    io.disconnect();
  };
}
