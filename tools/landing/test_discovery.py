# SPDX-License-Identifier: MIT
"""Test static pages without a browser or downloading the engine."""
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest import TestCase, main
from unittest.mock import patch
from xml.etree.ElementTree import fromstring
import json
import re
import sys

sys.path.insert(0, str(Path(__file__).resolve().parent))
import build
import credits
import discovery


class Discovery(TestCase):
    def test_shared_material_has_one_byline_and_two_links(self):
        profiles = [
            {"login": "a", "id": 1, "role": "校园影像", "work": []},
            {"login": "b", "id": 2, "role": "校园影像", "work": [["拍摄工具", 3]]},
            {"login": "c", "id": 3, "role": "校园影像", "work": []},
        ]
        data = {"profiles": profiles, "signatures": []}
        text = credits.markdown(data)
        shared, = (line for line in text.splitlines() if '[a]' in line)
        self.assertIn('[a](https://github.com/a)、', shared)
        self.assertIn('[c](https://github.com/c) | 校园影像 |', shared)
        self.assertEqual(shared.count('<img '), 2)
        self.assertIn('[拍摄工具]', text)
        guide = credits.html(data)[0]
        self.assertIn('>a</a>、<a href="https://github.com/c">c</a></dt><dd>校园影像</dd>', guide)
        self.assertEqual(guide.count('<dt>'), 2)

    def test_reference_credit_without_an_unrelated_commit(self):
        row = {"login": "classmate", "id": 1, "role": "提供校园影像", "work": []}
        data = {"profiles": [row], "signatures": []}
        with patch.object(Path, 'read_text', return_value=json.dumps(data)):
            reviewed, _ = credits.people()
        self.assertIn('[classmate](https://github.com/classmate) | 提供校园影像 |', credits.markdown(reviewed))
        self.assertIn('</dt><dd>提供校园影像</dd>', credits.html(reviewed)[0])
        for invalid in ('', '  ', '<a>'):
            row['role'] = invalid
            with self.subTest(role=invalid), patch.object(Path, 'read_text', return_value=json.dumps(data)):
                with self.assertRaises(ValueError):
                    credits.people()

    def test_project_fork_root_and_override(self):
        with patch.dict('os.environ', {}, clear=True):
            self.assertEqual(discovery.base_url(), 'https://kevinyoung-kw.github.io/scau-wushan/')
        for project, expected in [('classmate/campus', 'https://classmate.github.io/campus/'),
                                  ('Jon/Jon.github.io', 'https://jon.github.io/')]:
            with patch.dict('os.environ', {'GITHUB_REPOSITORY': project}, clear=True):
                self.assertEqual(discovery.base_url(), expected)
        with patch.dict('os.environ', {'WUSHAN_PUBLIC_URL': 'https://example.org/games/scau'}):
            self.assertEqual(discovery.base_url(), 'https://example.org/games/scau/')

    def test_origin_cannot_inject_metadata(self):
        for url in ('http://a.example', 'https://a.example/../site', 'https://a.example/?q=1',
                    'https://a.example/#frag', 'https://a.example/"', 'https://u@a.example'):
            with self.subTest(url=url), patch.dict('os.environ', {'WUSHAN_PUBLIC_URL': url}):
                with self.assertRaises(ValueError):
                    discovery.base_url()

    def test_complete_static_shell(self):
        base = 'https://example.org/games/scau/'
        with TemporaryDirectory() as tmp, patch.dict('os.environ', {'WUSHAN_PUBLIC_URL': base}):
            root = Path(tmp) / 'site'
            build.landing(root)
            player = root / 'play.html'
            player.write_text('<title>游历华南农业大学</title>\n<meta name="description" content="A &amp; B">')
            discovery.describe_player(player)
            self.assertNotIn('&amp;amp;', player.read_text())
            with self.assertRaises(ValueError):
                discovery.describe_player(player)
            links = [e.text for e in fromstring((root / 'sitemap.xml').read_text()).iterfind('.//{*}loc')]
            self.assertEqual(links, [base + p for p in ('', 'explore.html', 'play.html', 'about.html')])
            for url in links:
                page = (root / (url[len(base):] or 'index.html')).read_text()
                self.assertEqual(page.count('<link rel="canonical"'), 1)
                self.assertIn(f'rel="canonical" href="{url}"', page)
                self.assertIn(f'property="og:image" content="{base}wushan.jpg"', page)
                self.assertIn(f'property="og:url" content="{url}"', page)
                if not url.endswith(('play.html', 'explore.html')):
                    graph, = re.findall(r'<script type="application/ld\+json">(.*?)</script>', page)
                    self.assertIn(build.digest(graph), page)
                    self.assertEqual(json.loads(graph)['@graph'][0]['url'], base)
            self.assertTrue((root / 'wushan.jpg').is_file())
            guide = (root / 'about.html').read_text()
            rows, _ = credits.people()
            for row in rows['profiles'] + rows['signatures']:
                self.assertIn(row.get('login') or row['name'], guide)
                if row.get('role'):
                    self.assertIn(row['role'], guide)


if __name__ == '__main__':
    main()
