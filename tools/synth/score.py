#!/usr/bin/env python3
"""Music and effects made from maths: no samples, no licences, numpy + soundfile only.

  python score.py job.json     job = {dur, music: [{mood, from, to, bpm, gain, key}], quiet: [[from, to]], sfx: [{kind, at, gain, pan, ...}], out}
Writes <out>/music.wav and <out>/sfx.wav, exactly dur seconds. Usually called by `reel score`, which also turns words into times.
"""
import json, sys, zlib
import numpy as np, soundfile as sf
SR = 48000
tau = 2 * np.pi
T = lambda d: np.arange(max(1, int(d * SR))) / SR
mid = lambda m: 440 * 2 ** ((m - 69) / 12)
db = lambda g: 10 ** (g / 20)
R = np.random.default_rng(4)
noise = lambda d: R.standard_normal(max(1, int(d * SR)))
def filt(x, lo=0, hi=0, order=2):
    """High-pass at lo and low-pass at hi (0 = off), done in the frequency domain."""
    n = len(x); m = 1 << int(np.ceil(np.log2(n + 2400))); f = np.maximum(np.fft.rfftfreq(m, 1 / SR), 1e-3); h = np.ones(len(f))
    if hi: h /= np.sqrt(1 + (f / hi) ** (2 * order))
    if lo: h /= np.sqrt(1 + (lo / f) ** (2 * order))
    return np.fft.irfft(np.fft.rfft(x, m) * h, m)[:n]
env = lambda t, a, r: np.minimum(1, t / a) * np.clip((t[-1] - t) / r, 0, 1)
def put(b, x, t, g=1.0, p=0.0):
    i = int(t * SR)
    if i < 0: x = x[-i:]; i = 0
    x = x[:max(0, len(b) - i)]
    if len(x): b[i:i + len(x)] += (np.stack([x * np.sqrt((1 - p) / 2) * 1.41, x * np.sqrt((1 + p) / 2) * 1.41], 1) if x.ndim == 1 else x) * g
# ---- instruments
memo = {}
def once(f):
    def g(*a):
        k = (f.__name__, *map(str, a))
        if k not in memo: memo[k] = f(*a)
        return memo[k]
    return g
@once
def pizz(m, d=.5): t = T(d); f = mid(m); return sum(np.sin(tau * f * k * t) * np.exp(-t * (7 + 4 * k)) / k ** 1.3 for k in range(1, 7)) * .5 * np.minimum(1, t / .002)
@once
def marim(m, d=.7): t = T(d); f = mid(m); return (np.sin(tau * f * t) * np.exp(-t * 6) + .35 * np.sin(tau * f * 3.93 * t) * np.exp(-t * 18)) * np.minimum(1, t / .002) * .6
@once
def bass(m, d=.32): t = T(d); f = mid(m); return filt(sum(np.sin(tau * f * k * t + .1 * k) / k for k in range(1, 9)), 0, 700) * np.exp(-t * 4) * env(t, .02, .04) * .6
@once
def piano(m, d=1.8): t = T(d); f = mid(m); return sum(np.sin(tau * f * k * np.sqrt(1 + 4e-4 * k * k) * t) * np.exp(-t * (1.6 + 1.1 * k)) / k ** 1.5 for k in range(1, 9)) * env(t, .003, .1) * .5
@once
def strs(ms, d, a=.3, r=.3):
    t = T(d); o = np.zeros(len(t))
    for m in ms:
        for dt in (-.09, 0, .08): ph = tau * mid(m + dt) * t + .25 * np.sin(tau * 5.2 * t + m); o += sum(np.sin(k * ph) / k for k in range(1, 8))
    return filt(o, 0, 2600) * env(t, a, r) / len(ms) * .22
@once
def low(m, d): t = T(d); return filt(sum(np.sin(tau * mid(m + x) * t * k) / k for x in (-.06, .05) for k in range(1, 7)), 0, 420) * env(t, .5, .5) * .3
@once
def kick(): t = T(.28); return np.sin(tau * (48 * t + 9 * (1 - np.exp(-t * 30)))) * np.exp(-t * 14)
@once
def hat(): return filt(noise(.06), 7000) * np.exp(-T(.06) * 70) * .25
@once
def snap(): return filt(noise(.12), 1200, 5200) * np.exp(-T(.12) * 38) * .6
@once
def drum(m=45): t = T(.5); f = mid(m); return (np.sin(tau * (f * t + f * .02 * (1 - np.exp(-t * 25)))) * np.exp(-t * 9) + filt(noise(.5), 0, 900) * np.exp(-t * 30) * .5) * .8
# ---- moods: each fills [a, z) of the bus
MINOR = [(45, [57, 60, 64]), (41, [57, 60, 65]), (43, [55, 59, 62]), (40, [56, 59, 64])]
MAJOR = [(48, [60, 64, 67]), (45, [60, 64, 69]), (41, [60, 65, 69]), (43, [59, 62, 67])]
def groove(b, a, z, bpm, key, prog, tune, lead, busy=1.0):
    s = 60 / bpm / 2; i = 0
    while a + i * s < z - .02:
        t = a + i * s; r, ch = prog[(i // 8) % 4]
        if i % 4 == 0: put(b, bass(r + key), t, .8); put(b, kick(), t, .5)
        if i % 4 == 2:
            put(b, bass(r + key + (7 if i % 8 == 6 else 4 if prog is MAJOR else 3)), t, .45); put(b, snap(), t, .32 * busy, .1)
            for k, n in enumerate(ch): put(b, pizz(n + key, .25), t + .008 * k, .35, -.3 + .3 * k)
        n = tune[i % len(tune)]
        if n: put(b, lead(n + key), t, .5, .25); put(b, pizz(n + 12 + key, .3), t, .2 * busy, -.25)
        put(b, hat(), t, (.3 if i % 2 else .16) * busy, .3); i += 1
def sneaky(b, a, z, bpm, key): groove(b, a, z, bpm, key, MINOR, [69, None, 72, 71, None, 69, 64, None, 65, None, 69, 67, None, 65, 60, None, 67, None, 71, 69, None, 67, 62, None, 64, 68, 71, 68, 64, None, 76, None], marim)
def playful(b, a, z, bpm, key): groove(b, a, z, bpm, key, MAJOR, [72, None, 76, 79, None, 76, 72, None, 69, None, 72, 76, None, 72, 69, None, 77, None, 76, 72, None, 69, 72, None, 74, 71, 67, 71, 74, None, 79, None], marim)
def bright(b, a, z, bpm, key): groove(b, a, z, bpm, key, MAJOR, [64, 67, 72, 67, 76, 67, 72, 67, 64, 69, 72, 69, 76, 69, 72, 69, 65, 69, 72, 69, 77, 69, 72, 69, 62, 67, 71, 67, 74, 67, 71, 67], lambda n: piano(n, .8), .5)
def tense(b, a, z, bpm, key):
    s = 60 / bpm / 2; i = 0; put(b, low(33 + key, z - a), a, .9)
    while a + i * s < z - .02:
        t = a + i * s; u = i * s / (z - a); n = [57, 57, 60, 57, 63, 57, 60, 56][i % 8]; put(b, pizz(n + key, .3), t, .45 + .25 * u, .3 * (-1) ** i); put(b, hat(), t, .12 + .2 * u)
        if i % 8 == 0: put(b, drum(33), t, .75)
        if i % 8 == 5: put(b, drum(38), t, .3 + .3 * u, .2)
        if i % 16 == 0: put(b, strs((57 + key, 60 + key, 63 + key), min(s * 16, z - t), .8, .5), t, .5 + .5 * u)
        i += 1
def build(b, a, z, bpm, key):
    d = z - a; put(b, strs((45 + key, 52 + key, 57 + key), d * .55, .4, .3), a, .9); put(b, strs((50 + key, 57 + key, 62 + key, 65 + key), d * .52, .3, .1), a + d * .48, 1.1); t = a; k = 0
    while t < z - .1:
        u = (t - a) / d; n = ([69, 76, 81, 84, 81, 76] if u < .5 else [74, 81, 86, 89, 86, 81])[k % 6] + key; put(b, marim(n), t, .32 + .25 * u, np.sin(k)); put(b, pizz(n - 12, .3), t, .2 + .25 * u, -np.sin(k))
        if k % 4 == 0: put(b, kick(), t, .35 + .45 * u)
        t += 60 / bpm / (2 if u < .6 else 4); k += 1
def triumph(b, a, z, bpm, key):
    d = z - a; s = 60 / bpm / 2; n = max(1, int(np.ceil(d / (s * 8)))); ch = [(48, 55, 60, 64, 67, 72), (53, 57, 60, 65, 69, 72), (43, 55, 59, 62, 67, 74), (48, 55, 60, 64, 67, 76)]
    for i in range(n): t = a + i * s * 8; put(b, strs(tuple(x + key for x in ch[i % 4]), min(s * 8 + .2, z - t), .06, .2), t, 1.8); put(b, drum(36), t, .9)
    for i in range(int(d / s)): put(b, marim([72, 76, 79, 84, 79, 76][i % 6] + key), a + i * s, .45, np.sin(i)); (i % 4 == 2) and put(b, snap(), a + i * s, .28); (i % 4 == 0) and put(b, bass([36, 41, 43, 36][(i // 8) % 4] + key), a + i * s, .8)
def tender(b, a, z, bpm, key):
    s = 60 / bpm; i = 0; tune = [76, 74, 72, 67, 69, 72, 74, 71]
    while a + i * s < z - .1:
        t = a + i * s; r, ch = MAJOR[(i // 4) % 4]; put(b, piano(ch[i % 3] + key), t, .5, -.2); (i % 2 == 0) and put(b, piano(tune[(i // 2) % 8] + key, 2.4), t, .7, .2); (i % 4 == 0) and put(b, strs(tuple(x + key for x in ch), min(4 * s, z - t), .7, .6), t, .55); i += 1
def drone(b, a, z, bpm, key): put(b, low(33 + key, z - a), a, 1.1); put(b, strs((45 + key, 52 + key), z - a, 1.2, .8), a, .35)
MOODS = dict(sneaky=(sneaky, 132), playful=(playful, 126), bright=(bright, 108), tense=(tense, 112), build=(build, 132), triumph=(triumph, 116), tender=(tender, 76), drone=(drone, 60))
# ---- effects
def crunch(d=.3):
    x = np.zeros(int(d * SR))
    for _ in range(int(80 * d) + 3): i = int(R.random() ** 1.6 * (d - .03) * SR); g = filt(noise(.022), 900 + R.random() * 1800, 6500) * np.exp(-T(.022) * 170); x[i:i + len(g)] += g * (.5 + R.random())
    return x * 1.3
def pop(f=620): t = T(.09); return np.sin(tau * (f * t + f * 3.2 * t * t)) * np.exp(-t * 42)
def tock(f=1250): t = T(.06); return (np.sin(tau * f * t) + .5 * np.sin(tau * f * 2.31 * t)) * np.exp(-t * 75) + filt(noise(.06), 3000) * np.exp(-t * 220) * .3
def ting(f=1760): t = T(.6); return (np.sin(tau * f * t) + .5 * np.sin(tau * f * 2.76 * t)) * np.exp(-t * 9)
def click(d=.12): t = T(d); return (filt(noise(d), 1800, 9000) * np.exp(-t * 160) + np.sin(tau * 310 * t) * np.exp(-t * 60) * .7 + np.roll(filt(noise(d), 2500) * np.exp(-t * 200) * .7, int(.035 * SR))) * 1.2
def whoosh(d=.45, lo=300, hi=3500): n = noise(d); t = np.linspace(0, 1, len(n)); return (filt(n, lo, hi * .45) * (1 - t) + filt(n, lo * 2.5, hi) * t) * np.sin(np.pi * t ** .75) ** 2 * .9
def boom(d=.9, f=52): t = T(d); return np.tanh((np.sin(tau * (f * t + 7 * (1 - np.exp(-t * 16)))) * np.exp(-t * 5) + filt(noise(d), 0, 260) * np.exp(-t * 9) * 1.6) * 1.5) * env(t, .001, .08)
def thud(): return boom(.35, 78) * .8
def riser(d=1.5): t = T(d); u = t / d; return (filt(noise(d), 500, 6000) * .35 + np.sin(tau * np.cumsum(180 + 700 * u ** 2) / SR) * .2) * u ** 2.4 * np.clip((d - t) / .03, 0, 1)
def buzz(d=.6): t = T(d); return filt(np.sign(np.sin(tau * 100 * t)) * (.6 + .4 * np.sign(np.sin(tau * 23 * t))) + noise(d) * .5, 200, 5000) * env(t, .005, .06) * .35
def zap(): t = T(.32); return buzz(.32) * 1.6 * np.exp(-t * 5) + filt(noise(.32), 3000) * np.exp(-t * 14) * .6
def rumble(d=2): t = T(d); return (filt(noise(d), 24, 130, 3) * 3.2 + filt(noise(d), 200, 1500) * .22) * env(t, min(.6, d / 4), min(.7, d / 3))
def crowd(d=4, excited=.5):
    t = T(d); o = np.zeros(len(t))
    for _ in range(26): f = 120 + R.random() * 210; r = 2.5 + R.random() * 3.5; v = np.sign(np.sin(tau * f * t + 2 * np.sin(tau * R.uniform(.3, 1.2) * t))) * np.clip(np.sin(tau * r * t + R.random() * 6), 0, 1); o += filt(v, 350 + R.random() * 300, 1100 + 1400 * excited) * (.4 + R.random())
    return (o * .05 + filt(noise(d), 300, 1400 + 1200 * excited) * .16) * env(t, min(.5, d / 4), min(.6, d / 4))
def cheer(d=2.4): t = T(d); w = sum(np.sin(tau * np.cumsum(R.uniform(700, 1500) * (1 + .22 * np.sin(tau * R.uniform(.4, 1.3) * t + R.random() * 6))) / SR) * np.clip(np.sin(tau * R.uniform(.3, .9) * t + R.random() * 6), 0, 1) for _ in range(9)); return (crowd(d, 1) * 1.5 + w * .035) * env(t, .12, .8)
def gasp(d=.55): t = T(d); return filt(noise(d), 700, 3200) * np.sin(np.pi * np.linspace(0, 1, len(t)) ** .6) ** 2 * .6
def paper(d=.4): t = T(d); return filt(noise(d), 1700, 9000) * (np.clip(np.sin(tau * 9 * t + 3 * np.sin(tau * 3.1 * t)), 0, 1) ** 2 + .12) * env(t, .02, .1) * .55
def shutter(): x = click(.16); return x + np.roll(x, int(.05 * SR)) * .6
def ring(d=.9): t = T(d); return (np.sin(tau * 1240 * t) + .8 * np.sin(tau * 1560 * t)) * (.5 + .5 * np.sign(np.sin(tau * 22 * t))) * env(t, .004, .12) * .3
def beep(f=2475, d=.25): t = T(d); return np.sin(tau * f * t) * env(t, .004, .01) * .4
def boing(): t = T(.5); return np.sin(tau * np.cumsum(170 + 120 * np.sin(tau * (7 - 5 * t) * t)) / SR) * np.exp(-t * 6)
def scratch(): t = T(.34); return filt(noise(.34) * (.5 + .5 * np.sin(tau * np.cumsum(260 - 640 * t) / SR)), 500, 4500) * np.sin(np.pi * np.linspace(0, 1, len(t))) * 1.1
def trombone(): return np.concatenate([filt(sum(np.sin(tau * mid(m) * k * T(d) + .2 * k * np.sin(tau * 5.5 * T(d)) * (i == 3)) / k for k in range(1, 9)), 0, 1300) * env(T(d), .03, .06) * .5 for i, (m, d) in enumerate([(58, .26), (57, .26), (56, .26), (55, .7)])])
def steps(d=1.5, every=.29): x = np.zeros(int((d + .2) * SR)); [x.__setitem__(slice(i, i + len(g)), x[i:i + len(g)] + g) for k in range(int(d / every)) for i, g in [(int(k * every * SR), (filt(noise(.09), 120, 1500 + 300 * (k % 2)) * np.exp(-T(.09) * 55)) * .9)]]; return x
def wind(d=3): t = T(d); return filt(noise(d), 180, 900) * (.6 + .4 * np.sin(tau * .37 * t)) * env(t, .4, .5) * .4
def gate(d=1.1): t = T(d); return np.sin(tau * np.cumsum(330 + 90 * np.sin(tau * 1.3 * t) + 20 * np.sin(tau * 31 * t)) / SR) * env(t, .1, .2) * .22 + filt(noise(d), 900, 4000) * env(t, .1, .2) * .1 + np.pad(boom(.4, 70), (0, max(0, len(t) - int(.4 * SR))))[:len(t)] * .7
SFX = {k: v for k, v in dict(crunch=crunch, pop=pop, tock=tock, ting=ting, click=click, whoosh=whoosh, boom=boom, thud=thud, riser=riser, buzz=buzz, zap=zap, rumble=rumble, crowd=crowd, cheer=cheer, gasp=gasp, paper=paper, shutter=shutter, ring=ring, beep=beep, boing=boing, scratch=scratch, trombone=trombone, steps=steps, wind=wind, gate=gate).items()}
def reverb(x, g):
    if g <= 0: return x
    t = T(1.1); n = len(x); m = 1 << int(np.ceil(np.log2(n + len(t)))); o = x.copy()
    for c in (0, 1): ir = np.random.default_rng(9 + c).standard_normal(len(t)) * np.exp(-t * 5.5); ir /= np.sqrt((ir ** 2).sum()); o[:, c] += g * np.fft.irfft(np.fft.rfft(x[:, c], m) * np.fft.rfft(ir, m), m)[:n]
    return o
def main():
    global R
    J = json.load(open(sys.argv[1], encoding='utf-8')); n = int(round(J['dur'] * SR)); m = np.zeros((n, 2)); s = np.zeros((n, 2))
    for k in J.get('music', []):
        if k['mood'] not in MOODS: sys.exit(f"unknown mood '{k['mood']}'. Use: {', '.join(MOODS)}")
        fn, bpm = MOODS[k['mood']]; b = np.zeros((n, 2)); a, z = float(k.get('from', 0)), float(k.get('to', J['dur'])); fn(b, a, z, float(k.get('bpm', bpm)), int(k.get('key', 0)))
        i, e = int(z * SR), int(.09 * SR); tail = np.clip((i + e - np.arange(n)) / e, 0, 1); m += b * tail[:, None] * db(k.get('gain', 0))
    g = np.ones(n)
    for a, z in J.get('quiet', []): t = np.arange(n) / SR; g *= 1 - np.clip((t - a + .05) / .05, 0, 1) * np.clip((z - t + .02) / .02, 0, 1)
    for i, k in enumerate(J.get('sfx', [])):
        if k['kind'] not in SFX: sys.exit(f"unknown sound '{k['kind']}'. Use: {', '.join(SFX)}")
        R = np.random.default_rng(zlib.crc32(f"{k['kind']}{i}".encode())); a = {x: float(v) for x, v in k.items() if x not in ('kind', 'at', 'gain', 'pan', 'end')}; x = SFX[k['kind']](**a); put(s, x, k['at'] - (len(x) / SR if k.get('end') else 0), db(k.get('gain', 0)), k.get('pan', 0))
    for name, x, wet in (('music', reverb(m, .18) * g[:, None], 0), ('sfx', reverb(s, .1), 0)):
        p = np.abs(x).max(); x = x / p * .7 if p > .7 else x; sf.write(f"{J['out']}/{name}.wav", x, SR, subtype='PCM_16')
    print(json.dumps({'music': len(J.get('music', [])), 'sfx': len(J.get('sfx', []))}))
if __name__ == '__main__': main()
