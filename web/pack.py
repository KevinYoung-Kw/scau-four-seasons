from pathlib import Path
import hashlib,json,shutil,zipfile,html,subprocess,sys
lab=Path(__file__).resolve().parent
web=lab/"source/web"
pub=lab/"publish"
exports=lab/"delivery"
# dist/ also holds independent exports (e.g. xiaolan.glb). Never clear whole
# directories. Only retire files owned by the previous manifest, after success.
for root in (web/"dist", pub, exports):
    if root.resolve() != root or any(p.is_symlink() for p in root.rglob("*")):
        raise ValueError(f"输出目录不能包含符号链接，请改用干净的输出目录 {root}")


def data_paths(manifest):
    paths = {info["pack"] for info in manifest["files"].values()}
    for kind in ("films", "album"):
        paths.update(clip["path"] for clip in manifest[kind].values())
    return paths


retired = []
for variant in ("github", "static"):
    directory = web/"dist"/variant
    previous = directory/"manifest.json"
    if previous.is_file():
        paths = data_paths(json.loads(previous.read_text(encoding="utf-8")))
        retired.append((directory, paths))
exports.mkdir(exist_ok=True)
credits="""五山来信 · 华南农业大学四季漫游

网页程序使用 MIT 许可，见 HTML 内的版权声明。
© OpenStreetMap contributors，ODbL 1.0。https://www.openstreetmap.org/copyright
GEDTM30 v1.1，Yufeng Ho、Tom Hengl，OpenGeoHub，https://zenodo.org/records/15689805 ，CC BY 4.0，https://creativecommons.org/licenses/by/4.0/
截取五山周边，重采样，结合道路和场地条件修正。网页导出相对位移，量化到厘米。网格间隔 2 米不表示测绘精度。
produced using Copernicus WorldDEM-30 © DLR e.V. 2010-2014 and © Airbus Defence and Space GmbH 2014-2018 provided under COPERNICUS by the European Union and ESA; all rights reserved.
Qiongkura 贡献华山 12、13 栋与内院、第三教学楼 V16 及西园饭堂 V11。yc5991 贡献综合体育馆，stlin256 贡献网页、场馆和共建检查。建筑位置和接地为模型拟合。
西园店招与灯箱按参考照片近似还原，商标、店招和第三方素材归各自权利人。
https://github.com/KevinYoung-Kw/scau-four-seasons/blob/main/models/xiyuan/NOTICE.txt
其余资产署名与模型说明
https://github.com/KevinYoung-Kw/scau-four-seasons/blob/main/src/campus/terrain74/CREDITS.md
https://github.com/KevinYoung-Kw/scau-four-seasons/tree/main/web
"""
for mode in ("portable","github","static","offline"):
    subprocess.run([sys.executable,str(web/"build_online.py"),"--mode",mode],check=True)
    src=web/"dist"/mode
    policy=(src/"policy.txt").read_text(encoding="utf-8").strip()
    page=(src/"index.html").read_text(encoding="utf-8").replace("地形参考 Copernicus DEM、GEDTM30 和校道资料，非现场测绘。",'''地形参考 Copernicus DEM 和校道资料，结合 <a href="https://zenodo.org/records/15689805" rel="noreferrer" target="_blank">GEDTM30 v1.1</a>（Yufeng Ho、Tom Hengl，OpenGeoHub，<a href="https://creativecommons.org/licenses/by/4.0/" target="_blank" rel="noreferrer">CC BY 4.0</a>）重采样并修正。高差是模型估计，非现场测绘。''')
    if mode!='portable':
        meta=html.escape(policy.replace("frame-ancestors 'self'; ",""),quote=True)
        page=page.replace('<meta charset="utf-8">','<meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="'+meta+'">')
    (src/'index.html').write_bytes(page.encode("utf-8"))
    if mode=='offline':
        (exports/'五山来信 · 双车离线版.html').write_bytes(page.encode("utf-8"))
        with zipfile.ZipFile(pub/'wushan-ride.zip','w',zipfile.ZIP_DEFLATED,compresslevel=6) as z:
            for name,part in [('wushan-ride.html',page),('credits.txt',credits)]:
                info=zipfile.ZipInfo(name,(2026,12,16,0,0,0))
                info.compress_type=zipfile.ZIP_DEFLATED
                z.writestr(info,part)
        continue
    if mode=='portable':
        (exports/'五山来信 · 在线试玩.html').write_bytes(page.encode("utf-8"))
        continue
    manifest=json.loads((src/'manifest.json').read_text(encoding="utf-8"))
    paths=[info["pack"] for info in manifest["files"].values()]
    assert len(paths)==len(set(paths))==74
    paths.extend(manifest["icons"])
    for clip in [*manifest['films'].values(),*manifest['album'].values()]:
        n=clip['path']
        assert hashlib.sha256((src/n).read_bytes()).hexdigest()[:24] == Path(n).stem
        paths.append(n)
    for info in manifest['files'].values():
        assert hashlib.sha256((src/info['pack']).read_bytes()).hexdigest()==info['sha256']
    if mode=='github':
        pub.mkdir(exist_ok=True)
        (pub/"data").mkdir(exist_ok=True)
        for n in ["index.html"]+paths:shutil.copyfile(src/n,pub/n)
        (pub/".nojekyll").write_bytes(b'')
        (pub/"credits.txt").write_bytes(credits.encode("utf-8"))
    else:
        common={"Content-Security-Policy":policy,"X-Content-Type-Options":"nosniff",
          "Referrer-Policy":"no-referrer","Permissions-Policy":"camera=(), microphone=(), geolocation=()"}
        assets={"Cache-Control":"public, max-age=31536000, immutable","Cross-Origin-Resource-Policy":"same-origin"}
        headers={"/*":common,"/data/*":assets,"/":{"Cache-Control":"no-cache"}}
        for target in ['EdgeOne','Cloudflare']:
            with zipfile.ZipFile(exports/(target+'-Pages.zip'),'w',zipfile.ZIP_DEFLATED) as archive:
                for n in ["index.html"]+paths:archive.write(src/n,n)
                archive.writestr("credits.txt",credits)
                if target=='EdgeOne':
                    rules=[dict(source=s,headers=[dict(key=k,value=v) for k,v in h.items()]) for s,h in headers.items()]
                    archive.writestr("edgeone.json",json.dumps({"headers":rules},indent=2))
                else:
                    archive.writestr('_headers',''.join(s+'\n'+''.join("  "+k+": "+v+"\n" for k,v in h.items()) for s,h in headers.items()))


def add_source(archive, path):
    """固定源码包元数据，避免检出时间、时区和文件权限改变发布摘要。"""
    info = zipfile.ZipInfo(path.relative_to(lab).as_posix(), (2026, 12, 16, 0, 0, 0))
    info.create_system = 3
    info.external_attr = 0o100644 << 16
    archive.writestr(info, path.read_bytes(), compress_type=zipfile.ZIP_DEFLATED, compresslevel=6)


# Only explicitly distributable tools and inputs go in the public source zip.
# The client folder below is handled separately from generated web assets.
SOURCE_FILES = (
    'GitHub 入口规范.md',
    'LICENSE-MIT',
    'bike.cjs',
    'collision_qa.py',
    'cover_qa.py',
    'fleet/generate.py',
    'fleet/preview44.py',
    'fleet/side45.py',
    'gpu-tests/motion-regression.py',
    'gpu-tests/regression.py',
    'gpu-tests/回归脚本.md',
    'grade.json',
    'load_qa.py',
    'loadcheck.py',
    'motion.py',
    'motion_pack.py',
    'pack.py',
    'qa/browser.py',
    'qa/check_build.py',
    'qa/failure/context_loss_b450m.py',
    'qa/failure/failure_ui.cjs',
    'qa/failure/helpers.test.cjs',
    'qa/requirements-ci.txt',
    'qa/test_check_build.py',
    'qa/test_bundled_lists.py',
    'qa/test_districts_check.py',
    'routes_qa.py',
    'screen_qa.py',
    'secret_qa.py',
    'solar-tests/check_daylight.py',
    'source/LICENSE',
    'source/LICENSE-MIT',
    'source/web/OFL-Iansui.txt',
    'source/web/arena-client.js',
    'source/web/arena-indoor.gz',
    'source/web/arena-layer.gz',
    'source/web/arena-lights.json',
    'source/web/arena-shell.bin.gz',
    'source/web/site-assets.json',
    'source/web/site-base.gz',
    'source/web/site-nav.gz',
    'source/web/site-js.gz',
    'source/web/site-hs.gz',
    'source/web/site-xy.gz',
    'source/web/site-signs.webp',
    'source/web/site-facade.webp',
    'source/web/build.py',
    'source/web/build_online.py',
    'source/web/customize.json',
    'source/web/detail744.gz',
    'source/web/districts.gz',
    'source/web/districts.json',
    'source/web/enhanced.py',
    'source/web/fleet.gz',
    'source/web/grade.gz',
    'source/web/grip.gz',
    'source/web/pack_arena.py',
    'source/web/pack_detail.py',
    'source/web/pack_districts.py',
    'source/web/pack_grade.py',
    'source/web/pack_lamps.py',
    'source/web/pack_pavement.py',
    'source/web/pack_relief.py',
    'source/web/pack_roots.py',
    'source/web/pack_steps.py',
    'source/web/parked.py',
    'source/web/pavement.gz',
    'source/web/tools/bench.js',
    'source/web/tools/bench.py',
    'source/web/tools/check_aprons.cjs',
    'source/web/tools/check_bridges.cjs',
    'source/web/tools/check_contacts.cjs',
    'source/web/tools/check_detail.cjs',
    'source/web/tools/check_districts.cjs',
    'source/web/tools/check_facade.cjs',
    'source/web/tools/check_ground.cjs',
    'source/web/tools/check_ride_surface.cjs',
    'source/web/tools/check_rigid.cjs',
    'source/web/tools/check_zijing.cjs',
    'source/web/tools/compare.py',
    'source/web/tools/export-bike.cjs',
    'source/web/tools/grade.before.js',
    'source/web/tools/ground-faces.bin.gz',
    'source/web/tools/probes744.json.gz',
    'source/web/tools/ride-lines.json.gz',
    'source/web/tools/rigid-results.json',
    'source/web/tools/share_check.cjs',
    'source/web/tools/share_landing_probe.cjs',
    'source/web/tools/site_icons.cjs',
    'source/web/tools/zijing_results.json',
    'source/web/three-LICENSE.txt',
    'source/web/tower.py',
    'source/web/yellow.gz',
    'test_ui.sh',
    'testfleet.py',
    'touch_qa.py',
    'ui_qa.py',
    'yellow_mesh.py',
    '封面与素材.md',
    '车型与速度.md',
)

with zipfile.ZipFile(exports/'构建与复测.zip','w',zipfile.ZIP_DEFLATED) as zipout:
    for n in SOURCE_FILES:
        add_source(zipout, lab/n)
    for item in sorted((lab/'test47/qa').iterdir(), key=lambda p: p.name):
        if item.suffix in {'.md','.json','.py','.js'}:
            add_source(zipout, item)
    for item in sorted((web/'src').iterdir(), key=lambda p: p.name):
        if not item.name.startswith('pov-') and item.suffix in {'.js','.css','.html','.json','.webp','.svg','.mp4','.png','.ico','.webmanifest'}:
            add_source(zipout, item)
    for item in sorted((web/'src'/'arena').iterdir(), key=lambda p: p.name):
        if item.suffix in {'.js','.mjs','.css'}:
            add_source(zipout, item)
    add_source(zipout, lab/"复建.md")
shutil.copyfile(exports/"构建与复测.zip", pub/"wushan-source.zip")

for directory, old_paths in retired:
    current = json.loads((directory/"manifest.json").read_text(encoding="utf-8"))
    for rel in old_paths - data_paths(current):
        name = Path(rel)
        if (name.parent != Path("data") or name.suffix not in {".bin", ".webp", ".mp4"}
                or len(name.stem) != 24):
            continue
        for output in ([directory, pub] if directory.name == "github" else [directory]):
            target = output/name
            if target.is_file() and hashlib.sha256(target.read_bytes()).hexdigest()[:24] == name.stem:
                target.unlink()
