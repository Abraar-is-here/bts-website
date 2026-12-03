"""Builds styles/season.css: the Christmas theme (html.season-xmas, switched on by
js/season.js until 23:59 on 31 December).

The site's colours come from tokens (styles/tokens/colors.css), but many rules
also hard-code the navy and royal blue. Rather than edit those files, this reads
every stylesheet and every page's <style> block, finds each hard-coded blue, and
writes an override for the same selector, at the same specificity, with the
seasonal colour; season.css loads last in <head>, so it wins by order. The originals are untouched, so the site is blue again the
moment the class is gone.

Run it again after changing the site's CSS while the theme is live:
    python scripts/season_css.py
"""
import pathlib
import re

ROOT = pathlib.Path(__file__).resolve().parent.parent
OUT = ROOT / 'styles' / 'season.css'
SHEETS = ['styles/main.css', 'styles/books.css', 'styles/books-import.css']
# Pages with their own colour world (the ivory competition guide, the paper
# scorecard) and the export templates keep their look: they don't load the theme.
SKIP_PAGES = {'roadmap/competition/index.html', 'roadmap/competition/scorecard/index.html'}

# --- Colour map: blue in, Christmas out ------------------------------------
# Navy grounds become oxblood at the same lightness; royal blue (the action
# colour) becomes holly green; sky blue (highlights) becomes gold; the cool
# slate and off-white become warm.
RGB = {
    (6, 17, 43): (22, 5, 9),       # abyss
    (10, 26, 63): (31, 7, 12),     # navy ground
    (8, 19, 46): (26, 6, 10),
    (8, 18, 46): (26, 6, 10),
    (8, 21, 52): (30, 7, 12),
    (5, 13, 34): (18, 4, 8),
    (3, 9, 26): (12, 3, 5),
    (2, 6, 20): (9, 2, 4),
    (10, 30, 74): (36, 8, 14),
    (13, 43, 107): (90, 13, 28),   # royal deep -> deep crimson
    (37, 99, 235): (31, 127, 74),  # royal (action) -> holly
    (56, 189, 248): (240, 195, 90),  # sky -> gold
    (96, 165, 250): (240, 195, 90),
    (147, 197, 253): (246, 214, 150),
    (107, 141, 247): (214, 120, 110),
    (100, 140, 220): (200, 110, 100),
    (141, 162, 196): (201, 170, 168),  # slate -> warm taupe
    (244, 247, 251): (251, 243, 234),  # cool white -> cream
}
HEX = {
    '#0a1a3f': '#1f070c', '#06112b': '#160509', '#1a1838': '#2a0a12', '#0a1838': '#1f070c',
    '#0b1d48': '#26080e', '#0d2559': '#3b0a14', '#191b74': '#4a0c1c', '#0d2b6b': '#5a0d1c',
    '#2563eb': '#1f7f4a', '#1d4ed8': '#18693c', '#1e40af': '#145a33',
    '#38bdf8': '#f0c35a', '#60a5fa': '#f0c35a', '#93c5fd': '#f6d696', '#dbeafe': '#fbeedd',
    '#8da2c4': '#c9aaa8', '#9fb0cc': '#c9aaa8', '#f4f7fb': '#fbf3ea', '#e6ebf3': '#f5ece4',
}

RGBA_RE = re.compile(r'rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)\s*(,\s*[\d.]+\s*)?\)')
HEX_RE = re.compile(r'#[0-9a-fA-F]{6}\b')


def recolour(prop, value):
    def rgb(m):
        key = (int(m.group(1)), int(m.group(2)), int(m.group(3)))
        if key not in RGB:
            return m.group(0)
        r, g, b = RGB[key]
        a = m.group(4)
        return 'rgba(%d, %d, %d%s)' % (r, g, b, ', ' + a.strip(' ,') if a else ', 1')
    v = RGBA_RE.sub(rgb, value)
    v = HEX_RE.sub(lambda m: HEX.get(m.group(0).lower(), m.group(0)), v)
    # Text in the action colour: holly is too dark to read as text on oxblood.
    if prop.strip() == 'color':
        v = v.replace('var(--accent)', 'var(--xmas-accent-text)')
    return v


# --- A small CSS reader: nested blocks, comments stripped --------------------
def strip_comments(css):
    return re.sub(r'/\*.*?\*/', '', css, flags=re.S)


def blocks(css):
    """Yield (prelude, body) for each top-level block."""
    i, n = 0, len(css)
    while i < n:
        j = css.find('{', i)
        if j < 0:
            return
        prelude = css[i:j].strip()
        depth, k = 1, j + 1
        while k < n and depth:
            if css[k] == '{':
                depth += 1
            elif css[k] == '}':
                depth -= 1
            k += 1
        body = css[j + 1:k - 1]
        # A statement such as @import ...; before the block belongs to nothing.
        if ';' in prelude and not prelude.startswith('@'):
            prelude = prelude.rsplit(';', 1)[1].strip()
        yield prelude, body
        i = k


def split_top(s, sep):
    out, depth, cur = [], 0, ''
    for ch in s:
        if ch == '(':
            depth += 1
        elif ch == ')':
            depth -= 1
        if ch == sep and depth == 0:
            out.append(cur)
            cur = ''
        else:
            cur += ch
    out.append(cur)
    return out


def prefix(selector, page=None):
    # Rules from a page's own <style> apply to that page only: js/season.js puts the
    # page's path on <html> as data-season-page.
    scope = '[data-season-page="%s"]' % page if page else ''
    out = []
    for s in split_top(selector, ','):
        s = s.strip()
        if not s:
            continue
        # :where() adds no specificity, so each override weighs exactly what the
        # rule it replaces weighs, and wins only by coming later (season.css is
        # the last stylesheet in <head>). The site's own precedence is unchanged.
        if s.startswith(':root'):
            out.append(':root:where(.season-xmas%s)' % scope + s[5:])
        elif re.match(r'html(?![\w-])', s):
            out.append('html:where(.season-xmas%s)' % scope + s[4:])
        else:
            out.append(':where(html.season-xmas%s) ' % scope + s)
    return ', '.join(out)


def decls(css, wrap=()):
    """Yield (media-wrappers, selector, property, value, recoloured value) for every
    declaration, in source order."""
    for prelude, body in blocks(css):
        if prelude.startswith('@media') or prelude.startswith('@supports'):
            yield from decls(body, wrap + (prelude,))
        elif prelude.startswith('@'):
            continue  # @keyframes, @font-face, @page: left alone
        else:
            sel = ' '.join(prelude.split())
            for decl in split_top(body, ';'):
                if ':' not in decl:
                    continue
                prop, val = decl.split(':', 1)
                prop = prop.strip()
                if prop.startswith('--'):
                    continue  # token definitions are set once, at the top
                yield wrap, sel, prop, val.strip(), recolour(prop, val).strip()


def rules(css):
    """Yield (media-wrappers, selector, declarations) to write for one source.

    A recoloured declaration is written along with every later declaration of the
    same property on the same selector, recoloured or not, in the original order.
    The overrides load last, so without the later ones an override would beat a
    later rule it used to lose to (a desktop reset of a mobile menu's fill, say)."""
    items = list(decls(css))
    first = {}
    for i, (wrap, sel, prop, val, new) in enumerate(items):
        if new != val and (sel, prop) not in first:
            first[(sel, prop)] = i
    group = None
    for i, (wrap, sel, prop, val, new) in enumerate(items):
        k = (sel, prop)
        if k not in first or i < first[k]:
            continue
        if group and group[0] == wrap and group[1] == sel:
            group[2].append('%s: %s' % (prop, new))
        else:
            if group:
                yield group
            group = [wrap, sel, ['%s: %s' % (prop, new)]]
    if group:
        yield group


def sources():
    for p in SHEETS:
        yield None, (ROOT / p).read_text(encoding='utf-8')
    for page in sorted(ROOT.rglob('*.html')):
        rel = page.relative_to(ROOT).as_posix()
        if rel.startswith(('exports/', '.git/')) or rel in SKIP_PAGES:
            continue
        html = page.read_text(encoding='utf-8')
        path = '/' + rel[:-len('index.html')] if rel.endswith('index.html') else '/' + rel
        for m in re.finditer(r'<style[^>]*>(.*?)</style>', html, flags=re.S):
            yield path, m.group(1)


TOKENS = """/* Generated by scripts/season_css.py: the Christmas theme. Do not edit by hand;
   change the script and run it again. Active while <html> has .season-xmas,
   which js/season.js sets until 23:59 on 31 December (UK). */

/* --- Tokens: oxblood grounds, crimson and gold aurora, holly for actions,
   gold highlights, cream text. The aurora reads the four --c-* colours. */
html.season-xmas {
  --c-navy: #1f070c;
  --c-royal-deep: #5a0d1c;
  --c-royal: #8f1027;
  --c-sky: #b07a33;
  --c-surface: #fbf3ea;
  --c-slate: #c9aaa8;
  --c-navy-abyss: #160509;

  --accent: #1f7f4a;
  --accent-hover: #18693c;
  --accent-bright: #f0c35a;
  --xmas-accent-text: #7fd6a2;

  --field-bg: rgba(22, 5, 9, 0.72);
  --field-border: rgba(201, 170, 168, 0.32);
  --glass-fill: rgba(31, 7, 12, 0.62);
  --glass-fill-strong: rgba(31, 7, 12, 0.72);
  --glass-border: rgba(201, 170, 168, 0.28);
  --card-fill: rgba(26, 6, 10, 0.72);
  --hairline: rgba(201, 170, 168, 0.16);

  --shadow-sm: 0 2px 8px rgba(22, 5, 9, 0.4);
  --shadow-card: 0 18px 48px rgba(22, 5, 9, 0.5);
  --shadow-pill: 0 10px 30px rgba(22, 5, 9, 0.6), 0 2px 6px rgba(12, 3, 5, 0.5);
  --shadow-glow: 0 0 32px rgba(31, 127, 74, 0.45);
  --shadow-panel: 0 -24px 60px rgba(22, 5, 9, 0.5);

  --num-marker: #f0c35a;
  --hover-tint: rgba(90, 13, 28, 0.85);
  --globe-halo: rgba(217, 164, 65, 0.12);
  --focus-ring: #f0c35a;
  --hero-scrim: linear-gradient(100deg, rgba(22, 5, 9, 0.62) 0%, rgba(22, 5, 9, 0.34) 38%, rgba(22, 5, 9, 0) 66%);

  /* The Floor's chart lines: keep them apart from the red ground. */
  --bk-s1: #f0c35a;
  --bk-s2: #7fd6a2;
}
html.season-xmas body { background-color: #1f070c; }

/* The switch in the corner (js/season.js), styled for both looks: it is there all
   season, so it also shows on the blue site once someone turns the theme off. */
.season-toggle {
  position: fixed; right: 16px; bottom: 16px; z-index: 150;
  display: inline-flex; align-items: center; gap: 8px; min-height: 40px; padding: 0 14px 0 12px;
  border: 1px solid var(--glass-border); border-radius: 999px;
  background: var(--glass-fill-strong); -webkit-backdrop-filter: blur(12px); backdrop-filter: blur(12px);
  box-shadow: var(--shadow-sm); color: var(--text-primary);
  font: 500 0.8125rem/1 var(--font-body); cursor: pointer;
  transition: transform 160ms ease-out, background-color 160ms ease-out, border-color 160ms ease-out;
}
.season-toggle svg { flex: none; color: var(--accent-bright); }
.season-toggle__state { padding: 3px 7px; border-radius: 999px; font-size: 0.6875rem; font-weight: 600; letter-spacing: 0.02em; background: rgba(255, 255, 255, 0.08); color: var(--text-secondary); }
.season-toggle[aria-pressed="true"] .season-toggle__state { background: var(--accent); color: #fff; }
.season-toggle:active { transform: scale(0.97); }
.season-toggle:focus-visible { outline: 2px solid var(--focus-ring); outline-offset: 3px; }
@media (hover: hover) and (pointer: fine) { .season-toggle:hover { border-color: var(--text-secondary); } }
@media (prefers-reduced-motion: reduce) { .season-toggle { transition: none; } .season-toggle:active { transform: none; } }
@media print { .season-toggle { display: none; } }

/* Snow: a few slow flakes behind the content (js/season.js). */
.season-snow { position: absolute; inset: 0; width: 100%; height: 100%; pointer-events: none; }
"""


def main():
    seen, out = set(), [TOKENS, '\n/* --- Hard-coded blues, recoloured --------------------------------------- */\n']
    count = 0
    for page, css in sources():
        for wrap, sel, ds in rules(strip_comments(css)):
            key = (page, tuple(wrap), sel, tuple(ds))
            if key in seen:
                continue
            seen.add(key)
            rule = '%s { %s; }' % (prefix(sel, page), '; '.join(ds))
            for w in reversed(wrap):
                rule = '%s { %s }' % (w, rule)
            out.append(rule + '\n')
            count += 1
    OUT.write_text(''.join(out), encoding='utf-8', newline='\n')
    print('wrote', OUT.relative_to(ROOT), count, 'rules')


if __name__ == '__main__':
    main()
