"""头往后收了多少，头发跟着平移多少：只改文件头，不用把每一款重新算一遍。
结果和 pophair.py 重出的一样（那边最后一步 grow 也是整体平移）。已经在位的不动。

用法（在 web/ 下）：python scripts/game/headback.py"""
import glob, gzip, json, struct

at = lambda f: json.loads((b := gzip.decompress(open(f, 'rb').read()))[8:8 + struct.unpack('<I', b[4:8])[0]])
want = next(x['at'] for x in at('public/game/pop/athlete.bin')['bones'] if x['name'] == 'Head')
for f in sorted(glob.glob('public/game/pop/hair/*.bin')):
    b = gzip.decompress(open(f, 'rb').read()); n = struct.unpack('<I', b[4:8])[0]; h = json.loads(b[8:8 + n]); d = [w - o for w, o in zip(want, h['bones'][0]['at'])]
    if max(map(abs, d)) < 2e-5: continue
    go = lambda p: [round(x + y, 5) for x, y in zip(p, d)]
    h['lo'] = [x + y for x, y in zip(h['lo'], d)]
    for x in h['bones']: x['at'] = go(x['at'])
    for x in h['links']: x['end'] = go(x['end'])
    j = json.dumps(h, separators=(',', ':')).encode(); j += b' ' * (-len(j) % 4); open(f, 'wb').write(gzip.compress(b[:4] + struct.pack('<I', len(j)) + j + b[8 + n:], 9, mtime=0)); print(f.split('/')[-1].split('\\')[-1], [round(x, 4) for x in d])
