# Contact sheet: python3 tools/opening-qa/sheet.py <dir> <out.png> name1 name2 ... (3 per row)
import sys
from PIL import Image
d, out, *names = sys.argv[1:]
ims = [Image.open(f'{d}/{n}.png').crop((0, 47, 1280, 586)).resize((640, 270)) for n in names]
rows = (len(ims) + 2) // 3
W = Image.new('RGB', (640 * 3, 270 * rows))
for i, im in enumerate(ims): W.paste(im, ((i % 3) * 640, (i // 3) * 270))
W.save(out)
