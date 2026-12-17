// 의도적인 오류를 발생시키는 스크립트
console.error('의도적으로 출력한 콘솔 오류');
console.warn('의도적으로 출력한 콘솔 경고');
fetch('api/fail').catch(function () {});
// 레이아웃 이동(CLS): 로드 직후 높이를 지정하지 않은 배너를 맨 위에 끼워 넣어 아래 콘텐츠를 밀어낸다
setTimeout(function () {
  var banner = document.createElement('div');
  banner.className = 'late-banner';
  banner.textContent = '늦게 나타나는 배너';
  banner.style.height = '400px';
  banner.style.background = '#fde68a';
  document.body.insertBefore(banner, document.body.firstChild);
}, 150);
document.querySelector('.does-not-exist').addEventListener('click', function () {});
