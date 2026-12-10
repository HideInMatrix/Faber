import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { copyFileSync, cpSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { ngrokSdkInputs } from './prepare-ngrok-sdk.mjs'
import { nativeBuildTarget } from './build-platform.mjs'
import { releaseVersion } from './release-version.mjs'
import { computerUseNoticeSources, computerUseNativeResource } from './computer-use-package.mjs'
import { assertDistributionTree } from './distribution-privacy.mjs'

const installerFormats = {
  darwin: [['dmg', '.dmg']],
  linux: [['deb', '.deb']],
  win32: [['nsis', '.exe'], ['msi', '.msi']],
}

export function collectInstallers(bundleRoot, platform) {
  const formats = installerFormats[platform]
  if (!formats) throw new Error(`Unsupported installer platform: ${platform}`)
  return formats.flatMap(([directory, extension]) => {
    const location = path.join(bundleRoot, directory)
    const files = existsSync(location)
      ? readdirSync(location, { withFileTypes: true }).filter(entry => entry.isFile() && entry.name.endsWith(extension)).map(entry => path.join(location, entry.name))
      : []
    if (!files.length) throw new Error(`Missing ${extension} installer in ${location}`)
    return files
  })
}

// Tauri 2.12 writes tar member names relative to its data directory, without
// the "./" prefix used by dpkg-deb --build. Both represent the same installed
// path. Match complete normalized paths, not suffixes or symlink targets.
export function verifyLinuxPackageContents(listing) {
  const files = new Map()
  for (const line of listing.split(/\r?\n/)) {
    const match = /^(-[rwxStTs-]{9})\s+\S+\s+\d+\s+\d{4}-\d{2}-\d{2}\s+\d{2}:\d{2}(?::\d{2})?\s+(.+)$/.exec(line.trimEnd())
    if (!match) continue
    const member = match[2].replace(/^\.\//, '').replace(/^\//, '')
    if (member.split('/').some(part => !part || part === '.' || part === '..')) continue
    if (files.has(member)) throw new Error('Duplicate Linux package resource: ' + member)
    files.set(member, match[1])
  }
  for (const name of ['micromatrix-service', 'micromatrix-computer', 'cloudflared', 'automation/playwright-core/index.js', 'automation/faber-browser-extension/manifest.json', 'automation/ngrok-sdk/ngrok.linux-x64-gnu.node', 'automation/ngrok-sdk/LICENSE-MIT', 'automation/ngrok-sdk/LICENSE-APACHE']) {
    const member = 'usr/lib/faber-runtime/' + name
    const mode = files.get(member)
    if (!mode) throw new Error('Missing Linux package resource: ' + member)
    if (!name.includes('/') && mode[3] !== 'x') throw new Error('Linux package resource is not executable: ' + member)
  }
}

export function sha256File(file) {
  return createHash('sha256').update(readFileSync(file)).digest('hex')
}

export function standaloneServiceRequested(env = process.env) {
  const value = env.MICROMATRIX_PACKAGE_STANDALONE_SERVICE ?? '0'
  if (!['0', '1'].includes(value)) throw new Error('MICROMATRIX_PACKAGE_STANDALONE_SERVICE must be 0 or 1')
  return value === '1'
}

export function packageArtifacts(root = process.cwd(), env = process.env) {
  const standalone = standaloneServiceRequested(env)
  const target = nativeBuildTarget(process.platform, process.arch, env.MICROMATRIX_BUILD_TARGET)
  const version = releaseVersion(root, env)
  const profile = `${{ darwin: 'macos', win32: 'windows', linux: 'linux' }[process.platform]}-${process.arch}`
  const extension = process.platform === 'win32' ? '.exe' : ''
  const service = path.join(root, 'apps/desktop/binaries', `micromatrix-service-${target}${extension}`)
  if (!existsSync(service)) throw new Error(`Build the sidecar before packaging: ${service}`)
  const cloudflared = path.join(root, 'apps/desktop/binaries', `cloudflared-${target}${extension}`)
  if (!existsSync(cloudflared)) throw new Error(`Missing bundled cloudflared: ${cloudflared}`)
  const bundleRoot = path.join(root, 'apps/desktop/target/release/bundle')
  assertDistributionTree(path.join(root, 'apps/desktop/resources'))
  if (process.platform === 'darwin') assertDistributionTree(path.join(bundleRoot, 'macos'))
  const installers = collectInstallers(bundleRoot, process.platform)
  if (process.platform === 'linux') {
    // Inspect the actual installer, not just the staging tree.
    const listing = execFileSync('dpkg-deb', ['--contents', installers[0]], { encoding: 'utf8', maxBuffer: 16 * 1024 * 1024, env: { ...env, LC_ALL: 'C', TZ: 'UTC' } })
    verifyLinuxPackageContents(listing)
  }
  const updaterFiles = process.platform === 'darwin'
    ? readdirSync(path.join(bundleRoot, 'macos')).filter(name => name.endsWith('.app.tar.gz')).map(name => path.join(bundleRoot, 'macos', name))
    : process.platform === "linux" ? [] : installers
  if (updaterFiles.length !== (process.platform === 'darwin' ? 1 : process.platform === 'linux' ? 0 : 2)) throw new Error('Missing or duplicate updater packages')
  for (const file of updaterFiles) if (!existsSync(`${file}.sig`)) throw new Error(`Missing signed updater package: ${file}.sig`)

  // Keep resource completeness checks even when the redundant archive is off.
  const automation = path.join(root, 'apps/desktop/resources/automation')
  if (!existsSync(path.join(automation, 'playwright-core/index.js'))) throw new Error('Missing bundled Playwright runtime; rebuild the service')
  for (const file of [path.basename(ngrokSdkInputs().binary), 'LICENSE-MIT', 'LICENSE-APACHE']) if (!existsSync(path.join(automation, 'ngrok-sdk', file))) throw new Error('Missing bundled ngrok SDK: ' + file)
  const dependencyNotices = path.join(root, 'apps/desktop/resources/notices/dependencies')
  if (!existsSync(path.join(dependencyNotices, 'DEPENDENCIES.json'))) throw new Error('Missing bundled dependency notice inventory')
  const application = path.join(root, 'apps/desktop/binaries/Faber Computer Use.app')
  const computer = path.join(root, 'apps/desktop/binaries', `micromatrix-computer-${target}${extension}`)
  if (process.platform === 'darwin' && !existsSync(path.join(application, 'Contents/MacOS/micromatrix-computer'))) throw new Error('Missing bundled Computer Use application')
  if (process.platform !== 'darwin' && !existsSync(computer)) throw new Error('Missing bundled Computer Use native helper')

  const runtimeDependencies=process.platform==='win32'?computerUseNativeResource(target).dependencies.map(source=>path.join(root,'apps/desktop/resources/computer-use',path.basename(source))):[]
  for(const dependency of runtimeDependencies)if(!existsSync(dependency))throw new Error('Missing bundled Computer Use runtime: '+path.basename(dependency))

  const nodeDirectory = path.dirname(process.execPath)
  const nodeLicense = [path.join(nodeDirectory, 'LICENSE'), path.join(nodeDirectory, '../LICENSE')].find(file => existsSync(file))
  if (!nodeLicense) throw new Error('Node distribution LICENSE is required beside the Node executable or its parent directory')
  const output = path.join(root, 'dist/artifacts')
  // Internal archives never join the installer/update release artifact set.
  const internalOutput = path.join(root, 'dist/internal-artifacts')
  const serviceDirectory = path.join(root, 'dist/service-package')
  rmSync(output, { recursive: true, force: true })
  rmSync(internalOutput, { recursive: true, force: true })
  rmSync(serviceDirectory, { recursive: true, force: true })
  mkdirSync(output, { recursive: true })
  if (standalone) {
    mkdirSync(internalOutput, { recursive: true })
    mkdirSync(serviceDirectory, { recursive: true })
    // Only these explicit distribution inputs are copied; never ship .env.local,
    // saved OAuth credentials, user workspaces or other repository state.
    copyFileSync(service, path.join(serviceDirectory, `micromatrix-service${extension}`))
    copyFileSync(cloudflared, path.join(serviceDirectory, `cloudflared${extension}`))
    cpSync(automation, path.join(serviceDirectory, 'automation'), { recursive: true })
    if (process.platform === 'darwin') {
      // Preserve the signed bundle in internal Actions archives too. The macOS
      // service now launches this application, not the intermediate bare helper.
      execFileSync('/usr/bin/ditto', [application, path.join(serviceDirectory, 'Faber Computer Use.app')], { stdio: 'inherit' })
    } else {
      copyFileSync(computer, path.join(serviceDirectory, `micromatrix-computer${extension}`))
      for(const dependency of runtimeDependencies)copyFileSync(dependency,path.join(serviceDirectory,path.basename(dependency)))
    }
    cpSync(dependencyNotices, path.join(serviceDirectory, 'notices/dependencies'), { recursive: true })
    copyFileSync(nodeLicense, path.join(serviceDirectory, 'NODE_LICENSE'))
    for (const [source, destination] of [
      ['README.md', 'README.md'], ['.env.example', '.env.example'],
      ['third_party/pi/LICENSE', 'PI_LICENSE'], ['.github/release-notes.md', 'KNOWN_LIMITS.md'],
      ['third_party/cloudflared/LICENSE', 'CLOUDFLARED_LICENSE'],
    ]) copyFileSync(path.join(root, source), path.join(serviceDirectory, destination))
    for (const [source, name] of computerUseNoticeSources) copyFileSync(source, path.join(serviceDirectory, name))

    const label = env.GITHUB_REF_TYPE === 'tag' ? env.GITHUB_REF_NAME : `v${version}`
    const archive = path.join(internalOutput, `micromatrix-service-${label}-${profile}.${process.platform === 'win32' ? 'zip' : 'tar.gz'}`)
    if (process.platform === 'win32') {
      execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command',
        "$ErrorActionPreference = 'Stop'; Get-ChildItem -Force -LiteralPath $env:MM_PACKAGE_DIRECTORY | Compress-Archive -DestinationPath $env:MM_PACKAGE_ARCHIVE"], {
        env: { ...process.env, MM_PACKAGE_DIRECTORY: serviceDirectory, MM_PACKAGE_ARCHIVE: archive }, stdio: 'inherit',
      })
    } else {
      execFileSync('tar', ['-czf', archive, '-C', serviceDirectory, '.'], { stdio: 'inherit' })
    }
    writeFileSync(path.join(internalOutput, `SHA256SUMS-internal-${profile}.txt`), `${sha256File(archive)}  ${path.basename(archive)}\n`)
    console.log(`Packaged opt-in standalone service in ${internalOutput}`)
  }
  for (const installer of new Set([...installers, ...updaterFiles, ...updaterFiles.map(file => `${file}.sig`)])) {
    const name = `${profile}-${path.basename(installer).replace(/\s+/g, '_')}`
    copyFileSync(installer, path.join(output, name))
  }
  copyFileSync(nodeLicense, path.join(output, `NODE_LICENSE-${profile}.txt`))
  copyFileSync(path.join(root, 'third_party/pi/LICENSE'), path.join(output, `PI_LICENSE-${profile}.txt`))
  writeFileSync(path.join(output, `build-${profile}.json`), `${JSON.stringify({
    appVersion: version, tag: env.GITHUB_REF_TYPE === 'tag' ? env.GITHUB_REF_NAME : null,
    commit: env.GITHUB_SHA || execFileSync('git', ['rev-parse', 'HEAD'], { cwd: root, encoding: 'utf8' }).trim(),
    target, node: process.version,
    experimental: env.GITHUB_REF_TYPE !== 'tag' || version.split('+')[0].includes('-'), notarized: false,
    workflowRun: env.GITHUB_RUN_ID ?? null,
  }, null, 2)}\n`)
  const assets = readdirSync(output).sort()
  writeFileSync(path.join(output, `SHA256SUMS-${profile}.txt`), assets.map(name => `${sha256File(path.join(output, name))}  ${name}\n`).join(''))
  console.log(`Packaged ${assets.length} assets with SHA-256 checksums in ${output}`)
  return output
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) packageArtifacts()
