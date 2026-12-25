; Дополнительная страница установщика: адрес и порт сервера.
; Результат записывается в %APPDATA%\VEXORA\config.json (его читает приложение при запуске).
; Файл сохранён в UTF-8 с BOM — без этого русский текст в NSIS отображается некорректно.

!include nsDialogs.nsh
!include LogicLib.nsh

!ifndef BUILD_UNINSTALLER

Var ServerDlg
Var ServerAddrCtl
Var ServerPortCtl
Var ServerAddr
Var ServerPort

Function ServerPageCreate
  !insertmacro MUI_HEADER_TEXT "Сервер" "Укажите сервер, к которому будет подключаться VEXORA — цифровая связь будущего"
  nsDialogs::Create 1018
  Pop $ServerDlg
  ${If} $ServerDlg == error
    Abort
  ${EndIf}

  ${NSD_CreateLabel} 0 0 100% 24u "Адрес можно оставить пустым и указать при первом запуске приложения."
  Pop $0

  ${NSD_CreateLabel} 0 32u 68% 10u "Адрес сервера:"
  Pop $0
  ${NSD_CreateText} 0 44u 68% 12u "$ServerAddr"
  Pop $ServerAddrCtl

  ${NSD_CreateLabel} 72% 32u 28% 10u "Порт:"
  Pop $0
  ${NSD_CreateText} 72% 44u 28% 12u "$ServerPort"
  Pop $ServerPortCtl

  ${NSD_CreateLabel} 0 64u 100% 36u "Примеры: 192.168.1.102 и порт 3000, либо ссылка https://….trycloudflare.com (порт тогда оставьте пустым)."
  Pop $0

  nsDialogs::Show
FunctionEnd

Function ServerPageLeave
  ${NSD_GetText} $ServerAddrCtl $ServerAddr
  ${NSD_GetText} $ServerPortCtl $ServerPort

  ; Адрес: нельзя кавычки и обратный слеш (ломают config.json)
  StrCpy $1 0
  addr_loop:
    StrCpy $2 $ServerAddr 1 $1
    ${If} $2 == ""
      Goto addr_done
    ${EndIf}
    ${If} $2 == '"'
    ${OrIf} $2 == '\'
      MessageBox MB_OK|MB_ICONEXCLAMATION "В адресе нельзя использовать кавычки и обратный слеш."
      Abort
    ${EndIf}
    IntOp $1 $1 + 1
    Goto addr_loop
  addr_done:

  ; Порт: пусто или число 1–65535
  StrLen $3 $ServerPort
  ${If} $3 > 0
    ${If} $3 > 5
      Goto port_bad
    ${EndIf}
    StrCpy $1 0
    port_loop:
      StrCpy $2 $ServerPort 1 $1
      ${If} $2 == ""
        Goto port_done
      ${EndIf}
      ${If} $2 S< "0"
      ${OrIf} $2 S> "9"
        Goto port_bad
      ${EndIf}
      IntOp $1 $1 + 1
      Goto port_loop
    port_done:
    ${If} $ServerPort < 1
    ${OrIf} $ServerPort > 65535
      Goto port_bad
    ${EndIf}
    ${If} $ServerAddr == ""
      MessageBox MB_OK|MB_ICONEXCLAMATION "Порт указан, а адрес пуст. Введите адрес или очистите порт."
      Abort
    ${EndIf}
  ${EndIf}
  Goto leave_ok

  port_bad:
    MessageBox MB_OK|MB_ICONEXCLAMATION "Порт должен быть числом от 1 до 65535."
    Abort

  leave_ok:
FunctionEnd

!endif

; Страница вставляется сразу после выбора папки установки.
!macro customPageAfterChangeDir
  Page custom ServerPageCreate ServerPageLeave
!macroend

; После копирования файлов — сохраняем настройки сервера (если адрес указан).
!macro customInstall
  ${If} $ServerAddr != ""
    CreateDirectory "$APPDATA\VEXORA"
    FileOpen $0 "$APPDATA\VEXORA\config.json" w
    FileWrite $0 '{"server":"$ServerAddr","port":"$ServerPort"}'
    FileClose $0
  ${EndIf}
!macroend
