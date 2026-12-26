# KNH Community 6.0.0 indev

Android 8.0 이상용 Java 개발판입니다. 기존 계정과 HTTPS API를 사용합니다. WebView와 전화 기능은 포함하지 않습니다.

MAGI-ADVANCED는 Gemini 기반 코딩 베타입니다. LangChain과 LangGraph를 사용해 소스 심볼, 질문 DB, 선택한 Wikipedia·arXiv 검색과 OMNI 검색을 결합합니다. 코드를 실행하거나 저장소에 직접 접근하지 않습니다. 생성 한도에서 한 번 자동으로 이어 쓰며, 추가 요청이 실패하면 기존 답변을 유지합니다. 단계 문구는 시간 기반 안내입니다. 멀티모달 첨부는 파일당 4MB까지 지원합니다.

빌드에는 JDK 17 및 Android SDK 35가 필요합니다. Windows에서 node android/build.mjs를 실행합니다. 서명키는 .tools/android/signing에 별도로 보관합니다. 결과는 android/releases/KNH-Community-6.0.0-indev.2.apk입니다. 이전 버전과 같은 서명키를 사용할 때만 업데이트 설치가 가능합니다.

검사에는 node scripts/android-checks.mjs 및 사이트 빌드 후 node scripts/advanced-checks.mjs를 사용합니다. 서명 비교를 위해 이전 3.0 APK가 android/releases에 필요합니다.
