Set sh = CreateObject("WScript.Shell")
Set fso = CreateObject("Scripting.FileSystemObject")
folder = fso.GetParentFolderName(WScript.ScriptFullName)
sh.CurrentDirectory = folder
If sh.Run("cmd /c node -v", 0, True) <> 0 Then
  MsgBox "Necesitas instalar Node.js (https://nodejs.org) para usar Glass Folders.", 48, "Glass Folders"
  WScript.Quit
End If
' primera vez: instala dependencias (puede tardar un minuto; no se ve ninguna ventana)
If Not fso.FolderExists(folder & "\node_modules") Then
  MsgBox "Primera ejecucion: se van a instalar las dependencias. Puede tardar uno o dos minutos; las carpetas apareceran solas cuando termine.", 64, "Glass Folders"
End If
sh.Run "cmd /c _run.bat", 0, False
