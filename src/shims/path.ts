const normalize = (p: string): string => p.replace(/\\/g, '/');

const basename = (p: string, ext?: string): string => {
  const name = normalize(p).replace(/\/+$/, '').split('/').pop() ?? '';
  if (ext && name.endsWith(ext)) return name.slice(0, -ext.length);
  return name;
};

const dirname = (p: string): string => {
  const parts = normalize(p).replace(/\/+$/, '').split('/');
  parts.pop();
  return parts.join('/') || '.';
};

const extname = (p: string): string => {
  const name = basename(p);
  const idx = name.lastIndexOf('.');
  return idx > 0 ? name.slice(idx) : '';
};

const join = (...parts: string[]): string =>
  parts
    .filter(Boolean)
    .join('/')
    .replace(/\/+/g, '/')
    .replace(/\/\.\//g, '/');

const path = {
  sep: '/',
  delimiter: ':',
  basename,
  dirname,
  extname,
  join,
  normalize,
  resolve: (...parts: string[]) => join(...parts),
  isAbsolute: (p: string) => p.startsWith('/'),
};

export { basename, dirname, extname, join, normalize };
export default path;
