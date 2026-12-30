import { readFile } from 'node:fs/promises'

// The desktop executable has no adjacent node_modules or Photon WASM file.
// Keep Pi's image processing intact and let esbuild bundle the exact bytes.
export const embeddedPhoton = {
  name: 'embedded-photon',
  setup(build) {
    build.onLoad({ filter: /[\\/]@silvia-odwyer[\\/]photon-node[\\/]photon_rs\.js$/ }, async ({ path }) => {
      const source = await readFile(path, 'utf8')
      const loader = "const bytes = require('fs').readFileSync(path);"
      if (!source.includes(loader)) throw new Error('Photon loader changed. Check embedded WASM support.')
      return { contents: source.replace(loader, "const bytes = require('./photon_rs_bg.wasm');"), loader: 'js' }
    })
    build.onLoad({ filter: /[\\/]photon-node[\\/]photon_rs_bg\.wasm$/ }, async ({ path }) => ({
      contents: await readFile(path), loader: 'binary',
    }))
  },
}
