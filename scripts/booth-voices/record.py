"""Records the voices of the booth (docs/BOOTH.md). Run by hand when lines.ts has changed; the app and its build never do.

    npx tsx scripts/booth-voices/list.ts > clips.json
    python scripts/booth-voices/record.py clips.json FILES WORK packages/client/src/booth

Needs Python with numpy, scipy and onnxruntime, and ffmpeg. FILES holds kokoro-v1.0.onnx and voices-v1.0.bin
(github.com/thewh1teagle/kokoro-onnx, release model-files-v1.0; the model is Kokoro-82M) and gb_gold.json and
gb_silver.json (github.com/hexgrad/misaki, misaki/data): all Apache 2.0. WORK keeps what was said, so that the
next time only what is new has to be. Writes jarvis.bin and veronica.bin: the length of the list, the list (JSON: what is
said, and where its clip is), and the clips one behind the other, each an Ogg Opus file.
"""
import hashlib, json, re, subprocess, sys
from pathlib import Path

import numpy as np
import onnxruntime
from scipy.signal import butter, fftconvolve, sosfilt

RATE = 24_000
VERSION = 1  # raise it when they should all be said again
SOUNDS = ';:,.!?—…"()“” ̃ʣʥʦʨᵝꭧAIOQSTWYᵊabcdefhijklmnopqrstuvwxyzɑɐɒæβɔɕçɖðʤəɚɛɜɟɡɥɨɪʝɯɰŋɳɲɴøɸθœɹɾɻʁɽʂʃʈʧʊʋʌɣɤχʎʒʔˈˌːʰʲ↓→↗↘ᵻ'
NUMBERS = [1, 2, 3, 4, 5, 6, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 31, 33, 35, 36, 39, 41, 42, 43, 44, 45, 46, 47, 48, 50, 51, 52, 53, 54, 55, 56, 57, 58, 59, 60, 61, 62, 63, 64, 65, 66, 67, 68, 69, 70, 71, 72, 75, 76, 77, 78, 80, 81, 82, 83, 85, 86, 87, 90, 92, 99, 101, 102, 103, 110, 111, 112, 113, 114, 115, 116, 118, 119, 120, 123, 125, 126, 128, 129, 130, 131, 132, 133, 135, 136, 138, 139, 140, 142, 143, 147, 148, 156, 157, 158, 162, 164, 169, 171, 172, 173, 177]
NUMBER_OF = dict(zip(SOUNDS, NUMBERS))

# ---- words to sounds ------------------------------------------------------------------------------

# The little words in the middle of a sentence. At the end of one they are said in full, like the rest.
SMALL = {'a': 'ɐ', 'an': 'ən', 'and': 'ənd', 'to': 'tə', 'of': 'əv', 'for': 'fə', 'from': 'fɹəm', 'the': 'ðə', 'is': 'ɪz', 'at': 'ət', 'was': 'wəz', 'as': 'əz', 'but': 'bət'}
OWN = {'fucked': 'fˈʌkt', 'fucking': 'fˈʌkɪŋ', "fuck's": 'fˈʌks', 'fuck': 'fˈʌk', 'shit': 'ʃˈɪt', 'shitload': 'ʃˈɪtlQd', 'hm': 'hˈəm', 'piñata': 'pɪnjˈɑːtə', "that'll": 'ðˈatᵊl', 'ladies': 'lˈAdiz', 'tapped': 'tˈapt', 'apologies': 'əpˈɒləʤiz', 'counterspell': 'kˈWntəspˌɛl'}
# One spelling, two words: what stands before or after it says which.
TWO_WAYS = [(r'(I have|One of them) read\b', 'read', 'ɹˈɛd'), (r'\b(it|It) lives\b', 'lives', 'lˈɪvz'), (r'anybody object\b', 'object', 'əbʤˈɛkt'), (r'\b(I|to|begins to) suspect\b', 'suspect', 'səspˈɛkt'), (r'\bused to\b', 'used', 'jˈuːst')]
ONES = 'zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen'.split()
TENS = 'x x twenty thirty forty fifty sixty seventy eighty ninety'.split()


def number(n):
    return ONES[n] if n < 20 else TENS[n // 10] + (' ' + ONES[n % 10] if n % 10 else '')


class Speller:
    def __init__(self, files):
        self.books = [json.loads((files / f).read_text('utf8')) for f in ('gb_gold.json', 'gb_silver.json')]
        self.unknown = set()

    def look(self, word, last):
        for book in self.books:
            for form in (word, word.lower(), word.capitalize()):
                found = book.get(form)
                if isinstance(found, dict):
                    # "None": with nothing after it, which is where a word like "had" is stressed.
                    found = (last and found.get('None')) or found.get('DEFAULT') or next(s for s in found.values() if s)
                if found:
                    return found
        return None

    def word(self, word, last):
        low = word.lower()
        if low in OWN:
            return OWN[low]
        if low in SMALL and not last:
            return SMALL[low]
        said = self.look(word, last)
        if said:
            return said
        for end in ("'s", 's', 'ed', 'ing'):
            stem = low.endswith(end) and len(low) - len(end) > 2 and (self.look(low[:-len(end)], False) or self.look(low[:-len(end)] + 'e', False))
            if stem:
                z = stem[-1]
                return stem + {'ing': 'ɪŋ', 'ed': 'ɪd' if z in 'td' else 't' if z in 'pkfsʃʧθ' else 'd'}.get(end, 'ɪz' if z in 'szʃʒʧʤ' else 's' if z in 'ptkfθ' else 'z')
        self.unknown.add(word)
        return ''

    def say(self, text):
        two_ways = {}
        for where, word, said in TWO_WAYS:
            for m in re.finditer(where, text):
                two_ways[text.index(word, m.start())] = said
        if not two_ways:
            text = re.sub(r'\d+', lambda m: number(int(m[0])), text)
        tokens = list(re.finditer(r"[^\W\d_][\w']*|[.,!?;:]|\s+", text.replace('-', ' ')))
        out = ''
        for i, t in enumerate(tokens):
            if t[0].isspace():
                out += ' '
            elif t[0][0].isalpha():
                last = i + 1 >= len(tokens) or not tokens[i + 1][0].isspace()
                out += two_ways.get(t.start()) or self.word(t[0], last)
            else:
                out += t[0]
        return re.sub('ðə(?= ˈ?[aɛɪɒʌiuɑɔɜAIOWYəæɐ])', 'ði', out)


# ---- sounds to a voice ----------------------------------------------------------------------------

WHO = {'jarvis': {'bm_george': 1}, 'veronica': {'bf_emma': 0.65, 'bf_isabella': 0.35}}


class Studio:
    def __init__(self, files):
        self.model = onnxruntime.InferenceSession(str(files / 'kokoro-v1.0.onnx'), providers=['CPUExecutionProvider'])
        voices = np.load(files / 'voices-v1.0.bin')
        self.style = {who: sum(voices[v] * share for v, share in of.items()) for who, of in WHO.items()}
        self.speller = Speller(files)
        noise = np.random.default_rng(7)
        t = np.arange(int(0.16 * RATE)) / RATE
        # A small room with soft walls: enough to sit two people at one desk.
        room = sosfilt(butter(2, 3_500, fs=RATE, output='sos'), noise.standard_normal(len(t)) * np.exp(-t / 0.032))
        room[: int(0.006 * RATE)] = 0
        self.room = room / np.sqrt((room**2).sum()) * 0.10

    def raw(self, who, text, speed):
        ids = [NUMBER_OF[s] for s in self.speller.say(text) if s in NUMBER_OF]
        names = [i.name for i in self.model.get_inputs()]
        feed = {names[0]: np.array([[0, *ids, 0]], np.int64), 'style': self.style[who][len(ids) - 1].astype(np.float32).reshape(1, -1), 'speed': np.array([speed], np.float32)}
        pcm = self.model.run(None, feed)[0].ravel()
        loud = np.flatnonzero(np.abs(pcm) > 0.008)
        return pcm[max(0, loud[0] - 500) : loud[-1] + 1_900]

    def take(self, who, text):
        if who == 'jarvis':
            # He picks up the pace when it gets loud, and takes his time over a dry remark.
            return self.raw(who, text, 1.1 if '!' in text else 1.0)
        # She reads it out a phrase at a time, and lets each of them lie there for a moment.
        parts, voice = [p.strip() for p in re.findall(r'[^.!?]+[.!?]+', text)], []
        for i, part in enumerate(parts):
            voice.append(self.raw(who, part, 0.94))
            if i + 1 < len(parts):
                voice.append(np.zeros(int(RATE * (0.28 if len(part.split()) <= 2 else 0.42)), np.float32))
        return np.concatenate(voice)

    def finish(self, pcm, lift):
        pcm = sosfilt(butter(2, 75, 'high', fs=RATE, output='sos'), pcm)
        # Close to a microphone: a little more body, and the loud and the quiet nearer to each other.
        pcm = pcm + 0.18 * sosfilt(butter(1, [110, 260], 'band', fs=RATE, output='sos'), pcm)
        level = np.sqrt(fftconvolve(pcm**2, np.hanning(720) / np.hanning(720).sum(), 'same').clip(1e-10))
        speaking = level > level.max() * 0.1
        usual = np.sqrt((pcm[speaking] ** 2).mean())
        pcm = pcm * (np.maximum(level, usual * 0.5) / usual) ** -0.3
        pcm = self.in_room(pcm)
        pcm *= 0.11 * lift / np.sqrt((pcm[: len(speaking)][speaking] ** 2).mean())
        fade = int(0.01 * RATE)
        pcm[-fade:] *= np.linspace(1, 0, fade)
        return np.tanh(pcm / 0.9) * 0.9

    def in_room(self, pcm):
        wet = fftconvolve(pcm, self.room)
        wet[: len(pcm)] += pcm
        return wet


def opus(pcm):
    encode = ['ffmpeg', '-v', 'error', '-f', 'f32le', '-ar', str(RATE), '-ac', '1', '-i', '-', '-c:a', 'libopus', '-b:a', '15k', '-frame_duration', '60', '-application', 'voip', '-map_metadata', '-1', '-fflags', '+bitexact', '-f', 'ogg', '-']
    return subprocess.run(encode, input=pcm.astype('<f4').tobytes(), stdout=subprocess.PIPE, check=True).stdout


def main(clips, files, work, out):
    todo, files, work, out = json.loads(Path(clips).read_text('utf8')), Path(files), Path(work), Path(out)
    work.mkdir(parents=True, exist_ok=True)
    studio, where, sound = Studio(files), {who: {} for who in WHO}, {who: bytearray() for who in WHO}
    for i, clip in enumerate(todo):
        kept = work / (hashlib.sha256(f"{VERSION} {clip['who']} {clip['text']}".encode()).hexdigest()[:24] + '.npy')
        if not kept.exists():
            take = studio.take(clip['who'], clip['text'])
            if studio.speller.unknown:
                sys.exit('no pronunciation for: ' + ', '.join(sorted(studio.speller.unknown)) + ' (add it to OWN)')
            np.save(kept, take.astype(np.float16))
        data = opus(studio.finish(np.load(kept).astype(np.float64), 1.12 if '!' in clip['text'] else 1.0))
        where[clip['who']][clip['text']] = [len(sound[clip['who']]), len(data)]
        sound[clip['who']] += data
        if i % 50 == 0:
            print(i, 'of', len(todo), flush=True)
    for who in WHO:
        listed = json.dumps(where[who], ensure_ascii=False, separators=(',', ':')).encode()
        (out / f'{who}.bin').write_bytes(len(listed).to_bytes(4, 'little') + listed + sound[who])
        print(who, len(where[who]), 'clips,', round(len(sound[who]) / 1e6, 2), 'MB')


if __name__ == '__main__':
    main(*sys.argv[1:5])
