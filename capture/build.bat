@echo off
rem Builds capture\build\auteur-capture.exe (the capture helper mcp\capture.mjs starts) and auteur-testwin.exe (a test
rem window for capture\test.mjs) with MSVC and the Windows SDK's C++/WinRT headers. Static CRT, no other libraries.
setlocal
cd /d "%~dp0"
where node >nul 2>&1 || (echo Node.js was not found: the build needs it, as Auteur itself does. & exit /b 1)
set "OUT=build"
rem Another folder, so a new helper can be tried while the built one is in use.
if defined AUTEUR_CAPTURE_OUT set "OUT=%AUTEUR_CAPTURE_OUT%"
if not exist "%OUT%" mkdir "%OUT%"
rem What is compiled, with which options, and what need not be: ..\tools\build-cpp.mjs. AUTEUR_FULL=1 compiles everything.
node ..\tools\build-cpp.mjs capture --current && (echo Built capture\%OUT%\auteur-capture.exe: nothing it is made of has changed since & exit /b 0)
where cl >nul 2>&1 && goto have_cl
set "VCVARS="
set "VSWHERE=%ProgramFiles(x86)%\Microsoft Visual Studio\Installer\vswhere.exe"
if not exist "%VSWHERE%" goto no_vswhere
setlocal EnableDelayedExpansion
for /f "usebackq delims=" %%I in (`""!VSWHERE!" -latest -products * -requires Microsoft.VisualStudio.Component.VC.Tools.x86.x64 -property installationPath"`) do if exist "%%I\VC\Auxiliary\Build\vcvars64.bat" set "VCVARS=%%I\VC\Auxiliary\Build\vcvars64.bat"
endlocal & set "VCVARS=%VCVARS%"
:no_vswhere
if not defined VCVARS (echo Visual Studio's C++ compiler was not found. & exit /b 1)
call "%VCVARS%" >nul
where cl >nul 2>&1 || (echo cl.exe is still not available. & exit /b 1)
:have_cl
node ..\tools\build-cpp.mjs capture || exit /b 1
echo Built capture\%OUT%\auteur-capture.exe
exit /b 0
