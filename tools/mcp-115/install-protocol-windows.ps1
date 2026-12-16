$ErrorActionPreference = 'Stop'

$ScriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$NodeCmd = Get-Command node -ErrorAction SilentlyContinue
if (-not $NodeCmd) {
  Write-Error "Node.js not found in PATH. Please install Node.js 20+ first."
  exit 1
}

$NodePath = $NodeCmd.Source
$HandlerPath = Join-Path $ScriptDir 'protocol-handler.mjs'
$VbsPath = Join-Path $ScriptDir 'launch-protocol.vbs'

$VbsContent = @"
Set args = WScript.Arguments
If args.Count > 0 Then
  uri = args(0)
Else
  uri = "mcp115://start"
End If
Set shell = CreateObject("WScript.Shell")
shell.Run """$NodePath"" ""$HandlerPath"" """ & uri & """", 0, False
"@
Set-Content -Path $VbsPath -Value $VbsContent -Encoding ASCII

$RegBase = 'HKCU:\Software\Classes\mcp115'
New-Item -Path $RegBase -Force | Out-Null
Set-ItemProperty -Path $RegBase -Name '(Default)' -Value 'URL:MCP 115 Bridge Protocol'
Set-ItemProperty -Path $RegBase -Name 'URL Protocol' -Value ''

$CmdKey = Join-Path $RegBase 'shell\open\command'
New-Item -Path $CmdKey -Force | Out-Null
Set-ItemProperty -Path $CmdKey -Name '(Default)' -Value "wscript.exe `"$VbsPath`" `"%1`""

Write-Host "[mcp-115] Registered mcp115:// protocol for current user (HKCU)."
Write-Host "[mcp-115] Handler: $HandlerPath"
