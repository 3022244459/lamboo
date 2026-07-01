from pathlib import Path

from PIL import Image, ImageDraw


ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "public" / "assets" / "brand"
OUT.mkdir(parents=True, exist_ok=True)


def make_logo(path: Path) -> None:
    img = Image.new("RGBA", (256, 256), (0, 0, 0, 0))
    draw = ImageDraw.Draw(img)

    # A compact orbit/loop mark: four capability nodes around one CEO brain core.
    rings = [
        ((42, 42, 214, 214), "#1d4ed8", 18),
        ((66, 66, 190, 190), "#14b8a6", 14),
    ]
    for box, color, width in rings:
        draw.arc(box, start=22, end=320, fill=color, width=width)

    nodes = [
        (124, 36, "#60a5fa"),
        (202, 126, "#2dd4bf"),
        (128, 220, "#818cf8"),
        (44, 132, "#06b6d4"),
    ]
    for x, y, color in nodes:
        draw.ellipse((x - 18, y - 18, x + 18, y + 18), fill=color)
        draw.ellipse((x - 10, y - 10, x + 10, y + 10), fill=(255, 255, 255, 235))

    draw.rounded_rectangle((91, 91, 165, 165), radius=22, fill="#0f172a")
    draw.rounded_rectangle((108, 108, 148, 148), radius=13, fill="#ffffff")
    draw.ellipse((119, 119, 137, 137), fill="#2563eb")
    img.save(path)


if __name__ == "__main__":
    make_logo(OUT / "orbit-logo.png")
    print(OUT / "orbit-logo.png")
