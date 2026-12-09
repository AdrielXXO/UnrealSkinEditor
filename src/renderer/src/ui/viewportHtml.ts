import { icon } from '../icons'

export function viewportWrapHtml(opts: { remote: boolean }): string {
  const remote = opts.remote
  const viewCapture = remote
    ? ''
    : `
        <button id="btnViewMode" type="button" class="ib lg" title="3-angle view (V)" data-i18n-title="viewer.tripleView">${icon('cols3')}</button>
        <span class="sep"></span>
        <button id="btnScreenshot" type="button" class="ib lg" title="PNG capture (F9)" data-i18n-title="viewer.capture" disabled>${icon('camera')}</button>
        <button id="btnTurntable" type="button" class="ib lg" title="Record GIF (animation)" aria-label="Record GIF (animation)" data-i18n-title="viewer.turntable" data-i18n-aria="viewer.turntable" disabled>${icon('gif')}</button>
        <span class="sep"></span>`
  const dropHint = remote ? '' : `<div class="drop-hint vp-drop-hint"></div>`
  const hint = remote
    ? `<div class="vp-hint" data-i18n="remote.hint">1 finger: orbit · pinch: zoom · 2-finger twist: roll · 2 fingers: pan</div>`
    : `<div class="vp-hint" title="Q/E tilt · Ctrl+drag tilt · Alt+drag camera (while painting) · R reset" data-i18n-title="viewer.hint"><kbd>Q</kbd> <kbd>E</kbd> <span data-i18n="viewer.hintTilt">tilt</span> · <kbd>Ctrl</kbd>+<span data-i18n="viewer.hintDragTilt">drag tilt</span> · <kbd>Alt</kbd>+<span data-i18n="viewer.hintDragCamera">drag camera (while painting)</span> · <kbd>R</kbd> <span data-i18n="viewer.hintReset">reset</span></div>`
  return `
      <canvas id="viewport"></canvas>
      ${dropHint}
      <div class="vp-view-labels" hidden>
        <div class="vp-view-label" data-i18n="viewer.front">Front</div>
        <div class="vp-view-label" data-i18n="viewer.side">Side</div>
        <div class="vp-view-label" data-i18n="viewer.back">Back</div>
      </div>
      <div class="vp-compare-ui" hidden>
        <div class="vp-compare-label left" data-i18n="viewer.original">Original</div>
        <div class="vp-compare-label right" data-i18n="viewer.mine">Mine</div>
        <div class="vp-compare-divider" title="Drag divider" data-i18n-title="viewer.dragDivider"></div>
      </div>
      <div class="vp-overlay left">
        <button id="btnReset" type="button" class="ib lg" title="Reset view (R)" data-i18n-title="viewer.reset">${icon('reset')}</button>
        <button id="btnAutoRot" type="button" class="ib lg" title="Auto-rotate" data-i18n-title="viewer.autoRotate">${icon('rot')}</button>${viewCapture}
        <label class="tool-toggle ib" title="Wireframe" data-i18n-title="viewer.wireframe"><input id="chkWire" type="checkbox" />${icon('wire')}</label>
        <label class="tool-toggle ib" title="Grid" data-i18n-title="viewer.grid"><input id="chkGrid" type="checkbox" checked />${icon('grid')}</label>
        <label class="tool-toggle ib" title="Background" data-i18n-title="viewer.background">${icon('bg')}<input id="bgColor" type="color" value="#000000" /></label>
      </div>
      <div class="vp-overlay right">
        <label class="field"><span data-i18n="viewer.lighting">Lighting</span>
          <select id="lightMode">
            <option value="matte" data-i18n="lighting.matte">No shine (matte)</option>
            <option value="shiny" data-i18n="lighting.shiny">Shiny</option>
            <option value="unlit" data-i18n="lighting.unlit">Unlit (pure texture)</option>
          </select>
        </label>
        <label class="field"><span data-i18n="viewer.filter">Filter</span>
          <select id="texFilter">
            <option value="soft" data-i18n="filter.soft">Smooth</option>
            <option value="pixel" data-i18n="filter.pixel">Pixelated</option>
          </select>
        </label>
        <span class="sep"></span>
        <button id="btnCompare" type="button" class="ib" title="Compare original / mine (C)" data-i18n-title="viewer.compare" disabled>${icon('compare')}</button>
        <label class="tool-toggle with-text" title="UV→3D marker" data-i18n-title="viewer.markerTitle"><input id="chkUvMarker" type="checkbox" checked />${icon('pin')} <span data-i18n="viewer.marker">Marker</span></label>
      </div>
      ${hint}
      <div id="vpInfo">-</div>`
}

export function transportHtml(): string {
  return `
    <div class="transport">
      <button id="btnStepBack" type="button" class="ib" title="Previous frame (,)" aria-label="Previous frame (,)" data-i18n-title="transport.previous" data-i18n-aria="transport.previous">${icon('stepback')}</button>
      <button id="btnPlay" type="button" class="ib" title="Pause (Space)" aria-label="Pause (Space)">${icon('pause')}</button>
      <button id="btnStepFwd" type="button" class="ib" title="Next frame (.)" aria-label="Next frame (.)" data-i18n-title="transport.next" data-i18n-aria="transport.next">${icon('stepfwd')}</button>
      <span class="sep"></span>
      <button id="btnMarkA" type="button" class="ib" title="Mark range start ([)" data-i18n-title="transport.markStart">A</button>
      <button id="btnMarkB" type="button" class="ib" title="Mark range end (])" data-i18n-title="transport.markEnd">B</button>
      <button id="btnClearAB" type="button" class="ib" title="Clear range (\)" data-i18n-title="transport.clearRange">×</button>
      <span class="sep"></span>
      <div class="frame-slider-wrap">
        <div class="ab-range" hidden></div>
        <input id="frameSlider" type="range" min="0" max="0" value="0" />
      </div>
      <span id="frameLabel">0 / 0</span>
      <span class="sep"></span>
      <label><span data-i18n="transport.speed">Speed</span>
        <input id="speed" type="range" min="0.1" max="3" step="0.1" value="1" />
        <span id="speedVal">1.0×</span>
      </label>
      <span class="sep"></span>
      <label class="tool-toggle ib" title="Loop" data-i18n-title="transport.loop"><input id="chkLoop" type="checkbox" checked />${icon('loop')}</label>
    </div>`
}
