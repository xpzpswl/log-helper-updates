import type { CheerioAPI } from 'cheerio';
import type { Occurrence, ResultStatus, RuleMeta, Severity } from '../../../../shared/types.ts';
import type { PageSnapshot } from '../collector/types.ts';

/** 규칙에 전달되는 검수 컨텍스트 */
export interface RuleContext {
  snapshot: PageSnapshot;
  /** 원본 HTML 파싱 결과 (줄 번호 포함). 원본을 수집하지 못했으면 null */
  $raw: CheerioAPI | null;
  /** 렌더링 DOM 파싱 결과 */
  $dom: CheerioAPI;
  finalUrl: URL;
  /** 프로필이 규칙에 전달한 옵션 */
  options: Record<string, unknown>;
}

/**
 * 규칙의 판정 결과.
 * - occurrences 가 있으면 문제 발견 → status 는 규칙의 severity (override 가능)
 * - status 를 직접 지정하면 그대로 사용 ('pass' | 'manual' | 'skipped' 등)
 */
export interface RuleOutcome {
  status?: ResultStatus;
  /** 이번 검수의 판정 사유. 생략하면 기본 문구 사용 */
  cause?: string;
  occurrences?: Occurrence[];
  /**
   * 하나의 규칙이 여러 결과 항목을 만드는 경우(axe-core 어댑터) 사용.
   * 각 항목은 meta 의 일부를 덮어쓸 수 있다.
   */
  override?: Partial<Pick<RuleMeta, 'ruleId' | 'name' | 'description' | 'severity' | 'guide' | 'references'>>;
}

export interface Rule {
  meta: RuleMeta;
  /** 검사 조건. 단일 결과 또는 결과 배열을 반환한다 */
  check(ctx: RuleContext): RuleOutcome | RuleOutcome[] | Promise<RuleOutcome | RuleOutcome[]>;
}

/** 프로필 설정 파일(JSON) 형식 */
export interface ProfileConfig {
  id: string;
  name: string;
  description: string;
  /** 다른 프로필을 상속 */
  extends?: string;
  rules?: Record<
    string,
    {
      enabled?: boolean;
      severity?: Severity;
      options?: Record<string, unknown>;
    }
  >;
}

export const pass = (cause?: string): RuleOutcome => ({ status: 'pass', cause });
export const skipped = (cause: string): RuleOutcome => ({ status: 'skipped', cause });
export const found = (occurrences: Occurrence[], cause?: string): RuleOutcome =>
  occurrences.length > 0 ? { occurrences, cause } : { status: 'pass' };
export const manual = (occurrences: Occurrence[], cause?: string): RuleOutcome =>
  occurrences.length > 0 ? { status: 'manual', occurrences, cause } : { status: 'pass' };
