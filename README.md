# GlassomUI 4.0.0

유리를 움직이면 뒤에 있는 건물의 창틀이 휘고, 그 위의 글자와 아이콘은 제자리를 지킵니다. GlassomUI는 앱이 제공한 사진이나 캔버스에서 빛을 읽어 카드, 탭, 스위치, 슬라이더를 그리는 UI 키트입니다.

**[데모 HTML 받기](https://github.com/kimbad1992/GlassomUI/releases/download/v4.0.0/GlassomUI.html)**　·　[두 스타일을 전체 화면으로 비교하기](https://github.com/kimbad1992/GlassomUI/releases/download/v4.0.0/GlassomUI-Styles.mp4)　·　[Codex 스킬 받기](https://github.com/kimbad1992/GlassomUI/releases/download/v4.0.0/glassomui.zip)

![같은 도시 사진 위에서 Prism과 Dew의 유리 불투명도를 나란히 조절하는 모습](media/prism-dew.webp)

데모 파일을 저장해 브라우저에서 열고 오른쪽 위 톱니바퀴를 누르세요. **화면 설정 → 유리 스타일 → Dew**를 선택하면 누른 지점부터 새 스타일이 퍼집니다. 다시 **Prism**을 누르면 처음 쓰던 불투명도로 돌아옵니다.

## 같은 화면에 두 가지 유리

| 살펴볼 곳 | Prism · 기본값 | Dew · 웹 전용 |
| --- | --- | --- |
| 카드 너머의 풍경 | 가운데까지 볼록하게 굴절되고 밝은 부분이 테두리를 따라 번집니다. | 중심은 평평하고 가장자리에서 장면이 접힙니다. 색 분산이 없습니다. |
| 슬라이더와 스위치 | 투명한 손잡이 안에서 레일이 확대됩니다. | 평소에는 흰 손잡이가 보이고, 누르거나 움직일 때 유리로 바뀝니다. |
| 하단 메뉴 | 배경 사진을 비춥니다. | 메뉴 아래로 스크롤되는 내용도 비칩니다. |
| 어울리는 화면 | 사진, 대시보드, 조작부의 움직임이 중요한 화면 | 긴 목록, 읽을 내용이 많은 카드와 설정 화면 |

![왼쪽 두 장은 도시의 다크 테마, 오른쪽 두 장은 숲의 라이트 테마. 각각 Prism과 Dew를 50%로 맞춘 비교](skills/glassomui/references/images/styles.webp)

위 네 화면과 [화면 설정 비교](media/sheet-before-after.webp)는 모두 불투명도 **50%**입니다. 데모는 사진의 윤곽을 쉽게 볼 수 있도록 Prism **22%**로 시작합니다. 처음 고른 Dew는 **50%**입니다. 이후에는 창을 열어 둔 동안 각 스타일의 마지막 값을 기억합니다.

## 빛과 사진

도시와 숲은 **4096 × 2730**, 설산은 **4096 × 2594**입니다. 라이트 테마에서는 유리 밖의 사진에 흰색을 덧입히지 않습니다. 카드 안에서는 짙은 그늘을 밝혀 어두운 글자가 묻히지 않게 하고, 사진 위에 바로 놓인 제목에는 그림자를 줍니다.

| 맨해튼 브리지 | 모레인 호수 | 레드우드 숲 |
| :---: | :---: | :---: |
| ![해 질 무렵 도시 위의 라이트 테마](media/skyline-light.webp) | ![호수와 설산 위의 라이트 테마](media/alpine-light.webp) | ![햇빛이 비치는 숲 위의 라이트 테마](media/forest-light.png) |

[숲에서 다크 테마 보기](media/forest-dark.png)　·　[설산에서 넓은 화면 보기](skills/glassomui/references/images/desktop.png)

## 직접 움직여 보기

네 예제는 글꼴과 배경을 포함한 단일 HTML 파일입니다. 설치나 서버 없이 열 수 있습니다. 영상은 같은 예제에서 촬영한 무음 MP4입니다.

| 예제 | 해 볼 일 | 영상 |
| --- | --- | --- |
| [우리 집](https://github.com/kimbad1992/GlassomUI/releases/download/v4.0.0/GlassomUI.html) | **빛 실험 → 풍경 위에서 굴절 보기**에서 GlassomUI 로고를 건물과 나무 위로 끌어 보세요. 기기와 할 일은 예시 데이터입니다. | [세 풍경 · 25초](https://github.com/kimbad1992/GlassomUI/releases/download/v4.0.0/GlassomUI.mp4) · [Prism과 Dew · 10초](https://github.com/kimbad1992/GlassomUI/releases/download/v4.0.0/GlassomUI-Styles.mp4) |
| [Catalog](https://github.com/kimbad1992/GlassomUI/releases/download/v4.0.0/GlassomUI-Catalog.html) | 같은 부품에 테마, 사진, 브랜드 색, 스타일을 바꿔 적용하고 설정 창을 열어 보세요. | [스타일과 테마 전환 · 12초](https://github.com/kimbad1992/GlassomUI/releases/download/v4.0.0/GlassomUI-Catalog.mp4) |
| [Prism 렌즈 실험](https://github.com/kimbad1992/GlassomUI/releases/download/v4.0.0/GlassomUI-Prism.html) | 손잡이에 초점을 두고 방향키로 유리를 옮기세요. Home 키로 중앙에 돌려놓고 같은 지점에서 모양을 바꿀 수 있습니다. | [세 모양과 색수차 · 12초](https://github.com/kimbad1992/GlassomUI/releases/download/v4.0.0/GlassomUI-Prism.mp4) |
| [STILL 사진 갤러리](https://github.com/kimbad1992/GlassomUI/releases/download/v4.0.0/STILL.html) | 렌즈를 끌어서 옮기고 눌러 모양을 바꾸세요. 방향키로 미세하게, Shift와 방향키로 크게 옮길 수 있습니다. **내 사진**은 현재 탭에서만 사용합니다. | [사진 위를 지나는 렌즈 · 18초](https://github.com/kimbad1992/GlassomUI/releases/download/v4.0.0/STILL.mp4) |

![맨해튼 브리지와 건물 위를 지나는 유리와 GlassomUI 글자](media/skyline.webp)

<details>
<summary><strong>Prism의 곡률과 색 분산을 비교하는 방법</strong></summary>

유리판의 긴 변, 캡슐의 양 끝, 원형 렌즈의 중심을 차례로 보세요. 세 모양이 같은 경로를 움직입니다. [전체 영상](https://github.com/kimbad1992/GlassomUI/releases/download/v4.0.0/GlassomUI-Prism.mp4)의 앞 6초는 색수차를 켰고 뒤 6초는 껐습니다.

![같은 건물 위에서 세 가지 모양의 굴절을 비교하는 장면](media/shapes.webp)

[정지 화면으로 비교](skills/glassomui/references/images/prism.png)　·　[격자에서 곡률 확인](skills/glassomui/references/images/grid.png)　·　[풍경 실험의 조작부](skills/glassomui/references/images/showcase.png)

</details>

<details>
<summary><strong>홈 화면과 슬라이더</strong></summary>

| 도시의 홈 | 설산의 할 일 |
| :---: | :---: |
| ![기기 상태와 실내 온도를 표시하는 홈](skills/glassomui/references/images/home.png) | ![밝은 테마의 오늘 할 일](skills/glassomui/references/images/today.png) |

![레일 위를 움직이는 Prism 손잡이](media/slider.webp)

[22%에서 멈춘 손잡이](media/slider-idle.png)　·　[47%를 가리키는 손잡이](skills/glassomui/references/images/slider.png)

</details>

<details>
<summary><strong>Catalog에서 구성 요소 고르기</strong></summary>

![도시 배경에서 디자인 토큰과 네 가지 모양을 보여 주는 Catalog](media/catalog.webp)

[밝은 파스텔 배경의 Dew](media/catalog-dew.webp)　·　[카드 위에 설정 창을 띄운 모습](media/catalog-sheet.webp)

</details>

<details>
<summary><strong>STILL에서 사진 세 장 비교하기</strong></summary>

![맨해튼 브리지의 윤곽을 따라 움직이는 렌즈](media/city.webp)

| 도시 | 설산 | 숲 |
| :---: | :---: | :---: |
| ![도시 사진과 렌즈](media/photo-city.png) | ![설산 사진과 렌즈](media/photo-mountain.png) | ![숲 사진과 렌즈](media/photo-forest.png) |

[넓은 화면으로 도시 사진 보기](media/photo-city-desktop.png)

</details>

## 내 웹 앱에 붙이기

Git과 Python 3.9 이상을 준비하세요. 이미 소스가 있다면 저장소 루트에서 두 줄의 Python 명령만 실행하면 됩니다. 내보내기 도구는 기존 폴더를 덮어쓰지 않으므로 새 경로를 지정하세요.

```sh
git clone --branch v4.0.0 --depth 1 https://github.com/kimbad1992/GlassomUI.git
cd GlassomUI
python3 skills/glassomui/scripts/export.py templates my-app
python3 skills/glassomui/scripts/export.py web my-app/glass
```

먼저 [starter-minimal.html](skills/glassomui/templates/starter-minimal.html)을 내보낸 `my-app` 폴더에서 열어 보세요. [대시보드](skills/glassomui/templates/dashboard.html), [목록 필터](skills/glassomui/templates/list-filter.html), [설정 시트](skills/glassomui/templates/settings-sheet.html)도 같은 번들을 읽습니다.

다음 예제를 `my-app/index.html`로 저장하면 버튼 하나로 두 스타일을 오갈 수 있습니다. 표시 상태는 엔진이 실제로 그린 `ui.style`을 따릅니다.

```html
<!doctype html>
<html lang="ko">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>유리 스타일 고르기</title>
<link rel="stylesheet" href="./glass/glassomui-all.css">
<body style="margin:0">
  <main id="app" class="xg-shell">
    <div class="xg-container" style="padding-block:8vh">
      <section class="xg-card xg-stack" data-xg-pane>
        <h1>유리 스타일</h1>
        <p id="current" aria-live="polite"></p>
        <button type="button" id="switch" class="xg-btn xg-btn--primary"
                data-xg-action aria-pressed="false">Dew 사용</button>
      </section>
    </div>
  </main>
  <script src="./glass/glassomui.js"></script>
  <script>
    const root = document.querySelector('#app');
    const button = document.querySelector('#switch');
    const ui = GlassomUI.mount(root, {
      theme: 'auto', background: 'azure', style: 'prism', opacity: 50
    });
    function showStyle() {
      button.disabled = ui.engine !== 'webgl2';
      button.setAttribute('aria-pressed', String(ui.style === 'dew'));
      document.querySelector('#current').textContent = button.disabled
        ? 'Prism · Dew를 쓰려면 WebGL 2가 필요합니다.'
        : ui.style === 'dew' ? 'Dew' : 'Prism';
    }
    button.addEventListener('click', () => {
      ui.transition({style: ui.style === 'prism' ? 'dew' : 'prism'}, button);
      showStyle();
    });
    showStyle();
  </script>
</body>
</html>
```

- **사진을 연결할 때** 이미지가 `decode()`를 마치면 `ui.update({background: photo})`로 전달하세요. 사진은 중앙을 기준으로 화면을 채웁니다. 같은 캔버스의 픽셀을 다시 그렸다면 `ui.invalidate()`를 호출합니다.
- **설정을 바꿀 때** `ui.transition(options, button)`은 버튼에서 시작하는 물결을 보여 줍니다. 즉시 바꿀 때는 `ui.update(options)`를 씁니다. 앱이 설정을 저장한다면 `ui.opacity`도 스타일별로 보관하세요.
- **화면을 갱신할 때** 시트를 열거나 닫은 뒤 `ui.refresh()`로 배치를 다시 읽습니다. 렌더링 결과를 다른 캔버스로 복사한다면 복사 직전에 `ui.render()`를 호출하세요. 화면을 제거할 때는 `ui.destroy()`로 정리합니다.

[웹 API와 배경 연결](skills/glassomui/references/web.md)　·　[화면 설계와 접근성](skills/glassomui/references/design.md)　·　[굴절 계산](skills/glassomui/references/optics.md)　·　[공통 디자인 토큰](skills/glassomui/tokens.json)

## 지원 환경

| 환경 | 구현과 범위 |
| --- | --- |
| 웹 · WebGL 2 | Prism과 Dew를 지원합니다. Dew의 하단 메뉴는 Chromium에서 뒤의 내용을 굴절시킵니다. SVG 배경 필터를 지원하지 않는 브라우저에서는 흐림과 색조를 적용합니다. |
| 웹 · 대체 렌더링 | WebGL 2가 없으면 Canvas 2D로 Prism을 그립니다. 캔버스도 쓸 수 없으면 기본 화면을 유지합니다. 시스템의 동작 줄이기와 강제 색상 설정을 우선합니다. |
| [Android](skills/glassomui/assets/native/android) | Compose 및 Views에서 Prism을 사용합니다. 굴절에는 API 33 이상의 하드웨어 가속과 AGSL이 필요합니다. |
| [Apple](skills/glassomui/assets/native/apple) | iOS 17 또는 macOS 14 이상에서 SwiftUI와 Metal로 Prism을 그립니다. |
| [GLSL](skills/glassomui/assets/native/glsl/glass.frag) | 직접 만든 렌더러에 장면 텍스처와 유리 영역을 전달해 Prism을 그립니다. |

네이티브 앱에서는 `export.py`의 첫 번째 인수로 `android`, `apple`, `glsl` 중 하나를 지정합니다. [플랫폼별 연결 예제](skills/glassomui/references/native.md)에서 장면 좌표와 레이어 순서를 확인하세요.

## 호환성과 이전

3.x의 `GlassomUI.mount`와 `data-xg-*` 마크업을 그대로 사용할 수 있습니다. 스타일을 지정하지 않으면 Prism으로 시작합니다. 웹 프로젝트에서는 CSS와 JS를 **같은 버전**으로 교체하세요. `glassomui-all.css`에는 Dew까지 들어 있습니다. CSS를 나눠 쓰는 프로젝트는 [glassomui-dew.css](skills/glassomui/assets/web/glassomui-dew.css)도 함께 불러옵니다.

라이트 테마의 사진 위에 직접 배치한 글자는 밝은 영역과 어두운 영역 양쪽에서 확인하세요. 기본 키트가 제공하는 제목과 빠른 제어에는 그림자가 적용됩니다. 앱에서 별도로 만든 긴 텍스트는 유리판 안에 두는 편이 읽기 쉽습니다.

2.x에서 옮길 때는 스킬 이름을 `$glassomui`로 바꾸고 웹의 `window.GlassomUI`, Android의 `dev.glassomui`, SwiftUI의 `.glassomUI`에 맞춰 진입점을 갱신하세요.

### 스크롤과 조작이 달라진 이유

웹 렌더러는 유리판에 가려지는 배경을 건너뛰고 평평한 면과 굴곡진 가장자리를 각각 모아서 그립니다. 손잡이와 탭은 이미 그린 화면에서 필요한 영역을 가져옵니다. 불투명도를 끌어 바꾸는 동안에는 기본 카드의 명암 보정을 별도 레이어로 분리해 글자를 다시 그리는 일을 줄였습니다.

[렌더러 변경 내역과 한계](OPTIMIZATION.md)와 [성능 측정 기록](MEASUREMENTS.md)에서 동작별 수치를 볼 수 있습니다. 4.0.0은 가상 화면에서 Prism으로 측정했습니다. [성능 개선 PR](https://github.com/kimbad1992/GlassomUI/pull/3)의 이전 기록은 기기와 입력 조건이 달라 구분해 두었습니다.

### 내 화면의 성능 재기

Chromium 창을 열 수 있는 환경에서 Playwright를 준비하고, 데모 HTML과 시험할 JPEG의 경로를 [측정 도구](tools/measure.mjs)에 넘기세요.

```sh
node tools/measure.mjs GlassomUI.html city.jpg
```

창을 전면에 두면 휴대폰 크기와 데스크톱 크기에서 스크롤, 불투명도 조절, 테마 전환을 차례로 실행합니다. 작은 사각형만 움직인 `baseline`과 각 동작의 실제 표시 간격을 함께 보세요. 명령 끝에 `--steady`를 붙이면 입력값을 매번 바꾸고 테마 전환은 건너뜁니다.

## Codex에서 사용하기

[glassomui.zip](https://github.com/kimbad1992/GlassomUI/releases/download/v4.0.0/glassomui.zip)을 풀면 `glassomui/SKILL.md`가 보입니다. `glassomui` 폴더 전체를 개인 설정의 `$CODEX_HOME/skills/` 또는 프로젝트의 `.agents/skills/` 아래에 두세요. `CODEX_HOME`을 지정하지 않았다면 개인 경로는 `~/.codex/skills/`입니다. 기존 설치에 직접 수정한 파일이 있다면 별도로 보관하세요.

새 대화에서 적용할 화면과 지켜야 할 동작을 함께 알려 주세요.

> $glassomui로 사진 앱의 하단 메뉴와 필터를 바꿔 줘. Prism으로 시작하고 설정에서 Dew를 선택할 수 있게 해 줘. 라이트 테마에서 사진의 색이 유지되는지, 필터를 움직일 때 글자와 포커스가 안정적인지도 확인해 줘.

[스킬 사용 지침](skills/glassomui/SKILL.md)　·　[4.0.0 릴리스](https://github.com/kimbad1992/GlassomUI/releases/tag/v4.0.0)　·　[배포 파일의 SHA-256](https://github.com/kimbad1992/GlassomUI/releases/download/v4.0.0/SHA256SUMS)

<details>
<summary><strong>검사와 촬영을 다시 실행하려면</strong></summary>

저장소 루트에서 실행합니다. 브라우저 검사에는 Node.js, Playwright와 Chromium이 필요합니다. 촬영할 때는 WebGL 2를 사용할 수 있는 Chromium과 FFmpeg의 H.264 및 애니메이션 WebP 인코더를 준비하세요.

```sh
python3 skills/glassomui/scripts/sync_tokens.py --check
node skills/glassomui/scripts/check.mjs
node skills/glassomui/scripts/check-ui.mjs my-app/starter-minimal.html

mkdir demo-files
python3 skills/glassomui/scripts/export.py demo demo-files/GlassomUI.html
python3 skills/glassomui/scripts/export.py catalog demo-files/GlassomUI-Catalog.html
python3 skills/glassomui/scripts/export.py prism demo-files/GlassomUI-Prism.html
python3 skills/glassomui/scripts/export.py gallery demo-files/STILL.html

node tools/record.mjs demo-files comparisons
bash tools/encode-comparisons.sh comparisons
node tools/capture.mjs scenery skyline alpine forest
bash tools/encode.sh scenery
node tools/capture.mjs slider slider
bash tools/encode.sh slider
node tools/gallery.mjs demo-files/STILL.html still --motion
bash tools/encode-gallery.sh still
```

[촬영 스크립트](tools/record.mjs)는 예제의 실제 버튼과 손잡이를 조작합니다. 비교 장면은 같은 경로로 움직인 두 화면 또는 세 화면에 제목을 붙여 나란히 배치합니다. 영상은 초당 25장으로 인코딩합니다.

기본 `gallery` 내보내기는 4096픽셀 WebP를 사용합니다. 릴리스의 STILL에는 아래 사진 세 장의 원본 JPEG를 담았습니다. 같은 방식으로 만들려면 `mountain.jpg`, `city.jpg`, `forest.jpg`를 한 폴더에 두고 `gallery` 명령 끝에 `--photos 폴더경로`를 붙이세요. 이 옵션은 사진의 메타데이터까지 HTML에 포함합니다. 개인 사진을 잠깐 시험할 때는 갤러리의 **내 사진**을 사용하세요.

</details>

## 사진과 글꼴

| 배경 | 촬영자와 원본 | 이용 조건 |
| --- | --- | --- |
| 도시 | [Luca Bravo · Manhattan Bridge](https://commons.wikimedia.org/wiki/File%3AManhattan_Bridge_sunset._%28Unsplash%29.jpg) | CC0 |
| 설산 | [Farwestern · Moraine Lake](https://commons.wikimedia.org/wiki/File%3AMoraine_Lake_Panorama.jpg) | 퍼블릭 도메인 |
| 숲 | [Shawn Miller · 미국 의회도서관 · Redwoods](https://commons.wikimedia.org/wiki/File%3AGrove_of_redwood_trees_in_Redwood_National_and_State_Parks%2C_June_24%2C_2024.jpg) | CC0 |

예제의 Pretendard Variable은 [SIL Open Font License 1.1](skills/glassomui/assets/demo/fonts/OFL.txt)을 따릅니다. GlassomUI 코드의 라이선스는 지정되어 있지 않습니다.
