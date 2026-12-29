@echo off
rem Builds addon\build\Auteur.asi with MSVC (Visual Studio or the Build Tools, "Desktop development with C++") and Node.
rem The ViceHook SDK headers are the submodule's (..\upstream\vicehook\sdk); set VICEHOOK_SDK to use another.
rem What is compiled, with which options, and what need not be: ..\tools\build-cpp.mjs. AUTEUR_FULL=1 compiles everything.
setlocal
cd /d "%~dp0"
set "HERE=%CD%"
where node >nul 2>&1 || (echo Node.js was not found: the build needs it, as Auteur itself does. & exit /b 1)
if "%VICEHOOK_SDK%"=="" set "VICEHOOK_SDK=%HERE%\..\upstream\vicehook\sdk"
if not exist "%VICEHOOK_SDK%\inc\main.h" (echo Can't find %VICEHOOK_SDK%\inc\main.h & exit /b 1)
rem AUTEUR_SLOT gives this build its own output folder (build-<slot>), so several can run at once.
set "OUT=build"
if not "%AUTEUR_SLOT%"=="" set "OUT=build-%AUTEUR_SLOT%"
if not exist "%OUT%" mkdir "%OUT%"
rem Finding the compiler takes longer than seeing that nothing has to be compiled.
node ..\tools\build-cpp.mjs addon --current && (echo Built addon\%OUT%\Auteur.asi: nothing it is made of has changed since & exit /b 0)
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
lib /nologo /machine:x64 /def:ViceHook.def /out:"%OUT%\ViceHook.lib" >nul || exit /b 1
rem Every .cpp under src\engine and src\runtime is part of the addon: a new module is a new file, nothing to list.
node ..\tools\build-cpp.mjs addon || exit /b 1
echo Built addon\%OUT%\Auteur.asi
exit /b 0
