# SPDX-License-Identifier: GPL-3.0-only
"""泰山 · 紫荆桥东引道沿街精修模块（X=556..784 m）。

提供确定性程序化建模与装配入口 `install_geometry(parent=None)`，
兼容 `integration79/taishan79.py` 的隔离导入约定。
"""
from __future__ import annotations

__all__ = ["install_geometry"]


def install_geometry(parent=None):
    """在指定父集合下安装紫荆桥东引道全套沿街精修几何体。"""
    from .build import install_geometry as _install_geometry

    return _install_geometry(parent)
