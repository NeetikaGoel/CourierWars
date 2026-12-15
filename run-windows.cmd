@echo off
rem Courier War runner for Windows. Double-click this file to start the game, or run it from a
rem terminal at the repository root:
rem
rem   run-windows.cmd               start the whole game (same as: run-windows.cmd start)
rem   run-windows.cmd check         check that MySQL, the cache, the API and the frontend answer
rem   run-windows.cmd test          run the frontend tests, the type check and build, and the backend tests
rem   run-windows.cmd screenshots   play two bot matches and refresh docs\screenshots (game must be running)
rem   run-windows.cmd stop-cache    stop the background cache server
rem   run-windows.cmd help          show this list
rem
rem In PowerShell, type .\run-windows.cmd instead; in Git Bash, ./run-windows.cmd (or bash run-linux.sh).
rem In VS Code, double-clicking only opens this file: open the terminal (Ctrl+`) and type .\run-windows.cmd.
rem The steps themselves live in run-linux.sh;
rem this file finds Git Bash and runs that same script with it.
setlocal EnableExtensions
cd /d "%~dp0"

rem Find Git Bash (installed with Git for Windows). Not WSL's bash, which cannot run the Windows PHP/Node.
set "BASH_EXE="
if exist "%ProgramFiles%\Git\bin\bash.exe" set "BASH_EXE=%ProgramFiles%\Git\bin\bash.exe"
if not defined BASH_EXE if exist "%ProgramFiles(x86)%\Git\bin\bash.exe" set "BASH_EXE=%ProgramFiles(x86)%\Git\bin\bash.exe"
if not defined BASH_EXE if exist "%LocalAppData%\Programs\Git\bin\bash.exe" set "BASH_EXE=%LocalAppData%\Programs\Git\bin\bash.exe"
if not defined BASH_EXE for /f "delims=" %%G in ('where git 2^>nul') do if not defined BASH_EXE if exist "%%~dpG..\bin\bash.exe" set "BASH_EXE=%%~dpG..\bin\bash.exe"
if not defined BASH_EXE (
    echo ERROR: Git Bash was not found. Install Git for Windows from https://git-scm.com/download/win
    echo and run this file again.
    set "RUN_EXIT=1"
    goto :finish
)

rem First run: create courier-war-game\.env (gitignored) and let the user type the MySQL password into it.
set "COMMAND=%~1"
if "%COMMAND%"=="" set "COMMAND=start"
if /i "%COMMAND%"=="start" if not exist "courier-war-game\.env" (
    copy /y "courier-war-game\.env.example" "courier-war-game\.env" >nul
    echo First run: created courier-war-game\.env for your local settings. It is never committed.
    echo Notepad will open it now. Put your MySQL password between the quotes on the line
    echo DB_PASSWORD='' then save and close Notepad to continue.
    start /wait notepad "courier-war-game\.env"
)

set "COURIER_RUNNER=run-windows.cmd"
"%BASH_EXE%" "%~dp0run-linux.sh" %*
set "RUN_EXIT=%ERRORLEVEL%"

:finish
rem Keep the window open after a double-click so the output can be read (set COURIER_NO_PAUSE=1 to skip the pause).
echo.
if not defined COURIER_NO_PAUSE pause
endlocal & exit /b %RUN_EXIT%
