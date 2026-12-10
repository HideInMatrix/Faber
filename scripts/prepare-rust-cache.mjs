import { createHash } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { appendFileSync, chmodSync, mkdirSync, readFileSync, rmSync } from 'node:fs'
import path from 'node:path'
import os from 'node:os'

const version = 'v0.20.1'
const assets = {
  'darwin-arm64': ['aarch64-apple-darwin', 'd2658c9a24bab25a24fdc1917cb5b614b7c20a4ce8f363e5303d37b7e699d5ec'],
  'darwin-x64': ['x86_64-apple-darwin', '9e828824e52e12bd9c164859e893f0fb344cb3811faf7ea708f3c718d108c100'],
  'win32-x64': ['x86_64-pc-windows-msvc', 'd96117e04c04449151a84818596356df7887026809f6fb988817ff76460d1073'],
  'linux-x64': ['x86_64-unknown-linux-musl', 'c9f6c5a3ae84d9da0956b28c357a365827bda33f3383647fc0b67484c74a5ea9'],
}
const env = process.env
if (process.argv.includes('--report')) {
  if (env.FABER_SCCACHE) {
    try { execFileSync(env.FABER_SCCACHE, ['--show-stats'], { stdio: 'inherit', timeout: 15000 }) }
    catch { console.warn('::warning::Could not read compiler cache statistics') }
    finally {
      try { execFileSync(env.FABER_SCCACHE, ['--stop-server'], { stdio: 'ignore', timeout: 15000 }) } catch {}
    }
  }
  process.exit(0)
}
if (!env.GITHUB_ENV || !env.RUNNER_TEMP) throw Error('Run cache setup only on the release runner')
if (!env.AWS_ACCESS_KEY_ID || !env.AWS_SECRET_ACCESS_KEY || !env.SCCACHE_ENDPOINT) {
  console.warn('::warning::R2 compiler cache credentials not configured; building without remote cache')
  process.exit(0)
}
// Do not send credentials to an arbitrary endpoint.
if (!/^https:\/\/[a-f0-9]{32}\.r2\.cloudflarestorage\.com\/?$/.test(env.SCCACHE_ENDPOINT)) throw Error('Invalid Cloudflare R2 endpoint')
const asset = assets[process.platform + '-' + process.arch]
if (!asset) throw Error('Unsupported sccache host')
const [triple, sha256] = asset
const name = `sccache-${version}-${triple}`
const dir = path.join(env.RUNNER_TEMP, 'faber-rust-cache')
mkdirSync(dir, { recursive: true })
const archive = path.join(dir, name + '.tar.gz')
const extension = process.platform === 'win32' ? '.exe' : ''
const binary = 'sccache' + extension
const cache = path.join(dir, name, binary)
const wrapper = path.join(dir, 'rust-cache-wrapper' + extension)
const cleanEnv = { ...env }
delete cleanEnv.AWS_ACCESS_KEY_ID
delete cleanEnv.AWS_SECRET_ACCESS_KEY
try {
  execFileSync(process.platform === 'win32' ? 'curl.exe' : 'curl', ['--fail', '--silent', '--show-error', '--location', '--proto', '=https', '--proto-redir', '=https', '--connect-timeout', '15', '--max-time', '90', '--retry', '2', '--output', archive, `https://github.com/mozilla/sccache/releases/download/${version}/${name}.tar.gz`], { env: cleanEnv, stdio: 'inherit' })
  if (createHash('sha256').update(readFileSync(archive)).digest('hex') !== sha256) throw Error('sccache archive checksum mismatch')
  execFileSync('tar', ['-xzf', archive, '-C', dir, name + '/' + binary], { env: cleanEnv, stdio: 'inherit' })
  chmodSync(cache, 0o755)
  execFileSync(cache, ['--version'], { env: cleanEnv, stdio: 'inherit' })
  execFileSync('rustc', ['--edition=2021', '-O', 'scripts/rust-cache-wrapper.rs', '-o', wrapper], { env: cleanEnv, stdio: 'inherit' })
} finally {
  rmSync(archive, { force: true })
}
// The daemon receives only cache credentials, before the signing step. Never
// write credentials to GITHUB_ENV, a config file, or the release artifacts.
let phase = 'start-server'
try {
  execFileSync(cache, ['--start-server'], { stdio: 'pipe', timeout: 30000 })
  phase = 'read-stats'
  const stats = JSON.parse(execFileSync(cache, ['--show-stats', '--stats-format=json'], { encoding: 'utf8', timeout: 10000 }))
  const mode = String(stats.effective_cache_mode).toLowerCase()
  if (!/s3/i.test(String(stats.cache_location))) throw Error('Unexpected cache backend')
  if (mode !== 'readwrite') throw Error(mode === 'readonly' ? 'Read-only cache' : 'Unknown cache mode')
} catch (error) {
  // Classify errors without printing raw stderr, URLs, signatures or credentials.
  const detail = [error?.message, error?.stderr, error?.stdout].map(value => String(value ?? '')).join(' ')
  const reason = /Read-only cache|AccessDenied|PermissionDenied|Forbidden|(?:status(?: code)?|HTTP)[ :=]+403/i.test(detail)
    ? 'access denied or read-only storage; check bucket object read/write permission'
    : /InvalidAccessKeyId|SignatureDoesNotMatch|InvalidToken|ExpiredToken/i.test(detail)
      ? 'invalid or expired S3 credentials'
      : /NoSuchBucket/i.test(detail)
        ? 'configured bucket not found'
        : /ETIMEDOUT|timeout|timed out/i.test(detail)
          ? 'connection or startup timeout'
          : /Unexpected cache backend|Unknown cache mode/i.test(detail)
            ? 'unexpected cache backend or access mode'
            : 'sccache initialization failed'
  console.warn(`::warning::R2 compiler cache disabled (${phase}: ${reason}); building without remote cache`)
  try { execFileSync(cache, ['--stop-server'], { stdio: 'ignore', timeout: 5000 }) } catch {}
  process.exit(0)
}
const cargoHome = env.CARGO_HOME || path.join(os.homedir(), '.cargo')
appendFileSync(env.GITHUB_ENV, `CARGO_HOME=${cargoHome}\nRUSTC_WRAPPER=${wrapper}\nFABER_SCCACHE=${cache}\nCARGO_INCREMENTAL=0\nSCCACHE_IGNORE_SERVER_IO_ERROR=1\n`)
console.log('R2 compiler cache enabled (public Cargo registry crates only)')
