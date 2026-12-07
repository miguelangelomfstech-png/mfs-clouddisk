"""Gera os ícones PNG e ICO do MFS CloudDisk no estilo Fluent do Windows 11."""
import os
from PIL import Image, ImageDraw

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
ASSETS = os.path.join(ROOT, "assets")
os.makedirs(ASSETS, exist_ok=True)


def render_icon(size: int = 512) -> Image.Image:
    # Desenha em alta resolução e reduz com LANCZOS para antialiasing suave
    s = 512
    img = Image.new("RGBA", (s, s), (0, 0, 0, 0))
    draw = ImageDraw.Draw(img)

    # Fundo arredondado em azul Fluent (#0067c0 topo -> #0f548c base)
    margin = 24
    radius = 96
    mask = Image.new("L", (s, s), 0)
    md = ImageDraw.Draw(mask)
    md.rounded_rectangle((margin, margin, s - margin, s - margin), radius=radius, fill=255)

    grad = Image.new("RGBA", (s, s), (0, 0, 0, 0))
    gd = ImageDraw.Draw(grad)
    top = (0, 103, 192)
    bot = (15, 84, 140)
    for y in range(margin, s - margin):
        t = (y - margin) / max(1, (s - 2 * margin - 1))
        r = int(top[0] + (bot[0] - top[0]) * t)
        g = int(top[1] + (bot[1] - top[1]) * t)
        b = int(top[2] + (bot[2] - top[2]) * t)
        gd.line([(margin, y), (s - margin, y)], fill=(r, g, b, 255))

    img.paste(grad, (0, 0), mask)

    # Nuvem geométrica central branca
    white = (255, 255, 255, 255)
    soft_blue = (214, 234, 252, 255)
    accent_blue = (0, 103, 192, 255)

    # Base da nuvem
    draw.rounded_rectangle((128, 224, 384, 314), radius=45, fill=white)
    # Domos da nuvem
    draw.ellipse((146, 152, 266, 272), fill=white)
    draw.ellipse((214, 118, 346, 250), fill=white)
    draw.ellipse((288, 174, 380, 266), fill=white)

    # Bandeja de disco abaixo da nuvem (estilo drive Windows)
    draw.rounded_rectangle((116, 332, 396, 392), radius=18, fill=soft_blue)
    # LED de atividade do drive no canto direito da bandeja
    draw.ellipse((346, 352, 366, 372), fill=accent_blue)
    # Barra discreta esquerda da bandeja
    draw.rounded_rectangle((142, 356, 232, 368), radius=6, fill=accent_blue)

    if size != s:
        return img.resize((size, size), Image.Resampling.LANCZOS)
    return img


def main():
    icon_256 = render_icon(256)
    png_path = os.path.join(ASSETS, "icon.png")
    ico_path = os.path.join(ASSETS, "icon.ico")
    icon_256.save(png_path, format="PNG")
    icon_256.save(
        ico_path,
        format="ICO",
        sizes=[(16, 16), (24, 24), (32, 32), (48, 48), (64, 64), (128, 128), (256, 256)],
    )
    print(f"PNG: {png_path} ({os.path.getsize(png_path)} bytes)")
    print(f"ICO: {ico_path} ({os.path.getsize(ico_path)} bytes)")


if __name__ == "__main__":
    main()
