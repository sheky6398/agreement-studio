/**
 * Joins CSS class names, ignoring falsy values.
 */
export function cn(...parts: Array<string | false | null | undefined>): string {
  const result: string[] = [];
  for (const part of parts) {
    if (typeof part === 'string') {
      const trimmed = part.trim();
      if (trimmed.length > 0) {
        result.push(trimmed);
      }
    }
  }
  return result.join(' ');
}
