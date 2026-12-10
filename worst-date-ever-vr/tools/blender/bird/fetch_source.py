#!/usr/bin/env python3
"""Download the Soltorch American Robin free sample (itch.io free download flow)
into tools/blender/bird/source/. Run with `python3 -I`."""
import http.cookiejar, io, json, re, sys, urllib.parse, urllib.request, zipfile
from pathlib import Path

OUT = Path(__file__).resolve().parent / 'source'
BASE = 'https://soltorchgames.itch.io/animated-low-poly-bird-sample'
jar = http.cookiejar.CookieJar()
op = urllib.request.build_opener(urllib.request.HTTPCookieProcessor(jar))
op.addheaders = [('User-Agent', 'Mozilla/5.0 (X11; Linux x86_64) Chrome/156.0')]
page = op.open(BASE).read().decode()
token = re.search(r'name="csrf_token" value="([^"]+)"', page).group(1)
dl = json.loads(op.open(BASE + '/download_url', urllib.parse.urlencode({'csrf_token': token}).encode()).read())['url']
upload = re.search(r'data-upload_id="(\d+)"', op.open(dl).read().decode()).group(1)
req = urllib.request.Request(f'{BASE}/file/{upload}?source=view_game&as_props=1&after_download_lightbox=true',
                             urllib.parse.urlencode({'csrf_token': token}).encode(),
                             headers={'Referer': dl, 'X-Requested-With': 'XMLHttpRequest'})
url = json.loads(op.open(req).read())['url']
archive = zipfile.ZipFile(io.BytesIO(op.open(url).read()))
OUT.mkdir(exist_ok=True)
for name in archive.namelist():
    base = Path(name).name
    if base in {'American_Robin_Mesh.blend', 'American_Robin_Tex.png', 'README.txt', 'LICENSE.txt'}:
        (OUT / base).write_bytes(archive.read(name))
        print('wrote', OUT / base)
