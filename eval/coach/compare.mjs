// Before/after table from two evaluation results (eval/coach/results/*.json), run by run.
// A "fill" file holds games re-run because the model could not be reached the first time; it replaces those
// errors in the given run number.
//
//   node eval/coach/compare.mjs before=baseline-pinned fill=baseline-pinned-fill1:1 fill=baseline-pinned-fill2:2 after=phase2-pinned
import { readFileSync } from 'node:fs'

const dir = new URL('./results/', import.meta.url)
const load = name => JSON.parse(readFileSync(new URL(`${name}.json`, dir), 'utf8'))
const args = Object.groupBy(process.argv.slice(2).map(a => a.split('=')), ([k]) => k)
const side = (name, fills = []) => {
  const runs = load(name).runs.map(r => new Map(r.cases.map(c => [c.id, c])))
  for (const [file, run] of fills) for (const c of load(file).runs[0].cases) if (!c.error) runs[run - 1].set(c.id, c)
  return runs
}
const before = side(args.before[0][1], (args.fill ?? []).map(([, v]) => { const [file, run] = v.split(':'); return [file, Number(run)] }))
const after = side(args.after[0][1], (args.afterfill ?? []).map(([, v]) => { const [file, run] = v.split(':'); return [file, Number(run)] }))
const ids = [...before[0].keys()]
const mark = c => (!c ? '  ?  ' : c.error ? ' err ' : ` ${['move', 'better', 'reason'].map(k => (c.score[k] ? 'Y' : '.')).join('')} `)
console.log(`${'case'.padEnd(22)} ${before.map((_, i) => `before${i + 1}`).join(' ')} ${after.map((_, i) => `after${i + 1}`).join('  ')}    (Y/. = move, better, reason)`)
for (const id of ids) console.log(`${id.padEnd(22)} ${before.map(r => mark(r.get(id)).padEnd(7)).join(' ')} ${after.map(r => mark(r.get(id)).padEnd(6)).join('  ')}`)
const total = (run, label) => {
  const scored = [...run.values()].filter(c => !c.error && c.score)
  const n = k => scored.filter(c => c.score[k]).length
  return `${label}: scored ${scored.length}/${run.size}  move ${n('move')}  better ${n('better')}  reason ${n('reason')}  all three ${scored.filter(c => c.score.move && c.score.better && c.score.reason).length}`
}
console.log('')
before.forEach((r, i) => console.log(total(r, `before run ${i + 1}`)))
after.forEach((r, i) => console.log(total(r, `after  run ${i + 1}`)))
