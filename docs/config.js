/* ===== 여기만 고치면 됩니다 =====
 * Supabase 대시보드 > Project Settings > API (또는 Connect) 에 있는
 *   Project URL      → url
 *   anon public key  → anonKey   (공개용 키라 웹에 올려도 됩니다. service_role 키는 절대 넣지 마세요)
 * 비워 두면 '체험 모드'(이 브라우저에만 저장)로 열립니다.
 * 관리자 이메일은 supabase-setup.sql 맨 아래에서 정합니다.
 */
window.APP_CONFIG = {
  appName: '외근·출장 관리',
  supabase: {
    url: '',
    anonKey: ''
  },
  googleLogin: false   // Supabase에서 Google 로그인을 따로 설정했을 때만 true
};
