export function ensureArray<T>(value: T | T[]): T[] {
  return Array.isArray(value) ? value : [value];
}

export function isNotEmpty<T>(arr: T[]): boolean {
  return arr.length > 0;
}
