"""Makes src/assets/head.onnx, the small model that says whether there is a head (src/model/headCheck.ts).

  python head-check.py <empty folder for about 3 GB of photos>

It learns from the photos of Open Images V5 (annotations by Google, CC BY 4.0), where people marked heads,
hands, arms, shoes and much else by hand: heads from all sides on the one hand, everything else the app could
take for one on the other. Nothing of the photos is in the file, only 130,000 numbers.

The one in the app also learned from 329 spots the app found on these photos, sorted by hand into heads and
others; they are not kept here. Without them it gets about as good. Takes a quarter of an hour.
Needs torch, numpy, pillow, onnx.
"""
import csv, os, random, subprocess, sys, time, urllib.request
from collections import defaultdict
from multiprocessing import Pool
import numpy as np, torch, torch.nn as nn, torch.nn.functional as F
from PIL import Image

HERE = os.path.dirname(os.path.abspath(__file__))
LISTS, PHOTOS = 'https://storage.googleapis.com/openimages/v5/', 'https://open-images-dataset.s3.amazonaws.com/test/'
PEOPLE = {'Person', 'Man', 'Woman', 'Boy', 'Girl', 'Human body'}
HEAD = {'Human head', 'Human face'}
LIMB = {'Human hand', 'Human arm', 'Human leg', 'Human foot', 'Footwear', 'Glove', 'Handbag', 'Backpack'}
PARTS = LIMB | {'Ice cream', 'Jacket', 'Coat', 'Hat', 'Human hair', 'Human ear', 'Human eye', 'Clothing', 'Scarf'}
SIDE, KEPT, SECONDS = 64, 72, 420


def choose(folder):
    """Which photos, and what is marked on them: (name, left, top, right, bottom, many at once, only drawn)."""
    for f in ('class-descriptions-boxable.csv', 'test-annotations-bbox.csv'):
        if not os.path.exists(os.path.join(folder, f)):
            urllib.request.urlretrieve(LISTS + f, os.path.join(folder, f))
    names = dict(csv.reader(open(os.path.join(folder, 'class-descriptions-boxable.csv'))))
    marks = defaultdict(list)
    for r in csv.DictReader(open(os.path.join(folder, 'test-annotations-bbox.csv'))):
        marks[r['ImageID']].append((names.get(r['LabelName']), *(float(r[k]) for k in ('XMin', 'YMin', 'XMax', 'YMax')), r['IsGroupOf'] == '1', r['IsDepiction'] == '1'))
    kinds = ([], [], [])
    for i, b in marks.items():
        on = {x[0] for x in b}
        if 'Human head' in on: kinds[0].append(i)
        elif not on & (PEOPLE | HEAD): kinds[1 if on & PARTS else 2].append(i)
    random.seed(5)
    return {i: marks[i] for k, n in zip(kinds, (5000, 2500, 2000)) for i in random.sample(sorted(k), min(n, len(k)))}


def cut(im, x, y, r):
    """A square 1.25 times as big as the head, grey beside the photo, as the app cuts it out."""
    a = r * 1.25
    out = Image.new('RGB', (max(1, int(2 * a)),) * 2, (128, 128, 128))
    out.paste(im, (int(a - x), int(a - y)))
    return np.asarray(out.resize((KEPT, KEPT), Image.BOX if 2 * a > KEPT else Image.BILINEAR))


def crops(job):
    path, marks = job
    rnd, heads, others = random.Random(path), [], []
    try:
        im = Image.open(path).convert('RGB')
    except OSError:
        return heads, others
    W, H = im.size
    size = lambda b: max((b[3] - b[1]) * W, (b[4] - b[2]) * H)
    some = lambda l, n: rnd.sample(l, len(l))[:n]
    known = [(b[1] * W, b[2] * H, b[3] * W, b[4] * H) for b in marks if b[0] in HEAD]
    for b in some([b for b in marks if b[0] == 'Human head' and not b[5] and not b[6] and size(b) >= 20], 8):
        for _ in range(2):
            r = size(b) / 2 * rnd.uniform(.8, 1.4)
            heads.append(cut(im, (b[1] + b[3]) / 2 * W + rnd.uniform(-.3, .3) * r, (b[2] + b[4]) / 2 * H + rnd.uniform(-.3, .3) * r, r))
    spots, single = [], [b for b in marks if not b[5]]
    for b in some([b for b in single if b[0] in LIMB] * 2, 6):
        spots.append((rnd.uniform(b[1], b[3]) * W, rnd.uniform(b[2], b[4]) * H, size(b) / 2 * rnd.uniform(.35, 1.2)))
    for b in some([b for b in single if b[0] in PEOPLE] * 2, 4):
        spots.append((rnd.uniform(b[1], b[3]) * W, (b[2] + (b[4] - b[2]) * rnd.uniform(.45, 1)) * H, (b[3] - b[1]) * W * rnd.uniform(.12, .5)))
    if not known:
        for b in some(single * 3, 8):
            part = lambda lo, hi, a, z: lo + (hi - lo) * rnd.uniform(a, z)
            spots.append((part(b[1], b[3], .3, .7) * W, part(b[2], b[4], .2, .7) * H, size(b) / 2 * rnd.uniform(.25, 1.1)))
        spots += [(rnd.uniform(0, W), rnd.uniform(0, H), rnd.uniform(10, 200)) for _ in range(3)]
    for x, y, r in spots:
        if r >= 9 and not any(a - r / 2 < x < c + r / 2 and b - r / 2 < y < d + r / 2 for a, b, c, d in known):
            others.append(cut(im, x, y, r))
    return heads, others


class Step(nn.Module):
    def __init__(self, i, o, stride):
        super().__init__()
        self.does = nn.Sequential(nn.Conv2d(i, i, 3, stride, 1, groups=i, bias=False), nn.BatchNorm2d(i), nn.Conv2d(i, o, 1, bias=False), nn.BatchNorm2d(o), nn.ReLU(True))
        self.adds = i == o and stride == 1

    def forward(self, x):
        return x + self.does(x) if self.adds else self.does(x)


def network():
    steps = [(24, 48, 2), (48, 48, 1), (48, 96, 2), (96, 96, 1), (96, 96, 1), (96, 192, 2), (192, 192, 1), (192, 192, 1)]
    return nn.Sequential(nn.Conv2d(3, 24, 3, 2, 1, bias=False), nn.BatchNorm2d(24), nn.ReLU(True), *(Step(*s) for s in steps), nn.AdaptiveAvgPool2d(1), nn.Flatten(), nn.Dropout(.1), nn.Linear(192, 1))


def varied(x):
    """Turned, mirrored, lighter, darker, other colours, and blurred like a head far away."""
    n, even = len(x), lambda *s: torch.rand(n, *s)
    turn, size, flip = (even() - .5) * .5, 1 + (even() - .5) * .25, (even() < .5).float() * 2 - 1
    grid = torch.stack([torch.stack([turn.cos() * size * flip, -turn.sin() * size, (even() - .5) * .16], 1), torch.stack([turn.sin() * size * flip, turn.cos() * size, (even() - .5) * .16], 1)], 1)
    x = F.grid_sample(x, F.affine_grid(grid, (n, 3, SIDE, SIDE), align_corners=False), align_corners=False, padding_mode='border')
    for low, often in ((12, .12), (20, .15), (32, .15)):
        k = even() < often
        if k.any():
            x[k] = F.interpolate(F.interpolate(x[k], size=low, mode='area'), size=SIDE, mode='bilinear', align_corners=False)
    x = torch.where(even(1, 1, 1) < .5, x.clamp(0, 1) ** (1 / (even(1, 1, 1) * .9 + .3).clamp(.4)), x)
    x = x * (1 + (even(3, 1, 1) - .5) * .3) + (even(1, 1, 1) - .5) * .2
    x = torch.where(even(1, 1, 1) < .12, x.mean(1, keepdim=True).expand_as(x), x)
    return (x + torch.randn_like(x) * even(1, 1, 1) * .04).clamp(0, 1)


if __name__ == '__main__':
    folder = sys.argv[1]
    photos = choose(folder)
    path = lambda i: os.path.join(folder, i + '.jpg')
    subprocess.run(['xargs', '-P', '32', '-I{}', 'curl', '-sS', '-m', '60', '-o', os.path.join(folder, '{}.jpg'), PHOTOS + '{}.jpg'], input='\n'.join(i for i in photos if not os.path.exists(path(i))), text=True)
    with Pool() as pool:
        found = pool.map(crops, [(path(i), b) for i, b in photos.items()], chunksize=40)
    heads, others = [x for h, _ in found for x in h], [x for _, o in found for x in o]
    X = F.interpolate(torch.from_numpy(np.stack(heads + others)).permute(0, 3, 1, 2).float(), size=SIDE, mode='area').byte()
    Y = torch.cat([torch.ones(len(heads)), torch.zeros(len(others))])
    weight = torch.where(Y > 0, .5 / len(heads), .5 / len(others))
    torch.manual_seed(1)
    model = network()
    learn = torch.optim.AdamW(model.parameters(), 3e-3, weight_decay=1e-2)
    smooth, began, n = {k: v.clone() for k, v in model.state_dict().items()}, time.time(), 0
    while (part := (time.time() - began) / SECONDS) < 1:
        for g in learn.param_groups:
            g['lr'] = 4e-3 * min(1, n / 100 + .05) * (.5 + .5 * np.cos(np.pi * part))
        j = torch.multinomial(weight, 192, True)
        loss = F.binary_cross_entropy_with_logits(model(varied(X[j].float() / 255))[:, 0], Y[j] * .96 + .02)
        learn.zero_grad()
        loss.backward()
        learn.step()
        n += 1
        for k, v in model.state_dict().items():
            smooth[k] = v.clone() if v.dtype == torch.long else smooth[k] * .98 + v * .02
    model.load_state_dict(smooth)
    model.eval()
    torch.onnx.export(model, torch.zeros(1, 3, SIDE, SIDE), os.path.join(HERE, '../src/assets/head.onnx'), input_names=['x'], output_names=['y'], opset_version=17, dynamo=False)
