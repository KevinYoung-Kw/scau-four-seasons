# SPDX-License-Identifier: MIT
"""Page summaries for people and crawlers. No build timestamp, user data or mirror URLs."""
from html import escape, unescape
import json
import os
import re
from urllib.parse import urlsplit

NAME = "游历五山"
REPO = "https://github.com/KevinYoung-Kw/scau-wushan"
HOME = "《游历五山》是一款由社区共建的开源 3D 网页游戏。在浏览器里游历华南农业大学，骑小蓝、打球、找宿舍，或在 GitHub 一起搭建校园。"
INTRO = "《游历五山》怎么玩、在哪里下载华农校园模型、怎样用五山引擎做自己的游戏？查看在线入口、Blender 工程、许可说明与贡献者作品。"
PHOTO_ALT = "游历五山 · 开源 3D 校园游戏与建筑模型共建计划，骑小蓝从华农牌坊出发"
PAGES = ("", "explore.html", "play.html", "about.html")


def base_url():
    path = os.getenv("GITHUB_REPOSITORY", "")
    default = "https://kevinyoung-kw.github.io/scau-wushan/"
    if re.fullmatch(r"[A-Za-z0-9-]+/[\w.-]+", path):
        owner, repo = path.split("/")
        if repo not in (".", ".."):
            host = owner.lower() + ".github.io"
            default = "https://" + host + "/" + ("" if repo.lower() == host else repo + "/")
    raw = os.getenv("WUSHAN_PUBLIC_URL", default).rstrip("/") + "/"
    site = urlsplit(raw)
    if (site.scheme != "https" or site.query or site.fragment
            or not re.fullmatch(r"[a-zA-Z0-9.-]+", site.netloc)
            or not re.fullmatch(r"/(?:[a-zA-Z0-9._~-]+/)*", site.path)
            or set(site.path.split("/")) & {".", ".."} or raw != site.geturl()):
        raise ValueError("WUSHAN_PUBLIC_URL 需要站点的 HTTPS 根路径，不带查询参数和片段")
    return raw


def meta(path, title, summary):
    base = base_url()
    url = base + path
    image = base + "wushan.jpg"
    fields = {"og:type": "website", "og:locale": "zh_CN", "og:site_name": NAME,
              "og:url": url, "og:title": title, "og:description": summary, "og:image": image,
              "og:image:alt": PHOTO_ALT, "og:image:type": "image/jpeg", "og:image:width": "2352",
              "og:image:height": "1008", "twitter:card": "summary_large_image", "twitter:title": title,
              "twitter:description": summary, "twitter:image": image, "twitter:image:alt": PHOTO_ALT}
    tags = [f'<link rel="canonical" href="{escape(url)}">',
            '<link rel="sitemap" href="./sitemap.xml" type="application/xml">',
            '<meta name="robots" content="max-image-preview:large">']
    for k, v in fields.items():
        attr = "property" if k.startswith("og:") else "name"
        tags.append(f'<meta {attr}="{k}" content="{escape(v)}">')
    return "\n".join(tags)


def head(path, title, summary):
    return (f'<title>{escape(title)}</title>\n<meta name="description" content="{escape(summary)}">\n'
            + meta(path, title, summary))


def structured(guide=False):
    base = base_url()
    game = {"@type": "VideoGame", "@id": base + "#game", "name": "游历五山",
            "alternateName": ["游历华南农业大学", "Wushan"], "url": base, "image": base + "wushan.jpg",
            "inLanguage": "zh-CN", "gamePlatform": "Web browser", "isAccessibleForFree": True,
            "description": HOME, "potentialAction": {"@type": "PlayAction", "target": base + "play.html"}}
    graph = [game]
    if guide:
        graph.extend([
            {"@type": "AboutPage", "url": base + "about.html", "name": NAME + " · 项目与作者",
             "description": INTRO, "inLanguage": "zh-CN", "about": {"@id": base + "#game"}},
            {"@type": "SoftwareSourceCode", "name": "五山引擎", "alternateName": "Wushan Engine",
             "codeRepository": REPO, "url": REPO + "/tree/main/engine", "programmingLanguage": "TypeScript",
             "runtimePlatform": "WebGL", "targetProduct": {"@id": base + "#game"}}
        ])
    data = {"@context": "https://schema.org", "@graph": graph}
    return json.dumps(data, ensure_ascii=False, separators=(",", ":")).replace("<", "\\u003c")


def describe_player(path):
    """Only the site shell has a canonical URL. Leave downloaded, offline HTML alone."""
    page = path.read_text(encoding="utf-8")
    title = re.findall(r"<title>([^<]+)</title>", page)
    summary = re.findall(r'<meta name="description" content="([^"]+)">', page)
    if len(title) != 1 or len(summary) != 1 or 'rel="canonical"' in page:
        raise ValueError("游戏入口应只有一个标题和一段简介")
    tags = meta("play.html", unescape(title[0]), unescape(summary[0]))
    page = page.replace("</title>", "</title>\n" + tags, 1)
    path.write_bytes(page.encode())


def sitemap():
    base = base_url()
    urls = "".join(f"  <url><loc>{escape(base + path)}</loc></url>\n" for path in PAGES)
    return ('<?xml version="1.0" encoding="UTF-8"?>\n'
            '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n' + urls + '</urlset>\n')
