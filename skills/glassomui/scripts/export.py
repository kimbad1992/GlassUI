#!/usr/bin/env python3
"""프로젝트에 필요한 파일만 복사하거나 외부 의존성이 없는 HTML 예시를 만든다."""
import argparse
import base64
import hashlib
import json
from pathlib import Path
import re
import shutil
import sys

ASSETS = Path(__file__).resolve().parents[1] / "assets"
SOURCES = {
    "web": ASSETS / "web",
    "fonts": ASSETS / "demo" / "fonts",
    "templates": Path(__file__).resolve().parents[1] / "templates",
    **{p: ASSETS / "native" / p for p in ("android", "apple", "glsl")},
}


SCENES = [
    ("mountain", "Moraine Lake", "BANFF", "Farwestern",
     "https://commons.wikimedia.org/wiki/File%3AMoraine_Lake_Panorama.jpg",
     "75400e86ae81a2d95cde10328b29d2cfdc0ff3684c27a3b2ab8db4d26260ee0a"),
    ("city", "Manhattan Bridge", "NEW YORK", "Luca Bravo",
     "https://commons.wikimedia.org/wiki/File%3AManhattan_Bridge_sunset._%28Unsplash%29.jpg",
     "212a7099b8a88d81cfb9f6b7878f3fd69e2f8f660cbc5aabdea0006edf038cfe"),
    ("forest", "Redwoods", "CALIFORNIA", "Shawn Miller · Library of Congress",
     "https://commons.wikimedia.org/wiki/File%3AGrove_of_redwood_trees_in_Redwood_National_and_State_Parks%2C_June_24%2C_2024.jpg",
     "64029e80f31655f57abd2613dae268ce93a261872b377714ed3bf80f71afb573"),
]


def gallery_script(script, photos):
    if not photos:
        def image(match):
            payload = (ASSETS / "demo" / "wallpapers" / match[1]).read_bytes()
            return "data:image/webp;base64," + base64.b64encode(payload).decode("ascii")
        return re.sub(r"\.\./demo/wallpapers/([\w.-]+\.webp)", image, script)
    scenes = []
    for key, title, place, by, url, sha in SCENES:
        payload = (photos / (key + ".jpg")).read_bytes()
        if not payload.startswith(b"\xff\xd8"):
            raise ValueError(f"{key}.jpg 파일이 JPEG가 아닙니다.")
        entry = {"src": "data:image/jpeg;base64," + base64.b64encode(payload).decode("ascii")}
        if hashlib.sha256(payload).hexdigest() == sha:
            entry.update(title=title, place=place, by=by, url=url)
        else:
            # 외부에서 받은 파일에 예시 사진 작가의 이름을 붙이지 않는다.
            entry.update(title=key.title(), place="LOCAL", bundled=True)
        scenes.append(entry)
    start = script.index("const scenes = [")
    end = script.index("];", start) + 2
    return script[:start] + "const scenes = " + json.dumps(scenes) + ";" + script[end:]


def offline_fonts():
    fonts = ASSETS / "demo" / "fonts"

    def embed(match):
        data = (fonts / match[1]).read_bytes()
        return "url(data:font/woff2;base64," + base64.b64encode(data).decode("ascii") + ")"

    css = (fonts / "pretendard.css").read_text(encoding="utf-8")
    license_text = (fonts / "OFL.txt").read_text(encoding="utf-8")
    return "/*\n" + license_text + "\n*/\n" + re.sub(r"url\(([\w.-]+\.woff2)\)", embed, css)


def offline_prism():
    """Package the interactive optical study without frame capture or remote scripts."""
    base = ASSETS / "prism"

    def source(name):
        return (base / name).read_text(encoding="utf-8").strip()

    def photo(name):
        data = (ASSETS / "demo" / "wallpapers" / (name + ".webp")).read_bytes()
        return "data:image/webp;base64," + base64.b64encode(data).decode("ascii")

    parts = {
        "SCENES": json.dumps([photo(name) for name in ("skyline", "alpine", "forest")]),
        "COMMON": source("common.frag"),
        "PLATES": source("plates.frag"),
        "FINISH": source("finish.frag").replace("@@GLYPH@@", source("icon.frag")),
        "GLASS_CPU": source("canvas.js"),
        "EVENTS": source("events.js"),
    }
    token = re.compile(r"@@([A-Z_]+)@@")
    parts["GLASS_GPU"] = token.sub(lambda m: parts[m[1]], source("gpu.js"))
    script = token.sub(lambda m: parts[m[1]], source("main.js"))
    style = offline_fonts() + "\n" + source("look.css")
    contents = ("<style>\n" + style + "\n</style>\n" + source("ui.html.in")
                + "\n<script>\n" + script.replace("</script", "<\\/script") + "\n</script>\n")
    return source("window.html.in").replace("@@CONTENTS@@", contents)


def offline_demo(kind="demo", photos=None):
    base = ASSETS / kind
    prefix = "../demo/" if kind in ("gallery", "catalog") else ""
    read = lambda path: path.read_text(encoding="utf-8")
    html = read(base / "index.html")
    for css_file in (
        prefix + "fonts/pretendard.css",
        "../web/glassomui-tokens.css",
        "../web/glassomui.css",
        "../web/glassomui-kit.css",
        "../web/glassomui-dew.css",
        "../web/glassomui-all.css",
        kind + ".css",
    ):
        link = f'<link rel="stylesheet" href="{css_file}">'
        if link not in html:
            continue
        style = offline_fonts() if css_file.endswith("pretendard.css") else read(base / css_file)
        html = html.replace(link, "<style>\n" + style + "\n</style>")

    wallpapers = ASSETS / "demo" / "wallpapers"

    def embed_photo(match):
        photo = (wallpapers / match[1]).read_bytes()
        return 'src="data:image/webp;base64,' + base64.b64encode(photo).decode("ascii") + '"'

    html = re.sub(r'src="(?:\.\./demo/)?wallpapers/([\w.-]+\.webp)"', embed_photo, html)
    if "<!-- @@ICONS@@ -->" in html:
        html = html.replace("<!-- @@ICONS@@ -->", read(ASSETS / "web" / "glassomui-icons.svg"))
    scripts = []
    for js_file in ("../web/glassomui.js", kind + ".js"):
        html = html.replace(f'<script defer src="{js_file}"></script>', "")
        js = read(base / js_file)
        if js_file == "gallery.js":
            js = gallery_script(js, photos)
        elif js_file == "catalog.js":
            js = gallery_script(js, None)
        scripts.append("<script>\n" + js.replace("</script", "<\\/script") + "\n</script>")
    return html.replace("</body>", "\n".join(scripts) + "\n</body>")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("platform", choices=["demo", "gallery", "prism", "catalog", *SOURCES])
    parser.add_argument("destination", type=Path, help="새 HTML 파일 또는 비어 있는 대상 디렉터리")
    parser.add_argument("--photos", type=Path, help="gallery에 넣을 mountain.jpg, city.jpg, forest.jpg가 있는 디렉터리")
    args = parser.parse_args()
    if args.photos and args.platform != "gallery":
        parser.error("--photos는 gallery에만 쓸 수 있습니다.")
    dest = args.destination.expanduser().absolute()
    if dest.is_symlink() or dest.resolve().is_relative_to(ASSETS.parent):
        parser.error("스킬 원본 밖의 새 경로를 지정하세요. 심볼릭 링크는 대상이 될 수 없습니다.")
    if args.platform in ("demo", "gallery", "prism", "catalog"):
        if dest.suffix.lower() != ".html":
            parser.error("예시는 .html 파일 경로를 지정하세요.")
        body = offline_prism() if args.platform == "prism" else offline_demo(args.platform, args.photos)
        dest.parent.mkdir(parents=True, exist_ok=True)
        with dest.open("x", encoding="utf-8") as stream:
            stream.write(body)
    else:
        if dest.exists() and (not dest.is_dir() or any(dest.iterdir())):
            parser.error("이미 사용 중인 경로입니다. 새 디렉터리를 지정하세요.")
        src = SOURCES[args.platform]
        files = sorted(p for p in src.rglob("*") if p.is_file() and not p.name.startswith("."))
        if not files:
            parser.error("소스 파일을 찾을 수 없습니다. 패키지를 확인하세요.")
        for p in files:
            target = dest / p.relative_to(src)
            target.parent.mkdir(parents=True, exist_ok=True)
            with p.open("rb") as source, target.open("xb") as sink:
                shutil.copyfileobj(source, sink)
    print(dest)


if __name__ == "__main__":
    try:
        main()
    except (OSError, ValueError) as exc:
        print(f"복사하지 못했습니다. {exc}", file=sys.stderr)
        sys.exit(1)
