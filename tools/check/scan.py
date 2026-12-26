#!/usr/bin/env python3
"""Look for blank, frozen or single-frame-glitch stretches in a finished video. Needs numpy and ffmpeg.
  python scan.py video.mp4 [--freeze=2.5]      prints JSON: {"seconds", "blank": [[a,b]], "frozen": [[a,b]], "flash": [t]}
"""
import json, subprocess, sys
import numpy as np

f = sys.argv[1]
freeze = float(next((a.split("=")[1] for a in sys.argv[2:] if a.startswith("--freeze=")), 2.5))
W, H = 96, 96
fps = float(eval(subprocess.check_output(["ffprobe", "-v", "error", "-select_streams", "v:0", "-show_entries", "stream=r_frame_rate", "-of", "csv=p=0", f], text=True).strip().strip(",")))
p = subprocess.Popen(["ffmpeg", "-v", "error", "-i", f, "-vf", f"scale={W}:{H}:flags=area", "-f", "rawvideo", "-pix_fmt", "gray", "-"], stdout=subprocess.PIPE)
std, d1, d2, tail = [], [], [], np.zeros((0, W * H), np.int16)
while True:  # in chunks: a long video does not fit in memory at once
    b = p.stdout.read(W * H * 600)
    if not b:
        break
    a = np.frombuffer(b[: len(b) // (W * H) * W * H], np.uint8).reshape(-1, W * H).astype(np.int16)
    std.append(a.std(1))
    s = np.vstack([tail, a])
    d1.append(np.abs(np.diff(s, axis=0)).mean(1))
    if len(s) > 2:
        d2.append(np.abs(s[2:] - s[:-2]).mean(1))
    tail = s[-2:]
    # keep the pairs that cross a chunk edge without counting them twice
    d1[-1] = d1[-1][max(0, len(s) - len(a) - 1):]
p.wait()
std, d1 = np.concatenate(std), np.concatenate(d1)
d2 = np.concatenate(d2) if d2 else np.zeros(0)
n = len(std)


def runs(mask, least):
    out, s = [], None
    for i, m in enumerate(list(mask) + [False]):
        if m and s is None:
            s = i
        elif not m and s is not None:
            if (i - s) / fps >= least:
                out.append([round(s / fps, 2), round(i / fps, 2)])
            s = None
    return out


# a flash frame: it differs a lot from both neighbours while the neighbours match each other
k = min(len(d2), len(d1) - 1)
flash = [round((i + 1) / fps, 3) for i in range(k) if d1[i] > 12 and d1[i + 1] > 12 and d2[i] < 0.35 * min(d1[i], d1[i + 1])]
print(json.dumps({"file": f, "seconds": round(n / fps, 3), "frames": n, "blank": runs(std < 6, 0.1), "frozen": runs(d1 < 0.05, freeze), "flash": flash}))
