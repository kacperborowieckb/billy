const glyphs = {
  arrowUp: '<path class="line bold" d="M8 13V3.5M3.8 7.6 8 3.4l4.2 4.2"/>',
  bell: '<path d="M8 1.3c.6 0 1 .4 1 1v.6a4.3 4.3 0 0 1 3.3 4.2v2.6l1.3 1.8c.3.4 0 1-.5 1H2.9c-.5 0-.8-.6-.5-1l1.3-1.8V7.1A4.3 4.3 0 0 1 7 2.9v-.6c0-.6.4-1 1-1Zm-1.8 12.1h3.6a1.8 1.8 0 0 1-3.6 0Z"/>',
  calendar:
    '<rect class="line" x="2" y="3" width="12" height="11" rx="2.4"/><path class="line" d="M2 6.6h12M5.3 1.7v2.6M10.7 1.7v2.6"/><path d="M5 9h2v2H5zM9 9h2v2H9z"/>',
  check:
    '<circle cx="8" cy="8" r="7.2"/><path class="cut" d="m4.9 8.2 2.1 2.1 4.1-4.5"/>',
  chevronDown: '<path class="line" d="m4 6 4 4 4-4"/>',
  ellipsis:
    '<circle cx="3.2" cy="8" r="1.35"/><circle cx="8" cy="8" r="1.35"/><circle cx="12.8" cy="8" r="1.35"/>',
  mic: '<rect x="5.6" y="1.4" width="4.8" height="8.6" rx="2.4"/><path class="line" d="M3.4 7.6a4.6 4.6 0 0 0 9.2 0M8 12.3v2.3"/>',
  note: '<rect class="line" x="2.6" y="1.8" width="10.8" height="12.4" rx="2.4"/><path class="line" d="M5.2 5.4h5.6M5.2 8h5.6M5.2 10.6h3.2"/>',
  paperclip:
    '<path class="line" d="M13 7.4 8.1 12.3a3.1 3.1 0 0 1-4.4-4.4l5.2-5.2a2 2 0 0 1 2.9 2.9L6.6 10.8a1 1 0 0 1-1.4-1.4l4.6-4.6"/>',
  paperplane:
    '<path d="M14.2 1.8c.5-.2 1 .3.8.8l-4.7 11.9c-.2.5-.9.5-1.1 0L7.4 9.6 11 5 6.4 8.6 1.5 6.8c-.5-.2-.5-.9 0-1.1Z"/>',
  rain: '<path d="M4.6 9.6a3 3 0 0 1-.3-6A4 4 0 0 1 12 4.7a2.5 2.5 0 0 1-.4 4.9Z"/><path class="line" d="m5.4 11.6-.9 2M8.4 11.6l-.9 2M11.4 11.6l-.9 2"/>',
  undo: '<path class="line" d="M5.6 2.8 2.6 5.8l3 3M2.9 5.8h6.4a3.9 3.9 0 0 1 0 7.8H7.2"/>',
} as const;

export type SymbolName = keyof typeof glyphs;

export const symbol = (name: SymbolName, className = "") =>
  `<svg class="sym sym--${name} ${className}" viewBox="0 0 16 16" aria-hidden="true">${glyphs[name]}</svg>`;
