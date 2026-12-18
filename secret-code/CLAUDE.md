# 🔐 비밀코드 대결 — 작업 기록 (Claude용)

## 무엇
캔바 "데블스플랜3 : 비밀코드"(에듀킹쌤 자료 사본, 카드판 3개·문제 9개)를 학습지 없이 크롬북으로만 하는 데블스 플랜식 대결 게임으로 옮긴 것. 2026-12-18 만듦.
주소: https://berryst41.github.io/school/secret-code/

## 설계 (사용자 승인 2026-12-18)
- **아이들(크롬북)**: 방 번호 + 모둠 이름으로 들어옴 → 카드판에서 카드를 눌러 고름(다시 누르면 취소) → 칸에 알파벳이 자동으로 알파벳 순서대로 들어감 → 제출 → 바로 정답/오답.
- **데블스 플랜 규칙(피스)**: 맞힌 순서대로 1등 5, 2등 4, 3등 3, 그 뒤 2피스. 틀리면 -1피스(0 아래로는 안 내려감) + 10초 동안 제출 잠금.
- **선생님(TV)**: 방 만들기 → 방 번호 크게 표시 → 문제 시작/다음/정답 공개/끝내기, 타이머, 맞힌 모둠 순서, 실시간 순위.
- **비용 0원**: 봄바나나 Supabase(무료, 자료실과 같은 프로젝트)의 잠긴 `sc_` 표 + `sc_` 함수(security definer). 화면은 2초마다 상태를 물어봄(실시간 구독보다 학교망에서 안정적).

## 왜 문제·정답을 Supabase에 두나
- school은 공개 저장소 → 다른 선생님(에듀킹쌤)이 만든 문제를 공개로 올리지 않기 위해.
- 정답이 페이지 코드에 있으면 아이들이 볼 수 있음 → 채점은 서버(`sc_submit`)에서만, 정답은 선생님이 "정답 공개"를 누른 뒤에만 내려줌.

## 글자·숫자·색 깨짐 방지 (사용자 요구: 퀴즈라 깨지면 안 됨)
- 도형은 이모지·특수문자(○△□) 대신 **인라인 SVG**로 그림. 화면 글자에도 ①②, ○△□ 같은 기호를 쓰지 않고 SVG/숫자로.
- 글꼴은 외부에서 받지 않음(학교망 차단 대비): 크롬북 기본 Noto Sans CJK KR → 맑은 고딕 → sans-serif.
- 카드 색은 원본과 같은 4색 고정값, 노랑 카드만 글씨·도형 검정(원본과 동일), 나머지는 흰색. 색 이름(빨강/파랑/노랑/초록)을 카드에 작게 써서 색약 학생도 구분.
- 카드 데이터는 캔바 카드판 그림을 보고 옮겨 적었고, 9문제 모두 컴퓨터로 전수 검사해 답이 하나뿐이고 교사용 정답과 같음을 확인함(2026-12-18).

## 카드판 (원본 그대로, R빨강 B파랑 Y노랑 G초록 / O원 T세모 S네모)
- 판1(12장): RO BT YS RT YO BS RO YT BO RS YO BT
- 판2(16장): RO GT BS YO GO RT YO BS BT YO RS GO YT BT GO RS
- 판3(20장): YO GS GT BT GO BO GS GT BO RT YO YT RS RT YS BO YO RT RS BO
- 정답: 1 CEI, 2 DEFK, 3 CDEK, 4 CGI, 5 CFHK, 6 EGKM, 7 GHKM, 8 DFST, 9 JKLMS

## 파일·구조
- `index.html` 한 파일(빌드 없음): 첫 화면(모둠 참여/선생님 방 만들기) → 게임 화면(모둠·선생님 겸용, `body.host`면 선생님). 2초마다 `sc_state`.
- Supabase 표: `sc_boards`, `sc_puzzles`, `sc_rooms`(phase: ready/play/reveal/end), `sc_teams`(token으로 재입장), `sc_solves`. 함수: `sc_create_room`, `sc_join`, `sc_state`, `sc_submit`(방 줄 잠금으로 등수 겹침 방지), `sc_control`(start/reveal/goto/end/kick). 마이그레이션 이름 `sc_secret_code_game`.
- 선생님 명령은 `controlChain`으로 차례대로 보냄(빨리 눌러도 순서 안 바뀜). 선생님 열쇠는 localStorage `sc_host`, 모둠은 `sc_team_<방번호>`.
- 첫 화면(사용자 요청 2026-12-18): 학생 칸(참여+학생이 할 일)·선생님 칸(방 만들기+선생님이 할 일)·점수 칸. "이 페이지만 뿌려도 선생님들이 이해하고 진행"이 목표라 안내 글을 고칠 땐 실제 버튼 이름과 맞출 것.
- 다른 크롬북 재입장(사용자 요청 2026-12-18): 같은 이름 + 토큰 없음 → `sc_join(..., p_ask=true)`가 `sc_rejoin`에 대기 요청을 넣고 `{wait:req}` 반환 → 아이 화면이 `sc_rejoin_check(req)`를 2초마다 물어봄 → 선생님 TV 오른쪽 아래 `#reqBox`에서 `sc_control` allow/deny. 허락하면 같은 token을 줌(두 기기 모두 같은 모둠). `p_ask` 없이 부르는 옛 페이지는 예전처럼 "이미 있는 이름" 오류. 마이그레이션 `sc_rejoin_request`.
- 방 정리(사용자 요청 2026-12-18): 끝 화면 선생님 `#btnClose`(두 번 눌러야) → `sc_control` close가 방 삭제(모둠·풀이·요청 연쇄 삭제), 모둠 화면은 "선생님이 방을 닫았어요". `sc_create_room`이 만든 지 1일 지난 방 자동 삭제(예전 3일). 시험 스크립트도 끝에 close로 자기 방을 지움. 마이그레이션 `sc_close_room`.
- 여러 반 동시 진행: 방마다 완전히 따로(문제 번호·모둠·점수). `sc_create_room`은 번호가 겹치면 unique_violation 잡아 다른 번호로 다시(마이그레이션 `sc_create_room_race_safe`). `sc-test/multi.mjs`: 30명 동시 방 만들기 + 6반×8모둠 48대 20초 물어보기(2026-12-18: 중간 35ms, 95% 408ms, 오류 0).
- **수업 중엔 고치지 않기**(사용자 요청): 고치기 전에 `sc_rooms`에서 phase가 play/reveal이고 시험용이 아닌 방(모둠 이름이 q1… 나 1~3모둠 3개뿐인 건 시험)이 있으면 끝날 때까지 기다림.
- 문제 1의 "첫 번째 카드"는 원본에 기준이 없어 "알파벳 순서로"를 덧붙임(전수 검사로 답 CEI 하나뿐 확인).

- 게임 설명: 선생님용 슬라이드 `GUIDE` 배열(10장, `#guide` 전체 화면). 사용자 요청(2026-12-18) "맨 처음 규칙·진행 방식·점수 설명". 연습 카드판 `DEMO`는 실제 9문제와 다른 새 카드(답 DE) — 실제 문제를 미리 보여 주지 않으려고.

## 시험 방법
- `claude-work/sc-test/db.test.mjs`: 서버 함수 28가지(잠긴 표, 중복 이름, 재입장, 잠금 10초, 동시 제출, 9문제 정답, 내보내기).
- `claude-work/sc-test/e2e.test.mjs`: Playwright로 선생님(1920×1080)+모둠 3개(1366×768, 1280×800) 실제 대결, 스크롤 없음·오류 없음 확인, 화면 사진 저장.
- `claude-work/sc-test/rejoin.test.mjs`: 다른 크롬북 재입장 허락·거절·취소, 옛 페이지 호환.
- `claude-work/sc-test/home.mjs`: 첫 화면 1920/1366/1280/400 너비에서 가로 밀림·잘림 없음.
- `claude-work/sc-test/guide.test.mjs`: 설명 슬라이드 10장 넘기기·화면 안에 들어가는지(1920×1080, 1366×768)·키보드.
- 모두 `NODE_EXTRA_CA_CERTS=.certs/eprism-root.pem node sc-test/…` (claude-work 폴더에서).
