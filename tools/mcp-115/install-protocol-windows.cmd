@echo off
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0install-protocol-windows.ps1"
if %ERRORLEVEL% NEQ 0 (
  echo Failed to register mcp115:// protocol.
  pause
  exit /b %ERRORLEVEL%
)
echo Done! You can now click "One-Click Launch MCP" in 115master settings.
pause
