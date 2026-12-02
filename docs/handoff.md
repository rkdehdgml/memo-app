# 인수인계 (집 노트북에서 이어서 작업)

작성 2026-12-02. 현재 상태: **설계 완료, 구현 시작 전.** 코드는 아직 없다.

## 이어서 하는 법
1. 저장소를 받는다: `git clone https://github.com/rkdehdgml/memo-app.git`
2. 개발 환경 확인(Windows): Node.js LTS, Rust(stable, MSVC 도구체인), Visual Studio Build Tools(C++), WebView2 런타임. Tauri 2 필수 조건은 공식 문서(https://tauri.app/start/prerequisites/)로 확인한다.
3. Claude Code로 이 폴더를 열고 아래를 읽게 한다.
   - `docs/requirements.md` — 확정 요구사항(질문 Q1~Q14 결과)
   - `docs/superpowers/plans/2026-12-02-stage1-core.md` — 1단계 구현 계획(Task 1~13)
   - `docs/mockups/*.dc.html` — 승인된 화면 시안(색·글꼴 정답은 `Main.dc.html`의 `TH` 객체)
4. 구현 시작 요청 예: "계획서대로 Task 1부터 진행해줘". 계획서 머리말대로 superpowers 실행 스킬(subagent-driven-development 또는 executing-plans)을 쓴다.

5. 스킬·에이전트 규칙은 저장소 루트 `CLAUDE.md`에 있다(자동 적용). 플러그인·스킬 설치 점검과 시작 요청문은 `docs/home-setup.md`.

## 확정된 결정 (요약)
- Tauri 2 + React + TypeScript + Vite + TipTap, Windows 전용, 네트워크 기능 없음.
- 메모 1개 = `.note.json` 1개, 폴더 구조 = 실제 폴더. 기본 위치 `%APPDATA%\Note\notes`, 설정에서 변경 가능.
- 트레이 상주(우클릭 메뉴 `열기`/`종료`만), 단일 실행, 자동 시작은 설정(기본 꺼짐).
- 테마 3개(A 크림 종이/B 줄노트/C 모눈 방안지) × 모드(라이트/다크/시스템).
- 삭제 시 경고 문구, 사용자가 바꾼 위치는 삭제하지 않음.
- 단계: 1단계(에디터·트리·탭·메뉴·트레이·검색·백업) → 2단계(이미지·블록 드래그) → 3단계(데이터베이스 표 뷰).

## 작업 규칙
- 대화·문서는 한국어. git 명령은 사용자가 지시할 때만 쓴다.
- 단계마다 구현 → 빌드 → 테스트 → 실행 확인 → 독립 검토 → 수정 → 재검증. 오류 없을 때 다음 단계.
- 서브 에이전트는 정확도가 오를 때만, 적당히 쓴다(토큰 절약).

## 아직 사용자 확인이 필요한 것
- 앱 이름(가칭 "노트"). `tauri.conf.json`의 `productName` 한 곳에서 바꾼다.
- 시안 Artifact(claude.ai) 링크는 본인 계정에서만 열린다: https://claude.ai/artifact/ANFSrY6YacEvUeYrMjBCjF — 원본은 `docs/mockups/`에 있으므로 링크가 없어도 작업할 수 있다.
