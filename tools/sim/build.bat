@echo off
rem Builds the simulated game into build\sim: ViceHook.dll (the stand-in), auteur-sim.exe, and a copy of the addon.
rem Needs addon\build.bat to have run, and node (for the generated header).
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
:have_cl
set "OUT=%~dp0..\..\build\sim"
set "SDK=%~dp0..\..\upstream\vicehook\sdk"
node gen.mjs || exit /b 1
cl /nologo /std:c++17 /O2 /EHa /MT /LD /utf-8 /W3 /D_CRT_SECURE_NO_WARNINGS /I"%SDK%\inc" /I"%~dp0..\..\addon\src" /I"%OUT%" /Fo"%OUT%\\" sim.cpp /Fe:"%OUT%\ViceHook.dll" /link /NOLOGO /IMPLIB:"%OUT%\ViceHookSim.lib" || exit /b 1
cl /nologo /std:c++17 /O2 /EHsc /MT /utf-8 /W3 /Fo"%OUT%\\" host.cpp /Fe:"%OUT%\auteur-sim.exe" /link /NOLOGO || exit /b 1
copy /y "%~dp0..\..\addon\build\Auteur.asi" "%OUT%\Auteur.asi" >nul || exit /b 1
echo Built build\sim\auteur-sim.exe
exit /b 0
