"""Makes what the app needs to find photos by what is in them (src/model/photoLook.ts):

  src/assets/look.onnx         the picture side of ViTamin-S (MIT, github.com/Beckschen/ViTamin), weights as one byte each
  src/assets/look-words.bin    one vector per word of photo-words.txt, float32: [mean and spread of its likeness on
                               ordinary photos, 384 numbers], then "inside", "outside", then the middle of all photos
  src/model/photoWords.json    the words with their synonyms and wider words

  python photo-words.py <folder with some thousand ordinary photos, e.g. COCO val2017>

Needs torch, open_clip_torch, onnx, onnxruntime, pillow. Counts up LOOK_VERSION when words or model change.
"""
import glob, json, os, sys, tempfile
from concurrent.futures import ThreadPoolExecutor
import numpy as np, onnx, open_clip, torch
from onnx import helper, numpy_helper
from onnxruntime.quantization.shape_inference import quant_pre_process
from PIL import Image

HERE = os.path.dirname(os.path.abspath(__file__))
SRC = os.path.join(HERE, '..', 'src')
MEAN, STD = np.array([0.48145466, 0.4578275, 0.40821073]), np.array([0.26862954, 0.26130258, 0.27577711])
SAID = ['a photo of {}.', '{}', 'a snapshot of {}, taken with a phone.', 'a picture that shows {}.', 'there is {} in this photo.']
INSIDE = 'an indoor photo; inside a room; inside a building'
OUTSIDE = 'an outdoor photo; outside in the open air; a street or landscape outside'

model, _, _ = open_clip.create_model_and_transforms('ViTamin-S', pretrained='datacomp1b')
model.eval()
tokens = open_clip.get_tokenizer('ViTamin-S')
unit = lambda t: torch.nn.functional.normalize(t, dim=-1)


def said(phrases):
    with torch.no_grad():
        return unit(unit(model.encode_text(tokens([s.format(p.strip()) for p in phrases.split(';') for s in SAID]))).mean(0)).numpy()


def picture(path):
    im = Image.open(path).convert('RGB')
    k = 224 / min(im.size)
    im = im.resize((round(im.width * k), round(im.height * k)), Image.BICUBIC)
    x, y = (im.width - 224) // 2, (im.height - 224) // 2
    return ((np.asarray(im.crop((x, y, x + 224, y + 224))) / 255 - MEAN) / STD).transpose(2, 0, 1).astype('f')


def pictures(files):
    out = []
    with torch.no_grad(), ThreadPoolExecutor(4) as pool:
        for i in range(0, len(files), 32):
            out.append(unit(model.encode_image(torch.from_numpy(np.stack(list(pool.map(picture, files[i:i + 32])))))).numpy())
    return np.concatenate(out)


class Look(torch.nn.Module):
    def forward(self, x):
        return unit(model.visual(x))


def bytes_only(src, dst):
    """Every big matrix as bytes with a scale per row, turned back into numbers when the app loads it."""
    m = onnx.load(src)
    users = {}
    for n in m.graph.node:
        for name in n.input:
            users.setdefault(name, n)
    first, stored = [], []
    for t in m.graph.initializer:
        a = numpy_helper.to_array(t)
        if a.dtype != np.float32 or a.size < 2048 or a.ndim < 2:
            stored.append(t)
            continue
        axis = a.ndim - 1 if users[t.name].op_type == 'MatMul' else 0
        scale = np.abs(a).max(axis=tuple(i for i in range(a.ndim) if i != axis)) / 127
        scale[scale == 0] = 1
        shape = [1] * a.ndim
        shape[axis] = -1
        stored += [numpy_helper.from_array(np.clip(np.round(a / scale.reshape(shape)), -127, 127).astype(np.int8), t.name + '_q'), numpy_helper.from_array(scale.astype(np.float32), t.name + '_s')]
        first.append(helper.make_node('DequantizeLinear', [t.name + '_q', t.name + '_s'], [t.name], axis=axis))
    nodes = list(m.graph.node)
    del m.graph.initializer[:], m.graph.node[:]
    m.graph.initializer.extend(stored)
    m.graph.node.extend(first + nodes)
    onnx.save(m, dst)


if __name__ == '__main__':
    lines = [l.rstrip('\n').split('|') for l in open(os.path.join(HERE, 'photo-words.txt'), encoding='utf8') if l.strip() and l[0] != '#']
    split = lambda s: [x for x in s.split(',') if x]
    words = np.stack([said(l[2]) for l in lines])
    seen = pictures(sorted(glob.glob(os.path.join(sys.argv[1], '*.jpg')))[:1800])
    like = seen @ words.T
    rows = np.concatenate([like.mean(0)[:, None], like.std(0)[:, None], words], axis=1)
    np.concatenate([rows.ravel(), said(INSIDE), said(OUTSIDE), seen.mean(0)]).astype('<f4').tofile(os.path.join(SRC, 'assets/look-words.bin'))
    json.dump([[l[0], split(l[1]), split(l[3])] for l in lines], open(os.path.join(SRC, 'model/photoWords.json'), 'w', encoding='utf8'), ensure_ascii=False, separators=(',', ':'))
    for part in model.modules():
        if hasattr(part, 'fused_attn'):
            part.fused_attn = False
    with tempfile.TemporaryDirectory() as tmp:
        raw, plain = os.path.join(tmp, 'raw.onnx'), os.path.join(tmp, 'plain.onnx')
        torch.onnx.export(Look(), torch.zeros(1, 3, 224, 224), raw, input_names=['x'], output_names=['y'], opset_version=17, dynamo=False)
        quant_pre_process(raw, plain, skip_symbolic_shape=True)
        bytes_only(plain, os.path.join(SRC, 'assets/look.onnx'))
