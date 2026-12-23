// Son des skins : lecteur (règles dans soundRules.ts). Il utilise Web Audio, pas <audio> :
// - il n'apparaît pas dans les commandes multimédias de Windows (sinon ReLaunch détecterait sa propre musique) ;
// - la CSP garde « media-src 'none' » : le fichier arrive par le processus principal, jamais par une adresse.

const FADE = 0.9;

type Load = (kind: "music" | "play") => Promise<Uint8Array<ArrayBuffer> | null>;

export class SkinPlayer {
  private ctx: AudioContext | null = null;
  private music: { src: AudioBufferSourceNode; gain: GainNode } | null = null;
  private loading = false;
  private wanted = false;
  private level = 0;
  private fx = 0;
  private closed = false;
  private idle: ReturnType<typeof setTimeout> | null = null;

  constructor(private readonly load: Load) {}

  private context(): AudioContext {
    // 32 kHz suffit pour ces sons et limite la mémoire du morceau décodé
    return (this.ctx ??= new AudioContext({ sampleRate: 32000, latencyHint: "playback" }));
  }

  private async decode(kind: "music" | "play"): Promise<AudioBuffer | null> {
    const b = await this.load(kind);
    if (!b || this.closed) return null;
    return this.context().decodeAudioData(b.slice().buffer);
  }

  /** Musique voulue ou non, à ce niveau : fondu dans les deux sens, reprise là où elle s'était arrêtée. */
  setMusic(wanted: boolean, level: number): void {
    this.wanted = wanted && level > 0;
    this.level = level;
    if (this.closed) return;
    if (!this.music) {
      if (this.wanted) void this.start();
      return;
    }
    this.fade();
  }

  private async start(): Promise<void> {
    if (this.loading) return;
    this.loading = true;
    try {
      const buffer = await this.decode("music");
      if (!buffer || this.closed) return;
      const ctx = this.context();
      const src = ctx.createBufferSource();
      const gain = ctx.createGain();
      src.buffer = buffer;
      src.loop = true;
      gain.gain.value = 0;
      src.connect(gain).connect(ctx.destination);
      src.start();
      this.music = { src, gain };
      this.fade();
    } catch {
      // son illisible : le skin reste muet
    } finally {
      this.loading = false;
    }
  }

  private fade(): void {
    const ctx = this.ctx;
    const g = this.music?.gain.gain;
    if (!ctx || !g) return;
    if (this.wanted) void ctx.resume();
    const now = ctx.currentTime;
    g.cancelScheduledValues(now);
    g.setValueAtTime(g.value, now);
    g.linearRampToValueAtTime(this.wanted ? this.level : 0, now + FADE);
    this.rest();
  }

  /** Rien à jouer : moteur audio mis en pause une fois le fondu fini. */
  private rest(): void {
    if (this.idle !== null) clearTimeout(this.idle);
    this.idle = setTimeout(() => {
      this.idle = null;
      if (!this.wanted && !this.fx && this.ctx) void this.ctx.suspend();
    }, FADE * 1000 + 200);
  }

  async play(level: number): Promise<void> {
    if (this.closed || level <= 0) return;
    this.fx++;
    const done = () => {
      this.fx--;
      if (!this.closed) this.rest();
    };
    try {
      const buffer = await this.decode("play");
      if (!buffer || this.closed) return done();
      const ctx = this.context();
      await ctx.resume();
      const src = ctx.createBufferSource();
      const gain = ctx.createGain();
      src.buffer = buffer;
      gain.gain.value = level;
      src.connect(gain).connect(ctx.destination);
      src.onended = done;
      src.start();
    } catch {
      done();
    }
  }

  /** Changement de skin ou son coupé : fondu court, puis tout est libéré. */
  close(): void {
    if (this.closed) return;
    this.wanted = false;
    this.fade();
    this.closed = true;
    if (this.idle !== null) clearTimeout(this.idle);
    const ctx = this.ctx;
    if (ctx) setTimeout(() => void ctx.close(), FADE * 1000 + 100);
  }
}
