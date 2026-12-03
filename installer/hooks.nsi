; 노트: 제거 시 메모 삭제 확인 훅 (Tauri NSIS installerHooks)
; - 제거할 때만 묻는다. 업데이트(/UPDATE)·무음(/S)·패시브(/P) 모드에서는 묻지 않고, 메모도 지우지 않는다.
; - 지우는 곳은 "$APPDATA\Note" 하나뿐이다. 사용자가 저장 위치를 직접 바꾼 폴더는 건드리지 않는다.
; - [아니요(취소)]가 기본 버튼이며, 취소하면 제거 전체를 멈춘다(앱과 메모 그대로).

Var NoteDeleteConfirmed

!macro NSIS_HOOK_PREUNINSTALL
  StrCpy $NoteDeleteConfirmed 0
  ${If} $UpdateMode <> 1
  ${AndIf} $PassiveMode <> 1
  ${AndIfNot} ${Silent}
    SetShellVarContext current
    MessageBox MB_YESNO|MB_ICONEXCLAMATION|MB_DEFBUTTON2 \
      "그동안 작성한 메모가 모두 삭제됩니다. 계속하시겠습니까?$\r$\n$\r$\n\
삭제되는 위치: $APPDATA\Note$\r$\n\
(저장 위치를 직접 바꾸신 경우 그 폴더는 삭제하지 않고 남겨 둡니다.)" \
      /SD IDNO IDYES note_delete_yes
    Abort ; 취소: 제거를 중단한다
    note_delete_yes:
    StrCpy $NoteDeleteConfirmed 1
  ${EndIf}
!macroend

!macro NSIS_HOOK_POSTUNINSTALL
  ${If} $NoteDeleteConfirmed = 1
  ${AndIf} $UpdateMode <> 1
    SetShellVarContext current
    RmDir /r "$APPDATA\Note"
  ${EndIf}
!macroend
