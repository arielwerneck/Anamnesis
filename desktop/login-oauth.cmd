@echo off
setlocal
cd /d "%~dp0"
set "PI_CODING_AGENT_DIR=%~dp0data\agent"
echo Digite /login, escolha o provedor e conclua o acesso no navegador.
echo Ao terminar, digite /quit e reinicie o Pi Studio.
echo.
"%~dp0runtime\node.exe" "%~dp0node_modules\@earendil-works\pi-coding-agent\dist\bundle\cli.js" --no-session
pause
