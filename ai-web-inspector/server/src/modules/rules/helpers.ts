import type { CheerioAPI } from 'cheerio';
import type { Occurrence, RuleMeta } from '../../../../shared/types.ts';
import type { ElementRef } from '../collector/types.ts';
import type { Rule, RuleContext, RuleOutcome } from './types.ts';

type AnyEl = any;

export function defineRule(meta: RuleMeta, check: Rule['check']): Rule {
  return { meta, check };
}

const MAX_HTML = 300;

function cssEscape(id: string): string {
  return id.replace(/([^a-zA-Z0-9_\-\u00a0-\uffff])/g, '\\$1').replace(/^(\d)/, '\\3$1 ');
}

/** cheerio 요소의 CSS selector 를 만든다 (inpage.js 의 selectorOf 와 같은 규칙) */
export function cssPath($: CheerioAPI, el: AnyEl): string {
  const parts: string[] = [];
  let cur = el;
  while (cur && cur.type === 'tag') {
    const name = cur.name as string;
    if (name === 'html') {
      if (parts.length === 0) parts.unshift('html');
      break;
    }
    if (name === 'body' || name === 'head') {
      parts.unshift(name);
      break;
    }
    const id = cur.attribs?.id;
    if (id && /^[^\s]+$/.test(id)) {
      let unique = false;
      try {
        unique = $(`[id="${id.replace(/"/g, '\\"')}"]`).length === 1;
      } catch {
        unique = false;
      }
      if (unique) {
        parts.unshift('#' + cssEscape(id));
        break;
      }
    }
    let part = name;
    const parent = cur.parent;
    if (parent && parent.children) {
      const same = parent.children.filter((c: AnyEl) => c.type === 'tag' && c.name === name);
      if (same.length > 1) part += `:nth-of-type(${same.indexOf(cur) + 1})`;
    }
    parts.unshift(part);
    cur = parent;
  }
  return parts.join(' > ');
}

export function snippet($: CheerioAPI, el: AnyEl): string {
  let html = $.html(el) ?? '';
  if (html.length > MAX_HTML) {
    const shallow = $(el).clone().empty();
    const open = ($.html(shallow) ?? '').replace(new RegExp(`</${el.name}>$`, 'i'), '');
    html = open.slice(0, MAX_HTML) + '…';
  }
  return html;
}

export function lineOf(el: AnyEl): { line?: number; column?: number } {
  const loc = el?.sourceCodeLocation;
  return loc ? { line: loc.startLine, column: loc.startCol } : {};
}

/** cheerio 요소 → Occurrence. $raw 의 요소면 줄 번호가 포함된다 */
export function occ($: CheerioAPI, el: AnyEl, extra: Partial<Occurrence> = {}): Occurrence {
  return { selector: cssPath($, el), html: snippet($, el), ...lineOf(el), ...extra };
}

/** 브라우저에서 수집한 요소 참조 → Occurrence (기준 해상도 좌표 포함) */
export function occFromRef(ref: ElementRef, extra: Partial<Occurrence> = {}, viewport?: number): Occurrence {
  const o: Occurrence = { selector: ref.selector, html: ref.html, ...extra };
  if (ref.rect && viewport) o.rects = { [String(viewport)]: ref.rect };
  return o;
}

/** 여러 해상도에서 발견된 같은 요소를 하나의 Occurrence 로 합친다 */
export function mergeAcrossViewports(
  items: { viewport: number; ref: ElementRef; message?: string }[],
): Occurrence[] {
  const map = new Map<string, Occurrence>();
  for (const { viewport, ref, message } of items) {
    const key = ref.selector || ref.html;
    let o = map.get(key);
    if (!o) {
      o = { selector: ref.selector, html: ref.html, viewports: [], rects: {}, message };
      map.set(key, o);
    }
    if (!o.viewports!.includes(viewport)) o.viewports!.push(viewport);
    if (ref.rect) o.rects![String(viewport)] = ref.rect;
  }
  return Array.from(map.values());
}

/** 원본이 있으면 원본($raw), 없으면 렌더링 DOM 으로 검사한다 */
export function preferRaw(ctx: RuleContext): CheerioAPI {
  return ctx.$raw ?? ctx.$dom;
}

export function requireRaw(ctx: RuleContext, fn: ($raw: CheerioAPI, raw: string) => RuleOutcome | RuleOutcome[]): RuleOutcome | RuleOutcome[] {
  if (!ctx.$raw || ctx.snapshot.rawHtml === null) {
    return { status: 'skipped', cause: '원본 HTML 을 수집하지 못해 판정하지 못했습니다.' };
  }
  return fn(ctx.$raw, ctx.snapshot.rawHtml);
}

export function truncate(text: string, max = 160): string {
  return text.length > max ? text.slice(0, max) + '…' : text;
}
