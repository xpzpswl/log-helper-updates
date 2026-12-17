/**
 * Playwright 로 대상 페이지에 접속해 검수에 필요한 "사실"을 수집한다.
 * 검수 1건 = 브라우저 1개 + egress 프록시 1개 (세션 격리). close() 로 모두 정리한다.
 */
import fs from 'node:fs/promises';
import path from 'node:path';
import { createRequire } from 'node:module';
import { chromium, type Browser, type BrowserContext, type Page, type Response } from 'playwright';
import { BASE_VIEWPORT_WIDTH, VIEWPORTS, type CategoryId, type PerformanceMetrics, type Rect, type ScreenshotInfo } from '../../../../shared/types.ts';
import { config } from '../../config.ts';
import { EgressProxy } from '../security/egressProxy.ts';
import { UrlPolicyCache } from '../security/urlPolicy.ts';
import { checkTls, describeTlsProblems, type TlsFacts } from '../security/tlsCheck.ts';
import type {
  AxeFacts,
  AxeFinding,
  ConsoleEntry,
  DomFacts,
  NetworkEntry,
  PageErrorEntry,
  PageSnapshot,
  ViewportFacts,
} from './types.ts';

const require = createRequire(import.meta.url);
const inpageSource = await fs.readFile(new URL('./inpage.js', import.meta.url), 'utf8');
const axeSource = await fs.readFile(require.resolve('axe-core/axe.min.js'), 'utf8');
const axeLocaleKo = await fs.readFile(require.resolve('axe-core/locales/ko.json'), 'utf8');

const AXE_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice'];
const MAX_AXE_NODES = 30;

export class InspectionAbortedError extends Error {
  constructor() {
    super('검수가 중지되었습니다.');
    this.name = 'InspectionAbortedError';
  }
}

export class PageLoadError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'PageLoadError';
  }
}

export interface CollectOptions {
  categories: Set<CategoryId>;
  signal: AbortSignal;
  policy: UrlPolicyCache;
  screenshotDir: string;
  onProgress: (percent: number, step: string) => void;
}

function describeNavigationError(err: unknown): string {
  const text = String((err as Error)?.message ?? err);
  const code = /net::(ERR_[A-Z_]+)/.exec(text)?.[1];
  const map: Record<string, string> = {
    ERR_NAME_NOT_RESOLVED: '도메인을 찾을 수 없습니다 (DNS 해석 실패).',
    ERR_CONNECTION_REFUSED: '서버가 연결을 거부했습니다.',
    ERR_CONNECTION_TIMED_OUT: '서버 연결 시간이 초과되었습니다.',
    ERR_TUNNEL_CONNECTION_FAILED: '대상 서버에 연결할 수 없거나 접근 정책에 의해 차단되었습니다.',
    ERR_CERT_AUTHORITY_INVALID: 'SSL 인증서를 신뢰할 수 없습니다.',
    ERR_CERT_DATE_INVALID: 'SSL 인증서가 만료되었거나 아직 유효하지 않습니다.',
    ERR_CERT_COMMON_NAME_INVALID: 'SSL 인증서의 도메인이 일치하지 않습니다.',
    ERR_TOO_MANY_REDIRECTS: '리다이렉트가 너무 많이 발생했습니다.',
    ERR_EMPTY_RESPONSE: '서버가 빈 응답을 보냈습니다.',
    ERR_ABORTED: '페이지 이동이 중단되었습니다 (다운로드이거나 HTML 문서가 아닐 수 있습니다).',
  };
  if (code) return `${map[code] ?? '페이지에 접속하지 못했습니다.'} (${code})`;
  if (/Download is starting/i.test(text)) return '해당 URL은 웹 페이지가 아니라 파일 다운로드입니다.';
  return `페이지에 접속하지 못했습니다: ${text.split('\n')[0].slice(0, 200)}`;
}

export class CollectorSession {
  private browser: Browser | null = null;
  private context: BrowserContext | null = null;
  private page: Page | null = null;
  private proxy: EgressProxy | null = null;
  /** 스크린샷을 찍은 해상도 */
  private capturedWidths: number[] = [];
  /** 시작 URL 의 HTTPS 인증서 진단 (페이지 이동과 동시에 시작) */
  private tlsPromise: Promise<TlsFacts | null> = Promise.resolve(null);
  private closed = false;
  private abortHandler = () => void this.close();

  constructor(private readonly opts: CollectOptions) {}

  private throwIfAborted(): void {
    if (this.opts.signal.aborted) throw new InspectionAbortedError();
  }

  async close(): Promise<void> {
    if (this.closed) return;
    this.closed = true;
    this.opts.signal.removeEventListener('abort', this.abortHandler);
    await this.context?.close().catch(() => undefined);
    await this.browser?.close().catch(() => undefined);
    await this.proxy?.close().catch(() => undefined);
  }

  async collect(target: URL): Promise<PageSnapshot> {
    const { categories, onProgress, signal } = this.opts;
    this.throwIfAborted();
    signal.addEventListener('abort', this.abortHandler, { once: true });

    try {
      return await this.collectInner(target, categories, onProgress);
    } catch (err) {
      if (signal.aborted) throw new InspectionAbortedError();
      if (err instanceof PageLoadError) {
        // 접속에 실패했으면 인증서 문제가 원인인지 함께 알려 준다
        const problems = describeTlsProblems((await this.tlsPromise) ?? ({ connected: false } as TlsFacts));
        if (problems.length > 0) throw new PageLoadError(`${err.message} 인증서 진단: ${problems.join(' ')}`);
      }
      throw err;
    }
  }

  private async collectInner(
    target: URL,
    categories: Set<CategoryId>,
    onProgress: (percent: number, step: string) => void,
  ): Promise<PageSnapshot> {
    const notices: string[] = [];
    const base = VIEWPORTS.find((v) => v.width === BASE_VIEWPORT_WIDTH)!;

    onProgress(3, '브라우저 시작');
    this.proxy = new EgressProxy(this.opts.policy);
    const proxyUrl = await this.proxy.listen();
    this.browser = await chromium.launch({
      headless: true,
      proxy: { server: proxyUrl, bypass: '<-loopback>' },
      args: ['--force-webrtc-ip-handling-policy=disable_non_proxied_udp', '--disable-background-networking'],
    });
    this.throwIfAborted();
    this.context = await this.browser.newContext({
      viewport: { width: base.width, height: base.height },
      locale: 'ko-KR',
      serviceWorkers: 'block',
      acceptDownloads: false,
    });
    const page = (this.page = await this.context.newPage());
    page.setDefaultTimeout(15_000);

    // --- 이벤트 수집 ---
    const consoleEntries: ConsoleEntry[] = [];
    const pageErrors: PageErrorEntry[] = [];
    const network = new Map<object, NetworkEntry>();
    const navResponses: Response[] = [];

    page.on('dialog', (d) => void d.dismiss().catch(() => undefined));
    this.context.on('page', (p) => {
      if (p !== page) void p.close().catch(() => undefined);
    });
    page.on('console', (msg) => {
      const type = msg.type();
      if ((type === 'error' || type === 'warning') && consoleEntries.length < 300) {
        const loc = msg.location();
        consoleEntries.push({ type, text: msg.text().slice(0, 1000), url: loc.url || undefined, line: loc.lineNumber || undefined });
      }
    });
    page.on('pageerror', (err) => {
      if (pageErrors.length < 100) pageErrors.push({ message: String(err.message).slice(0, 1000), stack: err.stack?.slice(0, 2000) });
    });
    page.on('request', (req) => {
      if (network.size >= 3000) return;
      network.set(req, {
        url: req.url(),
        method: req.method(),
        resourceType: req.resourceType(),
        status: null,
        isNavigation: req.isNavigationRequest() && req.frame() === page.mainFrame(),
      });
    });
    page.on('response', (res) => {
      const entry = network.get(res.request());
      if (!entry) return;
      entry.status = res.status();
      const location = res.headers()['location'];
      if (res.status() >= 300 && res.status() < 400 && location) {
        try {
          entry.redirectedTo = new URL(location, res.url()).toString();
        } catch {
          /* 잘못된 Location 헤더 */
        }
      }
      if (entry.isNavigation) navResponses.push(res);
    });
    page.on('requestfinished', (req) => {
      const entry = network.get(req);
      if (!entry) return;
      req
        .sizes()
        .then((s) => {
          entry.bodySize = s.responseBodySize;
        })
        .catch(() => undefined);
    });
    page.on('requestfailed', (req) => {
      const entry = network.get(req);
      if (entry) entry.failure = req.failure()?.errorText ?? 'failed';
    });

    // --- 페이지 이동 ---
    onProgress(8, '페이지 접속');
    if (target.protocol === 'https:') this.tlsPromise = checkTls(target, this.opts.policy).catch(() => null);
    const started = Date.now();
    let loadTimedOut = false;
    try {
      await page.goto(target.toString(), { waitUntil: 'load', timeout: config.navigationTimeoutMs });
    } catch (err) {
      this.throwIfAborted();
      const isTimeout = (err as Error)?.name === 'TimeoutError';
      const hasDocument = navResponses.some((r) => r.status() < 300 || r.status() >= 400);
      if (isTimeout && hasDocument) {
        loadTimedOut = true; // 문서는 받았지만 load 이벤트가 제한 시간 안에 오지 않음 → 받은 범위에서 계속 검수
      } else if (isTimeout) {
        throw new PageLoadError(`페이지 응답 시간이 초과되었습니다 (${config.navigationTimeoutMs / 1000}초).`);
      } else {
        throw new PageLoadError(describeNavigationError(err));
      }
    }
    const loadMs = Date.now() - started;
    if (!loadTimedOut) {
      // 비동기 렌더링이 끝나도록 네트워크가 잠잠해질 때까지 잠시 대기 (실패해도 계속)
      await page.waitForLoadState('networkidle', { timeout: 5_000 }).catch(() => undefined);
    }
    this.throwIfAborted();

    const mainResponse = navResponses.filter((r) => r.status() < 300 || r.status() >= 400).at(-1) ?? null;
    const blockedNav = this.proxy.blocked.find((b) => b.target === mainResponse?.url() || b.target === page.url());
    if (blockedNav) {
      throw new PageLoadError(`접근 정책에 의해 차단된 주소로 이동하여 검수를 중단했습니다: ${blockedNav.target} (${blockedNav.reason})`);
    }
    const contentType = mainResponse?.headers()['content-type'] ?? '';
    if (mainResponse && contentType && !/html|xml/i.test(contentType)) {
      if (mainResponse.status() >= 400) {
        // 오류 응답이 HTML 이 아니면 검수할 문서가 없다. 내용 형식보다 상태 코드가 원인을 더 잘 설명한다.
        const body = (await mainResponse.text().catch(() => '')).trim().slice(0, 120);
        throw new PageLoadError(
          `페이지가 HTTP ${mainResponse.status()} 오류를 반환했습니다${body ? ` (응답 내용: ${body})` : ''}.` +
            (mainResponse.status() === 502 || mainResponse.status() === 504
              ? ' 중간 프록시나 게이트웨이가 대상 서버에 연결하지 못했을 수 있습니다(예: 대상 서버의 인증서 체인 문제).'
              : ''),
        );
      }
      throw new PageLoadError(`HTML 문서가 아닙니다 (Content-Type: ${contentType.slice(0, 80)}).`);
    }

    // --- 원본 HTML ---
    let rawHtml: string | null = null;
    if (mainResponse) {
      try {
        rawHtml = await mainResponse.text();
      } catch {
        notices.push('원본 HTML 본문을 가져오지 못해 원본 소스 기준 검수 항목은 판정하지 못했습니다.');
      }
    } else {
      notices.push('메인 문서 응답을 확인하지 못해 원본 소스 기준 검수 항목은 판정하지 못했습니다.');
    }
    if (rawHtml && rawHtml.length > 5_000_000) {
      notices.push('원본 HTML 이 5MB 를 초과하여 앞부분만 분석했습니다.');
      rawHtml = rawHtml.slice(0, 5_000_000);
    }

    // --- DOM 수집 (기준 해상도) ---
    onProgress(20, '렌더링 DOM 수집');
    await page.evaluate(inpageSource);
    // 성능 지표는 스크롤로 지연 로딩을 깨우기 전에(첫 화면 기준) 측정한다
    const perf = (await page.evaluate('window.__awi.collectPerformance()').catch(() => null)) as Omit<PerformanceMetrics, 'transferBytes'> | null;
    await page.evaluate('window.__awi.scrollThrough()').catch(() => undefined);
    await page.waitForLoadState('networkidle', { timeout: 3_000 }).catch(() => undefined);
    const dom = (await page.evaluate('window.__awi.collectDom()')) as DomFacts;
    const renderedHtml = await page.content();
    this.throwIfAborted();

    // --- axe-core ---
    let axe: AxeFacts | null = null;
    if (categories.has('a11y')) {
      onProgress(30, '웹 접근성 검사 (axe-core)');
      try {
        axe = await this.runAxe(page);
      } catch (err) {
        if (this.opts.signal.aborted) throw err;
        notices.push(`axe-core 실행에 실패했습니다: ${String((err as Error).message).slice(0, 200)}`);
      }
    }
    this.throwIfAborted();

    // --- 해상도별 수집 + 스크린샷 ---
    const viewports: ViewportFacts[] = [];
    const screenshots: ScreenshotInfo[] = [];
    const targets = categories.has('responsive') ? VIEWPORTS : [base];
    await fs.mkdir(this.opts.screenshotDir, { recursive: true });
    for (let i = 0; i < targets.length; i++) {
      const vp = targets[i];
      onProgress(40 + Math.round((i / targets.length) * 35), `해상도 ${vp.width}px 검사`);
      await page.setViewportSize({ width: vp.width, height: vp.height });
      await page.waitForTimeout(350); // 리플로우/미디어쿼리 스크립트 반영 대기
      await page.evaluate(inpageSource); // 페이지가 다시 로드된 경우를 대비
      if (categories.has('responsive')) {
        const facts = (await page.evaluate('window.__awi.collectViewport()')) as ViewportFacts;
        facts.width = vp.width;
        viewports.push(facts);
      }
      try {
        screenshots.push(await this.screenshot(page, vp.width));
        this.capturedWidths.push(vp.width);
      } catch (err) {
        if (this.opts.signal.aborted) throw err;
        notices.push(`${vp.width}px 스크린샷 저장에 실패했습니다.`);
      }
      this.throwIfAborted();
    }
    await page.setViewportSize({ width: base.width, height: base.height });

    const entries = Array.from(network.values());
    const blockedTargets = new Set(this.proxy.blocked.map((b) => b.target));
    const envBlockedTargets = new Set(this.proxy.environmentBlocked.map((b) => b.target));
    for (const e of entries) {
      try {
        const u = new URL(e.url);
        const hostPort = `${u.hostname}:${u.port || (u.protocol === 'https:' || u.protocol === 'wss:' ? 443 : 80)}`;
        if (blockedTargets.has(e.url) || blockedTargets.has(hostPort)) {
          e.blockedByPolicy = true;
        } else if (e.status === null && envBlockedTargets.has(hostPort)) {
          e.blockedByEnvironment = true;
        }
      } catch {
        /* data: 등 */
      }
    }
    // 최종 주소가 다른 HTTPS 호스트면 그 호스트의 인증서를 진단한다
    let tls = await this.tlsPromise;
    try {
      const finalUrl = new URL(page.url());
      if (finalUrl.protocol === 'https:' && (!tls || tls.host !== finalUrl.hostname || tls.port !== Number(finalUrl.port || 443))) {
        tls = await checkTls(finalUrl, this.opts.policy).catch(() => null);
      } else if (finalUrl.protocol !== 'https:') {
        tls = null;
      }
    } catch {
      /* about:blank 등 */
    }
    const redirects = navResponses
      .filter((r) => r !== mainResponse)
      .map((r) => ({ url: r.url(), status: r.status() }));

    return {
      page: {
        requestedUrl: target.toString(),
        finalUrl: page.url(),
        httpStatus: mainResponse?.status() ?? null,
        title: dom.title,
        redirects,
        loadMs,
        loadTimedOut,
        rawHtmlBytes: rawHtml ? Buffer.byteLength(rawHtml) : 0,
        requestCount: entries.length,
        // 전송량은 스크롤로 불러온 지연 로딩 리소스까지 포함한 전체 페이지 기준
        performance: perf ? { ...perf, transferBytes: entries.reduce((n, e) => n + (e.bodySize && e.bodySize > 0 ? e.bodySize : 0), 0) } : undefined,
      },
      rawHtml,
      renderedHtml,
      dom,
      viewports,
      console: consoleEntries,
      pageErrors,
      network: entries,
      blockedRequests: this.proxy.blocked,
      environmentBlockedRequests: this.proxy.environmentBlocked,
      tls,
      axe,
      linkChecks: null,
      linkCheckSkipped: 0,
      screenshots,
      notices,
    };
  }

  private async runAxe(page: Page): Promise<AxeFacts> {
    await page.evaluate(axeSource);
    const raw = (await page.evaluate(`(async () => {
      try { axe.configure({ locale: ${axeLocaleKo} }); } catch (e) {}
      const r = await axe.run(document, {
        runOnly: { type: 'tag', values: ${JSON.stringify(AXE_TAGS)} },
        resultTypes: ['violations', 'incomplete', 'passes'],
      });
      const slim = (list, withNodes) => list.map((v) => ({
        id: v.id, impact: v.impact || null, help: v.help, description: v.description, helpUrl: v.helpUrl, tags: v.tags,
        nodeCount: v.nodes.length,
        nodes: withNodes ? v.nodes.slice(0, ${MAX_AXE_NODES}).map((n) => ({
          target: n.target.map((t) => Array.isArray(t) ? t.join(' ') : String(t)).join(' '),
          html: (n.html || '').slice(0, 300),
          summary: (n.failureSummary || '').slice(0, 600),
        })) : [],
      }));
      return { version: axe.version, violations: slim(r.violations, true), incomplete: slim(r.incomplete, true), passes: slim(r.passes, false) };
    })()`)) as { version: string; violations: AxeFinding[]; incomplete: AxeFinding[]; passes: AxeFinding[] };
    return {
      version: raw.version,
      violations: raw.violations,
      incomplete: raw.incomplete,
      passes: raw.passes.map(({ id, help, description, helpUrl, tags }) => ({ id, help, description, helpUrl, tags })),
    };
  }

  private async screenshot(page: Page, width: number): Promise<ScreenshotInfo> {
    const height = (await page.evaluate('(document.scrollingElement || document.documentElement).scrollHeight')) as number;
    const truncated = height > config.screenshotMaxHeight;
    const shotHeight = Math.max(1, Math.min(height, config.screenshotMaxHeight));
    await page.screenshot({
      path: path.join(this.opts.screenshotDir, `${width}.jpg`),
      type: 'jpeg',
      quality: 70,
      fullPage: true,
      clip: { x: 0, y: 0, width, height: shotHeight },
      animations: 'disabled',
      caret: 'hide',
      scale: 'css',
      timeout: 20_000,
    });
    return { viewport: width, width, height: shotHeight, truncated };
  }

  /**
   * 스크린샷을 찍은 각 해상도에서 selector 들의 좌표를 구한다 (스크린샷 하이라이트용).
   * 결과: { [해상도]: { [selector]: rect } }. 그 해상도에서 보이지 않는 요소는 빠진다.
   */
  async locate(selectors: string[]): Promise<Record<string, Record<string, Rect>>> {
    const out: Record<string, Record<string, Rect>> = {};
    if (!this.page || this.closed || selectors.length === 0) return out;
    const page = this.page;
    const list = JSON.stringify(selectors.slice(0, 2000));
    const base = VIEWPORTS.find((v) => v.width === BASE_VIEWPORT_WIDTH)!;
    // 기준 해상도를 먼저 구해 두면 나머지 해상도에서 실패해도 기존 동작(기준 해상도 하이라이트)은 유지된다
    const order = [base, ...VIEWPORTS.filter((v) => v.width !== base.width && this.capturedWidths.includes(v.width))];
    try {
      for (const vp of order) {
        if (this.closed || this.opts.signal.aborted) break;
        if (vp !== base) {
          await page.setViewportSize({ width: vp.width, height: vp.height });
          await page.waitForTimeout(200);
        }
        await page.evaluate(inpageSource);
        out[String(vp.width)] = (await page.evaluate(`window.__awi.locate(${list})`)) as Record<string, Rect>;
      }
    } catch {
      /* 페이지가 닫혔거나 이동한 경우: 구한 만큼만 쓴다 */
    } finally {
      await page.setViewportSize({ width: base.width, height: base.height }).catch(() => undefined);
    }
    return out;
  }
}
