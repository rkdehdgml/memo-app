# 노트 앱(가칭) 작업 규칙

이 파일은 저장소와 함께 이동하므로, 다른 PC에서 Claude Code로 이 폴더를 열면 같은 규칙으로 작업한다. 전체 맥락은 `docs/handoff.md`, 요구사항은 `docs/requirements.md`, 구현 계획은 `docs/superpowers/plans/`, 시안은 `docs/mockups/`.

## 제품
로컬 전용 Windows 개인 메모장(Tauri 2 + React + TypeScript + Vite + TipTap, Rust 백엔드). 블록 에디터, 폴더 트리, 탭, 메뉴바, 트레이 상주. **네트워크 기능 없음.** 대화·문서·UI는 한국어.

## 목표와 응답 방식
- 사용자의 목적은 **오류·특이사항 없는 결과**다. 속도보다 검증을 우선한다.
- 결론을 먼저 쓰고 근거를 뒤에 둔다. 사용자의 전제에 결함이 있으면 정중히 지적하고 대안을 함께 제시한다.
- 검증하지 못한 것, 정보의 시의성 한계(라이브러리 최신 API 등)를 보고에 명시한다. 완료·통과는 실제 실행 결과를 확인한 뒤에만 말한다.
- 코드는 예외 처리와 보안(경로·입력 검증)을 스스로 검토한 뒤 낸다.

## 스킬 (작업 시작 전에 해당 스킬을 먼저 호출한다)
| 작업 | 스킬 |
|---|---|
| 새 기능·요구사항 정리 | `superpowers:brainstorming`, 사용자 질문 인터뷰는 `mattpocock-skills:grilling` |
| 구현 계획 작성 | `superpowers:writing-plans` |
| 계획 실행 | `superpowers:subagent-driven-development`(권장) 또는 `superpowers:executing-plans` |
| 기능·버그 구현 | `superpowers:test-driven-development` |
| 버그·테스트 실패 | `superpowers:systematic-debugging` |
| 완료 주장 전 | `superpowers:verification-before-completion` |
| 검토 요청·수신 | `superpowers:requesting-code-review`, `superpowers:receiving-code-review` |
| 화면 시안 | Artifact 도구의 design 유형(`quickstart`, intent `design`). 시안 원본은 `docs/mockups/` |
| UI 구현 | `frontend-design:frontend-design`(시안이 우선) |
| 맞는 스킬이 없을 때 | `find-skills`로 탐색. **설치는 이름·출처·설치 수·보안 점검 결과를 보고하고 사용자 승인을 받은 뒤에만**(`klic-skill-security`로 먼저 점검) |

스킬 지침이 이 파일·사용자 지시와 충돌하면 사용자 지시와 이 파일이 우선한다.

## 서브 에이전트
- 기본은 직접 처리한다. **정확도가 올라갈 때만** 쓴다: 편향 없는 독립 검토, 넓은 범위 탐색, 사용자가 병렬·위임을 요청한 경우. 속도·편의만을 이유로 쓰지 않는다. 토큰 낭비를 피하려고 동시에 여러 개를 띄우지 않는다.
- 위임 지시에는 범위, 수정 금지 여부, 결과 형식, 근거(파일:줄) 요구를 적는다. 받는 쪽은 이 대화를 모른다.
- 돌아온 요약은 원본 파일과 **교차 확인**한 뒤 반영한다.

## 단계 진행 순서 (매 단계)
1 구현 → 2 빌드 → 3 테스트 → 4 직접 실행 확인 → 5 독립 검토(새 서브 에이전트 1개, 읽기 전용) → 6 수정 → 7 재검증(빌드·테스트·실행 + 재검토) → 8 `docs/progress.md` 기록 후 다음 단계.
- 높음·중간 항목이 없을 때까지 반복한다. 결과는 `docs/reviews/stage-N.md`에 항목마다 "수정함 / 수정 안 함(이유)"로 남긴다.
- 꼭 필요한 것만 사용자에게 묻고, 나머지는 정해서 `docs/decisions.md`에 이유와 함께 기록한다.

## 절대 규칙
- **git 명령은 사용자가 지시할 때만** 쓴다(add, commit, push, 브랜치 등 전부). 지시는 그 1건에만 유효하다. force push 금지. 커밋 메시지 끝에 `Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>`.
- 앱에 네트워크 기능(http, updater, 통계, CDN)을 넣지 않는다. 글꼴·자원은 앱에 포함한다.
- 사용자 메모 폴더를 테스트에서 건드리지 않는다. 테스트는 임시 폴더에서만 한다.
- 개인정보·비밀(비밀번호, 키, 주민번호 등)은 코드·문서·커밋에 넣지 않는다. 필요 이상의 개인정보는 받지 않는다.
- UAC가 필요한 설치는 실행 직전에 알린다. 되돌리기 어려운 작업(삭제, 덮어쓰기)은 먼저 확인한다.
- 이 PC의 개발 환경이 다르면(Node, Rust, 경로) 계획서의 경로를 현재 환경에 맞게 해석하되, 바꾼 내용은 `docs/decisions.md`에 적는다.
