#!/usr/bin/env python3
# SPDX-License-Identifier: MIT
"""Negative tests for qa/check_build.py against an already-built package root.

Run after `python3 pack.py` (or in the built output of `wushan.py web --checkout`):
    python3 qa/test_check_build.py [--root DIR]

Covers: clean output passes; tampered CSP hash, missing pack, flipped localFirst,
wrong hedgeMs (when present), the offline single-file size budget (proved by
lowering the limit, not by growing a fixture), and a build -> edit asset ->
rebuild -> check cycle that proves pack.py clears stale hashed files. Files are
restored in finally.
"""
from __future__ import annotations

import argparse
import contextlib
import importlib.util
import io
import json
import os
import re
import runpy
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path


def load_checker(root: Path):
    spec = importlib.util.spec_from_file_location('check_build_under_test', root / 'qa/check_build.py')
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


class Harness:
    def __init__(self, root: Path):
        self.root = root
        self.mod = load_checker(root)
        self.cases = 0

    def check(self):
        out, err = io.StringIO(), io.StringIO()
        with contextlib.redirect_stdout(out), contextlib.redirect_stderr(err):
            rc = self.mod.Checker(self.root).run()
        return rc, out.getvalue() + err.getvalue()

    def expect_fail(self, needle: str, label: str):
        rc, text = self.check()
        assert rc == 1 and needle in text, f'{label}: expected failure containing {needle!r}, got rc={rc}\n{text}'
        self.cases += 1

    def expect_pass(self, label: str):
        rc, text = self.check()
        assert rc == 0, f'{label}: expected pass, got rc={rc}\n{text}'
        self.cases += 1

    @staticmethod
    def read(path: Path) -> bytes:
        return path.read_bytes()

    @staticmethod
    def write(path: Path, data: bytes):
        path.write_bytes(data)

    def tamper(self, rel: str, pattern: bytes, replacement: bytes, needle: str, label: str):
        path = self.root / rel
        original = self.read(path)
        try:
            patched, count = re.subn(pattern, replacement, original, count=1)
            assert count == 1, f'{label}: pattern {pattern!r} not found in {rel}'
            self.write(path, patched)
            self.expect_fail(needle, label)
        finally:
            self.write(path, original)

    def check_landmarks(self):
        source = self.root / 'source/web'
        validate = runpy.run_path(str(source / 'build.py'))['validate']
        config = json.loads((source / 'customize.json').read_text(encoding='utf-8'))
        count = len(json.loads((source / 'src/places.json').read_text(encoding='utf-8')))
        stops = config['landmarks']
        # A local Fork may start at a different stop without changing the cover.
        validate(dict(config, start=stops[-1]['id'], shareBase=''), count)
        self.cases += 1
        cover = (source / 'src/direct.html').read_text(encoding='utf-8')
        target = re.search(r"""\bdata-place\s*=\s*["']([^"']+)["']""", cover)[1]
        for change, marker in [
            (dict(landmarks=[*stops, dict(stops[0], id='album')]), '#album'),
            (dict(landmarks=[*stops, dict(stops[0], id='no-door', site='unknown')]), '建筑入口'),
            (dict(landmarks=[*stops, dict(stops[0], id='bad-pin', site='xy', pin=[1, 2])]), 'pin'),
            (dict(landmarks=[*stops, dict(stops[0], id='bad-xyz', position=[0, 0, float("nan")])]), '地标配置'),
            (dict(landmarks=[stop for stop in stops if stop['id'] != target]), '四季封面'),
            (dict(shareBase='https://example.org/?share=1/'), 'shareBase'),
            (dict(shareBase='https://user@example.org/'), 'shareBase'),
        ]:
            try:
                validate({**config, **change}, count)
            except ValueError as exc:
                assert marker in str(exc), str(exc)
                self.cases += 1
            else:
                raise AssertionError(f'expected rejection for {marker}')

    def run(self):
        self.expect_pass('clean build')
        self.check_landmarks()

        # Offline single-file budget: lower the limit below the real page size
        # so the guard fires without building a 100 MB fixture.
        offline_index = self.root / 'source/web/dist/offline/index.html'
        original_limit = self.mod.MAX_OFFLINE_BYTES
        try:
            self.mod.MAX_OFFLINE_BYTES = offline_index.stat().st_size - 1
            self.expect_fail('offline single-file page', 'offline size budget')
        finally:
            self.mod.MAX_OFFLINE_BYTES = original_limit
        self.expect_pass('offline budget restored')

        # CSP hash in policy.txt no longer matches the inline script/meta.
        policy = self.root / 'source/web/dist/static/policy.txt'
        original = self.read(policy)
        try:
            self.write(policy, original.replace(b"script-src 'sha256-", b"script-src 'sha256-X", 1))
            self.expect_fail('policy.txt does not match', 'tampered CSP hash')
        finally:
            self.write(policy, original)

        # Delete one published data pack -> publish/data no longer matches github build.
        data_dir = self.root / 'publish/data'
        victim = sorted(data_dir.glob('*.bin'))[0]
        original = self.read(victim)
        try:
            victim.unlink()
            self.expect_fail('publish/data', 'missing pack')
        finally:
            self.write(victim, original)

        # Flip runtime localFirst in static/index.html -> mode flag + manifest mirror mismatch.
        self.tamper('source/web/dist/static/index.html', rb'"localFirst":\s*true',
                    b'"localFirst": false', 'localFirst', 'flipped static localFirst')

        # If the runtime hedge has landed, a wrong github hedgeMs must fail.
        github_index = self.root / 'source/web/dist/github/index.html'
        if re.search(rb'"hedgeMs":\s*\d+', self.read(github_index)):
            self.tamper('source/web/dist/github/index.html', rb'"hedgeMs":\s*\d+',
                        b'"hedgeMs": 1500', 'hedgeMs', 'wrong github hedgeMs')
        else:
            print('SKIP wrong hedgeMs (runtime hedge not in this branch)')

        # build -> edit one packed asset -> rebuild -> check: old pack must vanish,
        # new manifest/check must pass. Other exports must survive the rebuild.
        other = self.root / 'source/web/dist/xiaolan.glb'
        other.write_bytes(b'independent export')
        manifest = json.loads((self.root / 'source/web/dist/github/manifest.json').read_text(encoding='utf-8'))
        entry = next(v for v in manifest['files'].values()
                     if v['path'].startswith('web/assets/') and v['path'].endswith('.webp'))
        # manifest path is web/assets/... (remote layout); the local source is source/web/assets/...
        asset = self.root / 'source/web' / entry['path'].removeprefix('web/')
        old_pack = f"data/{entry['sha256'][:24]}.bin"
        original = self.read(asset)
        rebuilt = False
        try:
            self.write(asset, original + b'\0')
            self.rebuild()
            rebuilt = True
            assert other.read_bytes() == b'independent export', 'unrelated GLB was overwritten'
            assert not (self.root / 'source/web/dist/github' / old_pack).exists(), \
                f'old pack {old_pack} survived rebuild'
            assert not (self.root / 'publish' / old_pack).exists(), f'old pack {old_pack} survived in publish'
            self.expect_pass('rebuild after asset edit')
        finally:
            self.write(asset, original)
            if rebuilt:
                self.rebuild()
            self.expect_pass('restored build')

        print(f'OK test_check_build: {self.cases} cases')
        return 0

    def rebuild(self):
        env = {**os.environ, 'PYTHONDONTWRITEBYTECODE': '1'}
        result = subprocess.run([sys.executable, 'pack.py'], cwd=self.root, env=env,
                                capture_output=True, text=True)
        assert result.returncode == 0, f'pack.py failed:\n{result.stdout}\n{result.stderr}'


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--root', type=Path, default=Path(__file__).resolve().parent.parent)
    args = parser.parse_args()
    root = args.root.resolve()
    if not (root / 'pack.py').is_file():
        parser.error(f'{root} is not a built web package root')
    # Mutate only a disposable copy, even when someone runs the suite directly
    # from a checkout and interrupts it halfway through.
    if any(p.is_symlink() for p in root.rglob('*')):
        parser.error('run the destructive checks from a package without symlinks')
    with tempfile.TemporaryDirectory() as temp:
        copy = shutil.copytree(root, Path(temp) / 'web',
                               ignore=shutil.ignore_patterns('.git', '.venv', 'node_modules', '__pycache__'))
        return Harness(copy.resolve()).run()


if __name__ == '__main__':
    raise SystemExit(main())
