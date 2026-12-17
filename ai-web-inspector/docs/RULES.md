# 검수 규칙 (RULES)

검수 로직은 **Rule 단위**로 독립되어 있습니다. 엔진(`server/src/modules/rules/engine.ts`)은 규칙 목록을 순회하며 실행할 뿐이므로, 규칙을 추가·삭제·활성화·비활성화할 때 엔진·API·화면을 수정할 필요가 없습니다.

## 판정 상태

| 상태 | 의미 | 점수 반영 |
| --- | --- | --- |
| 오류 (`error`) | 표준·접근성 기준 위반이 확실한 문제 | 0점 |
| 주의 (`warning`) | 문제일 가능성이 높거나 품질 저하 요인 | 0.5점 |
| 권장 (`info`) | 페이지 성격에 따라 필수가 아닌 권장사항 (SEO 등) | 제외 |
| 통과 (`pass`) | 문제 없음 | 1점 |
| 수동 확인 (`manual`) | 자동으로 단정할 수 없어 사람이 확인해야 함 | 제외 |
| 해당 없음 (`skipped`) | 적용 대상이 아니거나 데이터 수집 실패로 판정 불가 | 제외 |

종합 점수 = (통과 + 주의×0.5) ÷ (통과 + 주의 + 오류) × 100

## 판정 근거 (source)

| 값 | 설명 |
| --- | --- |
| 원본 HTML | 서버가 받은 응답 본문을 **브라우저 보정 전** 그대로 분석 (닫히지 않은 태그, 잘못된 중첩, 중복 속성, DOCTYPE 등). 줄 번호 제공 |
| 렌더링 DOM | JavaScript 실행 후의 DOM (스크립트가 만든 요소 포함) |
| 해상도별 렌더링 | 320 / 375 / 390 / 768 / 1280 / 1920px 각각에서 측정한 레이아웃 |
| 네트워크/콘솔 | 브라우저의 요청·응답, 콘솔 메시지, 런타임 오류, 서버측 링크 확인 결과 |
| axe-core | axe-core 4.x 실행 결과 (WCAG 2.0/2.1/2.2 A·AA + best-practice 태그) |

## 규칙 목록

### HTML 구조 (`html`)

| ruleId | 이름 | 기본 등급 | 판정 근거 | 예외 조건 |
| --- | --- | --- | --- | --- |
| `html/doctype` | DOCTYPE 선언 | 오류 | 원본 HTML | - |
| `html/lang` | html lang 속성 | 오류 | 원본 HTML | - |
| `html/charset` | 문자 인코딩(charset) 선언 | 주의 | 원본 HTML | HTTP Content-Type 헤더로 인코딩을 지정한 경우에도 문서 내 선언을 권장하므로 주의로 표시합니다. |
| `html/duplicate-id` | 중복 ID | 오류 | 원본 HTML | SVG <defs> 내부처럼 화면에 영향이 없는 경우도 표준 위반이므로 동일하게 보고합니다. |
| `html/unclosed-tag` | 닫히지 않은 태그 | 오류 | 원본 HTML | 닫는 태그 생략이 허용된 요소(li, p, td, option 등)와 void 요소(img, br 등)는 제외합니다. |
| `html/nesting` | 잘못된 태그 중첩 | 오류 | 원본 HTML | SVG/MathML 내부, a·ins·del 처럼 부모의 콘텐츠 모델을 따르는(transparent) 요소는 제외합니다. |
| `html/invalid-attribute` | 잘못된 HTML 속성 | 주의 | 원본 HTML | data-*, aria-*, 프레임워크 전용 속성과 커스텀 엘리먼트는 검사하지 않습니다. ARIA 속성은 접근성 검수에서 다룹니다. |
| `html/heading-order` | heading 계층 구조 | 주의 | 렌더링 DOM | 하위 단계에서 상위 단계로 돌아가는 것(h4 → h2)은 정상입니다. hidden 속성이 있는 제목은 제외합니다. |
| `html/deprecated-tag` | deprecated 태그 사용 | 주의 | 원본 HTML | - |
| `html/empty-link-button` | 빈 링크 및 빈 버튼 | 오류 | 렌더링 DOM | 이미지 alt, aria-label, aria-labelledby, title, SVG <title> 로 이름이 제공되면 통과합니다. aria-hidden, hidden, inert, display:none 등으로 보조기술에 노출되지 않는 요소는 제외합니다. |
| `html/semantic` | 시맨틱 마크업 | 주의 | 원본 HTML | role 과 tabindex 를 함께 지정한 요소는 제외합니다. addEventListener 로 등록한 이벤트는 정적으로 확인할 수 없어 검사 대상이 아닙니다. |

### 웹 접근성 (`a11y`)

| ruleId | 이름 | 기본 등급 | 판정 근거 | 예외 조건 |
| --- | --- | --- | --- | --- |
| `a11y/axe` | axe-core 접근성 검사 | 오류 | axe-core | axe-core 가 판정을 보류(incomplete)한 항목은 오류가 아닌 "수동 확인"으로 표시합니다. options.disable 로 개별 axe 규칙을 끌 수 있습니다. |
| `a11y/manual-keyboard-focus` | 키보드 사용 및 포커스 (수동 확인) | 주의 | 렌더링 DOM | tabindex 오용, 포커스 가능한 요소의 aria-hidden 등 자동 판정이 가능한 부분은 axe-core 항목으로 별도 보고됩니다. |

### 이미지·링크 (`resource`)

| ruleId | 이름 | 기본 등급 | 판정 근거 | 예외 조건 |
| --- | --- | --- | --- | --- |
| `resource/broken-image` | 깨진 이미지 | 오류 | 네트워크/콘솔 | 의도적으로 차단된 요청(검수 보안 정책)은 별도 항목으로 보고합니다. |
| `resource/image-weight` | 이미지 용량 | 주의 | 네트워크/콘솔 | 기준 용량은 프로필 옵션 maxKb (기본 500KB) 로 조정할 수 있습니다. |
| `resource/image-oversized` | 이미지 실제 크기 대비 표시 크기 | 권장 | 렌더링 DOM | 고해상도(2x) 디스플레이 대응을 고려해 표시 크기의 2.5배를 넘고 원본 너비가 1000px 이상인 경우만 보고합니다. SVG 는 제외합니다. |
| `resource/broken-link` | 존재하지 않는 링크 (HTTP 4xx/5xx) | 오류 | 네트워크/콘솔 | 401·403·429 응답과 타임아웃/연결 실패는 자동 검수 차단일 수 있어 "링크 확인 불가" 항목(수동 확인)으로 분리합니다. |
| `resource/link-unverified` | 링크 확인 불가 | 주의 | 네트워크/콘솔 | 자동화된 요청을 차단하는 사이트(SNS, 로그인 필요 페이지 등)는 정상 링크여도 여기에 표시될 수 있습니다. |
| `resource/empty-href` | 빈 href | 주의 | 렌더링 DOM | role="button" 등 역할을 명시한 경우에도 보고하되, 스크립트로 기본 동작을 막았는지는 확인할 수 없습니다. |
| `resource/invalid-anchor` | 잘못된 내부 앵커 | 오류 | 렌더링 DOM | #top, 해시 라우팅(#/path, #!path)은 제외합니다. 스크립트가 나중에 만드는 대상(탭, 레이어)은 오탐일 수 있습니다. |
| `resource/mixed-content` | Mixed Content | 오류 | 렌더링 DOM | a[href] 의 http 링크는 페이지 이동이므로 Mixed Content 가 아닙니다. HTTP 페이지는 검사 대상이 아닙니다. |
| `resource/target-blank-rel` | 새 창 링크의 rel 속성 | 권장 | 렌더링 DOM | 최신 브라우저는 target="_blank" 에 noopener 를 기본 적용하므로 권장사항으로 분류합니다. 같은 도메인 링크는 제외합니다. |
| `resource/failed-resource` | 리소스 로딩 실패 | 오류 | 네트워크/콘솔 | <img> 는 "깨진 이미지", CSS·JS 파일과 API 요청은 JS·네트워크 카테고리에서 보고합니다. 페이지 이동으로 취소된 요청(ERR_ABORTED)은 제외합니다. |

### CSS·반응형 (`responsive`)

| ruleId | 이름 | 기본 등급 | 판정 근거 | 예외 조건 |
| --- | --- | --- | --- | --- |
| `responsive/viewport-meta` | viewport 설정 | 오류 | 렌더링 DOM | 확대 제한(user-scalable=no, maximum-scale)은 접근성(axe-core meta-viewport) 항목에서 보고합니다. |
| `responsive/horizontal-scroll` | 가로 스크롤 발생 | 오류 | 해상도별 렌더링 | 캐러셀·탭 메뉴처럼 overflow 가 hidden/auto/scroll 인 컨테이너 내부 요소, 숨김 요소, aria-hidden 영역은 원인에서 제외합니다. |
| `responsive/offscreen-element` | 화면 영역을 벗어난 요소 | 주의 | 해상도별 렌더링 | 완전히 화면 밖에 있는 요소(오프캔버스 메뉴, 숨김 텍스트), overflow 컨테이너 내부 요소(캐러셀)는 제외합니다. |
| `responsive/clipped-content` | 콘텐츠 잘림 의심 | 주의 | 해상도별 렌더링 | text-overflow: ellipsis, line-clamp 로 의도한 말줄임과 스크롤 영역(auto/scroll)은 제외합니다. 4px 이하의 차이는 무시합니다. 의도된 디자인일 수 있어 "수동 확인"으로 표시합니다. |
| `responsive/overlap` | 요소 간 겹침 의심 | 주의 | 해상도별 렌더링 | 부모-자식 관계, 고정(fixed/sticky) 요소, label 과 입력 요소의 겹침은 제외합니다. 배지·오버레이처럼 의도된 겹침일 수 있어 "수동 확인"으로 표시합니다. |
| `responsive/small-tap-target` | 지나치게 작은 클릭 영역 | 주의 | 해상도별 렌더링 | WCAG 2.5.8 예외를 따릅니다. 문장·코드 블록 안의 인라인 대상, label 이 연결된 체크박스·라디오, 그리고 간격 예외(대상 중심의 지름 24px 원이 다른 대상이나 다른 작은 대상의 원과 겹치지 않음)는 제외합니다. 프로필 옵션 minSize 로 기준을 24보다 낮출 수 있습니다(수집 기준이 24px 이라 더 높게는 설정되지 않습니다). |

### JS·네트워크 (`script`)

| ruleId | 이름 | 기본 등급 | 판정 근거 | 예외 조건 |
| --- | --- | --- | --- | --- |
| `script/tls-certificate` | HTTPS 인증서 설정 | 오류 | 네트워크/콘솔 | HTTP 페이지는 해당 없음입니다. 검수 환경에서 TLS 연결 자체를 하지 못하면 확인하지 못함으로 표시합니다. 만료 임박 기준은 프로필 옵션 expiryWarnDays(기본 14일)로 조정합니다. |
| `script/performance` | 페이지 로딩 성능 | 주의 | 네트워크/콘솔 | 기준: LCP 2.5초, CLS 0.1, FCP 1.8초, TTFB 0.8초 이하가 "좋음"(web.dev). 전송량 기준은 프로필 옵션 maxPageKb(기본 4000KB). 지표를 측정하지 못한 항목은 판정하지 않습니다. 검수 서버에서 한 번 측정한 실험실 값입니다. |
| `script/console-error` | 브라우저 콘솔 오류 | 오류 | 네트워크/콘솔 | "Failed to load resource" 메시지는 네트워크 항목과 중복되므로 제외합니다. |
| `script/console-warning` | 브라우저 콘솔 경고 | 권장 | 네트워크/콘솔 | - |
| `script/runtime-error` | JavaScript 런타임 오류 | 오류 | 네트워크/콘솔 | - |
| `script/asset-load-failed` | CSS 및 JavaScript 파일 로딩 실패 | 오류 | 네트워크/콘솔 | 페이지 이동으로 취소된 요청(ERR_ABORTED)은 제외합니다. |
| `script/api-error` | API 요청 오류 | 오류 | 네트워크/콘솔 | 로그인이 필요한 API 는 비로그인 상태의 검수에서 401/403 을 반환할 수 있습니다. 취소된 요청(ERR_ABORTED)은 제외합니다. |
| `script/request-failed` | 기타 네트워크 요청 실패 | 주의 | 네트워크/콘솔 | 이미지·폰트·미디어, CSS·JS, XHR/fetch, 통계용 beacon(ping) 은 다른 항목에서 다루거나 제외합니다. |
| `script/redirects` | 리다이렉트 정보 | 권장 | 네트워크/콘솔 | 리다이렉트 1회는 정보로만 표시합니다. 3회 이상이면 주의로 표시합니다. |
| `script/load-timeout` | 페이지 로딩 타임아웃 | 오류 | 네트워크/콘솔 | 타임아웃이 발생해도 받은 범위까지는 검수를 계속 진행합니다. |
| `script/blocked-by-policy` | 검수 보안 정책으로 차단된 요청 | 권장 | 네트워크/콘솔 | - |
| `script/blocked-by-environment` | 실행 환경에서 차단되어 확인하지 못한 요청 | 권장 | 네트워크/콘솔 | 상위 프록시를 쓰지 않으면 해당 없음(통과)으로 표시됩니다. 결과는 "수동 확인"으로 나오며 점수에 반영되지 않습니다. |

### SEO·메타 (`seo`)

| ruleId | 이름 | 기본 등급 | 판정 근거 | 예외 조건 |
| --- | --- | --- | --- | --- |
| `seo/title` | title 제공 | 오류 | 렌더링 DOM | - |
| `seo/meta-description` | meta description | 주의 | 렌더링 DOM | 검색 노출이 필요 없는 페이지(관리자, 이벤트 내부 페이지)에서는 필수가 아닙니다. |
| `seo/open-graph` | Open Graph 설정 | 권장 | 렌더링 DOM | 공유될 일이 없는 페이지에서는 필수가 아니므로 권장사항으로 분류합니다. |
| `seo/canonical` | canonical 설정 | 권장 | 렌더링 DOM | 누락은 권장사항이지만, 여러 개 선언되었거나 값이 비어 있으면 주의로 표시합니다. |
| `seo/robots` | robots 설정 | 주의 | 렌더링 DOM | robots 메타가 없으면 기본값(index, follow)이므로 통과입니다. 의도 여부는 자동으로 알 수 없어 "수동 확인"으로 표시합니다. robots.txt 와 X-Robots-Tag 헤더는 검사하지 않습니다. |
| `seo/favicon` | favicon 설정 | 권장 | 렌더링 DOM | <link rel="icon"> 이 없어도 /favicon.ico 가 정상 응답하면 통과합니다. |
| `seo/h1` | h1 제목 구조 | 주의 | 렌더링 DOM | <h1> 이 여러 개인 경우는 HTML 표준상 허용되므로 권장사항으로 표시합니다. 단계 건너뜀은 HTML 구조의 "heading 계층 구조" 항목에서 검사합니다. |

총 48개 규칙 (axe-core 어댑터 1개는 axe 규칙 최대 100개를 개별 결과로 펼침)

> 이 표는 `server/src/modules/rules/definitions/*.ts` 의 메타데이터에서 생성했습니다. 화면에서도 `GET /api/meta` 로 같은 정보를 확인할 수 있습니다.

## 규칙 추가 방법

1. 카테고리에 맞는 파일(`server/src/modules/rules/definitions/<category>.ts`)에 규칙을 정의합니다.

```ts
import { defineRule, occ } from '../helpers.ts';
import { found, skipped, type Rule } from '../types.ts';

const tableCaption = defineRule(
  {
    ruleId: 'html/table-caption',          // 카테고리/이름, 전체에서 유일
    category: 'html',
    name: '표 제목(caption) 제공',
    description: '데이터 표에는 caption 으로 제목을 제공해야 합니다.',
    severity: 'warning',                    // 문제 발견 시 등급
    enabled: true,                          // 프로필에서 지정하지 않을 때의 활성화 여부
    source: 'source',                       // 판정 근거
    appliesTo: '원본 HTML 의 <table>',        // 적용 대상
    exceptions: 'role="presentation" 레이아웃 표는 제외',  // 예외 조건
    guide: { summary: '표 첫 줄에 <caption> 을 추가합니다.', before: '<table>', after: '<table>\n  <caption>월별 이용 금액</caption>' },
    references: ['WCAG 2.2 1.3.1 Info and Relationships (A)'],
  },
  (ctx) => {                                // 검사 조건
    const $ = ctx.$raw ?? ctx.$dom;
    const bad = $('table:not([role="presentation"])').filter((_, el) => $(el).children('caption').length === 0);
    return found(bad.toArray().map((el) => occ($, el, { message: 'caption 이 없습니다.' })));  // 검사 결과
  },
);

export const htmlRules: Rule[] = [/* … */, tableCaption];
```

2. 새 카테고리 파일을 만들었다면 `registry.ts` 의 `allRules` 에 추가합니다.
3. `fixtures/bad/` 에 해당 문제를 넣고, `server/test/inspection.test.ts` 기대값에 추가합니다. `fixtures/good/` 은 여전히 오류 0건이어야 합니다.
4. `npm run check` 로 확인합니다.

### 규칙 작성 지침

- `check` 는 수집된 사실(`ctx.snapshot`, `ctx.$raw`, `ctx.$dom`)만 읽습니다. 규칙 안에서 네트워크 요청이나 브라우저 조작을 하지 않습니다. 새 사실이 필요하면 수집기(`collector/inpage.js`, `collector/session.ts`)에 추가합니다.
- 확신할 수 없으면 `manual(...)` 로 반환합니다. 데이터가 없으면 `skipped(...)` 를 반환합니다. 오탐은 미탐보다 신뢰를 더 많이 잃습니다.
- `found([])` 는 자동으로 통과가 됩니다. 한 규칙이 여러 결과를 내야 하면 배열과 `override` 를 사용합니다 (`a11y.ts` 참고).
- 규칙이 예외를 던져도 엔진이 잡아 `skipped` 로 기록하고 다른 규칙은 계속 실행됩니다.
- 사용자 문구는 한국어, 위치는 가능한 한 `selector`·`line`·`rects`(하이라이트)를 채웁니다. 렌더링 DOM 기준 결과도 원본에서 같은 요소를 하나로 특정할 수 있으면 엔진이 원본 줄 번호를 자동으로 붙입니다.

## 선언형 사용자 정의 규칙 (JSON)

코드를 고치지 않고 기업별 규칙을 추가할 수 있습니다. `server/src/custom-rules/*.json`(또는 `AWI_CUSTOM_RULES_DIR`)에 파일을 두고 서버를 다시 시작하면 규칙 목록에 추가되고, 화면에는 "사용자 정의" 배지가 붙습니다. 프로필에서 다른 규칙처럼 켜고 끄거나 심각도를 바꿀 수 있습니다.

```json
{
  "rules": [
    {
      "ruleId": "custom/privacy-policy-link",
      "category": "html",
      "name": "개인정보처리방침 링크",
      "description": "모든 페이지에 개인정보처리방침 링크가 있어야 합니다.",
      "severity": "error",
      "enabled": false,
      "check": { "type": "required-element", "selector": "a:contains('개인정보처리방침')", "message": "링크를 찾지 못했습니다." },
      "guide": { "summary": "푸터에 링크를 추가합니다.", "after": "<a href=\"/privacy\">개인정보처리방침</a>" },
      "references": ["개인정보 보호법 제30조"]
    }
  ]
}
```

| 필드 | 설명 |
| --- | --- |
| `ruleId` | `custom/` 로 시작, 영소문자·숫자·`-`. 기본 규칙·다른 사용자 정의 규칙과 겹치면 안 됩니다 |
| `category` | `html`, `a11y`, `resource`, `responsive`, `script`, `seo` 중 하나 |
| `severity` | `error`, `warning`, `info` |
| `enabled` | 기본 활성화 여부 (생략 시 true). 예시 파일의 규칙은 모두 false 이고 `finance` 예시 프로필에서 일부를 켭니다 |
| `check.type` | 아래 검사 유형 중 하나 |
| `check.selector` | 검사할 요소의 CSS selector (Cheerio 기준, `:contains()` 사용 가능) |
| `check.target` | `dom`(렌더링 DOM, 기본) 또는 `source`(원본 HTML, 줄 번호 표시) |
| `check.message` | 발견 항목에 표시할 문구 (생략 시 기본 문구) |

| 검사 유형 | 의미 | 추가 필드 |
| --- | --- | --- |
| `forbidden-element` | selector 에 해당하는 요소가 있으면 발견 | - |
| `required-element` | 해당 요소가 `min` 개(기본 1) 미만이면 발견 | `min` |
| `required-attribute` | 해당 요소에 속성이 없거나, `pattern` 이 있으면 값이 정규식과 맞지 않을 때 발견 | `attribute`, `pattern`, `flags` |
| `forbidden-text` | 해당 요소의 텍스트에 정규식이 나오면 발견 | `pattern`, `flags` |

- 정해진 검사 유형만 지원하며 스크립트나 코드를 실행하지 않습니다. 규칙 파일은 서버에 둔 것만 읽고, 검수 요청으로는 받지 않습니다.
- 정규식은 200자 이하, 플래그는 `i`, `m`, `s`, `u` 만 쓸 수 있고, 요소당 텍스트 앞 10,000자에만 적용합니다. 서버 관리자가 작성하는 파일이므로 지나치게 복잡한 정규식(역추적이 많은 패턴)은 피하세요.
- 잘못된 규칙은 서버 로그에 이유를 남기고 건너뜁니다. 나머지 규칙과 서버는 그대로 동작합니다.
- 예시: `server/src/custom-rules/example.json` (개인정보처리방침 링크, 과장 광고 표현, 전화 링크 형식)

## 검수 프로필 (기업별 규칙)

`server/src/profiles/*.json` 파일 하나가 프로필 하나입니다. 서버 시작 시 자동으로 읽어 화면의 "검수 프로필" 목록에 표시합니다.

```json
{
  "id": "acme",
  "name": "ACME 사 퍼블리싱 가이드",
  "description": "ACME 사 기준: 이미지 300KB 이하, 새 창 링크 rel 필수",
  "extends": "general",
  "rules": {
    "resource/target-blank-rel": { "severity": "error" },
    "resource/image-weight": { "options": { "maxKb": 300 } },
    "seo/open-graph": { "enabled": false },
    "a11y/axe": { "options": { "disable": ["region"] } }
  }
}
```

- `extends` 로 다른 프로필을 상속하며, 자식 설정이 부모를 덮어씁니다.
- `enabled` (켜기/끄기), `severity` (`error`/`warning`/`info`), `options` (규칙별 옵션)를 지정할 수 있습니다.
- 알 수 없는 ruleId 는 경고만 출력하고 무시합니다.

현재 제공 프로필: `general` (범용), `a11y-focus` (웹 접근성 집중), `finance` (금융권 예시 — 실제 기관 가이드로 조정 필요).

### 규칙 옵션

| ruleId | 옵션 | 기본값 |
| --- | --- | --- |
| `resource/image-weight` | `maxKb` 이미지 용량 기준 | 500 |
| `responsive/small-tap-target` | `minSize` 최소 터치 영역(px) | 24 |
| `script/tls-certificate` | `expiryWarnDays` 만료 임박으로 볼 남은 일수 | 14 |
| `script/performance` | `maxPageKb` 전체 전송량 기준(KB) | 4000 |
| `a11y/axe` | `disable` 끌 axe 규칙 id 목록 | [] |
