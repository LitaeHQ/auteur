@echo off
rem Builds the simulated game into build\sim: ViceHook.dll (the stand-in), auteur-sim.exe, and a copy of the addon.
rem Needs addon\build.bat to have run, and node (for the generated header).
setlocal
cd /d "%~dp0"
rem AUTEUR_SLOT: this build's own folders (build\sim-<slot>, addon\build-<slot>), so several can run at once.
set "OUT=%~dp0..\..\build\sim"
set "ADDON=%~dp0..\..\addon\build"
if not "%AUTEUR_SLOT%"=="" set "OUT=%~dp0..\..\build\sim-%AUTEUR_SLOT%"
if not "%AUTEUR_SLOT%"=="" set "ADDON=%~dp0..\..\addon\build-%AUTEUR_SLOT%"
if not exist "%OUT%" mkdir "%OUT%"
set "SDK=%~dp0..\..\upstream\vicehook\sdk"
rem Compiling takes about ten processor seconds, and finding the compiler some more: neither is needed when nothing the
rem simulator is made of has changed since the last build here (inputs.mjs compares contents, not dates). The addon is
rem copied every time. AUTEUR_FULL=1 compiles in any case, for example after an update of the compiler.
node inputs.mjs --current && goto data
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
node gen.mjs || exit /b 1
cl /nologo /std:c++17 /O2 /EHa /MT /LD /utf-8 /W3 /D_CRT_SECURE_NO_WARNINGS /I"%SDK%\inc" /I"%~dp0..\..\addon\src" /I"%OUT%" /Fo"%OUT%\\" sim.cpp /Fe:"%OUT%\ViceHook.dll" /link /NOLOGO /IMPLIB:"%OUT%\ViceHookSim.lib" || exit /b 1
cl /nologo /std:c++17 /O2 /EHsc /MT /utf-8 /W3 /Fo"%OUT%\\" host.cpp /Fe:"%OUT%\auteur-sim.exe" /link /NOLOGO || exit /b 1
node inputs.mjs --built || exit /b 1
goto addon
:data
rem What it knows of the game is made again when that, or how it is made, has changed (at once done when not).
node truth\data.mjs || exit /b 1
:addon
copy /y "%ADDON%\Auteur.asi" "%OUT%\Auteur.asi" >nul || exit /b 1
echo Built %OUT%\auteur-sim.exe
exit /b 0
