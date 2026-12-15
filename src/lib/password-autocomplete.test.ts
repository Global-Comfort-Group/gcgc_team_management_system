import { describe, it, expect } from 'vitest'
import { readFileSync, readdirSync } from 'fs'
import path from 'path'
import ts from 'typescript'

// Every password box must carry autocomplete="off" (security hardening, Dec 2026).
// This reads the source of every page and component, so a new form cannot quietly
// drop it.

const SRC = path.resolve(__dirname, '..')

function tsxFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name)
    if (entry.isDirectory()) return tsxFiles(full)
    return entry.name.endsWith('.tsx') ? [full] : []
  })
}

// type="password", or an expression that can produce it, such as the show/hide
// toggle type={show ? 'text' : 'password'}.
function isPasswordType(attr: ts.JsxAttribute): boolean {
  const init = attr.initializer
  if (!init) return false
  if (ts.isStringLiteral(init)) return init.text === 'password'
  let found = false
  const visit = (node: ts.Node) => {
    if ((ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) && node.text === 'password') {
      found = true
    }
    node.forEachChild(visit)
  }
  visit(init)
  return found
}

// Every password box in one file, and whether it has autocomplete="off".
function passwordFields(fileName: string, source: string) {
  const sf = ts.createSourceFile(fileName, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX)
  const fields: { line: number; off: boolean }[] = []
  const visit = (node: ts.Node) => {
    if (ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)) {
      const attrs = node.attributes.properties.filter(ts.isJsxAttribute)
      const named = (name: string) => attrs.find((a) => a.name.getText(sf) === name)
      const type = named('type')
      if (type && isPasswordType(type)) {
        const init = named('autoComplete')?.initializer
        fields.push({
          line: sf.getLineAndCharacterOfPosition(node.getStart(sf)).line + 1,
          off: !!init && ts.isStringLiteral(init) && init.text === 'off',
        })
      }
    }
    node.forEachChild(visit)
  }
  visit(sf)
  return fields
}

describe('password autocomplete', () => {
  it('recognises password boxes, including show/hide toggles', () => {
    const source = [
      'const a = <input type="password" />',
      'const b = <Input type={show ? "text" : "password"} autoComplete="new-password" />',
      'const c = <input type="password" autoComplete="off" />',
      'const d = <input type="email" />',
    ].join('\n')
    expect(passwordFields('sample.tsx', source)).toEqual([
      { line: 1, off: false },
      { line: 2, off: false },
      { line: 3, off: true },
    ])
  })

  it('every password box in the app has autocomplete="off"', () => {
    const fields = tsxFiles(SRC).flatMap((file) =>
      passwordFields(file, readFileSync(file, 'utf8')).map((f) => ({
        at: `${path.relative(SRC, file).split(path.sep).join('/')}:${f.line}`,
        off: f.off,
      }))
    )
    expect(fields.length).toBeGreaterThan(0)
    expect(fields.filter((f) => !f.off).map((f) => f.at)).toEqual([])
  })
})
