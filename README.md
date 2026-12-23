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

## 아직 안 되는 것

- "다음 편집본 만들기"의 흐름(작업본·회수·바뀐 곳 확인·합치기)은 시험용 가짜 실행기로 확인함. **실제 Claude 실행은 Mac에서 첫 시험 필요**
- 편집자용 "상태 점검" 버튼은 `SW_EDITOR=1`로 실행할 때만 보임
- 원격 저장소 동기화, 도움 요청, 편집자 이어받기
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
