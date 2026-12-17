/**
 * AI 기능 확장 지점.
 *
 * 초기 버전은 외부 AI API 를 호출하지 않는다 (NoopAiProvider).
 * OpenAI, Claude, 로컬 LLM 등을 붙일 때는 AiProvider 를 구현해 registerAiProvider 로 교체한다.
 *
 * 보안 원칙: 검수 대상의 소스코드를 외부로 "자동" 전송하지 않는다.
 * AI 기능은 사용자가 명시적으로 요청했을 때만 실행하고, 전송 범위를 사용자에게 보여 줘야 한다.
 */
import type { Inspection, RuleResult } from '../../../../shared/types.ts';

export type AiCapability =
  | 'explain-finding' // 오류 원인 자연어 설명
  | 'suggest-fix' // 수정 코드 생성
  | 'review-copy' // 오탈자 및 문구 검수
  | 'design-consistency' // 디자인 일관성 분석
  | 'compare-spec' // 기획서와 실제 페이지 비교
  | 'analyze-guide' // 기업별 퍼블리싱 가이드 분석
  | 'summarize'; // 검수 결과 종합 요약

export interface AiRequestContext {
  /** 사용자가 이 요청의 외부 전송에 동의했는지. false 면 provider 는 호출을 거부해야 한다 */
  userConsented: boolean;
  signal?: AbortSignal;
}

export interface AiFixSuggestion {
  explanation: string;
  before?: string;
  after?: string;
}

export interface AiProvider {
  readonly id: string;
  readonly displayName: string;
  /** 외부 서비스로 데이터를 보내는 provider 인지 (로컬 LLM 은 false) */
  readonly sendsDataExternally: boolean;
  readonly capabilities: ReadonlySet<AiCapability>;

  explainFinding?(result: RuleResult, ctx: AiRequestContext): Promise<string>;
  suggestFix?(result: RuleResult, occurrenceIndex: number, ctx: AiRequestContext): Promise<AiFixSuggestion>;
  reviewCopy?(text: string, ctx: AiRequestContext): Promise<{ original: string; suggestion: string; reason: string }[]>;
  summarize?(inspection: Inspection, ctx: AiRequestContext): Promise<string>;
}

/** 기본 provider: 아무 AI 기능도 제공하지 않는다 */
export class NoopAiProvider implements AiProvider {
  readonly id = 'none';
  readonly displayName = 'AI 미사용';
  readonly sendsDataExternally = false;
  readonly capabilities: ReadonlySet<AiCapability> = new Set();
}

let current: AiProvider = new NoopAiProvider();

export function getAiProvider(): AiProvider {
  return current;
}

export function registerAiProvider(provider: AiProvider): void {
  current = provider;
}
