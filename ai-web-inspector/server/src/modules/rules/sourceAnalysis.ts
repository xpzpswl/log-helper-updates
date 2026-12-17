/**
 * 원본 HTML 을 "작성된 그대로" 토큰 단위로 분석한다.
 * 브라우저/parse5 는 잘못된 마크업을 자동 보정하므로, 닫히지 않은 태그·잘못된 중첩·중복 속성은
 * 보정 전의 토큰 스트림(HTMLHint 의 HTMLParser)으로 확인해야 한다.
 */
import * as htmlhintModule from 'htmlhint';

// htmlhint 는 CommonJS 패키지라 ESM/CJS 실행 환경에 따라 default 유무가 다르다
const { HTMLParser } = ((htmlhintModule as any).default ?? htmlhintModule) as typeof import('htmlhint').default;

export interface SourceIssue {
  line: number;
  column: number;
  message: string;
  html: string;
  tag: string;
}

export interface SourceAnalysis {
  unclosed: SourceIssue[];
  stray: SourceIssue[];
  nesting: SourceIssue[];
  duplicateAttrs: SourceIssue[];
}

const VOID = new Set(['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'param', 'source', 'track', 'wbr']);
/** 닫는 태그를 생략할 수 있는 요소 */
const OPTIONAL_END = new Set(['li', 'p', 'dt', 'dd', 'option', 'optgroup', 'tr', 'td', 'th', 'thead', 'tbody', 'tfoot', 'colgroup', 'caption', 'rb', 'rt', 'rp', 'html', 'head', 'body']);
const IMPLIED_CLOSE: Record<string, string[]> = {
  li: ['li'],
  p: ['p'],
  dt: ['dt', 'dd'],
  dd: ['dt', 'dd'],
  option: ['option'],
  optgroup: ['option', 'optgroup'],
  tr: ['tr', 'td', 'th'],
  td: ['td', 'th'],
  th: ['td', 'th'],
  tbody: ['thead', 'tbody', 'tfoot', 'tr', 'td', 'th'],
  tfoot: ['thead', 'tbody', 'tfoot', 'tr', 'td', 'th'],
  thead: ['thead', 'tbody', 'tfoot', 'tr', 'td', 'th'],
};
const BLOCK = new Set(['address', 'article', 'aside', 'blockquote', 'details', 'div', 'dl', 'fieldset', 'figcaption', 'figure', 'footer', 'form', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'header', 'hr', 'main', 'nav', 'ol', 'p', 'pre', 'section', 'table', 'ul']);
/** 구문(phrasing) 콘텐츠만 담을 수 있는 요소 */
const PHRASING_ONLY = new Set(['span', 'em', 'strong', 'b', 'i', 'u', 'small', 'label', 'abbr', 'cite', 'code', 'q', 'sub', 'sup', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6']);
/** p 요소의 범위를 끊는 경계 요소 */
const P_BOUNDARY = new Set(['td', 'th', 'caption', 'object', 'template', 'button', 'li', 'div', 'section', 'article', 'blockquote', 'svg', 'foreignobject']);
const FOREIGN = new Set(['svg', 'math']);

interface Open {
  tag: string;
  line: number;
  column: number;
  html: string;
}

const cache = new WeakMap<object, SourceAnalysis>();

export function analyzeSource(key: object, rawHtml: string): SourceAnalysis {
  const hit = cache.get(key);
  if (hit) return hit;

  const result: SourceAnalysis = { unclosed: [], stray: [], nesting: [], duplicateAttrs: [] };
  const stack: Open[] = [];
  const parser = new HTMLParser();
  const inForeign = () => stack.some((s) => FOREIGN.has(s.tag));
  const push = (list: SourceIssue[], issue: SourceIssue) => {
    if (list.length < 100) list.push(issue);
  };

  parser.addListener('tagstart', (event: any) => {
    const tag = String(event.tagName).toLowerCase();
    const here = { line: event.line, column: event.col, html: String(event.raw).slice(0, 300), tag };

    // 중복 속성
    const seen = new Set<string>();
    for (const attr of event.attrs ?? []) {
      const name = String(attr.name).toLowerCase();
      if (seen.has(name)) push(result.duplicateAttrs, { ...here, message: `<${tag}> 에 "${name}" 속성이 중복 선언되었습니다.` });
      seen.add(name);
    }

    const foreign = inForeign();
    if (!foreign) {
      // 닫는 태그 생략 규칙 반영
      const closes = IMPLIED_CLOSE[tag];
      if (closes) {
        while (stack.length > 0 && closes.includes(stack[stack.length - 1].tag)) stack.pop();
      }

      const parent = stack[stack.length - 1]?.tag;
      const ancestors = stack.map((s) => s.tag);

      if (BLOCK.has(tag)) {
        // p 안의 블록 요소 (경계 요소를 만나기 전까지의 조상에서 p 탐색)
        for (let i = ancestors.length - 1; i >= 0; i--) {
          if (ancestors[i] === 'p') {
            push(result.nesting, { ...here, message: `<p> 안에는 블록 요소 <${tag}> 를 넣을 수 없습니다. 브라우저가 <p> 를 강제로 닫아 구조가 달라집니다.` });
            break;
          }
          if (P_BOUNDARY.has(ancestors[i])) break;
        }
        if (parent && PHRASING_ONLY.has(parent)) {
          push(result.nesting, { ...here, message: `<${parent}> 안에는 블록 요소 <${tag}> 를 넣을 수 없습니다 (구문 콘텐츠만 허용).` });
        }
      }
      if (tag === 'a' || tag === 'button') {
        const outer = ancestors.findLast((a) => a === 'a' || a === 'button');
        if (outer) push(result.nesting, { ...here, message: `<${outer}> 안에 대화형 요소 <${tag}> 를 중첩할 수 없습니다.` });
      } else if (['input', 'select', 'textarea'].includes(tag) && ancestors.includes('button')) {
        push(result.nesting, { ...here, message: `<button> 안에 폼 컨트롤 <${tag}> 를 넣을 수 없습니다.` });
      }
      if (tag === 'li' && parent && !['ul', 'ol', 'menu'].includes(parent)) {
        push(result.nesting, { ...here, message: `<li> 는 <ul>, <ol>, <menu> 의 직계 자식이어야 합니다 (현재 부모: <${parent}>).` });
      }
      if ((parent === 'ul' || parent === 'ol') && !['li', 'script', 'template'].includes(tag)) {
        push(result.nesting, { ...here, message: `<${parent}> 의 직계 자식은 <li> 만 허용됩니다 (발견: <${tag}>).` });
      }
      if ((tag === 'td' || tag === 'th') && parent && parent !== 'tr') {
        push(result.nesting, { ...here, message: `<${tag}> 는 <tr> 의 직계 자식이어야 합니다 (현재 부모: <${parent}>).` });
      }
      if ((tag === 'dt' || tag === 'dd') && parent && !['dl', 'div'].includes(parent)) {
        push(result.nesting, { ...here, message: `<${tag}> 는 <dl> 안에 있어야 합니다 (현재 부모: <${parent}>).` });
      }
      if (tag === 'form' && ancestors.includes('form')) {
        push(result.nesting, { ...here, message: '<form> 안에 <form> 을 중첩할 수 없습니다.' });
      }
    }

    const selfClosed = Boolean(event.close);
    if (VOID.has(tag) && !foreign) return;
    if (selfClosed && (foreign || FOREIGN.has(tag))) return; // <path /> 등
    if (selfClosed && !foreign) {
      // HTML 에서 비-void 요소의 "/>" 는 무시된다 (<div /> 는 열린 상태로 남음)
      push(result.nesting, { ...here, message: `<${tag} /> : HTML 에서 <${tag}> 는 자체 닫기(self-closing)를 지원하지 않습니다. </${tag}> 로 닫아야 합니다.` });
    }
    stack.push(here);
  });

  parser.addListener('tagend', (event: any) => {
    const tag = String(event.tagName).toLowerCase();
    if (VOID.has(tag) && !inForeign()) return;
    let index = -1;
    for (let i = stack.length - 1; i >= 0; i--) {
      if (stack[i].tag === tag) {
        index = i;
        break;
      }
    }
    if (index === -1) {
      if (tag !== 'p' && tag !== 'br') {
        push(result.stray, {
          line: event.line,
          column: event.col,
          html: String(event.raw).slice(0, 300),
          tag,
          message: `여는 태그가 없는 닫는 태그 </${tag}> 입니다.`,
        });
      }
      return;
    }
    for (let i = stack.length - 1; i > index; i--) {
      const open = stack[i];
      if (!OPTIONAL_END.has(open.tag)) {
        push(result.unclosed, { ...open, message: `<${open.tag}> 가 닫히지 않은 채 </${tag}> (${event.line}번째 줄)를 만났습니다.` });
      }
    }
    stack.length = index;
  });

  try {
    parser.parse(rawHtml);
    for (const open of stack) {
      if (!OPTIONAL_END.has(open.tag)) {
        push(result.unclosed, { ...open, message: `<${open.tag}> 가 문서 끝까지 닫히지 않았습니다.` });
      }
    }
  } catch {
    /* 토크나이저 실패 시 수집된 범위까지만 사용 */
  }
  result.unclosed.sort((a, b) => a.line - b.line || a.column - b.column);
  cache.set(key, result);
  return result;
}
