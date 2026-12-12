"""Apply layout changes to VPS pages while keeping their existing handlers."""
from pathlib import Path
import hashlib
import re
import subprocess
import sys

root, revision = Path(sys.argv[1]), sys.argv[2]
base = '9c70b34b7002eeafee0a177d12846700895145ed'

def source(ref, file):
    return subprocess.check_output(['git', 'show', f'{ref}:{file}'], text=True)

def text(file):
    return (root / file).read_text()

def save(file, content):
    (root / file).write_text(content)

def replace_once(content, target, new, file):
    if content.count(target) != 1:
        raise SystemExit(f'Нужна сверка {file}. Изменился фрагмент {target[:72]}')
    return content.replace(target, new, 1)

page = 'public/index.html'
subprocess.run(
    ['git', 'show', f'{base}:{page}'],
    stdout=(root / '.home-before').open('w'), check=True)
subprocess.run(
    ['git', 'show', f'{revision}:{page}'],
    stdout=(root / '.home-after').open('w'), check=True)
merged = subprocess.run(
    ['git', 'merge-file', '-p', str(root / page), str(root / '.home-before'), str(root / '.home-after')],
    text=True, capture_output=True)
if merged.returncode:
    print('Конфликты главной', flush=True)
    print('\n'.join(line[:120] for line in merged.stdout.splitlines()
                    if line.startswith(('<<<<<<<', '=======', '>>>>>>>'))), flush=True)
    raise SystemExit('Нужно сверить исходник главной из контейнера')
save(page, merged.stdout)
css = 'public/home.css'
if (root / css).exists() and text(css) not in (source(base, css), source(revision, css)):
    raise SystemExit('Нужно сверить локальные стили home.css')
save(css, source(revision, css))
(root / '.home-before').unlink()
(root / '.home-after').unlink()

logo = re.search(r'<svg aria-hidden="true" class="pad"[^>]*>.*?</svg>', merged.stdout).group()
for name in ['account', 'admin', 'cabinet', 'developers']:
    file = f'public/{name}.html'
    live = text(file)
    if 'portal-design.css' not in live:
        live = replace_once(live, '</head>', '<link rel="stylesheet" href="portal-design.css">\n</head>', file)
    classes = 'pg-page pg-' + ('admin' if name == 'admin' else 'secondary') + '-page'
    live = live.replace('<body>', f'<body class="{classes}">', 1)
    live = live.replace('<header class="top">', '<header class="top pg-header">', 1)
    live = live.replace(' — Gamely</title>', ' — PlayGamely</title>', 1)
    live, count = re.subn(
        r'(<a\b[^>]*class="logo(?: pg-logo)?"[^>]*>).*?</a>',
        lambda m: m[1].replace('class="logo"', 'class="logo pg-logo"').replace('aria-label="Gamely,', 'aria-label="PlayGamely,')
        + logo + '<span>Play<b>Gamely</b></span></a>', live, count=1, flags=re.S)
    if not count or 'pg-page' not in live or 'pg-header' not in live:
        raise SystemExit('Нужно сверить шапку ' + file)
    save(file, live)

balls = 'public/games/ballsort/index.html'
live_balls = (root / balls).read_bytes()
if hashlib.sha256(live_balls).hexdigest() != '51c5c476b1862e6df7cf45c7985f72336111eebecb687030f7b4f81fdd1d13e1':
    raise SystemExit('Нужно сверить исходник «Сортировки шариков» из контейнера')
save(balls, source(revision, balls))

backend = 'server/app.js'
live = text(backend)
after = source(revision, backend)
covers = after[after.index('  const missingCoverArt'):after.index('  function catalogGames()')]
live = replace_once(live, '  function cardHtml(g) {', covers + '  function cardHtml(g) {', backend)
live = replace_once(live, '  function cardHtml(g) {\n', '  function cardHtml(g) {\n    const displayCover = catalogCover(g);\n', backend)
live = replace_once(live,
    'g.cover ? `<img src="${e(fileUrl(g.id, g.cover))}"',
    'displayCover ? `<img src="${e(displayCover)}"', backend)
left = live.index("    if (p === '/api/games' && m === 'GET') {")
right = live.index("    if (p === '/api/games' && m === 'POST')", left)
output = live[left:right]
parts = replace_once(output, '...g, tags:', '...g, display_cover: catalogCover(g), tags:', backend)
live = live[:left] + parts + live[right:]
calls = after[after.index('    const release = perekupReleaseDir'):after.index("    serveGameFile(req, res, id, rest, 'public, max-age=300');")]
target = "    serveGameFile(req, res, id, rest, 'public, max-age=300');"
live = replace_once(live, target, calls + target, backend)
start = after.index('  const perekupFiles')
end = after.index('  function serveGameFile(', start)
target = '  function serveGameFile('
live = replace_once(live, target, after[start:end] + target, backend)
save(backend, live)
