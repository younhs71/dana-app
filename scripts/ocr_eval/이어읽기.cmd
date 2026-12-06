@echo off
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0laptop.ps1" -Resume %*
pause
