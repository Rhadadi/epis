# Persian chapters: writing rules

For anyone (person or AI) who writes or revises a Persian chapter. `python3 tools/fa/check.py 07` lists what a chapter still
needs. The examples come from the new chapter 2, the first chapter revised this way.

## 1. One sentence, one meaning

Persian is normally printed without the short vowels, so read every sentence once **with the vowel marks removed**. If it can
be read in two ways, rewrite it: name the subject again, split the sentence, or change the word order.

| Before | After |
|---|---|
| گفت حواس ما را کاملاً فریب می‌دهند (or: حواسِ ما را؟) | گفت حواس کاملاً ما را فریب می‌دهند |
| سبزی در خودِ چمن نیست (greenness, or herbs?) | رنگِ سبز در خودِ چمن نیست |
| جراحی خوب می‌داند کدام کلیه بیمار است (a surgeon, or surgery?) | یک جراح خوب می‌داند کدام کلیه بیمار است |

The last one is common: کارشناسی، پزشکی، بیماری، کشاورزی، خبرنگاری، کارآگاهی، تیراندازی. For one person write «یک …».

## 2. After an abstract claim, an example

An abstract sentence is followed at once by something the reader can see.

- Before: «هر چیزی که به نظرِ کسی درست بیاید، برای خودِ او واقعاً درست است.»
- After: «حقیقت برای همه یکی نیست. یک باد می‌وزد؛ من سردم می‌شود و شما نه. نسبی‌گرا می‌گوید این باد برای من واقعاً سرد است و برای
  شما واقعاً سرد نیست، و هیچ‌کداممان اشتباه نمی‌کنیم.»

Do not pack two steps into one sentence. «گمانِ درستی که این‌طور بسته شده باشد معرفت است و سرِ جایش می‌ماند» became: first the picture
(statues that run away if you do not tie them), then what it stands for (a true belief we drop at the first doubt), then the result
(once we know why it is true, it is knowledge).

## 3. Everyday words

If a word would sound odd in a conversation, use the ordinary one: پاره → نوشته، جمله؛ پروراند → مطرح کرد؛ فرزانه → خردمند؛ وارسی → بررسی؛
بی‌آنکه → بدونِ اینکه؛ پدید آمد → به وجود آمد؛ کوشید → سعی کرد. The longer list is in `check.py`. A technical term stays, with a plain
explanation the first time.

[Pasban](https://github.com/keyaruga33/pasban-py) marks the foreign words of a text and suggests pure Persian ones (its word list, ODbL,
is a separate download and is not kept here). Use it to **find** words, not to replace them: it marks a quarter of all the words, and
many of its suggestions are words nobody says («کتاب» → «نبیگ»). Take a suggestion only when it is the more common word. Often the
everyday word is the Arabic one: «مفید», not «سودمند»; «قوی», not «نیرومند».

## 4. No source codes in the text

B18, 97a or 1094b24 mean nothing to most readers. Name the author and the work in the sentence. Put the exact place at the end of the
chapter, in «منبعِ نقل‌قول‌ها» under «برای مطالعهٔ بیشتر», with one line that says how to read such numbers.

## 5. English names of key terms

Do not type them into the chapter. Add them to `tools/site/fa_terms.json`: the site shows the English in brackets after the
term's first mention, and the voice does not read it. «خط تقسیم‌شده»: "Divided Line". The key is the Persian term without vowel marks, as
it stands in the text. To choose a certain place, add words from the text there after ` @ `: «گمان @ گمان (دوکسا) جدا»: "opinion".
Two wordings of one term are separated by ` || `; the first one found is used.
`tools/site/build.py` prints a note for a term it cannot find. Take the English from the English edition of the same chapter.
Then read each name in its sentence on the built page: a word can have an everyday meaning too, and that use may come first
(«تحلیلی شبیهِ همین ارائه داد» is "an analysis", not "analytic").

## 6. Words the voice can get wrong

برده is *barde* (slave) or *borde* (taken). Where a word has two pronunciations, write the vowel that settles it: بَرده، کِشتی، دَور، جِرم، خِرَد، گِرد.
Known cases for every chapter are in `voice_words.txt`. In the narration file mark all of them; on the page only where a reader could
stumble too. Write only the vowel that decides, and leave a word that has one reading as it is: with every vowel written out the
voices read worse («خِرَدمند» came out as *kharadmand*, «تروتِمپ» as *Totemp*; the plain spellings are read right). Google's two voices
say «کِشتی» as *kashti* in spite of the mark; in chapter 2 its first syllable was put right with one from another word («کشور», «کشیدن»).

## 7. Claims that say no more than the evidence

Simple words are no reason to overstate. When you revise a chapter, look for these:

- **Alike is not the same, and earlier is not a source.** Say what two ideas share and where they differ. «شبیهِ»، «نزدیک به» instead of
  «همان است». A likeness alone does not show that one thinker took it from another.
- **"First" and "greatest" need a source.** Usually «یکی از قدیمی‌ترین … که می‌شناسیم» is what we know.
- **An objection is not a refutation.** Say what the defenders answer. Rejecting an argument is not rejecting its conclusion.
- **Name the reading when readers disagree**, in one short sentence, not in every sentence: «این برداشتِ رایج است»، «به گفتهٔ …».
- **A study is what it was**: how many groups, which countries, what was asked.
- **The quiz answer, the timeline and the picture caption** claim no more than the text does. Change them together.
- **Check the source yourself** before you use it, page by page. References go to the end of the chapter, in «منبعِ نکته‌های مورد اختلاف»,
  not into the sentences.

One caution where a reader could really be misled is enough. A chapter full of cautions is harder to read and no more accurate.

Before a chapter goes out, ask four more questions (they come from a review of chapter 5):

1. **Does each example show what we say it shows?** If a reader can answer "but it could still have gone the other way", the story lacks
   a fact. Add it, or take a plainer example.
2. **Is each objection aimed at the claim as it was stated?** "Only if you know it" (necessary) and "if you know it" (sufficient) are two
   claims. "Whenever" falls to one exception; "usually" does not.
3. **Do the tables and the quiz answers keep the qualifications of the text?** Above a table of verdicts say that it is simplified, and
   which version of each theory it uses.
4. **Does the short route stand on its own?** Someone who reads only that finishes with the main idea of the chapter, and meets no case
   or theory that is explained only in the parts left out.

## 8. Order of work for a chapter

1. Revise the text (rules 1–4 and 7), keeping headings, links, tables and quiz as they are.
2. Write the same changes into `guide/fa/audio/narration/NN-*.txt`, then run `guide/fa/audio/tools/check_narration.py NN`.
3. Add the English names (rule 5) and run `tools/fa/check.py NN`.
4. Record it and listen to the marked words: with Google's voices (`google_narrate.py`, on GitHub through
   `guide/fa/audio/google/request.json`; about a tenth of the price), or with `eleven_narrate.py --edition v2` (`--patch NN`
   re-records only what changed). Google's voices sometimes read a paragraph twice or skip a line: run `listen_check.py --fix-times`
   on the whole recording, have the pieces it names read again (`google_narrate.py retake`), and put them in with `patch`.
   Then run `google_narrate.py pauses`: it lists headings the voice ran past without a pause, for `patch` to fill.
   Last, `say_check.py` lists how every word was said, vowels included; read through it and have a wrongly said word read again.
5. Publish text and recording together: the narrated chapters are locked by `tools/site/frozen.py` (`--update` after a change the
   owner asked for). If the text goes first, list the chapter in `OLDER_RECORDING` in `tools/site/build.py`: its page then says that
   the recording reads the earlier text. If only some words changed, list it in `WORDS_CHANGED`, and before the next recording carry the new
   words over from the chapter's history (`git log -p -- guide/fa/NN-*.md`) into `narration/NN-*.txt`.
