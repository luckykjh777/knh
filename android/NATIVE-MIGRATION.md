# Native Java migration — development branch

WebView activity removed from source and manifest. Server access is JSON API only.

Implemented native screens: feed/search, login/register, photo post, likes/comments/profile/follow, DM, rooms/join/invite/member controls/messages, lounge, wiki/search/edit/history, admin login/announcement/rules/AI/ratings/questions/IP audit, rights request/reply, sanction notices/revoke/notify, three small games, themes, opening animation, native video player.

GUI uses site palette and rounded controls; the exact user-provided brush font is bundled and selectable. Default system font is Android sans-serif, not a bundled copy of Windows Malgun Gothic.

Not complete: native WebRTC calls; full attachments/downloads; stories/highlights/reels creation; collections; full moderation/sanction creation; rights categories and status management; full AI multimedia/history/LaTeX/speech; RTS game port; full theme/override parity; automatic chat polling and pagination parity; real-device visual and functional QA.

Do not promote this development branch as a completed replacement for 3.0.

## 2026-12-24 progress
Added multi-file upload and SAF range downloads, story/highlight/reel/blog/board/file composition, collections/reposts/report/edit, profile biography edit, native video playback, sanction creation, announcement/lock settings, moderation deletion, request categories/statuses, and site-order bottom navigation. Telephone functionality and microphone permission are excluded. The 5.0 development APK is not a completed parity release and is not published on the site. Native LaTeX, AI multimedia/speech, RTS game, full auto-refresh, remaining profile/avatar and policy screens, complete appearance parity and device tests remain.
