"""Compare resized/WebP hero variants without altering any tracked image."""
from pathlib import Path
from tempfile import TemporaryDirectory
import json
from PIL import Image, ImageChops, ImageStat
from math import log10
source = Path("src/assets/hero-airport.jpg")
with Image.open(source) as original, TemporaryDirectory() as tmp:
    original = original.convert("RGB")
    print("HERO_ORIGINAL " + json.dumps({"bytes":source.stat().st_size,"width":original.width,"height":original.height}))
    for width in sorted({min(original.width, w) for w in [640, 960, 1280, 1920]}, reverse=True):
        height = round(original.height * width / original.width)
        reference = original.resize((width,height), Image.Resampling.LANCZOS)
        for quality in [72,80,85]:
            path=Path(tmp)/f"hero-{width}-{quality}.webp"
            reference.save(path,format="WEBP",quality=quality,method=6)
            with Image.open(path) as out:
                error=ImageStat.Stat(ImageChops.difference(reference,out.convert("RGB"))).rms
                mse=sum(x*x for x in error)/3
            print("HERO_CANDIDATE "+json.dumps({"width":width,"height":height,"quality":quality,"bytes":path.stat().st_size,"psnrDb":round(10*log10(255**2/mse),2) if mse else None}))
