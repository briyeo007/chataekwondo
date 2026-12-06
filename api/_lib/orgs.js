// 메인 페이지 아래 "태권도 관련 기관" 배너의 기본 목록.
// npm run cms:seed 가 서버에 처음 한 번만 넣고, 이후에는 관리자 › 기관 배너에서 추가·수정·삭제한다.
// 저장소에 연결되지 않았을 때 보이는 index.html 의 기본 배너도 이 목록과 같아야 한다 (scripts/test-render.mjs 가 확인).
// 주소는 2026-12-06 각 기관 공식 홈페이지 접속으로 확인.
export const DEFAULT_ORGS = Object.freeze([
  { name: '국기원', link_url: 'https://www.kukkiwon.or.kr', image_url: null, image_alt: '', is_published: true },
  { name: '대한태권도협회', link_url: 'https://www.koreataekwondo.org', image_url: null, image_alt: '', is_published: true },
  { name: '서울특별시태권도협회', link_url: 'https://www.seoultkd.org', image_url: null, image_alt: '', is_published: true },
  { name: '세계태권도연맹', link_url: 'https://www.worldtaekwondo.org', image_url: null, image_alt: '', is_published: true },
  { name: '태권도원', link_url: 'https://www.tpf.or.kr/t1', image_url: null, image_alt: '', is_published: true },
]);
