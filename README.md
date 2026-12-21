# KNH COMMUNITY

Cloudflare Worker와 D1에서 동작하는 친구 커뮤니티입니다. 화면 코드는 `ui/`에 있고, 로그인과 커뮤니티 API는 `worker/`에 있습니다. 기본 프로필 이미지와 파비콘은 기존 KNH 로고를 사용합니다.

Node.js 24에서 아래 명령을 실행합니다.

```sh
node scripts/build.mjs
node scripts/validate-artifact.mjs
node scripts/social-smoke.mjs
```

`node scripts/social-smoke.mjs --serve`로 가상 계정과 게시물이 담긴 로컬 미리보기를 `http://127.0.0.1:8789`에서 열 수 있습니다. 미리보기 데이터는 프로세스를 종료하면 사라집니다.

운영 배포는 현재 셸의 `CLOUDFLARE_API_TOKEN` 환경 변수에 배포용 토큰을 설정한 뒤 `npm run deploy`를 실행합니다. 배포 스크립트는 `knh-community`의 기존 `DB` 바인딩을 확인하고 `migrations/20261118-social.sql`과 `migrations/20261118-hybrid.sql`을 적용한 뒤 빌드된 Worker 모듈을 업로드합니다.

첨부 파일은 D1에 384KiB씩 전송하고, 재생·다운로드는 범위 요청을 사용합니다. 서비스에서 정한 첨부 개수와 영상 크기 제한은 없습니다. 실제 저장 가능 크기는 계정의 D1 잔여 용량에 따르며 Base64 저장에 따른 용량 증가가 있습니다. R2는 현재 계정에서 활성화되어 있지 않습니다. 영상은 MP4·WebM과 브라우저 지원 코덱을 사용합니다.

`ui/pages.js`에서 정책·약관·업데이트·개발자 안내를 관리합니다. 운영자는 보관기간, 호스팅 계약과 국외이전 상세를 실제 운영 정책에 맞게 확정해야 합니다.

## Android 앱과 AI 입력

Android 8.0 이상용 Java 호스트 + 내부 웹 화면 통합 앱의 소스는 android/에 있습니다. 사진 중심 모바일 피드와 하단 탐색을 사용하며 사이트와 동일한 계정으로 로그인합니다. 네이티브 푸시·백그라운드 수신은 제공하지 않습니다. APK는 ui/downloads/KNH-Community-3.0.0-beta.apk에 있습니다. 빌드와 설치 안내는 android/README.md를 참고하세요.

AI 질문·참고 문서의 고정 글자 제한은 없습니다. 모델 문맥·출력 및 서버 요청 용량 한도는 적용됩니다. RAG는 문서를 분할해 관련 부분을 선별합니다.

## 비밀 설정

API 토큰, 관리자 인증값, 앱 서명 개인키, 실제 회원 데이터는 저장소에 포함하지 않습니다. 최고 관리자 PRIMARY_ADMIN_HASH와 보조 관리자 ASSISTANT_ADMIN_HASH는 Cloudflare Worker secret으로 설정합니다. 값은 해당 비밀번호의 SHA-256 바이트를 Base64로 인코딩한 값입니다. AI_KEY_ENCRYPTION_KEY도 서버 secret입니다. 운영 배포 시 기존 바인딩을 보존합니다. 최초 배포는 별도 D1 바인딩과 관리자 secret 설정이 필요합니다. 운영 계정 ID·DB ID는 자신의 환경으로 변경하세요.
