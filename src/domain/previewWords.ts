/**
 * The first `count` words of a text, whitespace collapsed to single spaces. "..." follows when words were left out,
 * or always when `alwaysEllipsis` is set (the capture log marks every preview as cut).
 */
export function previewWords(text: string, count: number, alwaysEllipsis = false): string {
  const words = text.split(/\s+/).filter(Boolean);
  const shown = words.slice(0, count).join(" ");
  return alwaysEllipsis || words.length > count ? `${shown}...` : shown;
}
