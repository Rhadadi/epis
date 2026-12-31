#!/usr/bin/env python3
"""How was each word of a recorded Persian chapter said? listen_check.py finds words that are missing or repeated; it cannot
tell barde from borde. This one listens for the sounds, vowels included, and lays them on the words of the text.

    python3 say_check.py ../05-the-nature-of-knowledge.mp3 ../sync/05-the-nature-of-knowledge.json --model DIR
    python3 say_check.py MP3 SYNC --model DIR --new ../sync/04-*.json     list only words that chapter 4 does not have

It prints two things:

1. words whose vowel is written in the text (بُردن، خِرَد) and was heard as another vowel, with the time to listen to;
2. every word with the ways it was heard, frequent words first (into MP3's name + .words.txt, or --list FILE). Read through
   it: a wrong reading stands out (بَرده heard as "borde"). The sound ā is often written o, and a final d as t; that is the
   listener's spelling, not a mistake of the voice.

One hearing is not proof: the listener errs too. A word from the first list was heard wrongly in three different cuttings of
the audio; for one from the second list, listen yourself before having it read again.

Needs ffmpeg and the packages numpy, torch and transformers, and the model facebook/wav2vec2-lv-60-espeak-cv-ft from Hugging
Face (Apache 2.0, 1.3 GB), in a folder named by --model or $SAY_MODEL. On two cores a chapter takes about a quarter of its
length. --keep FILE keeps what was heard, so a second look at the same recording takes seconds."""
import argparse
import collections
import json
import os
import re
import subprocess
import sys
from pathlib import Path

import numpy as np

import eleven_narrate as en

RATE = 16000
MARKS = re.compile("[\u064b-\u0652\u0670\u0640]")
WORD = re.compile("[\u0621-\u06cc\u0654\u064b-\u0652\u0670\u200c]+|[A-Za-z]+")
SHORT = {"\u064e": "a", "\u064f": "o", "\u0650": "e"}
# the listener's phonetic letters, in a plainer spelling
PLAIN = {"ɑ": "ā", "ɔ": "ā", "ɒ": "ā", "æ": "a", "ɐ": "a", "ʌ": "a", "ɛ": "e", "ə": "e", "ɪ": "i", "ᵻ": "e", "ʊ": "u", "y": "u", "ø": "e",
         "œ": "o", "ɨ": "i", "eɪ": "ey", "aɪ": "ay", "ɔɪ": "oy", "oɪ": "oy", "aʊ": "aw", "oʊ": "ow", "dʒ": "j", "tʃ": "č", "ʃ": "š", "ʒ": "ž",
         "ɡ": "g", "ɣ": "q", "ʁ": "q", "χ": "x", "j": "y", "ɾ": "r", "ɹ": "r", "ŋ": "n", "ʔ": "'", "w": "v", "β": "v", "ʋ": "v", "ts": "s", "θ": "s",
         "ð": "z", "dz": "z", "ç": "h", "c": "k", "ɟ": "g", "ɲ": "n", "ʂ": "š", "ʐ": "ž", "tɕ": "č", "dʑ": "j", "ɕ": "š", "ʑ": "ž", "ħ": "h", "ʕ": "'",
         "ɭ": "l", "ɫ": "l", "ʎ": "l"}
VOWELS = set("aāeiou")
SOUND = dict(zip("بپتطثسصجچحهخدذزضظرژشغقفکكگلمن", "b p t t s s s j č h h x d z z z z r ž š q q f k k g l m n".split()))
CLOSE = [set("bp"), set("td"), set("kgq"), set("sz"), set("šžčj"), set("xhq"), set("fv"), set("nm"), set("lr")]
SILENT = "عءئأؤ"


def plain(sound):
    s = re.sub("[ʲʰˤ.\u0303\u032a]", "", sound)
    return PLAIN.get(s, PLAIN.get(s.replace("ː", ""), s.replace("ː", "")))


def letters(word):
    """The letters of a word that are said or can be, each with the short vowel written on it."""
    out = []
    for c in word.replace("هٔ", "ه").replace("ۀ", "ه"):
        if c in SOUND or c in "اآویي" + SILENT:
            out.append([c, ""])
        elif c in SHORT and out:
            out[-1][1] = SHORT[c]
    return out


def misfit(c, sound, last):
    """How badly a sound fits a letter: 0 for a perfect fit."""
    vowel = sound[0] in VOWELS
    if c in SOUND:
        if sound == SOUND[c] or (c == "ه" and last and sound in ("e", "a")):
            return 0
        return 1.6 if vowel else 0.5 if any(sound in g and SOUND[c] in g for g in CLOSE) else 1.2
    if c in "اآ":
        return 0 if sound == "ā" or (c == "ا" and vowel and sound not in ("i", "u")) else 0.25 if vowel else 1.4
    if c == "و":
        return 0 if sound in ("v", "u", "o") else 0.4 if vowel else 1.2
    if c in "یي":
        return 0 if sound in ("i", "y", "ey", "ay") else 0.3 if vowel else 1.2
    return 0 if sound == "'" else 0.15 if vowel or sound == "y" else 1.2


def lay(words, sounds):
    """Lay the sounds on the letters of the words, in order: for every word its sounds, and for every letter its sound (or None)."""
    row = [(w, k, c, k == len(t) - 1) for w, t in enumerate(words) for k, (c, _) in enumerate(t)]
    n, m = len(row), len(sounds)
    cost = np.full((n + 1, m + 1), 1e9)
    step = np.zeros((n + 1, m + 1), dtype=np.int8)
    cost[0, 0] = 0
    extra = [0.12 if s[0] in VOWELS or s == "'" else 0.8 for s in sounds]
    for i in range(n + 1):
        for j in range(m + 1):
            d = cost[i, j]
            if j < m and d + extra[j] < cost[i, j + 1]:
                cost[i, j + 1], step[i, j + 1] = d + extra[j], 1
            if i < n:
                _, _, c, last = row[i]
                gone = 0.1 if c in SILENT else 0.35 if c not in SOUND or (c == "ه" and last) else 0.75
                if d + gone < cost[i + 1, j]:
                    cost[i + 1, j], step[i + 1, j] = d + gone, 2
                if j < m and d + misfit(c, sounds[j], last) <= cost[i + 1, j + 1]:
                    cost[i + 1, j + 1], step[i + 1, j + 1] = d + misfit(c, sounds[j], last), 3
    of_word, of_letter = [[] for _ in words], [[None] * len(t) for t in words]
    i, j = n, m
    while i or j:
        if step[i, j] == 1:
            j -= 1
            of_word[row[i - 1][0] if i else 0].insert(0, j)
        elif step[i, j] == 2:
            i -= 1
        else:
            i, j = i - 1, j - 1
            of_word[row[i][0]].insert(0, j)
            of_letter[row[i][0]][row[i][1]] = j
    return of_word, of_letter


class Ear:
    def __init__(self, folder, threads):
        import torch
        from transformers import Wav2Vec2FeatureExtractor, Wav2Vec2ForCTC
        torch.set_num_threads(threads)
        self.torch, self.names = torch, {v: k for k, v in json.loads((Path(folder) / "vocab.json").read_text(encoding="utf-8")).items()}
        self.features, self.model = Wav2Vec2FeatureExtractor.from_pretrained(folder), Wav2Vec2ForCTC.from_pretrained(folder).eval()

    def hear(self, a, begin, end):
        """[(sound, seconds)] for one stretch; a long one is cut at its quietest moments."""
        cuts, out = [max(0.0, begin)], []
        while end - cuts[-1] > 22:
            b = cuts[-1] + 12
            part = a[int(b * RATE):int((cuts[-1] + 22) * RATE)]
            level = np.convolve(np.sqrt((part[:len(part) // 800 * 800].reshape(-1, 800) ** 2).mean(axis=1)), np.ones(5) / 5, "same")
            cuts.append(b + (int(np.argmin(level)) * 800 + 400) / RATE)
        for b, e in zip(cuts, [*cuts[1:], end]):
            x = self.features(a[int(b * RATE):int(e * RATE)], sampling_rate=RATE, return_tensors="pt").input_values
            with self.torch.no_grad():
                best = self.model(x).logits[0].argmax(-1).tolist()
            for k, i in enumerate(best):
                if (k == 0 or i != best[k - 1]) and not self.names[i].startswith("<") and self.names[i] != "|":
                    out.append((self.names[i], round(b + k * 0.02, 2)))
        return out


def audio(path):
    raw = subprocess.run(["ffmpeg", "-v", "error", "-i", str(path), "-f", "s16le", "-ar", str(RATE), "-ac", "1", "-"], capture_output=True, check=True)
    return np.frombuffer(raw.stdout, dtype="<i2").astype(np.float32) / 32768


def said(text, heard):
    """[(word as written, its sounds, when, [(letter, vowel wanted, vowel heard)])] for one line."""
    words = [w for w in WORD.findall(en.spoken(text)) if letters(w)]
    sounds = [(plain(s), t) for s, t in heard]
    if not words or not sounds:
        return []
    of_word, of_letter = lay([letters(w) for w in words], [s for s, _ in sounds])
    out = []
    for w, mine, each in zip(words, of_word, of_letter):
        marks = []
        for k, (c, want) in enumerate(letters(w)[:-1]):  # (the linking -e at the end of a word is another matter)
            j = each[k]
            if want and j is not None and j + 1 in mine and j + 1 not in each and sounds[j + 1][0] in VOWELS:
                marks.append((c, want, sounds[j + 1][0]))
        out.append((w, "".join(sounds[j][0] for j in mine), sounds[mine[0]][1] if mine else sounds[0][1], marks))
    return out


def differs(want, got):  # ā is close to both a and o in this listener's ear, u to o, i to e
    return got not in {"a": "aā", "o": "ouā", "e": "ei"}[want]


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("mp3", type=Path)
    ap.add_argument("sync", type=Path)
    ap.add_argument("--model", default=os.environ.get("SAY_MODEL", "say-model"))
    ap.add_argument("--threads", type=int, default=os.cpu_count())
    ap.add_argument("--new", type=Path, nargs="*", default=[], help="sync files of chapters already checked: leave their words out of the list")
    ap.add_argument("--list", type=Path, help="where the list of words goes")
    ap.add_argument("--keep", type=Path, help="keep what was heard in this file, or take it from there")
    args = ap.parse_args()
    en.set_edition("v2")
    en.ALIASES[:] = en.load_aliases()
    lines, sound = json.loads(args.sync.read_text(encoding="utf-8"))["lines"], audio(args.mp3)
    ear = None
    if args.keep and args.keep.exists():
        heard = json.loads(args.keep.read_text(encoding="utf-8"))
    else:
        ear, heard = Ear(args.model, args.threads), []
        for k, x in enumerate(lines):
            heard.append(ear.hear(sound, x["begin"] - 0.08, x["end"] + 0.12))
            if k % 50 == 0:
                print(f"  {k} of {len(lines)} lines", file=sys.stderr, flush=True)
        if args.keep:
            args.keep.write_text(json.dumps(heard, ensure_ascii=False), encoding="utf-8")
    known = {MARKS.sub("", w) for f in args.new for x in json.loads(f.read_text(encoding="utf-8"))["lines"] for w in WORD.findall(en.spoken(x["text"]))}
    ways, wrong = collections.defaultdict(collections.Counter), []
    for x, h in zip(lines, heard):
        for w, s, at, marks in said(x["text"], [tuple(y[:2]) for y in h]):
            ways[MARKS.sub("", w)][s] += 1
            if any(differs(want, got) for _, want, got in marks):
                wrong.append((x, w, s, at))
    print("Heard with another vowel than the one written:")
    count = 0
    for x, w, s, at in wrong:
        ear = ear or Ear(args.model, args.threads)
        again = []
        for b, e in ((at - 1.2, at + 1.6), (at - 2.1, at + 2.4)):  # the same word in two other cuttings of the audio
            b, e = max(b, x["begin"] - 0.1), min(e, x["end"] + 0.15)
            sounds = [(plain(s2), t) for s2, t in ear.hear(sound, b, e)]
            near = [k for k, (_, t) in enumerate(sounds) if at - 0.35 <= t <= at + 0.9]
            mine = said(w, [(s2, t) for s2, t in sounds[near[0]:near[-1] + 1]]) if near else []
            again.append(bool(mine) and any(differs(want, got) for _, want, got in mine[0][3]))
        if all(again):
            count += 1
            print(f"  {int(at // 3600)}:{int(at // 60 % 60):02d}:{at % 60:04.1f}  {w} heard as {s}: …{x['text'][:90]}")
    print(f"  {count} words" if count else "  none")
    out = args.list or args.mp3.with_suffix(".words.txt")
    rows = sorted(((w, c) for w, c in ways.items() if w not in known), key=lambda r: (-sum(r[1].values()), r[0]))
    out.write_text("\n".join(f"{w}  " + "  ".join(f"{s or '-'}{f' ×{n}' if n > 1 else ''}" for s, n in c.most_common(6)) for w, c in rows) + "\n",
                   encoding="utf-8")
    print(f"{len(rows)} words and how they were said: {out}")


if __name__ == "__main__":
    main()
