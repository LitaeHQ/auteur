@echo off
rem Builds capture\build\auteur-capture.exe (the capture helper mcp\capture.mjs starts) and auteur-testwin.exe (a test
rem window for capture\test.mjs) with MSVC and the Windows SDK's C++/WinRT headers. Static CRT, no other libraries.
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

set "OUT=build"
rem Another folder, so a new helper can be tried while the built one is in use.
if defined AUTEUR_CAPTURE_OUT set "OUT=%AUTEUR_CAPTURE_OUT%"
if not exist "%OUT%" mkdir "%OUT%"
cl /nologo /std:c++20 /O2 /EHsc /MT /utf-8 /W3 /MP /permissive- /DUNICODE /D_UNICODE /D_CRT_SECURE_NO_WARNINGS /Fo"%OUT%\\" ^
  capture.cpp grab.cpp tap.cpp hudtext.cpp soundtap.cpp media.cpp common.cpp ^
  /Fe:"%OUT%\auteur-capture.exe" /link /NOLOGO /SUBSYSTEM:CONSOLE ^
  d3d11.lib dxgi.lib d2d1.lib dwrite.lib dwmapi.lib user32.lib gdi32.lib ole32.lib oleaut32.lib windowscodecs.lib runtimeobject.lib ^
  mfplat.lib mfreadwrite.lib mfuuid.lib mf.lib mmdevapi.lib propsys.lib winmm.lib
if errorlevel 1 exit /b 1
cl /nologo /std:c++17 /O2 /EHsc /MT /utf-8 /W3 /DUNICODE /D_UNICODE /D_CRT_SECURE_NO_WARNINGS /Fo"%OUT%\\" testwin.cpp ^
  /Fe:"%OUT%\auteur-testwin.exe" /link /NOLOGO /SUBSYSTEM:CONSOLE user32.lib gdi32.lib winmm.lib
if errorlevel 1 exit /b 1
echo Built capture\%OUT%\auteur-capture.exe
exit /b 0
