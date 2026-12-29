#!/usr/bin/env python3
"""Listen to a recorded Persian chapter with a speech recogniser, and compare it with its text.

    python3 listen_check.py ../02-history-of-epistemology.mp3 ../sync/02-history-of-epistemology.json
    python3 listen_check.py MP3 SYNC --pieces 32,75     only these pieces (numbered from 1, as in the sync file)
    python3 listen_check.py MP3 SYNC --fix-times        also correct, in the sync file, when each line begins and ends

It names the places to listen to: a passage read twice, words left out, a line that was not heard. The recogniser
spells by ear, so letters that sound alike count as the same; it writes numbers as digits, often wrongly, so a
difference beside a number is not reported; nor are words the text has in Latin letters. It cannot tell vowels
(barde or borde) or a wrong tone: for those, listen. A chapter takes about a fifth of its length on two cores.

Needs ffmpeg, the packages numpy and sherpa-onnx, and the recogniser, Meta's Omnilingual ASR (300M, CTC; Apache 2.0),
about 290 MB, unpacked in a folder named by --model or $ASR_MODEL:
https://github.com/k2-fsa/sherpa-onnx/releases/download/asr-models/sherpa-onnx-omnilingual-asr-1600-languages-300M-ctc-v2-int8-2026-02-05.tar.bz2"""
import argparse
import difflib
import json
import os
import re
import subprocess
import sys
import time
from pathlib import Path

import numpy as np

import eleven_narrate as en

RATE = 16000
MARKS = re.compile("[\u064b-\u0652\u0670\u0640\u200c]")
ALIKE = str.maketrans("ثصذضظطغحأإآؤئيىكۀة", "سسزززتقهاااویییکهه")
DIGITS = str.maketrans("۰۱۲۳۴۵۶۷۸۹٠١٢٣٤٥٦٧٨٩", "01234567890123456789")
LATIN = re.compile(r"[A-Za-z\u00c0-\u024f\u0370-\u03ff\u1e00-\u1fff][A-Za-z\u00c0-\u024f\u0370-\u03ff\u1e00-\u1fff .,'’-]*")
LONGEST = 26.0   # seconds of audio the recogniser is given at once
RUN = 6          # letters: a shorter difference is the recogniser's spelling


def letters(text):
    """Persian letters only, with those that sound alike written the same."""
    return re.sub(r"[^\u0621-\u06cc]", "", MARKS.sub("", text.replace("هٔ", "ه")).translate(ALIKE)).translate({ord(c): None for c in "ء؟،؛"})


def audio(path):
    raw = subprocess.run(["ffmpeg", "-v", "error", "-i", str(path), "-f", "s16le", "-ar", str(RATE), "-ac", "1", "-"], capture_output=True, check=True)
    return np.frombuffer(raw.stdout, dtype="<i2").astype(np.float32) / 32768


def pauses(a, shortest=0.12):
    """The quiet stretches of a piece: [(begin, end)] in seconds."""
    n = RATE // 100
    level = np.sqrt((a[:len(a) // n * n].reshape(-1, n) ** 2).mean(axis=1) + 1e-12)
    quiet = level < max(0.0012, float(np.percentile(level, 90)) * 0.05)
    out, start = [], None
    for i, q in enumerate(list(quiet) + [False]):
        if q and start is None:
            start = i
        elif not q and start is not None:
            if i - start >= shortest * 100:
                out.append((start / 100, i / 100))
            start = None
    return out


def windows(a, quiet):
    """The piece in stretches the recogniser can take, cut at the longest pause in reach."""
    out, b, end = [], 0.0, len(a) / RATE
    while end - b > LONGEST:
        near = [(e - s, (s + e) / 2) for s, e in quiet if b + 10 < (s + e) / 2 < b + LONGEST]
        cut = max(near)[1] if near else b + LONGEST
        out.append((b, cut))
        b = cut
    return out + [(b, end)]


class Ear:
    def __init__(self, folder, threads):
        import sherpa_onnx
        model = next(iter(sorted(Path(folder).rglob("*.onnx"))), None)
        if not model:
            raise SystemExit(f"no recogniser in {folder}; see the top of this file")
        self.rec = sherpa_onnx.OfflineRecognizer.from_omnilingual_asr_ctc(model=str(model), tokens=str(model.parent / "tokens.txt"), num_threads=threads)

    def hear(self, a, begin, end):
        """[(letter, seconds, whether a number is near)] for one stretch of a piece."""
        silence = np.zeros(int(0.35 * RATE), dtype=np.float32)
        s = self.rec.create_stream()
        s.accept_waveform(RATE, np.concatenate([silence, a[int(max(0, begin) * RATE):int(end * RATE)], silence]))
        self.rec.decode_stream(s)
        tokens = [str(t).translate(DIGITS) for t in s.result.tokens]
        number = [any(any(c.isdigit() for c in t) for t in tokens[max(0, i - 3):i + 4]) for i in range(len(tokens))]
        return [(c, max(0, begin) + at - 0.35, n) for t, at, n in zip(tokens, s.result.timestamps, number) for c in letters(t)]


def compare(ear, a, texts):
    """What differs between a piece and its lines, how much of each line was heard, and when: (notes, heard, spans)."""
    quiet = pauses(a)
    heard = [x for b, e in windows(a, quiet) for x in ear.hear(a, b, e)]
    lines, latin, at = [letters(t) for t in texts], {}, 0
    for text, line in zip(texts, lines):
        for m in LATIN.finditer(text):  # where the text has a word in Latin letters, and how long it is
            latin[at + len(letters(text[:m.start()]))] = len(m.group())
        at += len(line)
    want, got = "".join(lines), "".join(c for c, _, _ in heard)
    when, notes = {}, []
    for op, i1, i2, j1, j2 in difflib.SequenceMatcher(None, want, got, autojunk=False).get_opcodes():
        if op == "equal":
            when.update({i1 + k: heard[j1 + k][1] for k in range(i2 - i1)})
            continue
        near_number = any(n for _, _, n in heard[max(0, j1 - 2):j2 + 2])
        foreign = max((size for i, size in latin.items() if i1 - 4 <= i <= i2 + 4), default=0)
        less, more = (i2 - i1) - (j2 - j1), (j2 - j1) - (i2 - i1)
        if more >= RUN and more > foreign * 1.6 + (12 if near_number else 0):
            said = got[j1:j2]
            twice = difflib.SequenceMatcher(None, want[max(0, i1 - len(said)):i1], said, autojunk=False).ratio() > 0.7 \
                or difflib.SequenceMatcher(None, want[i2:i2 + len(said)], said, autojunk=False).ratio() > 0.7
            notes.append((heard[j1][1], "read twice" if twice else "not in the text", said))
        if less >= RUN and not near_number and not foreign:
            notes.append((heard[j1][1] if j1 < len(heard) else len(a) / RATE, "left out", want[i1:i2]))
    part, spans, at = [], [], 0
    for line in lines:
        hits = [i for i in range(at, at + len(line)) if i in when]
        part.append(len(hits) / max(1, len(line)))
        spans.append((when[hits[0]] - 0.07 * (hits[0] - at), when[hits[-1]] + 0.07 * (at + len(line) - hits[-1])) if hits else None)
        at += len(line)
    return notes, part, spans, quiet


def refined(times, spans, part, quiet, length):
    """Better times for the lines of a piece: each border goes to the pause between what was heard before and after it."""
    out = [list(t) for t in times]
    for i in range(len(times) - 1):
        if min(part[i], part[i + 1]) < 0.3:  # (a line that is mostly a year is heard as digits)
            continue
        before, after = spans[i][1], spans[i + 1][0]
        if after < before - 0.5:
            continue
        near = [(e - s, s, e) for s, e in quiet if min(before, after) - 0.25 < (s + e) / 2 < max(before, after) + 0.25]
        if near:
            _, s, e = max(near)
            out[i][1], out[i + 1][0] = s + 0.05, e - 0.05
        else:  # the voice went straight on
            out[i][1] = out[i + 1][0] = (before + after) / 2
    for i, (b, e) in enumerate(out):  # a border that could not be placed must not cross its neighbours
        b = max(b, out[i - 1][1] - 0.1 if i else 0.0)
        out[i] = [b, min(length, max(e, b + 0.1))]
    return out


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("mp3", type=Path)
    ap.add_argument("sync", type=Path)
    ap.add_argument("--pieces", type=lambda s: [int(n) for n in s.split(",")], default=[])
    ap.add_argument("--fix-times", action="store_true")
    ap.add_argument("--model", default=os.environ.get("ASR_MODEL", "asr-model"))
    ap.add_argument("--threads", type=int, default=os.cpu_count())
    ap.add_argument("--report", type=Path, help="write the findings and the lines' times here too (JSON)")
    args = ap.parse_args()
    en.set_edition("v2")
    en.ALIASES[:] = en.load_aliases()
    ear, sound = Ear(args.model, args.threads), audio(args.mp3)
    sync = json.loads(args.sync.read_text(encoding="utf-8"))
    found, moved, shares, started = [], 0, [], time.time()
    clock = lambda s: f"{int(s // 3600)}:{int(s // 60 % 60):02d}:{s % 60:04.1f}"
    for piece in sync["segments"]:
        if args.pieces and piece["chunk"] not in args.pieces:
            continue
        lines, zero = sync["lines"][slice(*piece["lines"])], piece["begin"]
        a = sound[int(zero * RATE):int(piece["end"] * RATE)]
        texts = [en.spoken(x["text"]) for x in lines]
        notes, part, spans, quiet = compare(ear, a, texts)
        times = refined([(x["begin"] - zero, x["end"] - zero) for x in lines], spans, part, quiet, len(a) / RATE)
        for k, (x, share) in enumerate(zip(lines, part)):  # a short line, a title say, is often heard only by itself
            line = letters(texts[k])
            if share < 0.7 and len(line) >= 3:
                alone = "".join(c for c, _, _ in ear.hear(a, times[k][0] - 0.2, times[k][1] + 0.2))
                part[k] = max(share, difflib.SequenceMatcher(None, line, alone, autojunk=False).ratio())
                notes = [n for n in notes if not (n[1] == "left out" and n[2] in line + letters("".join(texts[k + 1:k + 2])))]
                if part[k] < 0.6:
                    notes.append((times[k][0], "not heard", x["text"]))
        shares += [(len(letters(t)), p) for t, p in zip(texts, part)]
        for at, what, text in sorted(notes):
            found.append({"piece": piece["chunk"], "at": round(zero + at, 1), "what": what, "text": text})
            print(f"  piece {piece['chunk']}, {clock(zero + at)}: {what}: {text[:110]}", flush=True)
        for x, (b, e) in zip(lines, times):
            moved += abs(x["begin"] - zero - b) > 0.3
            x["begin"], x["end"] = round(zero + b, 3), round(zero + e, 3)
    total = sum(n for n, _ in shares) or 1
    print(f"{args.mp3.name}: {sum(n * p for n, p in shares) / total:.1%} of the letters heard, {len(found)} places to listen to, "
          f"{moved} of {len(shares)} lines begin more than 0.3 s from their mark ({time.time() - started:.0f} s)")
    if args.fix_times:
        en.write_sync(args.sync, sync)
        print(f"times corrected in {args.sync}")
    if args.report:
        args.report.write_text(json.dumps({"found": found, "lines": sync["lines"]}, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")


if __name__ == "__main__":
    sys.exit(main())
