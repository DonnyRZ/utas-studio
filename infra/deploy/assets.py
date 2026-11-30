"""Retain immutable Next assets for active and rollback releases; fail closed on missing evidence."""
import json
import re
import shutil
import sys
from pathlib import Path, PurePosixPath

def revision(value):
    if not re.fullmatch(r'[a-f0-9]{40}', value):
        raise ValueError('Invalid revision')
    return value

def safe_name(value):
    path = PurePosixPath(value)
    if not value or path.is_absolute() or '..' in path.parts or '\\' in value:
        raise ValueError('Unsafe asset path')
    return path

def record(site, sha, source):
    revision(sha)
    assets = site / 'gateway/assets/_next/static'
    manifests = site / 'assets-manifests'
    manifests.mkdir(mode=0o700, exist_ok=True)
    names = []
    for item in source.rglob('*'):
        if item.is_symlink():
            raise ValueError('Symlink asset')
        if not item.is_file():
            continue
        name = item.relative_to(source).as_posix(); safe_name(name)
        destination = assets / name
        if any(parent.is_symlink() for parent in [destination, *destination.parents]):
            raise ValueError('Symlink destination')
        destination.parent.mkdir(parents=True, exist_ok=True)
        if destination.exists() and item.read_bytes() != destination.read_bytes():
            raise ValueError('Immutable asset collision')
        if not destination.exists():
            temp = destination.with_name(destination.name + '.pending')
            shutil.copyfile(item, temp); temp.chmod(0o600); temp.replace(destination)
        names.append(name)
    if not names:
        raise ValueError('Empty asset manifest')
    temp = manifests / (sha + '.pending')
    temp.write_text(json.dumps(names)); temp.chmod(0o600); temp.replace(manifests / (sha + '.json'))

def cleanup(site):
    assets = site / 'gateway/assets/_next/static'
    manifests = site / 'assets-manifests'
    if any(parent.is_symlink() for root in [assets, manifests] for parent in [root, *root.parents]):
        raise ValueError('Symlink cleanup root')
    keep = set(); protected = set()
    for marker in ['active-commit', 'rollback-commit']:
        path = site / marker
        if not path.exists():
            if marker == 'active-commit': raise ValueError('Missing active revision')
            continue
        sha = revision(path.read_text().strip()); protected.add(sha)
        path = manifests / (sha + '.json')
        if path.is_symlink(): raise ValueError('Symlink manifest')
        names = json.loads(path.read_text())
        if not isinstance(names, list) or not names: raise ValueError('Empty protected manifest')
        for name in names:
            safe_name(name); keep.add(name)
    if any(item.is_symlink() for item in assets.rglob('*')):
        raise ValueError('Symlink asset')
    for item in assets.rglob('*'):
        if item.is_file() and item.relative_to(assets).as_posix() not in keep:
            item.unlink()
    for manifest in manifests.glob('*.json'):
        if revision(manifest.stem) not in protected: manifest.unlink()

if __name__ == '__main__':
    try:
        site = Path(sys.argv[2]).resolve()
        if sys.argv[1] == 'record': record(site, sys.argv[3], Path(sys.argv[4]))
        elif sys.argv[1] == 'cleanup': cleanup(site)
        else: raise ValueError('Unknown action')
    except Exception:
        print('Asset operation rejected; retained assets require operator review.', file=sys.stderr)
        sys.exit(1)
