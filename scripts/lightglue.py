"""Packs the weights of LightGlue for SIFT (Apache 2.0) for src/scene3d/lightglue.ts.

    curl -LO https://github.com/cvg/LightGlue/releases/download/v0.1_arxiv/sift_lightglue.pth
    python scripts/lightglue.py sift_lightglue.pth src/assets/match.bin

Needs torch and numpy. One byte per weight, each row of a matrix with its own scale.
"""
import sys

import numpy as np
import torch

weights = torch.load(sys.argv[1], map_location="cpu", weights_only=True)
out = []


def get(name):
    return weights[name].float().numpy()


def floats(a):
    out.append(np.ascontiguousarray(a, np.float32).tobytes())


def matrix(w, b):
    """rows are the outputs"""
    scale = np.abs(w).max(1) / 127
    floats(scale)
    floats(b)
    out.append(np.round(w / scale[:, None]).astype(np.int8).tobytes())


floats(get("posenc.Wr.weight"))
matrix(get("input_proj.weight"), get("input_proj.bias"))
for i in range(9):
    # query, key and value of a number stand next to each other there, one after the other here
    order = np.concatenate([np.arange(256) * 3 + t for t in range(3)])
    s, c = f"transformers.{i}.self_attn.", f"transformers.{i}.cross_attn."
    for p, w, b, last in (
        (s, get(s + "Wqkv.weight")[order], get(s + "Wqkv.bias")[order], "out_proj."),
        (c, *(np.concatenate([get(c + "to_qk." + k), get(c + "to_v." + k)]) for k in ("weight", "bias")), "to_out."),
    ):
        matrix(w, b)
        # the last matrix of the attention goes into the first of what follows
        w1, b1, w0, b0 = get(p + "ffn.0.weight"), get(p + "ffn.0.bias"), get(p + last + "weight"), get(p + last + "bias")
        matrix(np.concatenate([w1[:, :256], w1[:, 256:] @ w0], 1), b1 + w1[:, 256:] @ b0)
        floats(get(p + "ffn.1.weight"))
        floats(get(p + "ffn.1.bias"))
        matrix(get(p + "ffn.3.weight"), get(p + "ffn.3.bias"))
end = "log_assignment.8."
nothing = np.full((3, 256), 1e-9, np.float32)
matrix(np.concatenate([get(end + "final_proj.weight") / 4, get(end + "matchability.weight"), nothing]), np.concatenate([get(end + "final_proj.bias") / 4, get(end + "matchability.bias"), np.zeros(3, np.float32)]))
open(sys.argv[2], "wb").write(b"".join(out))
