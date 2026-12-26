# SPDX-License-Identifier: MIT
"""One reviewed list for the GitHub README and the static project guide. No API tokens needed."""
from html import escape
import argparse
import json
from pathlib import Path
import re
import subprocess

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]
REPO = "https://github.com/KevinYoung-Kw/scau-wushan"
START, END = "<!-- contributors:start -->", "<!-- contributors:end -->"


def people():
    data = json.loads((HERE / "credits.json").read_text(encoding="utf-8"))
    names = set()
    ids = set()
    for row in data["profiles"] + data["signatures"]:
        if "login" in row:
            if not re.fullmatch(r"[A-Za-z0-9-]{1,39}", row["login"]) or type(row["id"]) is not int or row["id"] <= 0 or row["id"] in ids:
                raise ValueError("GitHub 账号或头像 ID 有误")
            ids.add(row["id"])
        role = row.get("role", "")
        if not isinstance(role, str) or (role and ("login" not in row or not re.fullmatch(r"[\w ，。、·（）-]{1,80}", role))):
            raise ValueError("贡献说明应为简短纯文本")
        for name in [row.get("login") or row["name"], *row.get("aliases", [])]:
            if name.casefold() in names or not re.fullmatch(r"[\w .-]+", name):
                raise ValueError(f"重复或无效署名 {name}")
            names.add(name.casefold())
        # A contributor may have supplied reference material outside Git.
        if not isinstance(row["work"], list) or (not row["work"] and not role.strip()):
            raise ValueError("请列出可核对的作品或资料贡献")
        for label, ref in row["work"]:
            if not re.fullmatch(r"[\w ·、与（）-]+", label) or not (
                (type(ref) is int and ref > 0) or (isinstance(ref, str) and re.fullmatch("[0-9a-f]{40}", ref))
            ):
                raise ValueError(f"作品名称或提交有误 {label}")
    return data, names


def url(ref):
    part = "pull" if isinstance(ref, int) else "commit"
    return f"{REPO}/{part}/{ref}"


def credit_groups(rows):
    """Keep individual work links separate. Show shared materials at the first supplier's position."""
    groups = {}
    for row in rows:
        if row["work"]:
            key = ("author", row.get("login") or row["name"])
        else:
            key = ("material", row["role"])
        groups.setdefault(key, []).append(row)
    return groups.values()


def markdown(data):
    def avatar(row):
        return f'<img src="https://avatars.githubusercontent.com/u/{row["id"]}?s=56" width="26" height="26" align="absmiddle" alt="">'

    lines = ["| Contributor | 参与的部分 |", "| --- | --- |"]
    for group in credit_groups(data["profiles"]):
        row = group[0]
        avatars = " ".join(map(avatar, group))
        authors = "、".join(f'[{p["login"]}](https://github.com/{p["login"]})' for p in group)
        work = " · ".join(f"[{label}]({url(ref)})" for label, ref in row["work"])
        if row.get("role"):
            work += ("<br>" if work else "") + row["role"]
        lines.append(f'| {avatars} {authors} | {work} |')
    others = "、".join(f'[{row["name"]}]({url(row["work"][0][1])})' for row in data["signatures"])
    return "\n".join(lines) + f"\n\n另有未关联 GitHub 账号的提交署名 {others}。"


def html(data):
    def author(row):
        name = escape(row.get("login") or row["name"])
        return f'<a href="https://github.com/{name}">{name}</a>' if "login" in row else name

    def entry(group):
        row = group[0]
        authors = "、".join(map(author, group))
        work = " · ".join(f'<a href="{url(ref)}">{escape(title)}</a>' for title, ref in row["work"])
        if row.get("role"):
            work += ("<br>" if work else "") + escape(row["role"])
        return f"<dt>{authors}</dt><dd>{work}</dd>"
    return tuple("\n".join(map(entry, credit_groups(data[key]))) for key in ("profiles", "signatures"))


def audit(names):
    def git(*args):
        return subprocess.check_output(["git", *args], cwd=ROOT, text=True).strip()
    if git("rev-parse", "--is-shallow-repository") != "false":
        raise ValueError("请在完整历史中核对署名")
    log = git("log", "--format=%an%n%(trailers:key=Co-authored-by,valueonly)")
    authors = {s.split("<", 1)[0].strip().casefold() for s in log.splitlines() if s.strip()}
    if authors - names:
        raise ValueError("还有未核对的提交署名。请用 git shortlog -sn HEAD 核实账号或别名，切勿发布邮箱。")


if __name__ == "__main__":
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument("--write", action="store_true", help="只更新 README 内标记之间的名单")
    cli.add_argument("--history", action="store_true", help="同时比对当前分支完整提交及共同作者署名")
    args = cli.parse_args()
    data, names = people()
    if args.history:
        audit(names)
    path = ROOT / "README.md"
    text = path.read_text(encoding="utf-8")
    if text.count(START) != 1 or text.count(END) != 1 or text.index(END) < text.index(START):
        raise ValueError("README 缺少唯一的名单标记")
    updated = text.split(START)[0] + START + "\n\n" + markdown(data) + "\n\n" + END + text.split(END)[1]
    if text != updated:
        if not args.write:
            cli.error("请运行 python3 -I tools/landing/credits.py --write 同步名单")
        path.write_text(updated, encoding="utf-8")
    print(f'{len(data["profiles"])} 个 GitHub 账号，{len(data["signatures"])} 个独立提交署名')
