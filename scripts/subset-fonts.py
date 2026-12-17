"""Regenerate the bundled UI fonts from Inter Variable and Noto Sans CJK JP."""
import argparse
from pathlib import Path

from fontTools import subset
from fontTools.ttLib import TTFont
from fontTools.varLib.instancer import instantiateVariableFont

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / 'fonts'


def build(source, name, family, chars, features):
    # Collection index 0 holds the Japanese face in the Noto CJK OTC releases.
    font = TTFont(source, fontNumber=0, recalcTimestamp=False)
    if font['name'].getDebugName(1) != family:
        raise ValueError(f'Expected {family} in {source}')
    options = subset.Options()
    options.layout_features = features
    options.name_IDs += [13, 14]  # Keep the license and its URL.
    subsetter = subset.Subsetter(options=options)
    subsetter.populate(unicodes=chars)
    subsetter.subset(font)
    if family == 'Inter Variable':
        instantiateVariableFont(font, {'opsz': 14, 'wght': (400, 700)}, inplace=True)
    font.flavor = 'woff2'
    font.save(OUT / name)
    print(name, len(font.getBestCmap()), 'characters')


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('inter', type=Path)
    parser.add_argument('regular', type=Path)
    parser.add_argument('bold', type=Path)
    args = parser.parse_args()
    OUT.mkdir(exist_ok=True)
    latin = set(range(0x20, 0x250)) | set(range(0x300, 0x370))
    build(args.inter, 'inter-latin.woff2', 'Inter Variable', latin,
          ['ccmp', 'kern', 'mark', 'mkmk', 'tnum'])
    # Keep kana, Japanese marks and the kanji used in labels or runtime messages.
    jp = set(range(0x3000, 0x3100)) | set(range(0xFF01, 0xFFA0))
    for folder in ('popup', 'content', 'background', 'utils'):
        for path in (ROOT / folder).iterdir():
            if path.suffix in {'.js', '.html'}:
                jp.update(ord(char) for char in path.read_text(encoding='utf8')
                          if '\u2000' <= char <= '\u22ff' or '\u3400' <= char <= '\u9fff')
    for source, weight in [(args.regular, 'regular'), (args.bold, 'bold')]:
        build(source, f'noto-sans-cjk-jp-{weight}.woff2', 'Noto Sans CJK JP', jp, ['ccmp'])
