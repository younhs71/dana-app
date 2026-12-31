#!/usr/bin/env python3
"""앱 아이콘 만들기(CI 가이드 B1 5장): 엠블럼(02_Yeonami_Emblem.png)을 고치지 않고 크림 바탕(#FFF6E8) 가운데에.

- 적응형 아이콘(안드로이드 8+): 앞(엠블럼, 투명) + 뒤(크림 색). 폰이 원·둥근 네모로 잘라도
  엠블럼이 안전 영역(108dp 중 가운데 66dp) 안에 들게 긴 변을 캔버스의 58%로 맞춘다.
- 옛 아이콘(ic_launcher·ic_launcher_round): 크림 바탕 + 엠블럼(긴 변 78%), 둥근 것은 원으로 자름.
- 아이폰: 크림 바탕 1024(긴 변 78%, 모서리는 폰이 자름) + 여는 화면 가운데 그림(긴 변 128pt).
- 그림은 늘이기·기울이기·자르기·색 바꾸기 없이 비율 그대로 줄이기만 한다.
사용: python3 scripts/make_app_icon.py <엠블럼.png>
"""

import sys
from pathlib import Path

from PIL import Image, ImageDraw

CREAM = (0xFF, 0xF6, 0xE8, 255)
RES = Path(__file__).resolve().parents[1] / "apps/mobile/android/app/src/main/res"
IOS = Path(__file__).resolve().parents[1] / "apps/mobile/ios/App/App/Assets.xcassets"
DENSITY = {"mdpi": 1, "hdpi": 1.5, "xhdpi": 2, "xxhdpi": 3, "xxxhdpi": 4}


def fit(emblem: Image.Image, box: int) -> Image.Image:
    w, h = emblem.size
    k = box / max(w, h)
    return emblem.resize((max(1, round(w * k)), max(1, round(h * k))), Image.LANCZOS)


def centered(canvas: Image.Image, art: Image.Image) -> Image.Image:
    canvas.alpha_composite(art, ((canvas.width - art.width) // 2, (canvas.height - art.height) // 2))
    return canvas


def main() -> None:
    emblem = Image.open(sys.argv[1]).convert("RGBA")
    emblem = emblem.crop(emblem.getbbox())  # 투명 테두리만 걷어 냄(그림은 그대로)
    for name, d in DENSITY.items():
        out = RES / f"mipmap-{name}"
        fg = round(108 * d)
        centered(Image.new("RGBA", (fg, fg), (0, 0, 0, 0)), fit(emblem, round(fg * 0.58))).save(
            out / "ic_launcher_foreground.png"
        )
        size = round(48 * d)
        square = centered(Image.new("RGBA", (size, size), CREAM), fit(emblem, round(size * 0.78)))
        square.save(out / "ic_launcher.png")
        mask = Image.new("L", (size, size), 0)
        ImageDraw.Draw(mask).ellipse((0, 0, size - 1, size - 1), fill=255)
        round_icon = Image.new("RGBA", (size, size), (0, 0, 0, 0))
        round_icon.paste(centered(Image.new("RGBA", (size, size), CREAM), fit(emblem, round(size * 0.7))), mask=mask)
        round_icon.save(out / "ic_launcher_round.png")
    (RES / "values/ic_launcher_background.xml").write_text(
        '<?xml version="1.0" encoding="utf-8"?>\n<resources>\n'
        '    <color name="ic_launcher_background">#FFF6E8</color>\n</resources>\n'
    )
    icon = centered(Image.new("RGBA", (1024, 1024), CREAM), fit(emblem, round(1024 * 0.78)))
    icon.convert("RGB").save(IOS / "AppIcon.appiconset/icon.png")  # 애플은 투명 칸이 있는 아이콘을 받지 않는다
    fit(emblem, 128 * 3).save(IOS / "Splash.imageset/splash.png")
    print("done")


if __name__ == "__main__":
    main()
