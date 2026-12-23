; One step: open the installer, watch the bar, and Strata starts. No questions.
; It switches on Tauri's own "passive" mode, which skips the pages and makes both shortcuts.
; /S (silent) and /D=folder still work.
!macro NSIS_HOOK_PREFINISHPAGE
  !define MUI_CUSTOMFUNCTION_GUIINIT NoQuestions
  Function NoQuestions
    StrCpy $PassiveMode 1
  FunctionEnd
!macroend

!macro NSIS_HOOK_POSTINSTALL
  ${IfNot} ${Silent}
    nsis_tauri_utils::RunAsUser "$INSTDIR\${MAINBINARYNAME}.exe" ""
  ${EndIf}
!macroend
