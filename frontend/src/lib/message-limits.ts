/** Message bounds that match the API contract (`TurnRequest.message`, 4,000 characters). */
export const MAX_MESSAGE_CHARACTERS = 4000;

// The code points that Python `str.strip` removes. `parseApiContract` uses the same rule.
const BLANK_RANGES: ReadonlyArray<readonly [number, number]> = [
  [0x09, 0x0d], [0x1c, 0x20], [0x85, 0x85], [0xa0, 0xa0], [0x1680, 0x1680],
  [0x2000, 0x200a], [0x2028, 0x2029], [0x202f, 0x202f], [0x205f, 0x205f], [0x3000, 0x3000],
];

function blank(codePoint: number): boolean {
  return BLANK_RANGES.some(([low, high]) => codePoint >= low && codePoint <= high);
}

/** Count characters the way the API does: one per Unicode code point, not per UTF-16 unit. */
export function messageLength(text: string): number {
  return Array.from(text).length;
}

/** True when the text has at least one character that is not Python whitespace. */
export function hasMessageText(text: string): boolean {
  for (const character of text) {
    if (!blank(character.codePointAt(0) as number)) return true;
  }
  return false;
}
