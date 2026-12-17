"""Build a reproducible unpacked-extension ZIP using only tracked runtime assets."""
import json
import re
from pathlib import Path
from zipfile import ZipFile, ZipInfo, ZIP_DEFLATED

ROOT = Path(__file__).resolve().parents[1]
manifest = json.loads((ROOT / 'manifest.json').read_text(encoding='utf-8'))
if manifest['manifest_version'] != 3 or not re.fullmatch(r'\d+(\.\d+){0,3}', manifest['version']):
    raise ValueError('Invalid MV3 manifest or version')

files = {'LICENSE', 'fonts/OFL.txt', 'manifest.json', manifest['background']['service_worker'],
         manifest['action']['default_popup'], *manifest['icons'].values(),
         *manifest['action']['default_icon'].values()}
for group in manifest.get('web_accessible_resources', []):
    files.update(group['resources'])
for script in manifest['content_scripts']:
    files.update(script.get('js', []))
    files.update(script.get('css', []))


def add_asset(parent, relative):
    path = (ROOT / parent).parent / relative
    key = path.resolve().relative_to(ROOT).as_posix()
    if key not in files:
        files.add(key)
        if key.endswith('.js'):
            scan_imports(key)


def scan_imports(name):
    source = (ROOT / name).read_text(encoding='utf-8')
    for ref in re.findall(r"""(?:from\s+|import\s*\(?\s*)["'](\.[^"']+)["']""", source):
        add_asset(name, ref)


popup = manifest['action']['default_popup']
for ref in re.findall(r"""(?:src|href)=["']([^"']+)["']""", (ROOT / popup).read_text(encoding='utf-8')):
    add_asset(popup, ref)
for file in list(files):
    if file.endswith('.js'):
        scan_imports(file)
output = ROOT / 'dist' / f"GemiTrans-{manifest['version']}.zip"
output.parent.mkdir(exist_ok=True)
with ZipFile(output, 'w') as archive:
    for name in sorted(files):
        if name not in {'LICENSE', 'fonts/OFL.txt', 'manifest.json'} and not re.fullmatch(
                r'fonts/[\w-]+\.woff2|(?:background|content|popup|styles|utils|icons)/[\w.-]+\.(?:js|css|html|png)', name):
            raise ValueError(f'Unexpected asset {name}')
        path = ROOT / name
        if path.is_symlink() or path.resolve().relative_to(ROOT).as_posix() != name:
            raise ValueError(f'Unexpected asset path {name}')
        info = ZipInfo(name)
        info.external_attr = 0o100644 << 16
        archive.writestr(info, path.read_bytes(), compress_type=ZIP_DEFLATED, compresslevel=9)
with ZipFile(output) as archive:
    if archive.testzip() or set(archive.namelist()) != files:
        raise ValueError('Archive verification failed')
print(f'{output.name} ({len(files)} files)')
