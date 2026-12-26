# SPDX-License-Identifier: GPL-3.0-only
"""Find soil, paving or a raised planter at the centre of a rendered trunk.

The nearest visible horizontal face is evidence for authors, not an instruction to move
a tree. Ignore roofs at other levels, vertical walls and the distant backdrop.
Test instance transformations only inside a root's envelope. Never expand all
the triangles of a complete instanced district to run this authoring check.
"""

import argparse
import sys
from pathlib import Path

import numpy as np
import shapely as sh
from game_relief import ENGINE, FACES
from section import hit
from survey import read, write


class Roots:
    def __init__(self, index, *, above=0.6, below=1.0):
        self.above, self.below = above, below
        self.rows = index["rows"]
        self.xyz = np.asarray([r["p"] for r in self.rows], float)
        self.query = sh.STRtree(sh.points(self.xyz[:, ::2]))
        self.dy = np.full(len(self.rows), np.inf)
        self.source = [None] * len(self.rows)
        self.candidates = np.zeros(len(self.rows), int)

    def near(self, lo, hi):
        # The coordinate tape is in 0.1 mm units, but WSP is float32.
        boxes = sh.box(lo[:, 0] - 0.0002, lo[:, 2] - 0.0002, hi[:, 0] + 0.0002, hi[:, 2] + 0.0002)
        faces, roots = self.query.query(boxes)
        y = self.xyz[roots, 1]
        keep = (lo[faces, 1] <= y + self.above) & (hi[faces, 1] >= y - self.below)
        return faces[keep], roots[keep]

    def inspect(self, triangles, labels, two_sided=False):
        if not len(triangles):
            return
        normal = np.cross(triangles[:, 1] - triangles[:, 0], triangles[:, 2] - triangles[:, 0])
        up = np.abs(normal[:, 1]) if two_sided else normal[:, 1]
        select = np.flatnonzero(up > np.maximum(0.000001, 0.48 * np.linalg.norm(normal, axis=1)))
        if not len(select):
            return
        clip = triangles[select]
        face, root = self.near(clip.min(1), clip.max(1))
        if not len(face):
            return
        idx, level = hit(clip[face][:, :, (0, 2, 1)], self.xyz[root, 0], self.xyz[root, 2])
        root = root[idx]
        face = select[face[idx]]
        diff = self.xyz[root, 1] - level
        valid = (diff <= self.below) & (diff >= -self.above)
        np.add.at(self.candidates, root[valid], 1)
        ordered = np.argsort(abs(diff), kind="stable")
        ordered = ordered[valid[ordered]]
        _, first = np.unique(root[ordered], return_index=True)
        for k in ordered[first]:
            i = root[k]
            if abs(diff[k]) < abs(self.dy[i]):
                self.dy[i] = diff[k]
                self.source[i] = labels(int(face[k]))

    def pages(self, folder):
        blocks = read(folder / "visible.json")
        tape = np.memmap(folder / "visible.bin", dtype=FACES, mode="r")
        sizes = np.array([q[-1] for q in blocks])
        end = sizes.cumsum()
        if sizes.sum() != len(tape):
            raise ValueError("truncated visible tape")
        for j in range(0, len(blocks), 150):
            start = end[j] - sizes[j]
            last = min(j + 150, len(blocks))
            # The exterior grass also uses ink 9. Only the verified signed
            # horizon face is a backdrop. WSP materials render both sides.
            active = np.repeat(
                [not (r[0] == "f647a6b352435262" and r[1] == 4) for r in blocks[j:last]], sizes[j:last]
            )
            ids = np.flatnonzero(active)
            for left in range(0, len(ids), 40000):
                self._page_slice(tape, blocks, end, start + ids[left : left + 40000])

    def _page_slice(self, tape, blocks, end, ids):
        def label(at):
            n = ids[at]
            page, chunk, _, first, *_ = blocks[np.searchsorted(end, n, side="right")]
            return ["wsp", page, chunk, first, int(tape[n]["face"]), int(tape[n]["ink"][3])]

        self.inspect(tape["p"][ids].astype(float), label, two_sided=True)

    def models(self, assets, root, layers=()):
        sys.path.append(str(ENGINE / "scripts/inspection/sitefit"))
        from fixed import Model
        from grade_models import apply_grade, mounted_grades
        edits=mounted_grades(layers, root)

        for rec in assets["files"]:
            model = Model(rec, root)
            selected=edits.get(rec["asset"],{})
            for part in model.parts():
                name=part.node.get("name")
                if name in selected:
                    apply_grade(part,selected.pop(name),rec["sha256"])
                a, b = part.boxes
                selection, _ = self.near(a, b)
                if not len(selection):
                    continue
                for instance in np.unique(selection):
                    pos = part.positions(instance)
                    idx = part.index
                    for start in range(0, len(idx), 40000):
                        # Source spans and instance numbers refer to the signed
                        # GLB, not to the temporary array of tested triangles.
                        def label(face, *, span=start, copy=int(instance), piece=part, name=rec["asset"]):
                            k = span + face
                            return [
                                "glb",
                                name,
                                piece.node["name"],
                                piece.order,
                                copy,
                                k,
                                piece.source(k, copy),
                            ]

                        self.inspect(
                            pos[idx[start : start + 40000]],
                            label,
                            two_sided=part.material.get("doubleSided", False),
                        )

        if any(edits.values()):
            raise ValueError("missed a signed root support model")

    def report(self, index):
        points = []
        for i, row in enumerate(self.rows):
            gap = self.dy[i]
            points.append(
                {
                    "id": row["id"],
                    "p": row["p"],
                    "basis": row["basis"],
                    "host": row["host"],
                    "deltaM": round(float(gap), 5) if np.isfinite(gap) else None,
                    "hits": int(self.candidates[i]),
                    "source": self.source[i],
                }
            )
        finite = np.isfinite(self.dy)
        return {
            "version": 1,
            "world": index["world"],
            "summary": {
                "count": len(points),
                "glb": sum(bool(q) and q[0] == "glb" for q in self.source),
                "wsp": sum(bool(q) and q[0] == "wsp" for q in self.source),
                "unresolved": int(np.count_nonzero(~finite)),
                "higher8cm": int(np.count_nonzero((self.dy > 0.08) & finite)),
                "lower8cm": int(np.count_nonzero(self.dy < -0.08)),
            },
            "points": points,
        }


def matched(scene, index, fixed):
    capture = read(scene / "capture.json")
    data = read(index)
    assets = read(fixed)
    layers = [(row["path"], row["sha256"]) for row in capture["layers"]]
    if (
        not data.get("world")
        or capture.get("authoringWorld") != data["world"]
        or any(data[k] != capture[k] or data[k] != assets[k] for k in ["geometry", "contact"])
        or data["layers"] != [list(q) for q in layers]
        or assets["layers"] != [q[0] for q in layers]
    ):
        raise ValueError("tree sources do not match the captured world")
    return data, assets


def review(scene, index, fixed, root=ENGINE):
    data, assets = matched(scene, index, fixed)
    roots = Roots(data)
    roots.pages(scene)
    roots.models(assets, root, read(scene/"capture.json")["layers"])
    return roots.report(data)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    for key in ("scene", "index", "fixed", "out"):
        parser.add_argument(key, type=Path)
    args = parser.parse_args()
    report = review(args.scene, args.index, args.fixed)
    write(args.out, report)
    print(report["summary"])
