const paths: Record<string, string> = {
  drop: '<circle cx="12" cy="12" r="3"/><circle cx="12" cy="12" r="8" stroke-dasharray="1 3"/>',
  sprinkle:
    '<circle cx="12" cy="12" r="3"/><circle cx="5" cy="7" r="1"/><circle cx="18" cy="5" r="1.5"/><circle cx="19" cy="17" r="1"/><circle cx="6" cy="18" r="1.5"/>',
  stylus: '<path d="M20 3 9 14l-1 3 3-1L22 5zM8 17c-3 1-1 4-5 4"/>',
  tine: '<path d="M12 3v7M12 10l-1.200 4h2.400zM3 20c5 0 6-1 9-5 3 4 4 5 9 5M3 16c4 0 5-.5 7-2M21 16c-4 0-5-.5-7-2"/>',
  comb: '<path d="M3 4h18v4H3zM5.500 8v11M9.800 8v11M14.200 8v11M18.500 8v11"/>',
  circular:
    '<circle cx="12" cy="12" r="7"/><path d="M4 14c4-4 12 5 16-3M18 8l2 3-3 1"/>',
  vortex:
    '<path d="M12 12c1-3 6-2 6 2 0 5-8 7-12 3-5-5-1-13 6-13 8 0 11 9 7 15"/>',
  wave: '<path d="M4 3h16v3H4zM8 6c0 4-4 4-4 8s4 4 4 8M16 6c0 4 4 4 4 8s-4 4-4 8M12 6v2"/>',
  ripple: '<path d="M3 6c3 0 3 4 6 4s3-4 6-4 3 4 6 4M3 14c3 0 3 4 6 4s3-4 6-4 3 4 6 4M3 10c3 0 3 4 6 4s3-4 6-4 3 4 6 4"/>',
  breath: '<path d="M3 9h10c4 0 4-5 1-5-2 0-2 2-1 2.500M3 13h14c5 0 5 6 1 6-2 0-2.500-2-1-3M3 17h7"/>',
  close: '<path d="M6 6l12 12M18 6L6 18"/>',
  undo: '<path d="M9 7H5v-4M5 7c2-4 11-4 13 1s-1 12-8 10"/>',
  redo: '<path d="M15 7h4v-4M19 7c-2-4-11-4-13 1s1 12 8 10"/>',
  replay: '<path d="M6 5l13 7-13 7z"/>',
  record: '<circle cx="12" cy="12" r="5"/><circle cx="12" cy="12" r="9"/>',
  print: '<path d="M7 8V3h10v5M7 17H4V9h16v8h-3M7 13h10v8H7z"/>',
  share:
    '<circle cx="6" cy="12" r="2"/><circle cx="18" cy="5" r="2"/><circle cx="18" cy="19" r="2"/><path d="M8 11l8-5M8 13l8 5"/>',
  download: '<path d="M12 3v12M7 10l5 5 5-5M4 19h16"/>',
  surprise:
    '<path d="M4 7h3c5 0 5 10 10 10h3M17 14l3 3-3 3M4 17h3c2 0 3-2 4-4M14 7c1-1 2-1 6-1M17 3l3 3-3 3"/>',
  chevron: '<path d="M6 9l6 6 6-6"/>',
};

export function icon(name: string, className = ''): string {
  return `<svg class="icon ${className}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.35" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths[name] ?? paths.drop ?? ''}</svg>`;
}
