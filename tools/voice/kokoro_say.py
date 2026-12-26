#!/usr/bin/env python3
"""Speak every line of a job in one go (the model loads once). Needs: kokoro-onnx, soundfile, numpy.

  python kokoro_say.py job.json

job.json: {"voice": "am_michael" | "am_michael:0.7+am_puck:0.3", "ipa": {"find": "replace"},
           "lines": [{"text": "...", "speed": 1.0, "out": "abs/path.wav", "ipa": [["find", "replace"]], "say": "full phonemes (optional)"}]}
A blend mixes voices by weight. `ipa` fixes a pronunciation by replacing part of the default phonemes ("^" as find = add to the start).
Prints one JSON row per line: {"i", "ph", "sec"}.
"""
import json, os, sys, time
import numpy as np

HOME = os.environ.get("KOKORO_HOME") or os.path.expanduser("~/.cache/hyperframes/tts/")


def model():
    from kokoro_onnx import Kokoro
    m, v = os.path.join(HOME, "models/kokoro-v1.0.onnx"), os.path.join(HOME, "voices/voices-v1.0.bin")
    for f in (m, v):
        if not os.path.exists(f):
            sys.exit(f"missing {f}: run `npx hyperframes tts \"hello\"` once to download the voice model")
    return Kokoro(m, v)


def style(k, spec):
    parts = [p.split(":") for p in spec.replace(" ", "").split("+")]
    if len(parts) == 1:
        return parts[0][0]
    w = np.array([float(p[1]) if len(p) > 1 else 1.0 for p in parts])
    w /= w.sum()
    return sum(k.get_voice_style(p[0]) * x for p, x in zip(parts, w)).astype(np.float32)


def phonemes(k, text, lang, table, extra):
    ph = k.tokenizer.phonemize(text, lang)
    for a, b in table.items():
        ph = ph.replace(a, b)
    for a, b in extra or []:
        if a != "^" and a not in ph:
            print(json.dumps({"warn": f"phonemes {a!r} not found in {ph!r}"}), flush=True)
        ph = b + ph if a == "^" else ph.replace(a, b)
    return ph


def main():
    import soundfile as sf
    sys.stdout.reconfigure(encoding="utf-8")
    job = json.load(open(sys.argv[1], encoding="utf-8"))
    k = model()
    cache = {}
    for i, ln in enumerate(job["lines"]):
        spec = ln.get("voice") or job["voice"]
        cache.setdefault(spec, style(k, spec))
        lang = "en-gb" if spec[0] == "b" else "en-us"
        ph = ln.get("say") or phonemes(k, ln["text"], lang, job.get("ipa") or {}, ln.get("ipa"))
        if job.get("show"):
            print(json.dumps({"i": i, "ph": ph}, ensure_ascii=False), flush=True)
            continue
        for attempt in range(6):  # onnxruntime can fail with "bad allocation" when memory is short
            try:
                audio, sr = k.create(ph, voice=cache[spec], speed=float(ln.get("speed", 1)), lang=lang, is_phonemes=True)
                break
            except Exception as e:  # noqa: BLE001
                err = e
                time.sleep(2)
        else:
            sys.exit(f"line {i + 1} failed: {err!r}")
        sf.write(ln["out"], audio, sr)
        print(json.dumps({"i": i, "ph": ph, "sec": round(len(audio) / sr, 3)}, ensure_ascii=False), flush=True)


if __name__ == "__main__":
    main()
