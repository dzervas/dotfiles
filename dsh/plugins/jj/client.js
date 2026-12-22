window.__ModuleLoader__.load({
  id: '@local/dsh-jj',
  factory(require) {
    const { createElement: h, useEffect, useState, useSyncExternalStore } = require('react')
    const slot = 'conversation.session.panel.environment.row'
    const row = 'forge.checkout'
    const hero = 'conversation.hero.options'
    const worktree = 'forge-panel.worktree'
    const ns = 'localJjCheckout'
    const fallbackSelect = snapshot => snapshot

    function bindObservable(observable) {
      return (select = fallbackSelect) => select(useSyncExternalStore(
        fn => observable.subscribe(fn), () => observable.getSnapshot(),
      ))
    }

    function useCheckout(sessionId, cwd) {
      const [state, setState] = useState(null)
      useEffect(() => {
        const controller = new AbortController()
        let pending = false
        async function refresh() {
          if (pending || controller.signal.aborted || document.visibilityState === 'hidden') return
          pending = true
          try {
            const response = await fetch(`/api/local-dsh-jj/checkout?session=${encodeURIComponent(sessionId)}`, {
              signal: AbortSignal.any([controller.signal, AbortSignal.timeout(4000)]),
              credentials: 'same-origin', cache: 'no-store',
            })
            if (!response.ok) throw new Error('Checkout unavailable')
            const checkout = await response.json()
            if (checkout !== null && !checkout.counts) throw new Error('Checkout protocol mismatch')
            if (!controller.signal.aborted) setState({ sessionId, cwd, checkout })
          } catch {
            if (!controller.signal.aborted) setState(previous =>
              previous?.sessionId === sessionId && previous.cwd === cwd ? previous : { sessionId, cwd, checkout: null })
          } finally {
            pending = false
          }
        }
        // Poll while visible to pick up external jj commands as well as agent edits.
        const interval = window.setInterval(refresh, 10000)
        document.addEventListener('visibilitychange', refresh)
        void refresh()
        return () => {
          controller.abort()
          window.clearInterval(interval)
          document.removeEventListener('visibilitychange', refresh)
        }
      }, [sessionId, cwd])
      return state?.sessionId === sessionId && state.cwd === cwd ? state.checkout : undefined
    }

    function useDirectory({ sessionId, useProjection, useSessions, useWorkspaces }) {
      const cwd = useProjection('workingDirectory')
      const createdIn = useSessions(snapshot => snapshot.byId[sessionId]?.cwd)
      const workspacePath = useWorkspaces(snapshot => snapshot.items.find(item => item.sessionIds.includes(sessionId))?.path)
      return cwd ?? createdIn ?? workspacePath
    }

    function Karate() {
      // Pictogrammers MDI Karate (Nerd Fonts U+F082C), Apache-2.0; see NOTICE.md.
      return h('svg', { viewBox: '0 0 24 24', width: 16, height: 16, fill: 'currentColor', 'aria-hidden': true },
        h('path', { d: 'M19.8 2L11.6 8.7L10.39 7.66L14 5.58L9.41 1L8 2.41L10.74 5.15L5 8.46L3.81 12.75L6.27 17L8 16L5.97 12.5L6.32 11.18L9.5 13L10 22H12L12.5 12L21 3.4L19.8 2M5 3C6.11 3 7 3.9 7 5S6.11 7 5 7 3 6.11 3 5 3.9 3 5 3Z' }))
    }

    function format(checkout) {
      const { change, bookmark, counts, undescribed, conflicted, hidden, immutable } = checkout
      const flags = [undescribed ? '◌' : '', immutable ? '◆' : ''].join('')
      const tally = [['A', '+'], ['C', '='], ['D', '✘'], ['M', '!'], ['R', '↻']]
        .flatMap(([key, symbol]) => counts[key] ? [`${symbol}${counts[key]}`] : []).join(' ')
      return { name: bookmark || change, marks: [conflicted ? '⇄' : '', hidden ? '∅' : '', flags + tally].filter(Boolean).join(' ') }
    }

    function apply(ctx) {
      ctx.effect(() => ctx.locale.register(ns, {
        en: { actions: 'Project folder actions', status: 'Jujutsu: {text}', loading: 'Checking checkout…' },
        zh: { actions: '项目文件夹操作', status: 'Jujutsu：{text}', loading: '正在检查工作区…' },
      }))

      function EnvironmentStatus({ text, title, path, sessionId, useContextMenu, renderFactorySlot, t }) {
        const { getTriggerProps } = useContextMenu()
        const target = path ? { kind: 'directory', value: { sessionId, path } } : null
        return h('div', { ...(target && getTriggerProps(target)), 'data-session-panel-row': '', title },
          h('span', { 'data-row-part': 'body' },
            h('span', { 'data-row-part': 'icon' }, h(Karate)),
            h('span', { 'data-row-part': 'content', tabIndex: 0, 'aria-label': title }, text)),
          target && h('span', { 'data-row-part': 'menu' },
            renderFactorySlot('contextMenu.button', { target, label: t('actions') })))
      }

      // List slots have no per-session selector. Delegate to the registered
      // Forge component and its own inject face on Git or on probe failure.
      // This adapter is why the bundle pins the exact DSH version.
      function ForgeFallback({ original, props }) {
        const { hooks = {}, ...face } = original.inject?.(props.sessionId) ?? {}
        const bound = Object.fromEntries(Object.entries(hooks).map(([name, observable]) =>
          [`use${name[0].toUpperCase()}${name.slice(1)}`, bindObservable(observable)]))
        return h(original.component, { ...props, ...face, ...bound, t: ctx.locale.bind(original.locale) })
      }

      function register(name, id, order, compact) {
        const entries = () => ctx.slots.entries(name)
        const subscribe = fn => ctx.slots.subscribe(name, fn)
        function JujutsuStatus(props) {
          const path = useDirectory(props)
          const checkout = useCheckout(props.sessionId, path)
          const original = useSyncExternalStore(subscribe, entries).find(entry =>
            entry.options.id === id && entry.locale === 'forgePanel')
          if (checkout === undefined) return h('span', { role: 'status' }, props.t('loading'))
          if (!checkout) return original ? h(ForgeFallback, { original, props }) : null
          const { name: bookmark, marks } = format(checkout)
          const text = marks ? `${bookmark} ${marks}` : bookmark
          const title = props.t('status', { text })
          if (!compact) return h(EnvironmentStatus, { ...props, path, text, title })
          return h('span', { title, tabIndex: 0, 'aria-label': title, style: {
            display: 'inline-flex', alignItems: 'center', gap: '4px', minWidth: 0, maxWidth: 'min(16rem, 36vw)',
          } }, h('span', { style: { display: 'inline-flex', flexShrink: 0 } }, h(Karate)),
          h('span', { style: { overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' } }, text))
        }
        ctx.slots.inject(name, () => ctx.slots.register({ name, id, order, priority: -10, locale: ns }, JujutsuStatus))
      }

      register(slot, row, 20, false)
      register(hero, worktree, 0, true)
    }

    return { inject: ['slots', 'locale'], apply }
  },
})
