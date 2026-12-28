// Reproduce the subset of the shadcn-vue registry used by Chat. Run with
// a checkout of unovue/shadcn-vue at the revision below. No network or CLI.
import { createHash } from 'node:crypto'
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import { basename, dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const revision = '834601f3d2dc8ac892d6a6966e00f1711051c706'
const registry = {
  trace: '2ddd95aaecfd6a1626ac97e23f858d5c34becc9b94df81e15e2181e6325ce84b',
  'message-scroller': 'b9da72f63329158003c528f99deb3ef1a0dee7a7b37d0140c3d02c2b40c0d9e0',
  message: 'aceae8b4548e3ba0bb9e4c648a3419297e5b5afee8f58c00b1101c9f4056767c',
  'code-block': '74504dbc478419d762f44c2bb46775681e00f89cb866ed19782a719bc3dcaeb7',
  bubble: 'beb9c4bb59e521a2eb6f8ddc8ee97a2cda03fc135748bcf98c912f46b2042494',
  item: '2e34f1ae6552956279d3bd48fa010d8f3523eca10f6d3fa397dd824d9de6f7c9',
  'input-group': 'a87254bfb2c2437b1607e6657094e803023794a204c1827805db9ea91b33a4e1',
  'dropdown-menu': '9bc5feae796140519af7c86fd3f9563c285124017a581e246c49948ab19ccade',
}
const subset = {
  message: ['Message', 'MessageContent', 'MessageHeader', 'MessageFooter'],
  bubble: ['Bubble', 'BubbleContent'],
  item: ['Item', 'ItemContent', 'ItemMedia', 'ItemTitle', 'ItemDescription', 'ItemActions'],
  'input-group': ['InputGroup', 'InputGroupAddon', 'InputGroupButton'],
  'dropdown-menu': ['DropdownMenu', 'DropdownMenuTrigger', 'DropdownMenuContent', 'DropdownMenuGroup', 'DropdownMenuLabel', 'DropdownMenuSeparator', 'DropdownMenuRadioGroup', 'DropdownMenuRadioItem'],
  'code-block': ['CodeBlock', 'CodeBlockLine', 'CodeBlockContent'],
}
const source = process.argv[2]
if (!source) throw Error('Expected path to unovue/shadcn-vue at ' + revision)
const web = fileURLToPath(new URL('../apps/web/', import.meta.url))
function verified(path, expected) {
  const bytes = readFileSync(join(source, path))
  if (createHash('sha256').update(bytes).digest('hex') !== expected) throw Error('Unexpected upstream content in ' + path)
  return bytes.toString('utf8')
}
// Model Selector is the paired menu pattern in this demo, not a registry item.
// Verify its component structure independently of application data and styles.
const demo = verified('apps/v4/components/demo/ModelSelectorDemo.vue', '16e28d9ce9590a6a634453703172f91513b10f9dad35af46860a452e07511202')
function selectorTags(source) {
  const start = source.indexOf('<DropdownMenu>')
  const end = source.lastIndexOf('</DropdownMenu>')
  if (start < 0 || end < start) throw Error('Missing Model Selector menus')
  return source.slice(start, end).match(/<\/?[A-Z]\w*/g).join(' ')
}
const selector = readFileSync(join(web, 'src/components/ai-elements/ModelSelector.vue'), 'utf8')
if (selectorTags(demo) !== selectorTags(selector)) throw Error('Model Selector structure differs from upstream demo')
const files = new Map()
files.set('public/shadcn-vue-LICENSE.txt', verified('LICENSE', '69f84f4ad77be299dbf42d03d7fd862ab3ab05546c6e573c6c7c875b0168a94d'))
for (const [name, digest] of Object.entries(registry)) {
  const item = JSON.parse(verified('apps/v4/public/r/styles/new-york-v4/' + name + '.json', digest))
  const keep = subset[name]
  for (const file of item.files) {
    const path = basename(file.path)
    if (keep && path !== 'index.ts' && !keep.includes(basename(path, '.vue'))) continue
    let code = file.content.replaceAll('from "cn"', 'from "@/lib/utils"')
      .replaceAll('@/registry/new-york-v4/ui/', '@/components/ui/')
    if (keep && path === 'index.ts') {
      code = code.split('\n').filter(line => {
        if (!line.startsWith('export ') || !line.includes(' from "./')) return true
        return keep.some(component => line.includes('"./' + component + '.vue"'))
      }).join('\n')
    }
    if (path === 'DropdownMenuGroup.vue') {
      code = code.replace('<script setup lang="ts">', '<script setup lang="ts">\nimport { definedProps } from "@/lib/utils"')
        .replace('v-bind="props"', 'v-bind="definedProps(props)"')
    }
    if (path === 'MessageScrollerButton.vue') code = code.replace('size: "icon-sm"', 'size: "icon"')
    // Match Faber's exactOptionalPropertyTypes and strict Vue template checks.
    if (path === 'useMessageScroller.ts') {
      code = code.replace(/(interface MessageScrollerProviderProps \{[^}]+\})/, fragment =>
        fragment.replace(/\?: (\w+)/g, '?: $1 | undefined'))
        .replace('options?: MessageScrollerScrollOptions\n', 'options?: MessageScrollerScrollOptions | undefined\n')
    }
    if (path === 'InputGroupButton.vue') {
      code = code.replace('import type { HTMLAttributes }', 'import type { HTMLAttributes, ButtonHTMLAttributes }')
        .replace('interface InputGroupButtonProps {', 'interface InputGroupButtonProps extends /* @vue-ignore */ ButtonHTMLAttributes {')
    }
    if (path === 'CodeBlockContent.vue') {
      code = code.replace('    dir="ltr"\n    tabindex="0"', `    v-bind="{ dir: 'ltr', tabindex: 0 }"`)
      // UnoCSS lacks Tailwind's in-data-wrap variant. Keep wrapped code inside
      // its parent, including unbroken paths in confirmation requests.
      code = code.replace('min-w-max content-start in-data-numbered:grid-cols-[auto_1fr] in-data-wrap:min-w-0"',
        'content-start in-data-numbered:grid-cols-[auto_1fr]"\n      :class="wrap ? \'min-w-0\' : \'min-w-max\'"')
    }
    if (/v-bind="(forwarded|delegatedProps|\{ \.\.\.\$attrs)/.test(code)) {
      code = code.replace('<script setup lang="ts">', '<script setup lang="ts">\nimport { definedProps } from "@/lib/utils"')
        .replace(/v-bind="(forwarded(?:Props)?|delegatedProps|\{ \.\.\.\$attrs, \.\.\.forwarded \})"/, 'v-bind="definedProps($1)"')
    }
    const folder = name === 'input-group' ? 'chat-input-group' : name
    files.set('src/components/ui/' + folder + '/' + path, code.trimEnd() + '\n')
  }
}
const install = process.argv[3] === '--install'
for (const [relative, code] of files) {
  const path = join(web, relative)
  if (install) {
    mkdirSync(dirname(path), { recursive: true })
    writeFileSync(path, code)
  } else if (readFileSync(path, 'utf8') !== code) throw Error('Local component differs: ' + relative)
}
console.log(install ? 'Installed' : 'Verified', files.size - 1, 'registry files and MIT license from', revision)
