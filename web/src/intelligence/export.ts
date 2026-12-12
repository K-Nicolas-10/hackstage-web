import { event, sets, headline, takeaway, method, retention, migration } from './night'

const columns = [
  'Rank',
  'Artist',
  'Stage',
  'Local time',
  'Capacity',
  'Score',
  'Avg energy',
  'Avg attendance',
  'Peak attendance',
  'Closing retention (%)',
  'Closing attendance',
  'Moved within 15 min',
]
const rows = sets.map((s, i) => [
  i + 1,
  s.artist,
  s.stage,
  s.time,
  s.capacity,
  s.score,
  s.energy,
  s.attendance,
  s.peak,
  s.held,
  s.closing,
  s.moved,
])
const escapeHtml = (value: string | number) =>
  String(value).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
function table(headers: string[], data: (string | number)[][]) {
  return (
    '<table><thead><tr>' +
    headers.map((h) => '<th>' + escapeHtml(h) + '</th>').join('') +
    '</tr></thead><tbody>' +
    data
      .map(
        (row) => '<tr>' + row.map((cell) => '<td>' + escapeHtml(cell) + '</td>').join('') + '</tr>',
      )
      .join('') +
    '</tbody></table>'
  )
}
export function reportHtml() {
  return `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Organizer intelligence · ${event}</title>
 <style>body{font:15px/1.5 system-ui;color:#172115;margin:4%;max-width:1100px}h1{line-height:1.15}h2{border-top:3px solid #91ca36;padding-top:12px}table{width:100%;border-collapse:collapse;font-size:12px;text-align:left}td,th{padding:6px;border-bottom:1px solid #ccc}th{background:#edf6df}section{break-inside:avoid}div{overflow:auto}@media print{div{overflow:visible}table{font-size:9pt}td,th{padding:3px}@page{size:landscape}}</style>
 <body><b>BPConnect · ${event}</b><h1>${headline}</h1><p>${takeaway}</p><h2>Artist engagement</h2><p>${method} ${retention}</p><div>${table(columns, rows)}</div><p>${migration}</p>
 ${sets
   .map(
     (s) => `<section><h2>${s.artist} · ${s.stage} · ${s.time}</h2>
 ${table(
   ['Minutes', 'Attendance', 'Capacity used (%)', 'Energy / 100', 'Retention (%)'],
   s.timeline.map((t) => [t.minute, t.people, t.occupancy, t.energy, t.retained]),
 )}
 <p>Next stage within 15 min · ${[...s.routes, ['No other stage recorded', s.closing - s.moved]].map(([name, n]) => name + ' (' + n + ')').join(' · ')}</p></section>`,
   )
   .join('')}</body></html>`
}
export function reportCsv() {
  return [['Event', ...columns], ...rows.map((row) => [event, ...row])]
    .map((row) => row.map((v) => '"' + String(v).replaceAll('"', '""') + '"').join(','))
    .join('\r\n')
}
export function download(format: 'csv' | 'html') {
  const url = URL.createObjectURL(
    new Blob([format === 'csv' ? '\uFEFF' + reportCsv() : reportHtml()], {
      type: 'text/' + format + ';charset=utf-8',
    }),
  )
  const a = document.createElement('a')
  a.href = url
  a.download = 'beach-please-2026-07-10-simulated.' + format
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 30000)
}
