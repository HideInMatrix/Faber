export interface TestSummary {
  runner: string
  passed: number
  failed: number
  skipped?: number
  failingNames?: string[]
}
export interface StackFrame { raw: string; file?: string; line?: number }
export interface StackTrace { headline: string; frames: StackFrame[] }

const limit = 32 * 1024
// Discard partial lines at the cut. A number or path split in the middle
// must never be joined with an unrelated line from the end of a large log.
function fragments(text: string) {
  if (text.length <= limit) return [text]
  const head = text.slice(0, limit / 2)
  const tail = text.slice(-limit / 2)
  return [head.slice(0, Math.max(0, head.lastIndexOf('\n'))), tail.slice(tail.indexOf('\n') + 1 || tail.length)]
}

function counts(line: string): TestSummary | null {
  const js = /^Tests(:?)\s+(.+)$/.exec(line)
  const body = js ? js[2]! : line.replace(/^=+\s*|\s*=+$/g, '').replace(/\s+in \d+(?:\.\d+)?s(?: \([\d:]+\))?$/, '')
  if (!/^\d{1,9} (?:passed|failed|skipped|ignored|errors?|todo|xfailed|xpassed)\b/.test(body)) return null
  const parts = body.split(/\s*[,|]\s*/)
  if (!js && parts.length === 1 && !line.startsWith('=') && !/ in \d+(?:\.\d+)?s/.test(line)) return null
  const result: TestSummary = { runner: js ? (js[1] ? 'Jest' : 'Vitest') : 'Pytest', passed: 0, failed: 0 }
  const seen = new Set<string>()
  for (const part of parts) {
    const match = /^(\d{1,9}) (passed|failed|skipped|todo|pending|errors?|xfailed|xpassed|deselected|warnings?|total)(?: \(\d+\))?$/.exec(part)
    if (!match || seen.has(match[2]!)) return null
    const count = Number(match[1])
    const kind = match[2]!
    seen.add(kind)
    if (kind === 'passed') result.passed = count
    if (kind === 'failed' || kind.startsWith('error')) result.failed += count
    if (kind === 'skipped' || kind === 'pending' || kind === 'todo') result.skipped = (result.skipped ?? 0) + count
  }
  return seen.has('passed') || seen.has('failed') || seen.has('error') || seen.has('errors') || seen.has('skipped') ? result : null
}

function frame(raw: string, file: string, line: string): StackFrame {
  return { raw, file, line: Number(line) }
}

// One bounded traversal for the terminal. Only recognize complete summary
// lines, and keep frames from one exception together.
export function parseTerminal(output: string, includeStack = true) {
  let tests: TestSummary | null = null
  let stack: StackTrace | null = null
  const failures = new Set<string>()
  for (const fragment of fragments(output)) {
    let nodePass: number | undefined, nodeFail: number | undefined
    let headline = ''
    let python = false
    let frames: StackFrame[] = []
    for (const raw of fragment.split(/\r?\n/)) {
      if (!raw || raw.length > 2048) continue
      const line = raw.trim()
      const metric = /^(?:ℹ|#)\s+(pass|fail|skipped)\s+(\d{1,9})$/.exec(line)
      if (metric) {
        const n = Number(metric[2])
        if (metric[1] === 'pass') nodePass = n
        if (metric[1] === 'fail') nodeFail = n
        if (nodePass !== undefined && nodeFail !== undefined) {
          tests = { runner: 'Node.js', passed: nodePass, failed: nodeFail }
          if (metric[1] === 'skipped') tests.skipped = n
        }
        continue
      }
      const cargo = /^test result: (?:ok|FAILED)\. (\d{1,9}) passed; (\d{1,9}) failed; (\d{1,9}) ignored(?:;.*)?$/.exec(line)
      if (cargo) {
        if (tests?.runner !== 'Cargo') tests = { runner: 'Cargo', passed: 0, failed: 0, skipped: 0 }
        tests.passed += Number(cargo[1])
        tests.failed += Number(cargo[2])
        tests.skipped = (tests.skipped ?? 0) + Number(cargo[3])
        continue
      }
      if (/^(?:Tests[:\s]|=|\d)/.test(line)) tests = counts(line) ?? tests
      const failure = /^(?:✖|×|●|FAILED|FAIL)\s+(.+)$/.exec(line)?.[1]
        ?? /^test (.+) \.\.\. FAILED$/.exec(line)?.[1]
      if (failure && failure !== 'failing tests:') failures.add(failure.replace(/ \([\d.]+ms\)$/, ''))
      if (!includeStack) continue

      if (line === 'Traceback (most recent call last):') {
        python = true
        frames = []
        headline = ''
        continue
      }
      const py = /^File "([^"]+)", line (\d{1,9})(?:, in .*)?$/.exec(line)
      if (py && python) {
        frames.push(frame(line, py[1]!, py[2]!))
        continue
      }
      if (python && frames.length && /^[\w.]+(?:Error|Exception|Interrupt|Exit)(?::|$)|^Exception:/.test(line)) {
        stack = { headline: line, frames }
        python = false
        continue
      }
      const panic = /^(?:thread .+ )?panicked at (.+\.rs):(\d{1,9}):\d+:?$/.exec(line)
      if (panic || /^(?:Uncaught )?(?:[\w.]*Error|[\w.]*Exception)(?: \[[\w_]+\])?(?::|$)/.test(line)) {
        python = false
        headline = line
        frames = []
        if (panic) {
          frames.push(frame(line, panic[1]!, panic[2]!))
          stack = { headline, frames }
        }
        continue
      }
      if (python || !line.startsWith('at ')) continue
      const location = /^at (?:.* \()?(.+):(\d{1,9}):\d+\)?$/.exec(line)
      if (!location) continue
      const file = location[1]!
      if (!headline && !/\.rs$/.test(file)) continue
      frames.push(frame(line, file, location[2]!))
      stack = { headline: headline || line, frames }
    }
  }
  if (tests?.failed && failures.size) tests.failingNames = [...failures].slice(0, tests.failed)
  return { tests, stack }
}

export function parseTestSummary(output: string) {
  return parseTerminal(output, false).tests
}
export function parseStackTrace(output: string) {
  return parseTerminal(output).stack
}
