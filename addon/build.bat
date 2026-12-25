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
rem What the sound part is made of, as a hash: that part stays in a running game when the addon is loaded anew, and says so when
rem it is not this one's (src\ownoutput.h). Line endings do not count.
set "SOUND="
for /f "usebackq delims=" %%T in (`powershell -NoProfile -Command "$t=(@('src\ownoutput.h','src\soundtap.h','src\json.h','src\engine\ownoutput.cpp','src\engine\ownoutput_objects.cpp','src\engine\soundtap.cpp') | ForEach-Object { [IO.File]::ReadAllText((Resolve-Path $_)) }) -join '' -replace [string][char]13,''; -join ([Security.Cryptography.SHA256]::Create().ComputeHash([Text.Encoding]::UTF8.GetBytes($t))[0..7] | ForEach-Object { $_.ToString('x2') })"`) do set "SOUND=%%T"
if "%SOUND%"=="" (echo The hash of the sound sources could not be made. & exit /b 1)
rem Only what changed is compiled again: a source newer than its object, or everything when a header or this file is newer
rem than the oldest object. auteur.cpp carries the stamp, so it is always compiled. AUTEUR_FULL=1 compiles everything.
set "SOURCES="
for /f "usebackq delims=" %%S in (`powershell -NoProfile -Command "$o='%OUT%'; $src=@(Get-ChildItem src\auteur.cpp,src\engine\*.cpp,src\runtime\*.cpp); $h=@(Get-ChildItem src -Recurse -Filter *.h)+@(Get-ChildItem '%VICEHOOK_SDK%\inc' -Filter *.h)+@(Get-Item build.bat); $newest=($h | Measure-Object LastWriteTimeUtc -Maximum).Maximum; $all=$env:AUTEUR_FULL -eq '1'; $need=@($src | Where-Object { $j=Join-Path $o ($_.BaseName+'.obj'); $all -or $_.Name -eq 'auteur.cpp' -or -not (Test-Path $j) -or (Get-Item $j).LastWriteTimeUtc -lt $_.LastWriteTimeUtc -or (Get-Item $j).LastWriteTimeUtc -lt $newest }); ($need | ForEach-Object { Resolve-Path -Relative $_.FullName }) -join ' '"`) do set "SOURCES=%%S"
cl /nologo /c /std:c++17 /O2 /EHsc /MT /LD /utf-8 /W3 /MP /Brepro /D_CRT_SECURE_NO_WARNINGS /DAUTEUR_BUILT=\"%STAMP%\" /DAUTEUR_SOUND_SOURCES=\"%SOUND%\" /Isrc /I"%VICEHOOK_SDK%\inc" /Fo"%OUT%\\" %SOURCES%
if errorlevel 1 exit /b 1
rem The objects of the sources there are, not every object in the folder: a removed source must not stay in the addon.
set "OBJS="
for %%F in (src\auteur.cpp src\engine\*.cpp src\runtime\*.cpp) do call set "OBJS=%%OBJS%% "%OUT%\%%~nF.obj""
link /NOLOGO /DLL /Brepro /OUT:"%OUT%\Auteur.asi" /IMPLIB:"%OUT%\Auteur.lib" /LIBPATH:"%OUT%" %OBJS% ViceHook.lib user32.lib
if errorlevel 1 exit /b 1
echo Built addon\%OUT%\Auteur.asi
exit /b 0
