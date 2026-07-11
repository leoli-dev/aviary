"""Fetch the v2ProPlus pretrained set from HF lj1995/GPT-SoVITS."""
from pathlib import Path

from huggingface_hub import snapshot_download

DEST = Path(__file__).resolve().parent / "vendor/GPT-SoVITS/GPT_SoVITS/pretrained_models"

snapshot_download(
    "lj1995/GPT-SoVITS",
    local_dir=DEST,
    allow_patterns=[
        "chinese-roberta-wwm-ext-large/*",
        "chinese-hubert-base/*",
        "s1v3.ckpt",
        "v2Pro/s2Gv2ProPlus.pth",
        "sv/*",
    ],
)
print("pretrained models ready:", DEST)
