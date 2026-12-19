# SPDX-License-Identifier: GPL-3.0-only
"""跨平台中文字体探测与加载工具。

按以下优先级定位字体：
1. 调用方显式传入的 override 路径；
2. 环境变量 ``ZHANGUAN_FONT_{STYLE}`` 或通用 ``ZHANGUAN_FONT``；
3. Windows / macOS / Linux 常见中文字体路径（按 sans / serif / kai 风格）；
4. 其他风格的可用中文字体兜底。
"""

import os
from pathlib import Path

CANDIDATES = {
    "sans": (
        # Windows
        "C:/Windows/Fonts/NotoSansSC-VF.ttf",
        "C:/Windows/Fonts/NotoSansCJKsc-Regular.otf",
        "C:/Windows/Fonts/msyh.ttc",
        "C:/Windows/Fonts/msyhbd.ttc",
        "C:/Windows/Fonts/simhei.ttf",
        # macOS
        "/System/Library/Fonts/PingFang.ttc",
        "/System/Library/Fonts/STHeiti Medium.ttc",
        "/System/Library/Fonts/STHeiti Light.ttc",
        "/Library/Fonts/NotoSansSC-Regular.otf",
        # Linux
        "/usr/share/fonts/opentype/noto/NotoSansCJK-Regular.ttc",
        "/usr/share/fonts/opentype/noto/NotoSansCJK-Medium.ttc",
        "/usr/share/fonts/truetype/noto/NotoSansCJK-Regular.ttc",
        "/usr/share/fonts/noto-cjk/NotoSansCJK-Regular.ttc",
        "/usr/share/fonts/truetype/wqy/wqy-zenhei.ttc",
        "/usr/share/fonts/truetype/wqy/wqy-microhei.ttc",
    ),
    "serif": (
        # Windows
        "C:/Windows/Fonts/NotoSerifSC-VF.ttf",
        "C:/Windows/Fonts/STZHONGS.TTF",
        "C:/Windows/Fonts/simsun.ttc",
        # macOS
        "/System/Library/Fonts/Supplemental/Songti.ttc",
        "/System/Library/Fonts/STSong.ttf",
        "/Library/Fonts/NotoSerifSC-Regular.otf",
        # Linux
        "/usr/share/fonts/opentype/noto/NotoSerifCJK-Regular.ttc",
        "/usr/share/fonts/truetype/noto/NotoSerifCJK-Regular.ttc",
        "/usr/share/fonts/noto-cjk/NotoSerifCJK-Regular.ttc",
        "/usr/share/fonts/truetype/arphic/uming.ttc",
    ),
    "kai": (
        # Windows
        "C:/Windows/Fonts/simkai.ttf",
        "C:/Windows/Fonts/STKAITI.TTF",
        "C:/Windows/Fonts/NotoSerifSC-VF.ttf",
        # macOS
        "/System/Library/Fonts/Supplemental/Kaiti.ttc",
        "/System/Library/Fonts/STKaiti.ttf",
        "/System/Library/Fonts/Supplemental/Songti.ttc",
        # Linux
        "/usr/share/fonts/truetype/arphic/ukai.ttc",
        "/usr/share/fonts/opentype/noto/NotoSerifCJK-Regular.ttc",
        "/usr/share/fonts/noto-cjk/NotoSerifCJK-Regular.ttc",
    ),
}


def find_font(style="sans", override=None):
    """返回首个存在的字体文件路径；均未找到时返回 None。"""
    if override:
        path = Path(override).expanduser()
        if path.is_file():
            return path

    style_key = style.lower()
    for env_name in (f"ZHANGUAN_FONT_{style_key.upper()}", "ZHANGUAN_FONT"):
        val = os.environ.get(env_name)
        if val:
            path = Path(val).expanduser()
            if path.is_file():
                return path

    seen = set()
    order = (style_key, *(k for k in ("sans", "serif", "kai") if k != style_key))
    for key in order:
        for candidate in CANDIDATES.get(key, ()):
            if candidate in seen:
                continue
            seen.add(candidate)
            path = Path(candidate)
            if path.is_file():
                return path
    return None


def load_pil_font(style="sans", size=32, weight=None, override=None, fallback_default=False):
    """用 Pillow 加载中文字体，支持可变字体字重调节。"""
    from PIL import ImageFont

    path = find_font(style=style, override=override)
    if path is None:
        if fallback_default:
            return ImageFont.load_default()
        raise FileNotFoundError(
            f"未找到可用的 {style} 中文字体；请设置环境变量 ZHANGUAN_FONT（或 ZHANGUAN_FONT_{style.upper()}）"
            " 或传入字体文件路径。"
        )
    face = ImageFont.truetype(str(path), size)
    if weight is not None:
        try:
            axes = face.get_variation_axes()
            if axes:
                face.set_variation_by_axes([weight])
        except Exception:
            pass
    return face


if __name__ == "__main__":
    for style_name in ("sans", "serif", "kai"):
        found = find_font(style_name)
        print(f"{style_name:5s}: {found if found else '未找到'}")
