; The bundled Restart Manager can forcibly close every process holding the
; image on a silent update. A previous app or a scanner may still be using it.
; Fail before copying or removing files. Never force-close a project to update.
!macro NKDB_CheckImage
  ${If} ${FileExists} "$INSTDIR\${MAINBINARYNAME}.exe"
    Push $0
    Push $1
    StrCpy $1 0
    ${Do}
      System::Call 'kernel32::CreateFileW(w "$INSTDIR\${MAINBINARYNAME}.exe", i 0x40000000, i 1, p 0, i 3, i 0, p 0) p .r0'
      ${If} $0 != -1
        System::Call 'kernel32::CloseHandle(p r0)'
        ${ExitDo}
      ${EndIf}
      ; Briefly allow the last window to complete normal shutdown.
      IntOp $1 $1 + 1
      ${If} $1 < 10
        Sleep 200
        ${Continue}
      ${EndIf}
      StrCpy $0 "Close ${PRODUCTNAME} after saving your work. The application file is still in use or not writable. Retry when it is available."
      ${If} $LANGUAGE == 2052
        StrCpy $0 "请保存项目并关闭 ${PRODUCTNAME}。应用文件仍被占用或无法写入，请在文件可用后重试。"
      ${ElseIf} $LANGUAGE == 1040
        StrCpy $0 "Salva il progetto e chiudi ${PRODUCTNAME}. Il file è ancora in uso o non è scrivibile. Riprova quando è disponibile."
      ${EndIf}
      ${IfNot} ${Silent}
      ${AndIf} $PassiveMode != 1
        MessageBox MB_RETRYCANCEL|MB_ICONEXCLAMATION "$0" IDRETRY +2
        Abort "$0"
        StrCpy $1 0
      ${Else}
        Abort "$0"
      ${EndIf}
    ${Loop}
    Pop $1
    Pop $0
  ${EndIf}
!macroend

!macro NSIS_HOOK_PREINSTALL
  !insertmacro NKDB_CheckImage
!macroend

!macro NSIS_HOOK_PREUNINSTALL
  !insertmacro NKDB_CheckImage
!macroend

; Never rewrite an unrelated default handler. The stock APP_ASSOCIATE macro
; overwrites its *_backup with our own ProgID on the second installation.
!macro NKDB_Register EXT CLASS DESCRIPTION APP
  ReadRegStr $0 HKCR ".${EXT}" ""
  ${If} $0 == ""
    WriteRegStr HKCU "Software\Classes\.${EXT}" "" "${CLASS}"
  ${EndIf}
  WriteRegStr HKCU "Software\Classes\${CLASS}" "" "${DESCRIPTION}"
  WriteRegStr HKCU "Software\Classes\${CLASS}\DefaultIcon" "" '"${APP}",0'
  WriteRegStr HKCU "Software\Classes\${CLASS}\shell" "" "open"
  WriteRegStr HKCU "Software\Classes\${CLASS}\shell\open\command" "" '"${APP}" "%1"'
!macroend

!macro NKDB_Unregister EXT CLASS
  ReadRegStr $0 HKCU "Software\Classes\.${EXT}" ""
  ${If} $0 == "${CLASS}"
    ; 4.x may have saved a user's original association. Never restore a
    ; self-reference after deleting its class.
    ReadRegStr $0 HKCU "Software\Classes\.${EXT}" "${CLASS}_backup"
    ${If} $0 == ""
    ${OrIf} $0 == "${CLASS}"
      DeleteRegValue HKCU "Software\Classes\.${EXT}" ""
    ${Else}
      WriteRegStr HKCU "Software\Classes\.${EXT}" "" "$0"
    ${EndIf}
  ${EndIf}
  DeleteRegValue HKCU "Software\Classes\.${EXT}" "${CLASS}_backup"
  DeleteRegKey /ifempty HKCU "Software\Classes\.${EXT}"
  DeleteRegKey HKCU "Software\Classes\${CLASS}"
!macroend

!macro NKDB_Association EXT CLASS DESCRIPTION INSTALLING
  !if "${PRODUCTNAME}" == "NKDB"
    !if "${INSTALLING}" == "yes"
      !insertmacro NKDB_Register "${EXT}" "${CLASS}" "${DESCRIPTION}" "$INSTDIR\NKDB.exe"
    !else
      ReadRegStr $0 HKCU "Software\Classes\${CLASS}\shell\open\command" ""
      ${If} $0 == '"$INSTDIR\NKDB.exe" "%1"'
        !insertmacro NKDB_Unregister "${EXT}" "${CLASS}"
      ${EndIf}
    !endif
  !else
    ; An old Exam installation used the standard ProgIDs. Only touch a
    ; command still pointing at this exact Exam installation.
    ReadRegStr $0 HKCU "Software\Classes\${CLASS}\shell\open\command" ""
    ${If} $0 == '"$INSTDIR\NKDB Exam.exe" "%1"'
      ReadRegStr $1 HKCU "Software\NyxKy\NKDB" ""
      ${If} $1 != ""
      ${AndIf} ${FileExists} "$1\NKDB.exe"
        !insertmacro NKDB_Register "${EXT}" "${CLASS}" "${DESCRIPTION}" "$1\NKDB.exe"
      ${Else}
        !insertmacro NKDB_Unregister "${EXT}" "${CLASS}"
      ${EndIf}
    ${EndIf}
  !endif
!macroend

!macro NKDB_Associations INSTALLING
  Push $0
  Push $1
  !insertmacro NKDB_Association "nkdb" "NKDB Project" "NKDB Database Design Project" "${INSTALLING}"
  !insertmacro NKDB_Association "nkspace" "NKDB Workspace" "NKDB Workspace Sync Manifest" "${INSTALLING}"
  !insertmacro UPDATEFILEASSOC
  Pop $1
  Pop $0
!macroend

!macro NSIS_HOOK_POSTINSTALL
  !insertmacro NKDB_Associations "yes"
!macroend

!macro NSIS_HOOK_POSTUNINSTALL
  !insertmacro NKDB_Associations "no"
!macroend
