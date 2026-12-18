#!/usr/bin/env python3
# SPDX-License-Identifier: MIT
"""Verify built web outputs before publishing (no browser, no network).

Run from the web package root, or point at a `wushan.py web --checkout` output:

    python3 qa/check_build.py [--root DIR]

`pack.py` already checks the 74 pack paths/SHA-256 values and film/album names
while building. This script checks the *outputs* it does not pin:

  * the CSP hash in policy.txt, the inline <script>, and the meta tag match;
  * github/static/offline/portable agree on packs, media, starts and flags;
  * offline inlines every pack/media byte with the manifest's hash and size
    (pack.py does not hash offline/portable inline data);
  * the offline single-file page stays within the 100,000,000-byte budget
    (carried over from the removed arena/build.py Web single-file limit);
  * publish/ is exactly the github build; CDN zips carry the static build with
    the expected CSP/cache headers; wushan-ride.zip carries the offline page;
  * the source zip contains the QA scripts and no build outputs;
  * the github fallback hedge is configured consistently (hedgeMs 3000/0);
  * the external data origins and PWA icon set did not change silently.

It does not check layout/JS execution (cover_qa.py, loadcheck.py, ui_qa.py
error) or WebGL (manual suites). A CSP hash check here proves the page's own
meta/header values agree; it cannot prove a host sends the configured headers.
"""
from __future__ import annotations

import argparse
import base64
import hashlib
import html
import json
import re
import sys
import zipfile
from pathlib import Path

MODES = ('github', 'static', 'portable', 'offline')
PACK_COUNT = 74
# The removed arena/build.py rejected Web single-file pages over 100 MB. Keep
# the same budget for the integrated offline page before publishing; 2026-12-18
# build is ~87.5 MB, so accidental asset growth would otherwise go unnoticed.
MAX_OFFLINE_BYTES = 100_000_000
INLINE_PACKS = {'grade', 'pavement', 'districts', 'detail744', 'grip', 'yellow', 'fleet', 'arenaIndoor', 'arenaShell', 'arenaLayer',
                'site.base', 'site.nav', 'site.hs', 'site.js', 'site.xy', 'site.signs', 'site.facade'}
ICONS = ('favicon.ico', 'favicon-32.png', 'favicon.svg', 'apple-touch-icon.png',
         'site.webmanifest', 'wushan-192.png', 'wushan-512.png')
SOURCE_RE = re.compile(
    r'^https://(raw\.githubusercontent\.com/KevinYoung-Kw/scau-four-seasons/[0-9a-f]{40}/'
    r'|cdn\.jsdelivr\.net/gh/KevinYoung-Kw/scau-four-seasons@[0-9a-f]{40}/)$')
SHA_RE = re.compile(r'^[0-9a-f]{64}$')
SCRIPT_RE = re.compile(r'<script>(.*?)</script>', re.S)
META_RE = re.compile(r'<meta http-equiv="Content-Security-Policy" content="([^"]*)">')
ZIP_FORBIDDEN = ('source/web/dist/', 'publish/', 'delivery/', 'cover-tests/', '.git/')
ZIP_REQUIRED = (
    'pack.py', 'cover_qa.py', 'loadcheck.py', 'ui_qa.py', 'routes_qa.py', 'screen_qa.py',
    'collision_qa.py', 'secret_qa.py', 'testfleet.py', 'test47/qa/bridge_qa.py',
    'test47/qa/boarding.py', 'solar-tests/check_daylight.py', 'gpu-tests/regression.py',
    'qa/browser.py', 'qa/check_build.py', 'qa/test_districts_check.py',
    'qa/test_check_build.py', 'qa/test_bundled_lists.py', 'LICENSE-MIT', 'source/LICENSE-MIT',
    'source/web/build_online.py',
    'source/web/arena-client.js', 'source/web/src/arena/app.js',
    'source/web/src/gl.js', 'source/web/tools/check_ground.cjs',
    'source/web/src/share.js', 'source/web/tools/share_check.cjs',
    'source/web/tools/share_landing_probe.cjs', 'source/web/src/failure.js',
    'qa/failure/context_loss_b450m.py', 'qa/failure/helpers.test.cjs',
    'qa/failure/failure_ui.cjs',
)
DELIVERY_FILES = {
    'EdgeOne-Pages.zip', 'Cloudflare-Pages.zip', '构建与复测.zip',
    '五山来信 · 双车离线版.html', '五山来信 · 在线试玩.html',
}
COMMON_HEADERS = {
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'no-referrer',
    'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
}
ASSET_HEADERS = {
    'Cache-Control': 'public, max-age=31536000, immutable',
    'Cross-Origin-Resource-Policy': 'same-origin',
}
ROOT_HEADERS = {'Cache-Control': 'no-cache'}


class Checker:
    def __init__(self, root: Path):
        self.root = root
        self.errors: list[str] = []
        self.checks = 0

    def check(self, ok: bool, message: str) -> bool:
        self.checks += 1
        if not ok:
            self.errors.append(message)
        return ok

    def fail(self, message: str) -> None:
        self.checks += 1
        self.errors.append(message)

    def sha(self, data: bytes) -> str:
        return hashlib.sha256(data).hexdigest()

    def sha_file(self, path: Path) -> str:
        h = hashlib.sha256()
        with path.open('rb') as fh:
            for chunk in iter(lambda: fh.read(1 << 20), b''):
                h.update(chunk)
        return h.hexdigest()

    def zip_sha(self, archive: zipfile.ZipFile, name: str) -> str:
        h = hashlib.sha256()
        with archive.open(name) as stream:
            for chunk in iter(lambda: stream.read(1 << 20), b''):
                h.update(chunk)
        return h.hexdigest()

    def read_manifest(self, path: Path, label: str):
        """Return the runtime manifest embedded in index.html, or None."""
        try:
            page = path.read_text(encoding='utf-8')
        except OSError as exc:
            self.fail(f'{label}: cannot read {path}: {exc}')
            return None, None
        blocks = SCRIPT_RE.findall(page)
        if not self.check(len(blocks) == 1, f'{label}: expected one inline <script>, found {len(blocks)}'):
            return None, page
        tags = re.findall(r'<script[^>]*>', page)
        self.check(len(tags) == 1 and tags[0] == '<script>',
                   f'{label}: expected a single unadorned inline script tag')
        marker = 'const directManifest='
        if not self.check(marker in blocks[0], f'{label}: inline manifest marker missing'):
            return None, page
        try:
            runtime, _ = json.JSONDecoder().raw_decode(blocks[0][blocks[0].index(marker) + len(marker):])
        except ValueError as exc:
            self.fail(f'{label}: inline manifest is not valid JSON: {exc}')
            return None, page
        return runtime, page

    def run(self) -> int:
        root = self.root
        dist = root / 'source/web/dist'
        publish = root / 'publish'
        delivery = root / 'delivery'
        for path in (dist, publish, delivery):
            if not path.is_dir():
                self.fail(f'missing build output: {path}; run python3 pack.py first')
        if self.errors:
            return self.report()

        src_hashes: dict[str, str] = {}
        media_hashes: dict[str, dict[str, str]] = {}
        mode_summary: dict[str, dict] = {}

        for mode in MODES:
            d = dist / mode
            label = f'dist/{mode}'
            manifest_path = d / 'manifest.json'
            policy_path = d / 'policy.txt'
            index_path = d / 'index.html'
            for p in (manifest_path, policy_path, index_path):
                if not self.check(p.is_file(), f'{label}: missing {p.name}'):
                    continue
            if not all(p.is_file() for p in (manifest_path, policy_path, index_path)):
                continue
            try:
                manifest = json.loads(manifest_path.read_text(encoding='utf-8'))
            except ValueError as exc:
                self.fail(f'{label}: manifest.json invalid: {exc}')
                continue
            runtime, page = self.read_manifest(index_path, label)
            if runtime is None:
                continue

            if mode == 'offline':
                size = index_path.stat().st_size
                self.check(size <= MAX_OFFLINE_BYTES,
                           f'{label}: offline single-file page is {size} bytes, '
                           f'over the {MAX_OFFLINE_BYTES} byte budget')

            script = SCRIPT_RE.findall(page)[0]
            script_hash = base64.b64encode(hashlib.sha256(script.encode()).digest()).decode()
            src_hashes[mode] = script_hash
            policy = policy_path.read_text(encoding='utf-8').strip()

            sources = runtime.get('sources')
            self.check(isinstance(sources, list) and len(sources) == 2
                       and all(isinstance(s, str) and SOURCE_RE.match(s) for s in sources),
                       f'{label}: unexpected data sources {sources!r}')
            sources = sources if isinstance(sources, list) else []
            starts = runtime.get('starts')
            start_ids = {item[0] for item in starts if isinstance(item, list) and len(item) == 2} \
                if isinstance(starts, list) else set()
            self.check(bool(start_ids) and len(start_ids) == len(starts)
                       and runtime.get('defaultStart') in start_ids,
                       f'{label}: starts/defaultStart invalid')
            # static/ is the CDN/local-first target. github stays external-first
            # with the timed same-origin hedge (hedgeMs), coordinated with the
            # asset-fallback branch; portable/offline are unchanged.
            expected_local = {'github': False, 'static': True, 'portable': False, 'offline': False}[mode]
            self.check(runtime.get('localFirst') is expected_local,
                       f'{label}: localFirst={runtime.get("localFirst")!r}, expected {expected_local}')
            self.check(runtime.get('offline') is (mode == 'offline'),
                       f'{label}: offline={runtime.get("offline")!r} for mode {mode}')
            if 'hedgeMs' in runtime:
                hedge = runtime['hedgeMs']
                expected_hedge = 3000 if mode == 'github' else 0
                self.check(isinstance(hedge, (int, float)) and not isinstance(hedge, bool)
                           and hedge == expected_hedge,
                           f'{label}: hedgeMs={hedge!r}, expected {expected_hedge}')

            expected_policy = (
                "default-src 'none'; script-src 'sha256-" + script_hash + "'; "
                "style-src 'unsafe-inline'; connect-src 'self' " + ' '.join(sources) + "; "
                "img-src 'self' data: blob:; media-src 'self' blob:; manifest-src 'self'; "
                "frame-ancestors 'self'; base-uri 'none'; form-action 'none';")
            self.check(policy == expected_policy,
                       f'{label}: policy.txt does not match script hash/sources/expected directives')
            metas = META_RE.findall(page)
            if mode == 'portable':
                self.check(len(metas) <= 1, f'{label}: multiple CSP meta tags')
                if metas:
                    self.check(html.unescape(metas[0]) == expected_policy.replace("frame-ancestors 'self'; ", ''),
                               f'{label}: meta CSP does not match policy.txt')
            else:
                self.check(len(metas) == 1, f'{label}: expected one CSP meta tag, found {len(metas)}')
                if metas:
                    self.check(html.unescape(metas[0]) == expected_policy.replace("frame-ancestors 'self'; ", ''),
                               f'{label}: meta CSP does not match policy.txt')

            # manifest.json mirrors the runtime manifest minus icons (and is
            # the file pack.py's hardening checks read).
            plain = {k: v for k, v in manifest.items() if k != 'icons'}
            self.check(plain == runtime, f'{label}: manifest.json differs from the inline runtime manifest')
            expected_icons = list(ICONS) if mode in ('github', 'static') else []
            self.check(sorted(manifest.get('icons', [])) == sorted(expected_icons),
                       f'{label}: icons={manifest.get("icons")!r}')
            files = runtime.get('files')
            if not self.check(isinstance(files, dict) and len(files) == PACK_COUNT,
                              f'{label}: expected {PACK_COUNT} pack entries, got '
                              f'{len(files) if isinstance(files, dict) else type(files).__name__}'):
                continue
            packs = {}
            for key, info in files.items():
                if not (isinstance(info, dict) and isinstance(info.get('sha256'), str)
                        and SHA_RE.match(info['sha256']) and isinstance(info.get('size'), int)
                        and info['size'] > 0 and isinstance(info.get('path'), str)
                        and info['path'].startswith('web/')):
                    self.fail(f'{label}: malformed file entry {key!r}')
                    continue
                digest, size = info['sha256'], info['size']
                expected_pack = f'data/{digest[:24]}.bin'
                if mode in ('github', 'static'):
                    self.check(info.get('pack') == expected_pack, f'{label}: {key} pack path does not match sha256')
                    self.check('inline' not in info, f'{label}: {key} unexpectedly inlined')
                    path = d / expected_pack
                    if self.check(path.is_file(), f'{label}: missing pack {expected_pack} for {key}'):
                        self.check(self.sha_file(path) == digest and path.stat().st_size == size,
                                   f'{label}: pack {expected_pack} hash/size mismatch for {key}')
                    packs[key] = expected_pack
                elif mode == 'offline':
                    self.check(info.get('pack') == expected_pack, f'{label}: offline {key} pack path mismatch')
                    self.check('inline' in info, f'{label}: offline {key} is not inlined')
                    raw = info.get('inline')
                    if self.check(isinstance(raw, str) and raw, f'{label}: offline {key} has no inline data'):
                        try:
                            data = base64.b64decode(raw, validate=True)
                        except ValueError:
                            self.fail(f'{label}: offline {key} inline base64 invalid')
                            continue
                        self.check(len(data) == size and self.sha(data) == digest,
                                   f'{label}: offline {key} inline bytes differ from manifest hash/size')
                else:  # portable
                    if key in INLINE_PACKS:
                        self.check(info.get('pack') == expected_pack and 'inline' in info,
                                   f'{label}: portable {key} should be inlined')
                        raw = info.get('inline')
                        if self.check(isinstance(raw, str) and raw, f'{label}: portable {key} has no inline data'):
                            try:
                                data = base64.b64decode(raw, validate=True)
                            except ValueError:
                                self.fail(f'{label}: portable {key} inline base64 invalid')
                                continue
                            self.check(len(data) == size and self.sha(data) == digest,
                                       f'{label}: portable {key} inline bytes differ from manifest hash/size')
                    else:
                        self.check('inline' not in info and 'pack' not in info,
                                   f'{label}: portable {key} should stay external')

            # Media: same subjects/content in every mode; external in
            # github/static, inline in portable/offline.
            got_media = {}
            for kind in ('films', 'album'):
                entries = runtime.get(kind)
                if not self.check(isinstance(entries, dict) and entries, f'{label}: {kind} missing'):
                    continue
                for subject, entry in entries.items():
                    if not isinstance(entry, dict):
                        self.fail(f'{label}: {kind}.{subject} malformed')
                        continue
                    if mode in ('portable', 'offline'):
                        raw = entry.get('inline')
                        if not self.check(isinstance(raw, str) and raw, f'{label}: {kind}.{subject} not inlined'):
                            continue
                        try:
                            data = base64.b64decode(raw, validate=True)
                        except ValueError:
                            self.fail(f'{label}: {kind}.{subject} inline base64 invalid')
                            continue
                        if kind == 'films':
                            self.check(len(data) > 8 and data[4:8] == b'ftyp', f'{label}: {kind}.{subject} not an MP4')
                        else:
                            self.check(data[:4] == b'RIFF' and data[8:12] == b'WEBP', f'{label}: {kind}.{subject} not a WebP')
                        got_media[f'{kind}.{subject}'] = self.sha(data)
                    else:
                        path_rel = entry.get('path', '')
                        stem = path_rel.rsplit('/', 1)[-1].split('.', 1)[0]
                        if not self.check(path_rel.startswith('data/') and real_24(stem),
                                          f'{label}: {kind}.{subject} bad path {path_rel!r}'):
                            continue
                        file = d / path_rel
                        if not self.check(file.is_file(), f'{label}: missing media {path_rel}'):
                            continue
                        digest = self.sha_file(file)
                        self.check(digest.startswith(stem), f'{label}: {path_rel} name does not match content hash')
                        got_media[f'{kind}.{subject}'] = digest
            media_hashes[mode] = got_media

            # Data directory contents match exactly what the manifest references.
            data_dir = d / 'data'
            actual_data = sorted(p.name for p in data_dir.iterdir()) if data_dir.is_dir() else []
            if mode in ('github', 'static'):
                expected_data = sorted({p.split('/', 1)[1] for p in packs.values()}
                                       | {v['path'].split('/', 1)[1] for v in runtime['films'].values()}
                                       | {v['path'].split('/', 1)[1] for v in runtime['album'].values()})
                self.check(actual_data == expected_data,
                           f'{label}: data/ has {len(actual_data)} files, expected {len(expected_data)}')
            else:
                self.check(not actual_data, f'{label}: data/ should be empty for {mode}, has {len(actual_data)} files')

            top = sorted(p.name for p in d.iterdir() if p.is_file())
            expected_top = sorted({'index.html', 'manifest.json', 'policy.txt'}
                                  | (set(ICONS) if mode in ('github', 'static') else set()))
            self.check(top == expected_top, f'{label}: unexpected top-level files: '
                                                   f'{sorted(set(top) ^ set(expected_top))}')
            if mode in ('github', 'static'):
                for icon in ICONS:
                    icon_path = d / icon
                    if self.check(icon_path.is_file(), f'{label}: missing icon {icon}'):
                        if icon == 'site.webmanifest':
                            try:
                                webmanifest = json.loads(icon_path.read_text(encoding='utf-8'))
                            except ValueError:
                                self.fail(f'{label}: site.webmanifest is not valid JSON')
                            else:
                                for item in webmanifest.get('icons', []):
                                    src = item.get('src', '').lstrip('./')
                                    self.check((d / src).is_file(), f'{label}: webmanifest icon {src} missing')
            mode_summary[mode] = {
                'films': sorted(runtime.get('films', {})),
                'album': sorted(runtime.get('album', {})),
                'starts': runtime.get('starts'),
                'defaultStart': runtime.get('defaultStart'),
                'sections': runtime.get('sections'),
                'hashes': {k: v.get('sha256') for k, v in files.items()},
            }

        # Cross-mode agreement.
        self.check(set(src_hashes) == set(MODES) and all(src_hashes.values()),
                   'script hash missing for a mode')
        for mode in ('static', 'portable', 'offline'):
            if mode in media_hashes and 'github' in media_hashes:
                self.check(media_hashes[mode] == media_hashes['github'],
                           f'media content differs between {mode} and github')
        for mode in ('static', 'portable', 'offline'):
            if mode in mode_summary and 'github' in mode_summary:
                summary, github = mode_summary[mode], mode_summary['github']
                for kind in ('films', 'album', 'starts', 'defaultStart', 'sections'):
                    self.check(summary[kind] == github[kind],
                               f'{mode}: {kind} differs from github build')
                self.check(summary['hashes'] == github['hashes'],
                           f'{mode}: pack hashes differ from github build')

        # publish/ is the github build.
        expected_publish = {'index.html', 'credits.txt', '.nojekyll', 'wushan-ride.zip',
                            'wushan-source.zip', *ICONS}
        actual_publish = sorted(p.name for p in publish.iterdir())
        self.check(sorted(actual_publish) == sorted(expected_publish | {'data'}),
                   f'publish/: unexpected files {sorted(set(actual_publish) ^ (expected_publish | {"data"}))}')
        github_dist = dist / 'github'
        publish_index = publish / 'index.html'
        if self.check(publish_index.is_file() and (github_dist / 'index.html').is_file(),
                      'publish/index.html or github build missing'):
            self.check(self.sha_file(publish_index) == self.sha_file(github_dist / 'index.html'),
                       'publish/index.html differs from dist/github/index.html')
        for icon in ICONS:
            self.check((publish / icon).is_file() and (github_dist / icon).is_file()
                       and self.sha_file(publish / icon) == self.sha_file(github_dist / icon),
                       f'publish/{icon} missing or differs from github build')
        publish_data = publish / 'data'
        github_data = github_dist / 'data'
        publish_names = sorted(p.name for p in publish_data.iterdir()) if publish_data.is_dir() else []
        github_names = sorted(p.name for p in github_data.iterdir()) if github_data.is_dir() else []
        self.check(publish_names == github_names and len(github_names) > 0,
                   'publish/data does not match dist/github/data contents')
        if publish_names == github_names:
            for i, name in enumerate(github_names):
                if self.sha_file(github_data / name) != self.sha_file(publish_data / name):
                    self.fail(f'publish/data/{name} differs from github build')
                    break
            else:
                self.checks += 1
        credits = publish / 'credits.txt'
        if self.check(credits.is_file(), 'publish/credits.txt missing'):
            text = credits.read_text(encoding='utf-8')
            for token in ('MIT', 'OpenStreetMap', 'GEDTM30', 'Copernicus'):
                self.check(token in text, f'publish/credits.txt missing attribution {token!r}')

        # delivery zips/pages.
        actual_delivery = sorted(p.name for p in delivery.iterdir())
        self.check(sorted(actual_delivery) == sorted(DELIVERY_FILES),
                   f'delivery/: unexpected files {sorted(set(actual_delivery) ^ DELIVERY_FILES)}')
        for name, mode in (('五山来信 · 双车离线版.html', 'offline'), ('五山来信 · 在线试玩.html', 'portable')):
            page = delivery / name
            self.check(page.is_file() and self.sha_file(page) == self.sha_file(dist / mode / 'index.html'),
                       f'delivery/{name} differs from dist/{mode}/index.html')
        self.check_delivery_zip(delivery / 'EdgeOne-Pages.zip', 'edgeone', dist / 'static')
        self.check_delivery_zip(delivery / 'Cloudflare-Pages.zip', 'cloudflare', dist / 'static')
        self.check_source_zip(publish / 'wushan-source.zip', delivery / '构建与复测.zip')
        self.check_ride_zip(publish / 'wushan-ride.zip', dist / 'offline' / 'index.html', credits)
        return self.report()

    def expected_headers(self, policy: str) -> dict[str, dict[str, str]]:
        return {
            '/*': {'Content-Security-Policy': policy, **COMMON_HEADERS},
            '/data/*': dict(ASSET_HEADERS),
            '/': dict(ROOT_HEADERS),
        }

    def check_delivery_zip(self, path: Path, kind: str, static_dist: Path) -> None:
        label = f'delivery/{path.name}'
        if not self.check(path.is_file(), f'{label}: missing'):
            return
        policy_path = static_dist / 'policy.txt'
        if not self.check(policy_path.is_file(), f'{label}: static policy missing'):
            return
        policy = policy_path.read_text(encoding='utf-8').strip()
        expected_headers = self.expected_headers(policy)
        try:
            with zipfile.ZipFile(path) as z:
                names = z.namelist()
                header_entry = 'edgeone.json' if kind == 'edgeone' else '_headers'
                expected = sorted({'index.html', 'credits.txt', header_entry, *ICONS}
                                  | {f'data/{p.name}' for p in (static_dist / 'data').iterdir()})
                self.check(sorted(names) == expected and len(names) == len(set(names)),
                           f'{label}: entries differ from static build')
                for entry in names:
                    if entry == header_entry:
                        continue
                    file = static_dist / entry
                    if entry == 'credits.txt':
                        file = self.root / 'publish' / 'credits.txt'
                    if not file.is_file() or self.zip_sha(z, entry) != self.sha_file(file):
                        self.fail(f'{label}: {entry} differs from release files')
                        break
                else:
                    self.checks += 1
                if kind == 'edgeone':
                    data = json.loads(z.read('edgeone.json').decode('utf-8'))
                    got = {rule.get('source'): {h.get('key'): h.get('value') for h in rule.get('headers', [])}
                           for rule in data.get('headers', [])}
                else:
                    got = parse_headers(z.read('_headers').decode('utf-8'))
                self.check(got == expected_headers,
                           f'{label}: CSP/cache header rules differ: {got!r}')
        except (zipfile.BadZipFile, KeyError, ValueError) as exc:
            self.fail(f'{label}: unreadable: {exc}')

    def check_source_zip(self, source_zip: Path, build_zip: Path) -> None:
        if not self.check(source_zip.is_file() and build_zip.is_file(), 'source/build zip missing'):
            return
        self.check(self.sha_file(source_zip) == self.sha_file(build_zip),
                   'publish/wushan-source.zip differs from delivery/构建与复测.zip')
        try:
            with zipfile.ZipFile(source_zip) as z:
                names = z.namelist()
                for name in names:
                    path = self.root / name
                    if (not name or '\\' in name or ':' in name or name.startswith('/')
                            or any(part in {'', '.', '..'} for part in name.split('/'))
                            or not path.resolve().is_relative_to(self.root) or not path.is_file()
                            or self.zip_sha(z, name) != self.sha_file(path)):
                        self.fail(f'wushan-source.zip: unexpected or stale source file: {name}')
                        break
        except zipfile.BadZipFile as exc:
            self.fail(f'wushan-source.zip unreadable: {exc}')
            return
        self.check(len(names) == len(set(names)), 'wushan-source.zip has duplicate entries')
        for entry in names:
            if any(entry.startswith(prefix) for prefix in ZIP_FORBIDDEN) \
                    or '__pycache__' in entry or entry.endswith(('.pyc', '.DS_Store')) \
                    or entry.startswith(('cover-tests/', 'error-')):
                self.fail(f'wushan-source.zip contains build/cache artifact: {entry}')
                break
        else:
            self.checks += 1
        required = list(ZIP_REQUIRED)
        qa_files = [p.name for p in self.root.glob('*_qa.py')] + \
                   [p.relative_to(self.root).as_posix() for p in (self.root / 'qa').rglob('*')
                    if p.suffix in {'.py', '.cjs'}] + \
                   ['loadcheck.py', 'touch_qa.py', 'testfleet.py', 'test_ui.sh', 'bike.cjs']
        missing = [entry for entry in [*required, *sorted(set(qa_files))] if entry not in names]
        self.check(not missing, f'wushan-source.zip missing QA/source entries: {missing}')

    def check_ride_zip(self, path: Path, offline_html: Path, credits: Path) -> None:
        label = 'publish/wushan-ride.zip'
        if not self.check(path.is_file(), f'{label}: missing'):
            return
        try:
            with zipfile.ZipFile(path) as z:
                names = sorted(z.namelist())
                self.check(names == ['credits.txt', 'wushan-ride.html'],
                           f'{label}: unexpected entries {names}')
                self.check('wushan-ride.html' in names
                           and self.zip_sha(z, 'wushan-ride.html') == self.sha_file(offline_html),
                           f'{label}: page differs from dist/offline/index.html')
                self.check('credits.txt' in names and credits.is_file()
                           and self.zip_sha(z, 'credits.txt') == self.sha_file(credits),
                           f'{label}: credits differ from publish/credits.txt')
        except zipfile.BadZipFile as exc:
            self.fail(f'{label}: unreadable: {exc}')

    def report(self) -> int:
        if self.errors:
            print(f'FAIL check_build: {len(self.errors)} problem(s) in {self.checks} checks', file=sys.stderr)
            for error in self.errors:
                print('  -', error, file=sys.stderr)
            return 1
        print(f'OK check_build: {self.checks} checks across {", ".join(MODES)}')
        return 0


def real_24(stem: str) -> bool:
    return bool(re.fullmatch(r'[0-9a-f]{24}', stem))


def parse_headers(text: str) -> dict[str, dict[str, str]]:
    """Parse a Cloudflare Pages `_headers` file into source -> headers."""
    rules: dict[str, dict[str, str]] = {}
    current = None
    for raw in text.splitlines():
        if not raw.strip():
            continue
        if not raw[0].isspace():
            current = raw.strip()
            rules[current] = {}
        elif current is not None and ':' in raw:
            key, value = raw.strip().split(':', 1)
            rules[current][key.strip()] = value.strip()
    return rules


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--root', type=Path, default=Path(__file__).resolve().parent.parent,
                        help='web package root (default: directory containing pack.py)')
    args = parser.parse_args()
    root = args.root.resolve()
    if not (root / 'pack.py').is_file():
        parser.error(f'{root} does not look like the web package root (no pack.py)')
    return Checker(root).run()


if __name__ == '__main__':
    raise SystemExit(main())
