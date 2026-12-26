# SPDX-License-Identifier: MIT
"""Room protocol v2. Keep in sync with engine/scripts/rooms/rules.ts."""
from __future__ import annotations

import hashlib
import json
import math
import re
import struct


def _json(value):
    return json.dumps(value, ensure_ascii=False, separators=(",", ":"), allow_nan=False)


def _encode(value):
    # The JS compiler stores all finite numbers as doubles. JSON serializers
    # differ on integers and exponent form, so encode only numeric leaves.
    if type(value) in (int, float):
        if not math.isfinite(value):
            raise ValueError("联机包中有无效数值")
        return "#" + struct.pack(">d", value or 0).hex()
    if isinstance(value, list):
        return "[" + ",".join(map(_encode, value)) + "]"
    if isinstance(value, dict):
        names = sorted(value, key=lambda s: s.encode("utf-16-be"))
        return "{" + ",".join(_json(k) + ":" + _encode(value[k]) for k in names) + "}"
    return _json(value)


def _digest(value):
    return hashlib.sha256(value.encode("utf-8")).hexdigest()


def pack_keys(sources):
    rows = sorted([[p["id"], str(p["schema"]) + ".0.0", _digest(_encode(p))]
                   for p in sources.values()])
    if len(rows) > 32 or len({k for k, _, _ in rows}) != len(rows):
        raise ValueError("联机包数量超限或 ID 重复")
    if len(rows) > 8:
        return [["@set", str(len(rows)), _digest(_json(rows))]]
    return rows


def checked(rows):
    """Check only the field that stage.py may copy from the previous release."""
    if not isinstance(rows, list) or len(rows) > 8:
        raise ValueError("联机清单格式有误")
    last = ""
    for entry in rows:
        if not isinstance(entry, list) or len(entry) != 3 or not all(isinstance(x, str) for x in entry):
            raise ValueError("联机包标识有误")
        key, version, digest = entry
        if not re.fullmatch("[a-f0-9]{64}", digest):
            raise ValueError("联机包摘要有误")
        if key == "@set" and len(rows) == 1 and re.fullmatch("9|[12][0-9]|3[0-2]", version):
            return rows
        if (key <= last or len(key) > 100 or not re.fullmatch(r"[a-z][a-zA-Z0-9_-]*(?:\.[a-zA-Z0-9_-]+)*", key)
                or {"__proto__", "constructor", "prototype"}.intersection(key.split("."))
                or not re.fullmatch(r"(?:0|[1-9][0-9]{0,5})(?:\.(?:0|[1-9][0-9]{0,5})){2}", version)):
            raise ValueError("联机包版本或顺序有误")
        last = key
    return rows
