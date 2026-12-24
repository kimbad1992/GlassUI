# GlassomUI

**GlassomUI**는 웹과 앱에 배경이 굴절되는 유리를 적용하는 Codex 스킬입니다. 유리판을 옮기면 안쪽의 건물과 교량이 휘고, 가장자리에 모이는 빛은 사진의 색과 밝기를 따라갑니다. 글자와 아이콘은 그대로 읽을 수 있습니다.

[사진으로 체험하기](https://github.com/kimbad1992/GlassomUI/releases/latest/download/STILL.html) · [18초 영상](https://github.com/kimbad1992/GlassomUI/releases/latest/download/STILL.mp4) · [앱 예제](https://github.com/kimbad1992/GlassomUI/releases/latest/download/GlassomUI.html) · [스킬 ZIP](https://github.com/kimbad1992/GlassomUI/releases/latest/download/glassomui.zip) · [디자인 규칙](skills/glassomui/references/design.md)

<picture>
  <source media="(prefers-reduced-motion: reduce)" srcset="media/photo-city-desktop.png">
  <img src="media/city.webp" width="900" alt="뉴욕의 실제 사진 위에서 움직이는 원형 유리. 고층 건물의 수직선과 다리의 케이블이 유리 가장자리를 따라 휜다.">
</picture>

**Chromium에서 실행한 화면입니다.** 위 영상은 [뉴욕 사진 위의 전체 화면](media/photo-city-desktop.png)에서 유리판을 드래그하는 영역을 보여 줍니다. [전체 영상](https://github.com/kimbad1992/GlassomUI/releases/latest/download/STILL.mp4)에서 세 가지 모양이 사진에 따라 빛을 모으는 모습을 비교할 수 있습니다.

## 같은 유리, 다른 풍경

| 모레인 호수 · 캡슐 | 뉴욕 · 원형 | 레드우드 숲 · 둥근 사각형 |
| :---: | :---: | :---: |
| ![캡슐의 양 끝으로 모이는 능선](media/photo-mountain.png) | ![원형 유리 안에서 휘는 건물](media/photo-city.png) | ![밝은 테마의 둥근 모서리로 모이는 햇빛](media/photo-forest.png) |

[STILL.html](https://github.com/kimbad1992/GlassomUI/releases/latest/download/STILL.html)을 내려받아 브라우저에서 엽니다. 사진 원본 세 장과 글꼴이 포함된 약 39 MiB의 단일 파일입니다.

1. **도시**를 고르고 유리판을 창문이나 다리 위로 끕니다. 유리판을 누르면 캡슐, 원형, 둥근 사각형으로 모양이 바뀝니다. 방향키로 옮기거나 **중앙**으로 되돌릴 수도 있습니다.
2. **불투명도**를 움직여 배경과 유리의 농도를 바꿉니다. 시작값은 28%입니다. 곡률과 색 분산은 모양과 그 자리의 빛에 맞춰 바뀝니다.
3. **내 사진**을 누르면 이 기기의 사진을 현재 탭에서 시험할 수 있습니다. 사진을 업로드하거나 저장하지 않습니다.

촬영자는 [Farwestern · 모레인 호수](https://commons.wikimedia.org/wiki/File%3AMoraine_Lake_Panorama.jpg), [Luca Bravo · 맨해튼 브리지](https://commons.wikimedia.org/wiki/File%3AManhattan_Bridge_sunset._%28Unsplash%29.jpg), [Shawn Miller · 미국 의회도서관 · 레드우드 숲](https://commons.wikimedia.org/wiki/File%3AGrove_of_redwood_trees_in_Redwood_National_and_State_Parks%2C_June_24%2C_2024.jpg)입니다. Wikimedia Commons에 표시된 원본의 이용 조건은 순서대로 퍼블릭 도메인, CC0, CC0입니다.

## 앱에서 직접 움직여 보기

1. [GlassomUI.html](https://github.com/kimbad1992/GlassomUI/releases/latest/download/GlassomUI.html)을 저장하고 브라우저에서 엽니다. 글꼴과 풍경이 파일 안에 있어 서버 없이 실행됩니다.
2. **빛 실험 → 풍경 위에서 굴절 보기**에서 유리를 끌거나 재생을 누릅니다. 좌우 버튼으로 도시, 설산, 숲길을 바꿀 수 있습니다.
3. **유리 불투명도**를 조절합니다. 예제는 22%에서 시작하고, **화면 설정 → 기본값으로**를 누르면 50%로 돌아갑니다. 글자색은 테마에 맞춰 유지됩니다.
4. 빛 실험의 **격자**에서 **색 분산 비교**를 끕니다. 색이 사라져도 유리 안의 선은 휘어야 합니다. [검사 화면 원본](skills/glassomui/references/images/grid.png)에서 형태를 비교할 수 있습니다.

<picture>
  <source media="(prefers-reduced-motion: reduce)" srcset="media/slider-idle.png">
  <img src="media/slider.webp" width="675" alt="불투명도 슬라이더의 손잡이를 좌우로 드래그하는 모습. 진행선은 경계에서 이어지고 안쪽에서만 확대된다.">
</picture>

손잡이가 움직이는 동안 진행선의 중심과 끝을 같은 좌표에 맞춥니다. 곡면에 들어가는 지점에서 확대율을 천천히 바꿔 경계에 단차가 생기지 않게 합니다. [22% 정지 화면](media/slider-idle.png)과 [47% 드래그 화면](skills/glassomui/references/images/slider.png)을 확대해 보세요.

## 기기 제어와 할 일 예제

| 도시 · 우리 집 | 설산 · 오늘 | 숲길 · 우리 집 |
| :---: | :---: | :---: |
| ![도시 배경의 기기 제어 화면](skills/glassomui/references/images/home.png) | ![설산 배경의 밝은 할 일 화면](skills/glassomui/references/images/today.png) | ![나무 사이로 빛이 비치는 어두운 홈 화면](media/forest-dark.png) |

[숲길의 밝은 테마](media/forest-light.png) · [넓은 화면의 두 열 배치](skills/glassomui/references/images/desktop.png) · [풍경과 조작부 전체 화면](skills/glassomui/references/images/showcase.png)

기기 상태와 할 일은 예시 데이터입니다. **배경 선택 → 내 사진 선택**으로 로컬 사진을 넣어 볼 수 있습니다. 사진과 변경한 값은 창을 닫으면 사라집니다.

이 앱 예제의 도시·설산·숲길 배경은 이미지 생성 도구로 만든 일러스트입니다. 유리와 조작부는 같은 웹 렌더러를 실행해 캡처했습니다.

<picture>
  <source media="(prefers-reduced-motion: reduce)" srcset="skills/glassomui/references/images/showcase.png">
  <img src="media/skyline.webp" width="896" alt="도시 일러스트 위에서 움직이는 유리판과 또렷하게 유지되는 글자">
</picture>

[일러스트 배경 3종 영상 · 25.2초](https://github.com/kimbad1992/GlassomUI/releases/latest/download/GlassomUI.mp4)

## 어디에서 빨라졌나요?

WebGL 2에서 넓은 판의 평면과 곡면을 나눠 그립니다. 스크롤할 때 그대로인 평면을 재사용하고 변하는 가장자리와 지나간 자리만 다시 계산합니다. 사진의 원본은 GPU에 한 번만 올리고, 테마를 바꾸면 명암 보정과 흐림만 GPU에서 다시 계산합니다.

실제 도시 사진을 쓴 앱 예제에서 휴대폰 크기로 설정 창의 불투명도를 바꿀 때 표시 속도가 65.3 → 90.7fps로 올랐습니다. 스크롤은 82.4 → 91.5fps, PC 크기의 스크롤은 108.1 → 108.2fps였습니다. 120Hz 가상 화면에서 2.1과 3.0에 포함된 렌더러를 세 번씩 비교한 중앙값입니다.

설정 창의 가장 긴 표시 간격은 휴대폰 크기에서 30.9 → 47.5ms로 늘었습니다. 테마 클릭부터 다음 화면까지는 중앙값 36ms가 걸렸습니다. 20ms 응답, 최저 60fps, 120fps 지속은 보장하지 않습니다. [측정 조건과 느린 구간](MEASUREMENTS.md) · [설정 창의 화질 비교와 최적화](OPTIMIZATION.md)

## 3.0으로 옮기기

3.0에서 스킬과 공개 API의 이름이 바뀌었습니다. 2.x 태그의 소스를 사용 중이면 플랫폼별 파일과 호출부를 함께 갱신하세요.

- **Codex**에서 새 폴더는 `skills/glassomui`이고 호출명은 `$glassomui`입니다.
- **웹**에서 `glassomui.css`와 `glassomui.js`를 함께 불러오고 `window.GlassomUI.mount(root, options)`로 시작합니다. 기존 `data-xg-*` 속성과 CSS 클래스는 그대로 씁니다.
- **Android**에서 `dev.glassomui.GlassOptics`를 가져옵니다.
- **SwiftUI**에서 `GlassomUI.swift`와 `GlassomUI.metal`을 같은 타깃에 넣고 `.glassomUI(in: …)`와 `GlassomRole`을 사용합니다.

## Codex에서 사용하기

이 저장소의 [스킬 폴더](skills/glassomui)를 개인 스킬 경로에 복사합니다. 이미 설치된 폴더가 있으면 보존합니다.

```sh
git clone --depth 1 https://github.com/kimbad1992/GlassomUI.git
cd GlassomUI
dest="${CODEX_HOME:-$HOME/.codex}/skills/glassomui"
if [ ! -e "$dest" ] && [ ! -L "$dest" ]
then
  mkdir -p "$(dirname "$dest")"
  cp -R skills/glassomui "$dest"
fi
```

새 대화에서 다음처럼 적용 범위를 지정합니다.

> $glassomui로 기존 독서 앱의 하단 메뉴와 필터에만 유리를 적용해 줘. 책 표지를 배경으로 연결하고, 필터를 빠르게 바꿔도 글자색과 선택 위치가 안정적인지 휴대폰 크기와 넓은 화면에서 확인해 줘.

한 프로젝트에서만 쓰려면 그 프로젝트의 `.agents/skills/glassomui`에 같은 폴더를 넣습니다. [스킬 본문](skills/glassomui/SKILL.md)에 적용 순서와 확인 항목이 있습니다.

## 코드에 연결하기

| 환경 | 시작할 파일 | 설명 |
| --- | --- | --- |
| 웹 | [JS](skills/glassomui/assets/web/glassomui.js) · [CSS](skills/glassomui/assets/web/glassomui.css) | [책장 예제와 API](skills/glassomui/references/web.md) · WebGL 2, Canvas 2D, 불투명 대체 화면 |
| Android | [Java와 AGSL](skills/glassomui/assets/native/android/GlassOptics.java) | [앱 적용법](skills/glassomui/references/native.md#android) · 앱이 그리는 장면을 셰이더 입력으로 전달 |
| SwiftUI | [Swift](skills/glassomui/assets/native/apple/GlassomUI.swift) · [Metal](skills/glassomui/assets/native/apple/GlassomUI.metal) | [레이어 적용법](skills/glassomui/references/native.md#apple-플랫폼) · 앱에서 소유한 이미지 레이어 사용 |
| 자체 렌더러 | [GLSL](skills/glassomui/assets/native/glsl/glass.frag) | [광학 규격과 회귀 검사](skills/glassomui/references/optics.md) · OpenGL ES 3.0과 WebGL 2 |

웹에서는 앱이 직접 제공하는 배경 이미지, 캔버스 또는 그리기 함수를 읽습니다. 다른 창이나 임의의 DOM 전체를 캡처하지 않습니다. 글자와 이벤트는 원래 요소에 남습니다. 동작 줄이기, 투명도 줄이기, 강제 색상 설정을 우선합니다.

저장소 루트에서 Python 3.9 이상으로 필요한 파일을 새 경로에 내보냅니다. 웹 예제와 렌더러에는 별도 패키지 설치가 필요 없습니다.

```sh
python3 skills/glassomui/scripts/export.py demo GlassomUI.html
python3 skills/glassomui/scripts/export.py web glass-web
python3 skills/glassomui/scripts/export.py gallery STILL.html
```

`web` 대신 `android`, `apple`, `glsl`을 지정하면 해당 플랫폼 파일만 복사합니다. 예제 글꼴만 가져올 때는 `fonts`를 사용합니다.

기본 `gallery`는 예제 일러스트를 씁니다. 릴리스와 같은 사진을 쓰려면 위 출처에서 내려받은 **원본**을 `photos/mountain.jpg`, `photos/city.jpg`, `photos/forest.jpg`로 두고 `python3 skills/glassomui/scripts/export.py gallery STILL-photos.html --photos photos`를 실행합니다. 이 명령은 **원본 파일과 메타데이터**를 HTML에 포함합니다. 개인 사진은 실행 화면의 **내 사진**으로 확인하세요.

## 캡처와 검증 재현하기

Node.js와 Playwright의 Chromium을 사용합니다. 마지막 세 명령에는 위에서 내보낸 사진 갤러리 파일이 필요합니다. 영상 인코딩에는 FFmpeg의 `libwebp_anim`과 `libx264`가 필요합니다. 캡처 폴더는 새 경로로 지정합니다.

```sh
npm install --no-save --package-lock=false playwright
npx playwright install chromium
node skills/glassomui/scripts/check.mjs
node tools/capture.mjs shots
node tools/capture.mjs motion skyline alpine forest slider
bash tools/encode.sh motion
node tools/gallery.mjs STILL-photos.html gallery-shots
node tools/gallery.mjs STILL-photos.html gallery-motion --motion
bash tools/encode-gallery.sh gallery-motion
```

[앱](tools/capture.mjs)과 [갤러리](tools/gallery.mjs) 촬영 도구는 예제의 버튼, 키보드와 마우스 입력으로 장면을 만듭니다. [앱](tools/encode.sh)과 [갤러리](tools/encode-gallery.sh) 인코딩 도구는 브라우저 프레임을 WebP와 무음 MP4로 묶습니다. 영상은 일정한 간격으로 샘플링한 결과이며 기기의 실시간 성능 측정치는 아닙니다.

- [자동 검사](skills/glassomui/scripts/check.mjs)는 색 분산을 꺼도 남는 굴절, 광원 이동, 단색의 중립성, 손잡이 경계, 터치 입력, 화면 맞춤과 접근성 설정 복원을 확인합니다.
- 3.0 앱 예제는 Chromium과 Linux WebKitGTK에서 확인했습니다. Android 코드는 SDK 36으로 컴파일했습니다. Android 에뮬레이터의 AGSL 출력과 Skia·WebGL 2 비교는 이전 버전에서 검증했습니다. 실제 Android와 iPhone, Safari, Xcode에서의 SwiftUI·Metal 빌드는 별도 확인이 필요합니다.

### 내 화면의 성능 재기

Chromium을 띄울 수 있는 환경에서 아래 명령을 실행합니다. 새 창을 전면에 두면 [측정 도구](tools/measure.mjs)가 도시 사진을 로컬로 열어 스크롤, 홈과 설정 창의 불투명도, 테마 전환을 시험합니다. 창 크기와 배율, 표시 프레임 간격, 클릭부터 첫 표시까지 걸린 시간을 표준 출력에 기록합니다. 사진이나 브라우저 원본 기록을 전송하지 않습니다.

```sh
node tools/measure.mjs GlassomUI.html photos/city.jpg
node tools/measure.mjs GlassomUI.html photos/city.jpg --steady
```

기본 시험은 왕복 끝에서 천천히 방향을 바꿉니다. 정수 위치가 여러 번 같으면 브라우저가 새 화면을 표시하지 않을 수 있습니다. `--steady`는 매번 다른 스크롤 위치와 불투명도를 입력하며 테마 전환은 건너뜁니다. `callbackCount`는 콜백 수, `distinct`는 첫 값과 직전 값에서 달라진 입력의 수, `count`는 브라우저가 표시한 프레임 수입니다.

[실측 결과와 해석](MEASUREMENTS.md)에서 두 시험의 결과, 기록되지 않은 짧은 클릭과 가상 화면의 한계를 확인할 수 있습니다.

## 글꼴과 배포

예제에 포함된 Pretendard Variable 글꼴은 [SIL Open Font License 1.1](skills/glassomui/assets/demo/fonts/OFL.txt)을 따릅니다. 프로젝트 코드에는 별도 라이선스가 지정되어 있지 않습니다.
