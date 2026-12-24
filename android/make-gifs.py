"""Draws the pixel-art butterfly: its animations, launcher icon and status icon.

Needs Pillow and the Unifont Japanese bitmap font:
    python3 android/make-gifs.py
"""
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont

APP = Path(__file__).parent / "app"
FONT = ImageFont.truetype("/usr/share/fonts/opentype/unifont/unifont_jp.otf", 16)
SIZE = 48
# Yellow-green only, with a dark outline of the same hue.
INK, DEEP, LIME, LIGHT, PALE = "#2b4a0c", "#5f9a16", "#9fdc2f", "#c9f36b", "#eefcc4"
CREAM, GREY, WHITE = "#fffdf0", "#c9d1c0", "#ffffff"

# The left wings, row by row; the right side mirrors them.
# K outline, D deep, L yellow-green, H light, P spot.
WING = """
..KKKK......
.KDDDDKK....
KDLLLLDDK...
KDLPPLLLDKK.
KDLPPHHLLLDK
KDLLHHHHLLDK
.KDLLHHHLLDK
.KDLLLLLLLDK
..KDDLLLLDDK
...KKDDDDKK.
..KDDLLLLDK.
.KDLLHHHLLDK
.KDLPHHHLLDK
.KDLLHHLLDK.
..KDLLLLDK..
...KDDDDK...
....KKKK....
""".split()
PIXEL = {"K": INK, "D": DEEP, "L": LIME, "H": LIGHT, "P": PALE}


def butterfly(d, top, spread, happy=False):
    """A 28 wide, 20 tall butterfly; `spread` below 1 folds the wings."""
    mid = SIZE // 2
    width = round(len(WING[0]) * spread)
    for y, row in enumerate(WING):
        for x in range(width):
            c = row[int(x / spread)]
            if c != ".":
                for px in (mid - 1 - width + x, mid + width - x):
                    d.point((px, top + 3 + y), PIXEL[c])
    # Antennae, head with a face, body.
    for side in (-1, 1):
        at = lambda dx: mid + dx if side > 0 else mid - 1 - dx
        for dx, dy in ((2, 3), (3, 2), (4, 1)):
            d.point((at(dx), top + dy), INK)
        d.rectangle([min(at(4), at(5)), top, max(at(4), at(5)), top + 1], LIME)
    d.rectangle([mid - 4, top + 4, mid + 3, top + 10], INK)
    d.rectangle([mid - 3, top + 5, mid + 2, top + 9], CREAM)
    for x in (mid - 2, mid + 1):
        if happy:
            d.point([(x - 1, top + 7), (x, top + 6), (x + 1, top + 7)], INK)
        else:
            d.line([x, top + 6, x, top + 7], INK)
    d.line([mid - 1, top + 9, mid, top + 9], DEEP)
    d.rectangle([mid - 2, top + 11, mid + 1, top + 18], INK)
    d.line([mid - 1, top + 12, mid - 1, top + 17], DEEP)
    d.line([mid, top + 12, mid, top + 17], DEEP)


def sign(d, text, top):
    """A placard held up by both arms."""
    d.rectangle([4, top, 43, top + 19], INK)
    d.rectangle([5, top + 1, 42, top + 18], CREAM)
    width = d.textlength(text, FONT)
    at = ((SIZE - width) // 2, top + 2)
    d.text(at, text, INK, FONT)
    d.text((at[0] + 1, at[1]), text, INK, FONT)


def arms(d, hand_y, shoulder_y):
    for hand, shoulder in ((8, 21), (39, 26)):
        d.line([shoulder, shoulder_y, hand, shoulder_y - 4, hand, hand_y], INK, 2)
        d.rectangle([hand - 1, hand_y - 1, hand + 2, hand_y + 1], DEEP)


def frame(scene, i):
    image = Image.new("RGBA", (SIZE, SIZE))
    d = ImageDraw.Draw(image)
    d.fontmode = "1"
    spread = (1, 0.85, 0.65, 0.85)[i % 4]
    bob = (0, 1, 1, 0)[i % 4]
    if scene == "idle":
        butterfly(d, 22 + bob, spread)
    elif scene == "work":
        butterfly(d, 17 + bob, spread)
        # Desk, the back of a laptop, and the typing hands.
        d.rectangle([4, 41, 43, 44], INK)
        d.line([5, 42, 42, 42], DEEP)
        d.rectangle([15, 30, 32, 40], INK)
        d.rectangle([16, 31, 31, 40], GREY)
        d.rectangle([22, 34, 25, 37], LIME)
        for n, (x, end) in enumerate(((10, 14), (37, 33))):
            y = 37 + (i + n) % 2 * 2
            d.line([22 + n * 3, 29, x, 32, end, y], INK, 2)
        # Code floating up from the screen.
        for n, x in enumerate((3, 40, 21)):
            y = 14 - (i * 3 + n * 5) % 14
            d.line([x, y, x + 4, y], (DEEP, LIME, INK)[n])
            d.line([x + 1, y + 2, x + 6, y + 2], (LIME, INK, DEEP)[n])
    else:
        done = scene == "done"
        jump = (0, -1, -2, -1)[i % 4] if done else bob
        butterfly(d, 26 + jump, spread, done)
        top = 2 + jump
        arms(d, top + 20, 38 + jump)
        sign(d, "完成!" if done else "開始!", top)
        if done:
            for n in range(14):
                x, y = (n * 29 + 2) % 47, (n * 13 + i * 6) % 47
                if image.getpixel((x, y))[3] == 0:
                    d.rectangle([x, y, x + 1, y + 1], (LIME, DEEP, LIGHT)[n % 3])
    return image


def save_gif(scene, path):
    # One palette for every frame, with its first entry transparent.
    colors = [INK, DEEP, LIME, LIGHT, PALE, CREAM, GREY, WHITE]
    palette = [0, 0, 0] + [int(c[k:k + 2], 16) for c in colors for k in (1, 3, 5)]
    lookup = {tuple(palette[n * 3:n * 3 + 3]): n for n in range(1, len(colors) + 1)}
    frames = []
    for i in range(4 if scene != "done" else 8):
        rgba = frame(scene, i)
        indexed = Image.new("P", rgba.size)
        indexed.putpalette(palette)
        indexed.putdata([lookup[p[:3]] if p[3] else 0 for p in rgba.getdata()])
        frames.append(indexed.resize((SIZE * 4,) * 2, Image.NEAREST))
    frames[0].save(path, save_all=True, append_images=frames[1:], duration=160,
                   loop=0, transparency=0, disposal=2, optimize=False)


def status_icon():
    """The notification icon, which Android tints: the butterfly's silhouette."""
    image = Image.new("RGBA", (SIZE, SIZE))
    butterfly(ImageDraw.Draw(image), 14, 1)
    box = image.getbbox()
    side = box[2] - box[0]
    squares = "".join(
        f"M{x - box[0]},{y - box[1] + (side - box[3] + box[1]) // 2}h1v1h-1z"
        for y in range(box[1], box[3]) for x in range(box[0], box[2])
        if image.getpixel((x, y))[3])
    (APP / "res/drawable/ic_bug.xml").write_text(f'''<?xml version="1.0" encoding="utf-8"?>
<vector xmlns:android="http://schemas.android.com/apk/res/android"
    android:width="24dp" android:height="24dp"
    android:viewportWidth="{side}" android:viewportHeight="{side}">
    <path android:fillColor="#FFFFFF" android:pathData="{squares}" />
</vector>
''')


for name in ("idle", "start", "work", "done"):
    save_gif(name, APP / f"assets/gif/{name}.gif")
# An adaptive icon shows only the middle of its 432px layer.
layer = Image.new("RGBA", (432, 432))
big = frame("start", 0).resize((SIZE * 5,) * 2, Image.NEAREST)
layer.paste(big, ((432 - big.width) // 2,) * 2)
layer.save(APP / "res/drawable-nodpi/ic_launcher_front.png")
status_icon()
