---
name: glassomui
description: '웹과 앱에 GlassomUI 3.3 단일 디자인 시스템(4도형 리퀴드 글래스 굴절, 윤곽선 추적 TIR 테두리 광도파관, 공식 토큰·컴포넌트 키트, 120fps 파이프라인)을 적용하거나 검토할 때 사용한다. 스킬만 연결해 조립하면 프로젝트와 무관하게 동일한 UI·타이포·여백·접근성 규격을 공유한다. Use for the GlassomUI unified liquid glass design system, official .xg-* components, moving lenses, and 120fps refractive surfaces across web and native apps.'
---

# GlassomUI Unified Design System (`v3.3.0`)

요청한 앱의 구조와 기능을 유지하면서 **모든 프로젝트가 동일한 GlassomUI 외관·비례·재질을 공유하도록** 공식 디자인 토큰([tokens.json](tokens.json))과 표준 컴포넌트 키트(`glassomui-all.css`, `.xg-*`)로 UI를 조립한다. 글자, 아이콘, 입력, 포커스는 평평한 전경에 둔다.

## 적용 순서 (조립 우선 규약)

1. **공식 번들 내보내기:** 웹 프로젝트는 `python3 scripts/export.py web <dest>`로 `glassomui-all.css`, `glassomui.js`, `glassomui-icons.svg`(및 필요 시 `glassomui-tailwind.preset.js`)를 복사한다. 네이티브는 `export.py apple` / `export.py android` / `export.py glsl`을 사용한다.
2. **단일 연결 (1-Link):** HTML/앱 진입점에 `glassomui-all.css`와 `glassomui.js`를 연결하고, 루트 컨테이너에 `class="xg-shell"`(플로팅 내비 포함 시 `xg-shell--with-nav`)을 지정한 뒤 `GlassomUI.mount(root, options)`를 호출한다.
3. **표준 컴포넌트 & 템플릿 조립:** [templates/](templates/)의 공식 블루프린트(`starter-minimal.html`, `dashboard.html`, `list-filter.html`, `settings-sheet.html`)와 [디자인 규칙의 공식 클래스 표](references/design.md#공식-컴포넌트-카탈로그)에서 `.xg-topbar`, `.xg-nav`, `.xg-grid`, `.xg-stack`, `.xg-card`, `.xg-squircle`, `.xg-hero`, `.xg-sheet`, `.xg-btn`, `.xg-icon-btn`, `.xg-segment`, `.xg-quick-grid`, `.xg-opacity-bar`, `.xg-input-pill`, `.xg-list`/`.xg-row`, `.xg-metric`, `.xg-meter`, `.xg-badge`, `.xg-toast`를 조합해 화면을 구성한다.
4. **호스트 기능 연결:** 기존 이벤트, 라우팅, 접근성 이름, 실제 데이터에 연결한다. 예제의 가짜 데이터·사진·내비게이션 문구는 제품에 옮기지 않는다.
5. **정합성·광학 검증:** 적용 후 `node scripts/check-ui.mjs <page>`로 디자인 시스템 정합성(토큰 로드, 금지 스타일 부재, 44px 터치 영역, 반경 규격, 가로 오버플로 0)을 통과시키고, 실제 실행 화면을 캡처해 확인한다.

## 통일성 잠금 규칙 (Allowed vs Forbidden)

스킬을 붙인 모든 앱이 **동일한 UI 정체성**을 유지하기 위해 아래 경계를 엄격히 지킨다.

| 구분 | 허용 (Brand Accent Slots & 마운트 옵션) | 금지 (통일성 훼손 항목) |
| --- | --- | --- |
| **브랜드 컬러·글꼴** | `--xg-brand-accent`, `--xg-brand-accent-dark`, `--xg-brand-progress`, `--xg-brand-progress-dark`, `--xg-brand-font` 오버라이드 | 카드/버튼 배경색, 텍스트 기본색(`--xg-ink`), 그림자(`--xg-lift*`), 테두리색 임의 재정의 |
| **유리 표면** | `GlassomUI.mount`의 `theme`, `opacity`, `background`, `contrast`, `motion`, `local` 옵션 | `[data-xg-pane]`·`[data-xg-float]`에 CSS `backdrop-filter` 중복 추가 또는 불투명 `background` 덮어쓰기 |
| **컴포넌트 규격** | 공식 `.xg-*` 클래스 조합 및 레이아웃 배치 | `.xg-card`·`.xg-btn`·`.xg-nav`·`.xg-sheet`의 `border-radius`, `padding`, `min-height(<44px)` 임의 변경 또는 동일 패턴용 커스텀 CSS 신설 |
| **아이콘** | `glassomui-icons.svg` 24종 또는 동일 규격(`viewBox="0 0 24 24"`, `stroke-width: 1.85`) `.xg-icon` | 선 굵기·크기가 제각각인 아이콘 혼용 |

## 재질, 광학 및 120fps 성능 규율

- **4도형 풀바디 3D 곡면 (`prismRay` / `tracePane`):** 사각형 카드(`slab`), 둥근 정사각(`squircle`), 캡슐(`capsule`), 원형(`disk`) 각각에 고유한 단조 소프트캡 Snell 굴절을 적용한다.
- **윤곽선 추적 TIR 테두리 광도파관:** 배경의 밝은 영역과 색을 도형 윤곽을 따라 전도해 테두리를 타고 빛이 번지게 하며, 밝은 파스텔 배경에서는 `pastelGuard`로 백탁을 억제한다. 색수차는 단일 패스(`span ≤ 3.2px`)로 절제한다.
- **선명한 라이트 모드 & 가장자리(`d = 0`)까지 균일한 불투명도:** 밝은 테마에서도 `SOFT 2.35px` 맑은 리퀴드 글래스 투과를 유지한다. 사용자 조절 값은 **유리 불투명도** 하나이며 `0~100%` 전 구간이 중앙부터 테두리 끝단(`d = 0`)까지 균일하게 적용된다. 불투명도 변경으로 글자색이나 테마를 뒤집지 않는다.
- **120fps / ≤ 10ms 성능 규율:** Read-First 지오메트리 읽기, 스코프 CSS 변수 + `contain: style`, 이중 테마 GPU 캐시, 순수 WebGL 리플 전환을 유지한다. 스크롤·드래그 중 프레임당 `getComputedStyle()`이나 전체 DOM 리플로우를 유발하지 않는다. 동작 줄이기·투명도 줄이기·강제 색상을 항상 우선한다.

## 실행, 내보내기 및 검증

이 파일이 있는 폴더를 기준으로 Python 3.9+ 표준 라이브러리로 실행한다. 출력은 스킬 원본 밖의 비어 있는 새 경로를 쓴다.

```sh
python3 scripts/sync_tokens.py --check
python3 scripts/export.py catalog ../GlassomUI-Catalog.html
python3 scripts/export.py prism ../GlassomUI-Prism.html
python3 scripts/export.py demo ../glassomui-demo.html
python3 scripts/export.py gallery ../STILL.html
python3 scripts/export.py web ../my-app/glass
python3 scripts/export.py templates ../my-app/templates
```

- **카탈로그 확인:** `GlassomUI-Catalog.html`을 열어 모든 공식 토큰, 4도형, `.xg-*` 컴포넌트, 브랜드 슬롯 전환, 24종 아이콘을 한눈에 확인한다.
- **자동 검증 게이트:**
  - `node scripts/check-ui.mjs <target.html>` — 디자인 시스템 토큰 로드, 금지 스타일 부재, 44px 터치 영역, 반경 규격, 데스크톱/모바일 오버플로 `0` 검사.
  - `REQUIRE_WEBGL=1 node scripts/check.mjs <demo.html>` — WebGL 2 / Canvas 2D 광학 굴절·색수차·증분 갱신(`worst ≤ 1`)·접근성 회귀 검사.
- **네이티브 플랫폼:** SwiftUI는 `GlassomTokens.swift` + `GlassomUI.swift` + `GlassomUI.metal`, Android는 `GlassomTokens.java` + `GlassOptics.java`를 함께 복사해 웹과 동일한 `tokens.json` 수치를 공유한다. 자세한 내용은 [웹 적용법](references/web.md), [네이티브 적용법](references/native.md), [광학 규격](references/optics.md)을 참고한다.
