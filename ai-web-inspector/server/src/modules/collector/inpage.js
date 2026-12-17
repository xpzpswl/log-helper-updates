/*
 * 검수 대상 페이지 안에서 실행되는 수집 스크립트 (브라우저 컨텍스트, 순수 JS).
 * 서버가 이 파일을 텍스트로 읽어 page.evaluate 로 주입한다.
 * "사실(fact)"만 수집하고, 오류 여부 판정은 서버의 Rule 이 한다.
 */
(() => {
  if (window.__awi) return;

  const MAX_HTML = 300;
  const MAX_ELEMENTS = 6000;
  const INTERACTIVE =
    'a[href], button, input:not([type="hidden"]), select, textarea, summary, [role="button"], [role="link"], [role="tab"], [role="menuitem"], [role="checkbox"], [role="radio"], [role="switch"]';

  function selectorOf(el) {
    if (!(el instanceof Element)) return '';
    if (el === document.documentElement) return 'html';
    if (el === document.body) return 'body';
    if (el === document.head) return 'head';
    const parts = [];
    let cur = el;
    while (cur && cur !== document.body && cur !== document.head && cur !== document.documentElement) {
      if (cur.id) {
        let unique = false;
        try {
          unique = document.querySelectorAll('#' + CSS.escape(cur.id)).length === 1;
        } catch (e) {
          unique = false;
        }
        if (unique) {
          parts.unshift('#' + CSS.escape(cur.id));
          return parts.join(' > ');
        }
      }
      let part = cur.localName;
      const parent = cur.parentElement;
      if (parent) {
        const same = Array.prototype.filter.call(parent.children, (c) => c.localName === cur.localName);
        if (same.length > 1) part += ':nth-of-type(' + (same.indexOf(cur) + 1) + ')';
      }
      parts.unshift(part);
      cur = parent;
    }
    if (cur === document.body) parts.unshift('body');
    else if (cur === document.head) parts.unshift('head');
    return parts.join(' > ');
  }

  function snippet(el) {
    let html = el.outerHTML || '';
    if (html.length > MAX_HTML) {
      const shallow = el.cloneNode(false).outerHTML || '';
      const open = shallow.replace(new RegExp('</' + el.localName + '>$', 'i'), '');
      html = (open.length > MAX_HTML ? open.slice(0, MAX_HTML) : open) + '…';
    }
    return html;
  }

  function pageRect(el) {
    const r = el.getBoundingClientRect();
    return {
      x: Math.round(r.left + window.scrollX),
      y: Math.round(r.top + window.scrollY),
      width: Math.round(r.width),
      height: Math.round(r.height),
    };
  }

  function ref(el) {
    return { selector: selectorOf(el), html: snippet(el), rect: pageRect(el) };
  }

  function isVisible(el) {
    const r = el.getBoundingClientRect();
    if (r.width <= 2 || r.height <= 2) return false; // 0 크기, sr-only(1px) 패턴 제외
    if (typeof el.checkVisibility === 'function') {
      if (!el.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })) return false;
    } else {
      const cs = getComputedStyle(el);
      if (cs.display === 'none' || cs.visibility !== 'visible' || parseFloat(cs.opacity) === 0) return false;
    }
    if (el.closest('[aria-hidden="true"], [inert], dialog:not([open]), [hidden]')) return false;
    return true;
  }

  /** 보조기술에 노출되지 않는 요소인가(aria-hidden, hidden, inert, display:none, visibility:hidden) */
  function isAxHidden(el) {
    if (el.closest('[aria-hidden="true"], [inert], [hidden]')) return true;
    if (typeof el.checkVisibility === 'function') return !el.checkVisibility({ checkVisibilityCSS: true });
    const cs = getComputedStyle(el);
    return cs.display === 'none' || cs.visibility !== 'visible';
  }

  /** 조상 중 가로 방향을 자르거나 스크롤하는 컨테이너(캐러셀, 스크롤 영역 등)가 있는가 */
  function hasClippingAncestorX(el) {
    let p = el.parentElement;
    while (p && p !== document.body && p !== document.documentElement) {
      const ox = getComputedStyle(p).overflowX;
      if (ox !== 'visible') return true;
      p = p.parentElement;
    }
    return false;
  }

  function isFixedOrSticky(el) {
    let p = el;
    while (p && p !== document.documentElement) {
      const pos = getComputedStyle(p).position;
      if (pos === 'fixed' || pos === 'sticky') return true;
      p = p.parentElement;
    }
    return false;
  }

  function hasDirectText(el) {
    for (const n of el.childNodes) {
      if (n.nodeType === 3 && n.nodeValue.trim().length > 0) return true;
    }
    return false;
  }

  function accessibleName(el) {
    const labelledby = el.getAttribute('aria-labelledby');
    if (labelledby) {
      const text = labelledby
        .split(/\s+/)
        .map((id) => (document.getElementById(id) || {}).textContent || '')
        .join(' ')
        .trim();
      if (text) return text;
    }
    const aria = (el.getAttribute('aria-label') || '').trim();
    if (aria) return aria;
    if (el.localName === 'input') {
      const type = (el.getAttribute('type') || '').toLowerCase();
      if (['submit', 'button', 'reset'].includes(type)) {
        const v = (el.getAttribute('value') || '').trim();
        if (v) return v;
        if (type === 'submit' || type === 'reset') return type; // 브라우저 기본 이름
      }
      if (type === 'image') return (el.getAttribute('alt') || '').trim();
    }
    let text = (el.textContent || '').trim();
    if (text) return text;
    const parts = [];
    el.querySelectorAll('img[alt], [aria-label], svg title, [title]').forEach((c) => {
      const v =
        c.localName === 'title' ? c.textContent : c.getAttribute('alt') || c.getAttribute('aria-label') || c.getAttribute('title');
      if (v && v.trim()) parts.push(v.trim());
    });
    if (parts.length) return parts.join(' ');
    return (el.getAttribute('title') || '').trim();
  }

  function all(selector, root) {
    return Array.prototype.slice.call((root || document).querySelectorAll(selector), 0, MAX_ELEMENTS);
  }

  /** 한 번만 수집하는 DOM 사실 (기준 해상도) */
  function collectDom() {
    const images = all('img').map((img) => {
      const r = img.getBoundingClientRect();
      return Object.assign(ref(img), {
        srcAttr: img.getAttribute('src'),
        hasSrcset: img.hasAttribute('srcset') || !!(img.parentElement && img.parentElement.localName === 'picture'),
        currentSrc: img.currentSrc || img.src || '',
        alt: img.getAttribute('alt'),
        complete: img.complete,
        naturalWidth: img.naturalWidth,
        naturalHeight: img.naturalHeight,
        renderedWidth: Math.round(r.width),
        renderedHeight: Math.round(r.height),
        loading: img.getAttribute('loading'),
        visible: isVisible(img),
      });
    });

    const links = all('a').map((a) =>
      Object.assign(ref(a), {
        hrefAttr: a.getAttribute('href'),
        resolved: a.href || null,
        target: a.getAttribute('target'),
        rel: a.getAttribute('rel'),
        role: a.getAttribute('role'),
        hasHandler: a.hasAttribute('onclick'),
        name: accessibleName(a).slice(0, 120),
        visible: isVisible(a),
        axHidden: isAxHidden(a),
      }),
    );

    const buttons = all('button, [role="button"], input[type="button"], input[type="submit"], input[type="reset"], input[type="image"]').map(
      (b) => Object.assign(ref(b), { name: accessibleName(b).slice(0, 120), visible: isVisible(b), axHidden: isAxHidden(b) }),
    );

    return {
      title: document.title || '',
      lang: document.documentElement.getAttribute('lang'),
      compatMode: document.compatMode,
      doctype: document.doctype ? document.doctype.name : null,
      characterSet: document.characterSet,
      images,
      links,
      buttons,
      elementCount: document.getElementsByTagName('*').length,
    };
  }

  /** 해상도마다 수집하는 레이아웃 사실 */
  function collectViewport() {
    const root = document.scrollingElement || document.documentElement;
    const vw = document.documentElement.clientWidth;
    const sw = root.scrollWidth;
    const htmlOx = getComputedStyle(document.documentElement).overflowX;
    const bodyOx = document.body ? getComputedStyle(document.body).overflowX : 'visible';
    const clips = (v) => v === 'hidden' || v === 'clip';
    const rootClipsX = clips(htmlOx) || (htmlOx === 'visible' && clips(bodyOx));
    const scrollOverflow = sw > vw + 1;

    const elements = document.body ? all('*', document.body) : [];
    const visible = [];
    for (const el of elements) {
      if (['script', 'style', 'noscript', 'template', 'br', 'wbr', 'option', 'optgroup'].includes(el.localName)) continue;
      if (isVisible(el)) visible.push(el);
    }

    // 1) 가로 넘침 / 화면 이탈
    const offenders = new Set();
    const offLeft = [];
    for (const el of visible) {
      const r = el.getBoundingClientRect();
      const right = r.right + window.scrollX;
      const left = r.left + window.scrollX;
      if (right > vw + 1) {
        if (hasClippingAncestorX(el)) continue;
        if (rootClipsX && left >= vw) continue; // 루트가 자르는 완전한 화면 밖 요소 = 의도된 오프캔버스
        offenders.add(el);
      } else if (left < -1 && right > 0) {
        if (hasClippingAncestorX(el)) continue;
        offLeft.push(el);
      }
    }
    const topMost = (list, set) => list.filter((el) => !(el.parentElement && set.has(el.parentElement)));
    const rightList = topMost(Array.from(offenders), offenders);
    const leftSet = new Set(offLeft);
    const leftList = topMost(offLeft, leftSet);
    const withExtent = (el) => {
      const r = el.getBoundingClientRect();
      return Object.assign(ref(el), {
        overflowRight: Math.max(0, Math.round(r.right + window.scrollX - vw)),
        overflowLeft: Math.max(0, Math.round(-(r.left + window.scrollX))),
      });
    };
    const overflowing = [];
    const offscreen = leftList.slice(0, 30).map(withExtent);
    for (const el of rightList.slice(0, 30)) {
      const fixed = getComputedStyle(el).position === 'fixed';
      // fixed 요소나 루트가 자르는 경우는 스크롤을 만들지 않고 "잘려 보이는" 요소다.
      if (rootClipsX || fixed) offscreen.push(withExtent(el));
      else overflowing.push(withExtent(el));
    }

    // 2) 콘텐츠 잘림 의심
    const clipped = [];
    for (const el of visible) {
      if (clipped.length >= 30) break;
      if (!hasDirectText(el)) continue;
      const cs = getComputedStyle(el);
      const cx = clips(cs.overflowX);
      const cy = clips(cs.overflowY);
      if (!cx && !cy) continue;
      if (cs.textOverflow === 'ellipsis') continue; // 의도된 말줄임
      const clamp = cs.webkitLineClamp || cs.getPropertyValue('-webkit-line-clamp');
      if (clamp && clamp !== 'none') continue; // 의도된 여러 줄 말줄임
      const dx = el.scrollWidth - el.clientWidth;
      const dy = el.scrollHeight - el.clientHeight;
      if ((cx && dx > 4) || (cy && dy > 4)) {
        clipped.push(Object.assign(ref(el), { hiddenX: cx ? Math.max(0, dx) : 0, hiddenY: cy ? Math.max(0, dy) : 0 }));
      }
    }

    // 3) 요소 간 겹침 의심 (텍스트/조작 요소끼리)
    const overlaps = [];
    const candidates = visible
      .filter((el) => (el.matches(INTERACTIVE) || hasDirectText(el)) && !isFixedOrSticky(el))
      .slice(0, 1500)
      // 여러 줄로 줄바꿈된 인라인 요소는 경계 상자가 실제 모양과 달라 겹침 판정에서 제외한다
      .filter((el) => el.getClientRects().length <= 1)
      .map((el) => ({ el, r: el.getBoundingClientRect() }))
      .sort((a, b) => a.r.top - b.r.top);
    outer: for (let i = 0; i < candidates.length; i++) {
      const a = candidates[i];
      for (let j = i + 1; j < candidates.length; j++) {
        const b = candidates[j];
        if (b.r.top >= a.r.bottom) break;
        if (a.el.contains(b.el) || b.el.contains(a.el)) continue;
        const w = Math.min(a.r.right, b.r.right) - Math.max(a.r.left, b.r.left);
        const h = Math.min(a.r.bottom, b.r.bottom) - Math.max(a.r.top, b.r.top);
        if (w <= 2 || h <= 2) continue;
        const minArea = Math.min(a.r.width * a.r.height, b.r.width * b.r.height);
        if (minArea <= 0 || (w * h) / minArea < 0.3) continue;
        // label 이 자신의 입력 요소를 덮는 커스텀 폼 패턴은 제외
        if (a.el.localName === 'label' || b.el.localName === 'label') continue;
        overlaps.push({ a: ref(a.el), b: ref(b.el) });
        if (overlaps.length >= 20) break outer;
      }
    }

    // 4) 작은 클릭(터치) 영역 — WCAG 2.5.8 Target Size (Minimum)
    const targets = [];
    for (const el of visible) {
      if (!el.matches(INTERACTIVE)) continue;
      // 다른 대화형 요소 안에 중첩된 요소는 바깥 요소와 같은 대상으로 본다
      if (el.parentElement && el.parentElement.closest(INTERACTIVE)) continue;
      const r = el.getBoundingClientRect();
      targets.push({ el, r, cx: r.left + r.width / 2, cy: r.top + r.height / 2, small: r.width < 24 || r.height < 24 });
    }
    const circleHitsRect = (t, r) => {
      const nx = Math.max(r.left, Math.min(t.cx, r.right));
      const ny = Math.max(r.top, Math.min(t.cy, r.bottom));
      return (t.cx - nx) ** 2 + (t.cy - ny) ** 2 < 12 * 12;
    };
    const smallTargets = [];
    for (const t of targets) {
      if (smallTargets.length >= 40) break;
      if (!t.small) continue;
      const el = t.el;
      const r = t.r;
      // 텍스트 입력·선택 상자는 브라우저 기본 크기를 따르는 경우가 많아 너비가 충분하면 제외한다
      if (['select', 'textarea'].includes(el.localName) && r.width >= 24) continue;
      if (el.localName === 'input' && !['checkbox', 'radio', 'button', 'submit', 'reset', 'image'].includes(el.type) && r.width >= 24) continue;
      const cs = getComputedStyle(el);
      // 문장 안의 인라인 대상(예외: Inline). 코드 블록 안의 인라인 요소도 같은 경우로 본다
      if (cs.display === 'inline' || cs.display === 'inline-block') {
        if (el.closest('pre, code')) continue;
        if (cs.display === 'inline') {
          const parentText = ((el.parentElement && el.parentElement.textContent) || '').trim();
          const own = (el.textContent || '').trim();
          if (parentText.length > own.length) continue;
        }
      }
      // label 이 연결된 체크박스/라디오는 label 이 터치 영역을 넓힌다
      if (el.localName === 'input' && el.labels && el.labels.length > 0) continue;
      // 간격 예외(Spacing): 대상 중심의 지름 24px 원이 다른 대상이나 다른 작은 대상의 원과 겹치지 않으면 통과
      let conflict = null;
      for (const o of targets) {
        if (o === t) continue;
        if (circleHitsRect(t, o.r) || (o.small && (t.cx - o.cx) ** 2 + (t.cy - o.cy) ** 2 < 24 * 24)) {
          conflict = o;
          break;
        }
      }
      if (!conflict) continue;
      smallTargets.push(
        Object.assign(ref(el), { width: Math.round(r.width), height: Math.round(r.height), near: selectorOf(conflict.el) }),
      );
    }

    return {
      width: window.innerWidth,
      clientWidth: vw,
      scrollWidth: sw,
      scrollHeight: root.scrollHeight,
      rootClipsX,
      horizontalScroll: scrollOverflow && !rootClipsX,
      overflowing,
      offscreen,
      clipped,
      overlaps,
      smallTargets,
    };
  }

  /**
   * 브라우저 성능 API 로 측정한 로딩 지표 (스크롤 전, 첫 화면 기준).
   * LCP·CLS 는 PerformanceObserver 의 buffered 항목을 읽는다.
   */
  async function collectPerformance() {
    const nav = performance.getEntriesByType('navigation')[0];
    const paint = performance.getEntriesByType('paint').find((e) => e.name === 'first-contentful-paint');
    const observe = (type) =>
      new Promise((resolve) => {
        const out = [];
        try {
          const po = new PerformanceObserver((list) => out.push(...list.getEntries()));
          po.observe({ type, buffered: true });
          setTimeout(() => {
            out.push(...po.takeRecords());
            po.disconnect();
            resolve(out);
          }, 150);
        } catch (e) {
          resolve(null); // 지원하지 않는 브라우저
        }
      });
    const [lcpEntries, shifts] = await Promise.all([observe('largest-contentful-paint'), observe('layout-shift')]);
    const lcp = lcpEntries && lcpEntries.length ? lcpEntries[lcpEntries.length - 1] : null;
    // CLS: 1초 간격·최대 5초 세션 창 중 가장 큰 합 (사용자 입력 직후 이동 제외)
    let cls = null;
    if (shifts) {
      cls = 0;
      let win = 0, first = 0, last = 0;
      for (const s of shifts) {
        if (s.hadRecentInput) continue;
        if (win > 0 && (s.startTime - last > 1000 || s.startTime - first > 5000)) win = 0;
        if (win === 0) first = s.startTime;
        win += s.value;
        last = s.startTime;
        cls = Math.max(cls, win);
      }
    }
    const round = (v) => (v === null || v === undefined || !isFinite(v) ? null : Math.round(v));
    return {
      ttfb: nav ? round(nav.responseStart - nav.startTime) : null,
      fcp: paint ? round(paint.startTime) : null,
      lcp: lcp ? round(lcp.startTime) : null,
      lcpElement: lcp && lcp.element ? selectorOf(lcp.element) : null,
      cls: cls === null ? null : Math.round(cls * 1000) / 1000,
      domContentLoaded: nav ? round(nav.domContentLoadedEventEnd - nav.startTime) : null,
      load: nav && nav.loadEventEnd > 0 ? round(nav.loadEventEnd - nav.startTime) : null,
    };
  }

  /** 지연 로딩 콘텐츠를 불러오기 위해 페이지를 끝까지 스크롤했다가 되돌린다 */
  async function scrollThrough() {
    const root = document.scrollingElement || document.documentElement;
    const step = Math.max(200, window.innerHeight);
    for (let i = 0; i < 40; i++) {
      if (window.scrollY + window.innerHeight >= root.scrollHeight - 2) break;
      window.scrollBy(0, step);
      await new Promise((r) => setTimeout(r, 80));
    }
    window.scrollTo(0, 0);
    await new Promise((r) => setTimeout(r, 100));
  }

  /** selector 목록의 현재 좌표를 구한다 (하이라이트용) */
  function locate(selectors) {
    const out = {};
    for (const s of selectors) {
      try {
        const el = document.querySelector(s);
        if (el) {
          const r = pageRect(el);
          if (r.width > 0 && r.height > 0) out[s] = r;
        }
      } catch (e) {
        /* 잘못된 selector 는 건너뛴다 */
      }
    }
    return out;
  }

  window.__awi = { collectDom, collectViewport, collectPerformance, scrollThrough, locate };
})();
