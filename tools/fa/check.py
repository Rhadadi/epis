#!/usr/bin/env python3
"""What a Persian chapter still needs, against tools/fa/STYLE.md.

    python3 tools/fa/check.py          one line per chapter
    python3 tools/fa/check.py 07       every finding in chapter 7

It only reports. Sentences that can be read in two ways still need a reader: no script finds them."""
import json
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
FA = ROOT / "guide" / "fa"
AUDIO = FA / "audio"
VOWELS = re.compile("[\u064b-\u0652\u0670]")
WORD = r"[\u0600-\u06ff\u200c]+"
LONG = 30  # words
CODES = re.compile(r"\b(?:[AB]\d{1,3}(?:/B\d+)?|\d{2,4}[a-e](?:\d+)?(?:[–-][a-e\d]+)?|[IVX]{1,4}\.\d+(?:\.\d+)*)\b")
# bookish words and what people say instead
PLAIN = {
    r"پاره‌نوشت\w*": "نوشته", r"نیای": "از همین آمده", r"پروران\w*|پرورد\w*": "ساخت، مطرح کرد", r"سرشت\w*": "طبیعت، خودِ …",
    r"فرهیخته\w*": "درس‌خوانده", r"فرزان\w+": "خردمند", r"منش": "شخصیت", r"یکسره": "کاملاً", r"زبردست\w*": "ماهر",
    r"درآمیخت\w*": "ترکیب کرد", r"(?:می‌)?ستود\w*": "تعریف کرد", r"ناگزیر\w*": "مجبور، حتماً", r"حجت\w*": "دلیل",
    r"(?:می‌)?کوش(?:ید|یدند|یم|ند|د)": "سعی کرد", r"برشمرد\w*": "نام برد", r"وارسی\w*": "بررسی", r"بی‌آنکه": "بدونِ اینکه",
    r"پدید (?:آ|می)\w*": "به وجود آمد", r"نخستین": "اولین", r"سودمند\w*": "مفید", r"نیرومند\w*": "قوی", r"خاستگاه\w*": "جایی که از آن آمده",
    r"سزاوار\w*": "شایسته", r"درخور\w*": "شایستهٔ", r"انگاشت\w*|می‌انگار\w*": "فرض کرد", r"پیش (?:کشید|می‌کش)\w*": "مطرح کرد",
    r"به شمار (?:آ|می)\w*": "حساب می‌شود", r"(?:می‌|ب)?انجام(?:د|ید|ند)": "به … می‌رسد", r"چیر(?:ه|گی)\w*": "مسلط", r"رخنه\w*": "شکاف، نقص",
    # found with Pasban (see STYLE.md, rule 3)
    r"خاطرنشان": "اشاره، یادآوری", r"به تعبیر": "به قولِ", r"محک(?:ی)?": "معیار، سنجیدن", r"همچون": "مثلِ، به‌عنوانِ", r"برخی": "بعضی",
    r"زائد": "اضافی", r"عجولانه": "شتاب‌زده", r"فیصله": "حل", r"رجوع": "مراجعه", r"منطبق\w*": "یکی، جور",
    r"(?:از|مگر|شرط) آنکه": "… اینکه",
}


def body(n):
    f = next(FA.glob(f"{n}-*.md"))
    t = f.read_text(encoding="utf-8").split("## برای مطالعهٔ بیشتر")[0]
    return re.sub(r"\]\([^)]*\)", "]", t)


def sentences(t):
    t = re.sub(r"^(\||#|```).*$", "", t, flags=re.M)
    for s in re.split(r"(?<=[.؟!])[\s»”*)]+|\n\n+|\n(?=[-\d۰-۹>])", t):
        k = len(re.findall(WORD, s))
        if k > 2:
            yield k, " ".join(s.split())


def around(t, m, w=32):
    return "…" + t[max(0, m.start() - w):m.end() + w].replace("\n", " ") + "…"


def voice(n):
    """Lines of voice_words.txt for this chapter that the script to be read still has without the vowel."""
    script = next(iter(AUDIO.glob(f"narration/{n}-*.txt")), None) or next(iter(AUDIO.glob(f"scripts/{n}-*.txt")), None)
    if not script:
        return []
    said = script.read_text(encoding="utf-8")
    sent = (AUDIO / "tools" / "aliases.txt").read_text(encoding="utf-8")
    out, here = [], False
    for line in (Path(__file__).parent / "voice_words.txt").read_text(encoding="utf-8").splitlines():
        if line.startswith("# chapter "):
            here = line.endswith(" " + n)
        elif here and "\t" in line:
            a, b = line.split("\t")[:2]
            if a in said and f"\n{a}\t" not in "\n" + sent:
                out.append(f"{a}  →  {b}")
    return out


def no_english(n, t):
    """Short bold phrases that are neither in fa_terms.json nor followed by a Latin name."""
    terms = json.loads((ROOT / "tools" / "site" / "fa_terms.json").read_text(encoding="utf-8")).get(n, {})
    have = {way.split(" @ ")[0] for g in terms.values() for k in g for way in k.split(" || ")}
    out = []
    for m in re.finditer(r"\*\*(.+?)\*\*(.{0,40})", t):
        name = re.sub(r"[\[\]«»*.:؟]", "", VOWELS.sub("", m.group(1))).strip()
        if 0 < len(name.split()) <= 4 and not re.search("[A-Za-z۰-۹]", name) and not re.match(r"[^)]*[A-Za-z]{3}", m.group(2)) \
                and not any(name in h or h in name for h in have):
            out.append(name)
    return list(dict.fromkeys(out))


def findings(n):
    t = body(n)
    p = VOWELS.sub("", t)
    long = [f"{k} words: {s[:110]}…" for k, s in sentences(t) if k > LONG]
    words = [f"{m.group(0)} ({plain}): {around(p, m)}" for pat, plain in PLAIN.items()
             for m in re.finditer(r"(?<![\u0600-\u06ff\u200c])(?:" + pat.replace(r"\w", r"[\w\u200c]") + r")(?![\u0600-\u06ff\u200c])", p)]
    codes = [around(t, m) for m in CODES.finditer(t)]
    return {"sentences over %d words" % LONG: long, "bookish words": words, "source codes in the text": codes,
            "voice: vowel missing": voice(n), "bold, but no English name": no_english(n, t)}


def main():
    pick = [a.zfill(2) for a in sys.argv[1:]]
    if pick:
        for n in pick:
            for title, rows in findings(n).items():
                print(f"\n{n} · {title}: {len(rows)}")
                print("\n".join("   " + r for r in rows))
        return
    print("chapter  long  bookish  codes  voice  no English")
    for n in (f"{i:02d}" for i in range(1, 17)):
        c = [len(v) for v in findings(n).values()]
        print(f"{n:>7}{c[0]:>6}{c[1]:>9}{c[2]:>7}{c[3]:>7}{c[4]:>12}")


if __name__ == "__main__":
    main()
