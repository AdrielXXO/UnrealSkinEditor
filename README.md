# UnrealSkinEditor

App de escritorio (Electron + TypeScript + three.js) para crear skins de **Unreal Gold 227 (OldUnreal)**.

- Vista 3D del mesh con animaciones por vértices
- Carga de PNG por slot con recarga en vivo (editor externo + chokidar)
- Exportación de carpeta de skin (`.uc` / `.int` / `.est` / PNG) **fuera** del juego

## Requisitos

- Node.js 20+
- Unreal Gold 227 instalado (por defecto `C:\UnrealGold`)

## Uso

```bash
npm install
npm run dev
```

Scripts: `dev`, `build`, `typecheck`.

La app **solo lee** el juego. Nunca escribe dentro de la carpeta del juego.
