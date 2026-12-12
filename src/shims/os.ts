const os = {
  type: () => 'webOS',
  release: () => 'webOS TV',
  platform: () => 'webos',
  arch: () => 'arm64',
  hostname: () => 'webos-tv',
  endianness: () => 'LE',
  tmpdir: () => '/tmp',
  homedir: () => '/',
  cpus: () => [],
  totalmem: () => 1024 * 1024 * 1024,
  freemem: () => 512 * 1024 * 1024,
  uptime: () => 0,
  userInfo: () => ({ username: 'webos' }),
  networkInterfaces: () => ({}),
  EOL: '\n',
};

export const type = os.type;
export const release = os.release;
export const platform = os.platform;
export const arch = os.arch;
export const hostname = os.hostname;
export const endianness = os.endianness;
export const tmpdir = os.tmpdir;
export const homedir = os.homedir;
export const cpus = os.cpus;
export const totalmem = os.totalmem;
export const freemem = os.freemem;
export const uptime = os.uptime;
export const userInfo = os.userInfo;

export default os;
