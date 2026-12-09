<p align="center">
  <img src="docs/media/logo.png" alt="Unreal Skin Editor" width="128">
</p>


<p align="left">
<img title="Divisor_00" src="https://i.imgur.com/hybBZiG.png">
</p>
  
<h1 align="center">Unreal Skin Editor</h1>

<p align="center">
  Skin viewer and previewer for <b>Unreal Gold 227 (OldUnreal)</b>.<br>
  Electron · TypeScript · three.js
</p>

---

> **Tired of painting a skin blindfolded, compiling, launching the game and finding out the Skaarj's ear ended up on its knee?**
> **Of having no idea where the mesh seams begin and end?**
> **Of swearing that pixel belonged to the arm?**
>
> Well, those days are over. Now you see everything first.

---

<!--
<p align="center">
  <img src="docs/media/demo.gif" alt="Editor demo" width="900">
</p>
-->


## What is it?

**Unreal Skin Editor** is a tool for previewing Unreal Gold 227 skins. It doesn't replace your image editor: you paint in Photoshop, GIMP or whatever you like, and the app instantly shows you how that texture looks on the animated 3D model.

It reads packages straight from your game install, helps you understand which part of the UV maps to which part of the mesh and, once the skin is ready, exports it as a folder ready to install and compile, without touching a single file in the game folder.

## Features

### Package and mesh explorer
- Scans the game packages and lists their meshes grouped by package.
- Search box to find any mesh instantly.
- Native UE1 LodMesh reading, with wedges, SpecialVerts and the Origin, Scale and RotOrigin transform applied just like in the game.

### 3D viewer
- Vertex animations with sequence picker, Play/Pause, frame-by-frame stepping and A–B range playback.
- Camera orbit, zoom, pan and roll (Q/E or Ctrl + drag), with reset to front view.
- Matte, shiny or unlit lighting.
- Smooth or pixelated texture filtering, to see it like the original engine.
- Simultaneous 3-angle view.
- Configurable mesh color for untextured models.

### UV panel
- UV template with every triangle edge drawn over the texture.
- **UV ↔ 3D marker:** hover over the UV and see exactly where it lands on the model, as a 3D sphere, as a mark painted on the surface, or both. Color, mode and radius are configurable.
- UV template export with background, to paint over in your favorite editor.

### Textures and slots
- Decodes the game's original textures (P8, DXT1, DXT3, DXT5 and BGRA8) and applies them to the mesh.
- Load your own textures per slot in PNG, BMP, JPG or TGA, with drag and drop onto the viewer or the UV panel.
- **Live reload:** edit the PNG in Photoshop, GIMP or whatever you use, save, and the model updates on its own.
- Per-slot button to remove your texture or hide the original, with restore and a global "Show originals" toggle.
- Export of the original textures.

### Quick touch-ups
- Simple brush to mark or touch up, on a separate layer per slot, without destroying your texture.
- Paint directly on the 3D model or on the UV.
- Hard-pixel brush, perfect for that era's style.
- Per-stroke undo and a cursor that shows the real brush size.

### Compare
- Compare the original texture against yours with a sliding divider, both in the 3D viewer and the UV panel.

### Projects
- `.usproj` projects to open and save your work, with a recent files list.
- Pre-export checklist, so nothing is missing.

### Export
- Generates the skin folder with the UnrealScript package (`.uc`), the `.int` and `.est` files, the PNGs and a readme with install instructions.
- Validates names against the game's rules (for example, the package must start with the mesh name).
- **Never writes inside the game folder.** It only reads it.

### Capture
- PNG capture of the viewer.
- **Turntable GIF:** record a GIF of the model spinning, with configurable size, frame count and FPS.

### Phone viewer
<!--
<p align="center">
  <img src="docs/media/remote.gif" alt="Remote viewer on a phone" width="300">
</p>
-->


- Open the 3D viewer on your phone over your local network by scanning a QR code.
- Live sync with the editor: mesh, animation, textures and painting.
- Touch gestures: one finger to orbit, pinch to zoom and two-finger twist to roll.
- Token-protected access, limited to your private network.

### Interface
- Professional tool-style layout: explorer, sectioned inspector, status bar and resizable panels that remember their size.
- Panels can be hidden from the View menu.
- Four themes: **Unreal** (green), **Classic** (blue), **Gold** and **Ice** (light blue).
- English by default with optional Spanish, switchable live.
- Keyboard shortcuts for animation, camera and tools (Space for Play/Pause, Q/E to roll and more).

<!--
## Screenshots

| 3D viewer | UV panel | Compare |
|---|---|---|
| ![](docs/media/viewer.png) | ![](docs/media/uv.png) | ![](docs/media/compare.png) |
-->

## Requirements

- Windows
- Unreal Gold 227 (OldUnreal) installed, by default at `C:\UnrealGold`
- To build from source: Node.js 20 or newer

## Download

Grab the portable executable from [Releases](https://github.com/AdrielXXO/UnrealSkinEditor/releases). No installation needed: just open it.

> Since the executable isn't signed, Windows SmartScreen may show a warning the first time. Click "More info" and then "Run anyway".

## Build from source

```bash
git clone https://github.com/AdrielXXO/UnrealSkinEditor.git
cd UnrealSkinEditor
npm install
npm run dev
```

| Script | What it does |
|---|---|
| `npm run dev` | Runs the app in development mode |
| `npm run build` | Builds the app |
| `npm run typecheck` | Checks TypeScript types |
| `npm run dist:win` | Builds the portable `.exe` into `Build-Windows/` |

You can also build the executable with `build-windows.bat`.

## How to use

1. Open the app; it detects your game install.
2. Pick a mesh in the explorer.
3. Drag your texture onto any slot, or paint directly on the model.
4. Use the UV marker to locate each area and the compare view to check your changes.
5. Export the skin and follow the readme instructions to install it.

## Stack

- [Electron](https://www.electronjs.org/) and [electron-vite](https://electron-vite.org/)
- [TypeScript](https://www.typescriptlang.org/)
- [three.js](https://threejs.org/)
- [gifenc](https://github.com/mattdesl/gifenc), [chokidar](https://github.com/paulmillr/chokidar), [ws](https://github.com/websockets/ws) and [qrcode](https://github.com/soldair/node-qrcode)

## Disclaimer

This project is not affiliated with Epic Games or OldUnreal. It does not redistribute any original game textures or meshes: it reads them from your own install. The textures you create are yours.

## License

[MIT](LICENSE)

---

<p align="center">Made by Adriel Galati for the Unreal community.</p>

<p align="center">
  <img title="Green_Bar_00" src="https://i.imgur.com/aNa0PsO.png">
</p>

<p align="center">
  <a href="https://oldunreal.com/" target="_blank">
    <img src="https://i.imgur.com/7rB2h7a.jpeg" width="200" />
  </a>
  <a href="https://unrealredux.com/" target="_blank">
    <img src="https://i.imgur.com/CwjKIgM.png" width="200" />
  </a>
  <a href="https://www.unrealsp.org/" target="_blank">
    <img src="https://i.imgur.com/RUdAF58.png" width="200" />
  </a>
</p>

<p align="center">
  A huge thank you to OldUnreal for the incredible maintenance of this masterpiece over the years. Also, to the UnrealSP community, whose forums have been a cornerstone for fans.
</p>

<p align="center">
  <img title="Green_Bar_01" src="https://i.imgur.com/aNa0PsO.png">
</p>



---


<p align="center">
  <img src="docs/media/logo.png" alt="Unreal Skin Editor" width="128">
</p>

<p align="left">
<img title="Divisor_00" src="https://i.imgur.com/ZCWkirw.png">
</p>

<h1 align="center">Unreal Skin Editor</h1>

<p align="center">
  Visor y previsualizador de skins para <b>Unreal Gold 227 (OldUnreal)</b>.<br>
  Electron · TypeScript · three.js
</p>

---

> **¿Cansado de pintar una skin a ciegas, compilar, abrir el juego y descubrir que la oreja del Skaarj terminó en la rodilla?**
> **¿De no tener idea dónde empiezan y terminan los límites de las mallas?**
> **¿De jurar que ese píxel era del brazo?**
>
> Bueno, se terminó. Ahora se ve todo antes.

---

<!--
<p align="center">
  <img src="docs/media/demo.gif" alt="Demo del editor" width="900">
</p>
-->


## ¿Qué es?

**Unreal Skin Editor** es una herramienta para previsualizar skins de Unreal Gold 227. No reemplaza a tu editor de imágenes: vos pintás en Photoshop, GIMP o el que uses, y la app te muestra al instante cómo queda esa textura sobre el modelo 3D, con sus animaciones.

Lee los paquetes directamente desde la instalación del juego, te ayuda a entender qué zona del UV corresponde a qué parte del mesh y, cuando la skin está lista, la exporta en una carpeta lista para instalar y compilar, sin tocar ni un archivo de la carpeta del juego.

## Características

### Explorador de paquetes y meshes
- Escanea los paquetes del juego y lista sus meshes agrupados por paquete.
- Buscador para encontrar cualquier mesh al instante.
- Lectura nativa de LodMesh de UE1, con wedges, SpecialVerts y la transformación Origin, Scale y RotOrigin aplicada tal como en el juego.

### Visor 3D
- Animaciones por vértices con selector de secuencia, Play/Pausa, paso cuadro por cuadro y reproducción de un tramo A–B.
- Órbita, zoom, paneo y roll de cámara (Q/E o Ctrl + arrastrar), con reset a la vista frontal.
- Iluminación mate, con brillo o sin luz.
- Filtro de textura suave o pixelado, para verla como en el motor original.
- Vista de 3 ángulos simultáneos.
- Color de mesh configurable para modelos sin textura.

### Panel UV
- Plantilla UV con los bordes de cada triángulo dibujados sobre la textura.
- **Marcador UV ↔ 3D:** pasá el cursor por el UV y vas a ver exactamente dónde cae en el modelo, como esfera 3D, como marca pintada sobre la superficie o ambas. Color, modo y radio configurables.
- Exportación de la plantilla UV con fondo, para pintar encima en tu editor favorito.

### Texturas y slots
- Decodifica las texturas originales del juego (P8, DXT1, DXT3, DXT5 y BGRA8) y las aplica al mesh.
- Carga de texturas propias por slot en PNG, BMP, JPG o TGA, con arrastrar y soltar sobre el visor o el panel UV.
- **Recarga en vivo:** editá el PNG en Photoshop, GIMP o el que uses, guardá y el modelo se actualiza solo.
- Botón por slot para quitar tu textura u ocultar la original, con restaurar y un interruptor global de "Mostrar originales".
- Exportación de las texturas originales.

### Retoques rápidos
- Pincel simple para marcar o retocar, en una capa aparte por slot, sin destruir tu textura.
- Pintá directo sobre el modelo 3D o sobre el UV.
- Pincel de píxeles duros, ideal para el estilo de la época.
- Deshacer por trazo y cursor con el tamaño real del pincel.

### Comparar
- Compará la textura original contra la tuya con un divisor deslizable, tanto en el visor 3D como en el UV.

### Proyectos
- Proyectos `.usproj` para abrir y guardar tu trabajo, con lista de recientes.
- Checklist de verificaciones antes de exportar, para que no te falte nada.

### Exportación
- Genera la carpeta de la skin con el paquete UnrealScript (`.uc`), los archivos `.int` y `.est`, los PNG y un LEEME con las instrucciones de instalación.
- Valida los nombres según las reglas del juego (por ejemplo, el paquete tiene que empezar con el nombre del mesh).
- **Nunca escribe dentro de la carpeta del juego.** Solo la lee.

### Captura
- Captura PNG del visor.
- **GIF girando:** grabá un GIF del modelo dando la vuelta, con tamaño, cantidad de cuadros y FPS configurables.

### Visor en el celular
<!--
<p align="center">
  <img src="docs/media/remote.gif" alt="Visor remoto en el celular" width="300">
</p>
-->


- Abrí el visor 3D en tu celular desde la red local escaneando un código QR.
- Se sincroniza en vivo con el editor: mesh, animación, texturas y pintura.
- Gestos táctiles: un dedo para orbitar, pellizcar para zoom y girar con dos dedos para el roll.
- Acceso protegido con token y limitado a la red privada.

### Interfaz
- Diseño estilo herramienta profesional: explorador, inspector por secciones, barra de estado y paneles redimensionables que recuerdan su tamaño.
- Paneles ocultables desde el menú Ver.
- Cuatro temas: **Unreal** (verde), **Classic** (azul), **Gold** (dorado) e **Ice** (celeste).
- Inglés por defecto y español opcional, con cambio de idioma en vivo.
- Atajos de teclado para animación, cámara y herramientas (Espacio para Play/Pausa, Q/E para el roll y más).

<!--
## Capturas

| Visor 3D | Panel UV | Comparar |
|---|---|---|
| ![](docs/media/viewer.png) | ![](docs/media/uv.png) | ![](docs/media/compare.png) |
-->

## Requisitos

- Windows
- Unreal Gold 227 (OldUnreal) instalado, por defecto en `C:\UnrealGold`
- Para compilar desde el código: Node.js 20 o superior

## Descarga

Bajá el ejecutable portable desde [Releases](https://github.com/AdrielXXO/UnrealSkinEditor/releases). No necesita instalación: lo abrís y listo.

> Como el ejecutable no está firmado, Windows SmartScreen puede mostrar un aviso la primera vez. Tocá "Más información" y después "Ejecutar de todas formas".

## Compilar desde el código

```bash
git clone https://github.com/AdrielXXO/UnrealSkinEditor.git
cd UnrealSkinEditor
npm install
npm run dev
```

| Script | Qué hace |
|---|---|
| `npm run dev` | Abre la app en modo desarrollo |
| `npm run build` | Compila la app |
| `npm run typecheck` | Revisa los tipos de TypeScript |
| `npm run dist:win` | Genera el `.exe` portable en `Build-Windows/` |

También podés generar el ejecutable con `build-windows.bat`.

## Cómo se usa

1. Abrí la app; detecta la instalación del juego.
2. Elegí un mesh en el explorador.
3. Arrastrá tu textura al slot que quieras, o pintá directo sobre el modelo.
4. Usá el marcador UV para ubicar cada zona y el comparador para ver los cambios.
5. Exportá la skin y seguí las instrucciones del LEEME para instalarla.

## Stack

- [Electron](https://www.electronjs.org/) y [electron-vite](https://electron-vite.org/)
- [TypeScript](https://www.typescriptlang.org/)
- [three.js](https://threejs.org/)
- [gifenc](https://github.com/mattdesl/gifenc), [chokidar](https://github.com/paulmillr/chokidar), [ws](https://github.com/websockets/ws) y [qrcode](https://github.com/soldair/node-qrcode)

## Aviso

Este proyecto no está afiliado a Epic Games ni a OldUnreal. No redistribuye texturas ni meshes originales del juego: los lee desde tu propia instalación. Las texturas que crees son tuyas.

## Licencia

[MIT](LICENSE)

---

<p align="center">Hecho por Adriel Galati para la comunidad de Unreal.</p>

<p align="center">
<img title="Green_Bar_00" src="https://i.imgur.com/aNa0PsO.png">
</p>

<p align="center">
  <a href="https://oldunreal.com/" target="_blank">
    <img src="https://i.imgur.com/7rB2h7a.jpeg" width="200" />
  </a>
  <a href="https://unrealredux.com/" target="_blank">
    <img src="https://i.imgur.com/CwjKIgM.png" width="200" />
  </a>
  <a href="https://www.unrealsp.org/" target="_blank">
    <img src="https://i.imgur.com/RUdAF58.png" width="200" />
  </a>
</p>
<p align="center">
  Un enorme agradecimiento a OldUnreal por mantener viva esta obra maestra durante todos estos años. Y también a la comunidad de UnrealSP, cuyos foros han sido un pilar fundamental para los fans.
</p>

<p align="center">
<img title="Green_Bar_01" src="https://i.imgur.com/aNa0PsO.png">
</p>


