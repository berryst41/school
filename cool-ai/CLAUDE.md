# 🤖 cool-ai/ — 쿨메신저 비서 (2026-11-18 시작, 지금 v0.2.8)
나중에 이어서 고칠 때 이 파일부터 읽어요. 고치면 이 파일과 `cool-ai/README.md` 버전 기록을 함께 고쳐요. 공통 규칙은 school 맨 위 `CLAUDE.md`에 있어요.

### 무엇
쿨메신저로 받은 쪽지를 제미나이가 ✅ 마감 할 일(todo) · 📅 일정(note) · 💡 알아 둘 것(remember)으로 정리해, 항상 위에 뜨는 작은 창에 보여 주는 윈도우 프로그램. 설치할 것 없이 PowerShell만 씀(main-monitor와 같은 방식).

### 사용자가 정한 것
- AI는 **제미나이 무료**. 개인정보가 학습에 쓰일 수 있다는 위험은 설명했고, 사용자가 무료를 골랐음.
- 작업 표시줄에 안 뜸(ShowInTaskbar=False). — 단추 = Hide(), F9·바탕화면 아이콘으로 다시 Show. 그래서 ShowDialog 대신 Application.Run 사용.
- 알림 영역 아이콘(WinForms NotifyIcon, 그림으로 그린 파란 체크): 왼쪽 클릭 = Bring-Up, 오른쪽 클릭 = 메뉴. 시험할 때 강제로 끈 옛 창의 아이콘이 자리에 남아 헷갈릴 수 있음.
- 학생 이름: 필요한 할 일엔 넣음. 즐겨찾기 풀어도 항목은 그대로 둠.
- 창: 항상 위 + 투명도(◐ 막대, Ctrl+휠) + 📌 고정 끄기 + **F9**(맨 위로 ↔ 다른 창 뒤로 보내기, 설정에서 바꿀 수 있음).
- 새 쪽지는 자동 정리. 처음엔 **최근 7일 쪽지 + 즐겨찾기(★) 쪽지는 기간 상관없이**. 기한 지난 건 빼고 숨김.

### 파일 (`cool-ai/program/`, 설치하면 `%LOCALAPPDATA%\CoolAI\program\`로 복사)
- `common.ps1` 경로·`설정.txt` 읽기·JSON 저장 / `engine.ps1` 숨김 엔진(쪽지 읽기 + 제미나이) / `window.ps1` WPF 창(엔진을 자식으로 켜고, 죽으면 30초 안에 다시 켬)
- `install.ps1`·`uninstall.ps1` + `1_설치하기.bat`·`2_제거하기.bat`, `사용방법.txt`. 고친 뒤 `cool-ai.zip`을 다시 만들어요(`Compress-Archive -Path 'program\*'`).
- 데이터(`%LOCALAPPDATA%\CoolAI\`): 설정.txt(API 키), items.json, msgs.json, state.json(lastKey·since·favDone), done.json, ui.json, status.json, log.txt. **절대 커밋하지 않기.**

### AI 비서와 맞추기 (v0.2.4~)
- toy-store `AI-비서/pc-일꾼/worker.js`(PC 일꾼)가 items.json·done.json을 20초마다 읽어 정리된 항목만 Supabase `ai_cool`에 올리고, 앱에서 체크한 것은 done.json에 써요(msgs.json·설정.txt는 안 읽음).
- 그래서 window.ps1은 done.json을 **바뀔 때마다 다시 읽고**(2초 타이머, `Load-Done`), 체크할 때도 먼저 다시 읽은 뒤 써요. done.json 모양(항목 id 문자열 배열)을 바꾸면 PC 일꾼도 같이 고쳐야 해요.

### 쿨메신저 쪽지 파일
- `%LOCALAPPDATA%\CoolMessenger\Memo\<계정>.udb` = 암호 없는 SQLite(WAL 사용). 복사본(udb+wal)을 `C:\Windows\System32\winsqlite3.dll`로 읽음.
- `tbl_recv`: MessageKey, ReceiveDate(`2026/11/18 09:00:00 (수)`), Sender, Title, MessageText(평문), FilePath(`|개수|크기|폴더|파일명|…`), **IsChecked=1 → 즐겨찾기로 보고 있음(추정, 사용자 확인 아직)**.

### 함정 (겪은 것)
- 무료 `gemini-flash-latest`(=3.8 Flash)는 **하루 20번**뿐이고 느림(생각하기 켜면 1+1에도 3분) → 기본은 `gemini-flash-lite-latest`(6초). Flash엔 `thinkingBudget=0`, Lite에 넣으면 400 → 400이면 빼고 다시 보냄.
- 한국어 윈도우에서 `ToString('yyyy/MM/dd')`의 `/`가 `-`로 바뀜 → `'yyyy\/MM\/dd'` + InvariantCulture.
- `-Filter '*.udb'`가 `.udb-wal`도 잡음 → `Extension -eq '.udb'`. PS 5.1 `[IO.File]::Replace(a,b,$null)` 실패 → `[NullString]::Value`.
- ps1은 **UTF-8 BOM** 필수(Write 도구로 만들면 BOM을 붙여야 함). .bat 안엔 한글 쓰지 않기.
- 엔진만 고칠 땐: 고친 파일을 설치 폴더에 먼저 복사한 뒤 엔진 프로세스를 끄면 창이 새 코드로 다시 켬.
- 처음부터 다시 정리하려면 state.json·items.json·msgs.json을 지우면 돼요(무료 사용량을 쓰니 조심).

### 남은 일 (2026-11-18 기준)
- [ ] IsChecked가 정말 즐겨찾기인지 사용자 확인
- [x] `내_정보` 넣음 (사용자가 직접, 2026-11-18)
- [ ] Flash-Lite 무료 하루 한도 확인. 모자라면 새 쪽지를 몇 분씩 모아서 보내기
- 사용자 결정: 할 일에 **필요하면 학생 이름을 넣는다**(전화번호·주민번호·건강 정보는 뺌). **즐겨찾기를 풀어도 항목은 숨기지 않는다.**
- [ ] 옛 즐겨찾기의 기한 없는 할 일이 할 일 칸에 쌓이던 것 → 프롬프트로 고침, 이미 만든 항목은 그대로 둠

- 2026-11-23 v0.2.5: 분류 이름·기준 바꿈(사용자 결정) — kind 값은 그대로(todo/note/remember), 뜻만 todo=마감 할 일(제출 포함), note=일정(예전 '적어야 할 것'과 거의 같음), remember=알아 둘 것(안내·규칙). 학교 PC items.json의 체크 안 된 항목 12개는 손으로 다시 분류함(백업: backup/items-분류바꾸기전-*.json). AI 비서 v0.15.1과 짝.
- 2026-11-23 v0.2.6: 마감일 없는 할 일(수시·상시·생길 때마다)은 remember로(사용자 결정) — engine.ps1 프롬프트 todo는 due 필수. 학교 PC items.json의 체크 안 된 due 없는 todo 9개를 remember로 바꿈(백업 backup/items-마감없는할일-*.json). AI 비서 v0.16.1도 앱에서 due 없는 todo를 알아 둘 것으로 보여 줌.
- 2026-11-23 v0.2.7: ➕ 직접 넣기 — 창 AddBox(종류·글·DatePicker·시각) → `my.json`(common.ps1 $MyJson, id my-yyyyMMddHHmmssfff, sender ✍️ 직접). 엔진은 my.json을 안 건드려요(items.json 덮어쓰기 경쟁 피함). 창은 items.json+my.json을 합쳐 그림(Get-AllItems), 직접 항목(my-/app-)은 오른쪽 클릭 지우기·원래 쪽지 없음. 마감 없는 todo는 remember로, note는 날짜 필수. AI 비서 PC 일꾼 v0.9.0이 my.json을 올리고, 앱에서 넣은 app-… 항목을 my.json에 더하고, 앱에서 고친 직접 항목도 my.json에 반영. AI 비서 v0.18.0과 짝.
- 2026-12-09 v0.2.10: 체크 잃어버림 막기 — Write-JsonFile 10번×0.3초 + 실패 시 $Script:LastWriteOk=$false·log '저장 실패'(예전엔 1초 뒤 조용히 포기 → 다른 프로그램이 done.json을 붙잡으면 체크가 사라졌음, 시험으로 확인). window.ps1 Load-Done 읽기 실패면 지금 체크 유지, 체크는 $Script:DonePending → Flush-Done이 저장 성공해야 지움, 타이머 2초마다 다시 + ⚠ 표시. (12/4 마감 7개가 서버에 안 간 일 조사 결과 — AI-비서/CLAUDE.md 12/9 줄)
- 2026-12-09 v0.2.9: AI 비서 앱에서 고친 정리 항목(글·마감일) → PC 일꾼 v0.10.3이 `edits.json`({id:{kind,text,due,time}})에 적고, window.ps1 Get-AllItems가 items.json 위에 덧씌워 보여 줌(엔진·items.json은 그대로). common.ps1 $EditsJson, 다시 그리기 신호에 edits.json 시각 추가.
- 2026-11-23 v0.2.8: 윈도우 11 기본 터미널(Windows Terminal) 때문에 powershell -WindowStyle Hidden이 안 먹어 작업 표시줄에 빈 터미널 창이 남고, 그걸 닫으면 비서가 꺼짐(오늘 14:46 실제로 꺼짐) → 바로가기·엔진 모두 `conhost.exe --headless powershell.exe …`로 켬. ⚠️ Claude 도구에서 Start-Process로 켠 창은 사용자 화면에 안 보임 → 설치 뒤 CoolAIStop으로 끄고 explorer.exe로 시작프로그램 바로가기를 열어 켜기.
