/* Auto testing sidebar panel. Plain React without JSX; no Harness Client package imports. */
window.__ModuleLoader__.load({
  id: 'auto-testing',
  factory(require) {
    const React = require('react')
    const h = React.createElement
    const { useCallback, useEffect, useRef, useState } = React
    const NS = 'autoTesting'
    const PANEL_ID = 'auto-testing'

    const zh = {
      panel: 'Auto testing',
      title: 'Auto testing',
      subtitle: '为侧边栏中的项目运行单元测试。生成会在新对话里编写并运行单元测试、记录代码流程；PR 检查会在每个新 PR 提交上运行单元测试命令。',
      loading: '加载中…',
      loadFailed: '无法加载 Auto testing 状态。',
      apiOffline: '无法连接 Auto testing。请刷新页面或确认插件已启用。',
      'settings.title': '项目与 PR 检查',
      'settings.description': '指定要开发的 GitHub 仓库和本地目录。',
      'repo.label': 'GitHub 仓库',
      'repo.placeholder': 'https://github.com/owner/name',
      'repo.hint': '仓库根链接；也可以填写 owner/name。',
      'directory.label': '本地目录',
      'directory.placeholder': 'C:\\path\\to\\project',
      'directory.hint': '本地仓库的绝对路径。生成模式直接在该工作树中运行；PR 检查使用 PR 提交的独立工作树。',
      'directory.choose': '选择文件夹',
      'testCommand.label': '单元测试命令（可选）',
      'testCommand.placeholder': '留空时从 package.json、pytest、Go 或 Cargo 自动识别',
      'testCommand.hint': 'PR 检查和直接验证使用此命令。留空则自动识别项目的测试命令。',
      'prWatch.label': '每个新 PR 提交都运行测试',
      'prWatch.description': '轮询打开的 PR，并在独立工作树中运行单元测试命令。开启时已打开的 PR 只记录为基线；之后的新 PR 和新推送会运行。',
      'prWatch.note': '目前 PR 检查只运行单元测试套件。',
      save: '保存设置',
      saving: '保存中…',
      'save.dirty': '有未保存的修改',
      'save.saved': '设置已保存。',
      'save.failed': '无法保存设置。',
      'save.dirtyRun': '请先保存设置，再运行测试。',
      'save.checkingPrs': '正在保存并检查现有 PR…',
      'watcher.title': 'PR 检查',
      'watcher.last': '上次检查 {time}',
      'watcher.never': '尚未检查',
      'watcher.open': '{count} 个打开的 PR',
      'watcher.checking': '正在检查 PR…',
      'watcher.ghMissing': '未找到 GitHub CLI (gh)。安装并登录 gh 后才能检查 PR。',
      'watcher.error': 'PR 检查失败：{message}',
      'watcher.check': '立即检查 PR',
      'watcher.checkingButton': '检查中…',
      'watcher.baseline': '已记录基线。之后的新 PR 和新推送会开始运行。',
      'watcher.new': '已排队 {count} 个新的 PR 检查。',
      'watcher.none': '没有新的 PR 提交。',
      'watcher.disabled': '自动 PR 监听已关闭。可以用「立即检查 PR」手动检查一次；启用并保存后会定时检查。',
      'watcher.dirty': '请先保存设置，再检查 PR。',
      'run.title': '运行单元测试',
      'run.description': '生成会在新对话中编写并运行单元测试、写入 docs/testing/unit-tests.md 并梳理代码流程。运行现有测试会直接在本地工作树执行已保存的测试命令。',
      'run.focusLabel': '生成测试的关注点（可选）',
      'run.focusPlaceholder': '例如：新增的配置校验和错误分支',
      'run.generate': '生成单元测试',
      'run.generating': '正在启动…',
      'run.verify': '运行现有单元测试',
      'run.verifying': '正在启动…',
      'run.failed': '无法启动运行。',
      'run.noProject': '请先在上方保存 GitHub 仓库和本地目录。',
      'run.dirty': '请先保存项目设置。',
      'run.active': '当前运行',
      'run.progress': '单元测试运行中',
      'run.queuedCount': '另有 {count} 个排队的运行',
      'run.chatHint': '也可以直接在对话里对助手说：「给刚新增的功能写并运行单元测试」。',
      'history.title': '最近运行',
      'history.empty': '还没有运行。生成单元测试或检查 PR 来开始。',
      'history.open': '打开对话',
      'history.opening': '正在打开…',
      'history.openFailed': '无法打开对话。',
      'history.sessionNotListed': '新对话尚未出现在会话列表中，请稍后再试。',
      'history.openFor': '打开对话：{title}',
      'mode.generate': '生成测试',
      'mode.verify': '单元测试验证',
      'trigger.chat': '对话',
      'trigger.sidebar': '侧边栏',
      'trigger.pr': 'PR #{number}',
      'status.queued': '排队中',
      'status.running': '运行中',
      'status.passed': '通过',
      'status.failed': '失败',
      'status.error': '错误',
      'status.cancelled': '已取消',
      tests: '{passed} 通过 · {failed} 失败 · {total} 总计',
      noTests: '无测试计数',
      'run.error': '错误',
      'run.unitDoc': '测试文档',
      'run.command': '命令',
      'run.details': '详情与日志',
      'run.focusLine': '关注点：{focus}',
      'run.stdout': '测试输出',
      'run.stderr': '错误输出',
      'run.reportPath': '运行报告',
      'live.active': 'Auto testing：{title}，状态：{status}。',
      'live.finished': 'Auto testing：{title} 已结束，状态：{status}。',
      'api.badResponse': 'Auto testing 返回了无法识别的响应。请刷新页面后重试。',
      'api.requestFailed': 'Auto testing 请求失败（HTTP {status}）。',
      dismiss: '关闭提示',
      stateDir: '状态目录',
      capability: '目前只实现了单元测试。组合测试、真实 API e2e、会话快照、浏览器 e2e 和性能基准尚未实现。',
    }

    const en = {
      panel: 'Auto testing',
      title: 'Auto testing',
      subtitle: 'Unit tests for the project in your sidebar. Generate writes and runs tests in a separate conversation and documents the code flow; PR checks run the unit-test command on every new PR head.',
      loading: 'Loading…',
      loadFailed: 'Could not load Auto testing state.',
      apiOffline: 'Auto testing could not be reached. Refresh the page or check that the plugin is active.',
      'settings.title': 'Project and PR watch',
      'settings.description': 'Point Auto testing at the GitHub repository and the local checkout you are developing.',
      'repo.label': 'GitHub repository',
      'repo.placeholder': 'https://github.com/owner/name',
      'repo.hint': 'Repository root link. Owner/name also works.',
      'directory.label': 'Local directory',
      'directory.placeholder': 'C:\\path\\to\\project',
      'directory.hint': 'Absolute path to the local checkout. Generate runs in this working tree; PR checks use a clean worktree of the PR head.',
      'directory.choose': 'Choose folder',
      'testCommand.label': 'Unit test command (optional)',
      'testCommand.placeholder': 'Detected from package.json, pytest, Go or Cargo when empty',
      'testCommand.hint': 'Used by PR checks and direct verification. Leave empty to detect the project\'s test command.',
      'prWatch.label': 'Test every new PR head',
      'prWatch.description': 'Polls open pull requests and runs the unit-test command in a detached worktree. Already-open PRs are recorded as a baseline when watching starts; new PRs and new pushes run.',
      'prWatch.note': 'PR checks currently run the unit-test suite only.',
      save: 'Save settings',
      saving: 'Saving…',
      'save.dirty': 'Unsaved changes',
      'save.saved': 'Settings saved.',
      'save.failed': 'Could not save the settings.',
      'save.dirtyRun': 'Save your settings before running tests.',
      'save.checkingPrs': 'Saving and checking open PRs…',
      'watcher.title': 'Pull-request watch',
      'watcher.last': 'Last checked {time}',
      'watcher.never': 'Not checked yet',
      'watcher.open': '{count} open PRs',
      'watcher.checking': 'Checking pull requests…',
      'watcher.ghMissing': 'GitHub CLI (gh) was not found. PR checks are unavailable until gh is installed and signed in.',
      'watcher.error': 'PR check failed: {message}',
      'watcher.check': 'Check PRs now',
      'watcher.checkingButton': 'Checking…',
      'watcher.baseline': 'Baseline recorded. New PRs and new pushes will run from now on.',
      'watcher.new': 'Queued {count} new PR checks.',
      'watcher.none': 'No new PR heads.',
      'watcher.disabled': 'Automatic PR watch is off. Use Check PRs now for a one-off check, or enable it and save to check automatically.',
      'watcher.dirty': 'Save settings before checking PRs.',
      'run.title': 'Run unit tests',
      'run.description': 'Generate writes unit tests, runs them, writes docs/testing/unit-tests.md and maps the code flow in a new conversation. Run existing executes the saved test command in the current local tree.',
      'run.focusLabel': 'Focus for generated tests (optional)',
      'run.focusPlaceholder': 'For example: the new config validation and its error cases',
      'run.generate': 'Generate unit tests',
      'run.generating': 'Starting…',
      'run.verify': 'Run existing unit tests',
      'run.verifying': 'Starting…',
      'run.failed': 'Could not start the run.',
      'run.noProject': 'Save a GitHub repository and local directory above to enable unit testing.',
      'run.dirty': 'Save the project settings first.',
      'run.active': 'Active run',
      'run.progress': 'Unit-test run',
      'run.queuedCount': '{count} more queued',
      'run.chatHint': 'You can also ask the assistant in chat: "write and run unit tests for the feature I just added."',
      'history.title': 'Recent runs',
      'history.empty': 'No runs yet. Generate unit tests or check a pull request to start one.',
      'history.open': 'Open conversation',
      'history.opening': 'Opening…',
      'history.openFailed': 'Could not open the conversation.',
      'history.sessionNotListed': 'The new conversation is not in the session list yet. Try again in a moment.',
      'history.openFor': 'Open conversation: {title}',
      'mode.generate': 'Generated tests',
      'mode.verify': 'Unit verification',
      'trigger.chat': 'Conversation',
      'trigger.sidebar': 'Sidebar',
      'trigger.pr': 'PR #{number}',
      'status.queued': 'Queued',
      'status.running': 'Running',
      'status.passed': 'Passed',
      'status.failed': 'Failed',
      'status.error': 'Error',
      'status.cancelled': 'Cancelled',
      tests: '{passed} passed · {failed} failed · {total} total',
      noTests: 'No test count',
      'run.error': 'Error',
      'run.unitDoc': 'Test document',
      'run.command': 'Command',
      'run.details': 'Details and logs',
      'run.focusLine': 'Focus: {focus}',
      'run.stdout': 'Test output',
      'run.stderr': 'Error output',
      'run.reportPath': 'Run report',
      'live.active': 'Auto testing: {title} is {status}.',
      'live.finished': 'Auto testing: {title} finished with status {status}.',
      'api.badResponse': 'Auto testing returned an unexpected response. Reload the page and try again.',
      'api.requestFailed': 'Auto testing request failed (HTTP {status}).',
      dismiss: 'Dismiss',
      stateDir: 'State directory',
      capability: 'Unit tests are implemented now. Combination, API e2e, session snapshot, browser e2e and performance suites are not implemented yet.',
    }

    const CSS = `
.at-page { box-sizing: border-box; height: 100%; overflow: auto; padding: 28px clamp(16px, 4vw, 48px) 48px; color: var(--dsw-alias-label-primary); background: var(--dsw-alias-bg-base); }
.at-column { max-width: 940px; margin: 0 auto; display: flex; flex-direction: column; gap: 16px; }
.at-header { display: flex; align-items: flex-start; gap: 12px; }
.at-mark { display: flex; align-items: center; justify-content: center; width: 40px; height: 40px; border-radius: 12px; flex: none; color: var(--dsw-alias-brand-primary); background: color-mix(in srgb, var(--dsw-alias-brand-primary) 12%, transparent); }
.at-header h1 { margin: 0; font-size: 20px; line-height: 28px; font-weight: 600; letter-spacing: -0.01em; }
.at-subtitle { margin: 4px 0 0; max-width: 78ch; font-size: 13px; line-height: 20px; color: var(--dsw-alias-label-secondary); }
.at-card { display: flex; flex-direction: column; gap: 14px; min-width: 0; padding: 18px; border: 0.5px solid var(--dsw-alias-border-l3); border-radius: 16px; background: var(--dsw-alias-bg-layer-1); }
.at-card h2 { margin: 0; font-size: 15px; line-height: 22px; font-weight: 600; }
.at-card p { margin: 0; font-size: 13px; line-height: 20px; color: var(--dsw-alias-label-secondary); }
.at-alert { margin: 0; padding: 9px 12px; border-radius: 10px; font-size: 13px; line-height: 20px; overflow-wrap: anywhere; color: var(--dsw-alias-state-error-primary); background: color-mix(in srgb, var(--dsw-alias-state-error-primary) 10%, transparent); }
.at-alerts { position: sticky; top: 0; z-index: 3; display: flex; flex-direction: column; gap: 8px; padding: 6px 0; background: var(--dsw-alias-bg-base); }
.at-alert-row { display: flex; align-items: flex-start; gap: 8px; }
.at-alert-row .at-alert { flex: 1; }
.at-alert-close { flex: none; display: inline-flex; align-items: center; justify-content: center; width: 28px; height: 28px; padding: 0; border: 0; border-radius: 8px; background: transparent; color: var(--dsw-alias-label-secondary); font: inherit; font-size: 16px; line-height: 20px; cursor: pointer; }
.at-alert-close:hover { background: var(--dsw-alias-interactive-bg-hover); }
.at-alert-close:focus-visible { outline: 2px solid var(--dsw-alias-brand-primary); outline-offset: 2px; }
.at-status { margin: 0; font-size: 12px; line-height: 18px; color: var(--dsw-alias-label-tertiary); overflow-wrap: anywhere; }
.at-status[data-tone='success'] { color: var(--dsw-alias-state-success-primary); }
.at-status[data-tone='error'] { color: var(--dsw-alias-state-error-primary); }
.at-form { display: flex; flex-direction: column; gap: 14px; min-width: 0; }
.at-field { display: flex; flex-direction: column; gap: 6px; min-width: 0; }
.at-field label { font-size: 13px; line-height: 20px; font-weight: 500; color: var(--dsw-alias-label-primary); }
.at-field small { font-size: 12px; line-height: 18px; color: var(--dsw-alias-label-tertiary); }
.at-input, .at-textarea { box-sizing: border-box; width: 100%; min-width: 0; border: 0.5px solid var(--dsw-alias-border-l3); border-radius: 9px; background: var(--dsw-alias-bg-base); color: var(--dsw-alias-label-primary); font: inherit; font-size: 13px; line-height: 20px; }
.at-input { height: 36px; padding: 0 10px; }
.at-textarea { min-height: 74px; padding: 8px 10px; resize: vertical; }
.at-input::placeholder, .at-textarea::placeholder { color: var(--dsw-alias-label-dimmed); }
.at-input:focus-visible, .at-textarea:focus-visible { outline: 2px solid var(--dsw-alias-brand-primary); outline-offset: 1px; }
.at-dir { display: flex; align-items: center; gap: 8px; }
.at-dir .at-input { flex: 1; }
.at-switch-row { display: flex; align-items: center; justify-content: space-between; gap: 16px; padding: 12px; border: 0.5px solid var(--dsw-alias-border-l3); border-radius: 12px; }
.at-switch-text { display: flex; flex-direction: column; gap: 3px; min-width: 0; }
.at-switch-text strong { font-size: 13px; line-height: 20px; font-weight: 500; }
.at-switch-text span { font-size: 12px; line-height: 18px; color: var(--dsw-alias-label-tertiary); }
.at-switch { box-sizing: border-box; flex: 0 0 auto; width: 36px; height: 20px; padding: 2px; border: 0; border-radius: 10px; background: var(--dsw-alias-border-l3); cursor: pointer; }
.at-switch[aria-checked='true'] { background: var(--dsw-alias-brand-primary); }
.at-switch:focus-visible { outline: 2px solid var(--dsw-alias-brand-primary); outline-offset: 2px; }
.at-switch:disabled { opacity: 0.5; cursor: not-allowed; }
.at-switch-thumb { display: block; width: 16px; height: 16px; border-radius: 50%; background: var(--dsw-alias-label-primary-foreground); transition: transform 120ms ease; }
.at-switch[aria-checked='true'] .at-switch-thumb { transform: translateX(16px); }
.at-actions { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }
.at-button { display: inline-flex; align-items: center; justify-content: center; gap: 6px; min-height: 34px; padding: 0 14px; border: 0.5px solid transparent; border-radius: 17px; background: transparent; color: var(--dsw-alias-label-primary); font: inherit; font-size: 13px; line-height: 20px; font-weight: 500; white-space: nowrap; cursor: pointer; }
.at-button:hover:not(:disabled) { background: var(--dsw-alias-interactive-bg-hover); }
.at-button:focus-visible { outline: 2px solid var(--dsw-alias-brand-primary); outline-offset: 2px; }
.at-button:disabled { opacity: 0.45; cursor: not-allowed; }
.at-primary { background: var(--dsw-alias-button-primary-fill); color: var(--dsw-alias-label-primary-foreground); }
.at-primary:hover:not(:disabled) { background: var(--dsw-alias-button-primary-hover); }
.at-outline { border-color: var(--dsw-alias-border-l3); }
.at-link { color: var(--dsw-alias-brand-primary); text-decoration: none; }
.at-link:hover { text-decoration: underline; }
.at-spinner { display: inline-block; width: 12px; height: 12px; flex: none; border: 2px solid currentColor; border-top-color: transparent; border-radius: 50%; animation: at-spin 0.8s linear infinite; }
.at-progress { height: 4px; overflow: hidden; border-radius: 999px; background: var(--dsw-alias-border-l1); }
.at-progress-bar { width: 36%; height: 100%; border-radius: inherit; background: var(--dsw-alias-brand-primary); animation: at-progress 1.4s ease-in-out infinite; }
.at-active { display: flex; flex-direction: column; gap: 8px; padding: 12px; border: 0.5px solid var(--dsw-alias-border-l3); border-radius: 12px; background: var(--dsw-alias-bg-layer-2); }
.at-active-head { display: flex; flex-wrap: wrap; align-items: center; gap: 6px 8px; min-width: 0; font-size: 12px; line-height: 18px; color: var(--dsw-alias-label-tertiary); }
.at-active-head strong { font-size: 13px; line-height: 20px; color: var(--dsw-alias-label-primary); }
.at-active-title { min-width: 0; overflow-wrap: anywhere; }
.at-runs { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; }
.at-run { display: flex; flex-direction: column; gap: 6px; min-width: 0; padding: 12px 0; border-top: 0.5px solid var(--dsw-alias-border-l2); }
.at-run:first-child { padding-top: 0; border-top: 0; }
.at-run-head { display: flex; flex-wrap: wrap; align-items: center; gap: 6px 8px; min-width: 0; }
.at-dot { width: 8px; height: 8px; flex: none; border-radius: 50%; background: var(--dsw-alias-state-idle-primary); }
.at-dot[data-status='passed'] { background: var(--dsw-alias-state-success-primary); }
.at-dot[data-status='failed'], .at-dot[data-status='error'] { background: var(--dsw-alias-state-error-primary); }
.at-dot[data-status='running'] { background: var(--dsw-alias-state-business-primary); }
.at-dot[data-status='queued'] { background: var(--dsw-alias-state-warn-primary); }
.at-run-title { min-width: 0; font-size: 13px; line-height: 20px; font-weight: 500; overflow-wrap: anywhere; }
.at-run-status { margin-left: auto; font-size: 12px; line-height: 18px; color: var(--dsw-alias-label-tertiary); }
.at-run-status[data-status='passed'] { color: var(--dsw-alias-state-success-primary); }
.at-run-status[data-status='failed'], .at-run-status[data-status='error'] { color: var(--dsw-alias-state-error-primary); }
.at-run-status[data-status='running'] { color: var(--dsw-alias-state-business-primary); }
.at-run-status[data-status='queued'] { color: var(--dsw-alias-state-warn-primary); }
.at-run-meta { display: flex; flex-wrap: wrap; align-items: center; gap: 3px 10px; font-size: 12px; line-height: 18px; color: var(--dsw-alias-label-tertiary); overflow-wrap: anywhere; }
.at-run-summary { color: var(--dsw-alias-label-secondary) !important; overflow-wrap: anywhere; }
.at-mono { font-family: var(--ds-font-family-code, ui-monospace, SFMono-Regular, Menlo, monospace); font-size: 12px; overflow-wrap: anywhere; }
.at-code { padding: 0 4px; border-radius: 4px; background: var(--dsw-alias-bg-module-platform); }
.at-footnote { margin: 0; font-size: 12px; line-height: 18px; color: var(--dsw-alias-label-tertiary); }
.at-empty { display: flex; align-items: center; gap: 8px; font-size: 13px; line-height: 20px; color: var(--dsw-alias-label-secondary); }
.at-details { display: flex; flex-direction: column; gap: 8px; padding-top: 8px; border-top: 0.5px solid var(--dsw-alias-border-l2); }
.at-details summary { width: max-content; max-width: 100%; cursor: pointer; font-size: 12px; line-height: 18px; color: var(--dsw-alias-label-secondary); }
.at-details summary:focus-visible { outline: 2px solid var(--dsw-alias-brand-primary); outline-offset: 2px; border-radius: 4px; }
.at-detail-block { display: flex; flex-direction: column; gap: 4px; min-width: 0; }
.at-details-label { margin: 0; font-size: 12px; line-height: 18px; font-weight: 500; color: var(--dsw-alias-label-tertiary); }
.at-pre { margin: 0; padding: 10px 12px; max-height: 260px; overflow: auto; border-radius: 10px; background: var(--dsw-alias-bg-module-platform); color: var(--dsw-alias-label-secondary); font-family: var(--ds-font-family-code, ui-monospace, SFMono-Regular, Menlo, monospace); font-size: 12px; line-height: 18px; white-space: pre-wrap; overflow-wrap: anywhere; }
.at-sr-only { position: absolute; width: 1px; height: 1px; padding: 0; margin: -1px; overflow: hidden; clip: rect(0, 0, 0, 0); white-space: nowrap; border: 0; }
[data-platform='darwin'] .at-page { padding-top: calc(28px + var(--dsh-frame-top-clearance, 0px)); }
@keyframes at-spin { to { transform: rotate(360deg); } }
@keyframes at-progress { 0% { transform: translateX(-120%); } 100% { transform: translateX(300%); } }
@media (max-width: 640px) {
  .at-page { padding: 20px 14px 32px; }
  .at-card { padding: 14px; border-radius: 14px; }
  .at-dir { align-items: stretch; flex-direction: column; }
  .at-dir .at-button { align-self: flex-start; }
  .at-header h1 { font-size: 18px; }
  .at-run-status { margin-left: 0; }
}
@media (prefers-reduced-motion: reduce) {
  .at-spinner, .at-progress-bar { animation: none; }
  .at-progress-bar { width: 100%; transform: none; }
  .at-switch-thumb { transition: none; }
}
@media (pointer: coarse) {
  .at-input, .at-textarea { font-size: 16px; }
}
`

    function Glyph({ size }) {
      return h('svg', {
        width: size, height: size, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor',
        strokeWidth: 1.8, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': 'true',
      },
      h('path', { d: 'M9 3.5h6' }),
      h('path', { d: 'M10 3.5v5.8l-4 8.2a1.9 1.9 0 0 0 1.7 2.7h8.6a1.9 1.9 0 0 0 1.7-2.7l-4-8.2V3.5' }),
      h('path', { d: 'M8.3 15.1h7.4' }),
      h('path', { d: 'M11.9 17.5l.9.9 2-2.1' }))
    }

    function PanelIcon({ size }) {
      return h('svg', {
        width: size, height: size, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor',
        strokeWidth: 1.8, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': 'true',
      },
      h('path', { d: 'M9 3.5h6' }),
      h('path', { d: 'M10 3.5v5.8l-4 8.2a1.9 1.9 0 0 0 1.7 2.7h8.6a1.9 1.9 0 0 0 1.7-2.7l-4-8.2V3.5' }),
      h('path', { d: 'M8.3 15.1h7.4' }),
      h('path', { d: 'M11.9 17.5l.9.9 2-2.1' }))
    }

    async function api(path, method, body) {
      const init = { method, headers: { 'x-auto-testing-request': '1' } }
      if (body !== undefined) {
        init.headers['content-type'] = 'application/json'
        init.body = JSON.stringify(body)
      }
      let response
      try {
        response = await fetch(`/auto-testing/api/${path}`, init)
      } catch {
        const error = new Error('offline')
        error.offline = true
        throw error
      }
      const text = await response.text()
      let value
      try { value = text ? JSON.parse(text) : undefined } catch { value = undefined }
      const jsonType = (response.headers.get('content-type') ?? '').includes('application/json')
      if (!response.ok) {
        if (value && typeof value.error === 'string') throw new Error(value.error)
        const error = new Error('request-failed')
        error.messageKey = 'api.requestFailed'
        error.status = response.status
        throw error
      }
      if (value === undefined || !jsonType) {
        const error = new Error('bad-response')
        error.messageKey = 'api.badResponse'
        throw error
      }
      return value
    }

    function usePoll(load, intervalMs) {
      const [snapshot, setSnapshot] = useState({ data: null, error: null, loading: true })
      const loader = useRef(load)
      loader.current = load
      const [nonce, setNonce] = useState(0)
      const refresh = useCallback(() => setNonce(value => value + 1), [])
      useEffect(() => {
        let active = true
        let timer
        const run = async () => {
          try {
            const value = await loader.current()
            if (active) setSnapshot({ data: value, error: null, loading: false })
          } catch (error) {
            if (active) setSnapshot(previous => ({ ...previous, error, loading: false }))
          }
          if (active) timer = setTimeout(run, document.hidden ? intervalMs * 6 : intervalMs)
        }
        void run()
        const onVisibility = () => {
          if (document.hidden) return
          if (timer) clearTimeout(timer)
          void run()
        }
        document.addEventListener('visibilitychange', onVisibility)
        return () => {
          active = false
          if (timer) clearTimeout(timer)
          document.removeEventListener('visibilitychange', onVisibility)
        }
      }, [intervalMs, nonce])
      return { ...snapshot, refresh }
    }

    function formFromState(data) {
      const project = data?.project
      return {
        repo: project?.repoUrl ?? '',
        directory: project?.directory ?? '',
        testCommand: project?.testCommand ?? '',
        prWatch: project?.prWatch?.enabled ?? true,
      }
    }

    function messageOf(error, t) {
      if (error && error.messageKey) return t(error.messageKey, { status: error.status ?? '' })
      if (error && error.offline) return t('apiOffline')
      if (error instanceof Error && error.message) return error.message
      return t('loadFailed')
    }

    function formatTime(value) {
      if (!value) return null
      const date = new Date(value)
      if (Number.isNaN(date.getTime())) return null
      try { return date.toLocaleString(undefined, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' }) } catch { return date.toLocaleString() }
    }

    function Spin() {
      return h('span', { className: 'at-spinner', 'aria-hidden': 'true' })
    }

    function Mounted({ ctx, t }) {
      const state = usePoll(() => api('state', 'GET'), 2500)
      const [form, setForm] = useState({ repo: '', directory: '', testCommand: '', prWatch: true })
      const initializedRef = useRef(false)
      const revisionRef = useRef(0)
      const [dirty, setDirty] = useState(false)
      const [busy, setBusy] = useState('')
      const [actionError, setActionError] = useState('')
      const [notice, setNotice] = useState('')
      const [focus, setFocus] = useState('')
      const [opening, setOpening] = useState('')

      useEffect(() => {
        if (!state.data) return
        const serverRevision = Number(state.data.projectRevision ?? 0)
        if (!initializedRef.current) {
          initializedRef.current = true
          revisionRef.current = serverRevision
          setForm(formFromState(state.data))
          return
        }
        // A chat configure call or another window may change the saved project while this panel is clean.
        if (!dirty && serverRevision > revisionRef.current) {
          revisionRef.current = serverRevision
          setForm(formFromState(state.data))
        }
      }, [state.data, dirty])

      const update = patch => {
        setForm(previous => ({ ...previous, ...patch }))
        setDirty(true)
        setNotice('')
        setActionError('')
      }

      const save = async () => {
        if (!dirty || busy) return
        setBusy('save')
        setActionError('')
        setNotice('')
        try {
          const next = await api('project', 'PUT', {
            repo: form.repo, directory: form.directory, testCommand: form.testCommand,
            prWatch: { enabled: form.prWatch, intervalSeconds: state.data?.project?.prWatch?.intervalSeconds ?? 60 },
          })
          revisionRef.current = Number(next.projectRevision ?? revisionRef.current)
          setForm(formFromState(next))
          setDirty(false)
          setNotice(t('save.saved'))
          state.refresh()
        } catch (error) {
          setActionError(messageOf(error, t))
        } finally { setBusy('') }
      }

      const pickDirectory = async () => {
        try {
          const picked = await ctx.uiWorkspace.pickDirectory()
          if (picked) update({ directory: picked })
        } catch (error) {
          setActionError(messageOf(error, t))
        }
      }

      const startRun = async action => {
        if (busy) return
        setBusy(action)
        setActionError('')
        setNotice('')
        try {
          await api('run', 'POST', { action, focus: action === 'generate' ? focus : '' })
          state.refresh()
        } catch (error) {
          setActionError(`${t('run.failed')} ${messageOf(error, t)}`)
        } finally { setBusy('') }
      }

      const checkPrs = async () => {
        if (busy) return
        setBusy('pr')
        setActionError('')
        setNotice('')
        try {
          const response = await api('pr/check', 'POST', {})
          state.refresh()
          const result = response?.result
          if (!result) return
          if (result.error) setActionError(t('watcher.error', { message: result.error }))
          else if (result.skipped) return
          else if (result.baseline) setNotice(t('watcher.baseline'))
          else if (result.newRunIds && result.newRunIds.length) setNotice(t('watcher.new', { count: result.newRunIds.length }))
          else setNotice(t('watcher.none'))
        } catch (error) {
          setActionError(messageOf(error, t))
        } finally { setBusy('') }
      }

      const openSession = async id => {
        if (!id || opening) return
        setOpening(id)
        setActionError('')
        try {
          let list = ctx.sessions.list.getSnapshot()
          if (list.phase !== 'ready' || !list.byId[id]) {
            await ctx.sessions.refresh()
            list = ctx.sessions.list.getSnapshot()
          }
          if (list.phase !== 'ready' || !list.byId[id]) throw new Error(t('history.sessionNotListed'))
          ctx.uiWorkspace.openSession(id)
        } catch (error) {
          setActionError(messageOf(error, t))
        } finally { setOpening('') }
      }

      const data = state.data
      const project = data?.project
      const runs = data?.runs ?? []
      const active = data?.activeRunId ? runs.find(run => run.id === data.activeRunId) : undefined
      const queuedCount = runs.filter(run => run.status === 'queued').length
      const ghMissing = data && !data.watcher?.ghFound
      const checkDisabled = !project || !data?.watcher?.ghFound || !!busy || dirty
      const canRun = !!project && !dirty

      const summaryFor = run => (run && run.mode !== 'verify' ? (run.summary ?? '') : '')

      const detailsFor = run => {
        if (!run) return null
        const blocks = []
        if (run.error) {
          blocks.push(h('div', { key: 'error', className: 'at-detail-block' },
            h('p', { className: 'at-details-label' }, t('run.error')),
            h('pre', { className: 'at-pre' }, run.error)))
        }
        if (run.stdoutTail) {
          blocks.push(h('div', { key: 'stdout', className: 'at-detail-block' },
            h('p', { className: 'at-details-label' }, t('run.stdout')),
            h('pre', { className: 'at-pre' }, run.stdoutTail)))
        }
        if (run.stderrTail) {
          blocks.push(h('div', { key: 'stderr', className: 'at-detail-block' },
            h('p', { className: 'at-details-label' }, t('run.stderr')),
            h('pre', { className: 'at-pre' }, run.stderrTail)))
        }
        if (run.reportPath) {
          blocks.push(h('div', { key: 'report', className: 'at-run-meta' },
            h('span', null, t('run.reportPath')),
            h('code', { className: 'at-mono at-code' }, run.reportPath)))
        }
        if (!blocks.length) return null
        return h('details', { className: 'at-details' }, h('summary', null, t('run.details')), ...blocks)
      }

      const lastFinished = runs
        .filter(run => run.finishedAt)
        .sort((a, b) => String(b.finishedAt).localeCompare(String(a.finishedAt)))[0]
      const liveText = active
        ? t('live.active', { title: active.title, status: t(`status.${active.status}`) })
        : lastFinished ? t('live.finished', { title: lastFinished.title, status: t(`status.${lastFinished.status}`) }) : ''

      const header = h('header', { className: 'at-header' },
        h('span', { className: 'at-mark' }, h(Glyph, { size: 22 })),
        h('div', null,
          h('h1', null, t('title')),
          h('p', { className: 'at-subtitle' }, t('subtitle'))))

      const settings = h('section', { className: 'at-card', 'aria-labelledby': 'at-settings-title' },
        h('h2', { id: 'at-settings-title' }, t('settings.title')),
        h('p', null, t('settings.description')),
        h('form', {
          className: 'at-form',
          onSubmit: event => { event.preventDefault(); void save() },
        },
        h('div', { className: 'at-field' },
          h('label', { htmlFor: 'at-repo' }, t('repo.label')),
          h('input', {
            id: 'at-repo', className: 'at-input', type: 'text', autoComplete: 'off', spellCheck: false,
            placeholder: t('repo.placeholder'), value: form.repo, disabled: !!busy,
            onChange: event => update({ repo: event.target.value }),
          }),
          h('small', null, t('repo.hint'))),
        h('div', { className: 'at-field' },
          h('label', { htmlFor: 'at-directory' }, t('directory.label')),
          h('div', { className: 'at-dir' },
            h('input', {
              id: 'at-directory', className: 'at-input', type: 'text', autoComplete: 'off', spellCheck: false,
              placeholder: t('directory.placeholder'), value: form.directory, disabled: !!busy,
              onChange: event => update({ directory: event.target.value }),
            }),
            h('button', { type: 'button', className: 'at-button at-outline', disabled: !!busy, onClick: () => { void pickDirectory() } },
              t('directory.choose'))),
          h('small', null, t('directory.hint'))),
        h('div', { className: 'at-field' },
          h('label', { htmlFor: 'at-test-command' }, t('testCommand.label')),
          h('input', {
            id: 'at-test-command', className: 'at-input at-mono', type: 'text', autoComplete: 'off', spellCheck: false,
            placeholder: t('testCommand.placeholder'), value: form.testCommand, disabled: !!busy,
            onChange: event => update({ testCommand: event.target.value }),
          }),
          h('small', null, t('testCommand.hint'))),
        h('div', { className: 'at-switch-row' },
          h('div', { className: 'at-switch-text' },
            h('strong', { id: 'at-pr-watch-label' }, t('prWatch.label')),
            h('span', null, t('prWatch.description'))),
          h('button', {
            type: 'button', className: 'at-switch', role: 'switch', 'aria-checked': form.prWatch,
            'aria-labelledby': 'at-pr-watch-label', disabled: !!busy,
            onClick: () => update({ prWatch: !form.prWatch }),
          }, h('span', { className: 'at-switch-thumb' }))),
        h('div', { className: 'at-actions' },
          h('button', { type: 'submit', className: 'at-button at-primary', disabled: !dirty || !!busy },
            busy === 'save' ? h(Spin) : null,
            busy === 'save' ? (form.prWatch ? t('save.checkingPrs') : t('saving')) : t('save')),
          dirty ? h('span', { className: 'at-status', role: 'status' }, t('save.dirty')) : null),
        ),
        h('div', { className: 'at-actions', style: { paddingTop: 2 } },
          h('button', {
            type: 'button', className: 'at-button at-outline', disabled: checkDisabled || !data,
            onClick: () => { void checkPrs() },
          }, busy === 'pr' ? h(Spin) : null, busy === 'pr' ? t('watcher.checkingButton') : t('watcher.check')),
          dirty ? h('span', { className: 'at-status' }, t('watcher.dirty')) : null),
        !data || !project ? null : h('div', { className: 'at-status', role: 'status', 'aria-live': 'polite', 'data-tone': ghMissing || data.watcher.lastError ? 'error' : 'normal' },
          ghMissing ? t('watcher.ghMissing')
            : !project.prWatch.enabled ? t('watcher.disabled')
            : data.watcher.lastError ? t('watcher.error', { message: data.watcher.lastError })
            : data.watcher.running ? t('watcher.checking')
            : [data.watcher.lastCheckAt ? t('watcher.last', { time: formatTime(data.watcher.lastCheckAt) ?? data.watcher.lastCheckAt }) : t('watcher.never'),
              data.watcher.lastOpenCount ? t('watcher.open', { count: data.watcher.lastOpenCount }) : null].filter(Boolean).join(' · ')),
        h('p', { className: 'at-footnote' }, t('prWatch.note')),
        h('p', { className: 'at-footnote' }, t('stateDir'), ' ', h('code', { className: 'at-mono at-code' }, data?.stateDir ?? '—')))

      const focusField = h('div', { className: 'at-field' },
        h('label', { htmlFor: 'at-focus' }, t('run.focusLabel')),
        h('textarea', {
          id: 'at-focus', className: 'at-textarea', placeholder: t('run.focusPlaceholder'), value: focus,
          disabled: !!busy || !project, onChange: event => setFocus(event.target.value),
        }))

      const runCard = h('section', { className: 'at-card', 'aria-labelledby': 'at-run-title' },
        h('h2', { id: 'at-run-title' }, t('run.title')),
        h('p', null, t('run.description')),
        focusField,
        h('div', { className: 'at-actions' },
          h('button', {
            type: 'button', className: 'at-button at-primary', disabled: !canRun || !!busy,
            onClick: () => { void startRun('generate') },
          }, busy === 'generate' ? h(Spin) : null, busy === 'generate' ? t('run.generating') : t('run.generate')),
          h('button', {
            type: 'button', className: 'at-button at-outline', disabled: !canRun || !!busy,
            onClick: () => { void startRun('verify') },
          }, busy === 'verify' ? h(Spin) : null, busy === 'verify' ? t('run.verifying') : t('run.verify'))),
        h('p', { className: 'at-footnote' }, t('run.chatHint')),
        !project ? h('p', { className: 'at-status' }, t('run.noProject'))
          : dirty ? h('p', { className: 'at-status' }, t('run.dirty')) : null,
        active ? h('div', { className: 'at-active' },
          h('div', { className: 'at-active-head' },
            h('span', { className: 'at-dot', 'data-status': active.status, 'aria-hidden': 'true' }),
            h('strong', null, t('run.active')),
            h('span', { className: 'at-active-title' }, active.title),
            h('span', { className: 'at-run-status', 'data-status': active.status }, t(`status.${active.status}`))),
          active.focus ? h('p', { className: 'at-run-summary' }, t('run.focusLine', { focus: active.focus })) : null,
          h('div', {
            className: 'at-progress', role: 'progressbar', 'aria-label': t('run.progress'), 'aria-valuetext': t(`status.${active.status}`),
          }, h('div', { className: 'at-progress-bar' })),
          queuedCount > 0 ? h('p', { className: 'at-status' }, t('run.queuedCount', { count: queuedCount })) : null,
          summaryFor(active) ? h('p', { className: 'at-run-summary' }, summaryFor(active)) : null,
          detailsFor(active),
          active.sessionId ? h('div', { className: 'at-actions' },
            h('button', {
              type: 'button', className: 'at-button at-outline', disabled: !!opening,
              'aria-label': t('history.openFor', { title: active.title }),
              onClick: () => { void openSession(active.sessionId) },
            }, opening === active.sessionId ? h(Spin) : null,
            opening === active.sessionId ? t('history.opening') : t('history.open'))) : null) : null)

      const trigger = run => {
        if (run.pr) {
          return run.pr.url
            ? h('a', { className: 'at-link', href: run.pr.url, target: '_blank', rel: 'noreferrer' }, t('trigger.pr', { number: run.pr.number }))
            : t('trigger.pr', { number: run.pr.number })
        }
        if (run.trigger === 'chat') return t('trigger.chat')
        return t('trigger.sidebar')
      }

      const historyItem = run => {
        const time = formatTime(run.finishedAt || run.startedAt || run.createdAt)
        return h('li', { className: 'at-run', key: run.id },
          h('div', { className: 'at-run-head' },
            h('span', { className: 'at-dot', 'data-status': run.status, 'aria-hidden': 'true' }),
            h('span', { className: 'at-run-title' }, run.title),
            h('span', { className: 'at-run-status', 'data-status': run.status }, t(`status.${run.status}`))),
          h('div', { className: 'at-run-meta' },
            h('span', null, t(`mode.${run.mode}`)),
            h('span', null, trigger(run)),
            time ? h('span', null, time) : null,
            run.tests ? h('span', null, t('tests', run.tests)) : null,
            run.trigger === 'pr' && run.pr ? h('span', { className: 'at-mono' }, run.pr.headSha.slice(0, 10)) : null),
          run.focus ? h('p', { className: 'at-run-summary' }, t('run.focusLine', { focus: run.focus })) : null,
          summaryFor(run) ? h('p', { className: 'at-run-summary' }, summaryFor(run)) : null,
          run.command ? h('div', { className: 'at-run-meta' },
            h('span', null, t('run.command')),
            h('code', { className: 'at-mono at-code' }, run.command)) : null,
          run.unitDoc ? h('div', { className: 'at-run-meta' },
            h('span', null, t('run.unitDoc')),
            h('code', { className: 'at-mono at-code' }, run.unitDoc)) : null,
          detailsFor(run),
          run.sessionId ? h('div', { className: 'at-actions' },
            h('button', {
              type: 'button', className: 'at-button at-ghost at-outline', disabled: !!opening,
              'aria-label': t('history.openFor', { title: run.title }),
              onClick: () => { void openSession(run.sessionId) },
            }, opening === run.sessionId ? h(Spin) : null,
            opening === run.sessionId ? t('history.opening') : t('history.open'))) : null)
      }

      const history = h('section', { className: 'at-card', 'aria-labelledby': 'at-history-title' },
        h('h2', { id: 'at-history-title' }, t('history.title')),
        runs.length === 0 ? h('p', { className: 'at-empty' }, t('history.empty'))
          : h('ul', { className: 'at-runs' }, runs.map(historyItem)))

      const loading = !data && !state.error
        ? h('section', { className: 'at-card' },
          h('p', { className: 'at-empty' }, h(Spin), t('loading')))
        : null

      const alerts = state.error || actionError || notice
        ? h('div', { className: 'at-alerts' },
          state.error ? h('p', { className: 'at-alert', role: 'alert' }, messageOf(state.error, t)) : null,
          actionError ? h('div', { className: 'at-alert-row' },
            h('p', { className: 'at-alert', role: 'alert' }, actionError),
            h('button', {
              type: 'button', className: 'at-alert-close', 'aria-label': t('dismiss'), title: t('dismiss'),
              onClick: () => setActionError(''),
            }, '×')) : null,
          notice ? h('p', { className: 'at-status', role: 'status', 'data-tone': 'success' }, notice) : null)
        : null

      return h('div', { className: 'at-page' },
        h('style', null, CSS),
        h('p', { className: 'at-sr-only', role: 'status', 'aria-live': 'polite' }, liveText),
        h('div', { className: 'at-column' },
          header,
          alerts,
          loading,
          data ? settings : null,
          data ? runCard : null,
          data ? history : null,
          h('p', { className: 'at-footnote' }, t('capability'))))
    }

    function apply(ctx) {
      ctx.effect(() => ctx.locale.register(NS, { zh, en }), 'auto-testing: dictionaries')
      const t = ctx.locale.bind(NS)
      ctx.slots.inject('main', () => ctx.slots.register({
        name: 'main', key: PANEL_ID, locale: NS, inject: () => ({}),
      }, props => h(Mounted, { ctx, t: props.t })))
      ctx.slots.inject('sidebar.panellist', () => ctx.slots.register({
        name: 'sidebar.panellist', id: PANEL_ID, order: 11, label: () => t('panel'), locale: NS,
      }, PanelIcon))
    }

    return { inject: ['slots', 'locale', 'sessions', 'uiWorkspace'], apply }
  },
})
