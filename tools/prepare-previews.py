"""Generate the smaller images the page loads; originals are never touched.

Run after adding or replacing artwork: python tools/prepare-previews.py (needs Pillow).
"""
from pathlib import Path
from PIL import Image

assets = Path(__file__).resolve().parent.parent / "Assets"
output = assets / "Preview"
output.mkdir(parents=True, exist_ok=True)

# folder, output prefix, [(width, filename suffix)]
JOBS = [("Poster", "", [(640, ""), (1280, "-1280")]), ("Other", "other", [(960, "")])]
for folder, prefix, sizes in JOBS:
    for source in sorted((assets / folder).glob("*.webp")):
        for width, suffix in sizes:
            with Image.open(source) as image:
                image.thumbnail((width, width * 2), Image.Resampling.LANCZOS)
                target = output / f"{prefix}{source.stem}{suffix}.webp"
                image.save(target, "WEBP", quality=84, method=6)
                print(target.name, image.size, target.stat().st_size // 1024, "KB")
