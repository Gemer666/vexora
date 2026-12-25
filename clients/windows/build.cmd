@echo off
rem Сборка VEXORA для Windows: нужен .NET 8 SDK (https://dotnet.microsoft.com/download/dotnet/8.0)
rem Результат: publish\VEXORA.exe (один файл, .NET внутри, ничего ставить не нужно)
cd /d "%~dp0"
dotnet publish Vexora.Windows.csproj -c Release -r win-x64 --self-contained true ^
  -p:PublishSingleFile=true -p:IncludeNativeLibrariesForSelfExtract=true -o publish
if errorlevel 1 exit /b 1
echo.
echo Готово: %~dp0publish\VEXORA.exe
echo Установщик (нужен Inno Setup 6): iscc installer.iss
