// Markdown reducido de las notas, línea a línea. Devuelve datos, nunca HTML:
// el texto lo escriben otras personas de la sala. Puro — sin React ni DOM.
import { parseChecklistLine } from './checklist'

export type Inline =
  | { type: 'text'; text: string }
  | { type: 'code'; text: string }
  | { type: 'bold'; content: Inline[] }
  | { type: 'italic'; content: Inline[] }
  | { type: 'link'; href: string; content: Inline[] }

export type Line =
  | { type: 'text'; content: Inline[] }
  | { type: 'heading'; level: 1 | 2 | 3; content: Inline[] }
  | { type: 'check'; indent: string; checked: boolean; content: Inline[] }
  | { type: 'bullet'; indent: string; content: Inline[] }
  | { type: 'number'; indent: string; marker: string; content: Inline[] }

// Los tramos van acotados ({1,500}): sin tope, una línea larga con símbolos sin
// cerrar tardaría un tiempo cuadrático y congelaría la app de los demás.
const INLINE_RE = new RegExp([
  /`([^`]{1,500})`/,                                                       // 1 código
  /\[([^\][]{1,500})\]\((https?:\/\/(?:[^\s()]|\([^\s()]{0,500}\)){1,2000})\)/, // 2 texto, 3 url
  /(https?:\/\/[^\s<>`]+)/,                                                // 4 url suelta
  /\*\*(?=\S)((?:[^*]|\*(?!\*)|\*(?=\*\*)){1,500}?\*?)(?<=\S)\*\*/,         // 5 negrita
  /(?<![\p{L}\p{N}*])\*(?=[^\s*])([^*]{1,500})(?<=\S)\*(?![\p{L}\p{N}*])/u, // 6 cursiva
].map(re => re.source).join('|'), 'gu')

// Quita de una URL suelta la puntuación de la frase, pero no los paréntesis que
// son suyos.
function trimUrl(url: string) {
  let end = url.length
  let open = 0
  for (const c of url) open += c === '(' ? 1 : c === ')' ? -1 : 0
  while (end > 0) {
    const c = url[end - 1]
    if (c === ')' && open < 0) open++
    else if (!'.,;:!?"\'*'.includes(c)) break
    end--
  }
  return url.slice(0, end)
}

function parseInline(text: string): Inline[] {
  const out: Inline[] = []
  const re = new RegExp(INLINE_RE)
  let done = 0
  let match: RegExpExecArray | null
  while ((match = re.exec(text))) {
    const [whole, code, label, href, bare, bold, italic] = match
    let length = whole.length
    let token: Inline
    if (code !== undefined) token = { type: 'code', text: code }
    else if (href !== undefined) token = { type: 'link', href, content: parseInline(label) }
    else if (bare !== undefined) {
      const url = trimUrl(bare)
      length = url.length
      token = { type: 'link', href: url, content: [{ type: 'text', text: url }] }
    }
    else if (bold !== undefined) token = { type: 'bold', content: parseInline(bold) }
    else token = { type: 'italic', content: parseInline(italic) }
    if (match.index > done) out.push({ type: 'text', text: text.slice(done, match.index) })
    out.push(token)
    done = match.index + length
    re.lastIndex = done
  }
  if (done < text.length) out.push({ type: 'text', text: text.slice(done) })
  return out
}

export function parseLine(line: string): Line {
  const check = parseChecklistLine(line)
  if (check) return { type: 'check', indent: check.indent, checked: check.checked, content: parseInline(check.text) }
  const heading = /^(#{1,3})\s+(\S.*)$/.exec(line)
  if (heading) return { type: 'heading', level: heading[1].length as 1 | 2 | 3, content: parseInline(heading[2]) }
  const bullet = /^(\s*)[-*]\s+(\S.*)$/.exec(line)
  if (bullet) return { type: 'bullet', indent: bullet[1], content: parseInline(bullet[2]) }
  const number = /^(\s*)(\d{1,3}[.)])\s+(\S.*)$/.exec(line)
  if (number) return { type: 'number', indent: number[1], marker: number[2], content: parseInline(number[3]) }
  return { type: 'text', content: parseInline(line) }
}

export function hasFormatting(body: string): boolean {
  return body.split('\n').some(raw => {
    const line = parseLine(raw)
    return line.type !== 'text' || line.content.some(part => part.type !== 'text')
  })
}

const PREVIEW_LENGTH = 60

function inlineText(parts: Inline[]): string {
  return parts.map(part => 'content' in part ? inlineText(part.content) : part.text).join('')
}

// Principio de la nota sin símbolos de formato, para la lista y la búsqueda.
export function previewText(body: string): string {
  let out = ''
  for (const raw of body.split('\n')) {
    // Se recorta antes de interpretar: la lista se pinta a menudo y una línea
    // puede ser enorme. 2600 deja entero el enlace más largo que se reconoce.
    const line = parseLine(raw.slice(0, 2600))
    const content = inlineText(line.content).trim()
    if (!content) continue
    const text = line.type === 'number' ? `${line.marker} ${content}` : content
    out = out ? `${out} ${text}` : text
    if (out.length >= PREVIEW_LENGTH) break
  }
  return out.slice(0, PREVIEW_LENGTH)
}
