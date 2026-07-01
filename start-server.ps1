$ErrorActionPreference = "Stop"
Set-Location -LiteralPath $PSScriptRoot
& "D:\nodejs\node.exe" "server.js" *> (Join-Path $PSScriptRoot "server.start.log")
