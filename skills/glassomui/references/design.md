# GlassomUI 디자인 규칙

## 먼저 비교할 장면

![같은 도시의 건물을 통과하는 사각형과 캡슐, 원형 렌즈](images/prism.png)

[Prism 내보내기](web.md#실행-및-1-link-연결)로 만든 HTML에서 도시의 한 창틀 위에 유리를 놓고, 위치를 유지한 채 **사각형 카드(`slab`) · 둥근 정사각(`squircle`) · 캡슐(`capsule`) · 원형(`disk`)**의 풀바디 굴절 차이를 확인한다. 유리판의 긴 변에서 접힘(swirl)이나 S자 비틀림이 생기면 [광학 규격](optics.md)을 확인한다. 채도와 광택을 높이기 전에 색수차를 끈 상태의 곡률부터 고친다. 밝은 테마에서 배경이 뿌옇게 뭉개지거나 파스텔 배경 위에 두꺼운 흰 도넛 테두리가 생기면 흐림 반경과 `pastelGuard` · 틴트 헤어라인을 점검한다. 불투명도 `50% · 85% · 100%`에서 테두리 끝단(`d = 0`)까지 농도가 균일하게 적용되는지도 함께 확인한다.

Prism의 해·달 스위치는 전환 중 같은 배경을 캐시해 두고 밝기와 그림자가 겹치는 부분만 합성한다. 드래그를 취소하면 원래 상태를 복구한다. 이미 자동 테마나 다른 선택 체계가 있는 앱에서는 해당 선택지를 그대로 둔다. 동작 줄이기를 켰을 때 선택 상태는 즉시 바뀌어야 한다.

[실행 예제](../assets/demo/index.html)는 예시 데이터만 쓴다. 단일 파일로 내보낸 뒤 브라우저에서 열거나, 저장소 디렉터리를 로컬에서 제공한다. 촬영한 UI는 실행 화면이다. 도시와 숲은 4096 × 2730, 설산은 4096 × 2594 WebP 사진이다. [사진 출처](#배경-사진)를 참고한다.

| 도시 위의 홈 | 설산 위의 할 일 | 색 분산을 끈 격자 |
| --- | --- | --- |
| ![건물과 교량이 비치는 카드](images/home.png) | ![밝은 화면의 할 일](images/today.png) | ![캡슐과 원형과 사각형의 굴절](images/grid.png) |

[넓은 화면](images/desktop.png)에서는 두 열로 나누고, [풍경 실험](images/showcase.png)에서는 실제 유리와 배경을 분리해 움직인다. 플랫폼마다 글꼴과 화면 밀도가 다르므로 모양, 비례, 상호작용을 기준으로 삼는다.

## 화면을 구성한다 (공식 컴포넌트 카탈로그)

임의로 CSS를 새로 작성하지 않고, `glassomui-all.css`(또는 `glassomui-tokens.css` + `glassomui.css` + `glassomui-kit.css` + `glassomui-dew.css`)가 제공하는 아래 공식 클래스와 속성 조합으로 화면을 조립한다. 전체 실물 견본은 `export.py catalog GlassomUI-Catalog.html`에서 확인할 수 있다.

| 대상 | 공식 마크업 / 클래스 조합 | 핵심 규격 (잠금) |
| --- | --- | --- |
| 앱 셸·컨테이너 | `<div class="xg-shell xg-shell--with-nav">` + `.xg-container` + `.xg-grid` / `.xg-stack` | 안전 영역 패딩, `max-width: 1060px`, 2열(`851px+`)→1열 반응형 |
| 헤더 | `<header class="xg-topbar">` + `.xg-actions` + `.xg-icon-btn[data-xg-pane="circle"]` | 원형 버튼 `48px`(모바일 `44px`), 긴 제목 줄바꿈 대응 |
| 플로팅 메뉴 | `<nav class="xg-nav" data-xg-float="pill" data-xg-tabs>` (인라인 견본은 `.xg-nav--inline`) | 데스크톱 상단 중앙 / 모바일 하단 고정, 패딩 `6px`, 이동 선택 렌즈 |
| 상태 배너 (Hero) | `<div class="xg-hero" data-xg-pane="pill">` + `.xg-status-badge` + `.xg-btn` | 한 줄 상태·요약·단일 액션 전용 알약 배너 |
| 카드 · 스쿼클 | `<article class="xg-card" data-xg-pane>` / `<div class="xg-squircle" data-xg-pane>` | 카드 반경 `28px`(모바일 `24px`), 스쿼클 `28%`, 패딩 `--xg-card-pad` |
| 빠른 제어 | `.xg-quick-grid` + `.xg-quick-btn` + `.xg-quick-tile[data-xg-pane="circle"]` | 3열 원형 토글(`72~96px`), `aria-pressed="true"` 점등 상태 |
| 버튼 | `.xg-btn`, `.xg-btn--primary`, `.xg-btn--ink`, `.xg-btn--ghost`, `.xg-btn--full` | 최소 `44×44px`, 알약 반경 `999px`, `[data-xg-action]` 리플 |
| 세그먼트·입력 | `.xg-segment[data-xg-tabs]`, `.xg-input-pill[data-xg-pane="pill"]` | 필터 탭 및 알약 입력창 + 제출 버튼 |
| 불투명도 슬라이더 | `.xg-opacity-bar[data-xg-pane="pill"]` + `[data-xg-opacity]` + `[data-xg-output]` | 조작 높이 `46px`, Prism 얇은 벡터 레일 `6.2px`, 크리스털 손잡이 `48×32px`, 3자리 숫자 출력 |
| 토글 스위치 | `<button data-xg-switch role="switch" aria-checked="...">` | `64×44px` 터치 영역, Prism Eclipse 반투명 크리스털 캡슐 `60×31px` + `29×25px` 유리 칩 |
| 목록 · 지표 | `.xg-list` + `.xg-row`, `.xg-metric` + `.xg-kpi` + `.xg-spark` + `.xg-stats`, `.xg-meter` (직계 `<div>`에 `style="width:74%"`), `.xg-badge` | 행 최소 `56px`, 구분선 `1px var(--xg-border)`, `tabular-nums`, `.xg-stats` 자동 줄바꿈 |
| 모달 · 시트 · 토스트 | `<dialog class="xg-sheet" data-xg-float>` (루트 직계 형제, `.xg-sheet-head` + `.xg-sheet-body`, 열기/닫기 직후 `ui.refresh()`), `<p class="xg-toast" role="status" hidden>` (`data-xg-float` 미지정) | 반경 `32px`, Layer 2 최상단 겹침 `+22%` 프로스티드 자동 승격, `overflow: clip`, 블러 백드롭, 스크롤 본문 |
| 아이콘 | `glassomui-icons.svg` 24종 + `<svg class="xg-icon"><use href="#xg-*"/></svg>` | `viewBox="0 0 24 24"`, `stroke-width: 1.85` 통일 |

- **공식 24종 SVG 아이콘 ID (`glassomui-icons.svg`):** `#xg-home`, `#xg-calendar`, `#xg-drop`, `#xg-settings`, `#xg-photo`, `#xg-sun`, `#xg-moon`, `#xg-check`, `#xg-plus`, `#xg-close`, `#xg-chevron-right`, `#xg-chevron-left`, `#xg-search`, `#xg-heart`, `#xg-bell`, `#xg-bulb`, `#xg-lamp`, `#xg-pc`, `#xg-wind`, `#xg-play`, `#xg-pause`, `#xg-power`, `#xg-prism`, `#xg-arrow-up-right`. `file://`로 여는 정적 HTML은 `<svg class="xg-icon-sprite" aria-hidden="true">`로 인라인 포함하고, HTTP 서버 환경에서는 외부 `<use>` 참조를 사용할 수 있다.

- 브랜드 개성을 반영할 때는 `--xg-brand-accent`, `--xg-brand-accent-dark`, `--xg-brand-progress`, `--xg-brand-progress-dark`, `--xg-brand-font` 슬롯만 오버라이드한다. 카드 배경·반경·그림자·`backdrop-filter`를 임의로 덮어쓰지 않는다.
- 폭 320px에서 바깥 여백 12px, 보통 휴대폰은 16~20px부터 시작한다. 카드끼리는 `var(--xg-gap)`를 두고, 각 열에 `min-width: 0`을 준다. 긴 주소와 영문은 단어 단위로 끊는다.
- 넓은 판은 문자와 배경의 대비를 먼저 확보한다. 아이콘, 로고, 숫자, 그래프는 굴절 좌표에 포함하지 않는다. 긴 본문, 암호 입력, 경고 메시지는 필요하면 불투명으로 둔다.

## 색과 움직임

- 밝은 글자는 기본 `#FFFFFF`, 보조 `#E5F2FF`, 선택 `#C1EFFF`, 진행 `#5CDEFF`. 어두운 글자는 기본 `#07121E`, 보조 `#152A42`, 선택 `#003873`, 진행 `#006CD7`. 선택 색은 차가운 파랑으로 시작하고 제품 색이 있으면 그 색의 대비를 검증한다.
- 라이트 테마에서 유리 밖 사진은 원래의 밝기와 색을 유지한다. 카드 안의 짙은 그늘만 밝힌다. 사진에 바로 놓이는 제목과 빠른 제어 문구는 그림자를 넣은 흰 글자로 표시한다.
- 사진에서 가장 밝은 영역과 어두운 영역에 같은 제목을 올려 본다. 낮은 불투명도에서도 채워진 카드의 최종 화소와 글자 사이의 대비를 측정한다. 보통 글자 4.5:1, 큰 글자와 조작부 경계 3:1 이상을 목표로 한다. 배경의 노출, 판 위의 옅은 명암 보정, 고정된 글자색을 순서대로 조정한다. 넓은 외곽 광선이나 두꺼운 글자 그림자를 피한다.
- 탭 이동은 선택 버튼의 실제 사각형을 측정한다. 직전 애니메이션 도중에도 현재 화면에 보이는 렌즈에서 출발해 340~520ms 안에 안착한다. 이동 방향으로만 최대 10px 늘린다. 탭 내용과 접근성 상태는 즉시 바꾼다. 정렬 버튼을 다시 만들 때는 첫 프레임부터 선택 글자색과 바탕을 상속한다. 어두운 테마의 분할 버튼은 흰 글자와 굵기로 선택을 표현한다.
- 마우스를 올리면 버튼 중앙에서 380ms 동안 퍼지는 강조를 쓴다. 키보드 포커스에는 별도 외곽선을 둔다. 창은 320ms, 페이지는 290ms, 테마는 누른 위치에서 660ms 동안 퍼진다. 겹칠 때 이전 효과를 정리한다. 예제 수치는 제품의 동작 체계에 맞춰 조정한다.
- 동작 줄이기를 켜면 즉시 상태를 전환한다. 투명도 줄이기와 강제 색상에서는 불투명한 판과 명확한 선택 표시를 쓴다. 마우스 호버에만 기능 설명을 의존하지 않는다.

## 사진으로 확인하기

[STILL 갤러리](../assets/gallery/index.html)에 있는 **내 사진**으로 실제 사진을 연다. 같은 지점에서 판 모양만 바꿔 본다. 원형은 윤곽을 안으로 끌어들이고, 캡슐은 양 끝에서 선이 부드럽게 돌아야 한다. 넓은 판의 빛은 가장자리의 긴 구간을 지나 모서리에서 방향을 바꾸고, 반경보다 안쪽에서 부드럽게 사라진다. 중앙의 글자와 배경은 안정적으로 유지한다. 사진을 바꾸거나 스크롤하면 이전 배경의 색이 테두리에 남지 않아야 한다.

| 배경 | 확인할 곳 | 이상 징후 |
| --- | --- | --- |
| 도시와 건물 | 창틀, 교량 케이블, 난간 | 곡면 입구에서 선이 끊기거나 이중으로 보인다. |
| 산과 호수 | 능선과 수면의 반사 | 반사가 하얗게 뭉개지거나 같은 색 띠가 여러 판에 반복된다. |
| 숲 | 얇은 가지와 역광 | 판을 조금 움직일 때 가지가 계단 모양으로 튄다. |
| 인물 | 얼굴 윤곽과 머리카락, 피부의 중간 밝기 | 중앙까지 찌그러지거나 피부색이 넓게 번진다. |

사진을 활용할 수 없는 제품에서는 제품이 그리는 글, 이미지, 그래프의 경계 위로 조작부를 옮겨 본다. 개인 사진은 비공개로 시험한다.

## 변경 검토

1. 실제 배경을 도시, 설산, 숲 순서로 바꾼다. 건물의 선, 눈과 바위의 경계, 나무 사이 햇빛이 유리 가장자리를 따라 이동하는지 확인한다.
2. 정지, 드래그, 재탭, 스크롤, 모달 열기·닫기를 각각 본다. `0 · 22 · 35 · 36 · 50 · 85 · 100%`에서 색 반전, 테두리 끝단(`d = 0`)까지의 균일한 불투명도, 라이트 모드 선명도(과블러 부재), 손잡이 중심, 화면 깜박임, 글자 잘림을 검사한다.
3. 사용자가 제공한 앱의 페이지와 기능을 직접 순회한다. 상태를 변경하는 작업은 테스트용 데이터에서 실행한다. 시험한 화면과 실제 수행한 기능, 검증하지 못한 기기를 결과에 구분한다.

예를 들어 “기존 일정 앱의 날짜 선택과 하단 메뉴만 바꿔 줘”라는 요청에는 해당 두 조작부를 적용하고 일정 목록의 기존 동작을 유지한다. “테두리만 반짝인다”는 문제에는 [광학 검사](optics.md)에서 색을 끈 대각선부터 확인한다.

## 배경 사진

| 배경 | 촬영자와 원본 | 이용 조건 |
| --- | --- | --- |
| 도시 | [Luca Bravo · Manhattan Bridge](https://commons.wikimedia.org/wiki/File%3AManhattan_Bridge_sunset._%28Unsplash%29.jpg) | CC0 |
| 설산 | [Farwestern · Moraine Lake](https://commons.wikimedia.org/wiki/File%3AMoraine_Lake_Panorama.jpg) | 퍼블릭 도메인 |
| 숲 | [Shawn Miller · 미국 의회도서관 · Redwoods](https://commons.wikimedia.org/wiki/File%3AGrove_of_redwood_trees_in_Redwood_National_and_State_Parks%2C_June_24%2C_2024.jpg) | CC0 |
