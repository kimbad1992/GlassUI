# 앱과 자체 렌더러에 연결하기

앱의 실제 배경 레이어를 입력으로 연결한다. 배경을 먼저 그리고 유리를 합성한 뒤, 제목·아이콘·접근성 이름과 이벤트는 시스템 UI에 남긴다. 화면 전체를 녹화하거나 제삼자 앱과 다른 창의 픽셀을 가져올 필요가 없다.

```sh
# SKILL.md가 있는 디렉터리에서 필요한 플랫폼만 선택한다.
python3 scripts/export.py android ../glass-android
python3 scripts/export.py apple ../glass-apple
python3 scripts/export.py glsl ../glass-shader
```

## 장면과 좌표계

빛이 모이는 방향은 판의 중심이 전체 장면 어디에 놓이는지에 따라 달라진다. Android에서는 그리는 Canvas 크기와 같은 좌표로 세 셰이더를 준비한다. SwiftUI에서는 배경 레이어 전체의 경계와 그 안의 판 영역을 전달한다. GLSL의 `uvRect`는 원점과 부호 있는 크기다. 텍스처의 위아래가 뒤집혔으면 세로 크기에도 그 부호를 적용한다. 판 너머를 읽는 원형에 잘린 사진 한 조각을 넘기면 외부 풍경이 휘어 들어오지 않는다.

[4도형 차별화 풀바디 곡면(`prismRay`)과 윤곽선 추적 TIR 광도파관](optics.md)은 `PANE`과 `DOCK`에 적용된다. 모서리 반경과 종횡비에 따라 사각형 카드(`slab`) · 둥근 정사각(`squircle`) · 캡슐(`capsule`) · 원형(`disk`)의 가중치가 연속 연결된다. 선택 렌즈와 손잡이는 이미 완성된 바탕을 사용하므로 별도 유백색을 더하지 않는다. 모든 예시에서 곡면은 배경에만 적용한다.

## 공통 계약

| 역할 | Java / Swift | 배경 입력 |
| --- | --- | --- |
| 0 | `PANE` / `.pane` | 실제 장면. 원과 캡슐, 사각형 모두 바깥까지 담긴 장면이 필요하다. |
| 1 | `SELECTION` / `.selection` | 이미 완성된 메뉴 또는 탭 바탕, 텍스트를 올리기 전 |
| 2 | `KNOB` / `.knob` | 현재 값이 반영된 진행선 또는 스위치가 그려진 부모 |
| 3 | `DOCK` / `.dock` | 메뉴나 시트 바로 뒤의 장면 |

`sharp`는 선명한 장면, `mist`는 약 `2.35px` 반경의 맑은 리퀴드 글래스 흐림 장면, `frosted`는 이중 겹침 최상단 시트·중첩 버튼(Layer 2) 전용 `9.5px` 프로스티드 흐림 장면, `illumination`은 명암을 보정하기 전의 넓은 저주파 흐림(`~5.2px`, 윤곽선 추적 TIR 테두리 광도파관 입력)이다. 마지막 입력이 없으면 `mist`로 대체한다. 세(Android 4) 입력은 크기와 변환이 일치하는 불투명 장면이어야 하며, 광도파관이 도형 윤곽 주변을 읽을 수 있도록 판 바깥 배경까지 포함해야 한다. 좌표는 왼쪽 위를 기준으로 한다. 반경 0은 캡슐이다. 키보드·터치 영역은 렌더링과 별개로 둔다. 셰이더는 유백색(`veil`, 가장자리 `d = 0`까지 균일), Layer 2 `frostLevel`, 틴트 리퀴드 글래스(`tintRgba`), TIR 반사·색수차까지 계산한다. 앱에서 테마에 맞게 [글자 아래의 연속된 명암 보정](optics.md)을 적용한다. 불투명도 입력값으로 전경색이나 테마를 바꾸지 않는다.

## Android (Jetpack Compose 공식 키트 & Views)

`python3 scripts/export.py android <dest>`는 패키지 `dev.glassomui` 아래에 4개 공식 파일을 복사한다:
- [GlassomTokens.java](../assets/native/android/GlassomTokens.java): `tokens.json`과 1:1 자동 동기화된 컬러·반경(`CARD = 28f`, `CARD_COMPACT = 24f`, `SHEET = 32f`, `PILL = 999f`)·여백(`TOUCH_MIN = 44f`)·광학 2단 레이어링(`FROSTED_BLUR_DP = 9.5f`, `LAYER2_OPACITY_BOOST = 22`, `LAYER2_NESTED_BOOST = 14`, `SLIDER_TRACK_DP = 6.2f`)·엘리베이션·스크림 상수.
- [GlassOptics.java](../assets/native/android/GlassOptics.java): API 33+ 하드웨어 가속 AGSL `RuntimeShader` 광학 엔진(`draw` 4도형 + Layer 2 프로스티드 + 틴트 CTA + Prism `Role.SELECTION` 렌즈, `drawPrismSlider` 0-할당 해석적 벡터 슬라이더, `drawPrismSwitch` Prism Eclipse 탄성 크리스털 스위치, `getLastError()` 진단 포함).
- [GlassomScene.java](../assets/native/android/GlassomScene.java): 배경 사진(`buildFromBitmap`) 또는 내장 광학 프리셋(`Preset.AZURE` · `GRAPHITE` · `CRYSTAL` · `PASTEL`)에서 `sharp` · `mist(2.35dp)` · `frosted(9.5dp)` · `illumination(5.2dp)` 4장 `BitmapShader`(`FILTER_MODE_LINEAR`)를 25ms 내에 자동 생성·바인딩하는 씬 빌더.
- [GlassomComposeKit.kt](../assets/native/android/GlassomComposeKit.kt): Jetpack Compose 공식 컴포넌트 키트(`GlassomBackdrop`, `LocalGlassomLayerDepth` 자동 2단 프로스티드 승격, `Modifier.glassomPane`, `GlassomTopBar`, `GlassomCard`, `GlassomHeroBanner`, `GlassomPillNav`[Prism `Role.SELECTION` 렌즈], `GlassomButton`[Primary 틴트 리퀴드 글래스 / 카드 내 중첩 버튼 Layer 2 프로스티드], `GlassomIconButton`, `GlassomSegment`, `GlassomChoicePill`, `GlassomQuickTile`, `GlassomSlider`[Prism 해석적 벡터 슬라이더], `GlassomSwitch`[Prism Eclipse 탄성 크리스털 토글], `GlassomInputPill`, `GlassomSheet`[Layer 2 최상단 `+22%` 프로스티드 시트], `GlassomRow`, `GlassomMeter`, `GlassomBadge`).

### Jetpack Compose 권장 사용법 (가짜 글래스 금지)

Compose 앱에서는 **임의로 `Brush.linearGradient`, `Color.White.copy(0.9f)`, 흰색 `.border(...)`, 불투명 `Dialog()`, 44dp 미만 칩을 작성하지 말고** `GlassomBackdrop` 안에서 `GlassomComposeKit` 컴포넌트를 조립한다:

```kotlin
GlassomBackdrop(
    darkTheme = isDark,
    opacityPercent = 22,
    preset = GlassomScene.Preset.AZURE, // 또는 wallpaper = myBitmap
    brand = GlassomBrandSlots(),        // 브랜드 컬러 필요 시에만 지정
) {
    Column(Modifier.fillMaxSize()) {
        GlassomTopBar(title = "타이머", actions = {
            GlassomIconButton("설정", onClick = { showSheet = true }) { /* 24dp 아이콘 */ }
        })
        Column(Modifier.weight(1f).padding(horizontal = GlassomTokens.SpacingDp.PAGE_PAD.dp),
               verticalArrangement = Arrangement.spacedBy(16.dp)) {
            GlassomCard {
                GlassomSlider(label = "진동 세기", value = power, onValueChange = { power = it })
            }
            GlassomButton(text = "타이머 시작", variant = GlassomButtonVariant.Primary, fullWidth = true) { }
        }
        GlassomPillNav(items = tabs, selectedIndex = tab, onSelect = { tab = it })
    }
    GlassomSheet(visible = showSheet, title = "새 알람 추가", onDismiss = { showSheet = false }) {
        GlassomInputPill(value = name, onValueChange = { name = it }, placeholder = "알람 이름", onGlassSurface = false)
        GlassomButton(text = "알람 저장", variant = GlassomButtonVariant.Primary, fullWidth = true) { }
    }
}
```

### Android Views 직접 사용법 (`GlassomScene` + `GlassOptics`)

Java 17 문법을 쓰며 compileSdk 33 이상이 필요하다. [Android RuntimeShader](https://developer.android.com/reference/android/graphics/RuntimeShader)는 API 33부터 제공된다.

```java
// View가 초기화될 때 한 번 생성한다.
float density = getResources().getDisplayMetrics().density;
GlassOptics glass = new GlassOptics(density);
GlassomScene scene = new GlassomScene(density);

// onSizeChanged 등에서 사진 또는 프리셋 배경으로 3장 BitmapShader를 한 번에 준비한다.
scene.buildFromBitmap(w, h, wallpaperBitmap, lightMode); // 또는 scene.buildPreset(w, h, GlassomScene.Preset.AZURE, lightMode);
scene.bindTo(glass);

// onDraw에서 배경을 먼저 그린 뒤 호출한다. bounds와 radius는 실제 px이다.
scene.drawBackdrop(canvas);
RectF bounds = new RectF(16*density, 32*density, getWidth()-16*density, 124*density);
glass.draw(canvas, bounds, 0, 22, GlassOptics.Role.PANE,
           highContrast, reduceTransparency, lightMode);
scene.drawReadabilityTint(canvas, bounds, 0, 22, highContrast);
// 이후 라벨과 포커스 표시를 그린다.
```

- **자동 정합성 검사:** Android 소스 반영 후 반드시 `node scripts/check-native.mjs <android-src-dir>`를 실행해 가짜 그라데이션·불투명 흰 시트·흰 테두리 링·44dp 미만 칩이 0건인지 확인한다.
- **`GlassomTokens.java` 토큰 이름:** 카드 반경은 `RadiusDp.CARD = 28f` / `RadiusDp.CARD_COMPACT = 24f`(모바일), 시트 `RadiusDp.SHEET = 32f`, 타이포는 `TypographySp.DISPLAY` · `TITLE` · `SUBTITLE` · `BODY` · `CAPTION` · `KPI`, 팔레트는 `Dark.*` / `Light.*`를 사용한다.

## Apple 플랫폼

[SwiftUI 적용 코드](../assets/native/apple/GlassomUI.swift), [Metal 함수](../assets/native/apple/GlassomUI.metal)(`glassomUI`, `glassomSlider`, `glassomSwitch`), [공식 SwiftUI 컴포넌트 키트](../assets/native/apple/GlassomSwiftUIKit.swift)(`glassomLayerDepth`, `GlassomSwitch` 포함), 그리고 자동 동기화된 디자인 토큰 [GlassomTokens.swift](../assets/native/apple/GlassomTokens.swift)(`tokens.json` 원본)를 같은 앱 타깃에 포함한다. 반경(`GlassomTokens.Radius.card = 28`), 여백(`GlassomTokens.Spacing`), 라이트/다크 팔레트(`GlassomTokens.light` / `.dark`)와 `GlassomButton` · `GlassomChoicePill` · `GlassomSwitch` · `GlassomRow` · `GlassomMeter` · `GlassomBadge` · `GlassomPresetBackdrop`를 웹·Android와 동일하게 맞춘다. iOS 17·macOS 14 이상에서 [layerEffect](https://developer.apple.com/documentation/swiftui/view/layereffect%28_%3Amaxsampleoffset%3Aisenabled%3A%29)와 [Shader.Argument](https://developer.apple.com/documentation/swiftui/shader/argument)를 사용한다. 레이어 범위, 판의 위치와 크기, 반경, 베일, 역할, 대비, 화면 배율, `frostLevel`, `tintRgba`, `darkMode` 순서가 두 파일에서 같아야 하며, 적용 후 `node scripts/check-native.mjs <swift-src-dir>`로 정합성을 확인한다.

```swift
import SwiftUI

@available(iOS 17, macOS 14, *)
struct ReadingPanel: View {
    var body: some View {
        GeometryReader { proxy in
            let pane = CGRect(x: 16, y: 32, width: max(0, proxy.size.width - 32), height: 96)
            Image("Alpine")
                .resizable().scaledToFill()
                .frame(width: proxy.size.width, height: proxy.size.height)
                .clipped().drawingGroup(opaque: true)
                .glassomUI(in: pane, opacityPercent: 50, role: .pane, darkInk: true)
                .overlay(alignment: .topLeading) {
                    Text("읽는 중 3권").font(.headline).foregroundStyle(.black)
                        .frame(width: pane.width, height: pane.height)
                        .offset(x: pane.minX, y: pane.minY)
                }
        }
    }
}
```

SwiftUI는 `maxSampleOffset`을 계산할 때 2단 TIR 윤곽선 광도파관의 최대 탐색 폭(`164pt`)과 모서리·사각형 광학 반경 중 더 큰 값을 사용한다. 반경이 작은 카드도 넓게 휘고 윤곽선을 따라 빛을 모으므로 레이어를 미리 자르면 가장자리에 복제된 선이나 광원 끊김이 생긴다.

`Alpine`에는 앱이 관리하는 불투명 이미지를 지정한다. 보이는 전체 배경에 효과를 적용하고 위치와 반경을 로컬 포인트로 전달한다. `darkInk`는 투명도 줄이기에서 전경색에 어울리는 바탕을 선택한다. 모션은 호스트의 `accessibilityReduceMotion`을 따른다. 현재 예제는 별도 흐림 텍스처 대신 `diffuse(..., 2.35f)` 9-tap 커널로 맑은 리퀴드 글래스 흐림을 근사한다. 플랫폼 뷰를 포함한 레이어와 구형 OS에서는 지원 여부를 확인하고 단색 표면을 준비한다.

## OpenGL ES 3.0과 WebGL 2

[glass.frag](../assets/native/glsl/glass.frag)는 화면 공간의 `gl_FragCoord`를 읽는다. 전체 화면 삼각형 또는 안티앨리어싱 여백 1px를 포함한 사각형에 그린다.

- `viewport`는 프레임버퍼 왼쪽 **아래**를 원점으로 한 `(x, y, width, height)`, 단위는 물리 픽셀이다. `unit`은 논리 픽셀당 물리 픽셀 수, `radius`는 물리 픽셀이다.
- `uvRect`는 판 왼쪽 **위**에 대응하는 UV와 부호 있는 UV 길이다. 위가 `v=0`인 전체 장면 `W×H`에서 판의 왼쪽 위가 `(x,y)`라면 `(x/W,y/H,w/W,h/H)`다. 위가 `v=1`이면 `(x/W,1-y/H,w/W,-h/H)`다.
- `opacity`는 0~1, `contrast`는 0 또는 1, `role`은 표의 번호다. 세 텍스처를 선형 보간과 `CLAMP_TO_EDGE`로 바인딩한다. 읽는 텍스처와 쓰는 프레임버퍼는 분리한다.
- 출력은 피복률을 알파에 넣은 일반 RGBA다. 불투명한 배경에 `SRC_ALPHA, ONE_MINUS_SRC_ALPHA`를 적용하고 뒤에 전경을 그린다. `glass.frag`는 별도의 `theme` 유니폼이나 그림자·명암 보정 워시를 내장하지 않으므로, 호스트에서 [광학 규격](optics.md)의 다크/라이트 배경 노출 보정과 `tokens.json`의 그림자(`elevation.*`)를 함께 적용한다. 렌더러가 요구하는 색공간과 알파 규약을 점검한다.

## 검증 범위

3.5 기준 크로스 플랫폼 검증 결과:
- **웹 (Vanilla 1-Link · Tailwind Preset · Catalog · Demo · Prism):** Windows Chrome 159 WebGL 2 / Canvas 2D (`sync_tokens.py --check`, `check.mjs`, `prism.mjs`, `check-ui.mjs`) 실측 통과 — `.xg-sheet` Layer 2 `+22%` 프로스티드 밉맵 블러 및 Prism Eclipse 크리스털 스위치 검증.
- **독립 GLSL (`glass.frag` + `tokens.json`):** Windows Chrome 159 WebGL 2에서 원본 셰이더 무수정 컴파일(`glErr: 0`), `frostLevel` / `tintRgba` / Prism `selection()` 렌더링 확인.
- **Android 네이티브 (`GlassomTokens.java` + `GlassOptics.java` + `GlassomScene.java` + `GlassomComposeKit.kt`):** JDK 21(`--release 17`) + Android SDK 36(`aapt2`/`d8`/`apksigner`) 무오류 컴파일, 실구동 Android API 36 에뮬레이터(`1440×3120 @ 560dpi`)에서 4-셰이더 AGSL(`sharp`/`mist`/`frosted`/`illumination`) + `drawPrismSwitch` + `drawPrismSlider` + Layer 2 프로스티드 시트 + 틴트 리퀴드 글래스 CTA 실렌더링 확인 및 `check-native.mjs` 통과.
- **Apple (SwiftUI / Metal):** `GlassomTokens.swift` · `GlassomUI.swift` · `GlassomUI.metal`(`glassomUI`/`glassomSlider`/`glassomSwitch`) · `GlassomSwiftUIKit.swift` 10개 `glassomUI` 인자 순서·타입, 토큰 1:1 정적 일치 및 `check-native.mjs` 검사 완료. 실물 Xcode 빌드 및 iPhone/macOS 렌더링은 Apple 기기 환경에서 추후 확인한다.
