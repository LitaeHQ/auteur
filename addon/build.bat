@echo off
rem Builds addon\build\Auteur.asi with MSVC (Visual Studio or the Build Tools, "Desktop development with C++").
rem The ViceHook SDK headers are the submodule's (..\upstream\vicehook\sdk); set VICEHOOK_SDK to use another.
setlocal
cd /d "%~dp0"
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

if "%VICEHOOK_SDK%"=="" set "VICEHOOK_SDK=%~dp0..\upstream\vicehook\sdk"
if not exist "%VICEHOOK_SDK%\inc\main.h" (echo Can't find %VICEHOOK_SDK%\inc\main.h & exit /b 1)
rem AUTEUR_SLOT gives this build its own output folder (build-<slot>), so several can run at once.
set "OUT=build"
if not "%AUTEUR_SLOT%"=="" set "OUT=build-%AUTEUR_SLOT%"
if not exist "%OUT%" mkdir "%OUT%"
lib /nologo /machine:x64 /def:ViceHook.def /out:"%OUT%\ViceHook.lib" >nul || exit /b 1
rem Every .cpp under src\engine and src\runtime is part of the addon: a new module is a new file, nothing to list.
rem The stamp that tells this build from the next (hello and the journal carry it): date and time, no spaces.
for /f "usebackq delims=" %%T in (`powershell -NoProfile -Command "Get-Date -Format yyyyMMdd-HHmmss"`) do set "STAMP=%%T"
cl /nologo /std:c++17 /O2 /EHsc /MT /LD /utf-8 /W3 /MP /Brepro /D_CRT_SECURE_NO_WARNINGS /DAUTEUR_BUILT=\"%STAMP%\" /Isrc /I"%VICEHOOK_SDK%\inc" /Fo"%OUT%\\" ^
  src\auteur.cpp src\engine\*.cpp src\runtime\*.cpp ^
  /Fe:"%OUT%\Auteur.asi" /link /NOLOGO /Brepro /LIBPATH:"%OUT%" ViceHook.lib user32.lib
if errorlevel 1 exit /b 1
echo Built addon\%OUT%\Auteur.asi
exit /b 0
