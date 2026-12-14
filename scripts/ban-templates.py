"""Build masked portrait descriptors from the local StrongholdAssistant reference assets."""
from pathlib import Path
import hashlib,json,unicodedata
from PIL import Image
root=Path(__file__).resolve().parents[1]
source=root/'.local-refs/StrongholdAssistant/data/operator_avatars'
paths=sorted(source.rglob('*.png'))
if not paths: raise SystemExit("Missing operator_avatars")
out=root/'assets/runtime/ban-avatars.bin'
with out.open('wb') as f:
    for path in paths:
        name=unicodedata.normalize('NFC',path.relative_to(source).parts[0].removesuffix('.png')).encode()
        image=Image.open(path).convert('RGBA').resize((120,120))
        canvas=Image.new('RGB',(128,128),'white')
        canvas.paste(image,(4,4),image)
        thumb=canvas.resize((32,32))
        f.write(bytes([len(name)])+name)
        for y in range(2,31):
            for x in range(2,31):
                if (x>=22 and y<12) or (x<12 and y>=22): continue
                f.write(bytes(thumb.getpixel((x,y))))
manifest=root/'assets/manifest.json'
data=json.loads(manifest.read_text())
data['files'][out.name]=dict(sha256=hashlib.sha256(out.read_bytes()).hexdigest(),size=out.stat().st_size)
manifest.write_text(json.dumps(data,ensure_ascii=False,indent=2)+'\n')
