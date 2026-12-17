// 의도적인 오류를 발생시키는 스크립트
console.error('의도적으로 출력한 콘솔 오류');
console.warn('의도적으로 출력한 콘솔 경고');
fetch('api/fail').catch(function () {});
document.querySelector('.does-not-exist').addEventListener('click', function () {});
