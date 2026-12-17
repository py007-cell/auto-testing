/** Conversation-driven verification documents. Pure helpers used by the workflow layer. */
import { createHash } from 'node:crypto'

function asText(value) {
  if (typeof value === 'string') return value
  if (Array.isArray(value)) return value.map(asText).filter(Boolean).join('\n')
  if (value && typeof value === 'object') {
    if (typeof value.text === 'string') return value.text
    if (typeof value.content === 'string') return value.content
    if (Array.isArray(value.content)) return asText(value.content)
    if (value.message) return asText(value.message)
  }
  return ''
}

/** Extract readable user and assistant messages from durable session events. */
export function extractConversation(events = []) {
  const users = []
  const assistants = []
  for (const event of events) {
    const type = String(event?.type ?? '')
    const seq = Number(event?.seq ?? 0)
    if (type === 'user/message') {
      const text = asText(event.data?.content ?? event.data?.message ?? event.data).trim()
      if (text) users.push({ seq, text })
    } else if (/assistant(?:\/|\.)(?:message|final)|assistant-message|assistant\/message$/.test(type) || type === 'assistant/message') {
      const text = asText(event.data?.content ?? event.data?.message ?? event.data).trim()
      if (text) assistants.push({ seq, text })
    }
  }
  return { users, assistants }
}

/** Find messages after the previous workflow's last processed sequence. */
export function conversationSegment(events, afterSeq = 0) {
  const all = extractConversation(events)
  return {
    users: all.users.filter(item => item.seq > afterSeq),
    assistants: all.assistants.filter(item => item.seq > afterSeq),
  }
}

export function acceptanceRequested(users) {
  const text = String(users.at(-1)?.text ?? '').trim()
  return /(?:完成|做完|验收|开始验收|测试一下|验证一下|跑(?:一下)?测试)/.test(text)
}

export function slugForFeature(title) {
  const slug = String(title || '').trim().toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-+|-+$/g, '').slice(0, 48)
  const digest = createHash('sha1').update(String(title || '')).digest('hex').slice(0, 8)
  return `${slug || 'feature'}-${digest}`
}

export function workflowIdFor(sessionId, seq) {
  const digest = createHash('sha1').update(`${sessionId}:${seq}`).digest('hex').slice(0, 10)
  return `wf-${digest}`
}

/** Decide the minimum meaningful verification set for a change. */
export function planMinimumVerification(changes = [], { requested = [], hasBrowserUi = false } = {}) {
  const paths = changes.map(change => typeof change === 'string' ? change : change?.path ?? '')
  const text = paths.join('\n').toLowerCase()
  const suites = ['unit', 'regression']
  const ui = hasBrowserUi || /(?:^|\/)(?:components?|pages?|views?|routes?|ui|frontend|web|console|templates?|static|browser|e2e|browser-e2e|browser_e2e)(?:\/|\.|$)/.test(text) || /\.(?:tsx|jsx|vue|svelte|css|html)$/.test(text)
  const crossBoundary = /(?:^|\/)(?:api|routes?|routers?|handlers?|services?|controllers?|db|database|models?|migrations?|schemas?|integrations?|channels?)(?:\/|\.|$)/.test(text)
  if (ui || crossBoundary) suites.push('integration')
  if (ui) suites.push('browser_e2e')
  else if (/(?:^|\/)(?:api|routes?|routers?|handlers?|cli|commands?)(?:\/|\.|$)/.test(text)) suites.push('api_e2e')
  if (/(?:perf|benchmark|latency|throughput|hot[-_]?path)/i.test(text) || requested.includes('benchmark')) suites.push('benchmark')
  for (const suite of requested) if (!suites.includes(suite)) suites.push(suite)
  const reasons = {
    unit: 'Changed production code needs direct unit coverage for its new and modified behaviour.',
    integration: crossBoundary ? 'Cross-module/API/service boundary touched; verify the key path with integration coverage.' : 'User-facing surface touched; verify the connected path through an integration boundary.',
    browser_e2e: 'User-facing UI change; verify the primary user journey with a real browser scenario.',
    api_e2e: 'Public API/CLI route touched; verify the end-to-end request path.',
    regression: 'Run deterministic regression for behaviour affected by this change.',
    benchmark: 'Performance-sensitive request or path; compare against a declared budget.',
  }
  return suites.map(type => ({ type, reason: reasons[type] }))
}

export function requirementDocument({ title, users = [], projectName = '', createdAt = '' }) {
  const lines = [`# 需求文档：${title}`, '', `- 项目：${projectName}`, `- 需求来源：DSH 对话（${createdAt}）`, '', '## 用户原始要求', '']
  if (!users.length) lines.push('_本次对话没有可读取的用户消息。_', '')
  for (const item of users) lines.push(`### 对话消息 #${item.seq}`, '', item.text, '')
  lines.push('## 验收范围', '', '- 本次需求以用户上述原话为目标；功能文档仅记录已实现行为。', '')
  return `${lines.join('\n')}\n`
}

export function developmentReport({ title, changes = [], assistants = [], createdAt = '' }) {
  const lines = [`# 开发报告：${title}`, '', `- 生成时间：${createdAt}`, '', '## 代码变更', '']
  if (!changes.length) lines.push('_未检测到代码变更。_', '')
  for (const change of changes) lines.push(`- \`${change.path ?? change}\` — ${change.status ?? 'modified'}`)
  lines.push('', '## 实现摘要（来自 DSH 对话）', '')
  const notes = assistants.slice(-3).map(item => item.text.trim()).filter(Boolean)
  if (!notes.length) lines.push('_当前会话没有提取到可用的助手总结，开发报告仅记录代码变更证据。_', '')
  for (const note of notes) lines.push(note.slice(0, 8000), '')
  return `${lines.join('\n')}\n`
}

export function featureDocument({ title, featureId = '', createdAt = '' }) {
  return [
    `# 功能文档：${title}`, '', `- 功能 ID：${featureId}`, `- 首次记录：${createdAt}`,
    '', '## 当前已实现行为', '', '待后续验证报告补全或由用户确认。', '', '## 变更历史', '',
  ].join('\n')
}

export function appendFeatureHistory(existing, workflowId, summary, createdAt = '') {
  const entry = `- ${createdAt} · ChangeSet ${workflowId}：${summary}`
  return existing.includes(entry) ? existing : `${existing.trimEnd()}\n${entry}\n`
}

export function testPlanDocument({ title, plan = [], changes = [] }) {
  const lines = [`# 最小验证计划：${title}`, '', '| 套件 | 是否执行 | 原因 |', '|---|---|---|']
  for (const item of plan) lines.push(`| ${item.type} | 是 | ${item.reason} |`)
  lines.push('', '## 触发变更', '')
  for (const change of changes) lines.push(`- \`${change.path ?? change}\` (${change.status ?? 'modified'})`)
  lines.push('')
  return `${lines.join('\n')}\n`
}

export function testReportDocument({ title, suites = [], createdAt = '' }) {
  const lines = [`# 测试报告：${title}`, '', `- 生成时间：${createdAt}`, '', '## 验证矩阵', '', '| 套件 | 状态 | 摘要 |', '|---|---|---|']
  for (const suite of suites) lines.push(`| ${suite.type} | ${suite.status ?? 'planned'} | ${String(suite.summary ?? '').replace(/\n/g, ' ')} |`)
  lines.push('', '## 详细结果', '')
  for (const suite of suites) {
    lines.push(`### ${suite.type}`, '', `- 状态：${suite.status ?? 'planned'}`, `- 摘要：${suite.summary ?? ''}`)
    if (suite.runId) lines.push(`- 运行：${suite.runId}`)
    if (suite.reportPath) lines.push(`- 详细证据：${suite.reportPath}`)
    for (const scenario of suite.scenarios ?? []) lines.push(`- 场景：${scenario}`)
    lines.push('')
  }
  return `${lines.join('\n')}\n`
}

export function buildDocumentTree(workflows = []) {
  const tree = []
  for (const wf of workflows) {
    tree.push({
      id: wf.id, title: wf.title, status: wf.status, featureId: wf.featureId,
      createdAt: wf.createdAt, sessionId: wf.sessionId, turnSeq: wf.turnSeq,
      documents: wf.documents ?? [], suites: wf.suites ?? [], changes: wf.changes ?? [],
    })
  }
  return tree
}
