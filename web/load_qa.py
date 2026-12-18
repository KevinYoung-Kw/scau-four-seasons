#!/usr/bin/env python3
# SPDX-License-Identifier: MIT
"""Fast first-load resilience gate for the built web editions.

Serves the real built trees (web/publish for github; source/web/dist/* for the
other modes) with the real inline CSP enforced, clicks through the landing, and
asserts the data phase ("正在绘制…" or the retry UI). It never waits for the
SwiftShader first frame: rendering is covered by ui_qa.py on a GPU host.

What it pins:
- github mode (localFirst=false, hedgeMs=3000): healthy load stays external and
  never touches same-origin packs; blackholed raw / both CDNs fall back to the
  local packs within the hedge delay; fast external failures keep the old
  fallback order; local 404/corrupt and all-bad copies fail over or reach the
  retry UI; cache hits skip the network and tampered cache entries are rejected.
- static (localFirst=true): no external requests; local missing falls back to
  the external source.
- portable/offline: unchanged behavior (portable external-first, offline inline).
- tune, thumbnails, yellow, arena and the five lazy site packs
  (site.hs/js/xy/signs/facade) still load through the verified path.

Usage (from web/ after `python3 pack.py`, or after `python3 web/pack.py`):
    python3 load_qa.py            # fast gate (~35 s data phase; ~2-3 min wall)
    python3 load_qa.py --full     # adds both-CDNs-hang; allow >=600 s timeout
    TEST_BROWSER=/path/to/chrome python3 load_qa.py

Needs Python Playwright (`playwright.async_api`); the local server and build are
standard-library only. No network is required: external sources are fulfilled
from the verified checkout files, with hang/abort/corruption injected via
page.route. Pass --live to use the real raw/jsdelivr sources for the healthy
github case instead.
"""
from __future__ import annotations

import argparse
import asyncio
import gzip
import hashlib
import inspect
import json
import os
import re
import sys
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import urlsplit

from playwright.async_api import async_playwright

HERE = Path(__file__).resolve().parent
SOURCE = HERE / "source"
TYPES = {
    ".html": "text/html; charset=utf-8", ".json": "application/json",
    ".webmanifest": "application/manifest+json", ".svg": "image/svg+xml",
    ".png": "image/png", ".ico": "image/x-icon", ".webp": "image/webp",
    ".mp4": "video/mp4", ".m4a": "audio/mp4", ".js": "text/javascript; charset=utf-8",
    ".bin": "application/octet-stream", ".txt": "text/plain; charset=utf-8",
}
LAUNCH_ARGS = ["--enable-webgl", "--ignore-gpu-blocklist", "--enable-unsafe-swiftshader",
               "--autoplay-policy=no-user-gesture-required"]


class Static:
    """Serve a built directory with Pages-like headers (no CSP header; the built meta CSP enforces)."""
    def __init__(self, root: Path):
        self.root = root.resolve()
        self.hits = []

        outer = self

        class Handler(BaseHTTPRequestHandler):
            def do_GET(handler):
                path = urlsplit(handler.path).path
                if path == "/":
                    path = "/index.html"
                f = (outer.root / path.lstrip("/")).resolve()
                if not str(f).startswith(str(outer.root)) or not f.is_file():
                    handler.send_response(404); handler.send_header("Content-Length", "0"); handler.end_headers(); return
                outer.hits.append(path)
                body = f.read_bytes()
                handler.send_response(200)
                handler.send_header("Content-Type", TYPES.get(f.suffix, "application/octet-stream"))
                handler.send_header("Content-Length", str(len(body)))
                handler.send_header("Cache-Control", "max-age=600")
                handler.end_headers()
                try:
                    handler.wfile.write(body)
                except (BrokenPipeError, ConnectionResetError):
                    pass

            def log_message(self, *args):
                pass

        self.server = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
        self.url = f"http://127.0.0.1:{self.server.server_port}/"
        threading.Thread(target=self.server.serve_forever, daemon=True).start()

    def close(self):
        self.server.shutdown()
        self.server.server_close()


def load_manifest(build: Path) -> dict:
    html = (build / "index.html").read_text(encoding="utf-8")
    m = re.search(r"const directManifest=(\{.*?\});\n", html)
    assert m, f"manifest missing in {build}"
    return json.loads(m.group(1))


def upstream_rel(url: str) -> str | None:
    """Map a raw/jsDelivr URL for this repo back to its path under source/web."""
    p = urlsplit(url).path
    m = re.search(r"/(?:web)/(assets/[^/]+|src/profile\.js)$", p)
    return "web/" + m.group(1) if m else None


def mirror_bytes(rel: str, payload: bytes | None = None) -> bytes:
    if payload is not None:
        return payload
    return (SOURCE / rel).read_bytes()


class Net:
    """Per-scenario route state: external host modes + local pack overrides."""

    def __init__(self, manifest: dict, build: Path):
        self.packs = {info["pack"]: key for key, info in manifest["files"].items() if info.get("pack")}
        self.pack_names = {p.rsplit("/", 1)[1] for p in self.packs}
        # Same-origin-only layers in direct.js's `bundled` list (required + arena/optional).
        self.bundled = {"districts", "pavement", "fleet", "grade", "detail744", "grip", "yellow",
                        "arenaIndoor", "arenaShell", "arenaLayer",
                        'site.base', 'site.nav', 'site.hs', 'site.js', 'site.xy', 'site.signs', 'site.facade'}
        self.build = build
        self.external: dict[str, str] = {}      # 'raw'/'jsd' -> pass|mirror|abort|hang|tamper|delay:<ms>
        self.local: dict[str, str] = {}         # pack -> 404|corrupt|truncate|delay:<ms>
        self.block_data = False                 # warm-cache test: no pack network at all
        self.release = asyncio.Event()
        self.requests: list[str] = []
        self.failed: list[str] = []
        self.console: list[str] = []
        self.pageerrors: list[str] = []
        self.csp_errors: list[str] = []

    def attach(self, page):
        page.on("request", lambda r: self.requests.append(r.url) if r.url.startswith("http") else None)
        page.on("requestfailed", lambda r: self.failed.append(r.url) if r.url.startswith("http") else None)
        page.on("pageerror", lambda e: self.pageerrors.append(str(e)[:200]))
        page.on("console", self._console)

    def _console(self, msg):
        text = msg.text[:300]
        self.console.append(f"{msg.type}: {text}")
        if "Content Security Policy" in text or "Refused to" in text:
            self.csp_errors.append(text)

    async def route(self, route):
        url = route.request.url
        host = urlsplit(url).hostname or ""
        path = urlsplit(url).path
        which = "raw" if host == "raw.githubusercontent.com" else "jsd" if host == "cdn.jsdelivr.net" else None
        if which and path.startswith("/data/"):
            which = None
        if which:
            mode = self.external.get(which, "mirror")
            if mode == "live":
                return await route.continue_()
            if mode == "abort":
                return await route.abort("failed")
            if mode == "hang":
                await self.release.wait()
                return await route.abort("timedout")
            if mode.startswith("delay:"):
                await asyncio.sleep(int(mode.split(":")[1]) / 1000)
                mode = "mirror"
            rel = upstream_rel(url)
            if mode == "tamper":
                if not rel or not (SOURCE / rel).is_file():
                    return await route.abort("failed")
                bad = bytearray((SOURCE / rel).read_bytes()); bad[len(bad) // 2] ^= 0xFF
                return await route.fulfill(status=200, headers={"Content-Type": "application/octet-stream", "Content-Length": str(len(bad)), "Access-Control-Allow-Origin": "*"}, body=bytes(bad))
            if rel and (SOURCE / rel).is_file():
                data = (SOURCE / rel).read_bytes()
                return await route.fulfill(status=200, headers={"Content-Type": "application/octet-stream", "Content-Length": str(len(data)), "Access-Control-Allow-Origin": "*"}, body=data)
            return await route.continue_()
        if path.startswith("/data/") and any(path.endswith(p) for p in self.packs):
            if self.block_data:
                return await route.abort("failed")
            rel = "data/" + path.rsplit("/", 1)[1]
            mode = self.local.get(rel)
            if not mode:
                return await route.continue_()
            if mode == "404":
                return await route.fulfill(status=404, body=b"missing", headers={"Content-Type": "text/plain"})
            if mode.startswith("delay:"):
                await asyncio.sleep(int(mode.split(":")[1]) / 1000)
                mode = ""
            if mode in ("corrupt", "truncate"):
                f = self.build / rel
                data = bytearray(f.read_bytes())
                if mode == "truncate":
                    data = data[: max(1, len(data) // 2)]
                else:
                    data[len(data) // 2] ^= 0xFF
                return await route.fulfill(status=200, headers={"Content-Type": "application/octet-stream", "Content-Length": str(len(data))}, body=bytes(data))
            return await route.continue_()
        return await route.continue_()

    def counts(self) -> dict:
        hosts: dict[str, int] = {}
        packs = ext_first = 0
        for u in self.requests:
            h = urlsplit(u).hostname
            hosts[h] = hosts.get(h, 0) + 1
            path = urlsplit(u).path
            if h == "127.0.0.1" and path.rsplit("/", 1)[-1] in self.pack_names:
                packs += 1
                rel = "data/" + path.rsplit("/", 1)[-1]
                if self.packs.get(rel) not in self.bundled:
                    ext_first += 1
        return {"hosts": hosts, "local_data": packs, "local_ext": ext_first,
                "external": sum(n for h, n in hosts.items() if h != "127.0.0.1")}


async def wait_data(page, timeout_s: float = 25.0) -> dict:
    try:
        await page.wait_for_function(
            """() => { const p = document.querySelector('#prepare')?.textContent || '';
                       const r = document.querySelector('#retry');
                       return p.includes('正在绘制') || (r && !r.hidden); }""",
            timeout=int(timeout_s * 1000))
    except Exception:
        pass
    await page.wait_for_timeout(120)
    return await page.evaluate("""() => ({
        prepare: document.querySelector('#prepare')?.textContent?.trim() || '',
        retryVisible: !document.querySelector('#retry')?.hidden,
        painted: (document.querySelector('#landing')?.hidden) || false,
    })""")


async def open_page(browser, url: str, net: Net, *, offline=False, offline_data=False, viewport=(1440, 900)):
    ctx = await browser.new_context(viewport={"width": viewport[0], "height": viewport[1]}, locale="zh-CN")
    if offline:
        await ctx.set_offline(True)
    page = await ctx.new_page()
    net.attach(page)
    await page.route("**/*", net.route)
    t0 = time.monotonic()
    await page.goto(url, wait_until="domcontentloaded", timeout=60000)
    await page.wait_for_selector("#go", timeout=15000)
    t_dom = (time.monotonic() - t0) * 1000
    return ctx, page, t_dom


async def run_one(browser, name, build: Path, *, external=None, local=None, offline_file=False,
                  offline_data=False, expect="ok", max_ms=15000, live=False, check=None, settle_ms=300,
                  allow_render_fail=False):
    manifest = load_manifest(build)
    server = None if offline_file else Static(build)
    url = build.joinpath("index.html").as_uri() if offline_file else server.url
    print(f"[load_qa] {name}", flush=True)
    net = Net(manifest, build)
    net.block_data = offline_data
    net.external.update(external or {})
    net.local.update(local or {})
    if live and "raw" not in net.external:
        net.external["raw"] = "live"
    if live and "jsd" not in net.external:
        net.external["jsd"] = "live"
    ctx, page, t_dom = await open_page(browser, url, net, offline=offline_file, offline_data=offline_data)
    try:
        await page.wait_for_selector("#go", timeout=15000)
        # Capture the transient data-to-render handoff before the click.
        # With WebGL disabled a fast machine can replace it in the same frame.
        if allow_render_fail:
            await page.evaluate("""() => {
                const status = document.querySelector('#prepare');
                window.__qaDrew = false;
                const observer = new MutationObserver(records => {
                    if (records.some(r => [...r.addedNodes].some(
                            node => node.textContent.includes('正在绘制')))) {
                        window.__qaDrew = true;
                        observer.disconnect();
                    }
                });
                observer.observe(status, {childList: true});
            }""")
        await page.evaluate("document.querySelector('#go').click()")
        t_click = time.monotonic()
        state = await wait_data(page, timeout_s=max(5, max_ms / 1000 + 10))
        t_data = (time.monotonic() - t_click) * 1000
        await page.wait_for_timeout(settle_ms)
        net.release.set()
        await asyncio.sleep(0.05)
        post = await page.evaluate("""() => ({
            prepare: document.querySelector('#prepare')?.textContent?.trim() || '',
            retryVisible: !document.querySelector('#retry')?.hidden,
            pageAlive: !!document.querySelector('#landing'),
            drew: !!window.__qaDrew,
            failure: document.querySelector('#landing')?.dataset.failure,
        })""")
        counts = net.counts()
        extra = check(page, net) if check else None
        if inspect.isawaitable(extra):
            extra = await extra
        ok = True
        reasons = []
        if expect == "ok":
            if allow_render_fail:
                # Data phase must still be reached; the renderer is intentionally absent
                # in this browser (see the extras row), so the later WebGL feature error is expected.
                if post["retryVisible"] and post.get("failure") != "webgl2":
                    ok = False; reasons.append(f"unexpected failure: {post.get('failure')}")
                if not post["drew"] and "正在绘制" not in state["prepare"]:
                    ok = False; reasons.append(f"data phase not reached: {state['prepare'][:40]}")
            else:
                if state["retryVisible"] or post["retryVisible"]:
                    ok = False; reasons.append("retry shown")
                if "正在绘制" not in state["prepare"]:
                    ok = False; reasons.append(f"data phase not reached: {state['prepare'][:40]}")
        else:
            if not (state["retryVisible"] or post["retryVisible"]):
                ok = False; reasons.append("expected retry/error state")
            if not post["prepare"]:
                ok = False; reasons.append("empty error message")
        if net.csp_errors:
            ok = False; reasons.append("CSP errors: " + net.csp_errors[0][:80])
        if net.pageerrors:
            ok = False; reasons.append("pageerror: " + net.pageerrors[0][:80])
        if expect == "ok" and t_data > max_ms:
            ok = False; reasons.append(f"data {t_data:.0f}ms > {max_ms}ms")
        row = {"name": name, "ok": ok, "reasons": reasons, "t_dom_ms": round(t_dom), "t_data_ms": round(t_data),
               "prepare": post["prepare"][:44], "retry": post["retryVisible"], "counts": counts,
               "failed": len(net.failed), "csp": len(net.csp_errors), "pageerrors": len(net.pageerrors),
               "logs": [c for c in net.console if c.startswith(("warning", "error"))][:4], "extra": extra}
        print(f"[load_qa] {name}: {'PASS' if ok else 'FAIL'} data={round(t_data)}ms local={counts['local_data']} ext={counts['external']} {('; '.join(reasons))[:90]}", flush=True)
        return row
    finally:
        net.release.set()
        await ctx.close()


def browse_fixture():
    pass


async def main(args):
    builds = {
        "github": HERE / "publish",
        "static": SOURCE / "web" / "dist" / "static",
        "portable": SOURCE / "web" / "dist" / "portable",
        "offline": SOURCE / "web" / "dist" / "offline",
    }
    for mode, p in builds.items():
        if not (p / "index.html").is_file():
            sys.exit(f"missing {p}/index.html; run `python3 web/pack.py` first")
    gh = builds["github"]
    man = load_manifest(gh)
    assert man["localFirst"] is False and man["hedgeMs"] == 3000, ("github manifest", man.get("localFirst"), man.get("hedgeMs"))
    assert load_manifest(builds["static"])["localFirst"] is True and load_manifest(builds["static"])["hedgeMs"] == 0
    assert load_manifest(builds["portable"])["hedgeMs"] == 0 and load_manifest(builds["offline"])["hedgeMs"] == 0

    rows = []
    async with async_playwright() as pw:
        exe = os.environ.get("TEST_BROWSER") or None
        browser = await pw.chromium.launch(headless=True, executable_path=exe, args=LAUNCH_ARGS)
        # The extras row only exercises the verified read path; run it without a WebGL
        # renderer so the SwiftShader/arena 3D loop cannot crash the renderer while the
        # reads are in flight (full rendering is covered by ui_qa.py). Data phase is
        # still required before the reads.
        browser_flat = await pw.chromium.launch(headless=True, executable_path=exe,
                                                args=["--disable-gpu", "--disable-software-rasterizer"])
        try:
            # --- github hedge matrix (deterministic external mirror by default) ---
            rows.append(await run_one(browser, "github healthy", gh, expect="ok", max_ms=15000,
                                      check=lambda p, n: _assert(n, external=24, local_ext=0)))
            rows.append(await run_one(browser, "github raw-hang (jsd ok)", gh, external={"raw": "hang"},
                                      expect="ok", max_ms=12000,
                                      check=lambda p, n: _assert(n, local_ext=24, min_external=24)))
            rows.append(await run_one(browser, "github both-hang", gh, external={"raw": "hang", "jsd": "hang"},
                                      expect="ok", max_ms=15000,
                                      check=lambda p, n: _assert(n, local_ext=24, min_external=24)))
            rows.append(await run_one(browser, "github both-abort", gh, external={"raw": "abort", "jsd": "abort"},
                                      expect="ok", max_ms=8000,
                                      check=lambda p, n: _assert(n, local_ext=24, min_external=48)))
            rows.append(await run_one(browser, "github raw-abort (jsd ok)", gh, external={"raw": "abort"},
                                      expect="ok", max_ms=12000,
                                      check=lambda p, n: _assert(n, local_ext=0, min_external=24)))
            rows.append(await run_one(browser, "github land-404 + raw-hang", gh,
                                      external={"raw": "hang"}, local={"data/" + man["files"]["land"]["sha256"][:24] + ".bin": "404"},
                                      expect="ok", max_ms=12000,
                                      check=lambda p, n: _assert(n, local_ext=24, min_external=25)))
            rows.append(await run_one(browser, "github land-corrupt + raw-hang", gh,
                                      external={"raw": "hang"}, local={"data/" + man["files"]["land"]["sha256"][:24] + ".bin": "corrupt"},
                                      expect="ok", max_ms=12000,
                                      check=lambda p, n: _assert(n, local_ext=24, min_external=25)))
            rows.append(await run_one(browser, "github land-corrupt (external ok)", gh,
                                      local={"data/" + man["files"]["land"]["sha256"][:24] + ".bin": "corrupt"},
                                      expect="ok", max_ms=15000,
                                      check=lambda p, n: _assert(n, external=24, local_ext=0)))
            rows.append(await run_one(browser, "github all-bad fast + failure.failure", gh,
                                      external={"raw": "tamper", "jsd": "tamper"},
                                      local={"data/" + man["files"]["land"]["sha256"][:24] + ".bin": "corrupt"},
                                      expect="error", max_ms=8000,
                                      check=_failure_schema_check))
            rows.append(await run_one(browser, "github all-bad raw-hang", gh,
                                      external={"raw": "hang", "jsd": "tamper"},
                                      local={"data/" + man["files"]["land"]["sha256"][:24] + ".bin": "corrupt"},
                                      expect="error", max_ms=8000))
            rows.append(await run_one(browser, "github land-truncate + raw-hang", gh,
                                      external={"raw": "hang"}, local={"data/" + man["files"]["land"]["sha256"][:24] + ".bin": "truncate"},
                                      expect="ok", max_ms=12000,
                                      check=lambda p, n: _assert(n, local_ext=24, min_external=25)))
            if args.live:
                rows.append(await run_one(browser, "github healthy LIVE", gh, live=True, external={"raw": "live", "jsd": "live"},
                                          expect="ok", max_ms=20000,
                                          check=lambda p, n: _assert(n, external=24, local_ext=0)))
            # --- extras via the same verified read path ---
            rows.append(await run_one(browser_flat, "github tune/thumbs/yellow/arena/site", gh, expect="ok", max_ms=15000,
                                      allow_render_fail=True, check=_extras_check))
            # --- cache reuse + tampered cache ---
            # The row's own bound is generous: its check does two extra reloads and runs
            # under the same browser as the other SwiftShader-backed rows; hang latency is
            # pinned by the raw-hang/both-hang rows instead.
            rows.append(await run_one(browser, "github cache reuse + tamper", gh, expect="ok", max_ms=90000,
                                      check=_cache_cycle_check))
            # --- other modes ---
            rows.append(await run_one(browser, "static local-first", builds["static"], expect="ok", max_ms=12000,
                                      check=lambda p, n: _assert(n, external=0, local_ext=24)))
            sman = load_manifest(builds["static"])
            rows.append(await run_one(browser, "static land-404 -> external", builds["static"],
                                      external={"raw": "mirror"} if False else {},
                                      local={"data/" + sman["files"]["land"]["sha256"][:24] + ".bin": "404"},
                                      expect="ok", max_ms=12000,
                                      check=lambda p, n: _assert(n, min_external=1)))
            rows.append(await run_one(browser, "portable external-first", builds["portable"], offline_file=True,
                                      expect="ok", max_ms=20000,
                                      check=lambda p, n: _assert(n, external=24, local_data=0)))
            rows.append(await run_one(browser, "offline inline", builds["offline"], offline_file=True,
                                      expect="ok", max_ms=15000,
                                      check=lambda p, n: _assert(n, external=0, local_data=0)))
            if args.full:
                rows.append(await run_one(browser, "github land-404 + both-hang", gh,
                                          external={"raw": "hang", "jsd": "hang"},
                                          local={"data/" + man["files"]["land"]["sha256"][:24] + ".bin": "404"},
                                          expect="error", max_ms=40000))
                rows.append(await run_one(browser, "github land-corrupt + both-hang", gh,
                                          external={"raw": "hang", "jsd": "hang"},
                                          local={"data/" + man["files"]["land"]["sha256"][:24] + ".bin": "corrupt"},
                                          expect="error", max_ms=40000))
                rows.append(await run_one(browser, "github slow TTFB 2.0s healthy", gh,
                                          external={"raw": "delay:2000"}, expect="ok", max_ms=15000,
                                          check=lambda p, n: _assert(n, external=24, local_ext=0)))
        finally:
            await browser_flat.close()
            await browser.close()

    failed = [r for r in rows if not r["ok"]]
    print(f"{'scenario':38s} {'ok':4s} {'data_ms':>7s} {'local':>5s} {'ext':>4s} {'fail':>4s} {'csp':>3s}  notes")
    for r in rows:
        c = r["counts"]
        print(f"{r['name']:38s} {'PASS' if r['ok'] else 'FAIL':4s} {r['t_data_ms']:7d} {c['local_data']:5d} {c['external']:4d} "
              f"{r['failed']:4d} {r['csp']:3d}  {'; '.join(r['reasons'])[:70]}")
        if r["extra"]:
            print(f"{'':38s} {r['extra']}")
    print(f"\n{len(rows)-len(failed)}/{len(rows)} scenarios passed")
    return 1 if failed else 0


def _check(ok, reasons, n, *, external=None, local_data=None, local_ext=None, min_external=None, min_errors=None):
    c = n.counts()
    if external is not None and c["external"] != external:
        ok = False; reasons.append(f"external {c['external']} != {external}")
    if local_data is not None and c["local_data"] != local_data:
        ok = False; reasons.append(f"local_data {c['local_data']} != {local_data}")
    if local_ext is not None and c["local_ext"] != local_ext:
        ok = False; reasons.append(f"local_ext {c['local_ext']} != {local_ext}")
    if min_external is not None and c["external"] < min_external:
        ok = False; reasons.append(f"external {c['external']} < {min_external}")
    if min_errors is not None:
        errs = [m for m in n.console if "SHA-256 mismatch" in m or "HTTP " in m]
        if len(errs) < min_errors:
            ok = False; reasons.append(f"only {len(errs)} verification errors")
    return ok, reasons


def _assert(n, **kw):
    ok, reasons = _check(True, [], n, **kw)
    if not ok:
        raise AssertionError("; ".join(reasons))
    return f"requests={n.counts()['external']} external, {n.counts()['local_data']} local data"


async def _extras_check(page, net):
    """tune, thumbnails, yellow, arena and the lazy site packs through direct.js's verified read path."""
    res = await page.evaluate("""async () => {
        const out = {};
        const read = async (id) => { try { return (await wushanNet.read(id)).byteLength; } catch (e) { return 'ERR ' + e.message; } };
        out.yellow = await read('yellow');
        out.tune = await read('tune');
        out.thumb1 = await read('thumb.1');
        out.thumb32 = await read('thumb.32');
        out.arenaIndoor = await read('arenaIndoor');
        out.arenaShell = await read('arenaShell');
        out.siteHs = await read('site.hs');
        out.siteJs = await read('site.js');
        out.siteXy = await read('site.xy');
        out.siteSigns = await read('site.signs');
        out.siteFacade = await read('site.facade');
        await wushanNet.music(document.getElementById('audio'), document.getElementById('sound'), () => {});
        await new Promise(r => setTimeout(r, 250));
        out.audio = document.getElementById('audio').src.startsWith('blob:');
        return out;
    }""")
    # 24 required external + tune + thumb.1 + thumb.32 = 27 external; no required
    # external-first pack may come from local. Arena/background local reads are
    # allowed (arena-surface.js loads arenaIndoor after the data phase).
    ok, reasons = _check(True, [], net, external=27, local_ext=0)
    for k, v in res.items():
        if k != "audio" and (not isinstance(v, int) or v <= 0):
            ok = False; reasons.append(f"{k}={v}")
    if not res.get("audio"):
        ok = False; reasons.append("tune did not reach audio blob")
    if not ok:
        raise AssertionError("; ".join(reasons) + f" | {res}")
    return f"extras {res}"


async def _cache_cycle_check(page, net):
    """Same context: warm reload with all pack network blocked, then tamper one cache entry and re-fetch it."""
    await page.wait_for_timeout(500)
    net.block_data = True
    net.external.update({"raw": "abort", "jsd": "abort"})
    net.requests.clear(); net.failed.clear()
    await page.reload(wait_until="domcontentloaded", timeout=60000)
    await page.wait_for_selector("#go", timeout=15000)
    await page.evaluate("document.querySelector('#go').click()")
    warm_state = await wait_data(page, 20)
    await page.wait_for_timeout(300)
    warm = net.counts()
    if not ("正在绘制" in warm_state["prepare"] and not warm_state["retryVisible"] and warm["external"] == 0 and warm["local_ext"] == 0):
        raise AssertionError(f"warm cache state={warm_state['prepare'][:40]} external={warm['external']} local_ext={warm['local_ext']}")

    man = load_manifest(net.build)
    cache_key = man["files"]["land"]["path"]
    tampered = await page.evaluate("""async (cacheKey) => {
        const c = await caches.open('wushan-public-assets-v1');
        const key = (await c.keys()).find(k => k.url.endsWith(cacheKey));
        if (!key) return false;
        const b = new Uint8Array(await (await c.match(key)).arrayBuffer()); b[10] ^= 0xff;
        await c.put(key, new Response(b));
        return true;
    }""", cache_key)
    if not tampered:
        raise AssertionError("land cache entry not found")
    net.requests.clear(); net.local.clear(); net.block_data = False
    await page.reload(wait_until="domcontentloaded", timeout=60000)
    await page.wait_for_selector("#go", timeout=15000)
    await page.evaluate("document.querySelector('#go').click()")
    state = await wait_data(page, 20)
    await page.wait_for_timeout(300)
    c = net.counts()
    # The tampered land entry is rejected, external raw/jsdelivr are attempted (and aborted here),
    # then exactly one same-origin pack is fetched and verified.
    if not ("正在绘制" in state["prepare"] and not state["retryVisible"] and c["local_ext"] == 1 and c["external"] <= 2):
        raise AssertionError(f"tampered cache state={state['prepare'][:40]} external={c['external']} local_ext={c['local_ext']}")
    return f"warm reload: 0 data/external requests; tampered land cache rejected, re-fetched {c['local_ext']} external-first local pack (external attempts={c['external']})"


async def _failure_schema_check(page, net):
    """Direct read() failure must carry failure-ux's structured schema with all channels."""
    failure = await page.evaluate("""async () => {
        try { await wushanNet.read('land'); return null; }
        catch (error) { return error.failure || {missing: true, message: error.message}; }
    }""")
    ok = isinstance(failure, dict) and failure.get("stage") == "load" and failure.get("code") == "integrity" \
        and failure.get("asset") == "land" and failure.get("path") == "web/assets/campus.gz" \
        and isinstance(failure.get("detail"), str) and failure["detail"]
    chans = {a.get("channel"): a.get("reason") for a in (failure or {}).get("attempts", [])} if isinstance(failure, dict) else {}
    for ch in ("raw", "jsdelivr", "same-origin"):
        if ch not in chans:
            ok = False
    if not any("SHA-256 mismatch" in str(v) for v in chans.values()):
        ok = False
    if not ok:
        raise AssertionError(f"failure schema mismatch: {failure}")
    return f"failure={{stage:{failure['stage']}, code:{failure['code']}, asset:{failure['asset']}, attempts:{len(failure['attempts'])}, channels:{sorted(chans)}}}"


if __name__ == "__main__":
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--full", action="store_true", help="also run the slow both-CDNs-hang + broken local pack error paths")
    ap.add_argument("--live", action="store_true", help="add a real-network healthy github run (needs raw/jsdelivr access)")
    sys.exit(asyncio.run(main(ap.parse_args())))
