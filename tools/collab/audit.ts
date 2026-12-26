export type AuditTool = 'er' | 'translater' | 'noer' | 'ra' | string
export type AuditTranslate = (en: string, it: string, zh: string) => string

export interface AuditEntry {
  id: string
  at: number
  peerId: string
  peerName: string
  tool: AuditTool
  action: string
  objectSummary: string
}

export interface PeerContribution {
  peerId: string
  peerName: string
  totalChanges: number
  byTool: Record<string, number>
  firstAt: number
  lastAt: number
  recentActions: string[]
}

export interface RegionOwnership {
  tool: AuditTool
  targetId: string
  ownerPeerId: string
  ownerName: string
  claimedAt: number
  expiresAt: number
}

export interface HostImportProposal {
  id?: string
  proposerPeerId: string
  proposerName: string
  tool: AuditTool
  label: string
  objectCount?: number
  summary?: string
  isHost?: boolean
}

export interface HostImportDecision {
  approved: boolean
  reason?: string
  decidedAt: number
}

export interface CollabAuditJson {
  format: 'nkdb/collab-audit-1'
  generatedAt: string
  totalChanges: number
  peers: PeerContribution[]
  regions: RegionOwnership[]
  entries: AuditEntry[]
}

const defaultT: AuditTranslate = (en) => en

function regionKey(tool: AuditTool, targetId: string): string {
  return `${tool}::${targetId}`
}

/**
 * Host import-approval gate helper.
 * A guest whole-model import can NEVER silently overwrite a live room without
 * an explicit host approval callback returning `true`.
 */
export async function requestHostImportApproval(
  proposal: HostImportProposal,
  approveFn?: ((proposal: HostImportProposal) => boolean | Promise<boolean>) | null,
  now: () => number = () => Date.now()
): Promise<HostImportDecision> {
  const decidedAt = now()
  if (proposal.isHost) {
    if (!approveFn) return {approved: true, reason: 'host-initiated', decidedAt}
    try {
      const ok = await approveFn(proposal)
      return {approved: ok === true, reason: ok === true ? 'approved' : 'host-cancelled', decidedAt}
    } catch {
      return {approved: false, reason: 'approver-error', decidedAt}
    }
  }
  if (typeof approveFn !== 'function') {
    return {approved: false, reason: 'Host approval required for guest import', decidedAt}
  }
  try {
    const ok = await approveFn(proposal)
    return {
      approved: ok === true,
      reason: ok === true ? 'host-approved' : 'Host rejected guest import',
      decidedAt
    }
  } catch {
    return {approved: false, reason: 'Host approval failed', decidedAt}
  }
}

export class CollabAuditLedger {
  private readonly maxEntries: number
  private readonly defaultTtlMs: number
  private readonly now: () => number
  private seq = 0
  private log: AuditEntry[] = []
  private regions = new Map<string, RegionOwnership>()
  private peerStats = new Map<string, PeerContribution>()

  constructor(opts: {maxEntries?: number, regionTtlMs?: number, now?: () => number} = {}) {
    this.maxEntries = Math.max(10, opts.maxEntries ?? 500)
    this.defaultTtlMs = Math.max(1000, opts.regionTtlMs ?? 30000)
    this.now = opts.now ?? (() => Date.now())
  }

  recordChange(
    peerId: string,
    peerName: string,
    tool: AuditTool,
    action: string,
    objectSummary: string
  ): AuditEntry {
    const at = this.now()
    const cleanPeer = String(peerId || 'unknown').slice(0, 64)
    const cleanName = String(peerName || cleanPeer.slice(0, 8)).slice(0, 64)
    const cleanTool = String(tool || 'er').slice(0, 32)
    const cleanAction = String(action || 'edit').slice(0, 32)
    const cleanObj = String(objectSummary || '').slice(0, 160)

    const entry: AuditEntry = {
      id: `aud_${++this.seq}`,
      at,
      peerId: cleanPeer,
      peerName: cleanName,
      tool: cleanTool,
      action: cleanAction,
      objectSummary: cleanObj
    }
    this.log.push(entry)
    if (this.log.length > this.maxEntries) {
      this.log.splice(0, this.log.length - this.maxEntries)
    }

    let stats = this.peerStats.get(cleanPeer)
    if (!stats) {
      stats = {
        peerId: cleanPeer,
        peerName: cleanName,
        totalChanges: 0,
        byTool: {},
        firstAt: at,
        lastAt: at,
        recentActions: []
      }
      this.peerStats.set(cleanPeer, stats)
    }
    stats.peerName = cleanName
    stats.totalChanges++
    stats.byTool[cleanTool] = (stats.byTool[cleanTool] || 0) + 1
    stats.lastAt = at
    const label = cleanObj ? `${cleanAction}: ${cleanObj}` : cleanAction
    stats.recentActions.unshift(label)
    if (stats.recentActions.length > 10) stats.recentActions.length = 10

    return entry
  }

  private pruneExpired(): void {
    const ts = this.now()
    for (const [k, claim] of this.regions) {
      if (claim.expiresAt <= ts) this.regions.delete(k)
    }
  }

  claimRegion(
    peerId: string,
    tool: AuditTool,
    targetId: string,
    peerName?: string,
    ttlMs?: number
  ): {ok: boolean, owner: RegionOwnership} {
    this.pruneExpired()
    const key = regionKey(tool, targetId)
    const existing = this.regions.get(key)
    const ts = this.now()
    if (existing && existing.ownerPeerId !== peerId && existing.expiresAt > ts) {
      return {ok: false, owner: {...existing}}
    }
    const owner: RegionOwnership = {
      tool,
      targetId,
      ownerPeerId: peerId,
      ownerName: (peerName || this.peerStats.get(peerId)?.peerName || peerId.slice(0, 8)).slice(0, 64),
      claimedAt: existing?.ownerPeerId === peerId ? existing.claimedAt : ts,
      expiresAt: ts + Math.max(1000, ttlMs ?? this.defaultTtlMs)
    }
    this.regions.set(key, owner)
    return {ok: true, owner: {...owner}}
  }

  releaseRegion(peerId: string, tool: AuditTool, targetId: string, force = false): boolean {
    this.pruneExpired()
    const key = regionKey(tool, targetId)
    const existing = this.regions.get(key)
    if (!existing) return false
    if (!force && existing.ownerPeerId !== peerId) return false
    this.regions.delete(key)
    return true
  }

  releasePeerRegions(peerId: string): number {
    let removed = 0
    for (const [k, claim] of this.regions) {
      if (claim.ownerPeerId === peerId) {
        this.regions.delete(k)
        removed++
      }
    }
    return removed
  }

  ownerOf(tool: AuditTool, targetId: string): RegionOwnership | null {
    this.pruneExpired()
    const claim = this.regions.get(regionKey(tool, targetId))
    return claim ? {...claim} : null
  }

  listRegions(tool?: AuditTool): RegionOwnership[] {
    this.pruneExpired()
    const out: RegionOwnership[] = []
    for (const claim of this.regions.values()) {
      if (!tool || claim.tool === tool) out.push({...claim})
    }
    return out
  }

  contributions(): PeerContribution[] {
    return [...this.peerStats.values()]
      .map((s) => ({...s, byTool: {...s.byTool}, recentActions: [...s.recentActions]}))
      .sort((a, b) => b.totalChanges - a.totalChanges || b.lastAt - a.lastAt)
  }

  entries(limit?: number): AuditEntry[] {
    if (typeof limit === 'number' && limit > 0) return this.log.slice(-limit).map((e) => ({...e}))
    return this.log.map((e) => ({...e}))
  }

  async requestHostImportApproval(
    proposal: HostImportProposal,
    approveFn?: ((proposal: HostImportProposal) => boolean | Promise<boolean>) | null
  ): Promise<HostImportDecision> {
    const decision = await requestHostImportApproval(proposal, approveFn, this.now)
    this.recordChange(
      proposal.proposerPeerId,
      proposal.proposerName,
      proposal.tool,
      decision.approved ? 'import-approved' : 'import-denied',
      proposal.label + (decision.reason ? ` (${decision.reason})` : '')
    )
    return decision
  }

  exportAuditJson(): CollabAuditJson {
    const peers = this.contributions()
    const regions = this.listRegions()
    const entries = this.entries()
    const totalChanges = peers.reduce((sum, p) => sum + p.totalChanges, 0)
    return {
      format: 'nkdb/collab-audit-1',
      generatedAt: new Date(this.now()).toISOString(),
      totalChanges,
      peers,
      regions,
      entries
    }
  }

  formatAuditMarkdown(t: AuditTranslate = defaultT): string {
    const data = this.exportAuditJson()
    const lines: string[] = [
      `# ${t('Collaboration Session Audit', 'Audit sessione collaborativa', '协作会话审计报告')}`,
      '',
      `> ${t('Generated', 'Generato', '生成时间')}: ${data.generatedAt} · ${t('Peers', 'Partecipanti', '参与成员')}: ${data.peers.length} · ${t('Total changes', 'Modifiche totali', '变更总数')}: ${data.totalChanges}`
    ]

    lines.push('', `## ${t('Peer Contributions', 'Contributi per partecipante', '成员贡献统计')}`, '')
    if (!data.peers.length) {
      lines.push(t('No recorded changes yet.', 'Nessuna modifica registrata.', '暂无变更记录。'))
    } else {
      lines.push(
        `| ${t('Peer', 'Partecipante', '成员')} | ${t('Changes', 'Modifiche', '变更数')} | ${t('Tools', 'Strumenti', '涉及工具')} | ${t('Last Activity', 'Ultima attività', '最近活动')} |`,
        '| --- | ---: | --- | --- |'
      )
      for (const p of data.peers) {
        const tools = Object.entries(p.byTool)
          .map(([k, n]) => `${k}: ${n}`)
          .join(', ')
        lines.push(`| ${p.peerName} (\`${p.peerId.slice(0, 8)}\`) | ${p.totalChanges} | ${tools} | ${new Date(p.lastAt).toISOString()} |`)
      }
    }

    if (data.regions.length) {
      lines.push('', `## ${t('Active Region Locks', 'Blocchi regione attivi', '当前区域锁定')}`, '')
      for (const r of data.regions) {
        lines.push(`- \`${r.tool}\` · \`${r.targetId}\` — ${r.ownerName} (\`${r.ownerPeerId.slice(0, 8)}\`)`)
      }
    }

    const recent = data.entries.slice(-20).reverse()
    if (recent.length) {
      lines.push('', `## ${t('Recent Activity', 'Attività recenti', '近期操作记录')}`, '')
      for (const e of recent) {
        lines.push(`- \`${new Date(e.at).toISOString()}\` **${e.peerName}** [${e.tool}] ${e.action}${e.objectSummary ? ` — ${e.objectSummary}` : ''}`)
      }
    }

    return lines.join('\n')
  }
}
