# 메일 알림 · 휴대전화 로그인 연결 준비

2026-11-29: 발송 서비스가 없어 현재 두 기능은 비활성화되어 있습니다. `/api/delivery-status`는 실제 상태를 반환하며 번호 입력이나 가짜 인증 성공을 제공하지 않습니다. 알림 화면의 희망 설정은 `knh_delivery_preferences`에 저장되지만 수신 동의를 대체하지 않습니다.

## 메일 알림

연결 후보: Resend. Gmail은 수신 주소이며 발신은 운영자가 인증한 도메인을 사용합니다.

1. Resend에서 발신 도메인을 등록하고 SPF/DKIM DNS 레코드를 인증합니다.
2. Cloudflare Worker의 Secrets에 `RESEND_API_KEY`, `MAIL_FROM`을 설정합니다. 키는 저장소나 채팅에 넣지 않습니다.
3. 다음 구현 단계: 수신 주소 인증, 명시적 수신 동의, 해지 링크, 중복 방지 outbox, 실패 재시도와 발송 빈도 제한을 연결합니다. 초대 전용방 메시지는 메일에 포함하지 않고 새 활동 안내만 발송합니다.
4. 실제 수신·해지 테스트 후 delivery-status와 UI를 활성화합니다. 환경변수 설정만으로 자동 활성화되지 않습니다.

공식 문서: https://resend.com/docs/api-reference/emails/send-email

## 휴대전화 가입·로그인

연결 후보: Twilio Verify. 운영 계정에 Verify 서비스를 만들고 한국 SMS 발송 가능 여부 및 요금을 확인합니다.

1. Worker Secrets에 `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, `TWILIO_VERIFY_SERVICE_SID`를 설정합니다.
2. 다음 구현 단계: E.164 번호 정규화, 번호별·IP별 발송 제한, OTP 검증, 인증 성공 시에만 계정 생성·로그인, 기존 계정과 연결할 때 재인증, 번호 재사용 및 계정 복구 절차를 구현합니다.
3. 번호는 공개 프로필에 표시하지 않습니다. 전화번호 입력만으로 가입하거나 관리자로 승격시키지 않습니다.
4. 만료·재사용·잘못된 코드·차단 계정·중복 가입 테스트와 실기기 SMS 수신 확인 후 활성화합니다.

공식 문서: https://www.twilio.com/docs/verify/api/verification-check

현재 배포된 채팅방은 텍스트 채팅과 약 8초 주기 자동 갱신을 제공합니다. 음성·영상 통화 및 Discord 계정 연동은 포함하지 않습니다.
