// 앱 주소 복사 단추
const button = document.getElementById('copy');
button.addEventListener('click', async () => {
  const text = document.getElementById('link').textContent;
  try {
    await navigator.clipboard.writeText(text);
  } catch { // 카카오톡 안에서는 위의 방법이 막힐 수 있다
    const box = document.createElement('textarea');
    box.value = text;
    document.body.append(box);
    box.select();
    const done = document.execCommand('copy');
    box.remove();
    if (!done) {
      button.textContent = '복사가 안 돼요. 위 주소를 꾹 눌러 복사하세요';
      return;
    }
  }
  button.textContent = '복사했어요';
  setTimeout(() => { button.textContent = '주소 복사하기'; }, 4000);
});
