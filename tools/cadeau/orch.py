# Sons des cadeaux ReLaunch : partition jouée avec les enregistrements de VSCO 2 Community Edition (CC0 1.0).
#   python3 orch.py <dossier VSCO-2-CE> <dossier de sortie>       (numpy, scipy et ffmpeg)
import glob, os, re, subprocess, sys
import numpy as np
from scipy.io import wavfile
from scipy.signal import resample_poly, butter, sosfilt, fftconvolve
SR = 48000
ROOT, OUT = sys.argv[1], sys.argv[2]
rng = np.random.default_rng(7)
NOTE = {"C": 0, "D": 2, "E": 4, "F": 5, "G": 7, "A": 9, "B": 11}
def midi(s):
    m = re.fullmatch(r"([A-G])(#|b)?(-?\d)", s)
    return 12 * (int(m[3]) + 1) + NOTE[m[1]] + (1 if m[2] == "#" else -1 if m[2] == "b" else 0)
_cache = {}
def load(p):
    if p not in _cache:
        sr, x = wavfile.read(os.path.join(ROOT, p))
        x = x.astype(np.float64) / (np.iinfo(x.dtype).max if x.dtype.kind == "i" else 1)
        if x.ndim == 1: x = np.stack([x, x], 1)
        if sr != SR: x = resample_poly(x, SR, sr, axis=0)
        # silence du début retiré, jusqu'à 5 ms avant l'attaque
        e = np.abs(x).max(1); i = int(np.argmax(e > e.max() * 0.02)); x = x[max(0, i - 240):, :2]
        _cache[p] = x / np.abs(x).max()
    return _cache[p]
def f0(x, guess):
    """Hauteur réelle (le nom des fichiers n'a pas la même octave partout)."""
    a = x[int(.15 * SR):int(.15 * SR) + 32768].mean(1); a = a * np.hanning(len(a))
    S = np.abs(np.fft.rfft(a, 1 << 18)); fr = np.fft.rfftfreq(1 << 18, 1 / SR)
    best = None
    for o in (-12, 0, 12, 24):
        f = 440 * 2 ** ((guess + o - 69) / 12)
        if f > 5000 or f < 25: continue
        sc = 0
        for h in range(1, 7):
            w = (fr > f * h * .975) & (fr < f * h * 1.025); sc += S[w].max() / h ** .3 if w.any() else 0
        for h in (.5, 1.5, 2.5):  # énergie entre les harmoniques : octave trop haute
            w = (fr > f * h * .975) & (fr < f * h * 1.025); sc -= S[w].max() * .9
        if best is None or sc > best[0]:
            w = (fr > f * .96) & (fr < f * 1.04); best = (sc, guess + o)
    return best[1]
class Inst:
    def __init__(s, pat):
        s.z = {}; found = []
        for p in sorted(glob.glob(os.path.join(ROOT, pat))):
            p = os.path.relpath(p, ROOT); m = re.search(r"_([A-G]#?\d)[_.]", os.path.basename(p))
            if m: found.append((midi(m[1]), f0(load(p), midi(m[1])), p))
        off = int(np.median([b - a for a, b, _ in found])) if found else 0  # même décalage pour tout l'instrument
        s.z = {a + off: p for a, _, p in found}
        if not s.z: raise SystemExit("rien : " + pat)
    def note(s, n):
        k = min(s.z, key=lambda z: abs(z - n)); x = load(s.z[k]); r = 2 ** ((n - k) / 12)
        t = np.arange(0, len(x) - 1, r); i = t.astype(int); fr = (t - i)[:, None]
        return x[i] * (1 - fr) + x[i + 1] * fr
class Mix:
    def __init__(s, sec): s.dry = np.zeros((int(sec * SR), 2)); s.wet = np.zeros_like(s.dry)
    def put(s, x, at, vol=1, pan=0, wet=.3, dur=None, atk=0, rel=.3, env=None, lo=None, hi=None, frm=0):
        x = x[int(frm * SR):]
        if dur: x = x[:int((dur + rel) * SR)]
        x = x.copy(); n = len(x)
        if atk: k = min(n, int(atk * SR)); x[:k] *= (np.sin(np.linspace(0, np.pi / 2, k)) ** 2)[:, None]
        if dur: k = min(n, int(rel * SR)); x[n - k:] *= (np.cos(np.linspace(0, np.pi / 2, k)) ** 2)[:, None]
        if env: tt = np.arange(n) / SR; x *= np.interp(tt, *zip(*env))[:, None]
        if hi: x = sosfilt(butter(2, hi, "low", fs=SR, output="sos"), x, axis=0)
        if lo: x = sosfilt(butter(2, lo, "high", fs=SR, output="sos"), x, axis=0)
        x = x * vol * np.array([min(1, 1 - pan), min(1, 1 + pan)])
        i = max(0, int(at * SR)); m = min(n, len(s.dry) - i)
        if m > 0: s.dry[i:i + m] += x[:m]; s.wet[i:i + m] += x[:m] * wet
    def out(s, name, peak, fade=.5, tail=True):
        x = s.dry + fftconvolve(s.wet, HALL, axes=0)[:len(s.dry)]
        x = sosfilt(butter(2, 32, "high", fs=SR, output="sos"), x, axis=0)
        k = int(fade * SR); x[-k:] *= (np.cos(np.linspace(0, np.pi / 2, k)) ** 2)[:, None]
        x = np.tanh(x / np.abs(x).max() * 1.15) / np.tanh(1.15) * peak
        wavfile.write(f"{OUT}/{name}.wav", SR, (x * 32767).astype(np.int16))
        subprocess.run(["ffmpeg", "-loglevel", "error", "-y", "-i", f"{OUT}/{name}.wav", "-c:a", "libopus", "-b:a", "96k", "-map_metadata", "-1", "-fflags", "+bitexact", f"{OUT}/{name}.ogg"], check=True)
def hall(sec=2.6):
    """Salle de concert : premières réflexions espacées, puis queue où l'aigu s'éteint plus vite que le grave."""
    n = int(sec * SR); t = np.arange(n) / SR; o = np.zeros((n, 2))
    for ch in (0, 1):
        w = rng.standard_normal(n)
        for a, b, rt in ((40, 250, 2.3), (250, 1200, 2.1), (1200, 4000, 1.5), (4000, 11000, .8)):
            o[:, ch] += sosfilt(butter(2, (a, b), "band", fs=SR, output="sos"), w) * 10 ** (-3 * t / rt)
        o[:, ch] *= np.clip(t / .045, 0, 1) ** 1.5
        for d in np.sort(rng.uniform(.011, .085, 11)): o[int(d * SR), ch] += rng.choice([-1, 1]) * 3.2 * np.exp(-d * 18)
    return o / np.sqrt((o ** 2).sum(0)) * .9
HALL = hall()
harp = Inst("Strings/Harp/*.wav"); vln = Inst("Strings/Violin Section/susVib/*_v2.wav"); vlnT = Inst("Strings/Violin Section/Trem/*_v1.wav")
vla = Inst("Strings/Viola Section/susvib/*_v2_1.wav"); vlaT = Inst("Strings/Viola Section/trem/*_v1_rr1.wav")
vc = Inst("Strings/Cello Section/susvib/*_v3_1.wav"); vcT = Inst("Strings/Cello Section/trem/*_v1_1.wav"); horn = Inst("Brass/F Horn/sus/*_v3_1.wav")
glock = Inst("Percussion/Glock/*.wav"); tb = Inst("Percussion/TB_hit_*.wav"); fl = Inst("Woodwinds/Flute/susvib/*.wav")
P = "Percussion/"; M = "VSCO 1 Percussion/varMetal/"; W = "VSCO 1 Percussion/varWood/"
def timp(k, v): return load(f"{P}Timpani/Timpani{k}_Hit_v{v}_rr1_Sum.wav")
def hz(x):
    a = x[int(.1 * SR):int(.1 * SR) + 48000].mean(1); a = a * np.hanning(len(a)); S = np.abs(np.fft.rfft(a, 1 << 18)); fr = np.fft.rfftfreq(1 << 18, 1 / SR); w = (fr > 55) & (fr < 260); return fr[w][S[w].argmax()]
TIMP = {k: 69 + 12 * np.log2(hz(timp(k, 3)) / 440) for k in range(1, 6)}
def timpn(n, v=4):
    k = min(TIMP, key=lambda q: abs(TIMP[q] - n)); v = v if os.path.exists(f"{ROOT}/{P}Timpani/Timpani{k}_Hit_v{v}_rr1_Sum.wav") else 3
    x = timp(k, v); r = 2 ** ((n - TIMP[k]) / 12); t = np.arange(0, len(x) - 1, r); i = t.astype(int); return x[i], k, r
def hp(m, at, n, v=.3, pan=0, wet=.45): m.put(harp.note(midi(n)), at + rng.uniform(-.008, .008), v * rng.uniform(.88, 1.08), pan, wet)
def chord(m, at, dur, ns, inst, v, atk, rel, pan, env=None, wet=.4):
    for i, n in enumerate(ns): m.put(inst.note(midi(n)), at + rng.uniform(0, .02), v, pan + (i - len(ns) / 2) * .06, wet, dur, atk, rel, env)

def arrive():
    # la harpe pose une question, les cordes ne répondent pas
    m = Mix(5)
    for at, n, v in ((0, "D3", .34), (.0, "A3", .22), (.38, "E4", .26), (.76, "F4", .3), (1.14, "A4", .24), (1.72, "E5", .27)): hp(m, at, n, v, -.15)
    chord(m, .1, 2.6, ("D3", "A3"), vlaT, .045, 1.1, 1.4, .2); chord(m, .9, 2, ("E5",), vlnT, .03, .9, 1.4, -.3)
    m.put(glock.note(midi("B5")), 2.12, .05, .3, .9)
    m.out("arrive", .42, 1.2)

SNAP, FLAP, RISE, TURN = 1.45, 1.6, 2.4, 4.2   # mêmes temps que giftScore.ts
def opening():
    m = Mix(5.2)
    # grave : un archet qui se pose, puis enfle
    sw = lambda a, b, d: [(0, a), (d * .75, b), (d, b * 1.05), (d + .4, 0)]
    chord(m, 0, 4.0, ("D2", "A2"), vc, .2, .7, .22, .25, sw(.35, 1, 4))
    chord(m, .2, 3.8, ("D3", "F3"), vlaT, .13, .8, .22, .1, sw(.25, 1.1, 3.8))
    chord(m, 1.45, 2.55, ("A4", "Bb4"), vlnT, .09, .5, .2, -.3, sw(.2, 1.2, 2.55))
    chord(m, 2.3, 1.7, ("E5",), vlnT, .09, .5, .2, -.35, sw(.2, 1.3, 1.7))
    # la cire craque deux fois, puis cède
    for at, f, v in ((.45, "wood_click_pp_1", .16), (.52, "wood_click_pp_3", .07), (.85, "wood_click_mp", .2), (.9, "wood_click_pp_2", .1), (SNAP, "wood_click_f", .34), (SNAP + .025, "claves_pp1", .12), (SNAP + .07, "wood_click_pp_2", .12), (SNAP + .16, "wood_click_pp_1", .07), (SNAP + .31, "wood_click_pp_3", .06)):
        m.put(load(f"{W}{f}.wav"), at, v, .05, .22, hi=5200)
    hp(m, 0, "D3", .2, -.1); hp(m, .45, "D2", .3, -.1); hp(m, .85, "A2", .26, -.1)
    x, *_ = timpn(midi("D2"), 3); m.put(x, SNAP, .3, 0, .4)
    m.put(load(M + "triangle/1/" + sorted(os.listdir(f"{ROOT}/{M}triangle/1"))[0]), SNAP + .02, .035, .4, .8)
    # le papier : grains d'un vrai shaker, très doux
    sh = load(f"{W}maraca_shake.wav")
    m.put(sh, FLAP, .07, -.1, .15, .55, .18, .3, lo=1800, hi=9000); m.put(sh, RISE, .05, .1, .15, 1.0, .4, .4, lo=2200, hi=8000, frm=.7)
    m.put(load(f"{M}various/windchimes_slowAsc1.wav"), FLAP + .15, .07, .35, .6, 2.1, .4, .5)
    # la carte monte : la harpe grimpe, les cors s'ouvrent, timbale et cymbale grondent
    for i, n in enumerate(("D3", "A3", "D4", "E4", "F4", "A4", "D5", "E5", "F5", "A5")): hp(m, 2.4 + i * .135 - i * i * .0022, n, .17 + i * .014, -.35 + i * .07)
    chord(m, 2.45, 1.5, ("A2", "E3"), horn, .17, .7, .18, -.2, [(0, .3), (1.5, 1.1), (1.7, 0)])
    roll = load(f"{P}Timpani/Rolls/" + [f for f in sorted(os.listdir(f"{ROOT}/{P}Timpani/Rolls")) if "v5" in f][0])
    m.put(roll, 2.5, .34, .1, .35, 1.42, .1, .16, [(0, .08), (.8, .3), (1.42, 1)])
    cr = load("Percussion/susCymb1-cresc-Median_v1.wav"); pk = int(np.argmax(np.convolve(np.abs(cr).max(1), np.ones(4800) / 4800, "same")))
    a = cr[max(0, pk - int(1.7 * SR)):pk + int(.05 * SR)]; m.put(a, 3.98 - len(a) / SR, .24, .15, .3, len(a) / SR - .05, .5, .1)
    m.out("open", .62, .7)

def end_chords(m, prog, v=1.0, horns=True):
    for at, dur, lo, mid, hi, h in prog:
        last = at == prog[-1][0]; rel = 1.6 if last else .18; e = [(0, 1), (.25, .82), (dur, .7 if last else .85), (dur + rel, 0)]
        chord(m, at, dur, lo, vc, .24 * v, .03, rel, .3, e); chord(m, at, dur, mid, vla, .18 * v, .04, rel, .12, e); chord(m, at, dur, hi, vln, .17 * v, .04, rel, -.3, e)
        if horns: chord(m, at, dur, h, horn, .24 * v, .03, rel, -.12, e)
def hits(m, at, n, v):
    x, *_ = timpn(midi(n), 4); m.put(x, at, .5 * v, .05, .4); m.put(load(f"{P}BDrumNewhit_v5_rr1_Sum.wav"), at, .42 * v, 0, .35)
def crash(m, at, v): m.put(load(P + "cymbal-crash1_mf_rr1.wav"), at, v, .2, .3)
def gliss(m, at, ns, step, v): [hp(m, at + i * step, n, v, -.4 + .8 * i / len(ns)) for i, n in enumerate(ns)]
DMAJ = ["D3", "F#3", "A3", "D4", "E4", "F#4", "A4", "B4", "D5", "E5", "F#5", "A5", "B5", "D6"]

def reveal():
    # la question trouve sa réponse : ré majeur
    m = Mix(5.2); hits(m, 0, "D2", .8); crash(m, 0, .2)
    end_chords(m, [(0, 1.05, ("G1", "D2"), ("B2", "D3"), ("G4", "B4"), ("G2", "D3")), (1.05, 2.0, ("D2", "A2"), ("F#3", "A3"), ("A4", "D5", "F#5"), ("D3", "F#3"))], .85)
    gliss(m, .02, DMAJ, .045, .15)
    for at, n in ((.0, "D5"), (.35, "E5"), (.7, "G5"), (1.05, "F#5"), (1.75, "A5")): hp(m, at, n, .24, .1); m.put(glock.note(midi(n) + 12), at, .07, .3, .7)
    m.put(tb.note(midi("D4")), 1.05, .2, -.2, .6); hits(m, 1.05, "D2", .45)
    m.put(load(f"{M}various/windchimes_random.wav"), 1.2, .05, .4, .7, 2.2, .3, .9)
    m.out("reveal", .72, 1.4)
def reveal_big():
    # grands cadeaux : si bémol, do, ré majeur, comme une fin de film
    m = Mix(7)
    end_chords(m, [(0, .95, ("Bb1", "F2"), ("Bb2", "D3", "F3"), ("Bb4", "D5"), ("Bb2", "F3")), (.95, .95, ("C2", "G2"), ("C3", "E3", "G3"), ("C5", "E5"), ("C3", "G3")), (1.9, 2.7, ("D2", "A2"), ("D3", "F#3", "A3"), ("A4", "D5", "F#5"), ("D3", "A3"))])
    hits(m, 0, "Bb1", .9); crash(m, 0, .2); hits(m, .95, "C2", .6); hits(m, 1.9, "D2", 1.05); crash(m, 1.9, .27)
    x, *_ = timpn(midi("C2"), 3)
    for i, d in enumerate((.36, .24, .12)): m.put(x, 1.9 - d, .16 + .05 * i, .05, .35)
    m.put(load(P + "gongHit_mf.wav"), 1.9, .16, -.2, .3, 3.2, 0, 1.4)
    gliss(m, .02, ["Bb2", "D3", "F3", "Bb3", "C4", "D4", "F4", "Bb4", "C5", "D5", "F5"], .05, .13); gliss(m, 1.92, DMAJ, .042, .17)
    for at, n in ((0, "D5"), (.47, "F5"), (.95, "E5"), (1.42, "G5"), (1.9, "F#5"), (2.6, "A5"), (3.1, "D6")): m.put(glock.note(midi(n) + 12 if midi(n) < 84 else midi(n)), at, .07, .3, .7); hp(m, at, n, .18, .15)
    for at, n in ((1.9, "D4"), (2.6, "A4"), (3.1, "D5")): m.put(tb.note(midi(n)), at, .17, -.25, .65)
    m.put(load(f"{M}various/windchimes_random.wav"), 2.3, .05, .4, .7, 2.6, .3, 1)
    m.out("reveal-big", .8, 1.8)
def reveal_eclats():
    # une pluie de cristal
    m = Mix(5); hits(m, 0, "D2", .5)
    end_chords(m, [(0, 2.7, ("D2", "A2"), ("F#3", "A3"), ("D5", "E5"), ())], .6, False)
    ns = ["D6", "B5", "A5", "F#5", "E5", "D5", "B4", "A4", "F#4", "E4", "D4"]; t = 0
    for i, n in enumerate(ns): hp(m, t, n, .2, .4 - .08 * i); t += .062 + .004 * i
    m.put(load("Miscellania Raw/Misc 2/glock_glisses/glock_fx_down_pentatonic_med_01.wav"), .05, .1, .25, .7, 2, 0, .5)
    for i, n in enumerate(("A5", "D6", "E6", "F#6", "A6")): m.put(glock.note(midi(n)), .95 + i * .19 + rng.uniform(-.02, .02), .1, -.4 + .2 * i, .8); hp(m, .95 + i * .19, ("A4", "D5", "E5", "F#5", "A5")[i], .2)
    m.put(load(f"{M}various/windchimes_fastAsc1.wav"), .1, .08, .35, .6, 2.6, .05, .8)
    m.out("reveal-eclats", .62, 1.3)
def equip():
    m = Mix(2.6)
    for at, n in ((0, "D4"), (.09, "A4"), (.18, "D5"), (.27, "F#5")): hp(m, at, n, .3, 0, .4)
    m.put(glock.note(midi("A6")), .36, .07, .3, .7); chord(m, .05, .7, ("D3", "A3"), vla, .07, .1, .9, .1)
    m.out("equip", .45, .8)
os.makedirs(OUT, exist_ok=True)
print("timbales", {k: round(v, 1) for k, v in TIMP.items()}); print("harpe", sorted(harp.z)); print("cors", sorted(horn.z)); print("violons", sorted(vln.z)); print("violoncelles", sorted(vc.z)); print("altos", sorted(vla.z)); print("glock", sorted(glock.z), "cloches", sorted(tb.z))
if __name__ == "__main__":
    for f in (arrive, opening, reveal, reveal_big, reveal_eclats, equip): f()
