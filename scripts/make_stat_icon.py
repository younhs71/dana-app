"""알림 상단 바 아이콘(ic_stat_dana) 만들기.

여남이 엠블럼(design/icon/02_Yeonami_Emblem.png)의 보이는 부분을 흰색 실루엣으로 채우고,
안쪽 진한 윤곽선(눈·입·팔·하트 경계)을 파내어 벡터 drawable 하나로 만든다.
쓰는 법: python3 scripts/make_stat_icon.py  (필요: pillow numpy scipy opencv-python potracer)
"""

import sys
from pathlib import Path

import cv2
import numpy as np
import potrace
from PIL import Image
from scipy import ndimage as nd

ROOT = Path(__file__).resolve().parents[1]
SRC = ROOT / "design/icon/02_Yeonami_Emblem.png"
OUT = ROOT / "apps/mobile/android/app/src/main/res/drawable/ic_stat_dana.xml"
N = 480  # 따라 그리기 해상도


def disk(r: int) -> np.ndarray:
    return cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (2 * r + 1, 2 * r + 1))


def mask() -> np.ndarray:
    a = np.array(Image.open(SRC).convert("RGBA")).astype(int)
    vis = a[..., 3] > 128
    sil = nd.binary_fill_holes(vis)
    dark = vis & (a[..., :3].sum(-1) < 300)
    inner = cv2.erode(sil.astype("uint8"), disk(40)) > 0
    carve = cv2.dilate((dark & inner).astype("uint8"), disk(18)) > 0
    m = sil & ~carve
    h, w = m.shape
    s = max(h, w)
    pad = int(s * 0.04)
    sq = np.zeros((s + 2 * pad, s + 2 * pad), bool)
    y0, x0 = (s - h) // 2 + pad, (s - w) // 2 + pad
    sq[y0 : y0 + h, x0 : x0 + w] = m
    img = Image.fromarray((sq * 255).astype("uint8")).resize((N, N), Image.LANCZOS)
    return np.array(img) > 127


def path_data(m: np.ndarray) -> str:
    # potracer는 False 쪽을 따라 그리므로 뒤집어서 넘긴다
    plist = potrace.Bitmap(~m).trace(turdsize=6, alphamax=1.0, opticurve=True, opttolerance=0.3)
    sc = 24.0 / N

    def f(p) -> str:
        return f"{p.x * sc:.2f},{p.y * sc:.2f}"

    d = []
    for c in plist:
        d.append("M" + f(c.start_point))
        for s in c.segments:
            if s.is_corner:
                d.append("L" + f(s.c) + "L" + f(s.end_point))
            else:
                d.append("C" + f(s.c1) + " " + f(s.c2) + " " + f(s.end_point))
        d.append("Z")
    return "".join(d)


def main() -> None:
    d = path_data(mask())
    OUT.write_text(
        '<?xml version="1.0" encoding="utf-8"?>\n'
        "<!-- 알림 상단 바 아이콘: 여남이 엠블럼 윤곽(흰색 실루엣). scripts/make_stat_icon.py로 만듦 -->\n"
        '<vector xmlns:android="http://schemas.android.com/apk/res/android"\n'
        '    android:width="24dp"\n    android:height="24dp"\n'
        '    android:viewportWidth="24"\n    android:viewportHeight="24">\n'
        "    <path\n"
        '        android:fillColor="#FFFFFFFF"\n'
        '        android:fillType="evenOdd"\n'
        f'        android:pathData="{d}" />\n'
        "</vector>\n",
        encoding="utf-8",
    )
    print(OUT, len(d), file=sys.stderr)


if __name__ == "__main__":
    main()
