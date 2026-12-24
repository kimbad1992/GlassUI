#!/usr/bin/env python3
"""프로젝트에 필요한 파일만 복사하거나 외부 의존성이 없는 HTML 예시를 만든다."""
import argparse
import base64
from pathlib import Path
import re
import shutil
import sys

ASSETS = Path(__file__).resolve().parents[1] / "assets"
SOURCES = {
    "web": ASSETS / "web",
    "fonts": ASSETS / "demo" / "fonts",
    **{p: ASSETS / "native" / p for p in ("android", "apple", "glsl")},
}


def offline_demo():
    base = ASSETS / "demo"
    read = lambda path: path.read_text(encoding="utf-8")
    html = read(base / "index.html")
    for css_file in ("fonts/pretendard.css", "../web/xieca.css", "demo.css"):
        style = read(base / css_file)
        if css_file.startswith("fonts/"):
            def embed(match):
                data = (base / "fonts" / match[1]).read_bytes()
                return "url(data:font/woff2;base64," + base64.b64encode(data).decode("ascii") + ")"

            style = re.sub(r"url\(([\w.-]+\.woff2)\)", embed, style)
            style = "/*\n" + read(base / "fonts/OFL.txt") + "\n*/\n" + style
        html = html.replace(f'<link rel="stylesheet" href="{css_file}">', "<style>\n" + style + "\n</style>")
    def embed_photo(match):
        photo = (base / "wallpapers" / match[1]).read_bytes()
        return 'src="data:image/webp;base64,' + base64.b64encode(photo).decode("ascii") + '"'

    html = re.sub(r'src="wallpapers/([\w.-]+\.webp)"', embed_photo, html)
    scripts = []
    for js_file in ("../web/xieca.js", "demo.js"):
        html = html.replace(f'<script defer src="{js_file}"></script>', "")
        scripts.append("<script>\n" + read(base / js_file).replace("</script", "<\\/script") + "\n</script>")
    return html.replace("</body>", "\n".join(scripts) + "\n</body>")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("platform", choices=["demo", *SOURCES])
    parser.add_argument("destination", type=Path, help="새 HTML 파일 또는 비어 있는 대상 디렉터리")
    args = parser.parse_args()
    dest = args.destination.expanduser().absolute()
    if dest.is_symlink() or dest.resolve().is_relative_to(ASSETS.parent):
        parser.error("스킬 원본 밖의 새 경로를 지정하세요. 심볼릭 링크는 대상이 될 수 없습니다.")
    if args.platform == "demo":
        if dest.suffix.lower() != ".html":
            parser.error("예시는 .html 파일 경로를 지정하세요.")
        body = offline_demo()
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
    except OSError as exc:
        print(f"복사하지 못했습니다. {exc}", file=sys.stderr)
        sys.exit(1)
