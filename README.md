# Glass Folders

Carpetas dinámicas de cristal (estilo *clean glass*) para el escritorio de Windows.
Cada carpeta es una ficha de cristal que se expande en columnas hacia la derecha, como el Finder de Mac.

## Características
- Fichas de cristal (acrílico de Windows 11) con vista previa de los primeros archivos.
- Al abrir una carpeta, sus subcarpetas se despliegan en columnas hacia la derecha.
- Crear carpetas dentro de carpetas (botón **+** de cada columna) y renombrar con **F2**.
- Arrastrar y soltar para copiar o mover (dentro de la misma ficha se mueve).
- Iconos reales de accesos directos `.lnk` y `.url`.
- Visibles solo en el escritorio (se ocultan al usar otras ventanas). Atajo `Ctrl+Alt+D` para mostrar/ocultar.
- Icono en la bandeja del sistema: añadir carpetas, color, iniciar con Windows.

## Uso (Windows)
Requiere [Node.js](https://nodejs.org).

- `Glass Folders.vbs` — inicia la app sin ventana de terminal.
- `Portable.bat` — inicia la app con terminal (para ver errores).
- `Crear-EXE.bat` — genera `dist\Glass Folders-win32-x64\Glass Folders.exe`, que no necesita terminal.

Diagnóstico: `%APPDATA%\Glass Folders\glass-folders.log`.

## Desarrollo
```
npm install
npm start
```
