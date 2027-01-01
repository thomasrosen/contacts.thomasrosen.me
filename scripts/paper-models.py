"""Makes the two models that find a sheet of paper on a photo and smooth it out (src/model/paperLook.ts):

  src/assets/paper-corners.onnx   DocAligner LCNet100 (Apache 2.0, github.com/DocsaidLab/DocAligner): a heat map for each corner
  src/assets/paper-bends.onnx     UVDoc (MIT, github.com/tanguymagne/UVDoc; weights Apache 2.0 by PaddleOCR): where 45 x 31 spots
                                  of the flat sheet are on the photo

  python paper-models.py

Loads both from Hugging Face and keeps their weights as one byte each. Needs numpy, onnx, onnxruntime.
"""
import os, tempfile, urllib.request
import numpy as np, onnx
from onnx import helper, numpy_helper
from onnxruntime.quantization.shape_inference import quant_pre_process

ASSETS = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'src', 'assets')
HUB = 'https://huggingface.co/'
CORNERS = ['kittypdf/DocAligner-ONNX/resolve/main/docaligner-lcnet100.onnx']
BENDS = ['fredcallagan/uvdoc-grid-onnx/resolve/main/UVDoc_grid.onnx', 'fredcallagan/uvdoc-grid-onnx/resolve/main/UVDoc_grid.onnx.data']


def bytes_only(src, dst):
    """Every big matrix as bytes with a scale per row, turned back into numbers when the app loads it."""
    m = onnx.load(src)
    first, stored = [], []
    for t in m.graph.initializer:
        a = numpy_helper.to_array(t)
        if a.dtype != np.float32 or a.size < 2048 or a.ndim < 2:
            stored.append(t)
            continue
        scale = np.abs(a).max(axis=tuple(range(1, a.ndim))) / 127
        scale[scale == 0] = 1
        small = np.clip(np.round(a / scale.reshape([-1] + [1] * (a.ndim - 1))), -127, 127).astype(np.int8)
        stored += [numpy_helper.from_array(small, t.name + '_q'), numpy_helper.from_array(scale.astype(np.float32), t.name + '_s')]
        first.append(helper.make_node('DequantizeLinear', [t.name + '_q', t.name + '_s'], [t.name], axis=0))
    nodes = list(m.graph.node)
    del m.graph.initializer[:], m.graph.node[:]
    m.graph.initializer.extend(stored)
    m.graph.node.extend(first + nodes)
    onnx.save(m, dst)


if __name__ == '__main__':
    for files, name in [(CORNERS, 'paper-corners.onnx'), (BENDS, 'paper-bends.onnx')]:
        with tempfile.TemporaryDirectory() as tmp:
            for f in files:
                urllib.request.urlretrieve(HUB + f, os.path.join(tmp, f.split('/')[-1]))
            plain = os.path.join(tmp, 'plain.onnx')
            quant_pre_process(os.path.join(tmp, files[0].split('/')[-1]), plain, skip_symbolic_shape=True)
            bytes_only(plain, os.path.join(ASSETS, name))
