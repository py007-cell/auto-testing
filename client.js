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
      subtitle: '为侧边栏中的本地项目或 GitHub 项目运行单元测试。侧边栏生成会在新对话里编写并运行测试；在对话里要求测试时会继续在当前对话执行。可选定期检查本地代码变化。',
      loading: '加载中…',
      loadFailed: '无法加载 Auto testing 状态。',
      apiOffline: '无法连接 Auto testing。请刷新页面或确认插件已启用。',
      'settings.title': '项目设置',
      'settings.description': '选择本地项目或 GitHub 项目；每个项目独立保存测试命令、本地代码检查、运行记录和测试资产。',
      'settings.newDescription': '填写本地目录即可创建项目，GitHub 仓库可以留空。',
      'repo.label': 'GitHub 仓库（可选）',
      'repo.placeholder': 'https://github.com/owner/name',
      'repo.hint': '仅 GitHub 项目需要；本地项目留空。填写后可使用 PR 检查。',
      'directory.label': '本地目录',
      'directory.placeholder': 'C:\\path\\to\\project',
      'directory.hint': '项目根目录的绝对路径。生成和验证都在该本地工作树中运行；PR 检查仅适用于 GitHub 项目。',
      'directory.choose': '选择文件夹',
      'testCommand.label': '单元测试命令（可选）',
      'testCommand.placeholder': '留空时从 package.json、pytest、Go 或 Cargo 自动识别',
      'testCommand.hint': '用于直接验证和 PR 检查；生成对话也会优先使用。留空则尝试自动识别。',
      'prWatch.label': '每个新 PR 提交都运行测试',
      'prWatch.description': '仅 GitHub 项目可用：轮询打开的 PR，并在独立工作树中运行单元测试命令。开启时已打开的 PR 只记录为基线；之后的新 PR 和新推送会运行。',
      'prWatch.note': '目前 PR 检查只运行单元测试套件。',
      'prWatch.local': '本地项目没有 PR 检查；填写 GitHub 仓库后可开启。',
      'codeWatch.label': '定期检查本地代码变化',
      'codeWatch.description': '按间隔检查本地源码文件；首次启用只建立基线，之后检测到源码新增、修改或删除时会新开对话，由测试助手判断是否需要补充测试。GitHub 仓库的 PR 变化仍由 PR 监听处理。',
      'codeWatch.intervalLabel': '检查间隔（分钟）',
      'codeWatch.intervalHint': '1 到 1440 分钟。代码变化会在下一次检查时触发。',
      'codeWatch.initializing': '等待首次基线检查…',
      'codeWatch.lastCheck': '上次检查 {time}',
      'codeWatch.lastChange': '上次发现变化 {time}',
      'codeWatch.error': '代码检查失败：{message}',
      'codeWatch.invalidInterval': '检查间隔必须是 1 到 1440 之间的整数分钟。',
      'coverage.enabledLabel': '测量覆盖率',
      'coverage.enabledDescription': '运行覆盖率命令并解析机器可读报告（Istanbul JSON、coverage.py JSON 或 LCOV）；设置阈值后作为门禁。',
      'coverage.commandLabel': '覆盖率命令（可选）',
      'coverage.commandPlaceholder': '留空时使用上面的单元测试命令',
      'coverage.commandHint': '应生成机器可读覆盖率报告；留空则使用单元测试命令。',
      'coverage.reportLabel': '覆盖率报告路径（可选）',
      'coverage.reportPlaceholder': '留空时自动查找 coverage-final.json、coverage-summary.json、coverage.json 或 lcov.info',
      'coverage.reportHint': '相对项目根目录的路径；留空时按标准位置自动查找。',
      'coverage.thresholdLabel': '行覆盖率阈值（0-100）',
      'coverage.thresholdHint': '0 只记录不门禁；非 0 时低于阈值的运行失败。',
      'coverage.invalidThreshold': '覆盖率阈值必须是 0 到 100 之间的数字。',
      'coverage.perFileLabel': '按文件应用阈值',
      'coverage.perFileDescription': '每个文件的行覆盖率都必须达到阈值，避免大文件掩盖覆盖不足的小文件。',
      'coverage.badge': '覆盖率 {percent}%',
      'coverage.details': '覆盖率',
      'coverage.line': '行覆盖率 {percent}%（{covered}/{total} 行）',
      'coverage.gatePassed': '阈值 {threshold}%（{mode}）通过',
      'coverage.gateFailed': '阈值 {threshold}%（{mode}）未通过',
      'coverage.gateOff': '未设置阈值（仅记录）',
      'coverage.modeTotal': '总计',
      'coverage.modePerFile': '按文件',
      'coverage.failedFiles': '低于阈值的文件（{count}）',
      'coverage.uncovered': '未覆盖位置（共 {count} 个）',
      'coverage.showing': '仅显示前 {shown} 个',
      'coverage.viewData': '查看覆盖率数据',
      'projects.title': '项目',
      'projects.description': '每个项目独立保存设置、运行记录、测试资产和测试日志。切换项目即可查看对应内容。',
      'projects.label': '选择项目',
      'projects.new': '新建项目…',
      'projects.local': '本地',
      'projects.github': 'GitHub',
      'projects.empty': '还没有项目。在下方填写本地目录并保存即可创建第一个项目。',
      'projects.autoSelected': '已自动选择项目「{name}」。',
      'projects.externalSelected': '对话或其他窗口已选择项目「{name}」。当前页面的未保存修改不会显示在该项目下。',
      'projects.discardSwitch': '放弃修改并切换',
      'projects.discard': '放弃修改',
      save: '保存设置',
      saving: '保存中…',
      'save.dirty': '有未保存的修改',
      'save.saved': '设置已保存。',
      'save.failed': '无法保存设置。',
      'save.dirtyRun': '请先保存设置，再运行测试。',
      'save.checkingPrs': '正在保存并检查现有 PR…',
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
      'run.description': '侧边栏生成会在新对话中编写并运行单元测试、写入 docs/testing/unit-tests.md 并梳理代码流程；在对话里让助手测试会在当前对话继续执行。运行现有测试会直接在本地工作树执行已保存的测试命令。',
      'run.focusLabel': '生成测试的关注点（可选）',
      'run.focusPlaceholder': '例如：新增的配置校验和错误分支',
      'run.generate': '生成单元测试',
      'run.generating': '正在启动…',
      'run.verify': '运行现有单元测试',
      'run.verifying': '正在启动…',
      'run.failed': '无法启动运行。',
      'run.noProject': '请先选择或新建一个项目目录。',
      'run.dirty': '请先保存项目设置。',
      'run.active': '当前运行',
      'run.progress': '单元测试运行中',
      'run.queuedCount': '另有 {count} 个排队的运行',
      'run.chatHint': '在对话里让助手测试当前项目时，测试任务会在当前对话继续执行，不新开对话；侧边栏的生成按钮会新开对话。',
      'run.viewReport': '查看报告',
      'run.viewStdout': '查看完整输出',
      'run.viewStderr': '查看完整错误',
      'history.title': '测试日志与运行记录',
      'history.description': '仅显示当前项目的运行；展开运行可查看错误、完整测试输出和报告。',
      'history.empty': '当前项目还没有运行记录。生成单元测试、运行现有单元测试、检查 PR 或检测到本地代码变化来开始。',
      'history.open': '打开对话',
      'history.opening': '正在打开…',
      'history.sessionNotListed': '对话尚未出现在会话列表中，请稍后再试。',
      'history.openFor': '打开对话：{title}',
      'mode.generate': '生成测试',
      'mode.verify': '单元测试验证',
      'trigger.chat': '对话',
      'trigger.chatInline': '当前对话',
      'trigger.change': '代码变化',
      'trigger.sidebar': '侧边栏',
      'trigger.pr': 'PR #{number}',
      'status.queued': '排队中',
      'status.running': '运行中',
      'status.passed': '通过',
      'status.failed': '失败',
      'status.error': '错误',
      'status.cancelled': '已取消',
      'status.skipped': '无需测试',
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
      'assets.title': '测试资产',
      'assets.description': '当前项目由 Auto testing 生成的测试文件、测试文档和运行报告。点击查看文件内容。',
      'assets.empty': '当前项目还没有生成测试资产。生成或验证测试后，这里会列出测试文件、测试文档和报告。',
      'assets.testFiles': '测试文件',
      'assets.testDocs': '测试文档',
      'assets.reports': '运行报告',
      'assets.coverage': '覆盖率数据',
      'assets.view': '查看',
      'assets.viewFor': '查看 {name}',
      'assets.viewerTitle': '测试资产查看',
      'assets.close': '关闭',
      'assets.loading': '加载中…',
      'assets.truncated': '文件较大，仅显示前 512 KB。',
      'assets.file': '文件',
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
      subtitle: 'Unit tests for local projects and GitHub projects in your sidebar. Sidebar Generate opens a new conversation; tests requested in a chat continue in that conversation. Optional local code-change checks can trigger a new conversation.',
      loading: 'Loading…',
      loadFailed: 'Could not load Auto testing state.',
      apiOffline: 'Auto testing could not be reached. Refresh the page or check that the plugin is active.',
      'settings.title': 'Project settings',
      'settings.description': 'Use a local project or a GitHub project; each project keeps its own test command, local code checks, runs and test assets.',
      'settings.newDescription': 'Enter a local directory to create a project. The GitHub repository can be left empty.',
      'repo.label': 'GitHub repository (optional)',
      'repo.placeholder': 'https://github.com/owner/name',
      'repo.hint': 'Needed only for GitHub projects. Leave empty for a local project. A repository enables PR checks.',
      'directory.label': 'Local directory',
      'directory.placeholder': 'C:\\path\\to\\project',
      'directory.hint': 'Absolute path to the project root. Generate and verify run in this local working tree; PR checks apply to GitHub projects only.',
      'directory.choose': 'Choose folder',
      'testCommand.label': 'Unit test command (optional)',
      'testCommand.placeholder': 'Detected from package.json, pytest, Go or Cargo when empty',
      'testCommand.hint': 'Used by direct verification and PR checks; generation prefers it too. Leave empty to detect the project\'s test command.',
      'prWatch.label': 'Test every new PR head',
      'prWatch.description': 'GitHub projects only: polls open pull requests and runs the unit-test command in a detached worktree. Already-open PRs are recorded as a baseline when watching starts; new PRs and new pushes run.',
      'prWatch.note': 'PR checks currently run the unit-test suite only.',
      'prWatch.local': 'Local projects do not have PR checks. Add a GitHub repository to enable them.',
      'codeWatch.label': 'Periodically check local code changes',
      'codeWatch.description': 'Checks local source files on an interval. The first check only records a baseline; later changes to added, modified or deleted source open a new conversation so the test assistant can decide whether tests are needed. GitHub PR changes continue through PR watch.',
      'codeWatch.intervalLabel': 'Check interval (minutes)',
      'codeWatch.intervalHint': '1 to 1440 minutes. A code change triggers on the next check.',
      'codeWatch.initializing': 'Waiting for the first baseline check…',
      'codeWatch.lastCheck': 'Last checked {time}',
      'codeWatch.lastChange': 'Last change detected {time}',
      'codeWatch.error': 'Code check failed: {message}',
      'codeWatch.invalidInterval': 'The check interval must be a whole number of minutes from 1 to 1440.',
      'coverage.enabledLabel': 'Measure coverage',
      'coverage.enabledDescription': 'Runs the coverage command and parses a machine-readable report (Istanbul JSON, coverage.py JSON or LCOV). A threshold turns it into a gate.',
      'coverage.commandLabel': 'Coverage command (optional)',
      'coverage.commandPlaceholder': 'Uses the unit test command above when empty',
      'coverage.commandHint': 'Must produce a machine-readable coverage report. Leave empty to use the unit test command.',
      'coverage.reportLabel': 'Coverage report path (optional)',
      'coverage.reportPlaceholder': 'Auto-detects coverage-final.json, coverage-summary.json, coverage.json or lcov.info when empty',
      'coverage.reportHint': 'Path relative to the project root. Empty auto-detects the usual locations.',
      'coverage.thresholdLabel': 'Line coverage threshold (0-100)',
      'coverage.thresholdHint': '0 records coverage without a gate; above 0, runs below the threshold fail.',
      'coverage.invalidThreshold': 'The coverage threshold must be a number from 0 to 100.',
      'coverage.perFileLabel': 'Apply the threshold per file',
      'coverage.perFileDescription': 'Every file must meet the line threshold, so a well-covered large file cannot hide a bare small file.',
      'coverage.badge': 'Coverage {percent}%',
      'coverage.details': 'Coverage',
      'coverage.line': 'Line coverage {percent}% ({covered}/{total} lines)',
      'coverage.gatePassed': 'Threshold {threshold}% ({mode}) passed',
      'coverage.gateFailed': 'Threshold {threshold}% ({mode}) failed',
      'coverage.gateOff': 'No threshold (record only)',
      'coverage.modeTotal': 'total',
      'coverage.modePerFile': 'per file',
      'coverage.failedFiles': 'Files below threshold ({count})',
      'coverage.uncovered': 'Uncovered locations ({count} total)',
      'coverage.showing': 'Showing the first {shown}',
      'coverage.viewData': 'View coverage data',
      'projects.title': 'Projects',
      'projects.description': 'Each project keeps its own settings, runs, test assets and test logs. Switch projects to view the matching content.',
      'projects.label': 'Project',
      'projects.new': 'New project…',
      'projects.local': 'Local',
      'projects.github': 'GitHub',
      'projects.empty': 'No projects yet. Enter a local directory below and save to create the first project.',
      'projects.autoSelected': 'Auto testing selected project "{name}".',
      'projects.externalSelected': 'Another project was selected from chat or another window: "{name}". Your unsaved edits here are not shown under that project.',
      'projects.discardSwitch': 'Discard edits and switch',
      'projects.discard': 'Discard changes',
      save: 'Save settings',
      saving: 'Saving…',
      'save.dirty': 'Unsaved changes',
      'save.saved': 'Settings saved.',
      'save.failed': 'Could not save the settings.',
      'save.dirtyRun': 'Save your settings before running tests.',
      'save.checkingPrs': 'Saving and checking open PRs…',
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
      'run.description': 'Sidebar Generate writes tests, runs them, writes docs/testing/unit-tests.md and maps the code flow in a new conversation; tests requested through chat continue in that same conversation. Run existing executes the saved test command in the current local tree.',
      'run.focusLabel': 'Focus for generated tests (optional)',
      'run.focusPlaceholder': 'For example: the new config validation and its error cases',
      'run.generate': 'Generate unit tests',
      'run.generating': 'Starting…',
      'run.verify': 'Run existing unit tests',
      'run.verifying': 'Starting…',
      'run.failed': 'Could not start the run.',
      'run.noProject': 'Select or create a project directory first.',
      'run.dirty': 'Save the project settings first.',
      'run.active': 'Active run',
      'run.progress': 'Unit-test run',
      'run.queuedCount': '{count} more queued',
      'run.chatHint': 'When you ask the assistant in chat to test the current project, the task continues in that conversation without opening a new one. The sidebar Generate button still opens a new conversation.',
      'run.viewReport': 'View report',
      'run.viewStdout': 'View full output',
      'run.viewStderr': 'View full error',
      'history.title': 'Test logs and runs',
      'history.description': 'Only the current project\'s runs are shown. Expand a run to see errors, full test output and the report.',
      'history.empty': 'This project has no runs yet. Generate unit tests, run existing tests, check a pull request or detect local code changes to start one.',
      'history.open': 'Open conversation',
      'history.opening': 'Opening…',
      'history.sessionNotListed': 'The conversation is not in the session list yet. Try again in a moment.',
      'history.openFor': 'Open conversation: {title}',
      'mode.generate': 'Generated tests',
      'mode.verify': 'Unit verification',
      'trigger.chat': 'Conversation',
      'trigger.chatInline': 'This conversation',
      'trigger.change': 'Code change',
      'trigger.sidebar': 'Sidebar',
      'trigger.pr': 'PR #{number}',
      'status.queued': 'Queued',
      'status.running': 'Running',
      'status.passed': 'Passed',
      'status.failed': 'Failed',
      'status.error': 'Error',
      'status.cancelled': 'Cancelled',
      'status.skipped': 'No tests needed',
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
      'assets.title': 'Test assets',
      'assets.description': 'Test files, test documents and run reports generated by Auto testing for the current project. Select one to read it.',
      'assets.empty': 'This project has no generated test assets yet. Test files, documents and reports will appear here after generation or verification.',
      'assets.testFiles': 'Test files',
      'assets.testDocs': 'Test documents',
      'assets.reports': 'Run reports',
      'assets.coverage': 'Coverage data',
      'assets.view': 'View',
      'assets.viewFor': 'View {name}',
      'assets.viewerTitle': 'Test asset viewer',
      'assets.close': 'Close',
      'assets.loading': 'Loading…',
      'assets.truncated': 'The file is large; only the first 512 KB is shown.',
      'assets.file': 'File',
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
.at-card { display: flex; flex-direction: column; gap: 14px; min-width: 0; padding: 18px; border: 0.5px solid var(--dsw-alias-border-l3, var(--dsw-alias-border-l2)); border-radius: 16px; background: var(--dsw-alias-bg-layer-1); }
.at-card h2 { margin: 0; font-size: 15px; line-height: 22px; font-weight: 600; }
.at-card p { margin: 0; font-size: 13px; line-height: 20px; color: var(--dsw-alias-label-secondary); }
.at-alert { margin: 0; padding: 9px 12px; border-radius: 10px; font-size: 13px; line-height: 20px; overflow-wrap: anywhere; color: var(--dsw-alias-state-error-primary); background: color-mix(in srgb, var(--dsw-alias-state-error-primary) 10%, transparent); }
.at-banner { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 8px; padding: 10px 12px; border: 0.5px solid var(--dsw-alias-border-l3, var(--dsw-alias-border-l2)); border-radius: 10px; background: var(--dsw-alias-bg-layer-2); color: var(--dsw-alias-label-secondary); font-size: 12px; line-height: 18px; }
.at-alerts { position: sticky; top: 0; z-index: 3; display: flex; flex-direction: column; gap: 8px; padding: 6px 0; background: var(--dsw-alias-bg-base); }
.at-alert-row { display: flex; align-items: flex-start; gap: 8px; }
.at-alert-row .at-alert { flex: 1; }
.at-alert-close { flex: none; display: inline-flex; align-items: center; justify-content: center; width: 28px; height: 28px; padding: 0; border: 0; border-radius: 8px; background: transparent; color: var(--dsw-alias-label-secondary); font: inherit; font-size: 16px; line-height: 20px; cursor: pointer; }
.at-alert-close:hover { background: var(--dsw-alias-interactive-bg-hover, var(--dsw-alias-bg-layer-2)); }
.at-alert-close:focus-visible { outline: 2px solid var(--dsw-alias-brand-primary); outline-offset: 2px; }
.at-status { margin: 0; font-size: 12px; line-height: 18px; color: var(--dsw-alias-label-tertiary, var(--dsw-alias-label-secondary)); overflow-wrap: anywhere; }
.at-status[data-tone='success'] { color: var(--dsw-alias-state-success-primary); }
.at-status[data-tone='error'] { color: var(--dsw-alias-state-error-primary); }
.at-form { display: flex; flex-direction: column; gap: 14px; min-width: 0; }
.at-field { display: flex; flex-direction: column; gap: 6px; min-width: 0; }
.at-field label { font-size: 13px; line-height: 20px; font-weight: 500; color: var(--dsw-alias-label-primary); }
.at-field small { font-size: 12px; line-height: 18px; color: var(--dsw-alias-label-tertiary, var(--dsw-alias-label-secondary)); }
.at-input, .at-textarea { box-sizing: border-box; width: 100%; min-width: 0; border: 0.5px solid var(--dsw-alias-border-l3, var(--dsw-alias-border-l2)); border-radius: 9px; background: var(--dsw-alias-bg-base); color: var(--dsw-alias-label-primary); font: inherit; font-size: 13px; line-height: 20px; }
.at-input { height: 36px; padding: 0 10px; }
.at-textarea { min-height: 74px; padding: 8px 10px; resize: vertical; }
.at-input::placeholder, .at-textarea::placeholder { color: var(--dsw-alias-label-dimmed, var(--dsw-alias-label-secondary)); }
.at-input:focus-visible, .at-textarea:focus-visible { outline: 2px solid var(--dsw-alias-brand-primary); outline-offset: 1px; }
.at-select { height: 36px; padding: 0 10px; cursor: pointer; }
.at-dir { display: flex; align-items: center; gap: 8px; }
.at-dir .at-input { flex: 1; }
.at-switch-row { display: flex; align-items: center; justify-content: space-between; gap: 16px; padding: 12px; border: 0.5px solid var(--dsw-alias-border-l3, var(--dsw-alias-border-l2)); border-radius: 12px; }
.at-switch-text { display: flex; flex-direction: column; gap: 3px; min-width: 0; }
.at-switch-text strong { font-size: 13px; line-height: 20px; font-weight: 500; }
.at-switch-text span { font-size: 12px; line-height: 18px; color: var(--dsw-alias-label-tertiary, var(--dsw-alias-label-secondary)); }
.at-switch-text small { font-size: 12px; line-height: 18px; color: var(--dsw-alias-label-tertiary, var(--dsw-alias-label-secondary)); }
.at-switch { box-sizing: border-box; flex: 0 0 auto; width: 36px; height: 20px; padding: 2px; border: 0; border-radius: 10px; background: var(--dsw-alias-border-l3, var(--dsw-alias-border-l2)); cursor: pointer; }
.at-switch[aria-checked='true'] { background: var(--dsw-alias-brand-primary); }
.at-switch:focus-visible { outline: 2px solid var(--dsw-alias-brand-primary); outline-offset: 2px; }
.at-switch:disabled { opacity: 0.5; cursor: not-allowed; }
.at-switch-thumb { display: block; width: 16px; height: 16px; border-radius: 50%; background: var(--dsw-alias-label-primary-foreground, var(--dsw-alias-bg-base)); transition: transform 120ms ease; }
.at-switch[aria-checked='true'] .at-switch-thumb { transform: translateX(16px); }
.at-actions { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }
.at-button { display: inline-flex; align-items: center; justify-content: center; gap: 6px; min-height: 34px; padding: 0 14px; border: 0.5px solid transparent; border-radius: 17px; background: transparent; color: var(--dsw-alias-label-primary); font: inherit; font-size: 13px; line-height: 20px; font-weight: 500; white-space: nowrap; cursor: pointer; }
.at-button:hover:not(:disabled) { background: var(--dsw-alias-interactive-bg-hover, var(--dsw-alias-bg-layer-2)); }
.at-button:focus-visible { outline: 2px solid var(--dsw-alias-brand-primary); outline-offset: 2px; }
.at-button:disabled { opacity: 0.45; cursor: not-allowed; }
.at-primary { background: var(--dsw-alias-button-primary-fill, var(--dsw-alias-brand-primary)); color: var(--dsw-alias-label-primary-foreground, var(--dsw-alias-bg-base)); }
.at-primary:hover:not(:disabled) { background: var(--dsw-alias-button-primary-hover, var(--dsw-alias-brand-primary)); }
.at-outline { border-color: var(--dsw-alias-border-l3, var(--dsw-alias-border-l2)); }
.at-link { color: var(--dsw-alias-brand-primary); text-decoration: none; }
.at-link:hover { text-decoration: underline; }
.at-spinner { display: inline-block; width: 12px; height: 12px; flex: none; border: 2px solid currentColor; border-top-color: transparent; border-radius: 50%; animation: at-spin 0.8s linear infinite; }
.at-progress { height: 4px; overflow: hidden; border-radius: 999px; background: var(--dsw-alias-border-l1); }
.at-progress-bar { width: 36%; height: 100%; border-radius: inherit; background: var(--dsw-alias-brand-primary); animation: at-progress 1.4s ease-in-out infinite; }
.at-active { display: flex; flex-direction: column; gap: 8px; padding: 12px; border: 0.5px solid var(--dsw-alias-border-l3, var(--dsw-alias-border-l2)); border-radius: 12px; background: var(--dsw-alias-bg-layer-2); }
.at-active-head { display: flex; flex-wrap: wrap; align-items: center; gap: 6px 8px; min-width: 0; font-size: 12px; line-height: 18px; color: var(--dsw-alias-label-tertiary, var(--dsw-alias-label-secondary)); }
.at-active-head strong { font-size: 13px; line-height: 20px; color: var(--dsw-alias-label-primary); }
.at-active-title { min-width: 0; overflow-wrap: anywhere; }
.at-runs { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; }
.at-run { display: flex; flex-direction: column; gap: 6px; min-width: 0; padding: 12px 0; border-top: 0.5px solid var(--dsw-alias-border-l2); }
.at-run:first-child { padding-top: 0; border-top: 0; }
.at-run-head { display: flex; flex-wrap: wrap; align-items: center; gap: 6px 8px; min-width: 0; }
.at-dot { width: 8px; height: 8px; flex: none; border-radius: 50%; background: var(--dsw-alias-state-idle-primary); }
.at-dot[data-status='passed'] { background: var(--dsw-alias-state-success-primary); }
.at-dot[data-status='failed'], .at-dot[data-status='error'] { background: var(--dsw-alias-state-error-primary); }
.at-dot[data-status='running'] { background: var(--dsw-alias-state-business-primary, var(--dsw-alias-brand-primary)); }
.at-dot[data-status='queued'] { background: var(--dsw-alias-state-warn-primary); }
.at-run-title { min-width: 0; font-size: 13px; line-height: 20px; font-weight: 500; overflow-wrap: anywhere; }
.at-run-status { margin-left: auto; font-size: 12px; line-height: 18px; color: var(--dsw-alias-label-tertiary, var(--dsw-alias-label-secondary)); }
.at-run-status[data-status='passed'] { color: var(--dsw-alias-state-success-primary); }
.at-run-status[data-status='failed'], .at-run-status[data-status='error'] { color: var(--dsw-alias-state-error-primary); }
.at-run-status[data-status='running'] { color: var(--dsw-alias-state-business-primary, var(--dsw-alias-brand-primary)); }
.at-run-status[data-status='queued'] { color: var(--dsw-alias-state-warn-primary); }
.at-run-status[data-status='skipped'] { color: var(--dsw-alias-label-secondary); }
.at-run-meta { display: flex; flex-wrap: wrap; align-items: center; gap: 3px 10px; font-size: 12px; line-height: 18px; color: var(--dsw-alias-label-tertiary, var(--dsw-alias-label-secondary)); overflow-wrap: anywhere; }
.at-run-summary { color: var(--dsw-alias-label-secondary) !important; overflow-wrap: anywhere; }
.at-mono { font-family: var(--ds-font-family-code, ui-monospace, SFMono-Regular, Menlo, monospace); font-size: 12px; overflow-wrap: anywhere; }
.at-code { padding: 0 4px; border-radius: 4px; background: var(--dsw-alias-bg-module-platform, var(--dsw-alias-bg-layer-2)); }
.at-footnote { margin: 0; font-size: 12px; line-height: 18px; color: var(--dsw-alias-label-tertiary, var(--dsw-alias-label-secondary)); }
.at-empty { display: flex; align-items: center; gap: 8px; font-size: 13px; line-height: 20px; color: var(--dsw-alias-label-secondary); }
.at-details { display: flex; flex-direction: column; gap: 8px; padding-top: 8px; border-top: 0.5px solid var(--dsw-alias-border-l2); }
.at-details summary { width: max-content; max-width: 100%; cursor: pointer; font-size: 12px; line-height: 18px; color: var(--dsw-alias-label-secondary); }
.at-details summary:focus-visible { outline: 2px solid var(--dsw-alias-brand-primary); outline-offset: 2px; border-radius: 4px; }
.at-detail-block { display: flex; flex-direction: column; gap: 4px; min-width: 0; }
.at-details-label { margin: 0; font-size: 12px; line-height: 18px; font-weight: 500; color: var(--dsw-alias-label-tertiary, var(--dsw-alias-label-secondary)); }
.at-pre { margin: 0; padding: 10px 12px; max-height: 260px; overflow: auto; border-radius: 10px; background: var(--dsw-alias-bg-module-platform, var(--dsw-alias-bg-layer-2)); color: var(--dsw-alias-label-secondary); font-family: var(--ds-font-family-code, ui-monospace, SFMono-Regular, Menlo, monospace); font-size: 12px; line-height: 18px; white-space: pre-wrap; overflow-wrap: anywhere; }
.at-assets { display: flex; flex-direction: column; gap: 10px; }
.at-assets h3 { margin: 0; font-size: 13px; line-height: 20px; font-weight: 500; color: var(--dsw-alias-label-secondary); }
.at-asset-list { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; }
.at-asset-item { display: flex; align-items: flex-start; justify-content: space-between; gap: 10px; min-width: 0; padding: 8px 0; border-top: 0.5px solid var(--dsw-alias-border-l2); }
.at-asset-item:first-child { padding-top: 0; border-top: 0; }
.at-asset-info { display: flex; flex-direction: column; gap: 2px; min-width: 0; }
.at-asset-name { font-size: 13px; line-height: 20px; font-weight: 500; overflow-wrap: anywhere; }
.at-asset-path { color: var(--dsw-alias-label-tertiary, var(--dsw-alias-label-secondary)); font-size: 11px; line-height: 16px; overflow-wrap: anywhere; }
.at-asset-head { display: flex; align-items: flex-start; justify-content: space-between; gap: 10px; flex-wrap: wrap; }
.at-asset-viewer .at-pre { max-height: 520px; }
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

    function formFromProject(project) {
      return {
        id: project?.id ?? null,
        isNew: !project,
        repo: project?.repoUrl ?? '',
        directory: project?.directory ?? '',
        testCommand: project?.testCommand ?? '',
        prWatch: project?.prWatch?.enabled ?? false,
        codeWatch: project?.codeWatch?.enabled ?? false,
        codeIntervalMinutes: String(Math.round((project?.codeWatch?.intervalSeconds ?? 300) / 60)),
        coverageEnabled: project?.coverage?.enabled === true,
        coverageCommand: project?.coverage?.command ?? '',
        coverageReport: project?.coverage?.report ?? '',
        coverageThreshold: String(project?.coverage?.threshold ?? 0),
        coveragePerFile: project?.coverage?.perFile === true,
      }
    }

    function formFromState(data) {
      return formFromProject(data?.project ?? null)
    }

    function emptyForm() {
      return formFromProject(null)
    }

    function baseName(value) {
      const parts = String(value ?? '').split(/[\\/]/).filter(Boolean)
      return parts.at(-1) ?? String(value ?? '')
    }

    function projectOptionLabel(project, t) {
      const detail = project.local ? (project.directory ?? '') : (project.repo ?? '')
      const suffix = detail ? ` · ${detail.length > 64 ? `…${detail.slice(-63)}` : detail}` : ''
      return `${project.name} · ${project.local ? t('projects.local') : t('projects.github')}${suffix}`
    }

    function collectAssets(runs, pathsOf, labelOf) {
      const seen = new Set()
      const assets = []
      for (const run of runs) {
        for (const path of pathsOf(run)) {
          if (typeof path !== 'string' || !path || seen.has(path)) continue
          seen.add(path)
          assets.push({ runId: run.id, path, label: labelOf(run, path), runTitle: run.title })
        }
      }
      return assets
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

    function formatPercent(value) {
      const number = Number(value)
      if (!Number.isFinite(number)) return '—'
      return String(Math.round(number * 100) / 100)
    }

    function Spin() {
      return h('span', { className: 'at-spinner', 'aria-hidden': 'true' })
    }

    function Mounted({ ctx, t }) {
      const state = usePoll(() => api('state', 'GET'), 2500)
      const [form, setForm] = useState(emptyForm())
      const initializedRef = useRef(false)
      const revisionRef = useRef(0)
      const selectedIdRef = useRef(null)
      const [dirty, setDirty] = useState(false)
      const [busy, setBusy] = useState('')
      const [actionError, setActionError] = useState('')
      const [notice, setNotice] = useState('')
      const [focus, setFocus] = useState('')
      const [opening, setOpening] = useState('')
      const [viewer, setViewer] = useState(null)
      const viewerRef = useRef(null)
      const viewerTitleRef = useRef(null)

      useEffect(() => {
        if (!state.data) return
        const serverRevision = Number(state.data.projectRevision ?? 0)
        const serverSelected = state.data.selectedProjectId ?? null
        if (!initializedRef.current) {
          initializedRef.current = true
          revisionRef.current = serverRevision
          selectedIdRef.current = serverSelected
          setForm(formFromState(state.data))
          return
        }
        // A chat configure call or another window may change the saved project while this panel is clean.
        if (!dirty && (serverRevision > revisionRef.current || serverSelected !== selectedIdRef.current)) {
          const changedExternally = serverSelected !== selectedIdRef.current
          revisionRef.current = serverRevision
          selectedIdRef.current = serverSelected
          setForm(formFromState(state.data))
          setViewer(null)
          if (changedExternally) {
            const nextProject = state.data.projects?.find(project => project.id === serverSelected)
            if (nextProject) setNotice(t('projects.autoSelected', { name: nextProject.name }))
          }
        }
      }, [state.data, dirty])

      useEffect(() => { setFocus('') }, [form.id])

      const update = patch => {
        const change = { ...patch }
        if (Object.prototype.hasOwnProperty.call(change, 'repo') && !String(change.repo ?? '').trim()) change.prWatch = false
        setForm(previous => ({ ...previous, ...change }))
        setDirty(true)
        setNotice('')
        setActionError('')
      }

      const save = async () => {
        if ((!dirty && !form.isNew) || busy) return
        const codeMinutes = Number(form.codeIntervalMinutes)
        if (form.codeWatch && (!Number.isInteger(codeMinutes) || codeMinutes < 1 || codeMinutes > 1440)) {
          setActionError(t('codeWatch.invalidInterval'))
          return
        }
        const coverageThreshold = Number(form.coverageThreshold === '' ? 0 : form.coverageThreshold)
        if (!Number.isFinite(coverageThreshold) || coverageThreshold < 0 || coverageThreshold > 100) {
          setActionError(t('coverage.invalidThreshold'))
          return
        }
        setBusy('save')
        setActionError('')
        setNotice('')
        try {
          const currentSaved = state.data?.projects?.find(project => project.id === form.id)
          const codeIntervalSeconds = form.codeWatch
            ? codeMinutes * 60
            : (currentSaved?.codeWatch?.intervalSeconds ?? 300)
          const payload = {
            repo: form.repo, directory: form.directory, testCommand: form.testCommand,
            coverage: {
              enabled: form.coverageEnabled,
              command: form.coverageCommand,
              report: form.coverageReport,
              threshold: coverageThreshold,
              perFile: form.coveragePerFile,
            },
            prWatch: { enabled: form.prWatch, intervalSeconds: currentSaved?.prWatch?.intervalSeconds ?? 60 },
            codeWatch: { enabled: form.codeWatch, intervalSeconds: codeIntervalSeconds },
          }
          if (form.id) payload.id = form.id
          const next = await api('project', 'PUT', payload)
          revisionRef.current = Number(next.projectRevision ?? revisionRef.current)
          selectedIdRef.current = next.selectedProjectId ?? null
          setForm(formFromProject(next.project))
          setDirty(false)
          setNotice(t('save.saved'))
          state.refresh()
        } catch (error) {
          setActionError(`${t('save.failed')} ${messageOf(error, t)}`)
        } finally { setBusy('') }
      }

      const selectProject = async id => {
        if (!id || busy) return
        if (dirty) return
        setBusy('select')
        setActionError('')
        setNotice('')
        try {
          const next = await api('project/select', 'POST', { projectId: id })
          revisionRef.current = Number(next.projectRevision ?? revisionRef.current)
          selectedIdRef.current = next.selectedProjectId ?? null
          setForm(formFromProject(next.project))
          setDirty(false)
          setViewer(null)
          state.refresh()
        } catch (error) {
          setActionError(messageOf(error, t))
        } finally { setBusy('') }
      }

      const discardChanges = () => {
        if (busy) return
        revisionRef.current = Number(state.data?.projectRevision ?? revisionRef.current)
        selectedIdRef.current = state.data?.selectedProjectId ?? null
        setForm(formFromState(state.data))
        setDirty(false)
        setViewer(null)
        setFocus('')
        setNotice('')
        setActionError('')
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
          await api('run', 'POST', { action, focus: action === 'generate' ? focus : '', projectId: form.id })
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
          const response = await api('pr/check', 'POST', { projectId: form.id })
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

      const openAsset = async (runId, filePath, title) => {
        if (!runId || !filePath) return
        const name = title || baseName(filePath)
        setViewer({ runId, path: filePath, title: name, loading: true, error: '', content: '', truncated: false })
        try {
          const value = await api(`runs/${encodeURIComponent(runId)}/asset?path=${encodeURIComponent(filePath)}`, 'GET')
          setViewer(previous => (previous && previous.runId === runId && previous.path === filePath
            ? { runId, path: value.path ?? filePath, title: name, loading: false, error: '', content: value.content ?? '', truncated: !!value.truncated }
            : previous))
        } catch (error) {
          setViewer(previous => (previous && previous.runId === runId && previous.path === filePath
            ? { runId, path: filePath, title: name, loading: false, error: messageOf(error, t), content: '', truncated: false }
            : previous))
        }
      }

      useEffect(() => {
        if (!viewer) return
        if (viewerRef.current?.scrollIntoView) viewerRef.current.scrollIntoView({ block: 'nearest' })
        if (viewerTitleRef.current?.focus) viewerTitleRef.current.focus({ preventScroll: true })
      }, [viewer?.runId, viewer?.path])

      useEffect(() => {
        if (!viewer) return
        const onKeyDown = event => {
          if (event.key === 'Escape') setViewer(null)
        }
        window.addEventListener('keydown', onKeyDown)
        return () => window.removeEventListener('keydown', onKeyDown)
      }, [Boolean(viewer)])

      const data = state.data
      const formReady = initializedRef.current
      const selectedProject = data?.project ?? null
      const project = form.isNew
        ? null
        : (data?.projects?.find(item => item.id === form.id) ?? selectedProject)
      const allRuns = data?.runs ?? []
      const runs = project ? allRuns.filter(run => run.projectId === project.id) : []
      const active = project && data?.activeRunId
        ? allRuns.find(run => run.id === data.activeRunId && run.projectId === project.id)
        : undefined
      const queuedCount = project ? runs.filter(run => run.status === 'queued').length : 0
      const watcher = project?.watcher ?? data?.watcher ?? null
      const ghMissing = !!watcher && !watcher.ghFound
      const checkDisabled = !project || !!project.local || !watcher?.ghFound || !!busy || dirty
      const canRun = !!project && !dirty
      const repoPresent = form.repo.trim().length > 0
      const externalSelectedProject = dirty && !form.isNew && data?.selectedProjectId && data.selectedProjectId !== form.id
        ? (data.projects?.find(item => item.id === data.selectedProjectId) ?? null)
        : null

      const summaryFor = run => (run && run.mode !== 'verify' ? (run.summary ?? '') : '')

      const detailsFor = run => {
        if (!run) return null
        const blocks = []
        if (run.error) {
          blocks.push(h('div', { key: 'error', className: 'at-detail-block' },
            h('p', { className: 'at-details-label' }, t('run.error')),
            h('pre', { className: 'at-pre' }, run.error)))
        }
        if (run.coverage) {
          const coverage = run.coverage
          const mode = coverage.perFile ? t('coverage.modePerFile') : t('coverage.modeTotal')
          const line = coverage.lines
            ? t('coverage.line', {
                percent: formatPercent(coverage.percent),
                covered: coverage.lines.covered,
                total: coverage.lines.total,
              })
            : t('coverage.badge', { percent: formatPercent(coverage.percent) })
          const gate = coverage.threshold > 0
            ? t(coverage.passed ? 'coverage.gatePassed' : 'coverage.gateFailed', {
                threshold: formatPercent(coverage.threshold), mode,
              })
            : t('coverage.gateOff')
          blocks.push(h('div', { key: 'coverage', className: 'at-detail-block' },
            h('p', { className: 'at-details-label' }, t('coverage.details')),
            h('p', { className: 'at-run-summary' }, `${line} · ${gate}`),
            coverage.failedFileCount
              ? h('div', { key: 'coverage-files' },
                h('p', { className: 'at-details-label' }, t('coverage.failedFiles', { count: coverage.failedFileCount })),
                h('ul', { className: 'at-asset-list' }, coverage.failedFiles.slice(0, 20).map(item => h('li', { key: item.file },
                  h('code', { className: 'at-mono at-code' }, `${item.file}: ${formatPercent(item.percent)}%`)))),
                coverage.failedFileCount > 20 ? h('p', { className: 'at-footnote' }, t('coverage.showing', { shown: 20 })) : null)
              : null,
            coverage.uncoveredCount
              ? h('div', { key: 'coverage-uncovered' },
                h('p', { className: 'at-details-label' }, t('coverage.uncovered', { count: coverage.uncoveredCount })),
                h('ul', { className: 'at-asset-list' }, coverage.uncovered.slice(0, 10).map((item, index) => h('li', { key: `${item.file}:${item.line}:${item.column}:${item.kind}:${index}` },
                  h('code', { className: 'at-mono at-code' }, `${item.file}:${item.line}:${item.column} uncovered ${item.kind}`)))),
                coverage.uncoveredCount > 10 ? h('p', { className: 'at-footnote' }, t('coverage.showing', { shown: 10 })) : null)
              : null,
            run.coveragePath ? h('div', { className: 'at-actions' },
              h('button', {
                type: 'button', className: 'at-button at-outline',
                onClick: () => { void openAsset(run.id, run.coveragePath, baseName(run.coveragePath)) },
              }, t('coverage.viewData'))) : null))
        }
        if (run.stdoutTail || run.stdoutLogPath) {
          blocks.push(h('div', { key: 'stdout', className: 'at-detail-block' },
            h('p', { className: 'at-details-label' }, t('run.stdout')),
            run.stdoutTail ? h('pre', { key: 'stdout-tail', className: 'at-pre' }, run.stdoutTail) : null,
            run.stdoutLogPath ? h('div', { key: 'stdout-actions', className: 'at-actions' },
              h('button', {
                type: 'button', className: 'at-button at-outline',
                onClick: () => { void openAsset(run.id, run.stdoutLogPath, baseName(run.stdoutLogPath)) },
              }, t('run.viewStdout'))) : null))
        }
        if (run.stderrTail || run.stderrLogPath) {
          blocks.push(h('div', { key: 'stderr', className: 'at-detail-block' },
            h('p', { className: 'at-details-label' }, t('run.stderr')),
            run.stderrTail ? h('pre', { key: 'stderr-tail', className: 'at-pre' }, run.stderrTail) : null,
            run.stderrLogPath ? h('div', { key: 'stderr-actions', className: 'at-actions' },
              h('button', {
                type: 'button', className: 'at-button at-outline',
                onClick: () => { void openAsset(run.id, run.stderrLogPath, baseName(run.stderrLogPath)) },
              }, t('run.viewStderr'))) : null))
        }
        if (run.reportPath) {
          blocks.push(h('div', { key: 'report', className: 'at-detail-block' },
            h('p', { className: 'at-details-label' }, t('run.reportPath')),
            h('div', { className: 'at-run-meta' },
              h('code', { className: 'at-mono at-code' }, run.reportPath),
              h('button', {
                type: 'button', className: 'at-button at-outline',
                onClick: () => { void openAsset(run.id, run.reportPath, baseName(run.reportPath)) },
              }, t('run.viewReport')))))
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

      const projectCard = h('section', { className: 'at-card', 'aria-labelledby': 'at-projects-title' },
        h('h2', { id: 'at-projects-title' }, t('projects.title')),
        h('p', null, t('projects.description')),
        h('div', { className: 'at-field' },
          h('label', { htmlFor: 'at-project-select' }, t('projects.label')),
          h('select', {
            id: 'at-project-select', className: 'at-input at-select',
            value: form.isNew ? '__new__' : (form.id ?? data?.selectedProjectId ?? '__new__'),
            disabled: !!busy || dirty,
            onChange: event => {
              const value = event.target.value
              if (value === '__new__') {
                setForm(emptyForm())
                setDirty(true)
                setViewer(null)
                setActionError('')
                setNotice('')
                return
              }
              if (value !== form.id) void selectProject(value)
            },
          },
          ...(data?.projects ?? []).map(item => h('option', { key: item.id, value: item.id },
            projectOptionLabel(item, t))),
          h('option', { key: '__new__', value: '__new__' }, t('projects.new')))),
        externalSelectedProject ? h('div', { className: 'at-banner', role: 'status' },
          h('span', null, t('projects.externalSelected', { name: externalSelectedProject.name })),
          h('button', {
            type: 'button', className: 'at-button at-outline', disabled: !!busy,
            onClick: discardChanges,
          }, t('projects.discardSwitch'))) : null,
        data?.projects?.length ? null : h('p', { className: 'at-status' }, t('projects.empty')))

      const settings = h('section', { className: 'at-card', 'aria-labelledby': 'at-settings-title' },
        h('h2', { id: 'at-settings-title' }, t('settings.title')),
        h('p', null, form.isNew ? t('settings.newDescription') : t('settings.description')),
        h('form', {
          className: 'at-form',
          onSubmit: event => { event.preventDefault(); void save() },
        },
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
          h('label', { htmlFor: 'at-repo' }, t('repo.label')),
          h('input', {
            id: 'at-repo', className: 'at-input', type: 'text', autoComplete: 'off', spellCheck: false,
            placeholder: t('repo.placeholder'), value: form.repo, disabled: !!busy,
            onChange: event => update({ repo: event.target.value }),
          }),
          h('small', null, t('repo.hint'))),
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
            h('strong', { id: 'at-coverage-label' }, t('coverage.enabledLabel')),
            h('span', null, t('coverage.enabledDescription'))),
          h('button', {
            type: 'button', className: 'at-switch', role: 'switch', 'aria-checked': form.coverageEnabled,
            'aria-labelledby': 'at-coverage-label', disabled: !!busy,
            onClick: () => update({ coverageEnabled: !form.coverageEnabled }),
          }, h('span', { className: 'at-switch-thumb' }))),
        form.coverageEnabled ? h('div', { className: 'at-field' },
          h('label', { htmlFor: 'at-coverage-command' }, t('coverage.commandLabel')),
          h('input', {
            id: 'at-coverage-command', className: 'at-input at-mono', type: 'text', autoComplete: 'off', spellCheck: false,
            placeholder: t('coverage.commandPlaceholder'), value: form.coverageCommand, disabled: !!busy,
            onChange: event => update({ coverageCommand: event.target.value }),
          }),
          h('small', null, t('coverage.commandHint'))) : null,
        form.coverageEnabled ? h('div', { className: 'at-field' },
          h('label', { htmlFor: 'at-coverage-report' }, t('coverage.reportLabel')),
          h('input', {
            id: 'at-coverage-report', className: 'at-input at-mono', type: 'text', autoComplete: 'off', spellCheck: false,
            placeholder: t('coverage.reportPlaceholder'), value: form.coverageReport, disabled: !!busy,
            onChange: event => update({ coverageReport: event.target.value }),
          }),
          h('small', null, t('coverage.reportHint'))) : null,
        form.coverageEnabled ? h('div', { className: 'at-field' },
          h('label', { htmlFor: 'at-coverage-threshold' }, t('coverage.thresholdLabel')),
          h('input', {
            id: 'at-coverage-threshold', className: 'at-input', type: 'number', min: 0, max: 100, step: 0.1,
            value: form.coverageThreshold, disabled: !!busy,
            onChange: event => update({ coverageThreshold: event.target.value }),
          }),
          h('small', null, t('coverage.thresholdHint'))) : null,
        form.coverageEnabled ? h('div', { className: 'at-switch-row' },
          h('div', { className: 'at-switch-text' },
            h('strong', { id: 'at-coverage-per-file-label' }, t('coverage.perFileLabel')),
            h('span', null, t('coverage.perFileDescription'))),
          h('button', {
            type: 'button', className: 'at-switch', role: 'switch', 'aria-checked': form.coveragePerFile,
            'aria-labelledby': 'at-coverage-per-file-label', disabled: !!busy,
            onClick: () => update({ coveragePerFile: !form.coveragePerFile }),
          }, h('span', { className: 'at-switch-thumb' }))) : null,
        h('div', { className: 'at-switch-row' },
          h('div', { className: 'at-switch-text' },
            h('strong', { id: 'at-pr-watch-label' }, t('prWatch.label')),
            h('span', null, t('prWatch.description')),
            !repoPresent ? h('small', null, t('prWatch.local')) : null),
          h('button', {
            type: 'button', className: 'at-switch', role: 'switch', 'aria-checked': form.prWatch && repoPresent,
            'aria-labelledby': 'at-pr-watch-label', disabled: !!busy || !repoPresent,
            onClick: () => update({ prWatch: !form.prWatch }),
          }, h('span', { className: 'at-switch-thumb' }))),
        h('div', { className: 'at-switch-row' },
          h('div', { className: 'at-switch-text' },
            h('strong', { id: 'at-code-watch-label' }, t('codeWatch.label')),
            h('span', null, t('codeWatch.description'))),
          h('button', {
            type: 'button', className: 'at-switch', role: 'switch', 'aria-checked': form.codeWatch,
            'aria-labelledby': 'at-code-watch-label', disabled: !!busy,
            onClick: () => update({ codeWatch: !form.codeWatch }),
          }, h('span', { className: 'at-switch-thumb' }))),
        form.codeWatch ? h('div', { className: 'at-field' },
          h('label', { htmlFor: 'at-code-interval' }, t('codeWatch.intervalLabel')),
          h('input', {
            id: 'at-code-interval', className: 'at-input', type: 'number', min: 1, max: 1440, step: 1,
            value: form.codeIntervalMinutes, disabled: !!busy,
            onChange: event => update({ codeIntervalMinutes: event.target.value }),
          }),
          h('small', null, t('codeWatch.intervalHint'))) : null,
        h('div', { className: 'at-actions' },
          h('button', { type: 'submit', className: 'at-button at-primary', disabled: !dirty || !!busy },
          busy === 'save' ? h(Spin) : null,
          busy === 'save' ? (form.prWatch && repoPresent ? t('save.checkingPrs') : t('saving')) : t('save')),
          dirty ? h('button', {
            type: 'button', className: 'at-button at-outline', disabled: !!busy,
            onClick: discardChanges,
          }, t('projects.discard')) : null,
          dirty ? h('span', { className: 'at-status', role: 'status' }, t('save.dirty')) : null),
        ),
        project && !project.local ? h('div', { className: 'at-actions', style: { paddingTop: 2 } },
          h('button', {
            type: 'button', className: 'at-button at-outline', disabled: checkDisabled || !data,
            onClick: () => { void checkPrs() },
          }, busy === 'pr' ? h(Spin) : null, busy === 'pr' ? t('watcher.checkingButton') : t('watcher.check')),
          dirty ? h('span', { className: 'at-status' }, t('watcher.dirty')) : null) : null,
        project && !project.local ? h('div', { className: 'at-status', role: 'status', 'aria-live': 'polite', 'data-tone': ghMissing || watcher.lastError ? 'error' : 'normal' },
          ghMissing ? t('watcher.ghMissing')
            : !project.prWatch.enabled ? t('watcher.disabled')
            : watcher.lastError ? t('watcher.error', { message: watcher.lastError })
            : watcher.running ? t('watcher.checking')
            : [watcher.lastCheckAt ? t('watcher.last', { time: formatTime(watcher.lastCheckAt) ?? watcher.lastCheckAt }) : t('watcher.never'),
              watcher.lastOpenCount ? t('watcher.open', { count: watcher.lastOpenCount }) : null].filter(Boolean).join(' · ')) : null,
        project && !project.local ? h('p', { className: 'at-footnote' }, t('prWatch.note')) : null,
        project && project.codeWatch?.enabled ? h('div', {
          className: 'at-status', role: 'status', 'aria-live': 'polite',
          'data-tone': project.codeWatchState?.lastError ? 'error' : 'normal',
        },
        project.codeWatchState?.lastError ? t('codeWatch.error', { message: project.codeWatchState.lastError })
          : !project.codeWatchState?.initialized || !project.codeWatchState?.lastCheckAt ? t('codeWatch.initializing')
          : [t('codeWatch.lastCheck', { time: formatTime(project.codeWatchState.lastCheckAt) ?? project.codeWatchState.lastCheckAt }),
            project.codeWatchState.lastChangeAt
              ? t('codeWatch.lastChange', { time: formatTime(project.codeWatchState.lastChangeAt) ?? project.codeWatchState.lastChangeAt })
              : null].filter(Boolean).join(' · ')) : null,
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
        if (run.trigger === 'chat') return run.inline ? t('trigger.chatInline') : t('trigger.chat')
        if (run.trigger === 'change') return t('trigger.change')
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
            run.coverage ? h('span', null, t('coverage.badge', { percent: formatPercent(run.coverage.percent) })) : null,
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
              type: 'button', className: 'at-button at-outline', disabled: !!opening,
              'aria-label': t('history.openFor', { title: run.title }),
              onClick: () => { void openSession(run.sessionId) },
            }, opening === run.sessionId ? h(Spin) : null,
            opening === run.sessionId ? t('history.opening') : t('history.open'))) : null)
      }

      const testAssets = collectAssets(runs, run => run.testFiles ?? [], (_run, path) => baseName(path))
      const docAssets = collectAssets(
        runs,
        run => (run.unitDocPath ? [run.unitDocPath] : []),
        (run, path) => run.unitDoc || baseName(path),
      )
      const reportAssets = collectAssets(
        runs,
        run => (run.reportPath ? [run.reportPath] : []),
        (run, path) => run.title || baseName(path),
      )
      const coverageAssets = collectAssets(
        runs,
        run => (run.coveragePath ? [run.coveragePath] : []),
        (run, path) => `${run.title || baseName(path)} · ${t('coverage.details')}`,
      )
      const assetGroups = [
        { key: 'tests', title: t('assets.testFiles'), items: testAssets },
        { key: 'docs', title: t('assets.testDocs'), items: docAssets },
        { key: 'reports', title: t('assets.reports'), items: reportAssets },
        { key: 'coverage', title: t('assets.coverage'), items: coverageAssets },
      ].filter(group => group.items.length)

      const assetItem = asset => h('li', { className: 'at-asset-item', key: asset.path },
        h('div', { className: 'at-asset-info' },
          h('span', { className: 'at-asset-name' }, asset.label),
          h('code', { className: 'at-mono at-asset-path' }, asset.path)),
        h('button', {
          type: 'button', className: 'at-button at-outline',
          'aria-label': t('assets.viewFor', { name: asset.label }),
          onClick: () => { void openAsset(asset.runId, asset.path, asset.label) },
        }, t('assets.view')))

      const assetsCard = project ? h('section', { className: 'at-card', 'aria-labelledby': 'at-assets-title' },
        h('h2', { id: 'at-assets-title' }, t('assets.title')),
        h('p', null, t('assets.description')),
        assetGroups.length
          ? h('div', { className: 'at-assets' },
            ...assetGroups.map(group => h('div', { key: group.key, className: 'at-detail-block' },
              h('h3', null, group.title),
              h('ul', { className: 'at-asset-list' }, group.items.map(assetItem)))))
          : h('p', { className: 'at-empty' }, t('assets.empty'))) : null

      const assetViewer = viewer ? h('section', {
        className: 'at-card at-asset-viewer', ref: viewerRef, 'aria-labelledby': 'at-asset-viewer-title',
      },
      h('div', { className: 'at-asset-head' },
        h('div', { className: 'at-asset-info' },
          h('h2', { id: 'at-asset-viewer-title', ref: viewerTitleRef, tabIndex: -1 }, t('assets.viewerTitle')),
          h('p', { className: 'at-run-meta' },
            h('span', null, t('assets.file')),
            h('code', { className: 'at-mono at-code' }, viewer.title))),
        h('button', {
          type: 'button', className: 'at-button at-outline',
          onClick: () => setViewer(null),
        }, t('assets.close'))),
      h('p', { className: 'at-footnote at-mono' }, viewer.path),
      viewer.loading ? h('p', { className: 'at-empty', role: 'status' }, h(Spin), t('assets.loading'))
        : viewer.error ? h('p', { className: 'at-alert', role: 'alert' }, viewer.error)
        : h('pre', { className: 'at-pre' }, viewer.content),
      viewer.truncated ? h('p', { className: 'at-footnote' }, t('assets.truncated')) : null) : null

      const history = project ? h('section', { className: 'at-card', 'aria-labelledby': 'at-history-title' },
        h('h2', { id: 'at-history-title' }, t('history.title')),
        h('p', null, t('history.description')),
        runs.length === 0 ? h('p', { className: 'at-empty' }, t('history.empty'))
          : h('ul', { className: 'at-runs' }, runs.map(historyItem))) : null

      const ready = !!data && formReady
      const loading = (!data && !state.error) || (!!data && !formReady)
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
          ready ? projectCard : null,
          ready ? settings : null,
          ready ? runCard : null,
          ready ? assetViewer : null,
          ready ? assetsCard : null,
          ready ? history : null,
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
