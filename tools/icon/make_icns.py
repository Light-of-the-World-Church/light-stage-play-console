"""PNG картинки → .icns (иконата на macOS) без sips и без Xcode.

Употреба: python3 make_icns.py изход.icns 1024.png 512.png 256.png 128.png 64.png 32.png
Всяка картинка влиза като PNG в съответния запис на icns (ic10, ic09 …).
"""
import struct
import sys

# размер → тип на записа в .icns (PNG вътре)
TYPES = {1024: [b"ic10"], 512: [b"ic09", b"ic14"], 256: [b"ic08", b"ic13"], 128: [b"ic07"], 64: [b"ic12"], 32: [b"ic11"]}


def png_size(data):
    assert data[:8] == b"\x89PNG\r\n\x1a\n", "не е PNG"
    return struct.unpack(">II", data[16:24])


def main(out, pngs):
    entries = b""
    for p in pngs:
        with open(p, "rb") as f:
            data = f.read()
        w, h = png_size(data)
        assert w == h and w in TYPES, "%s: %dx%d" % (p, w, h)
        for t in TYPES[w]:
            entries += t + struct.pack(">I", len(data) + 8) + data
    with open(out, "wb") as f:
        f.write(b"icns" + struct.pack(">I", len(entries) + 8) + entries)


if __name__ == "__main__":
    main(sys.argv[1], sys.argv[2:])
