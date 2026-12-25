import { test } from "node:test";
import assert from "node:assert/strict";
import { decodeTasklist, hasNoLog, logSaysStopped, OfficialGameWatch, type GameLog, type WatchTarget } from "../src/main/launch/gameWatch";

const DIR = "C:\\Users\\Élodie\\AppData\\Roaming\\.wecraft\\instances\\Créa";
const MIN = 60_000;

/** Faux PC : heure, journal du jeu et processus Java réglables. */
function pc() {
  const p = { now: 1e9, log: null as GameLog | null, java: [] as number[] | null, ev: [] as string[] };
  const make = () =>
    new OfficialGameWatch<WatchTarget>({
      gameLog: async () => p.log,
      javaPids: async () => {
        if (!p.java) throw new Error("spawn EPERM");
        return p.java;
      },
      alive: (pid) => !!p.java?.includes(pid),
      onStart: () => p.ev.push("start"),
      onExit: () => p.ev.push("exit"),
      onGiveUp: () => p.ev.push("abandon"),
      now: () => p.now,
      timers: { set: () => 1, clear: () => undefined },
    });
  const step = async (w: OfficialGameWatch<WatchTarget>, ms = 20_000, n = 1) => {
    for (let i = 0; i < n; i++) {
      p.now += ms;
      await w.poll();
    }
  };
  return { p, make, step };
}

test("tasklist et journal : formats reconnus", () => {
  assert.deepEqual(decodeTasklist('"javaw.exe","4242","Console","1","2 100 000 Ko"\r\n"java.exe","7","Services","0","1 Ko"\r\n"javaws.exe","9","x"\r\n'), [4242, 7]);
  assert.deepEqual(decodeTasklist("INFO: No tasks are running which match the specified criteria.\r\n"), []);
  assert.ok(logSaysStopped("[21:00:00] [Render thread/INFO]: Stopping!\r\n"));
  assert.ok(logSaysStopped("[21:00:00] [Render thread/INFO] [minecraft/Minecraft]: Stopping!\n[21:00:01] [Thread-1/INFO]: fin"));
  assert.ok(!logSaysStopped("[21:00:00] [Server thread/INFO]: Stopping server\n"));
  assert.ok(!logSaysStopped("[21:00:00] [Render thread/INFO]: [CHAT] <Bob> Stopping!\n"));
  assert.deepEqual(["1.6.4", "1.7.10", "1.21.1", "26.1", undefined].map(hasNoLog), [true, false, false, false, false]);
});

test("partie : repérée par son journal, suivie par son processus même si le journal est muet", async () => {
  const { p, make, step } = pc();
  p.java = [5]; // un autre Java tournait déjà
  p.log = { mtimeMs: p.now - 1000, stopped: false }; // journal d'une partie précédente
  const w = make();
  w.watch({ gameDir: DIR, mc: "1.21.1" });
  await step(w, 20_000, 3);
  assert.deepEqual(p.ev, [], "ancien journal ignoré");
  await step(w, 40 * MIN); // le joueur clique tard sur Jouer
  p.java = [5, 77];
  p.log = { mtimeMs: p.now, stopped: false };
  await step(w);
  assert.deepEqual(p.ev, ["start"]);
  await step(w, 30 * MIN, 3); // solo sans rien dans le journal
  assert.deepEqual(p.ev, ["start"]);
  p.java = [5]; // jeu fermé ou planté
  await step(w);
  assert.deepEqual(p.ev, ["start"], "un passage de marge");
  await step(w);
  assert.deepEqual(p.ev, ["start", "exit"]);
});

test("tout est bloqué sauf la lecture du journal : début et fin quand même repérés", async () => {
  const { p, make, step } = pc();
  p.java = null;
  const w = make();
  w.watch({ gameDir: DIR, mc: "1.20.1" });
  await step(w);
  p.log = { mtimeMs: p.now + 1, stopped: false };
  await step(w);
  assert.deepEqual(p.ev, ["start"]);
  await step(w, 5 * MIN, 3);
  assert.deepEqual(p.ev, ["start"]);
  p.log = { mtimeMs: p.now, stopped: true };
  await step(w, 20_000, 2);
  assert.deepEqual(p.ev, ["start", "exit"]);
  // jeu tué sans « Stopping! » : fini après 20 minutes de silence
  w.watch({ gameDir: DIR, mc: "1.20.1" });
  p.log = { mtimeMs: p.now + 1, stopped: false };
  await step(w);
  await step(w, 11 * MIN, 3);
  assert.deepEqual(p.ev, ["start", "exit", "start", "exit"]);
});

test("version sans journal (avant la 1.7) : le nouveau processus Java suffit", async () => {
  const { p, make, step } = pc();
  p.java = [5];
  const w = make();
  w.watch({ gameDir: DIR, mc: "1.6.4" });
  await step(w);
  assert.deepEqual(p.ev, []);
  p.java = [5, 8];
  await step(w);
  p.java = [5];
  await step(w, 20_000, 2);
  assert.deepEqual(p.ev, ["start", "exit"]);
});

test("ReLaunch rouvert pendant la partie : reprise ; partie finie ou jamais lancée : abandon", async () => {
  const { p, make, step } = pc();
  p.java = [77];
  p.log = { mtimeMs: p.now - 10 * MIN, stopped: false };
  let w = make();
  w.watch({ gameDir: DIR, mc: "1.21.1" }, { resume: true });
  await step(w);
  assert.deepEqual(p.ev, ["start"]);
  p.ev.length = 0;
  p.log = { mtimeMs: p.now, stopped: true };
  w = make();
  w.watch({ gameDir: DIR, mc: "1.21.1" }, { resume: true });
  await step(w, 90_000, 2);
  assert.deepEqual(p.ev, ["abandon"]);
  p.ev.length = 0;
  p.log = null;
  w = make();
  w.watch({ gameDir: DIR, mc: "1.21.1" });
  await step(w, 181 * MIN);
  assert.deepEqual(p.ev, ["abandon"]);
});
