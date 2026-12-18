# SPDX-License-Identifier: MIT
"""Keep the three same-origin/bundled pack lists in sync.

direct.js decides whether a pack may bypass external sources; load_qa.Net.bundled
mirrors that for request-count assertions; check_build.INLINE_PACKS lists packs
inlined into portable/offline builds. Drift here can silently turn a bundled pack
into an external request (or hide it from artifact checks).
"""
import ast
import re
import unittest
from pathlib import Path

WEB = Path(__file__).resolve().parents[1]
LOAD_QA = WEB / "load_qa.py"
CHECK_BUILD = WEB / "qa/check_build.py"
DIRECT_JS = WEB / "source/web/src/direct.js"


def string_set(node):
    if not isinstance(node, (ast.Set, ast.List, ast.Tuple)):
        raise AssertionError("expected a literal set/list of pack names")
    return {item.value for item in node.elts
            if isinstance(item, ast.Constant) and isinstance(item.value, str)}


def load_qa_bundled():
    tree = ast.parse(LOAD_QA.read_text(encoding="utf-8"))
    for node in ast.walk(tree):
        if isinstance(node, ast.Assign) and any(
                isinstance(target, ast.Attribute) and target.attr == "bundled"
                for target in node.targets):
            return string_set(node.value)
    raise AssertionError("load_qa.Net.bundled assignment not found")


def check_build_inline():
    tree = ast.parse(CHECK_BUILD.read_text(encoding="utf-8"))
    for node in ast.walk(tree):
        if isinstance(node, ast.Assign) and any(
                isinstance(target, ast.Name) and target.id == "INLINE_PACKS"
                for target in node.targets):
            return string_set(node.value)
    raise AssertionError("check_build.INLINE_PACKS assignment not found")


def direct_bundled():
    source = DIRECT_JS.read_text(encoding="utf-8")
    match = re.search(r"const\s+bundled\s*=\s*([^\n;]+)", source)
    if not match:
        raise AssertionError("direct.js bundled predicate not found")
    expression = match.group(1)
    explicit = set(re.findall(r"id === '([^']+)'", expression))
    site_prefix = "id.startsWith('site.')" in expression
    return explicit, site_prefix


class BundledLists(unittest.TestCase):
    def test_three_lists_match(self):
        load_qa = load_qa_bundled()
        inline = check_build_inline()
        explicit, site_prefix = direct_bundled()
        self.assertEqual(load_qa, inline, "load_qa.Net.bundled != check_build.INLINE_PACKS")
        self.assertTrue(site_prefix, "direct.js must bundle the site.* packs by prefix")
        self.assertTrue(any(name.startswith("site.") for name in load_qa))
        self.assertEqual({name for name in load_qa if not name.startswith("site.")},
                         explicit, "direct.js explicit bundled ids != load_qa bundled ids")
        for name in ("arenaIndoor", "arenaShell", "arenaLayer", "yellow", "fleet"):
            self.assertIn(name, load_qa)

    def test_site_packs_are_all_bundled(self):
        load_qa = load_qa_bundled()
        for name in ("site.base", "site.nav", "site.hs", "site.js", "site.xy",
                     "site.signs", "site.facade"):
            self.assertIn(name, load_qa)


if __name__ == "__main__":
    unittest.main()
