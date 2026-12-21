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
- Personalización por carpeta (clic derecho → **Personalizar…**): color, tamaño y cuadrícula.
  - **Color de Windows**: toma el color de énfasis del sistema y lo sigue si cambia. También hay colores fijos.
  - **Estilo de icono**: Cristal, Clásica o Contorno, más la opción **Sin fondo** (sin cristal ni borde).
  - **Tamaño**: deslizador (84–240 px), atajos Pequeña / Mediana / Grande / Enorme y botón para aplicarlo a todas.
  - **Seguir cuadrícula**: al soltar una carpeta se ajusta al hueco libre más cercano; el botón *Ordenar todas* las alinea de una vez.
- Icono en la bandeja del sistema: añadir carpetas, iniciar con Windows.

## Uso (Windows)
Requiere [Node.js](https://nodejs.org).

- `Glass Folders.vbs` — iniciar la app.
- `Portable.bat` — iniciar la app con terminal.
- `Crear-EXE.bat` — genera `dist\Glass Folders-win32-x64\Glass Folders.exe`, que no necesita terminal.

Diagnóstico: `%APPDATA%\Glass Folders\glass-folders.log`.

## Desarrollo
```
npm install
npm start
```
