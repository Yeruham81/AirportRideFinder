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

    # Generate two candidate assets from the same public source, without a
    # repository write. Mobile crop preserves the existing right anchor.
    import base64
    import hashlib
    for name, reference in [
        ("hero-airport-desktop.webp", original),
        ("hero-airport-mobile.webp", original.crop((original.width-1280, 0, original.width, original.height))),
    ]:
        target = Path(tmp) / name
        reference.save(target, format="WEBP", quality=85, method=6)
        data = target.read_bytes()
        encoded = base64.b64encode(data).decode("ascii")
        print("HERO_EXPORT_META " + json.dumps({"name":name,"bytes":len(data),"width":reference.width,"height":reference.height,"sha256":hashlib.sha256(data).hexdigest(),"chunks":(len(encoded)+1999)//2000}))
        for i in range(0, len(encoded), 2000):
            print("HERO_EXPORT_CHUNK " + name + " " + str(i//2000) + " " + encoded[i:i+2000])
