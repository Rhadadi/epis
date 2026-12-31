#!/usr/bin/env python3
"""Narrate a Persian chapter with Google's voices (Gemini TTS), with the same choices osareh offers: two models,
Google's 30 general voices and its Persian ones, a reading style, samples to compare, and the Batch API, which
costs half and works in the background.

    python3 google_narrate.py estimate 2             length and price of chapter 2 with each model (no key needed)
    python3 google_narrate.py voices                 Google's voices made for Persian (listing is free)
    python3 google_narrate.py samples --voices Charon,Kore --out DIR      a short test text in each voice
    python3 google_narrate.py submit 2 --voices Charon,Kore --out DIR     send chapter 2 as a batch
    python3 google_narrate.py collect --out DIR --wait 300                fetch the batch and build the chapter
    python3 google_narrate.py now 2 --voices Charon --out DIR             the same without waiting, at full price
    python3 google_narrate.py retake 2 --voices Charon,Kore --pieces 32,75 --out DIR     read those pieces again, three takes each
    python3 google_narrate.py pauses --out DIR                            where the chapter in DIR has no pause and should: DIR/pauses.json
    python3 google_narrate.py patch CHANGES.json --out DIR                put new takes or pauses into the chapter in DIR, or cut a stretch out
    python3 google_narrate.py run REQUEST.json --out DIR                  what .github/workflows/narrate-google.yml does

It reads the speech texts in ../narration/ (or --text FILE) and shares the plan of a chapter with
eleven_narrate.py: who reads what, real silence at the pauses, the chimes, the time to think in the quiz. The
first voice narrates; the second one reads every other section, the quotations and the quiz's questions (leave it
out to have one voice throughout). Spellings in aliases.txt apply here too.

DIR gets NN-*.mp3 (the site's format), sync/NN-*.json (the read-along times) and report.json (what was made, what
it cost, and any piece whose length does not fit its text). Google gives no word times, so a line's place inside a
piece is found from the pauses in the audio.

Listen before publishing. The voices now and then read a paragraph twice, or repeat a heading and skip the line after it,
and nothing in Google's answer says so: in chapter 2 it happened three times in 159 pieces. listen_check.py finds such
places with a speech recogniser, and corrects the times of the lines. After that, `pauses` finds the headings the voice ran past
without a pause, and `patch` puts the silence in.

Needs ffmpeg, the packages requests and numpy, and GEMINI_API_KEY in the environment (only read from there, never written).
The Batch API needs a Google project with billing."""
import argparse
import base64
import datetime
import hashlib
import io
import json
import math
import os
import re
import statistics
import subprocess
import sys
import time
import wave
from pathlib import Path

import numpy as np

import eleven_narrate as en

BASE = os.environ.get("GEMINI_API_BASE", "https://generativelanguage.googleapis.com")
# US$ per million audio tokens, ordinary price in 2026; text is 0.50 for both (aistudio.google.com/docs/pricing, checked
# 2026-12-27). All prices double on 1 January 2027. The Batch API costs half. A second of audio is 25 tokens.
PRICES = {"gemini-3.8-flash-tts": 9.0, "gemini-3.8-flash-lite-tts": 6.0}
MODEL = "gemini-3.8-flash-tts"
STYLE = "Calm and clear, at a steady pace, like an audiobook narrator."  # tone and pace; it does not change pronunciation
GENERAL = """Zephyr Puck Charon Kore Fenrir Leda Orus Aoede Callirrhoe Autonoe Enceladus Iapetus Umbriel Algieba Despina Erinome
Algenib Rasalgethi Laomedeia Achernar Alnilam Schedar Gacrux Pulcherrima Achird Zubenelgenubi Vindemiatrix Sadachbia Sadaltager
Sulafat""".split()
VOICE = re.compile("|".join(GENERAL) + r"|[a-z]{2,3}(?:-[a-z0-9]{1,16}){2,4}|voice_[A-Za-z0-9_-]{1,80}")
RATE = 24000          # Google sends 24 kHz mono 16-bit audio, which is also the site's sample rate
CHARS_PER_SECOND = 10.8   # Persian narration, measured on osareh's audio
PIECE, LONGEST = 1000, 3000   # characters in one request: short pieces keep the voice even and the line times close
AFTER = {"section": 1.0, "subsection": 0.8, "cue": 0.6, "label": 0.6, "item": 0.45}  # at least this much silence after a heading
JOIN = 0.8             # and between two pieces of one voice, where a long passage was cut only for its length
LOUDNESS = -19.0      # LUFS; every piece is brought to the same loudness, near that of the site's other chapters
SAMPLE = ("سقراط برای این حرف نمونه‌ای می‌آورد. از یک بَردهٔ نوجوان مسئله‌ای هندسی می‌پرسد. چیزی به او یاد نمی‌دهد، فقط سؤال می‌کند. "
          "این روش را اِلِنخوس می‌نامند؛ به یونانی، elenchus. به چنین تعریفی می‌گویند دَوری، چون دَورِ خودش می‌چرخد.\n\n"
          "غزالی می‌گفت وقتی پنبه به آتش می‌خورد، می‌بینیم که سوختن همراهِ این تماس رخ می‌دهد. اما نمی‌بینیم که به‌خاطرِ آن رخ داده باشد.")


def price(model, chars, seconds, batch, day=None):
    k = (2 if (day or datetime.date.today()) >= datetime.date(2027, 1, 1) else 1) * (0.5 if batch else 1)
    return k * (chars / 3 * 0.5 + seconds * 25 * PRICES[model]) / 1e6


# ---------------------------------------------------------------------------
# Google


def call(method, url, tries=6, **kw):
    import requests
    key = os.environ.get("GEMINI_API_KEY")
    if not key:
        raise SystemExit("GEMINI_API_KEY is not set (on GitHub: Settings, Secrets and variables, Actions)")
    headers = {"x-goog-api-key": key, **kw.pop("headers", {})}
    for attempt in range(tries):
        try:
            r = requests.request(method, url if url.startswith("http") else BASE + url, headers=headers, timeout=600, **kw)
        except requests.RequestException as e:
            print(f"  network error ({e.__class__.__name__}), trying again", flush=True)
            time.sleep(min(60, 2 ** attempt))
            continue
        if r.status_code in (429, 500, 502, 503, 504) and attempt + 1 < tries:
            time.sleep(min(60, 3 * 2 ** attempt))
            continue
        if r.ok:
            return r
        try:
            message = r.json()["error"]["message"]
        except (ValueError, KeyError, TypeError):
            message = r.text[:300]
        raise SystemExit(f"Google answered {r.status_code}: {message}")
    raise SystemExit("Google could not be reached")


def request_body(text, voice, style):
    part = {"text": text, **({"speech_metadata": {"style": style}} if style else {})}
    return {"contents": [{"role": "user", "parts": [part]}],
            "generation_config": {"responseModalities": ["AUDIO"], "speechConfig": {"voiceConfig": {"voice": voice}}}}


def samples_of(response):
    """The audio in an answer, as 16-bit samples at RATE; None if there is none."""
    parts = ((response.get("candidates") or [{}])[0].get("content") or {}).get("parts") or []
    found = next((p.get("inlineData") or p.get("inline_data") for p in parts if p.get("inlineData") or p.get("inline_data")), None)
    if not found or not found.get("data"):
        return None
    data = base64.b64decode(found["data"])
    if data[:4] == b"RIFF":
        with wave.open(io.BytesIO(data)) as w:
            if (w.getframerate(), w.getnchannels(), w.getsampwidth()) != (RATE, 1, 2):
                raise SystemExit(f"unexpected audio format from Google: {w.getparams()}")
            data = w.readframes(w.getnframes())
    return np.frombuffer(data[:len(data) // 2 * 2], dtype="<i2")


def speak(text, model, voice, style):
    """One ordinary request, answered at once."""
    for _ in range(3):
        a = samples_of(call("POST", f"/v1beta/models/{model}:generateContent", json=request_body(text, voice, style)).json())
        if a is not None and len(a):
            return a
    raise SystemExit(f"Google returned no audio for: {text[:80]}")


def library(language="fa-IR"):
    got = call("GET", "/v1beta/voices", params={"language_code": language, "page_size": 50}).json().get("voices") or []
    pick = lambda v, *names: next((str(v[n]) for n in names if v.get(n)), "")
    rows = [{"id": pick(v, "id"), "name": pick(v, "display_name", "displayName"), "gender": pick(v, "gender"), "pitch": pick(v, "pitch"),
             "description": pick(v, "description")} for v in got]
    return [r for r in rows if r["id"] and r["id"] not in GENERAL]


def submit_batch(pieces, model, style, title):
    lines = "".join(json.dumps({"key": f"part-{i}", "request": request_body(p["text"], p["voice"], style)}, ensure_ascii=False) + "\n"
                    for i, p in enumerate(pieces)).encode()
    start = call("POST", "/upload/v1beta/files", json={"file": {"display_name": title}},
                 headers={"X-Goog-Upload-Protocol": "resumable", "X-Goog-Upload-Command": "start",
                          "X-Goog-Upload-Header-Content-Length": str(len(lines)), "X-Goog-Upload-Header-Content-Type": "application/jsonl"})
    up = call("POST", start.headers["x-goog-upload-url"], data=lines,
              headers={"X-Goog-Upload-Offset": "0", "X-Goog-Upload-Command": "upload, finalize", "Content-Type": "application/jsonl"}).json()
    return call("POST", f"/v1beta/models/{model}:batchGenerateContent",
                json={"batch": {"display_name": title, "input_config": {"file_name": up["file"]["name"]}}}).json()["name"]


def batch_state(name):
    """(state, results file). The REST API says BATCH_STATE_SUCCEEDED, the SDKs JOB_STATE_SUCCEEDED."""
    job = call("GET", f"/v1beta/{name}").json()
    meta = job.get("metadata") or {}
    state = re.sub(r"^(?:BATCH|JOB)_STATE_", "", meta.get("state") or job.get("state") or "")
    file = (job.get("response") or {}).get("responsesFile") or (meta.get("output") or {}).get("responsesFile") \
        or (job.get("dest") or {}).get("fileName") or ""
    if state in ("FAILED", "CANCELLED", "EXPIRED"):
        raise SystemExit(f"the batch ended as {state}: {json.dumps(job.get('error') or {})[:300]}")
    return state, file


def batch_audio(file, count, folder):
    """Save each answer as part-N.pcm; answers may come in any order. Returns the numbers that have no audio."""
    folder.mkdir(parents=True, exist_ok=True)
    r = call("GET", f"/download/v1beta/{file}:download", params={"alt": "media"}, stream=True)
    for line in r.iter_lines(chunk_size=1 << 20):
        if not line.strip():
            continue
        item = json.loads(line)
        m = re.fullmatch(r"part-(\d+)", item.get("key", ""))
        a = samples_of(item.get("response") or {}) if m and int(m.group(1)) < count else None
        if a is not None and len(a):
            (folder / f"part-{m.group(1)}.pcm").write_bytes(a.tobytes())
    return [i for i in range(count) if not (folder / f"part-{i}.pcm").exists()]


# ---------------------------------------------------------------------------
# Sound


def levels(a, step=240):
    """The loudness of every 10 ms, as a fraction of full scale (RMS)."""
    frames = a[:len(a) // step * step].reshape(-1, step).astype(np.float64)
    return (np.sqrt((frames ** 2).mean(axis=1)) / 32768).tolist()


def pauses(level, floor, shortest=12):
    """Runs of at least `shortest` quiet frames: [(first, last + 1)] in units of 10 ms."""
    out, start = [], None
    for i, v in enumerate(level + [1.0]):
        if v < floor and start is None:
            start = i
        elif v >= floor and start is not None:
            if i - start >= shortest:
                out.append((start, i))
            start = None
    return out


def quiet_floor(level):
    loud = sorted(level)[int(len(level) * 0.9)] if level else 0.1
    return max(0.0008, loud * 0.05)


def trimmed(a, before=0.12, after=0.3):
    """Without the silence at both ends, except a little."""
    level = levels(a)
    floor = quiet_floor(level)
    loud = [i for i, v in enumerate(level) if v >= floor]
    if not loud:
        return a
    return a[max(0, int((loud[0] / 100 - before) * RATE)):int(((loud[-1] + 1) / 100 + after) * RATE)]


def loudness(a):
    out = subprocess.run(["ffmpeg", "-hide_banner", "-f", "s16le", "-ar", str(RATE), "-ac", "1", "-i", "-", "-af", "ebur128=framelog=quiet",
                          "-f", "null", "-"], input=a.tobytes(), capture_output=True).stderr.decode()
    m = re.findall(r"I:\s+(-?[\d.]+) LUFS", out)
    return float(m[-1]) if m else None


def evened(a):
    """The same loudness for every piece, without clipping."""
    now = loudness(a)
    if now is None or now < -60:
        return a
    peak = max(1, int(np.abs(a.astype(np.int32)).max()))
    return (a * min(10 ** ((LOUDNESS - now) / 20), 31000 / peak)).astype("<i2")


def line_times(a, texts):
    """Where each line of a piece begins and ends, in seconds. Lines are separated by blank lines in the text sent, so the
    voice pauses between them: choose, among the pauses, those that leave every line a length that fits its text."""
    level = levels(a)
    total, n = len(level), len(texts)
    size = [max(1, len(t)) for t in texts]
    if n == 1:
        return [(0.0, len(a) / RATE)]
    gaps = [(s, e) for s, e in pauses(level, quiet_floor(level)) if s > 0 and e < total]
    if len(gaps) < n - 1:  # too few pauses: share the time out by the number of letters
        at, out = 0, []
        for s in size:
            out.append((at / sum(size) * len(a) / RATE, (at + s) / sum(size) * len(a) / RATE))
            at += s
        return out
    speech = lambda b, e: e - b - sum(max(0, min(e, y) - max(b, x)) for x, y in gaps)
    per = max(1e-6, speech(0, total) / sum(size))  # frames of speech for one letter
    # best[k][g]: the least misfit when line k ends at pause g
    best = [{-1: (0.0, None)}]
    for k in range(n - 1):
        row = {}
        for g in range(k, len(gaps) - (n - 2 - k)):
            options = []
            for h, (cost, _) in best[-1].items():
                if h < g:
                    b = gaps[h][1] if h >= 0 else 0
                    want = per * size[k]
                    got = max(1, speech(b, gaps[g][0]))
                    options.append((cost + math.log(got / want) ** 2 * math.sqrt(size[k]) - 0.004 * min(120, gaps[g][1] - gaps[g][0]), h))
            if options:
                row[g] = min(options)
        best.append(row)
    ends = []
    for g, (cost, _) in best[-1].items():
        got = max(1, speech(gaps[g][1], total))
        ends.append((cost + math.log(got / (per * size[-1])) ** 2 * math.sqrt(size[-1]), g))
    g = min(ends)[1]
    chosen = []
    for k in range(n - 1, 0, -1):
        chosen.append(g)
        g = best[k][g][1]
    chosen.reverse()
    out, b = [], 0.0
    for g in chosen:
        out.append((b, gaps[g][0] / 100 + 0.05))
        b = max(0.0, gaps[g][1] / 100 - 0.05)
    return out + [(b, len(a) / RATE)]


def with_heading_pauses(a, kinds, times):
    """Lengthen the pause after a heading where the voice hurried on; the lines after it move along."""
    out, at, shift, moved = [], 0, 0.0, []
    for k, (b, e) in enumerate(times):
        moved.append((b + shift, e + shift))
        short = AFTER.get(kinds[k], 0) - (times[k + 1][0] - e) if k + 1 < len(times) else 0
        if short > 0.02:
            cut = int((e + times[k + 1][0]) / 2 * RATE)
            out += [a[at:cut], np.zeros(int(short * RATE), dtype="<i2")]
            at, shift = cut, shift + int(short * RATE) / RATE
    return np.concatenate(out + [a[at:]]), moved


def own_sound(seg):
    """The chime and the silences, made by eleven_narrate.py, as samples."""
    if seg["type"] == "silence":
        return np.zeros(int(seg["seconds"] * RATE), dtype="<i2")
    raw = subprocess.run(["ffmpeg", "-v", "error", "-i", str(en.sound_file(seg)), "-f", "s16le", "-ar", str(RATE), "-ac", "1", "-"],
                         capture_output=True, check=True).stdout
    return np.frombuffer(raw, dtype="<i2")


# ---------------------------------------------------------------------------
# A chapter


def plan(path, voices):
    """The chapter's segments, as eleven_narrate.py plans them, and the pieces of speech to ask Google for."""
    en.MAX_SEGMENT, en.TARGET_SEGMENT = LONGEST, PIECE
    en.VOICES = {"main": voices[0], "second": voices[1] if len(voices) > 1 else voices[0]}
    title, segs, markers = en.plan_chapter(path)
    pieces = [{"text": en.seg_text(s), "voice": en.VOICES[s["role"]], "role": s["role"]} for s in segs if s["type"] == "speech"]
    return title, segs, markers, pieces


def misfits(pieces, folder):
    """Pieces read much faster or slower than the same voice usually reads: words may be missing or repeated."""
    pace = [len(p["text"]) / max(0.1, (folder / f"part-{i}.pcm").stat().st_size / 2 / RATE) for i, p in enumerate(pieces)]
    usual = {v: statistics.median([x for x, p in zip(pace, pieces) if p["voice"] == v and len(p["text"]) > 60] or pace)
             for v in {p["voice"] for p in pieces}}
    return [(i, round(x / usual[p["voice"]], 2)) for i, (x, p) in enumerate(zip(pace, pieces))
            if not (0.72 if len(p["text"]) > 60 else 0.4) < x / usual[p["voice"]] < (1.3 if len(p["text"]) > 60 else 2.2)]


def build(path, job, folder, out):
    """Join the pieces into the chapter: one MP3 in the site's format, and its read-along times."""
    title, segs, markers, pieces = plan(path, job["voices"])
    if hashlib.sha1("\n".join(p["text"] for p in pieces).encode()).hexdigest() != job["text_sha1"]:
        raise SystemExit("the chapter's text has changed since it was sent; send it again")
    retaken = []
    for i in batch_missing(pieces, folder):
        (folder / f"part-{i}.pcm").write_bytes(speak(pieces[i]["text"], job["model"], pieces[i]["voice"], job["style"]).tobytes())
        retaken.append(i)
    odd = misfits(pieces, folder)
    for i, off in odd:  # one more take; keep the one whose length fits better
        old = (folder / f"part-{i}.pcm").read_bytes()
        (folder / f"part-{i}.pcm").write_bytes(speak(pieces[i]["text"], job["model"], pieces[i]["voice"], job["style"]).tobytes())
        again = dict(misfits(pieces, folder)).get(i)
        if again and abs(math.log(again)) >= abs(math.log(off)):
            (folder / f"part-{i}.pcm").write_bytes(old)
        else:
            retaken.append(i)
    out.mkdir(parents=True, exist_ok=True)
    joined = folder / "joined.wav"
    clock, starts, lines, spans, part, used = 0, {}, [], [], 0, 0
    with wave.open(str(joined), "wb") as w:
        w.setparams((1, 2, RATE, 0, "NONE", ""))
        for i, s in enumerate(segs):
            if i and s["type"] == segs[i - 1]["type"] == "speech":  # each piece is trimmed, so the voice's own pause is not there
                hush = np.zeros(int(max(JOIN, AFTER.get(segs[i - 1]["lines"][-1][0], 0)) * RATE), dtype="<i2")
                w.writeframes(hush.tobytes())
                clock += len(hush)
            starts[i] = clock / RATE
            if s["type"] != "speech":
                a = own_sound(s)
            else:
                a = np.fromfile(folder / f"part-{part}.pcm", dtype="<i2")
                used += len(a) / RATE
                a = evened(trimmed(a))
                texts = [en.spoken(t) for _, t in s["lines"]]
                a, times = with_heading_pauses(a, [k for k, _ in s["lines"]], line_times(a, texts))
                spans.append({"chunk": len(spans) + 1, "voice": s["role"], "begin": round(clock / RATE, 3), "end": round((clock + len(a)) / RATE, 3),
                              "lines": [len(lines), len(lines) + len(texts)]})
                for (kind, text), (b, e) in zip(s["lines"], times):
                    lines.append({"kind": kind, "text": text, "begin": round(clock / RATE + b, 3), "end": round(clock / RATE + e, 3), "voice": s["role"]})
                part += 1
            w.writeframes(a.tobytes())
            clock += len(a)
    end = clock / RATE
    n = int(path.stem[:2])
    meta = folder / "meta.txt"
    tags = en.ffmetadata(n, title, [(t, starts[i]) for t, i in markers], end)
    names = " and ".join(dict.fromkeys(job["voices"]))
    meta.write_text(re.sub(r"(?m)^comment=.*$", f"comment=Narrated with Google Gemini TTS ({job['model']}); voices {names}.", tags), encoding="utf-8")
    mp3 = out / f"{path.stem}.mp3"
    en.ffmpeg("-i", str(joined), "-i", str(meta), "-map", "0:a", "-map_metadata", "1", "-map_chapters", "1", *en.WEB, "-id3v2_version", "3", str(mp3))
    sync = {"file": mp3.name, "title": title, "duration": round(en.duration(mp3), 3),
            "narration": {"engine": "Google", "model": job["model"], "voices": en.VOICES, "style": job["style"], "edition": "v2"},
            "lines": lines, "segments": spans}
    en.write_sync(out / "sync" / f"{path.stem}.json", sync)
    chars = sum(len(p["text"]) for p in pieces)
    left = [{"piece": i + 1, "pace": off, "text": pieces[i]["text"][:160]} for i, off in misfits(pieces, folder)]
    report = {"chapter": n, "minutes": round(end / 60, 1), "pieces": len(pieces), "characters": chars, "model": job["model"], "voices": job["voices"],
              "style": job["style"], "batch": job["batch"], "usd": round(price(job["model"], chars, used, job["batch"]), 2),
              "made_again": sorted(i + 1 for i in set(retaken)), "listen_to": left}
    save(out / "report.json", report)
    print(json.dumps(report, ensure_ascii=False, indent=1))


def batch_missing(pieces, folder):
    return [i for i in range(len(pieces)) if not (folder / f"part-{i}.pcm").exists()]


def save(path, data):
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(data, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")


def chapter_text(args):
    path = Path(args.text) if args.text else next(iter(sorted(en.NARRATION.glob(f"{int(args.chapter):02d}-*.txt"))), None)
    if not path or not path.exists():
        raise SystemExit(f"there is no speech text for chapter {args.chapter} in {en.NARRATION}")
    return path


def start(args, batch):
    path, out = chapter_text(args), Path(args.out)
    title, _, _, pieces = plan(path, args.voices)
    chars = sum(len(p["text"]) for p in pieces)
    print(f"chapter {path.stem[:2]}: {len(pieces)} pieces, {chars:,} characters, about {chars / CHARS_PER_SECOND / 60:.0f} minutes, "
          f"about ${price(args.model, chars, chars / CHARS_PER_SECOND, batch):.2f}")
    job = {"chapter": int(path.stem[:2]), "text": path.name, "model": args.model, "voices": args.voices, "style": args.style, "batch": batch,
           "text_sha1": hashlib.sha1("\n".join(p["text"] for p in pieces).encode()).hexdigest()}
    if batch:
        job["name"] = submit_batch(pieces, args.model, args.style, f"epis fa {path.stem[:2]}")
        save(out / "job.json", job)
        print(f"sent to Google as {job['name']}")
        return
    folder = out / "pieces"
    folder.mkdir(parents=True, exist_ok=True)
    for i, p in enumerate(pieces):
        if not (folder / f"part-{i}.pcm").exists():
            (folder / f"part-{i}.pcm").write_bytes(speak(p["text"], args.model, p["voice"], args.style).tobytes())
            print(f"  piece {i + 1} of {len(pieces)}", flush=True)
    build(path, job, folder, out)


def collect(args):
    out = Path(args.out)
    job = json.loads((out / "job.json").read_text(encoding="utf-8"))
    args.chapter = job["chapter"]
    path, until = chapter_text(args), time.time() + args.wait * 60
    while True:
        state, file = batch_state(job["name"])
        if state == "SUCCEEDED":
            break
        if time.time() > until:
            print(f"Google is still working on it ({state}); collect it later")
            sys.exit(3)
        time.sleep(args.every)
    _, _, _, pieces = plan(path, job["voices"])
    folder = out / "pieces"
    missing = batch_audio(file, len(pieces), folder)
    print(f"collected {len(pieces) - len(missing)} of {len(pieces)} pieces")
    build(path, job, folder, out)
    (out / "job.json").rename(out / "job-done.json")


def samples(args):
    """The test text in each voice, and in a second model for the voices named in --also-lite."""
    out, text = Path(args.out), args.test_text or SAMPLE
    rows, seen = [], {v["id"]: v for v in library()}
    voices = args.voices + [v for v in seen if args.persian and v not in args.voices]
    for model, names in ((args.model, voices), ("gemini-3.8-flash-lite-tts", args.also_lite)):
        for v in names:
            a = evened(trimmed(speak(text, model, v, args.style)))
            name = f"{v}{'-lite' if 'lite' in model else ''}.mp3"
            out.mkdir(parents=True, exist_ok=True)
            subprocess.run(["ffmpeg", "-v", "error", "-y", "-f", "s16le", "-ar", str(RATE), "-ac", "1", "-i", "-", "-c:a", "libmp3lame", "-b:a", "64k",
                            str(out / name)], input=a.tobytes(), check=True)
            rows.append({"voice": v, "model": model, "file": name, "seconds": round(len(a) / RATE, 1), **{k: x for k, x in seen.get(v, {}).items() if k != "id"}})
            print(f"  {name}: {rows[-1]['seconds']} s", flush=True)
    save(out / "samples.json", {"text": text, "style": args.style, "samples": rows,
                                "usd": round(sum(price(r["model"], len(text), r["seconds"], False) for r in rows), 3)})


def retake(args):
    """Read single pieces of a chapter again (numbered from 1, as in the sync file), a few takes each, to choose from."""
    path, out = chapter_text(args), Path(args.out)
    _, segs, _, pieces = plan(path, args.voices)
    speech, rows = [s for s in segs if s["type"] == "speech"], []
    out.mkdir(parents=True, exist_ok=True)
    for n in args.pieces:
        p, lines = pieces[n - 1], speech[n - 1]["lines"]
        for take in range(1, args.takes + 1):
            a = evened(trimmed(speak(p["text"], args.model, p["voice"], args.style)))
            a, times = with_heading_pauses(a, [k for k, _ in lines], line_times(a, [en.spoken(t) for _, t in lines]))
            name = f"piece-{n:03d}-take-{take}.flac"
            subprocess.run(["ffmpeg", "-v", "error", "-y", "-f", "s16le", "-ar", str(RATE), "-ac", "1", "-i", "-", str(out / name)],
                           input=a.tobytes(), check=True)
            rows.append({"piece": n, "take": take, "file": name, "seconds": round(len(a) / RATE, 2), "voice": p["voice"],
                         "times": [[round(b, 3), round(e, 3)] for b, e in times]})
            print(f"  {name}: {rows[-1]['seconds']} s", flush=True)
    save(out / "samples.json", {"chapter": int(path.stem[:2]), "takes": rows, "usd": round(sum(
        price(args.model, len(pieces[r["piece"] - 1]["text"]), r["seconds"], False) for r in rows), 3)})


def missing_pauses(args):
    """The places where the voice hurried on after a heading, or where two pieces of one voice meet without a pause, as a list of
    changes for `patch` (DIR/pauses.json). First correct the lines' times with listen_check.py --fix-times."""
    out = Path(args.out)
    mp3 = next(iter(sorted(out.glob("[01][0-9]-*.mp3"))))
    sync = json.loads((out / "sync" / f"{mp3.stem}.json").read_text(encoding="utf-8"))
    sound = np.frombuffer(subprocess.run(["ffmpeg", "-v", "error", "-i", str(mp3), "-f", "s16le", "-ar", str(RATE), "-ac", "1", "-"],
                                         capture_output=True, check=True).stdout, dtype="<i2")
    joints = {b["lines"][0] for a, b in zip(sync["segments"], sync["segments"][1:]) if b["begin"] - a["end"] < 0.01}
    changes = []
    for k, (x, y) in enumerate(zip(sync["lines"], sync["lines"][1:]), 1):
        want = max(AFTER.get(x["kind"], 0), JOIN if k in joints else 0)
        if not want:
            continue
        at = (x["end"] + y["begin"]) / 2
        zero = max(0.0, at - 2)
        level = levels(sound[int(zero * RATE):int((at + 2) * RATE)])
        loud = sorted(level)[int(len(level) * 0.9)]
        runs = []
        for b, e in pauses(level, max(0.004, loud * 0.06), 4):  # a breath does not end a pause
            if runs and b - runs[-1][1] < 35 and max(level[runs[-1][1]:b]) < loud * 0.3:
                runs[-1] = (runs[-1][0], e)
            else:
                runs.append((b, e))
        near = [(e - b, b, e) for b, e in runs if b - 20 <= (at - zero) * 100 <= e + 20]
        have, b, e = max(near, default=(0, 0, 0))
        if want - have / 100 < 0.15:
            continue
        lo, hi = (b, e) if near else (int((at - zero) * 100) - 15, int((at - zero) * 100) + 15)
        still = min(range(lo, hi), key=lambda i: (round(sum(level[max(0, i - 1):i + 2]), 4), abs(i - (lo + hi) / 2)))  # the quietest moment
        changes.append({"pause": round(zero + still / 100 + 0.005, 3), "seconds": round(want - have / 100, 2), "line": k,
                        "after": x["text"][-60:], "before": y["text"][:60]})
        print(f"  {changes[-1]['pause']:.2f} s: {have / 100:.2f} s of silence, {want} wanted: …{x['text'][-40:]} | {y['text'][:40]}…")
    save(out / "pauses.json", changes)
    print(f"{len(changes)} pauses to put in: {out / 'pauses.json'}")


def patch(args):
    """Change a few places in the chapter in DIR and keep the rest of its audio exactly as it is (MP3 frames are joined, not
    encoded again). CHANGES.json: [{"piece": 75, "file": "piece-075-take-2.flac", "times": [[0, 2.1], ...]}, {"cut": [1622.1, 1634.9]},
    {"pause": 981.3, "seconds": 0.8}, {"cut": [40.2, 40.9], "file": "one-word.wav"}]. All times are those of the present file.
    The result goes to DIR/patched/, with its sync file."""
    out = Path(args.out)
    mp3 = next(iter(sorted(out.glob("[01][0-9]-*.mp3"))))
    sync = json.loads((out / "sync" / f"{mp3.stem}.json").read_text(encoding="utf-8"))
    changes = json.loads(Path(args.chapter).read_text(encoding="utf-8"))
    spans = {s["chunk"]: s for s in sync["segments"]}
    new, meta = out / "patched" / mp3.name, out / "patch.meta"
    new.parent.mkdir(parents=True, exist_ok=True)
    where, hushes = [], []  # (begin, end, file or None, its seconds, the change)
    for i, c in enumerate(changes):
        if "pause" in c:
            hushes.append(out / f"hush-{i}.wav")
            with wave.open(str(hushes[-1]), "wb") as w:
                w.setparams((1, 2, RATE, 0, "NONE", ""))
                w.writeframes(bytes(2 * int(c["seconds"] * RATE)))
            where.append((c["pause"], c["pause"], hushes[-1], int(c["seconds"] * RATE) / RATE, c))
        else:
            b, e = c["cut"] if "cut" in c else (spans[c["piece"]]["begin"], spans[c["piece"]]["end"])
            f = Path(c["file"]) if "file" in c else None
            where.append((b, e, f, en.duration(f) if f else 0.0, c))
    where.sort(key=lambda w: w[:2])
    marks = json.loads(subprocess.run(["ffprobe", "-v", "error", "-show_chapters", "-show_format", "-of", "json", str(mp3)],
                                      capture_output=True, text=True, check=True).stdout)
    comment = marks["format"]["tags"].get("comment", "")

    def time_of(moved, t, begins=False):
        """The same moment in the result. What lay in a stretch that is gone now lies where the stretch began; where a pause was put
        in, a line that ends there ends before it, and a line that begins there begins after it."""
        for b, e, _, seconds, c in reversed(where):
            at = moved(b - 0.0001) + 0.0001
            if "pause" in c:
                if t > b + 0.12 or (begins and t >= b - 0.12):
                    t = max(t, b)
                elif t >= b - 0.12:
                    return min(at, moved(t))
                else:
                    continue
            elif b < t <= e:
                return at
            elif t <= b:
                continue
            exact = at + seconds + t - e  # (up to the place where the published frames take over again, a little after e)
            return moved(t) if abs(moved(t) - exact) < 0.1 else exact
        return moved(t)

    def tags(moved):
        text = en.ffmetadata(int(mp3.stem[:2]), sync["title"],
                             [(c["tags"]["title"], time_of(moved, float(c["start_time"]), True)) for c in marks["chapters"]], moved(sync["duration"]))
        return re.sub(r"(?m)^comment=.*$", lambda m: f"comment={comment}", text)

    moved, content = en.splice_frames(mp3, [w[:3] for w in where], new, tags, meta)
    lines = [dict(o, begin=round(time_of(moved, o["begin"], True), 3), end=round(time_of(moved, o["end"]), 3)) for o in sync["lines"]]
    segments = [dict(s, begin=round(time_of(moved, s["begin"], True), 3), end=round(time_of(moved, s["end"]), 3)) for s in sync["segments"]]
    for (b, _, _, seconds, c), at in zip(where, content):
        if "line" in c:  # the line (counted from 0) that begins after this pause, and the one that ends before it
            k = c["line"]
            lines[k]["begin"] = round(at + seconds + max(0.0, sync["lines"][k]["begin"] - b), 3)
            lines[k - 1]["end"] = round(min(lines[k - 1]["end"], at), 3)
            for s in segments:
                if s["lines"][0] == k:
                    s["begin"] = lines[k]["begin"]
                if s["lines"][1] == k:
                    s["end"] = lines[k - 1]["end"]
        if "piece" not in c:
            continue
        s = next(s for s in segments if s["chunk"] == c["piece"])
        s["begin"], s["end"] = round(at, 3), round(at + seconds, 3)
        for k, (b2, e2) in zip(range(*s["lines"]), c["times"]):
            lines[k].update(begin=round(at + b2, 3), end=round(at + e2, 3))
    for f in [meta, *hushes]:
        f.unlink()
    en.write_sync(new.parent / "sync" / f"{mp3.stem}.json", dict(sync, duration=round(en.duration(new), 3), lines=lines, segments=segments))
    print(f"{new}: {en.duration(new):.1f} s (was {en.duration(mp3):.1f} s)")


def estimate(args):
    path = chapter_text(args)
    chars = sum(len(p["text"]) for p in plan(path, ["Charon"])[3])
    seconds = chars / CHARS_PER_SECOND
    print(f"{path.name}: {chars:,} characters, about {seconds / 60:.0f} minutes")
    for m in PRICES:
        a, b = (price(m, chars, seconds, True, datetime.date(y, 1, 1)) for y in (2026, 2027))
        print(f"  {m}: batch ${a:.2f} until 31 December 2026, then ${b:.2f}; at once, twice that")


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("do", choices=["estimate", "voices", "samples", "submit", "collect", "now", "retake", "pauses", "patch", "run"])
    ap.add_argument("chapter", nargs="?", help="chapter number; for run the request file, for patch the list of changes")
    ap.add_argument("--voices", type=lambda s: [v.strip() for v in s.split(",") if v.strip()], default=["Charon", "Kore"])
    ap.add_argument("--also-lite", type=lambda s: [v.strip() for v in s.split(",") if v.strip()], default=[], help="samples: these voices in Flash-Lite too")
    ap.add_argument("--persian", action="store_true", help="samples: also Google's Persian voices")
    ap.add_argument("--model", choices=sorted(PRICES), default=MODEL)
    ap.add_argument("--style", default=STYLE)
    ap.add_argument("--text", help="a speech text to read instead of the chapter's file in narration/")
    ap.add_argument("--test-text", help="samples: the text to read")
    ap.add_argument("--pieces", type=lambda s: [int(n) for n in s.split(",")], default=[], help="retake: which pieces, numbered from 1")
    ap.add_argument("--takes", type=int, default=3, help="retake: how many takes of each piece")
    ap.add_argument("--out", default="google-narration")
    ap.add_argument("--wait", type=float, default=0, help="collect: minutes to wait for the batch")
    ap.add_argument("--every", type=float, default=60, help="collect: seconds between two looks")
    args = ap.parse_args()
    en.set_edition("v2")
    en.ALIASES[:] = en.load_aliases()
    if args.do == "run":  # the request's fields are the options above: {"do": "samples", "voices": ["Charon"], "persian": true}
        for k, v in json.loads(Path(args.chapter).read_text(encoding="utf-8")).items():
            if k != "id":
                setattr(args, k.replace("-", "_"), v)
        if args.do == "run":
            raise SystemExit("the request does not say what to do")
    for v in args.voices + args.also_lite:
        if not VOICE.fullmatch(v):
            raise SystemExit(f"unknown voice: {v}")
    if args.model not in PRICES:
        raise SystemExit(f"unknown model: {args.model}")
    {"estimate": estimate, "samples": samples, "collect": collect, "retake": retake, "pauses": missing_pauses, "patch": patch, "submit": lambda a: start(a, True), "now": lambda a: start(a, False),
     "voices": lambda a: print(json.dumps(library(), ensure_ascii=False, indent=1))}[args.do](args)


if __name__ == "__main__":
    main()
