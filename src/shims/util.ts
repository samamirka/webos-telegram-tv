const custom = Symbol.for('nodejs.util.inspect.custom');

export function inspect(value: unknown): string {
  if (typeof value === 'string') return value;
  try {
    return JSON.stringify(value);
  } catch {
    return String(value);
  }
}

inspect.custom = custom;

export default { inspect };
