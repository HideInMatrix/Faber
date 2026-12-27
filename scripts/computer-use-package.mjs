import { createRequire } from 'node:module'
import { readFileSync, realpathSync, existsSync } from 'node:fs'
import path from 'node:path'
import { assertComputerUsePackage, computerUseRdpFile, computerUseRdpNotices } from './distribution-privacy.mjs'

// Resolve from the workspace declaring the dependency, even if npm nests it.
const daemonRequire = createRequire(new URL('../apps/daemon/package.json', import.meta.url))
export const computerUsePackageRoot = path.dirname(daemonRequire.resolve('@hideinmatrix/computer-use/package.json'))
if (realpathSync(computerUsePackageRoot) !== path.resolve(computerUsePackageRoot)
  || !computerUsePackageRoot.split(path.sep).includes('node_modules')) {
  throw new Error('Computer Use must be an installed registry package, not a linked source workspace; run npm ci with GitHub Packages authentication')
}
export const computerUseRequire = createRequire(path.join(computerUsePackageRoot, 'package.json'))
const computerUsePackage = JSON.parse(readFileSync(path.join(computerUsePackageRoot, 'package.json'), 'utf8'))
if (computerUsePackage.name !== '@hideinmatrix/computer-use' || computerUsePackage.version !== '0.14.0'
  || computerUsePackage.repository?.url !== 'git+https://github.com/HideInMatrix/computer-use.git') {
  throw new Error('Unexpected Computer Use package; review native/API/resource contracts before upgrading')
}
assertComputerUsePackage(computerUsePackageRoot)

export const computerUseTargets = ['aarch64-apple-darwin', 'x86_64-apple-darwin', 'x86_64-pc-windows-msvc', 'x86_64-unknown-linux-gnu', 'aarch64-unknown-linux-gnu']
export function computerUseNativeResource(target) {
  if (!computerUseTargets.includes(target)) throw new Error(`Unsupported Computer Use target: ${target}`)
  const directory = path.join(computerUsePackageRoot, 'binaries', target, 'development')
  const windows = target.endsWith('windows-msvc')
  const linux = target.endsWith('linux-gnu')
  const application = windows || linux ? undefined : path.join(directory, 'micromatrix Computer Use Dev.app')
  const binary = windows ? path.join(directory, `micromatrix-computer-${target}.exe`)
    : linux ? path.join(directory, `micromatrix-computer-${target}`) : path.join(application, 'Contents/MacOS/micromatrix-computer')
  const data = readFileSync(binary)
  if (windows) {
    const pe = data.length >= 64 ? data.readUInt32LE(60) : -1
    if (data.toString('ascii', 0, 2) !== 'MZ' || pe < 64 || pe + 6 > data.length
      || data.readUInt32LE(pe) !== 0x4550 || data.readUInt16LE(pe + 4) !== 0x8664) {
      throw new Error('Computer Use package must ship a Windows x64 PE helper')
    }
  } else if (linux) {
    if (data.length < 64 || data.toString('hex', 0, 4) !== '7f454c46' || data[4] !== 2 || data[5] !== 1 || data.readUInt16LE(18) !== (target.startsWith('aarch64') ? 183 : 62)) throw new Error('Incorrect Linux ELF helper architecture: ' + target)
  } else if (data.length < 8 || data.readUInt32LE(0) !== 0xfeedfacf
    || data.readUInt32LE(4) !== (target.startsWith('aarch64') ? 0x100000c : 0x1000007)) {
    throw new Error(`Computer Use package helper has incorrect Mach-O architecture: ${target}`)
  }
  return { binary, application, dependencies: windows && existsSync(path.join(computerUsePackageRoot,computerUseRdpFile)) ? [path.join(computerUsePackageRoot,computerUseRdpFile)] : [] }
}

// Carry the actual dependency's attribution, not stale copies of its port.
export const computerUseNoticeSources = [
  ['LICENSE', 'COMPUTER_USE_LICENSE.txt'],
  ['THIRD_PARTY_NOTICES.md', 'COMPUTER_USE_NOTICES.md'],
  ['third_party/capitaine/COPYING', 'CAPITAINE_COPYING.txt'],
  ['third_party/capitaine/GPL-3.0', 'CAPITAINE_GPL_3_0.txt'],
  ['third_party/capitaine/NOTICE', 'CAPITAINE_NOTICE.txt'],
  ['third_party/capitaine/default.svg', 'CAPITAINE_DEFAULT.svg'],
  ...(existsSync(path.join(computerUsePackageRoot,computerUseRdpFile)) ? computerUseRdpNotices.map((source,index)=>[source,['FREERDP_LICENSE.txt','OPENSSL_LICENSE.txt','ZLIB_LICENSE.txt'][index]]) : []),
].map(([source, name]) => [path.join(computerUsePackageRoot, source), name])

// These licenses now ship with the runtime dependencies themselves.
for (const [dependency, name] of [['quickjs-emscripten', 'QUICKJS_LICENSE.txt'], ['playwright-core', 'PLAYWRIGHT_LICENSE.txt']]) {
  const license = path.join(path.dirname(computerUseRequire.resolve(dependency + '/package.json')), 'LICENSE')
  if (!readFileSync(license, 'utf8').trim()) throw new Error('Missing license for ' + dependency)
  computerUseNoticeSources.push([license, name])
}
