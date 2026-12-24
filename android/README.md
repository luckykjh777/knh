# KNH Community Android 5.0 BETA

Android 8.0 이상에서 사용하는 Java 앱입니다. 웹 화면을 불러오는 WebView 없이 기존 서버 API와 계정을 사용합니다. 전화 기능은 포함하지 않습니다.

사이트의 모바일 검색창, 스토리, 글쓰기 카드, 피드 선택, 게시물 버튼과 하단 메뉴에 맞춰 배치를 수정했습니다. 기존 로고와 제공받은 붓글 글꼴을 포함하며 설정에서 붓글을 선택할 수 있습니다. 기본 글꼴은 Android 시스템 글꼴입니다.

현재 포함된 화면과 남은 차이는 [NATIVE-MIGRATION.md](NATIVE-MIGRATION.md)에 기록합니다. 모든 화면과 기능이 완전히 동일한 완성본은 아닙니다. 실제 Android 기기 설치와 화면 비교는 아직 수행하지 않았습니다.

## 빌드
JDK 17, Android Platform 35, Build Tools 35.0.0을 준비하고 node android/build.mjs를 실행합니다. 현재 환경은 .tools/android의 도구를 사용합니다. 결과는 android/releases/KNH-Community-5.0.0-beta.apk입니다. 검사: node scripts/android-checks.mjs.

서명키와 비밀번호는 .tools/android/signing에 보관되며 공개 저장소에는 포함하지 않습니다. 3.0과 같은 서명을 사용하지만 웹 로그인·기록은 새 Java 저장소에 자동 이전되지 않습니다.
