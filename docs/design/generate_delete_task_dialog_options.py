"""Render a design-study board for the Vythra delete-task confirmation dialog.

The board is a design proposal only; it is not a screenshot of the application.
Run with the bundled Python (Pillow is required).
"""

from __future__ import annotations

import os
from pathlib import Path

from PIL import Image, ImageDraw, ImageFilter, ImageFont


ROOT = Path(__file__).resolve().parent
OUT = Path(os.environ.get("DELETE_DIALOG_BOARD_OUT", ROOT / "delete-task-dialog-options.png"))

S = 2
W, H = 2000, 1420

FONT_REGULAR = r"C:\Windows\Fonts\msyh.ttc"
FONT_BOLD = r"C:\Windows\Fonts\msyhbd.ttc"

INK = "#11161F"
SECONDARY = "#61666B"
MUTED = "#8A929E"
LINE = "#E4E9F0"
AMBER = "#F59E0B"
RED = "#D92D20"


def sc(value: float) -> int:
    return int(round(value * S))


def font(size: float, bold: bool = False) -> ImageFont.FreeTypeFont:
    return ImageFont.truetype(FONT_BOLD if bold else FONT_REGULAR, sc(size))


def rounded(draw: ImageDraw.ImageDraw, box, radius, fill=None, outline=None, width=1):
    x, y, w, h = box
    draw.rounded_rectangle(
        (sc(x), sc(y), sc(x + w), sc(y + h)),
        radius=sc(radius),
        fill=fill,
        outline=outline,
        width=sc(width) if outline else 0,
    )


def text(draw: ImageDraw.ImageDraw, xy, value, size, fill, bold=False, anchor="lt"):
    draw.text((sc(xy[0]), sc(xy[1])), value, font=font(size, bold), fill=fill, anchor=anchor)


def wrap(draw: ImageDraw.ImageDraw, value: str, size: float, max_width: float, bold=False) -> list[str]:
    face = font(size, bold)
    lines: list[str] = []
    line = ""
    no_line_start = "，。；：、！？）】」”"
    for ch in value:
        proposed = line + ch
        if line and draw.textlength(proposed, font=face) > sc(max_width):
            if ch in no_line_start:
                line = proposed
                lines.append(line)
                line = ""
            else:
                lines.append(line)
                line = ch
        else:
            line = proposed
    if line:
        lines.append(line)
    return lines


def wrapped(draw, xy, value, size, max_width, line_height, fill, bold=False):
    x, y = xy
    for line in wrap(draw, value, size, max_width, bold):
        text(draw, (x, y), line, size, fill, bold)
        y += line_height
    return y


def gradient(w: int, h: int, top: tuple[int, int, int], bottom: tuple[int, int, int]) -> Image.Image:
    img = Image.new("RGBA", (w, h))
    draw = ImageDraw.Draw(img)
    for y in range(h):
        f = y / max(1, h - 1)
        color = tuple(round(top[i] * (1 - f) + bottom[i] * f) for i in range(3))
        draw.line((0, y, w, y), fill=color + (255,))
    return img


def draw_shadow(base: Image.Image, box, radius: float, blur: float = 26, dy: float = 14, alpha: int = 42):
    layer = Image.new("RGBA", base.size, (0, 0, 0, 0))
    d = ImageDraw.Draw(layer)
    x, y, w, h = box
    d.rounded_rectangle(
        (sc(x), sc(y), sc(x + w), sc(y + h)),
        radius=sc(radius),
        fill=(22, 32, 50, alpha),
    )
    layer = layer.filter(ImageFilter.GaussianBlur(sc(blur)))
    shifted = Image.new("RGBA", base.size, (0, 0, 0, 0))
    shifted.alpha_composite(layer, (0, sc(dy)))
    base.alpha_composite(shifted)


def draw_close(draw: ImageDraw.ImageDraw, x: float, y: float):
    color = "#68707C"
    length = 6
    width = 1.8
    draw.line(
        (sc(x - length), sc(y - length), sc(x + length), sc(y + length)),
        fill=color,
        width=sc(width),
    )
    draw.line(
        (sc(x + length), sc(y - length), sc(x - length), sc(y + length)),
        fill=color,
        width=sc(width),
    )


def draw_warning(draw: ImageDraw.ImageDraw, x: float, y: float, size: float = 18, color: str = AMBER):
    """Draw a compact outlined warning triangle with an exclamation mark."""
    pts = [
        (sc(x + size / 2), sc(y + 1)),
        (sc(x + size - 1), sc(y + size - 1.5)),
        (sc(x + 1), sc(y + size - 1.5)),
    ]
    draw.line(pts + [pts[0]], fill=color, width=sc(1.8), joint="curve")
    draw.line(
        (sc(x + size / 2), sc(y + 5.5), sc(x + size / 2), sc(y + 10.4)),
        fill=color,
        width=sc(1.9),
    )
    draw.ellipse(
        (sc(x + size / 2 - 1.15), sc(y + 12.4), sc(x + size / 2 + 1.15), sc(y + 14.7)),
        fill=color,
    )


def draw_button(
    draw: ImageDraw.ImageDraw,
    right: float,
    top: float,
    w: float,
    h: float,
    label: str,
    kind: str,
):
    left = right - w
    if kind == "outline":
        rounded(draw, (left, top, w, h), 12, fill=(255, 255, 255, 255), outline="#D3DBE6", width=1.2)
        label_color = INK
    elif kind == "primary":
        rounded(draw, (left, top, w, h), 12, fill="#11161F")
        label_color = "#FFFFFF"
    elif kind == "danger":
        rounded(draw, (left, top, w, h), 12, fill=RED)
        label_color = "#FFFFFF"
    elif kind == "disabled":
        rounded(draw, (left, top, w, h), 12, fill="#F0D8D5")
        label_color = "#FFFFFF"
    else:
        raise ValueError(kind)
    text(draw, (left + w / 2, top + h / 2 - 0.5), label, 14, label_color, bold=False, anchor="mm")


def modal_shell(base: Image.Image, x: float, y: float, w: float, h: float) -> tuple[Image.Image, ImageDraw.ImageDraw]:
    """Return a local dialog canvas with its drop shadow already drawn on the base."""
    draw_shadow(base, (x, y, w, h), 28, blur=30, dy=16, alpha=48)
    layer = Image.new("RGBA", (sc(w), sc(h)), (0, 0, 0, 0))
    d = ImageDraw.Draw(layer)
    d.rounded_rectangle((0, 0, sc(w) - 1, sc(h) - 1), radius=sc(28), fill=(255, 255, 255, 255))
    return layer, d


def composite_dialog(base: Image.Image, layer: Image.Image, x: float, y: float):
    base.alpha_composite(layer, (sc(x), sc(y)))


def header(d: ImageDraw.ImageDraw, w: float, title: str = "确认删除任务"):
    draw_warning(d, 24, 25, 18)
    text(d, (50, 22), title, 16, INK, bold=True)
    draw_close(d, w - 38, 34)


def dialog_a(base, cx, cy):
    w, h = 380, 190
    x, y = cx - w / 2, cy - h / 2
    layer, d = modal_shell(base, x, y, w, h)
    header(d, w)
    wrapped(d, (24, 56), "删除后无法恢复，此任务及其全部消息将永久移除。", 14, 332, 22, SECONDARY)
    draw_button(d, w - 24, h - 24 - 36, 84, 36, "删除任务", "primary")
    draw_button(d, w - 24 - 84 - 8, h - 24 - 36, 56, 36, "取消", "outline")
    composite_dialog(base, layer, x, y)


def dialog_b(base, cx, cy):
    w, h = 420, 260
    x, y = cx - w / 2, cy - h / 2
    layer, d = modal_shell(base, x, y, w, h)
    header(d, w)
    text(d, (24, 56), "此操作无法撤销，请确认删除以下任务。", 14, SECONDARY)
    rounded(d, (24, 92, 372, 84), 16, fill="#F7F8FA", outline="#E7EBF1", width=1)
    text(d, (41, 106), "即将删除", 12, MUTED)
    text(d, (372 + 24 - 16, 106), "不可恢复", 12, "#C0352B", anchor="rt")
    text(d, (41, 125), "测试占位无需执行", 15, INK, bold=True)
    text(d, (41, 151), "该任务的全部消息记录将一并删除", 13, SECONDARY)
    draw_button(d, w - 24, h - 24 - 36, 84, 36, "删除任务", "danger")
    draw_button(d, w - 24 - 84 - 8, h - 24 - 36, 56, 36, "取消", "outline")
    composite_dialog(base, layer, x, y)


def draw_checkbox(d: ImageDraw.ImageDraw, x: float, y: float, checked: bool):
    rounded(d, (x, y, 17, 17), 5, fill="#11161F" if checked else "#FFFFFF", outline="#11161F" if checked else "#AEB7C4", width=1.3)
    if checked:
        d.line(
            (sc(x + 4.2), sc(y + 8.6), sc(x + 7.3), sc(y + 11.6), sc(x + 12.8), sc(y + 5.4)),
            fill="#FFFFFF",
            width=sc(1.8),
            joint="curve",
        )


def dialog_c(base, cx, cy):
    w, h = 440, 266
    x, y = cx - w / 2, cy - h / 2
    layer, d = modal_shell(base, x, y, w, h)
    header(d, w)
    text(d, (24, 56), "将永久删除「测试占位无需执行」及其全部消息记录。", 14, SECONDARY)
    rounded(d, (24, 92, 392, 42), 14, fill="#FFF8EB", outline="#F8E3BF", width=1)
    draw_warning(d, 39, 104, 16, "#B7791F")
    text(d, (63, 104), "此操作不可撤销，删除后无法恢复。", 13, "#845511")
    draw_checkbox(d, 24, 151, True)
    text(d, (49, 149), "我已知晓，删除后无法恢复", 14, INK)
    draw_button(d, w - 24, h - 24 - 36, 84, 36, "永久删除", "danger")
    draw_button(d, w - 24 - 84 - 8, h - 24 - 36, 56, 36, "取消", "outline")
    composite_dialog(base, layer, x, y)


OPTIONS = [
    {
        "key": "A",
        "name": "DSH 原味",
        "tagline": "最克制 · 最接近 DSH 原生结构",
        "draw": dialog_a,
        "accent": "#EAF2FF",
        "accent_ink": "#2F5ED6",
        "bullets": [
            "去圆形红底图标、去分隔线；18px 琥珀色警告图标内联标题",
            "380px 宽 / 28px 圆角 / 24px 内边距，沿用 DSH Modal",
            "取消是描边按钮，确认是中性主按钮；整个弹窗不出现红色",
            "取舍：最安静、最像 DSH，但永久删除的警示最轻",
        ],
        "fit": "希望界面最克制、最像 DSH",
        "position": "参考基线",
        "position_bg": "#EEF2F8",
        "position_ink": "#4E5D71",
    },
    {
        "key": "B",
        "name": "克制警示",
        "tagline": "推荐 · DSH 骨架 + 更明确的后果层级",
        "draw": dialog_b,
        "accent": "#EAF8F1",
        "accent_ink": "#18794E",
        "bullets": [
            "保持 DSH 的骨架，只补一个轻量的目标摘要块",
            "点名将删除「测试占位无需执行」与全部消息记录",
            "红色只留给最终确认与不可恢复提示，避免到处都红",
            "取舍：更清楚，建议作为普通单条删除的默认方案",
        ],
        "fit": "普通单条任务删除",
        "position": "首推",
        "position_bg": "#E6F6ED",
        "position_ink": "#18794E",
    },
    {
        "key": "C",
        "name": "DSH 风险确认",
        "tagline": "最稳妥 · 二次确认，适合高风险操作",
        "draw": dialog_c,
        "accent": "#FFF1E6",
        "accent_ink": "#9A5A06",
        "bullets": [
            "沿用 DSH RiskConfirmation：标题警示 + 显式勾选",
            "勾选「我已知晓」后才启用「永久删除」按钮",
            "440px 宽以容纳后果说明，保留关闭与取消退路",
            "取舍：最稳，但每次删除多一步，适合批量或重要任务",
        ],
        "fit": "批量删除 / 重要任务",
        "position": "高风险时",
        "position_bg": "#FFF2E4",
        "position_ink": "#9A5A06",
    },
]


def make_stage(w: float, h: float) -> Image.Image:
    ww, hh = sc(w), sc(h)
    mask = Image.new("L", (ww, hh), 0)
    ImageDraw.Draw(mask).rounded_rectangle((0, 0, ww - 1, hh - 1), radius=sc(24), fill=255)

    stage = gradient(ww, hh, (245, 248, 253), (231, 237, 247))
    blobs = Image.new("RGBA", (ww, hh), (0, 0, 0, 0))
    bd = ImageDraw.Draw(blobs)
    bd.ellipse((sc(338), sc(-95), sc(700), sc(260)), fill=(147, 181, 255, 118))
    bd.ellipse((sc(-120), sc(330), sc(260), sc(690)), fill=(255, 199, 143, 95))
    bd.ellipse((sc(410), sc(365), sc(690), sc(650)), fill=(170, 224, 203, 75))
    blobs = blobs.filter(ImageFilter.GaussianBlur(sc(48)))
    stage.alpha_composite(blobs)

    # A little blurred app chrome: enough context to read the dialog as an overlay.
    ui = Image.new("RGBA", (ww, hh), (0, 0, 0, 0))
    ud = ImageDraw.Draw(ui)
    ud.rectangle((0, 0, sc(96), hh), fill=(255, 255, 255, 80))
    for i in range(6):
        ud.rounded_rectangle(
            (sc(17), sc(35 + i * 37), sc(77), sc(44 + i * 37)),
            radius=sc(4),
            fill=(93, 107, 130, 46),
        )
    for i, width in enumerate((260, 165, 300, 185)):
        ud.rounded_rectangle(
            (sc(128), sc(58 + i * 66), sc(128 + width), sc(68 + i * 66)),
            radius=sc(5),
            fill=(103, 117, 141, 36),
        )
    ud.rounded_rectangle((sc(355), sc(342), sc(512), sc(386)), radius=sc(18), fill=(88, 128, 224, 56))
    ui = ui.filter(ImageFilter.GaussianBlur(sc(8)))
    stage.alpha_composite(ui)

    # DSH-like 24% page mask.
    shade = Image.new("RGBA", (ww, hh), (12, 16, 24, 61))
    shade.putalpha(Image.composite(shade.getchannel("A"), Image.new("L", (ww, hh), 0), mask))
    stage.alpha_composite(shade)

    stage.putalpha(mask)
    return stage


def main():
    base = gradient(sc(W), sc(H), (246, 248, 252), (235, 239, 246))
    glow = Image.new("RGBA", base.size, (0, 0, 0, 0))
    gd = ImageDraw.Draw(glow)
    gd.ellipse((sc(1380), sc(-250), sc(2100), sc(470)), fill=(167, 193, 255, 55))
    gd.ellipse((sc(-350), sc(900), sc(350), sc(1600)), fill=(255, 210, 165, 54))
    glow = glow.filter(ImageFilter.GaussianBlur(sc(140)))
    base.alpha_composite(glow)
    d = ImageDraw.Draw(base)

    text(d, (92, 48), "VYTHRA  /  删除任务确认", 15, "#6B7687", bold=True)
    text(d, (92, 78), "删除任务弹窗，对标 DSH 的 3 个方向", 46, INK, bold=True)
    text(
        d,
        (94, 149),
        "借 DSH 的结构、间距与层级，做三种取舍：警示要多重，确认要多稳。",
        20,
        "#5A6677",
    )
    rounded(d, (1400, 56, 508, 40), 20, fill=(255, 255, 255, 185), outline="#DDE4EE", width=1)
    d.ellipse((sc(1420), sc(70), sc(1429), sc(79)), fill="#22A06B")
    text(
        d,
        (1439, 67),
        "参考 DSH 0.3.0-rc.4 · Modal / Button / RiskConfirmation",
        14,
        "#526071",
    )

    panel_y = 214
    panel_w = 590
    panel_h = 1056
    gap = 24
    panel_xs = [91, 705, 1319]

    for i, option in enumerate(OPTIONS):
        px = panel_xs[i]
        draw_shadow(base, (px, panel_y, panel_w, panel_h), 30, blur=28, dy=12, alpha=22)
        rounded(d, (px, panel_y, panel_w, panel_h), 30, fill="#FFFFFF", outline="#E5E9F0", width=1)

        rounded(d, (px + 30, panel_y + 28, 46, 46), 23, fill=option["accent"])
        text(
            d,
            (px + 53, panel_y + 50),
            option["key"],
            21,
            option["accent_ink"],
            bold=True,
            anchor="mm",
        )
        text(d, (px + 90, panel_y + 27), option["name"], 28, INK, bold=True)
        text(d, (px + 90, panel_y + 68), option["tagline"], 16, "#697588")

        stage_x, stage_y, stage_w, stage_h = px + 24, panel_y + 116, 542, 510
        stage = make_stage(stage_w, stage_h)
        base.alpha_composite(stage, (sc(stage_x), sc(stage_y)))
        rounded(d, (stage_x, stage_y, stage_w, stage_h), 24, outline="#DCE3ED", width=1)

        option["draw"](base, stage_x + stage_w / 2, stage_y + stage_h / 2)
        d = ImageDraw.Draw(base)

        yy = stage_y + stage_h + 27
        text(d, (px + 34, yy), "设计要点", 14, "#8490A1", bold=True)
        yy += 30
        for bullet in option["bullets"]:
            d.ellipse(
                (sc(px + 36), sc(yy + 8), sc(px + 43), sc(yy + 15)),
                fill=option["accent_ink"],
            )
            yy = wrapped(
                d,
                (px + 54, yy),
                bullet,
                16.5,
                500,
                26,
                "#344052",
            ) + 5

        # The summary strip anchors at the same place in each column.
        strip_y = panel_y + panel_h - 96
        rounded(d, (px + 30, strip_y, 530, 66), 18, fill="#F6F8FB")
        text(d, (px + 48, strip_y + 13), "适合", 12, "#8A94A3")
        text(d, (px + 48, strip_y + 32), option["fit"], 16, INK, bold=True)
        pw = 92
        rounded(
            d,
            (px + 542 - 16 - pw, strip_y + 16, pw, 34),
            17,
            fill=option["position_bg"],
        )
        text(
            d,
            (px + 542 - 16 - pw / 2, strip_y + 33),
            option["position"],
            14,
            option["position_ink"],
            bold=True,
            anchor="mm",
        )

    # Footer recommendation
    rounded(d, (91, 1296, 1818, 76), 24, fill="#172234")
    rounded(d, (112, 1314, 94, 40), 20, fill="#F3C86B")
    text(d, (159, 1334), "建议", 15, "#2B2108", bold=True, anchor="mm")
    text(
        d,
        (224, 1317),
        "普通单条删除选 B；批量或重要任务选 C；想严格保持 DSH 原生观感选 A。",
        19,
        "#F7FAFF",
        bold=True,
    )
    text(d, (224, 1346), "设计提案，未改动界面代码。落地时请接入现有主题 token、深色模式与键盘/读屏行为。", 13, "#AAB7C9")

    out = base.convert("RGB").resize((W, H), Image.Resampling.LANCZOS)
    out.save(OUT, optimize=True)
    print(OUT)


if __name__ == "__main__":
    main()
