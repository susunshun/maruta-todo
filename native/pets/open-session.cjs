const path = require('node:path')
const { setTimeout: delay } = require('node:timers/promises')
const [contents, id, paneKey, workspaceId] = process.argv.slice(2)
const { RuntimeClient } = require(path.join(contents, 'Resources/app.asar.unpacked/out/cli/runtime/client.js'))

async function openSession() {
    const client = new RuntimeClient(undefined, 6000, null, null)
    async function request(method, params) {
        const reply = await client.call(method, params)
        if (!reply.ok) throw new Error(reply.error?.message || method)
        return reply.result
    }
    const shown = await request('agent.show', { id: 'orca_session_id:' + id })
    const place = shown.places.find(p => p.orcaSessionId === id && p.worktreeId === workspaceId && p.paneKey === paneKey)
    if (!place) throw new Error('Session moved')
    const worktree = workspaceId.startsWith('folder:') ? workspaceId : 'id:' + workspaceId
    const navigation = { worktree, navigation: 'host', notifyClients: true }

    // A tab can be active inside a background workspace. Bring the host to the
    // workspace first, then resolve the tab in the newly published layout.
    const folder = workspaceId.startsWith('folder:')
    if (!folder) await request('worktree.activate', navigation)
    async function onScreen() {
        const snapshot = await request('worktree.ps', { limit: 10000 })
        return snapshot.worktrees.some(t => t.worktreeId === workspaceId && t.isActive)
    }
    for (let attempt = 0; attempt < 20; attempt++) {
        if (!folder && !await onScreen()) { await delay(100); continue }
        const layout = await request('session.tabs.list', { worktree })
        const tab = layout.tabs.find(t => place.kind === 'chat'
            ? t.type === 'agent-session' && t.sessionId === id
            : t.type === 'terminal' && t.parentTabId + ':' + t.leafId === paneKey)
        if (tab) {
            await request('session.tabs.activate', {
                ...navigation, tabId: tab.id, ...(tab.type === 'terminal' ? { leafId: tab.leafId } : {})
            })
            await delay(100)
            const active = await request('session.tabs.list', { worktree })
            const selected = tab.type === 'terminal' ? active.tabs.some(t => t.id === tab.id && t.leafId === tab.leafId && t.isActive) : active.activeTabId === tab.id
            if (selected && await onScreen()) return
        }
        await delay(100)
    }
    throw new Error('Target tab unavailable')
}
openSession().catch(error => { console.error(error.message); process.exitCode = 1 })
