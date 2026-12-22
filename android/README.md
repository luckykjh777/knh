# KNH Community Android 4.0 BETA

Java 네이티브 앱이며 WebView와 사이트 화면 로딩을 사용하지 않습니다. 기존 서버 JSON API에 연결합니다. Android 8.0 이상용이며 기존 앱과 같은 서명으로 업데이트 설치할 수 있습니다. 이전 3.0 내부 웹 화면의 로그인과 AI 기록은 자동 이전되지 않을 수 있습니다. 다시 로그인해 주세요.

AI: MAGI, MAGI LAB, OMNI RAG, CASPER, MELCHIOR, BALTHASAR 선택, 질문·번역·요약, 답변 선택·복사, 계정별 기기 대화 기록 20건과 삭제. API 키는 기존 관리자 서버 설정을 이용하며 APK에 포함하지 않습니다. 모델 문맥·서버 용량·일일 사용량 한도는 적용됩니다.

붓글 폰트는 테마 메뉴에서 선택할 수 있습니다. 네이티브 게시·검색·댓글·프로필·DM·채팅방·라운지·위키·일부 관리자 화면이 포함됩니다. 전화 수정 및 네이티브 통화는 이번 베타에서 제외했습니다. 전체 웹 기능과 아직 동일하지 않습니다. 세부 미완료 항목은 NATIVE-MIGRATION.md를 참고하세요. AI 멀티모달·LaTeX·음성 출력은 이번 네이티브 화면에 포함하지 않습니다.

컴파일, 서명, WebView 없는 DEX를 확인했습니다. 실제 휴대전화 로그인·AI 생성·파일 동작은 미검증입니다.

빌드: JDK 17, Android SDK 35와 Build Tools 35.0.0 설치 후 node android/build.mjs 실행. 서명 키는 .tools/android/signing에만 보관하며 공개 저장소에서 제외합니다.
