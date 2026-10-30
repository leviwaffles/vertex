; Registers Vertex with Windows as a web browser so it appears in Settings > Default apps.
; Windows 10/11 don't allow apps to set themselves as default; the user picks Vertex there.
; Per-user install => everything under HKCU.

!define VX_CLIENT "Software\Clients\StartMenuInternet\Vertex"
!define VX_PROGID "VertexHTML"

!macro customInstall
  WriteRegStr HKCU "${VX_CLIENT}" "" "Vertex"
  WriteRegStr HKCU "${VX_CLIENT}\DefaultIcon" "" "$INSTDIR\${APP_EXECUTABLE_FILENAME},0"
  WriteRegStr HKCU "${VX_CLIENT}\shell\open\command" "" '"$INSTDIR\${APP_EXECUTABLE_FILENAME}"'
  WriteRegStr HKCU "${VX_CLIENT}\Capabilities" "ApplicationName" "Vertex"
  WriteRegStr HKCU "${VX_CLIENT}\Capabilities" "ApplicationDescription" "A minimal, deeply customizable browser."
  WriteRegStr HKCU "${VX_CLIENT}\Capabilities" "ApplicationIcon" "$INSTDIR\${APP_EXECUTABLE_FILENAME},0"
  WriteRegStr HKCU "${VX_CLIENT}\Capabilities\StartMenu" "StartMenuInternet" "Vertex"
  WriteRegStr HKCU "${VX_CLIENT}\Capabilities\URLAssociations" "http" "${VX_PROGID}"
  WriteRegStr HKCU "${VX_CLIENT}\Capabilities\URLAssociations" "https" "${VX_PROGID}"
  WriteRegStr HKCU "${VX_CLIENT}\Capabilities\FileAssociations" ".htm" "${VX_PROGID}"
  WriteRegStr HKCU "${VX_CLIENT}\Capabilities\FileAssociations" ".html" "${VX_PROGID}"
  WriteRegStr HKCU "${VX_CLIENT}\Capabilities\FileAssociations" ".xhtml" "${VX_PROGID}"
  WriteRegStr HKCU "${VX_CLIENT}\Capabilities\FileAssociations" ".pdf" "${VX_PROGID}"
  WriteRegStr HKCU "${VX_CLIENT}\Capabilities\FileAssociations" ".svg" "${VX_PROGID}"

  WriteRegStr HKCU "Software\Classes\${VX_PROGID}" "" "Vertex HTML Document"
  WriteRegStr HKCU "Software\Classes\${VX_PROGID}" "URL Protocol" ""
  WriteRegStr HKCU "Software\Classes\${VX_PROGID}\DefaultIcon" "" "$INSTDIR\${APP_EXECUTABLE_FILENAME},0"
  WriteRegStr HKCU "Software\Classes\${VX_PROGID}\Application" "ApplicationName" "Vertex"
  WriteRegStr HKCU "Software\Classes\${VX_PROGID}\Application" "ApplicationIcon" "$INSTDIR\${APP_EXECUTABLE_FILENAME},0"
  WriteRegStr HKCU "Software\Classes\${VX_PROGID}\Application" "AppUserModelId" "com.vertex.browser"
  WriteRegStr HKCU "Software\Classes\${VX_PROGID}\shell\open\command" "" '"$INSTDIR\${APP_EXECUTABLE_FILENAME}" "%1"'

  WriteRegStr HKCU "Software\RegisteredApplications" "Vertex" "${VX_CLIENT}\Capabilities"
  ; Tell Explorer that associations changed.
  System::Call 'shell32::SHChangeNotify(i 0x08000000, i 0, p 0, p 0)'
!macroend

!macro customUnInstall
  DeleteRegKey HKCU "${VX_CLIENT}"
  DeleteRegKey HKCU "Software\Classes\${VX_PROGID}"
  DeleteRegValue HKCU "Software\RegisteredApplications" "Vertex"
  System::Call 'shell32::SHChangeNotify(i 0x08000000, i 0, p 0, p 0)'
!macroend
