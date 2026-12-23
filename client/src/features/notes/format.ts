// Aplica a lo seleccionado en el editor el formato de un botón de la barra,
// con la misma sintaxis que interpreta markdown.ts. Puro — sin React ni DOM.

export type Format = 'heading' | 'bold' | 'list' | 'check'

export interface Edit {
  text: string
  start: number
  end: number
}

const MARKERS = {
  heading: { own: /^#{1,3}\s+/, insert: '# ' },
  check: { own: /^[-*]\s\[[ xX]\]\s?/, insert: '- [ ] ' },
  list: { own: /^[-*]\s+(?!\[[ xX]\])/, insert: '- ' },
}
// El orden importa: una casilla también empieza como una viñeta.
const ANY_MARKER = [MARKERS.check.own, /^[-*]\s+/, /^\d{1,3}[.)]\s+/, MARKERS.heading.own]

interface Line {
  from: number
  indent: string
  marker: string
  content: string
}

// Las líneas que toca la selección. No cuenta la última si la selección solo
// llega hasta su principio.
function selectedLines(text: string, start: number, end: number): Line[] {
  const last = end > start && text[end - 1] === '\n' ? end - 1 : end
  const lines: Line[] = []
  let from = start === 0 ? 0 : text.lastIndexOf('\n', start - 1) + 1
  for (;;) {
    const newline = text.indexOf('\n', from)
    const to = newline === -1 ? text.length : newline
    const raw = text.slice(from, to)
    const indent = /^\s*/.exec(raw)![0]
    const rest = raw.slice(indent.length)
    const marker = ANY_MARKER.map(re => re.exec(rest)?.[0]).find(Boolean) ?? ''
    lines.push({ from, indent, marker, content: rest.slice(marker.length) })
    if (to >= last) return lines
    from = to + 1
  }
}

function toggleLines(text: string, start: number, end: number, format: keyof typeof MARKERS): Edit {
  const { own, insert } = MARKERS[format]
  const all = selectedLines(text, start, end)
  const lines = all.length > 1 ? all.filter(l => l.marker || l.content) : all
  const has = (line: Line) => own.test(line.marker)
  const remove = lines.length > 0 && lines.every(has)

  const changes = lines
    .filter(line => remove || !has(line))
    .map(line => {
      // Un título con sangría no se interpreta como título.
      const indent = format === 'heading' && !remove ? '' : line.indent
      const before = line.indent + line.marker
      const after = indent + (remove ? '' : insert)
      return { from: line.from, before, after }
    })

  const move = (pos: number) => {
    let shift = 0
    for (const { from, before, after } of changes) {
      if (pos < from) break
      if (pos <= from + before.length) return from + shift + after.length
      shift += after.length - before.length
    }
    return pos + shift
  }

  let out = text
  for (const { from, before, after } of [...changes].reverse()) {
    out = out.slice(0, from) + after + out.slice(from + before.length)
  }
  return { text: out, start: move(start), end: move(end) }
}

function toggleBoldAtCursor(text: string, pos: number): Edit {
  const before = text.slice(0, pos)
  const after = text.slice(pos)
  const edit = (out: string, at: number) => ({ text: out, start: at, end: at })
  if (before.endsWith('**') && after.startsWith('**')) return edit(before.slice(0, -2) + after.slice(2), pos - 2)
  // Dentro de un tramo en negrita, al final: salir de él.
  const open = before.slice(before.lastIndexOf('\n') + 1).split('**').length % 2 === 0
  if (open && after.startsWith('**')) return edit(text, pos + 2)
  return edit(`${before}****${after}`, pos + 2)
}

// La negrita no salta de línea: cada una se marca por separado.
function toggleBold(text: string, start: number, end: number): Edit {
  if (start === end) return toggleBoldAtCursor(text, start)

  const parts = selectedLines(text, start, end).flatMap(line => {
    const contentFrom = line.from + line.indent.length + line.marker.length
    let from = Math.max(start, contentFrom)
    let to = Math.min(end, contentFrom + line.content.length)
    while (from < to && /\s/.test(text[from])) from++
    while (to > from && /\s/.test(text[to - 1])) to--
    if (from >= to) return []
    // Las marcas pueden estar dentro de la selección o justo fuera.
    if (to - from >= 4 && text.startsWith('**', from) && text.startsWith('**', to - 2)) {
      return [{ from: from + 2, to: to - 2, bold: true }]
    }
    const bold = text.slice(from - 2, from) === '**' && text.startsWith('**', to)
    return [{ from, to, bold }]
  })
  if (parts.length === 0) return { text, start, end }

  const remove = parts.every(p => p.bold)
  let out = ''
  let done = 0
  let first = 0
  let last = 0
  parts.forEach((part, i) => {
    const change = remove ? -2 : part.bold ? 0 : 2
    out += text.slice(done, change === -2 ? part.from - 2 : part.from)
    if (change === 2) out += '**'
    if (i === 0) first = out.length
    out += text.slice(part.from, part.to)
    last = out.length
    if (change === 2) out += '**'
    done = change === -2 ? part.to + 2 : part.to
  })
  return { text: out + text.slice(done), start: first, end: last }
}

export function applyFormat(text: string, start: number, end: number, format: Format): Edit {
  return format === 'bold' ? toggleBold(text, start, end) : toggleLines(text, start, end, format)
}

// Tras un salto de línea (ya escrito, con el cursor en `pos`): repite la marca
// de lista en la línea nueva, o la quita si el elemento estaba vacío. Null si
// no hay nada que hacer.
export function continueList(text: string, pos: number): Edit | null {
  const from = pos < 2 ? 0 : text.lastIndexOf('\n', pos - 2) + 1
  const before = text.slice(from, pos - 1)
  const newline = text.indexOf('\n', pos)
  const to = newline === -1 ? text.length : newline
  const rest = text.slice(pos, to)

  // La marca se busca en la línea entera de antes de partirla.
  const match = /^(\s*)(?:([-*])\s(\[[ xX]\]\s)?|(\d{1,3})([.)])\s)/.exec(before + rest)
  if (!match) return null
  const [marker, indent, bullet, box, number, delimiter] = match
  if (before.length < marker.length) return null

  if (before.length === marker.length && !rest) {
    return { text: text.slice(0, from) + text.slice(to), start: from, end: from }
  }
  const next = indent + (bullet ? `${bullet} ${box ? '[ ] ' : ''}` : `${Number(number) + 1}${delimiter} `)
  const at = pos + next.length
  return { text: text.slice(0, pos) + next + rest.trimStart() + text.slice(to), start: at, end: at }
}
