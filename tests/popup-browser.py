"""Run the extension popup in an isolated Chrome profile without credentials."""
from pathlib import Path
import re
import shutil
import subprocess
import tempfile

root = Path(__file__).resolve().parents[1]
chrome = shutil.which('google-chrome') or shutil.which('chromium')
if not chrome:
    raise SystemExit('Install Chrome or Chromium to run browser tests.')
out = root / 'build' / 'popup'
out.mkdir(parents=True, exist_ok=True)

with tempfile.TemporaryDirectory() as temp:
    files = Path(temp)
    shutil.copytree(root / 'icons', files / 'icons')
    shutil.copytree(root / 'fonts', files / 'fonts')
    shutil.copytree(root / 'popup', files / 'popup')
    script = files / 'popup' / 'popup.js'
    fixture = (root / 'tests' / 'popup-browser.js').read_text(encoding='utf8')
    script.write_text(f"{fixture}\n;(function(chrome) {{\n{script.read_text(encoding='utf8')}\n}})(extension);\n", encoding='utf8')
    url = (files / 'popup' / 'popup.html').as_uri()
    args = [chrome, '--headless', '--disable-gpu',
            '--no-first-run', '--disable-background-networking', '--virtual-time-budget=5500',
            '--user-data-dir=' + str(files / 'profile')]
    for scenario in ('translate', 'settings', 'usage', 'first', 'progress', 'translated', 'dark',
                     'restricted', 'errors', 'test', 'narrow'):
        capture = ['--window-size=320,540' if scenario == 'narrow' else '--window-size=392,600']
        if scenario not in ('test', 'narrow', 'restricted', 'errors'):
            capture += ['--hide-scrollbars', f'--screenshot={out / (scenario + ".png")}']
        if scenario == 'dark':
            capture.append('--force-dark-mode')
        result = subprocess.run([*args, '--dump-dom', *capture, url + '#' + scenario],
                                text=True, capture_output=True, timeout=30, check=True)
        body = re.search(r'<body[^>]*>', result.stdout)
        if not body or 'data-test="pass"' not in body[0]:
            raise SystemExit(f"{scenario}: {body[0] if body else result.stderr[-500:]}")
        print('PASS', scenario)
