import type { TlsFacts } from '../security/tlsCheck.ts';
import type { PageInfo, Rect, ScreenshotInfo } from '../../../../shared/types.ts';
import type { SafeFetchResult } from '../security/safeFetch.ts';
import type { BlockedRequest } from '../security/egressProxy.ts';

export interface ElementRef {
  selector: string;
  html: string;
  rect?: Rect;
}

export interface ImageFact extends ElementRef {
  srcAttr: string | null;
  hasSrcset: boolean;
  currentSrc: string;
  alt: string | null;
  complete: boolean;
  naturalWidth: number;
  naturalHeight: number;
  renderedWidth: number;
  renderedHeight: number;
  loading: string | null;
  visible: boolean;
}

export interface LinkFact extends ElementRef {
  hrefAttr: string | null;
  resolved: string | null;
  target: string | null;
  rel: string | null;
  role: string | null;
  hasHandler: boolean;
  name: string;
  visible: boolean;
  /** 보조기술에 노출되지 않음(aria-hidden, hidden, inert, display:none 등) */
  axHidden: boolean;
}

export interface ButtonFact extends ElementRef {
  name: string;
  visible: boolean;
  /** 보조기술에 노출되지 않음(aria-hidden, hidden, inert, display:none 등) */
  axHidden: boolean;
}

export interface DomFacts {
  title: string;
  lang: string | null;
  compatMode: string;
  doctype: string | null;
  characterSet: string;
  images: ImageFact[];
  links: LinkFact[];
  buttons: ButtonFact[];
  elementCount: number;
}

export interface ViewportFacts {
  /** 설정한 뷰포트 너비 */
  width: number;
  clientWidth: number;
  scrollWidth: number;
  scrollHeight: number;
  rootClipsX: boolean;
  horizontalScroll: boolean;
  overflowing: (ElementRef & { overflowRight: number; overflowLeft: number })[];
  offscreen: (ElementRef & { overflowRight: number; overflowLeft: number })[];
  clipped: (ElementRef & { hiddenX: number; hiddenY: number })[];
  overlaps: { a: ElementRef; b: ElementRef }[];
  /** near: 간격 예외를 만족하지 못하게 만든 가장 가까운 다른 대상의 selector */
  smallTargets: (ElementRef & { width: number; height: number; near?: string })[];
}

export interface ConsoleEntry {
  type: 'error' | 'warning';
  text: string;
  url?: string;
  line?: number;
}

export interface PageErrorEntry {
  message: string;
  stack?: string;
}

export interface NetworkEntry {
  url: string;
  method: string;
  resourceType: string;
  /** 응답을 받지 못했으면 null */
  status: number | null;
  /** 요청 실패 사유 (net::ERR_...) */
  failure?: string;
  /** 응답 본문 크기 (알 수 있는 경우) */
  bodySize?: number;
  /** 메인 프레임의 문서 이동 요청인지 */
  isNavigation: boolean;
  /** 검수 서버의 SSRF 정책으로 차단된 요청 */
  blockedByPolicy?: boolean;
  /** 실행 환경(상위 프록시)이 거절해 확인할 수 없었던 요청 */
  blockedByEnvironment?: boolean;
  /** 리다이렉트 응답이면 이동 대상 */
  redirectedTo?: string;
}

export interface AxeNode {
  target: string;
  html: string;
  summary: string;
}

export interface AxeFinding {
  id: string;
  impact: string | null;
  help: string;
  description: string;
  helpUrl: string;
  tags: string[];
  nodes: AxeNode[];
  nodeCount: number;
}

export interface AxeFacts {
  version: string;
  violations: AxeFinding[];
  incomplete: AxeFinding[];
  passes: { id: string; help: string; description: string; helpUrl: string; tags: string[] }[];
}

export interface LinkCheck {
  url: string;
  result: SafeFetchResult;
}

/** 규칙이 판정에 사용하는 수집 결과 전체 */
export interface PageSnapshot {
  page: PageInfo;
  /** 서버가 받은 원본 HTML. 수집 실패 시 null */
  rawHtml: string | null;
  /** 스크립트 실행 후 직렬화한 DOM */
  renderedHtml: string;
  dom: DomFacts;
  /** 반응형 검수를 선택하지 않았으면 빈 배열 */
  viewports: ViewportFacts[];
  console: ConsoleEntry[];
  pageErrors: PageErrorEntry[];
  network: NetworkEntry[];
  blockedRequests: BlockedRequest[];
  /** 실행 환경(상위 프록시)이 거절한 연결 */
  environmentBlockedRequests: BlockedRequest[];
  /** 최종 페이지 주소의 HTTPS 인증서 진단 (HTTP 페이지면 null) */
  tls: TlsFacts | null;
  /** 접근성 검수를 선택하지 않았거나 실행 실패 시 null */
  axe: AxeFacts | null;
  /** 링크 검사를 하지 않았으면 null */
  linkChecks: LinkCheck[] | null;
  linkCheckSkipped: number;
  screenshots: ScreenshotInfo[];
  notices: string[];
}
