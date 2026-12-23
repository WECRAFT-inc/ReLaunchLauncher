// Son des skins : lecteur (règles dans soundRules.ts). Il utilise Web Audio, pas <audio> :
// - il n'apparaît pas dans les commandes multimédias de Windows (sinon ReLaunch détecterait sa propre musique) ;
// - la CSP garde « media-src 'none' » : le fichier arrive par le processus principal, jamais par une adresse.

const FADE = 0.9;

type Load = (kind: "music" | "play", track: number) => Promise<Uint8Array<ArrayBuffer> | null>;

export class SkinPlayer {
  private ctx: AudioContext | null = null;
  private gain: GainNode | null = null;
  private track: number;
  private wanted = false;
  private level = 0;
  private fx = 0;
  private closed = false;
  private idle: ReturnType<typeof setTimeout> | null = null;

  /** `volumes` : un par morceau, dans l'ordre. Le premier joué est tiré au sort, puis ils s'enchaînent. */
  constructor(
    private readonly load: Load,
    private readonly volumes: readonly number[],
  ) {
    this.track = Math.floor(Math.random() * volumes.length);
  }

  private context(): AudioContext {
    // 32 kHz suffit pour ces sons et limite la mémoire du morceau décodé
    return (this.ctx ??= new AudioContext({ sampleRate: 32000, latencyHint: "playback" }));
  }

  private async decode(kind: "music" | "play", track: number): Promise<AudioBuffer | null> {
    const b = await this.load(kind, track);
    if (!b || this.closed) return null;
    return this.context().decodeAudioData(b.slice().buffer);
  }

  /** Musique voulue ou non, à ce niveau : fondu dans les deux sens, reprise là où elle s'était arrêtée. */
  setMusic(wanted: boolean, level: number): void {
    if (this.closed || !this.volumes.length) return;
    this.wanted = wanted && level > 0;
    this.level = level;
    if (this.gain) return this.fade();
    if (!this.wanted) return;
    const ctx = this.context();
    this.gain = ctx.createGain();
    this.gain.gain.value = 0;
    this.gain.connect(ctx.destination);
    this.fade();
    void this.next(0);
  }

  /** Joue le morceau courant, puis le suivant à sa fin (un seul décodé à la fois). `failed` : échecs de suite. */
  private async next(failed: number): Promise<void> {
    if (failed >= this.volumes.length) return; // aucun morceau lisible : le skin reste muet
    const track = this.track;
    this.track = (track + 1) % this.volumes.length;
    const buffer = await this.decode("music", track).catch(() => null);
    if (this.closed || !this.gain) return;
    if (!buffer) return this.next(failed + 1);
    const ctx = this.context();
    const src = ctx.createBufferSource();
    const own = ctx.createGain();
    src.buffer = buffer;
    src.loop = this.volumes.length === 1;
    own.gain.value = this.volumes[track]!;
    src.connect(own).connect(this.gain);
    src.onended = () => {
      own.disconnect();
      if (!this.closed) void this.next(0);
    };
    src.start();
  }

  private fade(): void {
    const ctx = this.ctx;
    const g = this.gain?.gain;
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
      const buffer = await this.decode("play", 0);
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
