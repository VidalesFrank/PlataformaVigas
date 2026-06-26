@echo off
title StructBIM — Plataforma Despiece Vigas NSR-10

echo.
echo  StructBIM — Plataforma de Despiece de Vigas NSR-10
echo  ===================================================
echo.
echo  Iniciando servidores con codigo actualizado...
echo.

:: Backend con tsx watch (recarga automaticamente al cambiar codigo)
echo  [1/2] Backend en puerto 3001 (watch mode)...
start "StructBIM Backend" cmd /k "title StructBIM-Backend && cd /d C:\00_Desarrollo\PlataformaDespieceVigas\backend && npx tsx watch src/app.ts"

:: Esperar a que el backend levante
timeout /t 4 /nobreak > nul

:: Frontend con Vite
echo  [2/2] Frontend en puerto 5173...
start "StructBIM Frontend" cmd /k "title StructBIM-Frontend && cd /d C:\00_Desarrollo\PlataformaDespieceVigas\frontend && npm run dev"

:: Esperar y abrir navegador
timeout /t 5 /nobreak > nul
start http://localhost:5173

echo.
echo  Backend:  http://localhost:3001  (tsx watch — recarga al guardar cambios)
echo  Frontend: http://localhost:5173
echo.
echo  IMPORTANTE: Mantener estas ventanas abiertas mientras trabaja.
echo  Para detener: cerrar las ventanas "StructBIM Backend" y "StructBIM Frontend"
echo.
pause
