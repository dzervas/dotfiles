const TEMPLATE = `"[" ++ json(current_working_copy) ++ "," ++ json(conflict) ++ "," ++
  json(bookmarks.map(|b| stringify(b))) ++ if(current_working_copy,
    "," ++ json(change_id.short(12)) ++ "," ++ json(diff.files().map(|f| f.status_char())) ++
    "," ++ json(parents.map(|p| stringify(p.commit_id()))) ++ "," ++
    json(description.len() == 0) ++ "," ++ json(hidden) ++ "," ++ json(immutable)) ++ "]\\n"`

export const jjArgs = Object.freeze([
  '--ignore-working-copy', '--no-pager', '--color=never',
  '--config', 'fsmonitor.backend="none"',
  'log', '--no-graph', '-r', '@ | latest(bookmarks() & ::@, 1) | latest(mutable() & ::@ & conflicts(), 1)', '-T', TEMPLATE,
])

export function parseStatus(stdout) {
  try {
    const records = stdout.trim().split('\n').map(line => JSON.parse(line))
    if (!records.every(r => Array.isArray(r) && typeof r[0] === 'boolean' && typeof r[1] === 'boolean'
      && Array.isArray(r[2]) && r[2].every(name => typeof name === 'string'))) return null
    const current = records.find(r => r[0])
    if (!current) return null
    const [, , bookmarks, change, statuses, parents, undescribed, hidden, immutable] = current
    if (typeof change !== 'string' || !/^[k-z]{1,12}$/.test(change) || !Array.isArray(statuses)
      || !statuses.every(status => /^[ACDMR]$/.test(status)) || !Array.isArray(parents)
      || !parents.every(id => typeof id === 'string' && /^[a-f0-9]{40,64}$/.test(id))
      || [undescribed, hidden, immutable].some(flag => typeof flag !== 'boolean')) return null
    return { change, bookmark: bookmarks[0] ?? records.find(r => !r[0] && r[2].length)?.[2][0] ?? null,
      counts: countStatuses(statuses), parents, undescribed, conflicted: records.some(r => r[1]), hidden, immutable }
  } catch {
    return null
  }
}

export function countStatuses(statuses) {
  const counts = { A: 0, C: 0, D: 0, M: 0, R: 0 }
  for (const status of statuses) counts[status]++
  return counts
}

export function parseGitDiff(diff, untracked) {
  if ([diff, untracked].some(value => value && !value.endsWith('\0'))) return null
  const fields = diff ? diff.slice(0, -1).split('\0') : []
  const counts = countStatuses([])
  for (let i = 0; i < fields.length;) {
    const status = fields[i++]
    if (!/^(?:A|D|M\d*|T|[CR]\d+)$/.test(status) || !fields[i++]) return null
    if ((status[0] === 'C' || status[0] === 'R') && !fields[i++]) return null
    counts[status[0] === 'T' ? 'M' : status[0]]++
  }
  if (untracked) counts.A += untracked.slice(0, -1).split('\0').length
  return counts
}
