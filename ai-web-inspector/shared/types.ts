/**
 * 서버와 프론트엔드가 함께 사용하는 타입/상수.
 * 런타임 의존성이 없어야 한다 (순수 타입 + 상수만).
 */

export type CategoryId = 'html' | 'a11y' | 'resource' | 'responsive' | 'script' | 'seo';

export interface CategoryInfo {
  id: CategoryId;
  label: string;
  description: string;
}

export const CATEGORIES: CategoryInfo[] = [
  { id: 'html', label: 'HTML 구조', description: 'DOCTYPE, lang, 중복 ID, 태그 중첩, heading 계층 등' },
  { id: 'a11y', label: '웹 접근성', description: 'axe-core 기반 WCAG 검수 (alt, label, 명도 대비, ARIA 등)' },
  { id: 'resource', label: '이미지·링크', description: '깨진 이미지, 죽은 링크, Mixed Content, 새 창 링크 보안' },
  { id: 'responsive', label: 'CSS·반응형', description: '해상도별 가로 스크롤, 화면 이탈, 잘림/겹침 의심, 터치 영역' },
  { id: 'script', label: 'JS·네트워크', description: '콘솔 오류, 런타임 오류, 요청 실패, 리다이렉트' },
  { id: 'seo', label: 'SEO·메타', description: 'title, description, Open Graph, canonical, robots, favicon' },
];

export interface ViewportInfo {
  width: number;
  height: number;
  label: string;
  kind: 'mobile' | 'tablet' | 'desktop';
}

export const VIEWPORTS: ViewportInfo[] = [
  { width: 320, height: 640, label: '모바일 320', kind: 'mobile' },
  { width: 375, height: 667, label: '모바일 375', kind: 'mobile' },
  { width: 390, height: 844, label: '모바일 390', kind: 'mobile' },
  { width: 768, height: 1024, label: '태블릿 768', kind: 'tablet' },
  { width: 1280, height: 800, label: '데스크톱 1280', kind: 'desktop' },
  { width: 1920, height: 1080, label: '데스크톱 1920', kind: 'desktop' },
];

/** DOM/접근성 분석의 기준이 되는 해상도 */
export const BASE_VIEWPORT_WIDTH = 1280;

/** 규칙이 갖는 심각도. info = 권장사항 */
export type Severity = 'error' | 'warning' | 'info';

/**
 * 검수 항목(규칙) 하나의 판정 결과.
 * - error/warning/info: 문제 발견 (규칙의 심각도)
 * - pass: 통과
 * - manual: 자동으로 단정할 수 없어 사람이 확인해야 함
 * - skipped: 적용 대상 아님 또는 데이터 수집 실패로 판정 불가
 */
export type ResultStatus = 'error' | 'warning' | 'info' | 'pass' | 'manual' | 'skipped';

/** 규칙이 어떤 자료를 근거로 판정하는지 */
export type RuleSource = 'source' | 'dom' | 'viewport' | 'network' | 'axe';

export const RULE_SOURCE_LABEL: Record<RuleSource, string> = {
  source: '원본 HTML',
  dom: '렌더링 DOM',
  viewport: '해상도별 렌더링',
  network: '네트워크/콘솔',
  axe: 'axe-core',
};

export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** 문제가 발견된 개별 위치 */
export interface Occurrence {
  /** 위치 정보가 없는 항목을 검수 간에 같은 항목으로 알아보기 위한 고정 식별자 (예: perf:cls) */
  key?: string;
  message?: string;
  selector?: string;
  html?: string;
  /** 원본 HTML 기준 줄/열 (확인 가능한 경우에만) */
  line?: number;
  column?: number;
  url?: string;
  /** 문제가 발견된 해상도(뷰포트 너비) */
  viewports?: number[];
  /** 해상도별 페이지 좌표 (스크린샷 하이라이트용). key = 뷰포트 너비 */
  rects?: Record<string, Rect>;
  /** 이 위치에 특화된 수정 전/후 코드 */
  before?: string;
  after?: string;
}

export interface FixGuide {
  summary: string;
  before?: string;
  after?: string;
}

export interface RuleMeta {
  ruleId: string;
  category: CategoryId;
  name: string;
  description: string;
  severity: Severity;
  /** 프로필에서 따로 지정하지 않았을 때의 활성화 여부 */
  enabled: boolean;
  source: RuleSource;
  /** 적용 대상 설명 */
  appliesTo: string;
  /** 예외(오탐 방지) 조건 설명 */
  exceptions?: string;
  guide: FixGuide;
  /** 관련 검수 기준 (WCAG, HTML 표준 등) */
  references: string[];
  /** JSON 으로 추가한 사용자 정의 규칙 */
  custom?: boolean;
}

export interface RuleResult {
  ruleId: string;
  category: CategoryId;
  name: string;
  description: string;
  severity: Severity;
  status: ResultStatus;
  source: RuleSource;
  /** 이번 검수에서의 판정 사유 */
  cause: string;
  guide: FixGuide;
  references: string[];
  occurrences: Occurrence[];
  /** 잘리기 전 전체 발견 건수 */
  occurrenceCount: number;
}

export interface Summary {
  /** 0~100. 판정 가능한 항목이 없으면 null */
  score: number | null;
  total: number;
  error: number;
  warning: number;
  info: number;
  pass: number;
  manual: number;
  skipped: number;
  durationMs: number;
}

export type InspectionStatus = 'queued' | 'running' | 'completed' | 'failed' | 'cancelled';

export interface RedirectHop {
  url: string;
  status: number;
}

export interface PageInfo {
  requestedUrl: string;
  finalUrl: string;
  httpStatus: number | null;
  title: string;
  redirects: RedirectHop[];
  loadMs: number;
  /** load 이벤트/네트워크 안정화 대기 중 타임아웃 여부 */
  loadTimedOut: boolean;
  rawHtmlBytes: number;
  requestCount: number;
  /** 검수 서버에서 측정한 로딩 지표 (실험실 측정값. 실제 사용자 환경과 다를 수 있음) */
  performance?: PerformanceMetrics;
}

export interface PerformanceMetrics {
  /** 첫 바이트까지 (ms) */
  ttfb: number | null;
  /** First Contentful Paint (ms) */
  fcp: number | null;
  /** Largest Contentful Paint (ms) */
  lcp: number | null;
  /** LCP 요소의 selector */
  lcpElement: string | null;
  /** Cumulative Layout Shift (첫 화면 로딩 중) */
  cls: number | null;
  domContentLoaded: number | null;
  load: number | null;
  /** 응답 본문 크기 합계 (byte, 알 수 있는 요청만) */
  transferBytes: number;
}

export interface ScreenshotInfo {
  viewport: number;
  /** 이미지 픽셀 크기 (CSS px 기준, 1x) */
  width: number;
  height: number;
  /** 페이지가 너무 길어 잘렸는지 */
  truncated: boolean;
}

export interface InspectionProgress {
  percent: number;
  step: string;
}

export interface InspectionListItem {
  id: string;
  url: string;
  profileId: string;
  categories: CategoryId[];
  status: InspectionStatus;
  progress: InspectionProgress;
  error?: string;
  createdAt: string;
  finishedAt?: string;
  summary?: Summary;
}

export interface Inspection extends InspectionListItem {
  page?: PageInfo;
  results?: RuleResult[];
  screenshots?: ScreenshotInfo[];
  /** 검수 도중 발생한 비치명적 문제 (일부 수집 실패 등) */
  notices?: string[];
}

export interface ProfileInfo {
  id: string;
  name: string;
  description: string;
}

export interface MetaResponse {
  categories: CategoryInfo[];
  viewports: ViewportInfo[];
  profiles: ProfileInfo[];
  rules: RuleMeta[];
  /** 불러오지 못한 사용자 정의 규칙(JSON) 오류. 서버 관리자 확인용 */
  customRuleErrors: string[];
}

/** 여러 URL 한 번에 검수 */
export interface StartBatchRequest {
  urls: string[];
  categories?: CategoryId[];
  profileId?: string;
}

export interface StartBatchResponse {
  /** 입력 순서대로. 접수되면 id, 거절되면 error */
  items: { url: string; id?: string; error?: string }[];
}

export interface StartInspectionRequest {
  url: string;
  categories?: CategoryId[];
  profileId?: string;
}

export const STATUS_LABEL: Record<ResultStatus, string> = {
  error: '오류',
  warning: '주의',
  info: '권장',
  pass: '통과',
  manual: '수동 확인',
  skipped: '해당 없음',
};

// ---- 이전 검수와 비교 ----

/** new: 새로 생긴 문제, resolved: 해결됨, worse/better: 등급 변화, changed: 등급은 같고 발견 위치가 달라짐 */
export type ComparisonChange = 'new' | 'resolved' | 'worse' | 'better' | 'changed';

export const COMPARISON_CHANGE_LABEL: Record<ComparisonChange, string> = {
  new: '새 문제',
  resolved: '해결됨',
  worse: '악화',
  better: '개선',
  changed: '위치 변경',
};

export interface RuleComparison {
  ruleId: string;
  name: string;
  category: CategoryId;
  before: ResultStatus | null;
  after: ResultStatus | null;
  beforeCount: number;
  afterCount: number;
  change: ComparisonChange;
  /** 이번 검수에만 있는 발견 항목 (최대 20개) */
  added: Occurrence[];
  /** 이전 검수에만 있던 발견 항목 (최대 20개) */
  removed: Occurrence[];
}

export interface ComparisonResponse {
  target: InspectionListItem;
  /** 비교 대상(이전 검수). 같은 주소의 완료된 이전 검수가 없으면 null */
  base: InspectionListItem | null;
  /** 같은 주소의 다른 완료된 검수 (비교 대상으로 고를 수 있음, 최신순) */
  candidates: InspectionListItem[];
  /** 프로필·검수 항목이 달라 결과 해석에 주의가 필요한 경우 등 */
  notes: string[];
  scoreDelta: number | null;
  /** 변화가 있는 규칙만 (새 문제 → 악화 → 위치 변경 → 개선 → 해결됨 순) */
  rules: RuleComparison[];
  /** 두 검수 모두에서 결과가 같은 규칙 수 */
  unchangedCount: number;
}
