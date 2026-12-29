; The installer for Windows: puts the app into the programs of the one who is signed in, with an entry in
; the Start menu and on the desktop. Nobody is asked anything, and no administrator is needed.
; What somebody keeps in the app (settings, the address book: %APPDATA%\Contacts Archiv) is never touched.
;
; makensis /DVERSION=1.2.3 /DFROM=<the built app> /DOUT=<Contacts-Setup.exe> installer.nsi (desktop/windows/build.mjs)

Unicode true
!include LogicLib.nsh
!define NAME "Contacts"
; as in src/desktop/main.ts: under this name Windows keeps "open at sign-in"
!define ID "me.thomasrosen.contacts"
!define UNINSTALL "Software\Microsoft\Windows\CurrentVersion\Uninstall\${NAME}"

Name "${NAME}"
OutFile "${OUT}"
RequestExecutionLevel user
InstallDir "$LOCALAPPDATA\Programs\${NAME}"
SetCompressor /SOLID lzma
Icon "icon.ico"
UninstallIcon "icon.ico"
ShowInstDetails nevershow
ShowUninstDetails nevershow
AutoCloseWindow true
VIProductVersion "${VERSION}.0"
VIAddVersionKey "ProductName" "${NAME}"
VIAddVersionKey "FileDescription" "${NAME}"
VIAddVersionKey "FileVersion" "${VERSION}"
VIAddVersionKey "ProductVersion" "${VERSION}"
VIAddVersionKey "LegalCopyright" "Thomas Rosen"

Page instfiles
UninstPage uninstConfirm
UninstPage instfiles
LoadLanguageFile "${NSISDIR}\Contrib\Language files\English.nlf"
LoadLanguageFile "${NSISDIR}\Contrib\Language files\German.nlf"

; An app that runs holds its files. It is asked to end (src/desktop/main.ts), which closes the address
; book first, and waited for up to 20 seconds.
!macro END_APP
  ${If} ${FileExists} "$INSTDIR\${NAME}.exe"
    ExecWait '"$INSTDIR\${NAME}.exe" --quit'
    ${For} $0 1 40
      ClearErrors
      FileOpen $1 "$INSTDIR\${NAME}.exe" a
      ${IfNot} ${Errors}
        FileClose $1
        ${Break}
      ${EndIf}
      Sleep 500
    ${Next}
  ${EndIf}
!macroend

; always the same place, whatever is asked for: at the end everything in it is removed again
Function .onInit
  StrCpy $INSTDIR "$LOCALAPPDATA\Programs\${NAME}"
FunctionEnd

Section
  !insertmacro END_APP
  ; nothing of an older one stays behind
  RMDir /r "$INSTDIR\resources"
  RMDir /r "$INSTDIR\locales"
  SetOutPath "$INSTDIR"
  File /r /x "Contacts-Setup.exe" /x "*.png" "${FROM}\*.*"
  WriteUninstaller "$INSTDIR\Uninstall.exe"
  CreateShortcut "$SMPROGRAMS\${NAME}.lnk" "$INSTDIR\${NAME}.exe"
  CreateShortcut "$DESKTOP\${NAME}.lnk" "$INSTDIR\${NAME}.exe"
  WriteRegStr HKCU "${UNINSTALL}" "DisplayName" "${NAME}"
  WriteRegStr HKCU "${UNINSTALL}" "DisplayVersion" "${VERSION}"
  WriteRegStr HKCU "${UNINSTALL}" "Publisher" "Thomas Rosen"
  WriteRegStr HKCU "${UNINSTALL}" "DisplayIcon" "$INSTDIR\${NAME}.exe"
  WriteRegStr HKCU "${UNINSTALL}" "InstallLocation" "$INSTDIR"
  WriteRegStr HKCU "${UNINSTALL}" "UninstallString" '"$INSTDIR\Uninstall.exe"'
  WriteRegStr HKCU "${UNINSTALL}" "QuietUninstallString" '"$INSTDIR\Uninstall.exe" /S'
  WriteRegDWORD HKCU "${UNINSTALL}" "NoModify" 1
  WriteRegDWORD HKCU "${UNINSTALL}" "NoRepair" 1
  ; opened right away, unless nobody watches (/S)
  ${IfNot} ${Silent}
    Exec '"$INSTDIR\${NAME}.exe"'
  ${EndIf}
SectionEnd

Section "Uninstall"
  !insertmacro END_APP
  Delete "$SMPROGRAMS\${NAME}.lnk"
  Delete "$DESKTOP\${NAME}.lnk"
  DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "${ID}"
  DeleteRegKey HKCU "${UNINSTALL}"
  ; only what the installer put there: the folder is the app's own
  RMDir /r "$INSTDIR"
SectionEnd
