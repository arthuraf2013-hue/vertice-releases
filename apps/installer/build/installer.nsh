; Vértice Servidor: abre sozinho quando o Windows liga.
; Um programa que pede administrador não abre pela chave "Run" do Windows (o UAC bloqueia),
; então a instalação cria uma tarefa agendada no logon com privilégio máximo.
!macro customInstall
  nsExec::ExecToLog 'schtasks /Create /F /TN "Vertice Servidor" /TR "\"$INSTDIR\${PRODUCT_FILENAME}.exe\" --iniciado-com-o-windows" /SC ONLOGON /RL HIGHEST'
!macroend

!macro customUnInstall
  nsExec::ExecToLog 'schtasks /Delete /F /TN "Vertice Servidor"'
!macroend
