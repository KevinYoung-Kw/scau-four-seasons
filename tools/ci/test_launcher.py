# SPDX-License-Identifier: MIT
"""Offline launcher tests. Exercise dispatch and real archives/receipts without Blender or downloads."""
from contextlib import redirect_stderr, redirect_stdout
import hashlib
import importlib.util
import io
import json
from pathlib import Path
import sys
import tempfile
import unittest
from unittest.mock import patch
import zipfile

LAUNCHER = Path(__file__).resolve().parents[2] / 'wushan.py'
spec = importlib.util.spec_from_file_location('wushan', LAUNCHER)
ws = importlib.util.module_from_spec(spec)
spec.loader.exec_module(ws)

PIN = '2ea62ca32a1460809871892084d919d7891e5914'
STEPS = ['campus', 'landmarks', 'examples', 'bridge', 'garage', 'vehicles', 'clock', 'snow', 'kit']


class Launcher(unittest.TestCase):
    def setUp(self):
        root = Path(self.enterContext(tempfile.TemporaryDirectory())).resolve()
        self.out = root/'kit'
        self.code = root/'checkout'
        (self.code/'src/campus').mkdir(parents=True)
        (self.code/'src/campus/build_models.py').write_bytes(b'# offline fixture')
        self.http = self.enterContext(patch.object(ws.urllib.request, 'urlopen',
                                                  side_effect=AssertionError('unexpected download')))
        self.run = self.enterContext(patch.object(ws, 'run', side_effect=self.build))
        self.blender = ['--blender', sys.executable]
        self.local = ['--checkout', self.code]

    def build(self, cmd, cwd):
        """Only the real model steps can emit outputs. Keep fetch and compare observable."""
        self.assertEqual(cwd, self.out)
        if cmd[1:4] == ['-m', 'pip', 'install']:
            return
        script = Path(cmd[1]).name
        if script in ('fetch_projects.py', 'compare.py'):
            return
        self.assertIn(script, ('export_examples.py', 'build_models.py'))
        self.assertIn('--blender', cmd)
        key = 'examples' if script == 'export_examples.py' else cmd[2]
        for name in ws.EXPECTED[key]:
            path = cwd/name
            path.parent.mkdir(parents=True, exist_ok=True)
            with path.open('xb') as f:
                f.write(name.encode())

    def launch(self, *args, error=None):
        argv = [str(LAUNCHER), *map(str, args), '--out', str(self.out)]
        stdout, stderr = io.StringIO(), io.StringIO()
        with patch.object(sys, 'argv', argv), redirect_stdout(stdout), redirect_stderr(stderr):
            if error is None:
                ws.main()
            else:
                with self.assertRaises(SystemExit) as caught:
                    ws.main()
                self.assertEqual(caught.exception.code, error, stderr.getvalue())
        return stdout.getvalue() + stderr.getvalue()

    def test_retired_entry_stops_before_creating_output_or_loading_sources(self):
        help_text = self.launch('--help', error=0)
        self.assertNotIn('--web-zip', help_text)
        self.assertNotIn('wushan.py web', help_text)
        for args in [('web',), ('web', *self.local), ('web', '--web-zip', 'old.zip'),
                     ('all', '--web-zip', 'old.zip'), ('verify', '--web-zip=old.zip')]:
            with self.subTest(args=args):
                text = self.launch(*args, error=2)
                self.assertIn('github.com/KevinYoung-Kw/scau-wushan/tree/wushan-letters-archive-20261220', text)
                self.assertIn('docs/archive/letters.md', text)
                self.assertIn('npm --prefix engine run dev', text)
                self.assertFalse(self.out.exists())
        self.http.assert_not_called()
        self.run.assert_not_called()

    def test_model_pin_and_only_one_source_request(self):
        self.assertEqual(ws.COMMIT, PIN)
        self.assertEqual(ws.TREE, '556757c0d98a9fd4166de6f950e3dc9f6b5cb36f0ada0c45d4481454bfc02549')
        # A source snapshot can still contain historical assets. They remain signed.
        asset = self.code/'web/assets/old.bin'
        asset.parent.mkdir(parents=True)
        asset.write_bytes(b'original')
        data = io.BytesIO()
        with zipfile.ZipFile(data, 'w') as archive:
            for path in self.code.rglob('*'):
                if path.is_file():
                    archive.write(path, f'scau-wushan-{PIN}/' + path.relative_to(self.code).as_posix())
        self.http.side_effect = [io.BytesIO(data.getvalue())]
        with patch.object(ws, 'TREE', ws.fingerprint(self.code)):
            self.launch('all', *self.blender)
            self.launch('verify')
            self.launch('sources')
            cached = self.out/'source-2ea62ca/web/assets/old.bin'
            self.assertEqual(cached.read_bytes(), b'original')
            cached.write_bytes(b'modified')
            with self.assertRaises(FileExistsError):
                self.launch('sources')
        self.http.assert_called_once_with('https://codeload.github.com/KevinYoung-Kw/scau-wushan/zip/'+PIN,
                                          timeout=90)
        self.assertFalse((self.out/'web').exists())

    def test_local_archive_from_old_repository_name(self):
        source = self.code/'src/campus/build_models.py'
        archive = self.out.with_suffix('.zip')
        with zipfile.ZipFile(archive, 'w') as z:
            z.write(source, f'scau-four-seasons-{PIN}/src/campus/build_models.py')
        extracted = ws.obtain('', self.out, tree=ws.fingerprint(self.code), local=archive)
        self.assertEqual((extracted/'src/campus/build_models.py').read_bytes(), source.read_bytes())
        self.http.assert_not_called()

    def test_untrusted_archive_rejected_before_any_model_runs(self):
        archive = self.code.parent/'bad.zip'
        for name, reason in [('wrong-version/src/model.py', '版本不符'),
                             (f'scau-wushan-{PIN}/../escape.py', '不安全'),
                             (f'scau-wushan-{PIN}/src/model.py', '源码校验失败')]:
            with self.subTest(name=name):
                with zipfile.ZipFile(archive, 'w') as z:
                    z.writestr(name, b'changed')
                with self.assertRaisesRegex(ValueError, reason):
                    self.launch('all', *self.blender, '--source-zip', archive)
                self.assertEqual(list(self.out.iterdir()), [])
        self.run.assert_not_called()

    def test_all_and_verify_only_require_model_receipts(self):
        self.launch('all', *self.local, *self.blender)
        self.assertEqual(list(ws.EXPECTED), STEPS)
        self.assertEqual(self.run.call_count, 1 + len(STEPS))
        self.assertFalse((self.out/'web').exists())
        self.assertFalse((self.out/'.wushan-web.json').exists())
        receipt = json.loads((self.out/'.wushan-bridge.json').read_text(encoding='utf-8'))
        name = 'Wushan-parts/zijing.blend'
        self.assertEqual(receipt, {'source': PIN, 'files': {name: hashlib.sha256(name.encode()).hexdigest()}})
        # Existing legacy output is neither read nor overwritten during resume.
        stale = self.out/'.wushan-web.json'
        stale.write_bytes(b'not a valid web record')
        self.run.reset_mock()
        self.launch('all', *self.local, *self.blender)
        self.launch('verify', *self.local)
        self.assertEqual(stale.read_bytes(), b'not a valid web record')
        self.assertEqual([c.args[0][1:] for c in self.run.call_args_list], [
            [self.code/'src/fetch_projects.py', '--out', self.out],
            [self.code/'src/fetch_projects.py', '--out', self.out, '--check'],
            [self.code/'src/campus/terrain744/compare.py', self.out/'Wushan'],
        ])
        (self.out/name).write_bytes(b'changed')
        with self.assertRaisesRegex(ValueError, 'bridge'):
            self.launch('verify', *self.local)
        (self.out/'.wushan-bridge.json').unlink()
        self.assertIn('bridge', self.launch('verify', *self.local, error=2))

    def test_all_respects_local_base_and_isolated_install(self):
        base = self.code/'local.blend'
        with patch.object(ws.venv, 'create') as create:
            self.launch('all', *self.local, *self.blender, '--base', base, '--install')
        create.assert_called_once_with(self.out/'.venv', with_pip=True)
        fetch, pip, campus = (c.args[0] for c in self.run.call_args_list[:3])
        self.assertEqual(fetch[1:], [self.code/'src/fetch_projects.py', '--out', self.out, '--base', base])
        self.assertTrue(pip[0].is_relative_to(self.out/'.venv'))
        self.assertEqual(pip[1:], ['-m', 'pip', 'install', '-r', self.code/'src/campus/terrain74/requirements.txt'])
        self.assertEqual(campus[0], pip[0])
        self.assertEqual(campus[-3:], ['--gis', '--base', self.out/'base/SCAU-Student-Day-R60.1.blend'])

    def test_all_keeps_project_checkout_separate_from_build_outputs(self):
        self.out = self.code
        self.assertIn('--out', self.launch('all', *self.local, *self.blender, error=2))
        self.run.assert_not_called()

    def test_standalone_project_downloads_and_local_verification(self):
        for task, flags in [('download', []), ('rides', ['--only', 'rides']), ('check', ['--check'])]:
            with self.subTest(task=task):
                self.run.reset_mock()
                self.launch(task, *self.local)
                self.run.assert_called_once_with([sys.executable, self.code/'src/fetch_projects.py',
                                                  '--out', self.out, *flags], self.out)

    def test_individual_builds_resume_in_models_without_fetching_the_base(self):
        base = self.code/'local.blend'
        self.launch('examples', *self.local, *self.blender)
        self.assertEqual(self.run.call_count, len(STEPS)-2)
        self.run.reset_mock()
        self.launch('campus', *self.local, *self.blender, '--base', base)
        self.assertEqual(self.run.call_count, 2)
        self.assertEqual(self.run.call_args_list[0].args[0][-3:], ['--gis', '--base', base])
        self.run.reset_mock()
        self.launch('models', *self.local, *self.blender)
        self.run.assert_not_called()


if __name__ == '__main__':
    unittest.main()
