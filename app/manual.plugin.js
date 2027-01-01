// Turns docs/MANUAL.md into the page that ECS shows, when ECS is built: import { html, contents } from "virtual:manual".
// The diagrams are pictures, drawn beforehand by docs/diagrams/make.mjs. One that is missing stops the build.
import { createHash } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { Marked } from 'marked'
import { slugs } from './src/lib/manualSlugs.js'

const DOCS = path.resolve(import.meta.dirname, '../docs'), FILE = path.join(DOCS, 'MANUAL.md'), REPO = 'https://github.com/DSAdriaanse/Event-Communications-System/blob/main/docs/'
const esc = (s) => s.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;')

export function renderManual(md) {
  const slug = slugs(), contents = [], pictures = []
  const marked = new Marked({
    renderer: {
      heading({ tokens, depth, text }) {
        const id = slug(text)
        if (depth > 1) contents.push({ id, depth, text: text.replace(/[*`]/g, '') })
        return `<h${depth} id="${id}">${this.parser.parseInline(tokens)}</h${depth}>\n`
      },
      code({ text, lang }) {
        if (lang !== 'mermaid') return `<pre><code>${esc(text)}</code></pre>\n`
        const name = createHash('sha256').update(text + '\n').digest('hex').slice(0, 12) + '.svg'
        if (!fs.existsSync(path.join(DOCS, 'diagrams', name))) throw new Error(`A diagram of docs/MANUAL.md has no picture. Run: node docs/diagrams/make.mjs\n${text.slice(0, 120)}`)
        pictures.push(name)
        const title = contents.at(-1)?.text || 'ECS'
        return `<figure><img src="@@${pictures.length - 1}@@" alt="Diagram: ${esc(title)}" loading="lazy" title="Open larger"></figure>\n`
      },
      link({ href, tokens }) {
        const inside = this.parser.parseInline(tokens)
        return href.startsWith('#') ? `<a href="${esc(href)}">${inside}</a>` : `<a href="${esc(/^https:/.test(href) ? href : REPO + href)}" target="_blank" rel="noreferrer">${inside}</a>`
      },
      table(token) {
        const row = (cells, tag) => `<tr>${cells.map((c) => `<${tag}>${this.parser.parseInline(c.tokens)}</${tag}>`).join('')}</tr>`
        return `<div class="table"><table><thead>${row(token.header, 'th')}</thead><tbody>${token.rows.map((r) => row(r, 'td')).join('')}</tbody></table></div>\n`
      },
    },
  })
  return { html: marked.parse(md), contents, pictures }
}

export const manual = () => ({
  name: 'ecs-manual',
  resolveId: (id) => (id === 'virtual:manual' ? '\0manual' : null),
  load(id) {
    if (id !== '\0manual') return null
    this.addWatchFile(FILE)
    const { html, contents, pictures } = renderManual(fs.readFileSync(FILE, 'utf8'))
    return [
      ...pictures.map((p, i) => `import p${i} from ${JSON.stringify(path.join(DOCS, 'diagrams', p) + '?url&no-inline')}`),
      `const p = [${pictures.map((_, i) => `p${i}`).join(',')}]`,
      `export const html = ${JSON.stringify(html)}.replace(/@@(\\d+)@@/g, (_, i) => p[i])`,
      `export const contents = ${JSON.stringify(contents)}`,
    ].join('\n')
  },
})
