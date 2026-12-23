import { describe, expect, it } from 'vitest'
import { applyFormat, continueList, type Format } from './format'

// '|' marca el cursor; dos marcan una selección.
function run(input: string, format: Format) {
  const start = input.indexOf('|')
  const rest = input.slice(0, start) + input.slice(start + 1)
  const second = rest.indexOf('|')
  const end = second === -1 ? start : second
  const text = second === -1 ? rest : rest.slice(0, second) + rest.slice(second + 1)
  const out = applyFormat(text, start, end, format)
  const marked = out.text.slice(0, out.end) + (out.start === out.end ? '' : '|') + out.text.slice(out.end)
  return marked.slice(0, out.start) + '|' + marked.slice(out.start)
}

describe('applyFormat: line formats', () => {
  it('adds the marker to the current line and keeps the cursor in place', () => {
    expect(run('uno\ndo|s', 'check')).toBe('uno\n- [ ] do|s')
    expect(run('pan|', 'list')).toBe('- pan|')
    expect(run('Viaje|', 'heading')).toBe('# Viaje|')
  })

  it('starts a marker on an empty line', () => {
    expect(run('|', 'check')).toBe('- [ ] |')
    expect(run('a\n|\nb', 'list')).toBe('a\n- |\nb')
  })

  it('removes the marker when pressed again', () => {
    expect(run('- [x] pa|n', 'check')).toBe('pa|n')
    expect(run('## Via|je', 'heading')).toBe('Via|je')
    expect(run('  - pa|n', 'list')).toBe('  pa|n')
  })

  it('swaps one marker for another', () => {
    expect(run('- pa|n', 'check')).toBe('- [ ] pa|n')
    expect(run('- [ ] pa|n', 'list')).toBe('- pa|n')
    expect(run('1. pa|n', 'list')).toBe('- pa|n')
  })

  it('applies to every selected line, skipping empty ones', () => {
    expect(run('|pan\n\nleche|', 'check')).toBe('- [ ] |pan\n\n- [ ] leche|')
    // Una sola línea sin marcar: se marcan todas, sin desmarcar las hechas.
    expect(run('|- [x] pan\nleche|', 'check')).toBe('|- [x] pan\n- [ ] leche|')
  })

  it('ignores a line where the selection only reaches its start', () => {
    expect(run('|pan\n|leche', 'list')).toBe('- |pan\n|leche')
  })
})

describe('applyFormat: bold', () => {
  it('wraps the selection, leaving edge spaces outside', () => {
    expect(run('a |pan| b', 'bold')).toBe('a **|pan|** b')
    expect(run('a| pan |b', 'bold')).toBe('a **|pan|** b')
  })

  it('unwraps what is already bold', () => {
    expect(run('a **|pan|** b', 'bold')).toBe('a |pan| b')
    expect(run('a |**pan**| b', 'bold')).toBe('a |pan| b')
  })

  it('opens an empty pair, removes it, and steps out of a bold run', () => {
    expect(run('a |', 'bold')).toBe('a **|**')
    expect(run('a **|**', 'bold')).toBe('a |')
    expect(run('a **pan|** b', 'bold')).toBe('a **pan**| b')
  })

  it('bolds each line on its own, after its marker', () => {
    expect(run('|- pan\n- [ ] leche|', 'bold')).toBe('- **|pan**\n- [ ] **leche|**')
  })
})

// El salto de línea ya está escrito y '|' es el cursor, justo detrás.
function enter(input: string) {
  const pos = input.indexOf('|')
  const out = continueList(input.slice(0, pos) + input.slice(pos + 1), pos)
  return out && out.text.slice(0, out.start) + '|' + out.text.slice(out.start)
}

describe('continueList', () => {
  it('starts the next line with the same marker', () => {
    expect(enter('- pan\n|')).toBe('- pan\n- |')
    expect(enter('  * pan\n|')).toBe('  * pan\n  * |')
    expect(enter('- [x] pan\n|\nfin')).toBe('- [x] pan\n- [ ] |\nfin')
    expect(enter('9. pan\n|')).toBe('9. pan\n10. |')
  })

  it('carries the rest of a split line into the new item', () => {
    expect(enter('- [ ] pan\n| leche')).toBe('- [ ] pan\n- [ ] |leche')
    expect(enter('- \n|pan')).toBe('- \n- |pan')
  })

  it('ends the list on an empty item', () => {
    expect(enter('- pan\n- \n|')).toBe('- pan\n|')
    expect(enter('- [ ] \n|\nfin')).toBe('|\nfin')
  })

  it('leaves other lines alone', () => {
    expect(enter('pan\n|')).toBeNull()
    expect(enter('# Compra\n|')).toBeNull()
    expect(enter('\n|- pan')).toBeNull()
    // Enter en mitad de la propia marca.
    expect(enter('- [\n| ] pan')).toBeNull()
  })
})
