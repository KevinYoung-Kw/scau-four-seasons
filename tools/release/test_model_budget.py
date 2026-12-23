# SPDX-License-Identifier: MIT
"""Model preflight must not publish files, count repeated vertex views twice or trust stale catalogues."""
import gzip
from io import BytesIO
import json
from pathlib import Path
import struct
import sys
import tempfile
from types import SimpleNamespace
import unittest

sys.path.insert(0, str(Path(__file__).resolve().parent))
import model_budget as budget


def sample(offset=12):
    doc = dict(asset=dict(version="2.0"), buffers=[dict(byteLength=16)],
               accessors=[dict(bufferView=0)],
               bufferViews=[dict(buffer=0, byteLength=12), dict(buffer=0, byteOffset=offset, byteLength=4)],
               meshes=[dict(primitives=[dict(attributes=dict(POSITION=0))] * 2)],
               images=[dict(bufferView=1)])
    header = json.dumps(doc).encode()
    header += b" " * (-len(header) % 4)
    return (struct.pack("<4sIII4s", b"glTF", 2, 44+len(header), len(header), b"JSON")
            + header + struct.pack("<I4s", 16, b"BIN\0") + bytes(16))


class Report(unittest.TestCase):
    def test_byte_counts_and_invariant_hash(self):
        raw = sample()
        for level in (1, 9):
            view = budget.unpack(BytesIO(gzip.compress(raw, compresslevel=level)), len(raw))
            self.assertEqual((view["geometry"], view["textures"], view["rawHash"]), (12, 4, budget.sha(raw)))

    def test_bad_encodings(self):
        raw = sample()
        for content, size in [(raw, len(raw)-1), (raw, budget.MAX_RAW+1), (raw, len(raw)+1),
                              (sample(10), len(raw)), (sample(20), len(raw))]:
            with self.assertRaises(ValueError):
                budget.unpack(BytesIO(gzip.compress(content)), size)

    def test_html_data_cannot_close_script(self):
        payload = "</script><img src=x>"
        page = budget.render({"name": payload})
        self.assertNotIn(payload, page)
        self.assertIn(r"\u003c/script>", page)

    def test_missing_or_mismatched_models(self):
        raw = sample()
        gz = gzip.compress(raw)
        digest = budget.sha(gz)
        with tempfile.TemporaryDirectory() as temp:
            p = Path(temp).resolve()
            (p/"models").mkdir()
            (p/"models/a.glb.gz").write_bytes(gz)
            ref = dict(path="models/a.glb.gz", sha256=digest, bytes=len(gz), rawBytes=len(raw))
            live = SimpleNamespace(root=p, world=dict(version="v", models={"a": ref}),
                                   hashes={"models/a.glb.gz": digest})
            row = dict(name="A", kind="model", id="model.a", assets=["a"],
                       files=[dict(path="public/models/a.glb.gz", sha256=digest, bytes=len(gz))])
            data = dict(version="v", rows=[row], counts=dict(model=1))
            self.assertEqual(budget.models(live, data)[0]["key"], "a")
            for change in (dict(version="old"), dict(rows=[row, row]), dict(counts=dict(model=2))):
                with self.assertRaises(ValueError):
                    budget.models(live, {**data, **change})
            (p/"models/a.glb.gz").write_bytes(bytes(len(gz)))
            with self.assertRaises(ValueError):
                budget.models(live, data)


if __name__ == "__main__":
    unittest.main()
