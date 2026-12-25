; Puts the proxy setting and certificate back before the files go. Not during updates.
!macro customUnInstall
  ${ifNot} ${isUpdated}
    ExecWait '"$INSTDIR\${APP_EXECUTABLE_FILENAME}" --cleanup'
  ${endIf}
!macroend
