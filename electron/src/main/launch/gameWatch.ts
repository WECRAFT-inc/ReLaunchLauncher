/**
 * Partie lancée par le launcher officiel de Minecraft : ReLaunch ne démarre pas le jeu lui-même, il ne sait donc
 * pas quand la partie commence ni quand elle finit. Sert aux statistiques de jeu, à la série de jours, aux grades
 * et à la présence « en jeu ».
 *
 * Sans PowerShell (souvent bloqué par les antivirus) :
 * - début : le jeu écrit son journal (logs/latest.log dans le dossier de l'instance) dès l'ouverture ;
 * - suite : numéro du processus Java apparu depuis la préparation (tasklist.exe ; /proc sous Linux), dont on vérifie
 *   seulement qu'il existe encore. tasklist bloqué ou processus incertain : le journal suffit ;
 * - fin : processus disparu, « Stopping! » dans le journal, ou journal muet depuis 20 minutes sans processus connu.
 * Lecture seule : rien n'est lancé d'autre ni modifié.
 */

export interface GameLog {
  /** Dernière écriture (ms). */
  mtimeMs: number;
  /** Le jeu a été quitté normalement. */
  stopped: boolean;
}

export interface WatchTarget {
  gameDir: string;
  /** Version de Minecraft : avant la 1.7, le jeu n'écrit pas logs/latest.log. */
  mc?: string;
}

export interface GameWatchDeps<T extends WatchTarget> {
  /** Journal du jeu dans ce dossier (null : pas de journal). */
  gameLog: (gameDir: string) => Promise<GameLog | null>;
  /** Numéros des processus Java en cours (null : lecture impossible). */
  javaPids: () => Promise<number[] | null>;
  /** Le processus existe-t-il encore ? (par défaut : signal 0, sans effet sur le processus) */
  alive?: (pid: number) => boolean;
  onStart: (t: T) => void;
  onExit: (t: T) => void;
  /** Partie attendue mais jamais venue. */
  onGiveUp?: (t: T) => void;
  now?: () => number;
  log?: (line: string) => void;
  /** Délai pour cliquer sur « Jouer » dans le launcher officiel. */
  waitMs?: number;
  pollMs?: number;
  /** Tests : pas de minuterie. */
  timers?: { set: (f: () => void, ms: number) => unknown; clear: (h: unknown) => void };
}

/** Journal muet depuis ce temps, sans processus connu : partie considérée comme fermée. */
const LOG_DEAD_MS = 20 * 60 * 1000;
/** Reprise après un redémarrage de ReLaunch : journal écrit il y a moins longtemps = partie peut-être encore là. */
const RESUME_WAIT_MS = 2 * 60 * 1000;

/** Le jeu écrit cette ligne quand on le quitte (pas « Stopping server », qui ne ferme qu'un monde solo, ni le tchat). */
export function logSaysStopped(tail: string): boolean {
  return /^(?:\[[^\r\n]*\])+:? Stopping!\s*$/m.test(tail);
}

/** Sortie de « tasklist /FO CSV /NH » : numéros des processus java.exe et javaw.exe. */
export function decodeTasklist(stdout: string): number[] {
  return [...stdout.matchAll(/^"javaw?\.exe","(\d{1,10})"/gim)].map((m) => Number(m[1]));
}

/** Version sans logs/latest.log (avant la 1.7). */
export function hasNoLog(mc: string | undefined): boolean {
  const m = /^1\.(\d+)/.exec(mc ?? "");
  return !!m && Number(m[1]) < 7;
}

/** Signal 0 : ne fait rien au processus, échoue seulement s'il n'existe plus (EPERM = il existe). */
export function pidAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (e) {
    return (e as { code?: string }).code === "EPERM";
  }
}

/** Clé d'un dossier de jeu : Windows ignore la casse et le sens des barres ; ailleurs « Pack » et « pack » sont deux dossiers. */
export const dirKey = (s: string, platform: NodeJS.Platform = process.platform): string =>
  platform === "win32" ? s.replace(/\//g, "\\").replace(/\\+$/, "").toLowerCase() : s.replace(/(?<=.)\/+$/, "");

interface Waiting<T> {
  t: T;
  since: number;
  until: number;
  /** Processus Java déjà là à la préparation (null : inconnus). */
  before: Promise<number[] | null>;
  resume: boolean;
}
interface Running<T> {
  t: T;
  /** null : suivie par le journal du jeu. */
  pid: number | null;
  missed: number;
}

export class OfficialGameWatch<T extends WatchTarget> {
  private readonly waiting = new Map<string, Waiting<T>>();
  private readonly running = new Map<string, Running<T>>();
  private timer: unknown = null;
  private busy = false;

  constructor(private readonly d: GameWatchDeps<T>) {}

  private now(): number {
    return this.d.now ? this.d.now() : Date.now();
  }
  private pids(): Promise<number[] | null> {
    return this.d.javaPids().catch((e: unknown) => {
      this.d.log?.(`Processus Java illisibles (${e instanceof Error ? e.message : String(e)}) : partie suivie par le journal du jeu.`);
      return null;
    });
  }
  private gameLog(dir: string): Promise<GameLog | null> {
    return this.d.gameLog(dir).catch(() => null);
  }

  /** Le profil vient d'être préparé : on attend que le joueur clique sur « Jouer ». `resume` : ReLaunch a redémarré pendant la partie. */
  watch(t: T, o: { resume?: boolean } = {}): void {
    const k = dirKey(t.gameDir);
    if (this.running.has(k)) return;
    const at = this.now();
    const resume = !!o.resume;
    this.waiting.set(k, { t, since: resume ? at - LOG_DEAD_MS : at, until: at + (resume ? RESUME_WAIT_MS : (this.d.waitMs ?? 3 * 60 * 60 * 1000)), before: resume ? Promise.resolve(null) : this.pids(), resume });
    this.schedule(2000);
  }

  private schedule(ms: number): void {
    if (this.timer !== null) return;
    const set = this.d.timers?.set ?? ((f: () => void, n: number) => setTimeout(f, n).unref());
    this.timer = set(() => {
      this.timer = null;
      void this.poll();
    }, ms);
  }

  /** La partie est-elle finie ? */
  private async over(r: Running<T>): Promise<boolean> {
    const log = await this.gameLog(r.t.gameDir);
    if (log?.stopped) return true;
    if (r.pid !== null) return !(this.d.alive ?? pidAlive)(r.pid);
    const java = await this.pids();
    if (java && !java.length) return true; // plus aucun Java : jeu planté ou tué
    return !log || this.now() - log.mtimeMs > LOG_DEAD_MS;
  }

  /** Une partie a-t-elle commencé pour cette attente ? undefined : non ; sinon son processus (null : inconnu). */
  private async started(w: Waiting<T>): Promise<number | null | undefined> {
    const old = hasNoLog(w.t.mc);
    const log = old ? null : await this.gameLog(w.t.gameDir);
    if (!old && (!log || log.stopped || log.mtimeMs <= w.since)) return undefined;
    const [before, java] = await Promise.all([w.before, this.pids()]);
    if (w.resume) return java && !java.length ? undefined : java?.length === 1 ? java[0]! : null;
    const fresh = before && java ? java.filter((p) => !before.includes(p)) : [];
    if (old) return fresh[0]; // pas de journal : le premier Java apparu depuis
    if (java && !java.length) return undefined; // journal écrit, mais jeu déjà refermé
    return fresh.length === 1 ? fresh[0]! : null;
  }

  /** Un passage : partie démarrée, toujours là, ou fermée. */
  async poll(): Promise<void> {
    if (this.busy || (!this.waiting.size && !this.running.size)) return;
    this.busy = true;
    try {
      for (const [k, r] of [...this.running]) {
        if (!(await this.over(r))) r.missed = 0;
        else if (++r.missed >= 2) {
          this.running.delete(k);
          this.d.log?.(`Partie fermée (launcher officiel) : ${r.t.gameDir}`);
          this.d.onExit(r.t);
        }
      }
      for (const [k, w] of [...this.waiting]) {
        const pid = await this.started(w);
        if (this.waiting.get(k) !== w) continue; // relancée entre-temps
        if (pid !== undefined) {
          this.waiting.delete(k);
          this.running.set(k, { t: w.t, pid, missed: 0 });
          this.d.log?.(`Partie détectée (launcher officiel, ${pid === null ? "journal du jeu" : `processus ${pid}`}) : ${w.t.gameDir}`);
          this.d.onStart(w.t);
        } else if (this.now() > w.until) {
          this.waiting.delete(k);
          this.d.log?.(`Aucune partie détectée après le lancement par le launcher officiel : ${w.t.gameDir}`);
          this.d.onGiveUp?.(w.t);
        }
      }
    } finally {
      this.busy = false;
      if (this.waiting.size || this.running.size) this.schedule(this.d.pollMs ?? 20_000);
    }
  }
}
