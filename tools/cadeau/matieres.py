# Matières de la lettre cadeau : papier, doublure, cire et dorure, calculées (relief éclairé), sans image tierce.
#   python3 matieres.py <phenix.png> <dossier de sortie>        (numpy, scipy, pillow)
import sys, os
import numpy as np
from PIL import Image, ImageDraw
from scipy.ndimage import gaussian_filter as G, distance_transform_edt as edt, map_coordinates
PH, OUT = sys.argv[1], sys.argv[2]; os.makedirs(OUT, exist_ok=True); rng = np.random.default_rng(4)
W, H = 1200, 852
def poly(pts, w=W, h=H, r=0):
    im = Image.new("L", (w * 2, h * 2)); ImageDraw.Draw(im).polygon([(x * 2, y * 2) for x, y in pts], fill=255); a = np.asarray(im.resize((w, h), Image.LANCZOS)) / 255.
    if r: a = np.clip((G(np.pad(a, 60, mode="edge"), r)[60:-60, 60:-60] - .5) * r * 1.3 + .5, 0, 1)
    return a
def grain(w, h):
    """Relief d'un papier vergé : fibres, nuages de pâte, lignes très légères."""
    n = lambda s: (lambda x: x / x.std())(G(rng.standard_normal((h, w)), s, mode="wrap"))
    fib = np.zeros((h, w)); im = Image.new("L", (w, h)); d = ImageDraw.Draw(im)
    for _ in range(2600):
        x, y, a, l = rng.uniform(0, w), rng.uniform(0, h), rng.uniform(0, np.pi), rng.uniform(6, 26); d.line((x, y, x + l * np.cos(a), y + l * np.sin(a)), fill=int(rng.uniform(40, 150)))
    fib = G(np.asarray(im) / 255., .7)
    return n(.8) * .35 + n(2.2) * .4 + n(9) * .3 + fib * 2.2 + np.sin(np.arange(h) * 2 * np.pi / 7)[:, None] * .16
def light(z, k, L=(-.5, -.62, .6)):
    gy, gx = np.gradient(z * k); n = np.stack([-gx, -gy, np.ones_like(z)], -1); n /= np.linalg.norm(n, axis=-1, keepdims=True); L = np.array(L) / np.linalg.norm(L); return n, np.clip(n @ L, 0, 1) / L[2]
def save(rgb, a, name, q=86):
    im = Image.fromarray(np.dstack([np.clip(rgb, 0, 255), np.clip(a, 0, 1) * 255]).astype(np.uint8), "RGBA"); im.save(f"{OUT}/{name}.webp", quality=q, method=6, alpha_quality=92)
PAPER = np.array([231, 217, 190.])
yy, xx = np.mgrid[0:H, 0:W]
def sheet(tone=1.0, g=None):
    g = grain(W, H) if g is None else g; _, l = light(g, .16)
    age = 1 - .10 * np.clip(G(rng.standard_normal((H, W)), 70) * 70 * 1.2, -1, 1)[..., None] * np.array([.5, .8, 1.3])
    return PAPER * tone * (.32 + .68 * l)[..., None] * age
corner = poly([(0, 0), (W, 0), (W, H), (0, H)])
rr = 16; m = Image.new("L", (W * 2, H * 2)); ImageDraw.Draw(m).rounded_rectangle((0, 0, W * 2 - 1, H * 2 - 1), rr * 2, fill=255); RECT = np.asarray(m.resize((W, H), Image.LANCZOS)) / 255.
def lay(base, a, tone, sh=16, op=.42):
    """Pose un rabat de papier sur la feuille, avec son ombre et sa tranche claire."""
    s = G(a, sh); s = np.roll(np.roll(s, 7, 0), 3, 1); base = base * (1 - op * s * (1 - a))[..., None]
    s2 = np.roll(G(a, 3), 2, 0); base = base * (1 - .3 * s2 * (1 - a))[..., None]
    d = edt(a > .5); top = sheet(tone) * (1 + .13 * np.exp(-d / 2.2) - .05 * np.exp(-((d - 7) / 4) ** 2))[..., None]
    return base * (1 - a[..., None]) + top * a[..., None]
# --- devant de l'enveloppe : deux côtés pliés, puis le rabat du bas ; ouverture en V
cx = W / 2; V = 470
left = poly([(0, 0), (cx + 30, V + 10), (0, H)], r=5); right = poly([(W, 0), (cx - 30, V + 10), (W, H)], r=5); bottom = poly([(-10, H + 6), (cx, 400), (W + 10, H + 6)], r=16)
b = np.zeros((H, W, 3)) + PAPER * .5; b = lay(b, left, .955); b = lay(b, right, .985); b = lay(b, bottom, 1.02, 20, .5)
al = np.maximum(np.maximum(left, right), bottom) * RECT
b *= (1 - .10 * np.clip((yy - H * .6) / H, 0, 1))[..., None]
save(b, al, "lettre-devant")
# --- doublure : bordeaux profond, éventails art déco et petit phénix, dorés
ph = Image.open(PH).convert("RGBA"); pa = np.asarray(ph)[..., 3] / 255.
def deco(w, h, step=92):
    im = Image.new("L", (w * 2, h * 2)); d = ImageDraw.Draw(im); s = step * 2
    for j, y in enumerate(range(0, h * 2 + s * 2, s // 2)):
        for x in range(-s, w * 2 + s, s):
            ox = x + (s // 2 if j % 2 else 0); d.pieslice((ox - s // 2, y - s // 2, ox + s // 2, y + s // 2), 180, 360, fill=0)
            for r in (s // 2 - 2, int(s * .37), int(s * .24), int(s * .11)): d.arc((ox - r, y - r, ox + r, y + r), 180, 360, fill=255, width=4)
    return np.asarray(im.resize((w, h), Image.LANCZOS)) / 255.
def liner(w, h, shade):
    g = grain(w, h); _, l = light(g, .1); base = np.array([74, 17, 30.]) * (.45 + .55 * l)[..., None]; p = deco(w, h); sheen = .75 + .25 * np.sin((xx[:h, :w] * .7 + yy[:h, :w]) / 95.)
    return (base * (1 - p[..., None] * .8) + np.array([206, 158, 84.]) * (p * sheen)[..., None] * .8) * shade[..., None]
back = liner(W, H, .34 + .5 * np.clip(1 - yy / (H * .55), 0, 1)); d = edt(np.pad(RECT > .5, 1))[1:-1, 1:-1]; rim = np.clip((9 - d) / 2, 0, 1)[..., None]; back = back * (1 - rim) + sheet(.8) * rim
save(back, RECT, "lettre-fond")
# --- rabat du haut : dehors (papier) et dedans (doublure), la pointe en bas ; le dedans est retourné par le CSS
FH = 600; fl = poly([(0, 0), (W, 0), (cx, FH - 14)], W, H, 18) * RECT; fl[:22] = np.maximum(fl[:22], 0)
d = edt(fl > .5); out = sheet(1.04) * (1 + .15 * np.exp(-d / 2.4) - .06 * np.exp(-((d - 8) / 4) ** 2))[..., None]; out *= (1 + .05 * np.clip(1 - yy / 60., 0, 1))[..., None]
save(out[:FH], fl[:FH], "rabat-dehors")
ins = liner(W, H, np.full((H, W), .95)); rim = np.clip((30 - d) / 1.5, 0, 1); sh = np.exp(-np.clip(d - 30, 0, 99) / 5) * (d > 30); ins = ins * (1 - .45 * sh)[..., None]; ins = ins * (1 - rim[..., None]) + sheet(.97) * rim[..., None]
save(ins[:FH], fl[:FH], "rabat-dedans")
# --- sceau de cire : galette irrégulière, bord en bourrelet, phénix en relief
S = 360; sy, sx = np.mgrid[0:S, 0:S] - S / 2.; ang = np.arctan2(sy, sx); rad = np.hypot(sx, sy)
R = 146 + 7 * np.sin(ang * 3 + .6) + 5 * np.sin(ang * 5 + 2.1) + 3.5 * np.sin(ang * 8 + .3) + 9 * np.exp(-((ang - 1.2) / .22) ** 2) + 6 * np.exp(-((ang + 2.3) / .3) ** 2)
u = rad / R; disc = np.clip((1 - u) * 90, 0, 1)
z = 26 * np.sqrt(np.clip(1 - np.clip((u - .80) / .20, -1, 1) ** 2, 0, 1)) * (u > .6) + 26 * np.clip(1 - np.clip((u - .8) / .2, 0, 1) ** 2, 0, 1) * (u <= .6)
z = np.where(u < .80, 26 - 13 * np.clip((.80 - u) / .06, 0, 1) ** .8, z)
k = 196 / 664; pw = int(559 * k); pim = np.asarray(Image.fromarray((pa * 255).astype(np.uint8)).resize((pw, 196), Image.LANCZOS)) / 255.; stamp = np.zeros((S, S)); stamp[82:82 + 196, (S - pw) // 2:(S - pw) // 2 + pw] = pim
ring = np.exp(-((rad - 108) / 1.8) ** 2); z = z + 9 * np.clip(G(stamp, 1.1) * 1.05, 0, 1) + 5 * ring + G(rng.standard_normal((S, S)), 9) * 14 + G(rng.standard_normal((S, S)), 2.2) * .7
z = G(z, .9)
def wax(z, a, extra=None):
    n, l = light(z, .34); Lh = np.array([-.42, -.55, .92]); Lh /= np.linalg.norm(Lh); sp = np.clip(n @ Lh, 0, 1); Lh2 = np.array([.55, .35, .9]); Lh2 /= np.linalg.norm(Lh2)
    c = np.array([132, 17, 22.]) * (.16 + .84 * np.clip(l, 0, 1.6))[..., None] + np.array([255, 214, 190]) * (.5 * sp ** 60 + .1 * sp ** 12)[..., None] + np.array([255, 120, 70]) * (.12 * np.clip(n @ Lh2, 0, 1) ** 14)[..., None]
    ao = np.clip(1 - (G(z, 7) - z) * .035, .55, 1.1); return c * ao[..., None]
col = wax(z, disc); save(col, disc, "cire", 90)
# morceaux : cassure irrégulière partant du centre
wob = np.stack([G(rng.standard_normal((S, S)), 7) * 7 * 7, G(rng.standard_normal((S, S)), 7) * 7 * 7]) + np.stack([G(rng.standard_normal((S, S)), 2) * 2 * 2.4, G(rng.standard_normal((S, S)), 2) * 2 * 2.4])
seeds = np.array([(-78, -70), (62, -88), (104, 22), (38, 96), (-66, 78), (-112, 0), (4, 6)]); D = np.stack([np.hypot(sx + wob[0] - x, sy + wob[1] - y) for x, y in seeds]); lab = D.argmin(0)
sheetim = Image.new("RGBA", (S * 4, S * 2)); crack = np.zeros((S, S))
for i in range(len(seeds)):
    a = (lab == i) * 1.; aa = np.clip(G(a, .7), 0, 1) * disc; e = edt(a > .5); zz = z * np.clip(e / 5, 0, 1) ** .5; c = wax(G(zz, .5), aa) * (1 - .35 * np.exp(-e / 2.5))[..., None]
    sheetim.paste(Image.fromarray(np.dstack([np.clip(c, 0, 255), aa * 255]).astype(np.uint8), "RGBA"), ((i % 4) * S, (i // 4) * S)); crack = np.maximum(crack, np.exp(-(e / 1.5) ** 2) * (a > .5))
sheetim.save(f"{OUT}/cire-morceaux.webp", quality=88, method=6)
crack = crack * np.clip((1 - u) * 14, 0, 1)
w1 = np.clip(1.25 - np.abs(((ang - .9 + np.pi) % (2 * np.pi)) - np.pi) / .9, 0, 1); first = crack * np.maximum(w1, np.clip(1.4 - rad / 45, 0, 1))
for a, n in ((first, "fissure-1"), (crack, "fissure-2")): save(np.zeros((S, S, 3)) + 255, a, n)
# --- dos de la carte : masque de dorure (la couleur et le reflet viennent du CSS), et papier sombre
F = Image.new("L", (W * 2, H * 2)); d = ImageDraw.Draw(F)
for i, wd in ((36, 7), (52, 2), (60, 2)): d.rounded_rectangle((i * 2, i * 2, (W - i) * 2, (H - i) * 2), 20, outline=255, width=wd)
for fx in (0, 1):
    for fy in (0, 1):
        for q in range(6):
            r = 120 + q * 26; X, Y = (60 if not fx else W - 60) * 2, (60 if not fy else H - 60) * 2; d.arc((X - r * 2, Y - r * 2, X + r * 2, Y + r * 2), 90 * (0 if not fx and not fy else 1 if fx and not fy else 2 if fx and fy else 3), 90 * (1 if not fx and not fy else 2 if fx and not fy else 3 if fx and fy else 4), fill=255, width=6 if q in (0, 5) else 2)
c = (W, H)
for q in range(120):
    t = q / 120 * 2 * np.pi; r0, r1 = 600, 690 if q % 2 else 660; d.line((c[0] + r0 * np.cos(t), c[1] + r0 * np.sin(t), c[0] + r1 * np.cos(t), c[1] + r1 * np.sin(t)), fill=255, width=4)
for r, wd in ((580, 6), (566, 2)): d.ellipse((c[0] - r, c[1] - r, c[0] + r, c[1] + r), outline=255, width=wd)
f = np.asarray(F.resize((W, H), Image.LANCZOS)) / 255.; ph2 = Image.fromarray((pa * 255).astype(np.uint8)).resize((int(440 * 559 / 664), 440), Image.LANCZOS); q = np.asarray(ph2) / 255.; y0, x0 = (H - 440) // 2, (W - q.shape[1]) // 2; f[y0:y0 + 440, x0:x0 + q.shape[1]] = np.maximum(f[y0:y0 + 440, x0:x0 + q.shape[1]], q)
f *= .9 + .1 * np.clip(grain(W, H) / 3, -1, 1); save(np.zeros((H, W, 3)) + 255, f, "dorure", 60)
g = grain(W, H); _, l = light(g + G(f, 1) * 5, .13); dk = np.array([24, 21, 40.]) * (.25 + .75 * l)[..., None]; save(dk, RECT, "dos-carte", 84)
