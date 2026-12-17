/** 정적 데모 빌드 여부 (VITE_DEMO=1). 서버 없이 미리 저장한 실제 검수 결과를 읽기 전용으로 보여 준다. */
export const DEMO = import.meta.env.VITE_DEMO === '1';
