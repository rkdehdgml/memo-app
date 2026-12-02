# 다른 PC(집 노트북) 작업 환경 점검표

저장소의 `CLAUDE.md`가 규칙을 전달하지만, **스킬·플러그인과 개인 메모리는 저장소에 들어 있지 않다.** 이 PC의 Claude Code 설정에서 따로 준비해야 한다.

## 1. 필요한 플러그인·스킬 (Claude Code에서 `/plugin`, 스킬 목록으로 확인)
| 필요 | 용도 | 확인 방법 |
|---|---|---|
| superpowers 플러그인 | 계획·TDD·디버깅·검증·검토 스킬 | 스킬 목록에 `superpowers:writing-plans` 등이 보이는지 |
| mattpocock-skills 플러그인 | `grilling`(요구사항 인터뷰) | `mattpocock-skills:grilling` |
| frontend-design 플러그인 | UI 구현 가이드 | `frontend-design:frontend-design` |
| find-skills, klic-skill-security | 새 스킬 탐색·설치 전 보안 점검 | 스킬 목록 |
| Claude Artifact(design 유형) | 화면 시안(2단계 이후 시안 필요 시) | Artifact 도구 `quickstart` |

- 설치 명령과 마켓플레이스 이름은 이 PC에서 직접 확인한 값이 아니므로 적지 않는다. 없으면 이 PC의 Claude에게 "위 표의 플러그인이 설치돼 있는지 확인하고, 없는 것은 출처와 설치 방법을 보고해줘"라고 요청한다. **설치는 승인 후에만.**
- 같은 계정으로 로그인하면 일부가 자동으로 따라올 수 있으나, 보장되지 않는다.

## 2. 개인 설정(저장소에 없음)
- 전역 `~/.claude/CLAUDE.md`(브라우저·Orca 규칙 등)는 이 프로젝트에 필수가 아니다. 이 프로젝트의 규칙은 저장소 `CLAUDE.md`에 모두 있다.
- 자동 메모리(`~/.claude/projects/.../memory`)는 PC마다 따로다. 처음 작업할 때 이 프로젝트의 `CLAUDE.md`와 `docs/handoff.md`를 읽게 하면 충분하다.

## 3. 개발 도구
Node.js LTS, Rust stable(MSVC), VS Build Tools(C++), WebView2. 확인 명령: `node -v`, `npm -v`, `rustc -V`, `cargo -V`. 조건은 https://tauri.app/start/prerequisites/ 로 다시 확인한다.

## 4. 시작 요청문 (그대로 붙여 넣기)
> `CLAUDE.md`, `docs/handoff.md`, `docs/home-setup.md`를 읽고, 필요한 스킬이 설치돼 있는지 먼저 점검해줘. 이상 없으면 `docs/superpowers/plans/2026-12-02-stage1-core.md`의 Task 1부터 계획서대로 진행해줘. 서브 에이전트는 정확도가 오를 때만 적당히 써.
