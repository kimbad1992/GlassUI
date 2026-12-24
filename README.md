# GlassUI

유리판을 끌면 뒤에 있는 빌딩의 수직선이 휘고, 빛을 옮기면 가장자리의 색도 함께 이동합니다. **Xieca Glass**의 웹 렌더러, 앱용 셰이더, 디자인 규칙과 검사 도구를 담은 Codex 스킬입니다.

[단일 HTML 내려받기](https://github.com/kimbad1992/GlassUI/releases/latest/download/GlassUI.html) · [도시·설산·숲길 영상](https://github.com/kimbad1992/GlassUI/releases/latest/download/GlassUI.mp4) · [스킬 ZIP](https://github.com/kimbad1992/GlassUI/releases/latest/download/xieca-glass.zip) · [디자인 규칙](skills/xieca-glass/references/design.md)

<picture>
  <source media="(prefers-reduced-motion: reduce)" srcset="skills/xieca-glass/references/images/showcase.png">
  <img src="media/skyline.webp" width="896" alt="해 질 무렵 도시의 건물과 교량 위에서 움직이는 유리. 중앙의 글자는 고정되고 배경의 선만 휜다.">
</picture>

**모든 UI는 Chromium 실행 화면입니다.** 풍경 배경 세 장은 이미지 생성 도구로 제작했습니다. 유리의 형상과 반사, 조작부, 글자는 예제를 실행해 캡처했습니다. [25.2초 영상](https://github.com/kimbad1992/GlassUI/releases/latest/download/GlassUI.mp4)은 세 장면에서 재생 버튼을 눌러 40ms 간격으로 기록한 630프레임입니다.

## 직접 움직여 보기

1. [GlassUI.html](https://github.com/kimbad1992/GlassUI/releases/latest/download/GlassUI.html)을 저장하고 브라우저에서 엽니다. 글꼴과 풍경이 파일 안에 있어 서버 없이 실행됩니다.
2. **빛 실험 → 풍경 위에서 굴절 보기**에서 유리를 끌거나 재생을 누릅니다. 좌우 버튼으로 도시, 설산, 숲길을 바꿀 수 있습니다.
3. **유리 불투명도**를 조절합니다. 예제는 22%에서 시작하고, **화면 설정 → 기본값으로**를 누르면 50%로 돌아갑니다. 글자색은 테마에 맞춰 유지됩니다.
4. 빛 실험의 **격자**에서 **색 분산 비교**를 끕니다. 색이 사라져도 유리 안의 선은 휘어야 합니다. [검사 화면 원본](skills/xieca-glass/references/images/grid.png)에서 형태를 비교할 수 있습니다.

<picture>
  <source media="(prefers-reduced-motion: reduce)" srcset="media/slider-idle.png">
  <img src="media/slider.webp" width="675" alt="불투명도 슬라이더의 손잡이를 좌우로 드래그하는 모습. 진행선은 경계에서 이어지고 안쪽에서만 확대된다.">
</picture>

손잡이가 움직이는 동안 진행선의 중심과 끝을 같은 좌표에 맞춥니다. 곡면에 들어가는 지점에서 확대율을 천천히 바꿔 경계에 단차가 생기지 않게 합니다. [22% 정지 화면](media/slider-idle.png)과 [47% 드래그 화면](skills/xieca-glass/references/images/slider.png)을 확대해 보세요.

## 풍경 위의 앱

| 도시 · 우리 집 | 설산 · 오늘 | 숲길 · 우리 집 |
| :---: | :---: | :---: |
| ![도시 배경의 기기 제어 화면](skills/xieca-glass/references/images/home.png) | ![설산 배경의 밝은 할 일 화면](skills/xieca-glass/references/images/today.png) | ![나무 사이로 빛이 비치는 어두운 홈 화면](media/forest-dark.png) |

[숲길의 밝은 테마](media/forest-light.png) · [넓은 화면의 두 열 배치](skills/xieca-glass/references/images/desktop.png) · [풍경과 조작부 전체 화면](skills/xieca-glass/references/images/showcase.png)

기기 상태와 할 일은 예시 데이터입니다. **배경 선택 → 내 사진 선택**으로 로컬 사진을 넣어 볼 수 있습니다. 사진과 변경한 값은 창을 닫으면 사라집니다.

## Codex에서 사용하기

이 저장소의 [스킬 폴더](skills/xieca-glass)를 개인 스킬 경로에 복사합니다. 이미 설치된 폴더가 있으면 보존합니다.

```sh
git clone --depth 1 https://github.com/kimbad1992/GlassUI.git
cd GlassUI
dest="${CODEX_HOME:-$HOME/.codex}/skills/xieca-glass"
if [ ! -e "$dest" ] && [ ! -L "$dest" ]
then
  mkdir -p "$(dirname "$dest")"
  cp -R skills/xieca-glass "$dest"
fi
```

새 대화에서 다음처럼 적용 범위를 지정합니다.

> $xieca-glass로 기존 독서 앱의 하단 메뉴와 필터에만 유리를 적용해 줘. 책 표지를 배경으로 연결하고, 필터를 빠르게 바꿔도 글자색과 선택 위치가 안정적인지 휴대폰 크기와 넓은 화면에서 확인해 줘.

한 프로젝트에서만 쓰려면 그 프로젝트의 `.agents/skills/xieca-glass`에 같은 폴더를 넣습니다. [스킬 본문](skills/xieca-glass/SKILL.md)에 적용 순서와 확인 항목이 있습니다.

## 코드에 연결하기

| 환경 | 시작할 파일 | 설명 |
| --- | --- | --- |
| 웹 | [JS](skills/xieca-glass/assets/web/xieca.js) · [CSS](skills/xieca-glass/assets/web/xieca.css) | [책장 예제와 API](skills/xieca-glass/references/web.md) · WebGL 2, Canvas 2D, 불투명 대체 화면 |
| Android | [Java와 AGSL](skills/xieca-glass/assets/native/android/GlassOptics.java) | [앱 적용법](skills/xieca-glass/references/native.md#android) · 앱이 그리는 장면을 셰이더 입력으로 전달 |
| SwiftUI | [Swift](skills/xieca-glass/assets/native/apple/XiecaGlass.swift) · [Metal](skills/xieca-glass/assets/native/apple/XiecaGlass.metal) | [레이어 적용법](skills/xieca-glass/references/native.md#apple-플랫폼) · 앱에서 소유한 이미지 레이어 사용 |
| 자체 렌더러 | [GLSL](skills/xieca-glass/assets/native/glsl/glass.frag) | [광학 규격과 회귀 검사](skills/xieca-glass/references/optics.md) · OpenGL ES 3.0과 WebGL 2 |

웹에서는 앱이 직접 제공하는 배경 이미지, 캔버스 또는 그리기 함수를 읽습니다. 다른 창이나 임의의 DOM 전체를 캡처하지 않습니다. 글자와 이벤트는 원래 요소에 남습니다. 동작 줄이기, 투명도 줄이기, 강제 색상 설정을 우선합니다.

저장소 루트에서 Python 3.9 이상으로 필요한 파일을 새 경로에 내보냅니다. 웹 예제와 렌더러에는 별도 패키지 설치가 필요 없습니다.

```sh
python3 skills/xieca-glass/scripts/export.py demo GlassUI.html
python3 skills/xieca-glass/scripts/export.py web glass-web
```

`web` 대신 `android`, `apple`, `glsl`을 지정하면 해당 플랫폼 파일만 복사합니다. 예제 글꼴만 가져올 때는 `fonts`를 사용합니다.

## 캡처와 검증 재현하기

Node.js와 Playwright의 Chromium을 사용합니다. 영상 인코딩에는 FFmpeg의 `libwebp_anim`과 `libx264`가 필요합니다. 캡처 폴더는 새 경로로 지정합니다.

```sh
npm install --no-save --package-lock=false playwright
npx playwright install chromium
node skills/xieca-glass/scripts/check.mjs
node tools/capture.mjs shots
node tools/capture.mjs motion skyline alpine forest slider
bash tools/encode.sh motion
```

[촬영 도구](tools/capture.mjs)는 예제의 버튼, 키보드와 마우스 입력으로 장면을 만듭니다. [인코딩 도구](tools/encode.sh)는 브라우저 프레임을 WebP와 무음 MP4로 묶습니다. 영상은 일정한 간격으로 샘플링한 결과이며 기기의 실시간 성능 측정치는 아닙니다.

- [자동 검사](skills/xieca-glass/scripts/check.mjs)는 색 분산을 꺼도 남는 굴절, 광원 이동, 단색의 중립성, 손잡이 경계, 터치 입력, 화면 맞춤과 접근성 설정 복원을 확인합니다.
- 웹 예제는 Chromium과 Linux의 WebKitGTK에서 확인했습니다. Android 코드는 Java로 컴파일했고 AGSL은 Skia에서 실행해 WebGL 2 결과와 대조했습니다. 실제 Android와 iPhone, Safari, Xcode에서의 SwiftUI·Metal 빌드는 별도 확인이 필요합니다.

## 글꼴과 배포

예제에 포함된 Pretendard Variable 글꼴은 [SIL Open Font License 1.1](skills/xieca-glass/assets/demo/fonts/OFL.txt)을 따릅니다. 프로젝트 코드에는 별도 라이선스가 지정되어 있지 않습니다.
