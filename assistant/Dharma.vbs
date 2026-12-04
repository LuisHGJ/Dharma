' Inicia o Dharma em segundo plano (sem janela de console).
' Para ver mensagens de erro, use no terminal: python assistant\dharma.py
Option Explicit

Dim fso, shell, pasta, alvo, py
Set fso = CreateObject("Scripting.FileSystemObject")
Set shell = CreateObject("WScript.Shell")

pasta = fso.GetParentFolderName(WScript.ScriptFullName)
alvo = fso.BuildPath(pasta, "dharma.py")

py = "C:\Users\luis\AppData\Local\Programs\Python\Python314\pythonw.exe"
If Not fso.FileExists(py) Then py = "pythonw.exe"

shell.CurrentDirectory = pasta
shell.Run """" & py & """ """ & alvo & """", 0, False
