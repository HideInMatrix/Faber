import { createRequire } from 'node:module'
import { copyFileSync, mkdirSync, readFileSync, rmSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import path from 'node:path'
import { macSigningIdentity, buildChannel, macReleaseRequirement } from './build-channel.mjs'
import { assertDistributionTree } from './distribution-privacy.mjs'

const require = createRequire(import.meta.url)
const version = '1.8.1'
export function ngrokSdkInputs() {
  const platform = { 'darwin-arm64': 'darwin-arm64', 'darwin-x64': 'darwin-x64', 'win32-x64': 'win32-x64-msvc', 'linux-x64': 'linux-x64-gnu' }[`${process.platform}-${process.arch}`]
  if (!platform) throw Error('Unsupported ngrok SDK packaging target')
  const sdk = require.resolve('@ngrok/ngrok/package.json')
  const native = require.resolve(`@ngrok/ngrok-${platform}/package.json`)
  const metadata = JSON.parse(readFileSync(native, 'utf8'))
  if (JSON.parse(readFileSync(sdk, 'utf8')).version !== version || metadata.version !== version || metadata.main !== `ngrok.${platform}.node`) throw Error('Unexpected ngrok SDK package version or native binding')
  return { sdk, native, binary: path.join(path.dirname(native), metadata.main) }
}

export function prepareNgrokSdk(root = process.cwd()) {
  const { sdk, binary } = ngrokSdkInputs()
  const target = path.join(root, 'apps/desktop/resources/automation/ngrok-sdk')
  rmSync(target, { recursive: true, force: true })
  mkdirSync(target, { recursive: true })
  for (const file of ['LICENSE-MIT', 'LICENSE-APACHE']) copyFileSync(path.join(path.dirname(sdk), file), path.join(target, file))
  const binding = path.join(target, path.basename(binary))
  copyFileSync(binary, binding)
  if (process.platform === 'darwin') {
    const identity = macSigningIdentity()
    execFileSync('/usr/bin/codesign', ['--force', '--sign', identity, '--identifier', 'org.micromatrix.faber.ngrok',
      ...(identity === '-' ? [] : ['--options', 'runtime', '--timestamp=none']),
      ...(buildChannel() === 'release' ? ['--requirements', `=designated => ${macReleaseRequirement(process.env, 'org.micromatrix.faber.ngrok').slice(1)}`] : []), binding], { stdio: 'inherit' })
    execFileSync('/usr/bin/codesign', ['--verify', '--strict', binding], { stdio: 'inherit' })
  }
  assertDistributionTree(target)
  // Check the exact packaged copy, not a package resolved from node_modules.
  if (typeof require(binding).SessionBuilder !== 'function') throw Error('Packaged ngrok SDK failed to load')
  return target
}
