# 웹에서 시작하기

[독립 예제](../assets/demo/index.html)는 홈, 할 일, 빛 실험, 설정, 드래그 가능한 풍경 화면을 포함한다. [웹 렌더러](../assets/web/glassomui.js)와 [공통 CSS](../assets/web/glassomui.css)는 외부 패키지와 네트워크 없이 동작한다.

## 실행

`SKILL.md` 폴더에서 Python 3.9 이상으로 실행한다. 대상 파일이나 기존 프로젝트의 폴더를 덮어쓰지 않는다.

```sh
python3 scripts/export.py demo ../glassomui-demo.html
python3 scripts/export.py prism ../GlassomUI-Prism.html
python3 scripts/export.py web ../glass-example/glass
python3 scripts/export.py fonts ../glass-example/fonts
```

첫 번째 명령은 예시 일러스트, 글꼴, 스타일, 스크립트를 HTML 안에 넣는다. 파일을 직접 열 때는 이 버전을 쓴다. 원본 `assets/demo/index.html`은 브라우저의 로컬 파일 정책에 따라 옆 폴더의 사진을 캔버스에 그릴 수 없다. 개발 중에는 `assets`를 루트로 로컬 서버를 실행한 뒤 `/demo/`에 접속한다. `#showcase`를 붙이면 풍경 화면에서 시작한다.

다음 두 명령으로 웹 파일과 예제용 한글 글꼴을 내보낸다. 자체 글꼴이 있는 제품에서는 글꼴 내보내기와 아래의 글꼴 링크를 생략한다. 다음을 `../glass-example/index.html`에 저장하면 바로 실행할 수 있다.

```html
<!doctype html>
<html lang="ko">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>책장</title>
<link rel="stylesheet" href="./fonts/pretendard.css">
<link rel="stylesheet" href="./glass/glassomui.css">
<style>
  body { margin: 0; font: 16px/1.5 "Pretendard Variable",system-ui,sans-serif; }
  #shelf { padding: 24px 16px; min-height: 100svh; box-sizing: border-box; }
  article { max-width: 440px; margin: 12vh auto; padding: 22px; }
  h1 { margin: 0 0 18px; font-size: 24px; }
  [data-xg-tabs] { display: flex; background: var(--xg-border); padding: 5px; }
  button { flex: 1; min-height: 44px; font: inherit; border: 0; background: none; border-radius: 99px; }
  .amount { display: flex; justify-content: space-between; margin: 20px 0 8px; }
</style>
<main id="shelf">
  <article data-xg-pane>
    <h1>책장</h1>
    <div role="group" data-xg-tabs aria-label="책 분류">
      <button type="button" data-xg-action aria-pressed="true">읽는 중</button>
      <button type="button" data-xg-action aria-pressed="false">완독</button>
    </div>
    <p id="result" aria-live="polite">읽는 중 3권</p>
    <div class="amount">
      <label for="veil">유리 불투명도</label>
      <output for="veil" data-xg-output aria-hidden="true">50%</output>
    </div>
    <div data-xg-opacity>
      <input id="veil" type="range" min="0" max="100" step="1" value="50">
    </div>
  </article>
</main>
<script src="./glass/glassomui.js"></script>
<script>
  const root = document.querySelector('#shelf');
  const ui = GlassomUI.mount(root, {theme: 'dark', opacity: 50, background: 'azure'});
  const buttons = [...root.querySelectorAll('[data-xg-tabs] > button')];
  buttons.forEach((button, index) => {
    button.onclick = () => {
      for (const peer of buttons) peer.setAttribute('aria-pressed', String(peer === button));
      root.querySelector('#result').textContent = ['읽는 중 3권', '완독 8권'][index];
    };
  });
</script>
</html>
```

이것은 파일 한 장으로 따라 할 수 있는 예시다. 콘텐츠 보안 정책이 인라인 코드를 제한하는 사이트는 CSS와 초기화 코드를 각자의 정적 파일로 옮긴다. WebGL 2를 쓸 수 없는 브라우저에서는 재질의 변위 이미지에 `data:` 이미지 허용이 필요하다. 사진 선택 기능은 `blob:` 이미지, 예제의 내장 글꼴은 `data:` 글꼴을 쓴다. 사이트 정책을 일괄 완화하지 않는다.

## Prism으로 곡률과 동작 비교하기

`GlassomUI-Prism.html`은 별도 서버나 외부 스크립트 없이 열 수 있다. 처음에는 모서리가 둥근 유리판을 보여 준다. 주소 끝에 `#capsule`, `#circle` 또는 `#home`을 붙여 다른 장면을 바로 연다. 손잡이에서 방향키와 Home을 쓰거나 유리를 끌어 위치를 바꾼다. 화면 탭의 불투명도와 사진 선택으로 같은 모양을 다른 배경에서 시험한다. 내 사진과 조작 상태는 현재 페이지 안에서만 다룬다.

[Prism 시안 소스](../assets/prism/)는 일식 전환, 4도형 곡률 비교, 위치 고정, 윤곽선 추적 TIR 테두리 전도, 가장자리(`d = 0`)까지 균일한 불투명도와 색수차 분리 시험을 위한 독립 예제다. 앱에 붙일 파일은 `export.py web`으로 내보낸다. `GlassomUI.mount`가 호스트의 레이아웃과 배경에 같은 4도형 주 광선과 광도파관 규칙을 적용한다. 밝은 테마에서도 배경이 탁하게 흐려지지 않도록 `SOFT 2.35px`의 절제된 흐림 곡선을 쓰며 무채색 선의 과도한 색 분리를 제한한다.

## 사진 위의 유리

[STILL](../assets/gallery/index.html)은 유리를 끌고 눌러 모양을 바꾸는 반응형 갤러리다. 키보드로 초점을 맞추고 방향키로 이동한다. Shift를 함께 누르면 네 배씩 움직인다. Enter나 스페이스바로 모양을 바꾼다. 불투명도는 사진 속 윤곽이 잘 보이도록 28%에서 시작한다.

```sh
python3 scripts/export.py gallery ../STILL.html
python3 scripts/export.py gallery ../STILL-photos.html --photos ../photos
```

첫 명령은 기본 일러스트 세 장을 담는다. **내 사진**은 현재 탭에서만 유지된다. 두 번째 명령은 `mountain.jpg`, `city.jpg`, `forest.jpg` 세 파일의 원본과 메타데이터를 HTML에 포함한다. 배포할 때는 공유할 수 있는 자료만 쓴다. 릴리스와 같은 원본이면 파일의 SHA-256을 대조해 촬영자와 링크를 붙인다. 다른 원본의 출처는 배포자가 표시한다.

## 연결 규약

| 표시할 요소 | 연결 방법 |
| --- | --- |
| 카드 | `data-xg-pane`과 동일한 네 모서리 반경. 캡슐은 `data-xg-pane="pill"`, 정사각 원은 `data-xg-pane="circle"`. 판에 별도 불투명 배경을 덮으면 굴절이 가려진다. 글자가 많은 판의 명암 보정을 더 진하게 하려면 `--xg-shade`에 0~1의 최소 농도를 준다. |
| 하단 메뉴, 모달 | `data-xg-float` 또는 `data-xg-float="pill"`. 평소 위치를 CSS로 정하고 콘텐츠만 스크롤하게 한다. `dialog`의 바깥 레이어는 `overflow:clip`, 내부 본문은 `overflow:auto`가 적합하다. |
| 선택 렌즈 | `data-xg-tabs`의 직계 자식 하나에 `aria-current="page"`, `aria-pressed="true"` 또는 `aria-selected="true"`를 둔다. 실제 선택, URL, 방향키, 패널 교체는 앱이 처리한다. 렌즈는 상태를 읽기만 한다. WebGL 2에서는 라이브러리의 배경과 유리만 굴절시킨다. 렌즈 뒤에 앱이 따로 그린 그림은 휘지 않는다. |
| 스위치 | `<button type="button" data-xg-switch role="switch" aria-checked="false" aria-label="알림"></button>`. 앱의 성공한 상태에 맞춰 `aria-checked`를 갱신한다. 긴 이름은 외부에 두고 `aria-labelledby`로 연결한다. |
| 불투명도 | `data-xg-opacity`의 직계 자식으로 0~100, 간격 1인 입력 하나. `data-xg-output`을 백분율에 붙인다. 같은 루트의 모든 입력이 동기화된다. 설정은 앱이 저장한다. |
| 강조 | `data-xg-action`을 누르는 요소 자체에 붙인다. `::after`가 비어 있어야 한다. 콘텐츠를 별도 포인터 영역으로 만들지 않는다. |

`GlassomUI.mount(root, options)`는 연결된 HTML 요소마다 한 번 호출한다. 기본값은 `{opacity:50, theme:'auto', background:'azure', motion:true, contrast:false, local:false}`다. `theme`은 `auto`, `light`, `dark` 중 하나다. `local`은 마운트할 때만 정한다.

- `ui.update({opacity:35})`는 다음 프레임을 예약한다. `ui.transition({theme:'light'}, button)`은 버튼이나 포인터 위치에서 새 배경을 펼친다. 밝기만 바꿀 때는 `theme`만 전달한다. `background`를 다시 넘기면 배경이 바뀐 것으로 처리해 준비된 장면을 폐기한다. 중간에 스크롤하거나 다시 전환하면 이전 화면을 정리한다.
- `ui.refresh()`는 다음 프레임에 좌표를 갱신한다. `ui.render()`는 현재 프레임에 즉시 그린다. 위치만 변하는 CSS 애니메이션으로 판을 옮길 때는 진행 중 매 프레임 `render()`를 호출한다. WebGL 2에서는 시작한 뒤 `refresh()`를 한 번 부르면 끝날 때까지 따라간다. 조작부의 렌즈는 무엇이 옮기든 스스로 따라간다. 다만 스타일시트를 교체해 투명도만 바꾸는 것처럼 자리도 DOM도 그대로인 변경은 알 수 없으므로 `refresh()`를 부른다. 유리가 그려진 `.xg-surface`를 다른 캔버스로 복사할 때도 바로 앞에서 `render()`를 부른다. 화면에 표시된 뒤에는 비어 있을 수 있다. 일반적인 크기, 선택, 스크롤, 노드 변경은 자동 감지한다.
- `ui.invalidate()`는 원본 사진, 캔버스 또는 그리기 콜백의 콘텐츠가 바뀌었을 때 쓴다. 정지 배경은 다시 그릴 필요가 없다. 표면만 이동하면 `refresh()`로 충분하다.
- `ui.opacity`는 현재 값, `ui.engine`은 `webgl2`, `canvas2d` 또는 `basic`, `ui.motion`은 시스템 설정을 반영한 동작 허용 여부다. 최종 표시 상태는 루트의 `data-xg-render`에서 `lens` 또는 `solid`로 구분한다.
- `ui.destroy()`는 이벤트와 관찰자, 생성 레이어, 전환, 공유 필터 참조와 렌더링 자원을 정리한다. 마운트한 컴포넌트가 해제될 때 부른다. 기존 애플리케이션의 데이터와 이벤트는 호스트가 관리한다.

## 배경 연결

```js
// 같은 출처의 사진을 쓰는 예
const photo = new Image();
photo.src = '/assets/skyline.webp';
await photo.decode();
ui.transition({background:photo}, document.querySelector('#choosePhoto'));

// 호스트가 그리는 장면을 공유하는 예
ui.update({
  background(g, width, height, light) {
    g.fillStyle = light ? '#e9f3ff' : '#10254c';
    g.fillRect(0, 0, width, height);
    g.drawImage(sceneCanvas, 0, 0, width, height);
  }
});
// 원본을 새로 그린 직후에만 호출
ui.invalidate();
```

사진과 캔버스는 중앙에 맞춰 채운다. `HTMLImageElement`, `HTMLCanvasElement`, `ImageBitmap`을 받을 수 있다. 다른 출처의 영상은 정식으로 교차 출처 읽기가 허용되는 경우에만 연결한다. 오류가 나면 기존 배경을 유지하거나 `ui.update({background:'graphite'})`로 복원한다. 루트의 `xg-error` 이벤트에서 그리기 오류를 확인할 수 있다. 콜백은 CSS 픽셀을 사용하며 비동기 처리를 끝낸 뒤 동기적으로 그린다.

고정 UI 전체는 기본 모드가 적합하다. 페이지 일부만 쓰면 크기가 제한된 컨테이너에 `local:true`를 지정한다. 고정 캔버스의 조상에 별도의 transform, filter 또는 격리된 스크롤을 두는 경우 이 모드를 검토한다. 루트를 서로 중첩하지 않는다. 카드 안의 카드는 반투명 강조만 받는다. 떠 있는 시트는 같은 루트의 별도 형제로 둔다.

React와 Vue 등에서는 클라이언트의 DOM 배치가 끝난 뒤 마운트하고, 라이브러리가 추가한 캔버스와 장식 노드를 재조정하지 않는 안정적인 래퍼를 사용한다. 목록의 키는 앱에서 관리한다. Shadow DOM, 다른 문서, 임의 웹뷰 또는 외부 iframe의 픽셀은 자동으로 읽지 않는다. 배경을 소유할 수 없으면 표준 브라우저 재질로 동작을 유지한다.

## 스크롤과 테마 전환 (3.2.0 · 120fps / ≤ 10ms 파이프라인)

- WebGL 2는 화면 화소에서 직접 4도형(`slab`·`squircle`·`capsule`·`disk`) 광선의 출발점을 구하고, 카드의 평면 중앙은 2-tap `flat` 셰이더로 분리해 그린다. `SOFT`·`LIGHT` 텍스처에는 4레벨 하드웨어 밉맵을 1회 생성해 삼각함수 없는 `contourAt()` TIR 테두리 광도파관을 저비용으로 계산한다. 배경, 판의 평면, 곡면을 각각 한 번에 묶어 그리고 손잡이와 선택 렌즈의 굴절도 함께 그린다. 위치나 장면, 농도가 달라질 때만 장면 전체를 다시 그리고 정지한 화면에서는 멈춘다. Canvas 2D 대체 경로(`RasterLens`)도 동일한 4도형 `tracePane`과 `probeRim`으로 픽셀 정합을 맞춘다.
- **프레임당 한 번의 스타일 계산과 범위를 좁힌 CSS 변수:** 한 프레임에 바꿀 스타일을 모두 쓴 뒤 좌표를 한 번에 읽는다. 등록 요소별 `borderRadius`·`visibility`·클라이언트 크기를 캐시해 스크롤·드래그 중 `getComputedStyle()`을 되풀이하지 않는다. 불투명도가 이어서 바뀌는 동안에는 `--xg-veil`, `--xg-frost`, `--xg-legibility`를 등록된 유리 요소에만 쓰고 루트에는 멈춘 뒤 한 번 쓴다. 손잡이를 누른 채 멈춰도 쓴다. `[data-xg-opacity]`에는 `contain: style`을 적용한다.
- **명암 보정은 판의 CSS 배경으로 입힌다.** 손잡이를 누르고 있거나 불투명도가 이어서 바뀌는 동안에는 기본 판의 보정만 `::before` 레이어로 나누고 투명도를 바꿔 글자를 다시 칠하지 않게 한다. 그동안 판의 `--xg-legibility`는 그대로 두었다가 손을 떼고 멈추면 CSS 배경으로 되돌린다. 배경이나 `::before`를 직접 정한 판, 배경색에 전환을 건 판, 테두리나 안쪽 그림자가 있는 판, 기울였거나 안에서 스크롤되는 판은 계속 CSS 배경으로 칠한다. `transition: all`도 배경색에 전환을 거는 것이므로 `transform`처럼 필요한 속성만 적는 편이 가볍다. 보정만 진하게 할 때는 배경을 바꾸지 말고 `--xg-shade`를 쓰는 편이 가볍다.
- 판 안에서 스크롤되는 조작부(시트의 본문, 스크롤되는 상자)와 판 없이 배경에 바로 놓은 조작부는 빠르게 스크롤하는 동안 굴절이 옅어졌다가 멈추면 돌아온다. 캔버스가 스크롤보다 한 프레임 늦어 어긋나 보이는 것을 막기 위한 동작이다. 판과 함께 움직이거나 화면에 고정된 조작부는 옅어지지 않는다. `local:true`인 영역은 캔버스가 페이지와 함께 움직이므로 페이지를 스크롤해도 옅어지지 않는다.
- **이중 테마 GPU 캐시 & 순수 WebGL 리플 전환:** `HTMLImageElement`는 디코딩한 뒤 전달한다. WebGL 2에서는 원본을 GPU에 한 번 올리고 `themeSlots[0..1]`에 라이트/다크 텍스처를 캐시(4.5MP 이하 화면은 유휴 시간에 반대 테마 1회 사전 준비)하며 `lightKey`를 분리해 테마 전환 시 `RAW → LIGHT` 재블러를 건너뛴다. `transition()`은 2D `ghost` 캔버스와 동기 `drawImage(webgl)` 리드백 대신 `gl.copyTexSubImage2D`와 GPU `rippleFrag` 셰이더로 0-readback 리플 전환을 수행한다. 전환 중에 조작부가 움직이면 새 장면을 다시 그려 렌즈가 따라가게 한다. 같은 이미지 요소나 캔버스 픽셀을 직접 바꾼 뒤에는 `ui.invalidate()`를 부른다. `ImageBitmap`은 배경으로 쓰는 동안 `close()`하지 않으며, 그래픽 컨텍스트가 복구되면 원본을 다시 읽는다.
- 스크롤과 드래그 중에도 원본 사진과 반사, 손잡이를 같은 배율로 유지한다. 앱이 제공한 움직이는 배경을 매 프레임 다시 읽어야 한다면 매번 `invalidate()`하고 실제 표시 간격을 측정한다. 정적 사진과 동영상은 처리 비용이 다르다.
- 탭을 숨길 때 선택 렌즈의 `hidden`을 반복해서 쓰지 않는다. 렌더러가 만든 자식의 속성 변경은 앱 레이아웃 변경으로 세지 않는다. 애니메이션이 끝나고 화면이 정지하면 렌더링도 멈춰야 한다.
- 모달이 열릴 때 스크롤바가 사라지면 캔버스의 너비까지 바뀔 수 있다. 기존 세로 스크롤바가 차지하던 폭을 유지할 때만 `scrollbar-gutter: stable`을 적용한다. [예제 코드](../assets/demo/demo.js)의 `open` 함수와 [예제 CSS](../assets/demo/demo.css)를 참고한다.

## 검사

```sh
# Playwright와 Chromium이 준비된 프로젝트에서 실행한다.
node /path/to/glassomui/scripts/check.mjs
# 이미 내보낸 파일이 있다면 경로를 추가한다.
node /path/to/glassomui/scripts/check.mjs /path/to/glassomui-demo.html
```

`PLAYWRIGHT_MODULE`로 Playwright 또는 playwright-core 모듈 경로를, `CHROMIUM_PATH`로 Chromium 실행 파일을 지정할 수 있다. `REQUIRE_WEBGL=1`이면 기본 경로가 WebGL 2를 쓰지 못할 때 실패한다. 최종 점검은 제품의 실제 브라우저에서 [광학 검사](optics.md)를 반복한다.
