/** A. HTML 구조 검수 규칙 */
import type { Occurrence } from '../../../../../shared/types.ts';
import { defineRule, occ, occFromRef, preferRaw, requireRaw, truncate } from '../helpers.ts';
import { analyzeSource, type SourceIssue } from '../sourceAnalysis.ts';
import { found, pass, type Rule } from '../types.ts';

const fromIssue = (i: SourceIssue): Occurrence => ({ message: i.message, html: i.html, line: i.line, column: i.column });

const doctype = defineRule(
  {
    ruleId: 'html/doctype',
    category: 'html',
    name: 'DOCTYPE 선언',
    description: '문서 첫머리에 <!DOCTYPE html> 선언이 있어야 표준 모드로 렌더링됩니다.',
    severity: 'error',
    enabled: true,
    source: 'source',
    appliesTo: '원본 HTML 문서의 시작 부분',
    guide: {
      summary: '문서 맨 첫 줄에 <!DOCTYPE html> 을 선언합니다.',
      before: '<html lang="ko">\n<head>…',
      after: '<!DOCTYPE html>\n<html lang="ko">\n<head>…',
    },
    references: ['HTML Living Standard §13.1.1 The DOCTYPE'],
  },
  (ctx) =>
    requireRaw(ctx, (_$, raw) => {
      const head = raw.replace(/^\uFEFF/, '').replace(/^(\s|<!--[\s\S]*?-->)*/, '');
      if (/^<!doctype\s+html/i.test(head)) {
        return ctx.snapshot.dom.compatMode === 'BackCompat'
          ? found([{ line: 1, message: 'DOCTYPE 은 있지만 브라우저가 호환(Quirks) 모드로 렌더링했습니다. 구형 DOCTYPE 인지 확인하세요.', html: truncate(head.split('\n')[0]) }])
          : pass();
      }
      return found([{ line: 1, message: 'DOCTYPE 선언이 없습니다. 브라우저가 호환(Quirks) 모드로 렌더링합니다.', html: truncate(head.split('\n')[0]) }]);
    }),
);

const lang = defineRule(
  {
    ruleId: 'html/lang',
    category: 'html',
    name: 'html lang 속성',
    description: '<html> 요소에 문서의 주 언어를 lang 속성으로 지정해야 합니다.',
    severity: 'error',
    enabled: true,
    source: 'source',
    appliesTo: '<html> 요소',
    guide: { summary: '<html> 에 문서 언어에 맞는 lang 값을 지정합니다.', before: '<html>', after: '<html lang="ko">' },
    references: ['WCAG 2.2 3.1.1 Language of Page (A)', 'KWCAG 2.2 7.1.1 기본 언어 표시'],
  },
  (ctx) => {
    const $ = preferRaw(ctx);
    const html = $('html').first();
    const value = (html.attr('lang') ?? '').trim();
    if (value) return pass();
    // 스크립트로 lang 을 넣는 경우는 렌더링 DOM 기준으로 통과 처리
    if ((ctx.snapshot.dom.lang ?? '').trim()) return pass('원본에는 없지만 스크립트가 lang 을 설정했습니다.');
    const el = html.get(0);
    return found([el ? occ($, el, { html: '<html>', message: 'lang 속성이 없거나 비어 있습니다.' }) : { message: '<html> 요소에 lang 속성이 없습니다.' }]);
  },
);

const charset = defineRule(
  {
    ruleId: 'html/charset',
    category: 'html',
    name: '문자 인코딩(charset) 선언',
    description: '<head> 안에 <meta charset> 으로 문자 인코딩을 선언해야 합니다.',
    severity: 'warning',
    enabled: true,
    source: 'source',
    appliesTo: '원본 HTML 의 <head>',
    exceptions: 'HTTP Content-Type 헤더로 인코딩을 지정한 경우에도 문서 내 선언을 권장하므로 주의로 표시합니다.',
    guide: { summary: '<head> 의 가장 앞쪽에 <meta charset="utf-8"> 을 추가합니다.', after: '<head>\n  <meta charset="utf-8">' },
    references: ['HTML Living Standard §4.2.5.4 Specifying the document\'s character encoding'],
  },
  (ctx) =>
    requireRaw(ctx, ($) => {
      if ($('meta[charset]').length > 0) return pass();
      const legacy = $('meta').filter((_, el) => /content-type/i.test($(el).attr('http-equiv') ?? '') && /charset=/i.test($(el).attr('content') ?? ''));
      if (legacy.length > 0) return pass('http-equiv="Content-Type" 방식으로 선언되어 있습니다.');
      return found([{ message: '<meta charset> 선언을 찾지 못했습니다.' }]);
    }),
);

const duplicateId = defineRule(
  {
    ruleId: 'html/duplicate-id',
    category: 'html',
    name: '중복 ID',
    description: 'id 값은 문서 안에서 유일해야 합니다. 중복되면 label 연결, 앵커 이동, 스크립트 동작이 잘못될 수 있습니다.',
    severity: 'error',
    enabled: true,
    source: 'source',
    appliesTo: 'id 속성을 가진 모든 요소 (원본 HTML + 렌더링 DOM)',
    exceptions: 'SVG <defs> 내부처럼 화면에 영향이 없는 경우도 표준 위반이므로 동일하게 보고합니다.',
    guide: {
      summary: '중복된 id 를 서로 다른 값으로 바꾸거나, 반복 요소에는 class 를 사용합니다.',
      before: '<div id="banner">…</div>\n<div id="banner">…</div>',
      after: '<div id="banner-main">…</div>\n<div id="banner-sub">…</div>',
    },
    references: ['HTML Living Standard §3.2.6.1 The id attribute', 'WCAG 2.0 4.1.1 Parsing (참고)'],
  },
  (ctx) => {
    const occurrences: Occurrence[] = [];
    const reported = new Set<string>();
    for (const [$, label] of [
      [ctx.$raw, '원본'],
      [ctx.$dom, '렌더링 DOM'],
    ] as const) {
      if (!$) continue;
      const groups = new Map<string, any[]>();
      $('[id]').each((_, el) => {
        const id = $(el).attr('id') ?? '';
        if (!id) return;
        if (!groups.has(id)) groups.set(id, []);
        groups.get(id)!.push(el);
      });
      for (const [id, els] of groups) {
        if (els.length < 2 || reported.has(id)) continue;
        reported.add(id);
        for (const el of els) {
          occurrences.push(occ($, el, { message: `id="${id}" 가 ${els.length}번 사용되었습니다 (${label} 기준).` }));
        }
      }
    }
    return found(occurrences, `중복된 id 값 ${reported.size}종을 발견했습니다.`);
  },
);

const unclosedTag = defineRule(
  {
    ruleId: 'html/unclosed-tag',
    category: 'html',
    name: '닫히지 않은 태그',
    description: '여는 태그와 닫는 태그의 짝이 맞지 않으면 브라우저가 임의로 구조를 보정해 레이아웃이 깨질 수 있습니다.',
    severity: 'error',
    enabled: true,
    source: 'source',
    appliesTo: '원본 HTML 의 모든 태그 (브라우저 보정 전 기준)',
    exceptions: '닫는 태그 생략이 허용된 요소(li, p, td, option 등)와 void 요소(img, br 등)는 제외합니다.',
    guide: {
      summary: '해당 줄의 여는 태그에 대응하는 닫는 태그를 추가하거나, 불필요한 닫는 태그를 제거합니다.',
      before: '<div class="card">\n  <span>내용\n</div>',
      after: '<div class="card">\n  <span>내용</span>\n</div>',
    },
    references: ['HTML Living Standard §13.1.2 Elements (start/end tags)'],
  },
  (ctx) =>
    requireRaw(ctx, (_$, raw) => {
      const a = analyzeSource(ctx.snapshot, raw);
      return found([...a.unclosed, ...a.stray].map(fromIssue));
    }),
);

const nesting = defineRule(
  {
    ruleId: 'html/nesting',
    category: 'html',
    name: '잘못된 태그 중첩',
    description: 'HTML 콘텐츠 모델에 맞지 않는 중첩(예: p 안의 div, a 안의 a, ul 직계의 div)을 검사합니다.',
    severity: 'error',
    enabled: true,
    source: 'source',
    appliesTo: '원본 HTML 의 모든 태그 (브라우저 보정 전 기준)',
    exceptions: 'SVG/MathML 내부, a·ins·del 처럼 부모의 콘텐츠 모델을 따르는(transparent) 요소는 제외합니다.',
    guide: {
      summary: '콘텐츠 모델에 맞게 부모 요소를 바꾸거나(예: p → div) 중첩 구조를 풉니다.',
      before: '<p>\n  <div>내용</div>\n</p>',
      after: '<div>\n  <div>내용</div>\n</div>',
    },
    references: ['HTML Living Standard §3.2.5 Content models'],
  },
  (ctx) => requireRaw(ctx, (_$, raw) => found(analyzeSource(ctx.snapshot, raw).nesting.map(fromIssue))),
);

/** 특정 요소에서만 유효한 속성 */
const ATTR_ALLOWED_ON: Record<string, string[]> = {
  alt: ['img', 'area', 'input'],
  href: ['a', 'area', 'link', 'base', 'use', 'image', 'feimage', 'pattern', 'lineargradient', 'radialgradient', 'textpath', 'mpath', 'animate', 'set', 'animatetransform', 'animatemotion', 'script', 'filter'],
  for: ['label', 'output'],
  placeholder: ['input', 'textarea'],
  target: ['a', 'area', 'form', 'base', 'button', 'input'],
  colspan: ['td', 'th'],
  rowspan: ['td', 'th'],
};
const BUTTON_TYPES = ['submit', 'button', 'reset'];

const invalidAttribute = defineRule(
  {
    ruleId: 'html/invalid-attribute',
    category: 'html',
    name: '잘못된 HTML 속성',
    description: '중복 선언된 속성, 해당 요소에서 쓸 수 없는 속성, 허용되지 않는 속성 값을 검사합니다.',
    severity: 'warning',
    enabled: true,
    source: 'source',
    appliesTo: '원본 HTML 의 요소 속성 (alt, href, for, placeholder, target, colspan/rowspan, button type 등)',
    exceptions: 'data-*, aria-*, 프레임워크 전용 속성과 커스텀 엘리먼트는 검사하지 않습니다. ARIA 속성은 접근성 검수에서 다룹니다.',
    guide: {
      summary: '중복 속성은 하나로 합치고, 요소에 맞지 않는 속성은 제거하거나 올바른 요소로 옮깁니다.',
      before: '<div href="/main" class="a" class="b">이동</div>',
      after: '<a href="/main" class="a b">이동</a>',
    },
    references: ['HTML Living Standard §13.1.2.3 Attributes', 'HTML Living Standard — Attributes index'],
  },
  (ctx) =>
    requireRaw(ctx, ($, raw) => {
      const occurrences: Occurrence[] = analyzeSource(ctx.snapshot, raw).duplicateAttrs.map(fromIssue);
      $('*').each((_, el: any) => {
        if (occurrences.length >= 200 || el.name.includes('-')) return;
        if ($(el).closest('svg, math').length > 0 && el.name !== 'svg') return;
        for (const name of Object.keys(el.attribs ?? {})) {
          const allowed = ATTR_ALLOWED_ON[name];
          if (allowed && !allowed.includes(el.name)) {
            occurrences.push(occ($, el, { message: `"${name}" 속성은 <${el.name}> 요소에서 사용할 수 없습니다 (허용: ${allowed.slice(0, 4).join(', ')}${allowed.length > 4 ? ' 등' : ''}).` }));
          }
        }
        if (el.name === 'button' && el.attribs.type !== undefined && !BUTTON_TYPES.includes(el.attribs.type.toLowerCase())) {
          occurrences.push(occ($, el, { message: `<button> 의 type 값 "${el.attribs.type}" 은 유효하지 않습니다 (submit, button, reset 만 허용).` }));
        }
      });
      return found(occurrences);
    }),
);

const headingOrder = defineRule(
  {
    ruleId: 'html/heading-order',
    category: 'html',
    name: 'heading 계층 구조',
    description: '제목 태그(h1~h6)는 단계를 건너뛰지 않고 순서대로 사용해야 문서 구조를 올바르게 전달합니다.',
    severity: 'warning',
    enabled: true,
    source: 'dom',
    appliesTo: '렌더링 DOM 의 h1~h6',
    exceptions: '하위 단계에서 상위 단계로 돌아가는 것(h4 → h2)은 정상입니다. hidden 속성이 있는 제목은 제외합니다.',
    guide: {
      summary: '건너뛴 단계가 없도록 제목 레벨을 조정합니다. 글자 크기는 CSS 로 조절합니다.',
      before: '<h2>상품 안내</h2>\n<h4>혜택</h4>',
      after: '<h2>상품 안내</h2>\n<h3>혜택</h3>',
    },
    references: ['WCAG 2.2 1.3.1 Info and Relationships (A)', 'WCAG 2.2 2.4.6 Headings and Labels (AA)', 'KWCAG 2.2 5.3.1 제목 제공'],
  },
  (ctx) => {
    const $ = ctx.$dom;
    const occurrences: Occurrence[] = [];
    let prev = 0;
    const headings = $('h1, h2, h3, h4, h5, h6').filter((_, el) => $(el).closest('[hidden], template').length === 0);
    if (headings.length === 0) return { status: 'skipped', cause: '페이지에 제목 태그(h1~h6)가 없습니다.' };
    headings.each((_, el: any) => {
      const level = Number(el.name[1]);
      if (prev > 0 && level > prev + 1) {
        occurrences.push(occ($, el, { message: `h${prev} 다음에 h${level} 이 사용되어 h${prev + 1} 단계를 건너뛰었습니다.` }));
      }
      prev = level;
    });
    return found(occurrences);
  },
);

const DEPRECATED: Record<string, string> = {
  center: 'CSS text-align / flex 정렬',
  font: 'CSS font, color',
  marquee: 'CSS 애니메이션',
  blink: 'CSS 애니메이션',
  big: 'CSS font-size',
  strike: '<s> 또는 <del>',
  tt: '<code> 또는 CSS font-family',
  acronym: '<abbr>',
  applet: '<object> 또는 대체 기술',
  basefont: 'CSS font',
  dir: '<ul>',
  frame: '<iframe>',
  frameset: '<iframe> 또는 CSS 레이아웃',
  noframes: '삭제',
  nobr: 'CSS white-space: nowrap',
  xmp: '<pre><code>',
  plaintext: '<pre>',
};

const deprecatedTag = defineRule(
  {
    ruleId: 'html/deprecated-tag',
    category: 'html',
    name: 'deprecated 태그 사용',
    description: 'HTML 표준에서 폐기된(obsolete) 태그는 브라우저 지원이 보장되지 않으므로 사용하지 않습니다.',
    severity: 'warning',
    enabled: true,
    source: 'source',
    appliesTo: `원본 HTML(수집 실패 시 렌더링 DOM)의 ${Object.keys(DEPRECATED).join(', ')}`,
    guide: { summary: '폐기된 태그를 표준 태그와 CSS 로 대체합니다.', before: '<center><font color="red">공지</font></center>', after: '<p class="notice">공지</p>\n/* .notice { text-align: center; color: red; } */' },
    references: ['HTML Living Standard §16.2 Non-conforming features'],
  },
  (ctx) => {
    const $ = preferRaw(ctx);
    const occurrences: Occurrence[] = [];
    $(Object.keys(DEPRECATED).join(',')).each((_, el: any) => {
      occurrences.push(occ($, el, { message: `<${el.name}> 은 폐기된 태그입니다. 대체: ${DEPRECATED[el.name]}` }));
    });
    return found(occurrences);
  },
);

const emptyLinkButton = defineRule(
  {
    ruleId: 'html/empty-link-button',
    category: 'html',
    name: '빈 링크 및 빈 버튼',
    description: '텍스트, 대체 텍스트, aria-label 이 모두 없는 링크와 버튼은 용도를 알 수 없습니다.',
    severity: 'error',
    enabled: true,
    source: 'dom',
    appliesTo: '렌더링 DOM 의 a[href], button, role="button", input[type=button|submit|reset|image]',
    exceptions: '이미지 alt, aria-label, aria-labelledby, title, SVG <title> 로 이름이 제공되면 통과합니다. aria-hidden, hidden, inert, display:none 등으로 보조기술에 노출되지 않는 요소는 제외합니다.',
    guide: {
      summary: '링크/버튼 안에 텍스트를 넣거나, 아이콘만 있는 경우 aria-label 또는 숨김 텍스트를 제공합니다.',
      before: '<a href="/cart"><i class="ico-cart"></i></a>\n<button class="btn-close"></button>',
      after: '<a href="/cart"><i class="ico-cart" aria-hidden="true"></i><span class="blind">장바구니</span></a>\n<button class="btn-close" aria-label="닫기"></button>',
    },
    references: ['WCAG 2.2 2.4.4 Link Purpose (A)', 'WCAG 2.2 4.1.2 Name, Role, Value (A)', 'KWCAG 2.2 6.4.3 적절한 링크 텍스트'],
  },
  (ctx) => {
    const { links, buttons } = ctx.snapshot.dom;
    const occurrences: Occurrence[] = [];
    for (const l of links) {
      if (l.hrefAttr !== null && !l.name && !l.axHidden) occurrences.push(occFromRef(l, { message: '링크에 텍스트나 대체 텍스트가 없습니다.' }, 1280));
    }
    for (const b of buttons) {
      if (!b.name && !b.axHidden) occurrences.push(occFromRef(b, { message: '버튼에 텍스트나 대체 텍스트가 없습니다.' }, 1280));
    }
    return found(occurrences);
  },
);

const semantic = defineRule(
  {
    ruleId: 'html/semantic',
    category: 'html',
    name: '시맨틱 마크업',
    description: '의미에 맞지 않는 요소 사용(클릭 가능한 div, href 없는 a 버튼, 여백용 br 반복 등)을 검사합니다.',
    severity: 'warning',
    enabled: true,
    source: 'source',
    appliesTo: '원본 HTML(수집 실패 시 렌더링 DOM)의 onclick 속성을 가진 div/span, href 가 없거나 javascript: 인 a, 연속된 br',
    exceptions: 'role 과 tabindex 를 함께 지정한 요소는 제외합니다. addEventListener 로 등록한 이벤트는 정적으로 확인할 수 없어 검사 대상이 아닙니다.',
    guide: {
      summary: '동작을 실행하는 요소는 <button>, 이동하는 요소는 <a href> 를 사용하고, 여백은 CSS 로 처리합니다.',
      before: '<div onclick="openLayer()">자세히 보기</div>\n<a href="javascript:void(0)" onclick="save()">저장</a>',
      after: '<button type="button" onclick="openLayer()">자세히 보기</button>\n<button type="button" onclick="save()">저장</button>',
    },
    references: ['HTML Living Standard §3.2.1 Semantics', 'WCAG 2.2 4.1.2 Name, Role, Value (A)', 'WCAG 2.2 2.1.1 Keyboard (A)'],
  },
  (ctx) => {
    const $ = preferRaw(ctx);
    const occurrences: Occurrence[] = [];
    $('div[onclick], span[onclick], li[onclick], img[onclick], p[onclick], td[onclick]').each((_, el: any) => {
      if (el.attribs.role && el.attribs.tabindex !== undefined) return;
      occurrences.push(occ($, el, { message: `<${el.name}> 에 onclick 이 있지만 키보드로 조작할 수 없습니다. <button> 또는 <a href> 를 사용하세요.` }));
    });
    $('a').each((_, el: any) => {
      const href = el.attribs.href;
      if (href === undefined) {
        if (el.attribs.onclick !== undefined && !el.attribs.role) {
          occurrences.push(occ($, el, { message: 'href 가 없는 <a> 를 버튼처럼 사용하고 있습니다. <button type="button"> 을 사용하세요.' }));
        }
      } else if (/^\s*javascript:/i.test(href)) {
        occurrences.push(occ($, el, { message: 'href="javascript:…" 형태의 링크입니다. 동작 실행은 <button type="button"> 을 사용하세요.' }));
      }
    });
    $('br + br + br').each((_, el: any) => {
      // 사이에 텍스트가 없는 연속 br 만
      const p1 = el.prev;
      const p2 = p1?.prev;
      const blank = (n: any) => n && (n.type === 'tag' ? n.name === 'br' : !String(n.data ?? '').trim());
      if (blank(p1) && blank(p2) && !(el.next && el.next.type === 'tag' && el.next.name === 'br')) {
        occurrences.push(occ($, el, { message: '<br> 을 3번 이상 연속 사용해 여백을 만들고 있습니다. CSS margin/padding 을 사용하세요.' }));
      }
    });
    return found(occurrences);
  },
);

export const htmlRules: Rule[] = [
  doctype,
  lang,
  charset,
  duplicateId,
  unclosedTag,
  nesting,
  invalidAttribute,
  headingOrder,
  deprecatedTag,
  emptyLinkButton,
  semantic,
];
