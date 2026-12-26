# SPDX-License-Identifier: MIT
"""Build a playable Wushan site from a public release and local JSON packs."""
from __future__ import annotations

import argparse
import contextlib
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
import json
import math
from pathlib import Path
import re
import subprocess
import sys
import tempfile

sys.path.insert(0, str(Path(__file__).resolve().parent))
import packs
from runtime import ROOT, Release, acquire, regular, sha

FOOTPRINTS = "game/examples/footprints.json"
EXAMPLE = "game/examples/plaza-rest.json"
DUET = ("game/examples/wrist-left.json", "game/examples/air-duet.json")
ERRAND = "game/examples/carry-home.json"
PROPS = ("game/examples/courier.json", "game/examples/observer.json")
CACHE = ROOT / ".wushan-parts/gamekit-atlas"


def _fields(pairs):
    result = {}
    for key, value in pairs:
        if key in result:
            raise ValueError(f"JSON 字段重复 {key!r}")
        result[key] = value
    return result


def _number(text):
    value = float(text)
    if not math.isfinite(value):
        raise ValueError("JSON 数值必须有限")
    return value


def read(root, name, limit=256 * 1024, expected=None):
    path = regular(root, name)
    if path.stat().st_size > limit:
        raise ValueError(f"{name} 超过 {limit} 字节")
    data = path.read_bytes()
    if expected is not None and sha(data) != expected:
        raise ValueError(f"{name} 与运行版不匹配")
    try:
        value = json.loads(data.decode("utf-8"), object_pairs_hook=_fields,
                           parse_float=_number, parse_constant=_number)
    except (ValueError, RecursionError) as exc:
        raise ValueError(f"{name} — {exc}") from exc
    if not isinstance(value, dict):
        raise ValueError(f"{name} 顶层应为对象")
    return value


def inputs(root=ROOT, example=False, duet=False, errand=False, props=False, footprints=False):
    lock = read(root, "game/runtime.lock.json")
    if (lock["schema"] != 1 or not re.fullmatch("[a-f0-9]{40}", lock["commit"])
            or not all(re.fullmatch("[a-f0-9]{64}", lock[k]) for k in ("game", "inventory", "index", "world"))):
        raise ValueError("运行版本记录无效")
    base = read(root, "game/base.json", 4 * 1024 * 1024, lock["index"])
    if base["id"] != "campus" or base["version"] != lock["world"] or base["gamekit"]["format"] != 1:
        raise ValueError("地图索引版本不符")
    folder = root / "game/packs"
    if folder.is_symlink() or not folder.is_dir():
        raise ValueError("game/packs 应为目录")
    sources = {}
    seen = set()
    for path in sorted(folder.rglob("*")):
        name = path.relative_to(root).as_posix()
        if path.is_symlink() or name.casefold() in seen:
            raise ValueError(f"不能使用链接或仅大小写不同的文件 {name}")
        seen.add(name.casefold())
        if path.is_dir() or name == "game/packs/README.md":
            continue
        if not name.endswith(".json") or len(sources) >= 32:
            raise ValueError("game/packs 仅接收最多 32 个 .json 包")
        sources[name] = read(root, name)
    if footprints:
        sources[FOOTPRINTS] = read(root, FOOTPRINTS)
    if example:
        sources[EXAMPLE] = read(root, EXAMPLE)
    if duet:
        for name in DUET:
            sources[name] = read(root, name)
    if errand:
        sources[ERRAND] = read(root, ERRAND)
    if props:
        for name in PROPS:
            sources[name] = read(root, name)
    return lock, base, sources


def variant(release, base, sources):
    if packs.preview_index(release.world) != base:
        raise ValueError("公开运行版与索引不符，请维护者重新生成索引")
    if any(p.get("milestones") for p in sources.values()) and "milestones" not in release.world:
        raise ValueError("该固定运行版尚未包含足迹，请使用 --source 从当前源码试玩")
    model = packs.compose(release.world, sources)
    if model["version"] != packs.compose(base, sources)["version"]:
        raise ValueError("地图与索引预览不一致")
    from room_rules import pack_keys
    return release.assemble(model, pack_keys(sources))


def build(target, source, lock, base, sources, roads=None, vehicles=None, blender=None, *, track=False):
    if target.is_symlink() or (target.exists() and (not target.is_dir() or any(target.iterdir()))):
        raise ValueError("请使用不存在或空的输出目录，以免覆盖已有文件")
    target = target.resolve()
    if target.is_relative_to(source.resolve()) or target.is_relative_to(ROOT / "game"):
        raise ValueError("输出目录不能位于基础版本或 game 内")
    release = Release(source)
    path, data, html = variant(release, base, sources)
    target.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(dir=target.parent) as temp:
        staged = Path(temp) / "site"
        release.verify(lock, staged)
        (staged / path).parent.mkdir(parents=True, exist_ok=True)
        (staged / path).write_bytes(data)
        (staged / "play.html").write_bytes(html)
        if roads:
            import huashan
            path = huashan.apply(staged, roads)
        if vehicles:
            import rides
            path = rides.apply(staged, vehicles, blender)
        checked = Release(staged)
        if checked.path != path or checked.script != lock["script"]:
            raise ValueError("预览入口引用错误")
        # A plain preview must preserve the entire pinned world, including save upgrades.
        if not (sources or roads or vehicles) and checked.game != lock["game"]:
            raise ValueError("空预览修改了原生地图或入口，禁止重复安装分区")
        if track:
            from track import install
            install(checked)
        if target.exists():
            target.rmdir()  # Only an empty directory, including on Windows.
        staged.rename(target)
    print(f"已生成 {target} · {path}", flush=True)


class PreviewServer(ThreadingHTTPServer):
    # Chromium can open many short-lived connections for the initial map and
    # model preloads. Older Python releases queue only five before resetting.
    request_queue_size = max(ThreadingHTTPServer.request_queue_size, 96)


class Server(SimpleHTTPRequestHandler):
    extensions_map = {**SimpleHTTPRequestHandler.extensions_map, ".gz": "application/gzip",
                      ".js": "text/javascript", ".mjs": "text/javascript",
                      ".wasm": "application/wasm", ".webp": "image/webp", ".glb": "model/gltf-binary"}

    def end_headers(self):
        self.send_header("Cache-Control", "no-cache")
        super().end_headers()

    def list_directory(self, path):
        self.send_error(404)
        return None

    def log_request(self, code="-", size="-"):
        if str(code).startswith(("4", "5")):
            super().log_request(code, size)


def road_overlay(base, original_roads):
    # An engine-authored layer already owns the contacts, routes and roof
    # geometry. Reapplying the legacy overlay would fork the same district.
    return not original_roads and "campus.hsroads" not in base["packs"]


def run(args):
    lock, base, sources = inputs(example=args.example, duet=args.duet, errand=args.errand, props=args.props,
                                 footprints=args.footprints)
    if args.base_only:
        sources = {}
    vehicles = None
    if args.rides or args.check:
        import rides
        plan = read(ROOT, rides.SOURCE)
        rides.check(plan)
        print(f"校园载具 · {len(plan['vehicles'])} 款车的车位和驾驶参数校验通过")
        if args.rides:
            vehicles = plan
    roads = None
    if args.check:
        import huashan_east
        huashan_east.check()
    if "campus.hsroads" in base["packs"] and not args.source:
        print("华山路网、门厅与场馆由引擎统一加载，保留基础站的地形和存档。")
    if road_overlay(base, args.original_roads):
        import huashan
        roads = read(ROOT, "game/roads/huashan.json")
        huashan.check(roads)
        huashan.footprints()
        huashan.tree_moves()
        print("启用华山路网、校舍与运动区 · 完整通行检查需要构建试玩站")
    model = packs.compose(base, sources)
    print(f'索引预检 · {len(sources)} 个扩展包 · {model["id"]} · {model["version"][:12]}', flush=True)
    if args.check:
        if not args.example:
            packs.compose(base, {EXAMPLE: read(ROOT, EXAMPLE)})
        if not args.duet:
            packs.compose(base, {name: read(ROOT, name) for name in DUET})
        if not args.errand:
            packs.compose(base, {ERRAND: read(ROOT, ERRAND)})
        if not args.footprints:
            packs.compose(base, {FOOTPRINTS: read(ROOT, FOOTPRINTS)})
        if not args.props:
            packs.compose(base, {name: read(ROOT, name) for name in PROPS})
        print("包、依赖、来源、事件和随附示例校验通过")
        return
    source = None if args.source else args.base or acquire(lock, CACHE)
    with contextlib.ExitStack() as stack:
        target = args.out or Path(stack.enter_context(tempfile.TemporaryDirectory())) / "site"
        if args.source:
            from from_source import compile_site
            compile_site(target, sources, baseline=args.base_only, track=args.track)
        else:
            build(target, source, lock, base, sources, roads, vehicles, args.blender, track=args.track)
        if args.serve is not None:
            handler = partial(Server, directory=str(target.resolve()))
            with PreviewServer(("127.0.0.1", args.serve), handler) as server:
                print(f"本机试玩 http://127.0.0.1:{server.server_port}/play.html · Ctrl+C 停止", flush=True)
                if args.track:
                    print(f"五山试车场 http://127.0.0.1:{server.server_port}/track/?realtime", flush=True)
                server.serve_forever()


def main():
    cli = argparse.ArgumentParser(description="五山引擎 · 从当前源码或固定运行版生成个人试玩站")
    cli.add_argument("--track", action="store_true", help="在 /track/ 单独装配本地载具试车场")
    cli.add_argument("--rides", action="store_true", help="从 Blender 源码构建并接入 11 款校园载具")
    cli.add_argument("--blender", type=Path, help="为 --rides 指定 Blender 可执行文件")
    cli.add_argument("--check", action="store_true", help="仅用随仓库提供的索引离线检查")
    cli.add_argument("--original-roads", action="store_true", help="保留底包内置华山，仅对缺少原生路网的旧底包禁用额外铺路")
    cli.add_argument("--footprints", action="store_true", help="加入「树梢来信」足迹示例")
    cli.add_argument("--errand", action="store_true", help="加入「顺路带球」示例")
    cli.add_argument("--props", action="store_true", help="加入青柠软球、蓝木箱和「广场试投」示例")
    cli.add_argument("--duet", action="store_true", help="加入两位作者的「飞索接力」示例")
    cli.add_argument("--example", action="store_true", help="加入「广场小憩」示例")
    cli.add_argument("--out", type=Path, help="保存完整网站到新目录或空目录")
    cli.add_argument("--source", action="store_true", help="从同仓 engine/ 和 tools/landing/ 编译，不下载运行版")
    cli.add_argument("--base-only", action="store_true", help="仅配合 --source，构建不含共建包的基础站以更新索引")
    cli.add_argument("--base", type=Path, help="使用已有的锁定版本目录，跳过下载")
    cli.add_argument("--serve", type=int, nargs="?", const=4187, help="仅在本机启动，端口默认 4187")
    args = cli.parse_args()
    if args.base_only and (not args.source or args.example or args.duet or args.errand or args.props or args.footprints):
        cli.error("--base-only 仅配合 --source，不能加入示例")
    if args.source and (args.base or args.check or args.rides or args.blender or args.original_roads):
        cli.error("--source 直接编译当前引擎，不能叠加固定运行版、旧路网或 Blender 预览选项")
    if args.track and (args.base_only or args.check):
        cli.error("--track 需要实际装配试玩站，不能与 --base-only 或 --check 同用")
    if args.blender and not args.rides:
        cli.error("--blender 仅用于 --rides")
    if args.check and (args.out or args.serve is not None or args.base):
        cli.error("--check 仅离线检查，不能同时构建或启动")
    if not args.check and not args.out and args.serve is None:
        cli.error("请选择 --check、--serve 或 --out")
    if args.serve is not None and not 0 <= args.serve <= 65535:
        cli.error("端口应为 0–65535")
    try:
        run(args)
    except KeyboardInterrupt:
        pass
    except (OSError, ValueError, KeyError, TypeError, subprocess.SubprocessError) as exc:
        cli.exit(1, f"预览未生成 — {exc}\n")


if __name__ == "__main__":
    main()
