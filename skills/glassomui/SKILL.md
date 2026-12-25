---
name: glassomui
description: '웹과 네이티브 앱(Android Compose/Views · iOS SwiftUI · GLSL)에 GlassomUI 3.5 단일 디자인 시스템(4도형 리퀴드 글래스 굴절, 2단 최상단 겹침 프로스티드 레이어링, Prism Eclipse 크리스털 토글·해석적 벡터 슬라이더, 틴트 리퀴드 글래스 CTA, 공식 토큰·웹/네이티브 컴포넌트 키트, 자동 정합성 린터, 120fps 파이프라인)을 적용하거나 검토할 때 사용한다. 스킬만 연결해 조립하면 웹·앱과 무관하게 동일한 UI·타이포·여백·접근성 규격을 공유한다. Use for the GlassomUI unified liquid glass design system, official .xg-* web kit, Android GlassomComposeKit/GlassOptics/GlassomScene, Apple GlassomSwiftUIKit/Metal, Prism crystal controls, and 120fps refractive surfaces.'
---

# GlassomUI Unified Design System (`v3.5.1`)

요청한 앱의 구조와 기능을 유지하면서 **웹과 네이티브 앱 모두 동일한 GlassomUI 외관·비례·재질을 공유하도록** 공식 디자인 토큰([tokens.json](tokens.json))과 플랫폼별 공식 컴포넌트 키트(웹 `glassomui-all.css`, Android `GlassomComposeKit.kt` + `GlassomScene.java` + `GlassOptics.java`, Apple `GlassomSwiftUIKit.swift` + `GlassomUI.metal`)로 UI를 조립한다. 글자, 아이콘, 입력, 포커스는 평평한 전경에 둔다.

## 적용 순서 (전 플랫폼 조립 우선 규약)

1. **공식 번들 내보내기:**
   - **웹:** `python3 scripts/export.py web <dest>` (`glassomui-all.css`, `glassomui.js`, `glassomui-icons.svg`, `glassomui-tailwind.preset.js`)
   - **Android (Compose / Views):** `python3 scripts/export.py android <dest>` (`GlassomTokens.java`, `GlassOptics.java`, `GlassomScene.java`, `GlassomComposeKit.kt` — 패키지 `dev.glassomui`)
   - **Apple (iOS 17+ / macOS 14+):** `python3 scripts/export.py apple <dest>` (`GlassomTokens.swift`, `GlassomUI.swift`, `GlassomUI.metal`, `GlassomSwiftUIKit.swift`)
   - **독립 GLSL:** `python3 scripts/export.py glsl <dest>` (`glass.frag`)
2. **루트 마운트 & 실제 광학 엔진 연결:**
   - **웹:** `glassomui-all.css` + `glassomui.js` 1-Link 연결, `<div class="xg-shell">`에 `GlassomUI.mount(root, options)` 호출. 유리 스타일은 `style: 'prism'`(기본)과 `'dew'` 중 하나를 앱 전체에 쓴다([차이와 고르는 법](references/web.md#유리-스타일-고르기-prism--dew)). Dew는 웹 전용이다.
   - **Android Compose:** 화면 루트를 `GlassomBackdrop(darkTheme, opacityPercent, wallpaper, preset, brand)`로 감싸 `GlassomScene` + `GlassOptics`(실제 AGSL `RuntimeShader`)를 자동 바인딩한다. (`GlassOptics.supportsRefraction()` 로그로 하드웨어 AGSL 가동 확인 필수.)
   - **Android Views:** `GlassomScene`으로 `sharp`/`mist`/`illumination` 3장 셰이더를 생성해 `scene.bindTo(glassOptics)`로 연결한다.
   - **Apple SwiftUI:** `GlassomPresetBackdrop` 또는 불투명 배경 이미지에 `.glassomUI(...)`와 `.glassomTheme(isDark:brand:)`를 적용한다.
3. **표준 컴포넌트 & 템플릿 조립 (커스텀 흉내 금지):**
   - **웹:** [templates/](templates/) 및 [공식 클래스 표](references/design.md#화면을-구성한다-공식-컴포넌트-카탈로그)의 `.xg-*` 조합.
   - **Android Compose:** `GlassomTopBar`, `GlassomCard`(Layer 1 초투명), `GlassomHeroBanner`, `GlassomPillNav`(Prism `Role.SELECTION` 크리스털 활성 탭), `GlassomButton`(Primary 틴트 리퀴드 글래스 / 카드 위 중첩 버튼 Layer 2 프로스티드), `GlassomIconButton`, `GlassomSegment`, `GlassomChoicePill`, `GlassomQuickTile`, `GlassomSlider`(Prism 해석적 벡터 레일 + 크리스털 렌즈), `GlassomSwitch`(Prism Eclipse 반투명 크리스털 캡슐 + `sin(π·t)` 탄성 유리 칩), `GlassomInputPill`, `GlassomSheet`(Layer 2 최상단 겹침 `+22%` 프로스티드 시트), `GlassomRow`, `GlassomMeter`, `GlassomBadge`만 조합한다.
   - **Apple SwiftUI:** `GlassomSwiftUIKit.swift`의 공식 컴포넌트 + `.glassomUI(...)` 조합.
4. **호스트 기능 연결:** 기존 이벤트, 라우팅, 접근성 이름, 실제 데이터에 연결한다. 예제의 가짜 데이터·사진·내비게이션 문구는 제품에 옮기지 않는다.
5. **자동 정합성 검증 (필수 게이트):**
   - **웹:** `node scripts/check-ui.mjs <page>` 통과 + 실렌더링 스크린샷 확인.
   - **Android / iOS:** `node scripts/check-native.mjs <src-dir>` 통과(가짜 그라데이션·불투명 흰 시트·흰 테두리 링·44dp 미만 칩 자동 차단) + 실구동 스크린샷 확인.

## 통일성 잠금 규칙 (Allowed vs Forbidden)

스킬을 붙인 모든 웹·네이티브 앱이 **동일한 UI 정체성**을 유지하기 위해 아래 경계를 엄격히 지킨다.

| 구분 | 허용 (Brand Accent Slots & 마운트 옵션) | 금지 (통일성 훼손 항목 — 자동 린터 차단) |
| --- | --- | --- |
| **브랜드 컬러·글꼴** | 웹 `--xg-brand-accent[-dark]`, `--xg-brand-progress[-dark]`, `--xg-brand-font` / 네이티브 `GlassomBrandSlots` | **임의의 그라데이션 버튼(`Brush.linearGradient` / `LinearGradient`)**, 카드/버튼 배경색·`--xg-ink`·테두리색 임의 재정의 |
| **유리 표면 & 모달** | 웹 `GlassomUI.mount` / Android `GlassomBackdrop` + `GlassomSheet` / Apple `.glassomUI(...)` | CSS `backdrop-filter` 중복, **불투명 흰색 다이얼로그(`AlertDialog`/`Dialog`/`Color.White.copy(0.9f)`)**, **흰 테두리 링(`.border(..., Color.White)`)으로 가짜 글래스 흉내** |
| **컴포넌트 규격** | 공식 `.xg-*` · `GlassomComposeKit` · `GlassomSwiftUIKit` 조합 | **44dp/pt/px 미만 작은 칩·버튼(`26~42dp`)**, 사각 실선 입력창, 카드 안 유리/테두리 3중 중첩, 반경 임의 변경 |
| **아이콘** | `glassomui-icons.svg` 24종 또는 동일 규격(`viewBox="0 0 24 24"`, `stroke-width: 1.85`) | 이모지 혼용, 선 굵기·크기가 제각각인 아이콘 혼용 |

## 재질, 광학 및 120fps 성능 규율

- **4도형 풀바디 3D 곡면 (`prismRay` / `tracePane`):** 사각형 카드(`slab`), 둥근 정사각(`squircle`), 캡슐(`capsule`), 원형(`disk`) 각각에 고유한 단조 소프트캡 Snell 굴절을 적용한다.
- **윤곽선 추적 TIR 테두리 광도파관:** 배경의 밝은 영역과 색을 도형 윤곽을 따라 전도해 테두리를 타고 빛이 번지게 하며, 밝은 파스텔 배경에서는 `pastelGuard`로 백탁을 억제한다. 색수차는 단일 패스(`span ≤ 3.2px`)로 절제한다.
- **2단 광학 레이어링 (이중 겹침 시 최상단만 프로스티드 글래스):** 1중 기본 유리(카드·도크·상단 버튼)는 `22%` 초투명 리퀴드 글래스를 유지하고, 유리 위에 유리가 겹치는 최상단 요소(모달 `GlassomSheet` / `.xg-sheet`, 카드 위 중첩 버튼)만 자동으로 불투명도를 `+14~22%` 높이고 `9.5dp/px` 프로스티드 글래스로 승격해 시인성과 깊이감을 확보한다.
- **Prism 크리스털 컨트롤 (`GlassomSwitch` · `GlassomSlider` · `Role.SELECTION`):** 두꺼운 흰 테두리("껍데기")나 오프스크린 블러 비트맵 대신, 외곽 베벨은 맑게 굴절되고 중심부만 은은히 빛나는 Prism 역그라데이션과 `0.46px` 정밀 스페큘러 헤어라인을 쓴다. 토글 스위치는 반투명 크리스털 캡슐 안에서 `sin(π·t)` 탄성 신축으로 이동하며, 슬라이더는 `6.2dp/px` 얇은 벡터 레일을 역굴절 좌표 `q`에서 직접 평가해 0-할당 120fps로 선명하게 굴절시킨다.
- **선명한 라이트 모드 & 가장자리(`d = 0`)까지 균일한 불투명도:** 밝은 테마에서도 `SOFT 2.35px` 맑은 리퀴드 글래스 투과를 유지한다. 사용자 조절 값은 **유리 불투명도** 하나이며 `0~100%` 전 구간이 중앙부터 테두리 끝단(`d = 0`)까지 균일하게 적용된다. 불투명도 변경으로 글자색이나 테마를 뒤집지 않는다.
- **120fps / ≤ 10ms 성능 규율:** 스타일 쓰기와 지오메트리 읽기를 각각 한데 모으고, 스코프 CSS 변수 + `contain: style`, 이중 테마 GPU 캐시, 순수 WebGL 리플 전환을 유지한다. 스크롤·드래그 중 프레임당 `getComputedStyle()`이나 전체 DOM 리플로우, 글자가 있는 판의 배경색 변경, 조작부의 `backdrop-filter`를 유발하지 않는다. 동작 줄이기·투명도 줄이기·강제 색상을 항상 우선한다.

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
  - `node scripts/check-ui.mjs <target.html>` — 웹 디자인 시스템 토큰 로드, 금지 스타일 부재, 44px 터치 영역, 반경 규격, 데스크톱/모바일 오버플로 `0` 검사.
  - `node scripts/check-native.mjs <src-dir>` — Android(Kotlin/Java) · Apple(SwiftUI) 네이티브 소스에서 엔진·토큰 연동 여부, 가짜 그라데이션·불투명 흰 시트·흰 테두리 링·44dp/pt 미만 칩 자동 검사.
  - `REQUIRE_WEBGL=1 node scripts/check.mjs <demo.html>` — WebGL 2 / Canvas 2D 광학 굴절·색수차·증분 갱신(`worst ≤ 1`)·접근성 회귀 검사.
- **네이티브 플랫폼:** Android는 `GlassomTokens.java` + `GlassOptics.java` + `GlassomScene.java` + `GlassomComposeKit.kt`, SwiftUI는 `GlassomTokens.swift` + `GlassomUI.swift` + `GlassomUI.metal` + `GlassomSwiftUIKit.swift`를 함께 복사해 웹과 동일한 `tokens.json` 수치와 컴포넌트 규격을 공유한다. 자세한 내용은 [웹 적용법](references/web.md), [네이티브 적용법](references/native.md), [광학 규격](references/optics.md)을 참고한다.
