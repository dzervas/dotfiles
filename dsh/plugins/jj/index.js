import { isAbsolute } from 'node:path'
import { jjArgs, parseGitDiff, parseStatus } from './status.js'

export const inject = ['sessions', 'sessionQuery', 'connection', 'sandbox', 'subprocess', 'workingDirectory']

async function localDirectory(ctx, id, signal) {
  const live = () => ctx.sessions.get(id)
  const directoryOf = session => ctx.workingDirectory.environment(session) ? null : ctx.workingDirectory.get(session)
  const session = live()
  if (session) return directoryOf(session)
  using observation = await ctx.sessionQuery.observeSession(id, { signal })
  const attached = live()
  if (attached) return directoryOf(attached)
  const projections = observation.projections?.values
  if (projections?.workingDirectoryEnvironment) return null
  return projections?.workingDirectory ?? observation.header.cwd ?? ctx.workingDirectory.defaultDirectory
}

async function reader(ctx, cwd, program, signal, env) {
  const executable = await ctx.subprocess.resolveExecutable(program, undefined, signal)
  return async (args, accepted = [0], extraEnv) => {
    const policy = { mode: 'read-only', workspaceRoot: cwd, additionalWritableRoots: [] }
    const { argv } = await ctx.sandbox.confine([executable, ...args], policy, signal)
    signal.throwIfAborted()
    const child = ctx.subprocess.spawn({
      argv, cwd, signal, graceMs: 250, env: { LC_ALL: 'C', ...env, ...extraEnv },
      stdio: { stdin: 'ignore', stdout: { maxBytes: 256 * 1024 }, stderr: { maxBytes: 2048 } },
    })
    const result = await child.done
    signal.throwIfAborted()
    const output = child.collected.stdout?.readFrom(0)
    if (!accepted.includes(result.exitCode) || !output || output.lossy) throw new Error('Checkout probe unavailable')
    return { text: output.text, code: result.exitCode, error: child.collected.stderr?.readFrom(0).text }
  }
}

const gitEnv = {
  GIT_OPTIONAL_LOCKS: '0', GIT_TERMINAL_PROMPT: '0', GIT_NO_LAZY_FETCH: '1', GIT_CONFIG_COUNT: '0',
  GIT_DIR: undefined, GIT_WORK_TREE: undefined, GIT_INDEX_FILE: undefined, GIT_COMMON_DIR: undefined,
  GIT_OBJECT_DIRECTORY: undefined, GIT_ALTERNATE_OBJECT_DIRECTORIES: undefined, GIT_CONFIG: undefined,
}

// For colocated Git checkouts where HEAD is exactly @'s sole parent and the
// index is clean, compare the live filesystem to that same parent. Otherwise
// keep the native, last-snapshotted jj counts rather than mixing two bases.
async function liveCounts(ctx, cwd, parents, signal) {
  if (parents.length !== 1) return null
  const [git, jj] = await Promise.all([reader(ctx, cwd, 'git', signal, gitEnv), reader(ctx, cwd, 'jj', signal)])
  const [{ text: jjRoot }, { text: gitInfo }, { text: filters }] = await Promise.all([
    jj(['--ignore-working-copy', 'root']),
    git(['rev-parse', '--show-toplevel', 'HEAD']),
    git(['config', '--null', '--name-only', '--get-regexp', '^filter\\.'], [0, 1]),
  ])
  const gitHead = gitInfo.trimEnd().split('\n').at(-1)
  const root = gitInfo.trimEnd().slice(0, -gitHead.length - 1)
  if (gitHead !== parents[0] || `${root}\n` !== jjRoot || !isAbsolute(root)) return null
  const run = (args, accepted, env) => git(['-C', root, '-c', 'core.fsmonitor=false', '-c', 'core.hooksPath=/dev/null', ...args], accepted, env)
  if ((await run(['diff', '--cached', '--quiet', '--no-ext-diff', '--no-textconv', gitHead, '--'], [0, 1])).code !== 0) return null

  const drivers = new Set(filters.split('\0').filter(key => /\.(clean|process)$/.test(key)).map(key => key.slice(0, key.lastIndexOf('.'))))
  const overrides = [...drivers].flatMap(driver => [[`${driver}.clean`, ''], [`${driver}.process`, ''], [`${driver}.required`, 'false']])
  const env = { GIT_CONFIG_COUNT: String(overrides.length) }
  overrides.forEach(([key, value], i) => { env[`GIT_CONFIG_KEY_${i}`] = key; env[`GIT_CONFIG_VALUE_${i}`] = value })
  const [{ text: diff }, { text: untracked }] = await Promise.all([
    run(['diff', '--name-status', '-z', '--no-ext-diff', '--no-textconv', '--ignore-submodules=dirty', '-M', gitHead, '--'], [0], env),
    run(['ls-files', '-z', '--others', '--exclude-standard', '--', '.', ':(exclude,top).jj'], [0]),
  ])
  return parseGitDiff(diff, untracked)
}

export async function inspectCheckout(ctx, id, requestSignal) {
  const signal = AbortSignal.any([requestSignal, AbortSignal.timeout(3500)])
  const cwd = await localDirectory(ctx, id, signal)
  if (typeof cwd !== 'string' || !isAbsolute(cwd)) return null
  const jj = await reader(ctx, cwd, 'jj', signal)
  const result = await jj(jjArgs, [0, 1])
  if (result.code === 1 && /^(?:Error: )?There is no jj repo\b/m.test(result.error ?? '')) return null
  const status = result.code === 0 && parseStatus(result.text)
  if (!status) throw new Error('Jujutsu status unavailable')
  const { parents, ...checkout } = status
  const counts = await liveCounts(ctx, cwd, parents,
    AbortSignal.any([signal, AbortSignal.timeout(1000)])).catch(() => null)
  if (signal.aborted) return null
  const session = ctx.sessions.get(id)
  if (session && (ctx.workingDirectory.get(session) !== cwd || ctx.workingDirectory.environment(session))) return null
  return { ...checkout, counts: counts ?? status.counts }
}

export function apply(ctx) {
  // Connection admits only owner principals to exact Fetch routes. Never
  // accept a cwd, revset, template, or command from the browser.
  ctx.connection.fetch.register({
    path: '/api/local-dsh-jj/checkout', methods: ['GET'], requestBody: 'buffered',
    async fetch(request) {
      const id = new URL(request.url).searchParams.get('session')
      let checkout = null
      let status = 200
      if (id && /^[a-zA-Z0-9_-]{1,256}$/.test(id)) {
        try {
          checkout = await inspectCheckout(ctx, id, request.signal)
        } catch {
          // Don't invalidate a previously identified jj workspace on a failed
          // probe. The client can still show Forge when nothing is known yet.
          status = 503
        }
      }
      return Response.json(checkout, { status, headers: { 'cache-control': 'no-store' } })
    },
  })
}
