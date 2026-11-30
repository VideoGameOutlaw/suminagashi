import './style.css';
import { decodeDocument, encodeDocument } from './core/codec.ts';
import { PALETTES } from './core/palettes.ts';
import { createRecipe, isRecipe, RECIPES, surpriseRecipe, type RecipeId } from './core/recipes.ts';
import { CLEAR } from './core/types.ts';
import { downloadPNG, downloadSVG } from './export.ts';
import { canRecord, recordMaking } from './record.ts';
import { Studio, type StudioChange } from './studio.ts';
import { TOOLS } from './tools.ts';
import { buildInterface, renderSwatches, renderToolFields } from './ui.ts';

function element<T extends Element>(selector: string): T {
  const found = document.querySelector<T>(selector);
  if (!found) throw new Error(`Missing interface element: ${selector}`);
  return found;
}

buildInterface(element('#app'));

let toastTimer = 0;
function toast(message: string): void {
  const target = element<HTMLElement>('#toast');
  target.textContent = message;
  target.classList.add('visible');
  clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => target.classList.remove('visible'), 2600);
}

let studio!: Studio;
let names: readonly string[] = PALETTES[0].pigments.map((pigment) => pigment.name);
let recording = false;

const newSurprise = () => {
  const seed = Math.floor(Math.random() * 0x7fffffff);
  return { seed, ...surpriseRecipe(seed) };
};
let surprise = newSurprise();

function updateAddress(): void {
  history.replaceState(null, '', `${location.pathname}${location.search}#m=${encodeDocument(studio.document)}`);
}

function handleChange({ status, final }: StudioChange): void {
  element('#status').textContent = status;
  const count = studio.document.operations.length;
  element('#operation-count').textContent = `${count} operation${count === 1 ? '' : 's'}`;
  element('#recipe-label').textContent = studio.title;
  const drops = studio.document.operations.filter((operation) => operation.kind === 'drop' || operation.kind === 'sprinkle').length;
  element('#geometry-label').textContent = count ? `${drops} drop${drops === 1 ? '' : 's'}, ${count - drops} pass${count - drops === 1 ? '' : 'es'}` : 'Nothing on the water yet';
  element<HTMLButtonElement>('#undo-button').disabled = !studio.canUndo;
  element<HTMLButtonElement>('#redo-button').disabled = !studio.canRedo;
  element<HTMLButtonElement>('#replay-button').disabled = count === 0 || studio.busy;
  element<HTMLButtonElement>('#record-button').disabled = count === 0 || recording || !canRecord(studio.canvas);
  element<HTMLElement>('#skip-button').hidden = !studio.busy || recording;
  const print = element('#print-button');
  if ((print.getAttribute('aria-pressed') === 'true') !== studio.print) showPrint();
  if (final && !studio.busy) updateAddress();
}

try {
  studio = new Studio(element<HTMLCanvasElement>('#bath'), handleChange);
} catch (error) {
  const note = element<HTMLElement>('#render-note');
  note.hidden = false;
  note.textContent = error instanceof Error ? error.message : String(error);
  throw error;
}
element('#renderer-label').textContent = studio.renderer;

function setDrawer(open: boolean): void {
  element('#inspector').classList.toggle('open', open);
  element('#drawer-handle').setAttribute('aria-expanded', String(open));
}

function selectTool(id: string): void {
  const tool = TOOLS.find((item) => item.id === id);
  if (!tool) return;
  studio.setTool(tool.id);
  document.querySelectorAll<HTMLButtonElement>('[data-tool]').forEach((button) => {
    const active = button.dataset.tool === id;
    button.classList.toggle('active', active);
    button.setAttribute('aria-pressed', String(active));
  });
  element('#tool-name').textContent = tool.name;
  element('#tool-hint').textContent = tool.hint;
  renderToolFields(tool, studio.settings[tool.id]);
}

document.querySelectorAll<HTMLButtonElement>('[data-tool]').forEach((button) =>
  button.addEventListener('click', () => {
    selectTool(button.dataset.tool ?? 'drop');
    setDrawer(false);
  }),
);
selectTool('drop');

const showSwatches = (): void => renderSwatches(studio.document.palette, studio.color, names);
showSwatches();

element('#drawer-handle').addEventListener('click', () =>
  setDrawer(!element('#inspector').classList.contains('open')),
);

element('#tool-fields').addEventListener('input', (event) => {
  const { target } = event;
  if (!(target instanceof HTMLInputElement)) return;
  const key = target.dataset.setting;
  const value = Number(target.value);
  if (!key || !Number.isFinite(value)) return;
  studio.settings[studio.tool][key] = value;
  const field = TOOLS.find((item) => item.id === studio.tool)?.fields.find((item) => item.key === key);
  const output = document.querySelector(`#output-${key}`);
  if (output) output.textContent = `${value}${field?.unit ?? ''}`;
});

function usePalette(index: number): void {
  const palette = PALETTES[index];
  if (!palette) return;
  names = palette.pigments.map((pigment) => pigment.name);
  element<HTMLSelectElement>('#palette-select').value = String(index);
  studio.setPalette(palette.pigments.map((pigment) => pigment.color));
  showSwatches();
  queueThumbnails();
}

element('#palette-select').addEventListener('change', (event) => {
  if (event.target instanceof HTMLSelectElement) usePalette(Number(event.target.value));
});

element('#swatches').addEventListener('click', (event) => {
  const button = event.target instanceof Element ? event.target.closest<HTMLElement>('[data-colour]') : null;
  if (!button) return;
  studio.color = Number(button.dataset.colour);
  showSwatches();
  element<HTMLElement>(`[data-colour="${studio.color}"]`).focus();
});

const pigmentInput = element<HTMLInputElement>('#pigment-input');
element('#edit-pigment').addEventListener('click', () => {
  if (studio.color === CLEAR) {
    toast('Ox gall is clear; choose a pigment to edit');
    return;
  }
  pigmentInput.value = studio.document.palette[studio.color] ?? '#000000';
  pigmentInput.click();
});
pigmentInput.addEventListener('input', () => {
  if (studio.color === CLEAR) return;
  studio.setPigment(studio.color, pigmentInput.value);
  showSwatches();
  queueThumbnails();
});

let thumbnailTimer = 0;
/** Small pictures of each pattern in the current pigments, drawn one at a time when idle. */
function queueThumbnails(): void {
  clearTimeout(thumbnailTimer);
  const waiting = [...RECIPES];
  const next = (): void => {
    if (studio.busy || document.hidden) {
      thumbnailTimer = window.setTimeout(next, 600);
      return;
    }
    const recipe = waiting.shift();
    if (!recipe) {
      const picture = studio.thumbnail(surprise.operations, 112, 78, PALETTES[surprise.palette]);
      if (picture) element<HTMLCanvasElement>('#surprise-tile canvas').getContext('2d')?.drawImage(picture, 0, 0);
      return;
    }
    const canvas = document.querySelector<HTMLCanvasElement>(`[data-recipe="${recipe.id}"] canvas`);
    const picture = studio.thumbnail(createRecipe(recipe.id), 112, 78);
    if (canvas && picture) canvas.getContext('2d')?.drawImage(picture, 0, 0);
    thumbnailTimer = window.setTimeout(next, 60);
  };
  thumbnailTimer = window.setTimeout(next, 250);
}

function showPrint(): void {
  element('#print-button').setAttribute('aria-pressed', String(studio.print));
  element('#print-button span').textContent = studio.print ? 'Back to bath' : 'Lift print';
}

function togglePrint(): void {
  studio.setPrint(!studio.print);
  showPrint();
  element('#status').textContent = studio.print ? 'The sheet is lifted from the bath' : 'Back to the bath';
}

async function runRecipe(id: RecipeId): Promise<void> {
  const recipe = RECIPES.find((item) => item.id === id);
  if (!recipe) return;
  element('#recipe-note').textContent = recipe.note;
  document.querySelectorAll('[data-recipe]').forEach((button) =>
    button.classList.toggle('active', button.getAttribute('data-recipe') === id));
  setDrawer(false);
  await studio.make(createRecipe(id), recipe.name);
}

element('#recipes').addEventListener('click', (event) => {
  const button = event.target instanceof Element ? event.target.closest<HTMLElement>('[data-recipe]') : null;
  const id = button?.dataset.recipe ?? '';
  if (isRecipe(id)) void runRecipe(id);
});

element('#undo-button').addEventListener('click', () => studio.undo());
element('#redo-button').addEventListener('click', () => studio.redo());
element('#new-button').addEventListener('click', () => studio.clear());
element('#print-button').addEventListener('click', togglePrint);
element('#skip-button').addEventListener('click', () => studio.stop());
element('#replay-button').addEventListener('click', () => {
  void studio.make([...studio.document.operations], studio.title);
});

for (const selector of ['#surprise-button', '#surprise-tile']) {
  element(selector).addEventListener('click', () => {
    const chosen = surprise;
    surprise = newSurprise();
    studio.stop();
    studio.document.seed = chosen.seed;
    setDrawer(false);
    element('#recipe-note').textContent = 'A pattern nobody has made before.';
    document.querySelectorAll('[data-recipe]').forEach((button) => button.classList.remove('active'));
    usePalette(chosen.palette);
    void studio.make(chosen.operations, chosen.name);
  });
}

element('#share-button').addEventListener('click', () => {
  updateAddress();
  const done = navigator.clipboard
    ? navigator.clipboard.writeText(location.href)
    : Promise.reject(new Error('No clipboard'));
  done.then(
    () => toast('Share link copied'),
    () => toast('Share link is ready in the address bar'),
  );
});

const filename = (): string => `suminagashi-${studio.title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')}`;

async function busyButton(selector: string, label: string, work: () => Promise<void>): Promise<void> {
  const button = element<HTMLButtonElement>(selector);
  button.disabled = true;
  element('#status').textContent = label;
  try {
    await work();
  } catch (error) {
    toast(error instanceof Error ? error.message : 'That did not work');
  } finally {
    button.disabled = false;
    element('#status').textContent = 'Ready';
  }
}

element('#png-button').addEventListener('click', () => {
  studio.stop();
  void busyButton('#png-button', 'Printing the PNG', async () => {
    const scale = Number(element<HTMLSelectElement>('#png-scale').value);
    await downloadPNG(await studio.snapshot(scale, studio.print), filename());
    toast('PNG saved');
  });
});

element('#svg-button').addEventListener('click', () => {
  studio.stop();
  void busyButton('#svg-button', 'Tracing outlines for the SVG', async () => {
    await downloadSVG({ document: studio.document, print: studio.print }, filename());
    toast('SVG saved');
  });
});

if (!canRecord(studio.canvas)) element<HTMLButtonElement>('#record-button').title = 'This browser cannot record video';
element('#record-button').addEventListener('click', () => {
  if (recording || !studio.document.operations.length) return;
  recording = true;
  const label = element('#record-button span');
  label.textContent = 'Recording';
  recordMaking(studio, `${filename()}.webm`)
    .then(() => toast('WebM saved'), (error: unknown) => toast(error instanceof Error ? error.message : 'Recording failed'))
    .finally(() => {
      recording = false;
      label.textContent = 'Record';
      handleChange({ status: 'Ready', final: true });
    });
});

window.addEventListener('keydown', (event) => {
  const { target } = event;
  if (target instanceof HTMLInputElement || target instanceof HTMLSelectElement) return;
  const onCanvas = target === studio.canvas || (event.key === 'Escape' && !(target instanceof HTMLButtonElement && target.id === 'drawer-handle'));
  if (onCanvas && studio.handleKey(event)) {
    event.preventDefault();
    showPrint();
    return;
  }
  if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'z') {
    event.preventDefault();
    if (event.shiftKey) studio.redo();
    else studio.undo();
  } else if (event.ctrlKey || event.metaKey || event.altKey) {
    return;
  } else if (/^[0-9]$/.test(event.key)) {
    const tool = TOOLS[(Number(event.key) + 9) % 10];
    if (tool) selectTool(tool.id);
  } else if (event.key.toLowerCase() === 'p') {
    togglePrint();
  }
});

function openAddress(): boolean {
  if (!location.hash.startsWith('#m=')) return false;
  try {
    const shared = decodeDocument(location.hash.slice(3));
    studio.open(shared, 'Shared marbling');
    const known = PALETTES.findIndex((palette) => palette.pigments.every((p, i) => p.color === shared.palette[i]));
    if (known >= 0) {
      names = PALETTES[known]?.pigments.map((pigment) => pigment.name) ?? names;
      element<HTMLSelectElement>('#palette-select').value = String(known);
    }
    showSwatches();
    return true;
  } catch {
    toast('That link could not be read, so here is a fresh bath');
    return false;
  }
}

window.addEventListener('hashchange', openAddress);
if (!openAddress()) void runRecipe('bouquet');
queueThumbnails();
