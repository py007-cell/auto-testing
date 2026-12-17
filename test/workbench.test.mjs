import test from 'node:test'
import assert from 'node:assert/strict'
import {
  acceptanceRequested, appendFeatureHistory, buildDocumentTree, conversationSegment, featureDocument,
  planMinimumVerification, requirementDocument, developmentReport, testReportDocument, testPlanDocument,
} from '../src/workbench.js'

const events = [
  { seq: 1, type: 'user/message', data: { content: [{ type: 'text', text: '给设置页增加导出按钮，支持导出 JSON。' }] } },
  { seq: 2, type: 'assistant/message', data: { content: [{ type: 'text', text: '已完成导出按钮和下载逻辑。' }] } },
  { seq: 3, type: 'user/message', data: { content: [{ type: 'text', text: '完成了，开始验收' }] } },
]
test('workbench extracts conversation segment and acceptance intent', () => {
  const segment = conversationSegment(events, 0)
  assert.equal(segment.users.length, 2)
  assert.equal(segment.assistants.length, 1)
  assert.equal(acceptanceRequested(segment.users), true)
  assert.equal(conversationSegment(events, 2).users.length, 1)
})
test('workbench plans risk-based minimum verification suites', () => {
  const ui = planMinimumVerification([{ path: 'src/settings/ExportButton.tsx', status: 'modified' }])
  assert.deepEqual(ui.map(item => item.type), ['unit', 'regression', 'integration', 'browser_e2e'])
  const api = planMinimumVerification([{ path: 'src/api/export_router.py', status: 'added' }])
  assert.deepEqual(api.map(item => item.type), ['unit', 'regression', 'integration', 'api_e2e'])
  const tuned = planMinimumVerification([{ path: 'src/cache.py', status: 'modified' }], { requested: ['benchmark'] })
  assert.ok(tuned.some(item => item.type === 'benchmark'))
})
test('workbench renders linked requirement, development and test documents', () => {
  const users = conversationSegment(events).users
  const req = requirementDocument({ title: '设置导出', users, projectName: 'demo', createdAt: 'now' })
  assert.match(req, /给设置页增加导出按钮/)
  assert.match(req, /用户原始要求/)
  const dev = developmentReport({
    title: '设置导出', changes: [{ path: 'src/settings/ExportButton.tsx', status: 'modified' }],
    assistants: conversationSegment(events).assistants, createdAt: 'now',
  })
  assert.match(dev, /ExportButton\.tsx/)
  assert.match(dev, /已完成导出按钮/)
  const plan = planMinimumVerification([{ path: 'src/settings/ExportButton.tsx', status: 'modified' }])
  const planDoc = testPlanDocument({ title: '设置导出', plan, changes: [{ path: 'src/settings/ExportButton.tsx', status: 'modified' }] })
  assert.match(planDoc, /browser_e2e/)
  const report = testReportDocument({ title: '设置导出', suites: [{ type: 'browser_e2e', status: 'passed', summary: '导出按钮可下载 JSON 文件', scenarios: ['打开设置页并点击导出，检查下载 JSON 内容'] }], createdAt: 'now' })
  assert.match(report, /打开设置页并点击导出/)
  const existing = appendFeatureHistory(featureDocument({ title: '设置导出', featureId: 'f1', createdAt: 'now' }), 'wf-1', '验证通过', 'now')
  assert.equal(appendFeatureHistory(existing, 'wf-1', '验证通过', 'now'), existing)
  assert.equal(buildDocumentTree([{ id: 'wf-1', title: '设置导出', status: 'passed' }])[0].id, 'wf-1')
})
