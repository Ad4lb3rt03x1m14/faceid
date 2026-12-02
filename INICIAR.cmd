@echo off
setlocal
cd /d "%~dp0"
set "FACE_NODE="
if defined AZURE_FACE_NODE_PATH if exist "%AZURE_FACE_NODE_PATH%" set "FACE_NODE=%AZURE_FACE_NODE_PATH%"
if defined FACE_NODE goto runtime_found
if exist "%~dp0runtime\node.exe" set "FACE_NODE=%~dp0runtime\node.exe"
if defined FACE_NODE goto runtime_found
for /f "delims=" %%N in ('where node.exe 2^>nul') do if not defined FACE_NODE set "FACE_NODE=%%N"
if defined FACE_NODE goto runtime_found
for /f "delims=" %%D in ('dir /b /ad /o-d "%ProgramFiles%\WindowsApps\OpenAI.CodexPrimaryRuntime*" 2^>nul') do if not defined FACE_NODE if exist "%ProgramFiles%\WindowsApps\%%D\dependencies\node\bin\node.exe" set "FACE_NODE=%ProgramFiles%\WindowsApps\%%D\dependencies\node\bin\node.exe"
if defined FACE_NODE goto runtime_found
echo Node.js nao encontrado. Use Node 22.16 ou superior disponibilizado pelo time de TI.
echo Alternativas: executar start.ps1 ou colocar um runtime autorizado em runtime\node.exe.
echo O pacote nao inclui Node.js e nao instala componentes.
pause
exit /b 1

:runtime_found
if exist ".env" goto configured
copy /y ".env.example" ".env" >nul
echo Arquivo .env criado. Preencha AZURE_FACE_ENDPOINT e AZURE_FACE_KEY.
echo Coloque as fotos em data\referencias e execute INICIAR.cmd novamente.
pause
exit /b 1

:configured
echo O aplicativo abrira a pagina automaticamente no Microsoft Edge.
echo Para encerrar o aplicativo, pressione Ctrl+C nesta janela.
"%FACE_NODE%" --env-file=.env src/server.mjs
set "FACE_EXIT=%ERRORLEVEL%"
if not "%FACE_EXIT%"=="0" pause
exit /b %FACE_EXIT%
