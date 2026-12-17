"""Run the page translation lifecycle in an isolated, offline Chrome profile."""
from pathlib import Path
import json
import re
import shutil
import subprocess
import tempfile

root = Path(__file__).resolve().parents[1]
chrome = shutil.which('google-chrome') or shutil.which('chromium')
if not chrome:
    raise SystemExit('Install Chrome or Chromium to run browser tests.')

with tempfile.TemporaryDirectory() as temp:
    files = Path(temp)
    fixture = (root / 'tests/navigation-browser.js').read_text(encoding='utf8')
    content = (root / 'content/content.js').read_text(encoding='utf8')
    (files / 'script.js').write_text(
        f"{fixture}\n;(function(chrome) {{\n{content}\n}})(extension);\n", encoding='utf8')
    # Resolve only font URLs that the manifest exposes to web pages.
    manifest = json.loads((root / 'manifest.json').read_text(encoding='utf8'))
    (files / 'fonts').mkdir()
    for group in manifest['web_accessible_resources']:
        for asset in group['resources']:
            if asset.endswith('.woff2'):
                shutil.copyfile(root / asset, files / asset)
    css = (root / 'styles/content.css').read_text(encoding='utf8')
    (files / 'content.css').write_text(css.replace('chrome-extension://__MSG_@@extension_id__/', './'), encoding='utf8')
    page = files / 'navigation.html'
    page.write_text('<!doctype html><html lang="en"><head><meta charset="utf-8">'
                    '<link rel="stylesheet" href="content.css">'
                    '<script defer src="script.js"></script></head>'
                    '<body><main>Initial article</main></body></html>', encoding='utf8')
    result = subprocess.run([chrome, '--headless', '--disable-gpu', '--no-first-run',
                             '--disable-background-networking', '--virtual-time-budget=15000',
                             '--user-data-dir=' + str(files / 'profile'), '--dump-dom',
                             page.as_uri() + '#/first'],
                            text=True, capture_output=True, timeout=40, check=True)
    body = re.search(r'<body[^>]*>', result.stdout)
    if not body or 'data-test="pass"' not in body[0]:
        raise SystemExit(result.stdout[-1200:] or result.stderr[-500:])
    print('PASS navigation, back, body replacement, stable text, editor exclusion and restore')
