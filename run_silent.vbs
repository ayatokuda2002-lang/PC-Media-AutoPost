Set shell = CreateObject("WScript.Shell")
Set fso = CreateObject("Scripting.FileSystemObject")
dir = fso.GetParentFolderName(WScript.ScriptFullName)
If Not fso.FolderExists(dir & "\logs") Then fso.CreateFolder(dir & "\logs")
cmd = "cmd /c cd /d """ & dir & """ && ""C:\Program Files\nodejs\node.exe"" auto_post.js >> """ & dir & "\logs\autopost.log"" 2>&1"
shell.Run cmd, 0, False
