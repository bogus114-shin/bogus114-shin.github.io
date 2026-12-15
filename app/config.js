// 시연 사이트 설정
// 비밀번호는 글자 그대로가 아니라 SHA-256 값만 둡니다. 바꾸려면 새 비밀번호의 SHA-256 값을 아래에 넣으세요.
//   (만드는 법: 터미널에서 `printf '새비밀번호' | sha256sum`)
// ⚠ 브라우저에서 확인하는 방식이라 지나가는 사람을 막는 정도입니다. 더 강하게 막으려면 Cloudflare Access(허락한 이메일만)를 함께 쓰세요.
export const CONFIG = {
  // 비밀번호 화면 끔(2026-12-01): 위험지점마다 QR 을 붙여 작업자가 휴대폰으로 바로 보게 함.
  // 다시 켜려면 null 대신 새 비밀번호의 SHA-256 값(따옴표 안)을 넣으세요.
  passwordSha256: null,
  title: "광교차량기지 3D 지도",
  subtitle: "위험지점 찾기 (Safety Map) · 시연",
  // 상시 제안을 받는 곳(Cloudflare Worker safemap-api 주소, 끝에 / 없이). 설치 순서는 worker/설치 안내.md
  suggestApi: "https://safemap-api.donghuisin69.workers.dev",
};
