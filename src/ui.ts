import { icon } from './icons.ts';
import { PALETTES, pigmentAt } from './core/palettes.ts';
import { RECIPES } from './core/recipes.ts';
import { CLEAR } from './core/types.ts';
import { TOOLS, type Tool } from './tools.ts';

export function buildInterface(root: Element): void {
  root.innerHTML = `
    <div class="studio-shell">
      <header class="topbar">
        <div class="brand"><svg viewBox="0 0 40 40" aria-hidden="true"><ellipse cx="20" cy="20" rx="16" ry="12"/><ellipse cx="20" cy="20" rx="10" ry="7"/><ellipse cx="20" cy="20" rx="4" ry="2.5"/></svg><div><h1>Suminagashi</h1><p>Paper marbling studio</p></div></div>
        <div class="header-actions">
          <button class="text-button" id="new-button">New bath</button>
          <button class="text-button" id="surprise-button">${icon('surprise')}<span>Surprise me</span></button>
          <button class="icon-button" id="share-button" aria-label="Copy share link" title="Copy share link">${icon('share')}</button>
        </div>
      </header>
      <div class="workspace">
        <nav class="tool-tray" aria-label="Marbling tools">
          ${TOOLS.map(
            (tool, index) =>
              `<button class="tool-button${index === 0 ? ' active' : ''}" data-tool="${tool.id}" aria-label="${tool.name}" aria-pressed="${index === 0}" title="${tool.name} (${(index + 1) % 10})">${icon(tool.id)}<span>${tool.name}</span></button>`,
          ).join('')}
        </nav>
        <main class="bath-area" aria-label="Marbling bath">
          <canvas id="bath" tabindex="0" aria-label="Interactive marbling bath. Use pointer tools, or arrow keys to position and Enter to apply the selected tool."></canvas>
          <div class="bath-caption"><span id="recipe-label">Unworked bath</span><span id="geometry-label">Clear water</span></div>
                    <div class="render-note" id="render-note" role="alert" hidden></div>
          <button class="skip" id="skip-button" hidden>Skip to the finished sheet</button>
          <div class="transport" aria-label="History and playback">
            <button class="icon-button" id="undo-button" aria-label="Undo" title="Undo (Ctrl/Command Z)" disabled>${icon('undo')}</button>
            <button class="icon-button" id="redo-button" aria-label="Redo" title="Redo (Ctrl/Command Shift Z)" disabled>${icon('redo')}</button>
            <span class="transport-rule"></span>
            <button class="text-button" id="replay-button">${icon('replay')}<span>Replay</span></button>
            <button class="text-button" id="record-button">${icon('record')}<span>Record</span></button>
            <button class="text-button" id="print-button" aria-pressed="false">${icon('print')}<span>Lift print</span></button>
          </div>
        </main>
        <aside class="inspector" id="inspector" aria-label="Tool and paper settings">
          <button class="drawer-handle" id="drawer-handle" aria-expanded="false" aria-controls="inspector-content"><span></span><b id="drawer-label">Pigments, patterns and prints</b>${icon('chevron')}</button>
          <div id="inspector-content">
            <section class="panel-section pigments"><div class="section-heading"><h2>Pigments</h2><button class="quiet" id="edit-pigment">Edit</button></div>
              <div class="swatches" id="swatches"></div>
              <p class="pigment-name" id="pigment-name"></p>
              <input type="color" id="pigment-input" class="hidden-input" tabindex="-1" aria-label="Pigment colour" />
              <select id="palette-select" aria-label="Pigment set">${PALETTES.map(
                (palette, index) => `<option value="${index}">${palette.name}</option>`,
              ).join('')}</select>
            </section>
            <section class="panel-section tool-settings"><div class="section-heading"><h2 id="tool-name">Drop</h2></div><p class="tool-hint" id="tool-hint"></p><div id="tool-fields"></div></section>
            <section class="panel-section recipe-section"><div class="section-heading"><h2>Historic patterns</h2></div>
              <div class="recipes" id="recipes">${RECIPES.map(
                (recipe) => `<button class="recipe" data-recipe="${recipe.id}" title="${recipe.note}"><canvas width="112" height="78" aria-hidden="true"></canvas><span>${recipe.name}</span></button>`,
              ).join('')}<button class="recipe" id="surprise-tile" title="Compose a new pattern"><canvas width="112" height="78" aria-hidden="true"></canvas><span>Surprise me</span></button></div>
              <p class="recipe-note" id="recipe-note">Choose a pattern to watch it being made.</p>
            </section>
            <section class="panel-section export-section"><div class="section-heading"><h2>Take a print</h2></div>
              <div class="export-row"><select id="png-scale" aria-label="PNG export scale"><option value="1">PNG · 1×</option><option value="2">PNG · 2×</option><option value="4">PNG · 4×</option></select><button class="icon-button" id="png-button" aria-label="Save PNG" title="Save PNG">${icon('download')}</button></div>
              <button class="wide-button" id="svg-button">${icon('download')} Save SVG</button>
            </section>
          </div>
        </aside>
      </div>
      <footer class="statusbar"><span id="status" role="status" aria-live="polite">Preparing the first bath…</span><span><span id="renderer-label"></span><span id="operation-count">0 operations</span></span></footer>
    </div>
    <div class="toast" id="toast" role="status" aria-live="polite"></div>`;
}

export function renderToolFields(tool: Tool, settings: Record<string, number>): void {
  const container = document.querySelector('#tool-fields');
  if (!container) return;
  container.innerHTML = tool.fields
    .map((field) => {
      const value = settings[field.key] ?? field.min;
      return `<label class="range-field"><span>${field.label}<output for="field-${field.key}" id="output-${field.key}">${value}${field.unit ?? ''}</output></span><input id="field-${field.key}" data-setting="${field.key}" type="range" min="${field.min}" max="${field.max}" step="${field.step}" value="${value}" /></label>`;
    })
    .join('');
}

export function renderSwatches(palette: readonly string[], selected: number, names: readonly string[]): void {
  const container = document.querySelector('#swatches');
  if (!container) return;
  container.innerHTML = Array.from({ length: 7 }, (_, index) => {
    const name = index === CLEAR ? 'Ox gall, clear' : (names[index] ?? `Pigment ${index + 1}`);
    return `<button class="swatch${index === selected ? ' selected' : ''}${index === CLEAR ? ' clear' : ''}" style="--swatch:${pigmentAt(palette, index)}" data-colour="${index}" aria-label="${name}" aria-pressed="${index === selected}" title="${name}"></button>`;
  }).join('');
  const label = document.querySelector('#pigment-name');
  if (label) label.textContent = selected === CLEAR ? 'Ox gall, clear' : (names[selected] ?? `Pigment ${selected + 1}`);
}
