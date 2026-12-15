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
if not exist build mkdir build
lib /nologo /machine:x64 /def:ViceHook.def /out:build\ViceHook.lib >nul || exit /b 1
cl /nologo /std:c++17 /O2 /EHsc /MT /LD /utf-8 /W3 /Brepro /D_CRT_SECURE_NO_WARNINGS /Isrc /I"%VICEHOOK_SDK%\inc" /Fobuild\ ^
  src\auteur.cpp ^
  src\engine\guarded.cpp ^
  src\engine\spawn.cpp ^
  src\engine\world.cpp ^
  src\engine\metaped.cpp ^
  src\engine\looks_body.cpp ^
  src\engine\protagonists.cpp ^
  src\engine\vehiclemods.cpp ^
  src\engine\tasks_blips_cam.cpp ^
  src\engine\scripts_anim_scene.cpp ^
  src\engine\hooks_mem.cpp ^
  src\engine\pools.cpp ^
  src\engine\weapons.cpp ^
  src\runtime\runtime.cpp ^
  src\runtime\ledger.cpp ^
  src\runtime\groups_rules.cpp ^
  src\runtime\probe_trace.cpp ^
  /Fe:build\Auteur.asi /link /NOLOGO /Brepro /LIBPATH:build ViceHook.lib user32.lib
if errorlevel 1 exit /b 1
echo Built addon\build\Auteur.asi
exit /b 0
