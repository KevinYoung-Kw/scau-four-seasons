# SPDX-License-Identifier: MIT
"""Keep published gzip headers reproducible across Python 3.12 and 3.13."""
# 3.12 forwards zlib's OS byte with mtime=0, 3.13 writes 255. Authoring
# records sign the compressed file, so a changed tag would also invalidate
# model links, contact pages, and every manifest that embeds their hashes.
HS48_OS = 19  # Frozen header of the original Huashan batch.


def pinned(blob, os_byte=255):
    if blob[:8] != b"\x1f\x8b\x08\x00\x00\x00\x00\x00":
        raise ValueError("expected plain gzip without name, flags, or timestamp")
    return blob if blob[9] == os_byte else blob[:9] + bytes([os_byte]) + blob[10:]
