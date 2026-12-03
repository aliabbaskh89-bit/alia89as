"""Original 120 BPM track + transition SFX, timed from src/edl.json. Output: public/music.wav"""
import json, sys, numpy as np
from scipy.signal import butter, sosfilt
from scipy.io import wavfile

edl = json.load(open(sys.argv[1]))
SR = 48000; FPS = edl["fps"]; DUR = edl["duration"] / FPS + 0.6
N = int(SR * DUR); BEAT = 0.5; DROP = edl["dropFrame"] / FPS; FINAL = edl["finalHitFrame"] / FPS
L = np.zeros(N); R = np.zeros(N)
rng = np.random.default_rng(7)
t_all = np.arange(N) / SR

def add(sig, t0, pan=0.0, gain=1.0):
    i = int(t0 * SR)
    if i >= N: return
    s = sig[: N - i] * gain
    L[i:i+len(s)] += s * np.sqrt((1 - pan) / 2); R[i:i+len(s)] += s * np.sqrt((1 + pan) / 2)

def lp(x, fc, order=2): return sosfilt(butter(order, fc, 'low', fs=SR, output='sos'), x)
def hp(x, fc, order=2): return sosfilt(butter(order, fc, 'high', fs=SR, output='sos'), x)
def bp(x, lo, hi): return sosfilt(butter(2, [lo, hi], 'band', fs=SR, output='sos'), x)
def saw(f, n, ph=0.0):
    t = np.arange(n) / SR; return 2 * ((t * f + ph) % 1) - 1
def env_adsr(n, a=0.005, d=0.1, s=0.6, r=0.1):
    t = np.arange(n) / SR; e = np.minimum(t / a, 1.0)
    e = np.where(t > a, s + (1 - s) * np.exp(-(t - a) / d), e)
    rel = int(r * SR); e[-rel:] *= np.linspace(1, 0, rel); return e
def note(m): return 440 * 2 ** ((m - 69) / 12)

# chords F C Dm Bb (1 bar = 2 s)
chords = [[53, 57, 60, 65], [48, 52, 55, 60], [50, 53, 57, 62], [46, 50, 53, 58]]
roots = [41, 36, 38, 34]
bar = 2.0
nbars = int(np.ceil(DUR / bar))

# --- pads (supersaw) ---
pad = np.zeros(N)
for b in range(nbars):
    t0 = b * bar; n = int(bar * SR)
    if t0 * SR >= N: break
    s = np.zeros(n)
    for m in chords[b % 4]:
        for d in (-0.12, -0.06, 0, 0.06, 0.12):
            s += saw(note(m) * 2 ** (d / 12), n, rng.random())
    s *= env_adsr(n, 0.08, 0.6, 0.8, 0.25) / 20
    i = int(t0 * SR); pad[i:i+n][: N - i] += s[: N - i]
# intro filter opening 700 -> 2500 Hz, full after drop
pad_lo = lp(pad, 700, 2); pad_hi = lp(pad, 2500, 2)
mix = np.clip(t_all / DROP, 0, 1)
pad = pad_lo * (1 - mix) + pad_hi * mix

# --- drums ---
def kick():
    n = int(0.35 * SR); t = np.arange(n) / SR
    f = 50 + 90 * np.exp(-t / 0.03); ph = 2 * np.pi * np.cumsum(f) / SR
    return np.sin(ph) * np.exp(-t / 0.12) * 0.9 + rng.standard_normal(n) * np.exp(-t / 0.004) * 0.15
def clap():
    n = int(0.25 * SR); t = np.arange(n) / SR
    e = np.exp(-t / 0.06) + sum(np.exp(-np.maximum(t - k, 0) / 0.008) * (t >= k) for k in (0.0, 0.011, 0.022))
    return bp(rng.standard_normal(n), 900, 2600) * e * 0.35
def hat(open_=False):
    n = int((0.12 if open_ else 0.05) * SR); t = np.arange(n) / SR
    return hp(rng.standard_normal(n), 7000) * np.exp(-t / (0.04 if open_ else 0.012)) * 0.18

kick_env = np.ones(N)  # sidechain
nbeats = int(DUR / BEAT)
for k in range(nbeats):
    tb = k * BEAT
    if tb >= FINAL + 0.01: break
    if tb >= DROP - 1e-6:
        add(kick(), tb, gain=1.0)
        i = int(tb * SR); m = int(0.25 * SR)
        kick_env[i:i+m] = np.minimum(kick_env[i:i+m], 1 - 0.6 * np.exp(-np.arange(min(m, N-i)) / SR / 0.08))
        if k % 2 == 1: add(clap(), tb, pan=0.1)
        add(hat(True), tb + BEAT / 2, pan=0.3)
    else:
        add(hat(), tb + BEAT / 2, pan=0.25, gain=0.7)
# --- bass (pumping eighths) after drop ---
bass = np.zeros(N)
for k in range(int(DUR / 0.25)):
    tb = k * 0.25
    if tb < DROP or tb >= FINAL: continue
    b = int(tb // bar) % 4; n = int(0.22 * SR)
    s = (saw(note(roots[b]), n) * 0.6 + np.sin(2*np.pi*note(roots[b]-12)*np.arange(n)/SR)) * env_adsr(n, 0.004, 0.08, 0.5, 0.05)
    i = int(tb * SR); bass[i:i+n][: N - i] += lp(s, 900)[: N - i] * 0.35
# --- pluck arpeggio 16ths ---
pl = np.zeros(N)
for k in range(int(DUR / 0.125)):
    tb = k * 0.125
    if tb >= FINAL: break
    if tb < DROP and k % 2: continue
    b = int(tb // bar) % 4; m = chords[b][k % 4] + 12
    n = int(0.18 * SR); s = saw(note(m), n) * np.exp(-np.arange(n) / SR / 0.05)
    i = int(tb * SR); pl[i:i+n][: N - i] += lp(s, 3500)[: N - i] * 0.09
# riser into drop
n = int(2.0 * SR); tr = np.arange(n) / SR
riser = bp(rng.standard_normal(n), 800, 6000) * (tr / 2.0) ** 3 * 0.25
add(riser, DROP - 2.0, gain=1.0)

music = (pad * 0.9 + bass + pl) * kick_env
# stop tonal stuff at final hit; ring-out chord
cut = int(FINAL * SR); fade = np.ones(N); fade[cut:] = np.exp(-np.arange(N - cut) / SR / 0.05)
music *= fade
L += music; R += music
# final hit: kick + crash + ring chord
add(kick(), FINAL, gain=1.2)
n = int(2.2 * SR); tt = np.arange(n) / SR
crash = hp(rng.standard_normal(n), 4000) * np.exp(-tt / 0.7) * 0.25
add(crash, FINAL, pan=-0.2); add(crash[::-1][::-1] * 0.9, FINAL, pan=0.2)
ring = sum(saw(note(m) * 2 ** (d/12), n, rng.random()) for m in chords[0] for d in (-0.08, 0, 0.08))
add(lp(ring, 2200) * np.exp(-tt / 0.8) / 14, FINAL)

# ---------- SFX ----------
def whoosh(dur_pre, dur_post, f0, f1, gain=0.5):
    n = int((dur_pre + dur_post) * SR); t = np.arange(n) / SR
    noise = rng.standard_normal(n)
    # STFT-domain sweeping gaussian band
    win = 1024; hop = 256; out = np.zeros(n + win); wsum = np.zeros(n + win); w = np.hanning(win)
    freqs = np.fft.rfftfreq(win, 1 / SR)
    for s0 in range(0, n - win, hop):
        tc = (s0 + win / 2) / SR; u = np.clip(tc / (dur_pre + dur_post), 0, 1)
        fc = f0 * (f1 / f0) ** u
        spec = np.fft.rfft(noise[s0:s0+win] * w) * np.exp(-(np.log2(np.maximum(freqs, 1) / fc)) ** 2 / (2 * 0.5 ** 2))
        out[s0:s0+win] += np.fft.irfft(spec) * w; wsum[s0:s0+win] += w ** 2
    out = out[:n] / np.maximum(wsum[:n], 1e-3)
    e = np.where(t < dur_pre, (t / dur_pre) ** 3, np.exp(-(t - dur_pre) / (dur_post / 3)))
    out = out * e; return out / (np.abs(out).max() + 1e-9) * gain
def impact(gain=0.6):
    n = int(0.5 * SR); t = np.arange(n) / SR
    f = 45 + 45 * np.exp(-t / 0.08); s = np.sin(2 * np.pi * np.cumsum(f) / SR) * np.exp(-t / 0.3)
    s[: int(0.01 * SR)] += rng.standard_normal(int(0.01 * SR)) * 0.5
    return s * gain
def glass(gain=0.18):
    n = int(0.6 * SR); t = np.arange(n) / SR; s = np.zeros(n)
    for f, d in ((2400, 0.4), (3170, 0.33), (4050, 0.28), (5100, 0.25)):
        s += np.sin(2 * np.pi * f * (1 + rng.uniform(-.004, .004)) * t) * np.exp(-t / d) * (1 + 0.3 * np.sin(2 * np.pi * 9 * t))
    return s / 4 * gain
def add_panned_whoosh(sig, t_cut, pre, p0, p1):
    i = int((t_cut - pre) * SR); n = min(len(sig), N - i)
    pan = np.linspace(p0, p1, n)
    L[i:i+n] += sig[:n] * np.sqrt((1 - pan) / 2); R[i:i+n] += sig[:n] * np.sqrt((1 + pan) / 2)

for tr in edl["transitions"]:
    tc = tr["at"] / FPS; k = tr["kind"]
    if k == "circle":
        add_panned_whoosh(whoosh(0.3, 0.35, 300, 4000, 0.45), tc, 0.3, 0, 0)
        add(glass(), tc - 0.05); add(impact(0.55), tc + 10 / FPS)
    elif k == "zoom":
        add_panned_whoosh(whoosh(0.17, 0.25, 400, 4000, 0.4), tc, 0.17, 0, 0); add(impact(0.5), tc)
    elif k == "whip":
        add_panned_whoosh(whoosh(0.14, 0.22, 500, 4500, 0.45), tc, 0.14, 0.7, -0.7); add(impact(0.3), tc)
    elif k == "slab":
        add_panned_whoosh(whoosh(0.17, 0.2, 4000, 800, 0.35), tc, 0.17, 0.6, -0.6); add(glass(0.14), tc)
    elif k == "spin":
        add_panned_whoosh(whoosh(0.17, 0.25, 300, 5000, 0.5), tc, 0.17, -0.3, 0.3); add(impact(0.6), tc)
    elif k == "leak":
        add_panned_whoosh(whoosh(0.6, 0.5, 250, 2500, 0.35), tc, 0.6, 0, 0)
# dome sinks before the zoom punch
add_panned_whoosh(whoosh(0.15, 0.3, 2500, 400, 0.2), edl["transitions"][1]["at"] / FPS - 0.3, 0.15, 0, 0)

st = np.stack([L, R], 1)
st /= np.abs(st).max() / 0.9
fade_n = int(0.45 * SR); end = int(edl["duration"] / FPS * SR)
st = st[:end]; st[-fade_n:] *= np.linspace(1, 0, fade_n)[:, None]
wavfile.write(sys.argv[2], SR, (st * 32767).astype(np.int16))
print("ok", st.shape[0] / SR)
