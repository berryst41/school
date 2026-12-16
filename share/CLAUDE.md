# 📮 share/ — 자료 공유 사이트
share를 고치면 이 파일과 `README.md` "업데이트 기록"을 같이 고쳐요. 화면은 `index.html` 한 파일(빌드 없음), 주소 https://berryst41.github.io/school/share/

- **서버:** Supabase `bombanana`(id `bmfihlddiyfeejrdrigm`). 저장 공간 `qrshare`, 표 `qr_folders`(id 10글자, title, allow_upload, key_hash, note, code) · `qr_files` · `qr_trash` · `qr_config`. 화면은 `qr_*` 함수(rpc)만 써요.
- **선생님 권한:** 폴더마다 관리 키(24글자, 해시만 저장)를 기기 localStorage `qrshare-folders`에 둬요. 모든 관리 함수는 `qr_key_ok`로 확인해요.
- **숫자 4개 코드 (2026-12-16):** `qr_folders.code`, 새 폴더는 트리거가 자동으로 빈 번호를 넣어요(`qr_new_code`). 학생은 첫 화면에서 코드 → `qr_find_code` → `?f=id`. 선생님 화면·크게 보기에 `qr_get_code`로 보여 줘요. 1만 개뿐이라 마구 넣어 보면 찾을 수 있어요(학생용 자료라 괜찮다고 봄).
- **선생님 비밀번호 (2026-12-16):** `qr_config.admin_hash`. `qr_key_ok`가 폴더 키 **또는** 이 비밀번호면 통과. 첫 화면 "🔑 내 기기끼리 함께 관리하기"에 등록하면 localStorage `qrshare-admin`에 저장되고, `qr_admin_list`로 모든 폴더를 "내 폴더" 목록에 key=비밀번호로 넣어요. 비밀번호로 연 폴더에서는 관리 링크 복사·권한 빼기 단추를 숨겨요(링크에 비밀번호가 섞이지 않게). **비밀번호 자체는 공개 저장소에 적지 않음** — 비공개 `my-own-/CLAUDE.md` 비밀 메모에 있어요.
- **파일 이름:** 올리면 `이름_원래파일이름.확장자`, 겹치면 `(2)`… (`renamedFile`).
- 시험: Playwright로 `share/`를 로컬 서버에 띄워 코드 입력·비밀번호 등록을 확인(실제 DB 읽기만). 학교망은 `NODE_EXTRA_CA_CERTS` 필요.
