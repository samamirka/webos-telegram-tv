/**
 * GramJS imports `./fs` at module level for its Node download/upload path.
 * On a TV we never pass a filesystem path to GramJS (everything goes into
 * memory as a Buffer/Blob), so an empty module is enough.
 */
const fs = {
  promises: {},
  existsSync: () => false,
  readFileSync: () => {
    throw new Error('fs is not available on webOS');
  },
  writeFileSync: () => {
    throw new Error('fs is not available on webOS');
  },
  createWriteStream: () => {
    throw new Error('fs is not available on webOS');
  },
  createReadStream: () => {
    throw new Error('fs is not available on webOS');
  },
  statSync: () => {
    throw new Error('fs is not available on webOS');
  },
};

export default fs;
