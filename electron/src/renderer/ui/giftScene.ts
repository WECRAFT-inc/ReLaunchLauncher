// Scène d'un cadeau : une lettre fermée par un sceau de cire. Le sceau craque, le rabat s'ouvre, la carte monte de
// l'enveloppe et se retourne. Une seule horloge place tous les éléments : chaque
// image ne dépend que du temps écoulé (temps partagés avec la musique : giftScore.ts).
import { OPEN_S, REVEAL_AT, SKIP_TO, SNAP_AT } from "./giftScore";

export type GiftPhase = "closed" | "opening" | "shown";
const clamp = (x: number, a = 0, b = 1) => Math.max(a, Math.min(b, x));
const mix = (a: number, b: number, k: number) => a + (b - a) * k;
/** Avancement de 0 à 1 entre deux instants. */
const seg = (t: number, a: number, b: number) => clamp((t - a) / (b - a));
const soft = (k: number) => k * k * (3 - 2 * k);
const inOut = (k: number) => (k < 0.5 ? 4 * k ** 3 : 1 - (-2 * k + 2) ** 3 / 2);
const out = (k: number, p = 3) => 1 - (1 - k) ** p;
/** Secousse amortie qui part à l'instant `at`. */
const jolt = (t: number, at: number, f = 38, d = 9) => (t < at ? 0 : Math.exp(-(t - at) * d) * Math.sin((t - at) * f));
const rnd = (a: number, b: number) => a + Math.random() * (b - a);
const rgb = (hex: string): [number, number, number] => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)) as [number, number, number];

/** Départ de chaque morceau de cire : vitesse et rotation (fraction de la largeur de la lettre par seconde). */
const SHARDS = [
  [-0.42, -0.5, 1.6, -340], [0.36, -0.62, 1.1, 410], [0.58, -0.16, 0.7, 260], [0.2, 0.1, 1.9, -300],
  [-0.3, 0.05, 1.3, 330], [-0.62, -0.22, 0.6, -240], [0.05, -0.34, 2.4, 190],
] as const;

interface Ember {
  x: number;
  y: number;
  vx: number;
  vy: number;
  s: number;
  life: number;
  max: number;
  seed: number;
  /** Teinte du cadeau au lieu du feu. */
  own: boolean;
}
export interface GiftScene {
  phase(p: GiftPhase): void;
  /** Saute juste avant la révélation. */
  skip(): void;
  stop(): void;
}

export function startGiftScene(root: HTMLElement, colors: readonly [string, string], still: boolean): GiftScene {
  const $ = (c: string) => root.querySelector<HTMLElement>(`.${c}`);
  const stage = $("gift-stage");
  const world = $("g-world");
  const env = $("g-env");
  const card = $("g-card");
  const flap = $("g-flap");
  const seal = $("g-seal");
  const lamp = $("g-light");
  const pool = $("g-pool");
  const shade = $("g-shadow");
  const cr1 = $("g-cr1");
  const cr2 = $("g-cr2");
  const whole = $("g-wax");
  const shards = [...root.querySelectorAll<HTMLElement>(".g-shard")];
  const cv = $("gift-dust") as HTMLCanvasElement | null;
  const ctx = cv?.getContext("2d") ?? null;
  if (!stage || !world || !env || !card || !flap || !seal || !lamp || !pool || !shade || !cr1 || !cr2 || !whole) return { phase: () => undefined, skip: () => undefined, stop: () => undefined };

  let phase: GiftPhase = "closed";
  let t0 = performance.now();
  let last = t0;
  let raf = 0;
  let tx = 0;
  let ty = 0;
  let mx = 0;
  let my = 0;
  let snapped = false;
  const embers: Ember[] = [];
  const own = rgb(colors[1]);
  const ownDeep = rgb(colors[0]);

  const resize = () => {
    if (!cv) return;
    const k = Math.min(1.5, window.devicePixelRatio || 1);
    cv.width = Math.round(cv.clientWidth * k);
    cv.height = Math.round(cv.clientHeight * k);
    ctx?.setTransform(k, 0, 0, k, 0, 0);
  };
  const move = (e: PointerEvent) => {
    tx = clamp((e.clientX / window.innerWidth) * 2 - 1, -1, 1);
    ty = clamp((e.clientY / window.innerHeight) * 2 - 1, -1, 1);
  };

  /** Place tous les éléments de la scène à l'instant `t` (secondes depuis « Ouvrir » ; 0 : lettre fermée). */
  const place = (t: number, now: number) => {
    const W = stage.clientWidth;
    const H = stage.clientHeight;
    const idle = still ? 0 : now / 1000;
    const calm = 1 - seg(t, 0, 0.5); // la lettre fermée respire à peine ; elle se fige dès qu'on l'ouvre
    // la lettre
    const push = 1 + 0.13 * inOut(seg(t, 0, SNAP_AT)) - 0.13 * out(seg(t, SNAP_AT + 0.05, 2.5));
    const shiver = jolt(t, 0.45) * 0.7 + jolt(t, 0.85) * 1 + jolt(t, SNAP_AT, 30, 7) * 1.7;
    const lean = 1 - 0.75 * seg(t, 3.4, 4.1);
    const rx = 7 * calm - my * 7 * lean + Math.sin(idle * 0.7) * 1.4 * calm;
    const ry = mx * 10 * lean + Math.sin(idle * 0.52 + 1) * 2 * calm;
    world.style.transform = `translateY(${H * (0.2 * soft(seg(t, SNAP_AT + 0.1, 2.5)) + 0.42 * soft(seg(t, 2.45, 3.45)) - 0.62 * soft(seg(t, 3.4, 4.1))) + Math.sin(idle * 0.9) * 4 * calm}px) scale(${push}) rotateX(${rx}deg) rotateY(${ry}deg) rotate(${shiver + -1.6 * calm}deg)`;
    const drop = seg(t, 3.3, 4.1);
    env.style.transform = `translate3d(0, ${H * 3.2 * drop ** 2.2}px, ${-160 * drop}px) rotateX(${16 * drop}deg) rotate(${5 * drop ** 2}deg)`;
    env.style.visibility = drop >= 1 ? "hidden" : "visible";
    shade.style.opacity = String(0.75 * (1 - drop));
    // le sceau : deux fissures, puis il casse
    const heat = 0.35 * seg(t, 0.45, 0.6) + 0.65 * seg(t, 0.85, SNAP_AT) ** 2;
    cr1.style.opacity = String(seg(t, 0.44, 0.5));
    cr2.style.opacity = String(seg(t, 0.84, 0.9));
    seal.style.setProperty("--heat", String(heat));
    const broken = t - SNAP_AT;
    whole.style.visibility = cr1.style.visibility = cr2.style.visibility = broken > 0 ? "hidden" : "visible";
    shards.forEach((s, i) => {
      s.style.visibility = broken > 0 && broken < 1.5 ? "visible" : "hidden";
      if (broken <= 0 || broken >= 1.5) return;
      const [vx, vy, vz, w] = SHARDS[i % SHARDS.length]!;
      s.style.transform = `translate3d(${vx * W * broken}px, ${(vy * broken + 1.75 * broken * broken) * W}px, ${vz * 130 * broken}px) rotate3d(${vy}, ${-vx}, .6, ${w * broken}deg)`;
    });
    // le rabat, la lumière de l'intérieur
    const fo = seg(t, 1.6, 2.45);
    const angle = 180 * inOut(fo) + 10 * Math.abs(jolt(t, 2.3, 11, 5)); // il rebondit une fois en arrière
    flap.style.transform = `translateZ(${angle < 95 ? 7 : -5}px) rotateX(${angle}deg)`;
    flap.style.setProperty("--dark", String(angle < 90 ? 0.45 * Math.sin((angle * Math.PI) / 180) : 0.42 * Math.max(0, Math.cos(((angle - 90) * Math.PI) / 180)) ** 2));
    const glow = seg(t, 1.65, 2.5) * (1 - seg(t, 3.35, 3.9)) * (still ? 1 : 0.93 + 0.07 * Math.sin(idle * 11) * Math.sin(idle * 7.3));
    lamp.style.opacity = String(glow);
    pool.style.opacity = String(0.5 + 0.1 * Math.sin(idle * 1.3) * (still ? 0 : 1) + 0.35 * glow + 0.5 * seg(t, REVEAL_AT - 0.12, REVEAL_AT + 0.1) * (1 - 0.65 * seg(t, REVEAL_AT + 0.1, REVEAL_AT + 1.6)) - 0.3 * seg(t, 3.7, 4.05) * (1 - seg(t, REVEAL_AT - 0.12, REVEAL_AT)));
    // la carte : elle monte, avance, prend son élan et se retourne une seule fois
    const up = inOut(seg(t, 2.4, 3.5));
    const front = soft(seg(t, 3.42, 4.1));
    const turn = t < 4.02 ? -16 * soft(seg(t, 3.65, 4.02)) : -16 + 196 * out(seg(t, 4.02, 4.95), 4) + 7 * jolt(t, 4.5, 8, 3.2);
    const free = seg(t, 4.6, 5.2);
    const cy = H * (0.03 - 1.02 * up + 0.99 * front) - H * 0.03 * Math.sin(Math.PI * seg(t, 4, 5)) + Math.sin(idle * 1.1) * 3 * free;
    card.style.visibility = t > 1.5 ? "visible" : "hidden";
    card.style.transform = `translate3d(0, ${cy}px, ${mix(3, 70, seg(t, 3.42, 3.7)) + 70 * Math.sin(Math.PI * seg(t, 4, 4.9))}px) scale(${mix(0.93, 0.95, front)}) rotate(${(1 - front) * up * 1.3}deg) rotateX(${free * my * -5}deg) rotateY(${turn + free * mx * 7}deg)`;
    // reflet de la dorure et du vernis : il suit l'angle de la carte
    card.style.setProperty("--shine", String(50 + turn * 2.1 + mx * 45 + up * 60));
    card.style.setProperty("--gloss", String(clamp(1 - Math.abs(turn - 150) / 60) * 0.75 + free * 0.22));
    card.style.setProperty("--sweep", String(120 - seg(t, 4.12, 4.95) * 140 - mx * 30 * free));
  };

  const ember = (x: number, y: number, a: number, v: number, s: number, life: number) => {
    if (embers.length < 160) embers.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, s, life, max: life, seed: Math.random() * 9, own: Math.random() < 0.3 });
  };
  /** Une braise : petit trait incandescent, qui s'étire avec la vitesse et rougit en refroidissant. */
  const spark = (x: number, y: number, dx: number, dy: number, s: number, heat: number, alpha: number, tint: boolean) => {
    if (!ctx || alpha <= 0.01) return;
    const hot = tint ? own : ([255, 196, 110] as const);
    const cold = tint ? ownDeep : ([196, 52, 14] as const);
    const c = [0, 1, 2].map((i) => Math.round(mix(cold[i]!, hot[i]!, heat)));
    ctx.strokeStyle = `rgba(${c.join(",")},${alpha.toFixed(3)})`;
    ctx.lineWidth = s;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x - dx, y - dy - 0.01);
    ctx.stroke();
  };
  const paint = (t: number, dt: number, now: number) => {
    if (!ctx || !cv) return;
    const r = stage.getBoundingClientRect();
    const o = cv.getBoundingClientRect();
    const W = stage.clientWidth;
    const cx = r.left - o.left + r.width / 2;
    const cy = r.top - o.top + r.height / 2;
    const s = now / 1000;
    // naissance des braises
    if (t > 0.45 && t < SNAP_AT && Math.random() < dt * (t > 0.85 ? 26 : 10)) ember(cx + rnd(-0.08, 0.08) * W, cy + rnd(0.05, 0.17) * W, rnd(-2.6, -0.5), rnd(20, 70), rnd(0.8, 1.8), rnd(0.5, 1.1));
    if (!snapped && t >= SNAP_AT) {
      snapped = true;
      if (t < SNAP_AT + 0.3) for (let i = 0; i < 46; i++) ember(cx, cy + 0.12 * W, rnd(0, 6.3), rnd(60, 420), rnd(0.8, 2.2), rnd(0.4, 1.2));
    }
    if (t > 1.8 && t < 3.6) for (let n = dt * 46 * seg(t, 1.8, 2.4); n > Math.random(); n--) ember(cx + rnd(-0.4, 0.4) * W, cy + rnd(-0.12, 0.05) * W, rnd(-1.9, -1.2), rnd(40, 170), rnd(0.7, 2), rnd(0.8, 2));
    if (t > REVEAL_AT + 1.6 && Math.random() < dt * 7) ember(cx + rnd(-0.75, 0.75) * W, cy + rnd(0.1, 0.5) * W, rnd(-1.8, -1.3), rnd(14, 46), rnd(0.7, 1.6), rnd(2, 4));
    ctx.clearRect(0, 0, cv.width, cv.height);
    ctx.globalCompositeOperation = "lighter";
    ctx.lineCap = "round";
    for (let i = embers.length - 1; i >= 0; i--) {
      const p = embers[i]!;
      p.life -= dt;
      if (p.life <= 0) {
        embers.splice(i, 1);
        continue;
      }
      // l'air chaud porte et fait serpenter
      const drag = Math.exp(-2.1 * dt);
      p.vx = p.vx * drag + Math.sin(s * 2.3 + p.seed + p.y * 0.013) * 46 * dt;
      p.vy = p.vy * drag - 34 * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      const k = p.life / p.max;
      spark(p.x, p.y, p.vx * 0.022, p.vy * 0.022, p.s, k, Math.min(1, k * 2.2) * (0.7 + 0.3 * Math.sin(s * 17 + p.seed * 5)), p.own);
    }
  };

  const time = (now: number) => (phase === "closed" ? 0 : phase === "shown" && still ? 99 : (now - t0) / 1000);
  const frame = (now: number) => {
    raf = requestAnimationFrame(frame);
    const dt = Math.min(0.05, Math.max(0, (now - last) / 1000));
    last = now;
    const k = 1 - Math.exp(-dt * 6);
    mx += (tx - mx) * k;
    my += (ty - my) * k;
    const t = time(now);
    place(t, now);
    paint(t, dt, now);
  };
  resize();
  window.addEventListener("resize", resize);
  if (still) place(0, 0);
  else {
    window.addEventListener("pointermove", move);
    raf = requestAnimationFrame(frame);
  }
  return {
    phase(p) {
      if (p === phase) return;
      if (p === "opening") {
        t0 = performance.now();
        snapped = false;
      } else if (p === "shown" && phase === "closed") t0 = performance.now() - OPEN_S * 1000;
      phase = p;
      if (still) place(p === "shown" ? 99 : 0, 0);
    },
    skip() {
      t0 = Math.min(t0, performance.now() - SKIP_TO * 1000);
      snapped = true;
      embers.length = 0;
    },
    stop() {
      cancelAnimationFrame(raf);
      window.removeEventListener("resize", resize);
      window.removeEventListener("pointermove", move);
    },
  };
}
