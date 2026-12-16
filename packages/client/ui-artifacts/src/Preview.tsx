import { createElement, useMemo, type ReactNode } from 'react'
import css from './style.module.css'

// Parse in an inert template. Rebuild only text and structural elements, never attributes.
const allowed = new Set(
  'h1 h2 h3 h4 h5 h6 p span div b strong em i u table thead tr th td tbody tfoot pre code ol ul li blockquote br hr section article figure figcaption'.split(
    ' ',
  ),
)
const skip = new Set(
  'script style iframe object embed template link meta svg math title noscript'.split(' '),
)
export function StaticPage({ text }: { text: string }) {
  const body = useMemo(() => {
    const template = document.createElement('template')
    template.innerHTML = text
    function render(node: Node, key: number, depth: number): ReactNode {
      if (node.nodeType === Node.TEXT_NODE) return node.textContent
      if (!(node instanceof Element) || depth > 48 || skip.has(node.localName)) return null
      const tag = allowed.has(node.localName) ? node.localName : 'div'
      return createElement(
        tag,
        { key },
        ...Array.from(node.childNodes, (n, i) => render(n, i, depth + 1)),
      )
    }
    return Array.from(template.content.childNodes, (n, i) => render(n, i, 0))
  }, [text])
  return (
    <>
      <small>静态结构预览 · 不加载脚本、样式和外部资源</small>
      <div className={css.document}>{body}</div>
    </>
  )
}
function rows(text: string, sep: string) {
  const data: string[][] = []
  let quoted = false,
    value = '',
    row: string[] = []
  for (let i = 0; i <= text.length; i++) {
    const c = text[i]
    if (c === '"') {
      if (quoted && text[i + 1] === '"') {
        value += '"'
        i++
      } else quoted = !quoted
    } else if (!c || (!quoted && (c === sep || c === '\n' || c === '\r'))) {
      if (row.length < 40) row.push(value)
      value = ''
      if (c !== sep) {
        if (c === '\r' && text[i + 1] === '\n') i++
        if (row.length > 1 || row[0]) data.push(row)
        row = []
        if (data.length === 200) break
      }
    } else value += c
  }
  return data
}
export function Grid({ text, sep }: { text: string; sep: string }) {
  const data = useMemo(() => rows(text, sep), [text, sep])
  return (
    <>
      <small>预览前 200 行、40 列</small>
      <div className={css.document}>
        <table>
          <tbody>
            {data.map((row, i) => (
              <tr key={i}>
                {row.map((cell, j) => (
                  <td key={j}>{cell}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  )
}
