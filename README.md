# StoryWeave (앱)

원고가 가운데 있는 편집·검토 앱. KStory 내부용.
저자가 자기 컴퓨터에서 직접 돌리고, 막힐 때만 편집자가 같은 원고를 열어 함께 본다.

> v0.1 골격. 지금 운영 중인 포털(claude.ai Artifact)과 플러그인 0.2.x는 건드리지 않고 따로 만든다.

## 지금 되는 것

- 원고 목록 → 원고 열기
- **원고 전문 편집기**: 파일은 Markdown 그대로, 화면은 책처럼(제목·굵은 글씨·각주 표시·표·그림). 고치면 자동 저장
- **검토 항목이 원고 옆에**: 오른쪽 카드를 누르면 원고의 그 자리로, 원고의 표시를 누르면 그 카드로. 원고를 고쳐도 표시가 자리를 따라감
- 옮겨 온 부분(파란 선)·편집 초안(보라 점선) 표시
- 왼쪽 목차(장마다 남은 항목 수), 단계 필터, "꼭 확인만", "남은 것만"
- 결정은 원고 폴더의 `portal/rounds/<회차>/decisions.local.json`에 저장 (포털 db와 같은 형식 → `portal_pull.py`로 회수 가능)
- 고친 내용은 바로 저장되고, 이력(Git 커밋 `user-edit:`)은 잠시 쉬거나 원고를 닫을 때 자동으로 남는다
- "검토 마치기": 회차 폴더에 `submitted.json`을 남기고 이력에 기록
- **"다음 편집본 만들기"**: 결정 회수 → 결정대로 원고 편집(sw-round-edit) → 다음 검토 항목 생성. 별도 작업본(Git worktree, 가지 `sw-draft`)에서 하고, 끝나면 바뀐 곳을 보여 준 뒤 "이 편집본으로 진행" 또는 "버리고 원래대로"
- 글꼴·글자 크기 고르기

## 원고 마무리와 막힘 안내

- **원고 마무리**(검토를 마친 뒤): 작업본에서 `sw-final-check` 스킬로 새로 쓴 글·옮긴 자리·저자가 고친 곳만 마지막으로 점검 → 앱이 편집 표시 주석을 지움 → 바뀐 곳 확인 → 받아들이면 `portal/final.json`이 생기고 마무리 화면이 된다. 여기서 **Word로 저장**(플러그인 `export_docx.py --final`, pandoc 필요)과 PDF 저장. 편집자는 "다시 검토 열기"로 되돌릴 수 있다.
- **막혔을 때**: 실행이 실패하면 원래 오류 대신 쉬운 안내(`electron/explain.cjs`: 로그인 풀림, 사용량, 인터넷, 너무 긴 작업, 설치 문제, 폴더 상태)를 보여 주고, "편집자에게 알리기"로 안내문과 기술 정보·마지막 기록을 도움 요청으로 보낸다.
- 시험: `SW_FAKE_AGENT=1`(가짜 실행), `SW_FAKE_AGENT=fail`(로그인 풀림 흉내).

## 함께 작업하기 (양방향)

- 원고 저장소의 원격(GitHub 등)으로 원고·결정·검토 데이터(`portal/build`)·상태를 주고받는다. 열 때와 30초마다 받아 오고, 기록이 생길 때마다 올린다. 화면에는 "함께 보는 중 / 올리는 중 / 연결 안 됨"만 보인다.
- 처음 켜면 이름과 역할(저자·편집자)을 묻는다. 기록(커밋)에 그 이름이 남는다.
- 한 번에 한쪽만 고친다: `collab/state.json`의 holder. 기본은 저자. 편집자는 읽기만 하다가 **이어받기** → 고친 뒤 **저자에게 돌려주기**.
- **도움 요청**(저자): 메시지와 보던 곳이 `collab/help.json`으로 전달된다. 편집자 앱의 원고 목록에 "도움 요청 N"이 뜨고, 원고를 열면 답할 수 있다. 답변은 저자 화면 위에 나타난다.
- 한 Mac에서 두 역할 시험: 터미널 1에서 `npm run dev`(저자), 터미널 2에서 `npm run dev:editor`(편집자, 설정이 따로 저장됨). 시험용 원고는 `../sandbox-manuscript`(저자)와 `../sandbox-manuscript-editor`(편집자), 원격은 `../sandbox-remote.git`.

## 아직 안 되는 것

- "다음 편집본 만들기"의 흐름(작업본·회수·바뀐 곳 확인·합치기)은 시험용 가짜 실행기로 확인함. **실제 Claude 실행은 Mac에서 첫 시험 필요**
- 편집자용 "상태 점검" 버튼은 `SW_EDITOR=1`로 실행할 때만 보임
- 편집자가 앱을 꺼 둔 동안의 도움 요청 알림(메일·메신저), 같은 문단을 동시에 고쳤을 때의 병합
- 문단 고정 ID(지금은 줄 번호로 처음 자리를 잡고, 그 뒤로는 편집기가 따라감)
- 인쇄본 만들기 버튼, 설치 파일(.dmg)

## 실행 (Mac)

```
cd story-weave
npm install
npm run dev
```
- `SW_ROOT`는 처음 한 번만(원고 폴더 등록). 앱의 "원고 폴더 추가"로도 등록할 수 있다.
- **개발 실행(`npm run dev`)에서는 시험용 원고(manifest.json에 `"sandbox": true`)만 열린다.** 옆 폴더 `../sandbox-manuscript`는 자동 등록된다. 진짜 원고를 열어야 하면 `SW_REAL=1 npm run dev`.
- 시험용 사본 새로 만들기: `git clone authoring-… sandbox-manuscript` → `git remote remove origin` → manifest.json에 `"sandbox": true`
- 화면만 브라우저로 볼 때: `SW_DEV_MS=<원고 폴더> npm run web` → http://localhost:5173 (읽기 전용)
- 스킬 실행에는 이 컴퓨터에 Claude Code 로그인이 되어 있어야 한다. 플러그인 위치는 기본으로 옆 폴더 `../kstory-claude-marketplace/plugins/storyweave-editor`.

## 폴더

```
electron/   main.cjs(파일·Git·IPC), preload.cjs, agent.cjs(Agent SDK 실행기)
src/        main.tsx(화면), editor.ts(편집기·표시), model.ts(검토 항목), api.ts(파일 접근), styles.css
docs/       architecture.md
```
