/* Auto testing sidebar panel. Plain React without JSX; no Harness Client package imports. */
window.__ModuleLoader__.load({
  id: 'auto-testing',
  factory(require) {
    const React = require('react')
    const h = React.createElement
    const { useCallback, useEffect, useRef, useState } = React
    const NS = 'autoTesting'
    const PANEL_ID = 'auto-testing'
    const PAGES = ['overview', 'suites', 'timing', 'history', 'assets', 'settings']
    const SETTINGS_GROUPS = ['project', 'coverage', 'regression']
    const HISTORY_FILTERS = ['all', 'passed', 'failed', 'active']
    const ROUTE_KEY = 'auto-testing/route'
    const DEFAULT_ROUTE = { page: 'overview', group: 'project' }
    const CASE_SUITES = ['unit', 'integration', 'api_e2e', 'browser_e2e', 'benchmark', 'regression']
    const CASE_AI_MAX = 30

    const zh = {
      panel: 'Auto testing',
      title: 'Auto testing',
      subtitle: '管理当前项目的测试套件、触发时机、运行历史与测试资产。',
      loading: '加载中…',
      loadFailed: '无法加载 Auto testing 状态。',
      apiOffline: '无法连接 Auto testing。请刷新页面或确认插件已启用。',
      'settings.title': '项目设置',
      'settings.description': '维护项目目录、GitHub 仓库、单元/集成/API E2E/浏览器 E2E/性能基准测试、覆盖率与回归测试设置。',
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
      'testCommand.hint': '用于单元测试生成、直接验证和 PR 检查；留空则尝试自动识别。',
      'integrationCommand.label': '集成测试命令（可选）',
      'integrationCommand.placeholder': '例如：pytest -q tests/integration',
      'integrationCommand.hint': '用于集成测试验证和生成对话；留空时尝试识别 test:integration 脚本或 pytest/vitest 集成目录。',
      'apiE2eCommand.label': 'API E2E 命令（可选）',
      'apiE2eCommand.placeholder': '例如：pytest -q tests/api-e2e',
      'apiE2eCommand.hint': '用于 API E2E 生成和验证；留空时尝试识别 test:api-e2e、test:e2e:api、api:e2e 等脚本，或没有浏览器执行器时的 test:e2e。',
      'apiE2eRequiredEnv.label': '必需的 API 环境变量（可选）',
      'apiE2eRequiredEnv.placeholder': '例如：DEEPSEEK_API_KEY, PROVIDER_KEY',
      'apiE2eRequiredEnv.hint': '逗号或换行分隔。启动 API E2E 运行前，宿主会检查这些变量是否存在；不会读取或保存它们的值。',
      'browserE2eCommand.label': '浏览器 E2E 命令（可选）',
      'browserE2eCommand.placeholder': '例如：playwright test',
      'browserE2eCommand.hint': '用于浏览器 E2E 生成和验证；留空时尝试识别 test:web、test:browser 等脚本，以及 Playwright/Cypress 配置。',
      'benchmarkCommand.label': '性能基准命令（可选）',
      'benchmarkCommand.placeholder': '例如：npm run test:bench',
      'benchmarkCommand.hint': '用于基准生成和验证；留空时尝试识别 test:bench、benchmark、bench、test:perf 等脚本。',
      'prWatch.label': '每个新 PR 提交都运行测试',
      'prWatch.description': '仅 GitHub 项目可用：轮询打开的 PR，并在独立工作树中运行已启用的单元测试和回归回放。开启时已打开的 PR 只记录为基线；之后的新 PR 和新推送会运行。',
      'prWatch.note': 'PR 检查运行已启用的单元测试和回归测试。回归只回放，按影响面选测，无法安全选择时回退全量。',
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
      'coverage.enabledDescription': '运行覆盖率命令并解析机器可读报告（Istanbul JSON、coverage.py JSON 或 LCOV）；设置阈值后作为单元测试运行的门禁。',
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
      'regression.enabledLabel': '启用回归测试',
      'regression.enabledDescription': '优先使用项目已有的确定性回归套件；没有套件时可通过对话生成。回放必须无真实 API 且不更新 fixture。',
      'regression.replayLabel': '回归回放命令',
      'regression.replayHint': '必需；确定性、只读，比较失败时以非零状态退出。',
      'regression.recordLabel': '录制命令（可选）',
      'regression.recordHint': '允许访问真实模型或网络并修改 fixture；仅本地手动触发。',
      'regression.refreshLabel': '刷新期望命令（可选）',
      'regression.refreshHint': '不调用真实模型，只重写派生期望输出。',
      'regression.selectLabel': '受影响测试命令模板（可选）',
      'regression.selectPlaceholder': '例如：vitest run {tests}',
      'regression.selectHint': '必须包含 {tests}；PR 选测时替换为受影响测试列表。',
      'regression.fixtureDirsLabel': 'fixture 目录（逗号分隔）',
      'regression.fixtureDirsHint': '录制和刷新只允许修改这些项目内路径。',
      'regression.manifestLabel': '影响面清单',
      'regression.manifestHint': '项目内相对路径；默认 regression.manifest.json。',
      'regression.runOnPrLabel': 'PR 触发回归回放',
      'regression.runOnPrDescription': '每个新 PR 提交先跑全量验证；通过后按影响面清单选择核心用例，无法判断时回退全量。',
      'regression.generate': '生成回归测试',
      'regression.run': '运行回归',
      'regression.record': '录制基线',
      'regression.refresh': '刷新期望',
      'regression.generating': '正在启动…',
      'regression.verifying': '正在启动…',
      'regression.recording': '正在启动…',
      'regression.refreshing': '正在启动…',
      'regression.recordConfirm': '录制会访问真实模型或网络并修改 fixture。确认继续？',
      'regression.refreshConfirm': '刷新会重写期望输出。确认继续？',
      'regression.confirm': '确认',
      'regression.cancel': '取消',
      'regression.notConfigured': '尚未检测到确定性回归命令。可运行“生成回归测试”建立套件。',
      'regression.unavailable': '未配置',
      'regression.available': '可用',
      'regression.verified': '全量基线已验证',
      'regression.needsVerify': '需要全量回放验证',
      'regression.audit': '写入审计：{mode}',
      'regression.full': '全量回放',
      'regression.selected': '受影响回放',
      'regression.reason': '选择原因：{reason}',
      'regression.selectedTests': '选中的测试',
      'regression.fixtureChanges': 'fixture 变更',
      'regression.unexpectedChanges': '意外文件变更',
      'regression.unknownChanges': '未映射的变更',
      'regression.details': '回归范围',
      'regression.recordRequiresFixtures': '录制或刷新需要先配置 fixture 目录。',
      'projects.title': '项目',
      'projects.description': '每个项目独立保存设置、运行记录、测试资产和测试日志。切换项目即可查看对应内容。',
      'projects.label': '选择项目',
      'projects.new': '新建项目…',
      'projects.local': '本地',
      'projects.github': 'GitHub',
      'projects.empty': '还没有项目。在「设置」中填写本地目录并保存即可创建第一个项目。',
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
      'run.generateIntegration': '生成集成测试',
      'run.verifyIntegration': '运行现有集成测试',
      'run.generateApiE2e': '生成 API E2E 测试',
      'run.verifyApiE2e': '运行现有 API E2E',
      'run.generateBrowserE2e': '生成浏览器 E2E 测试',
      'run.verifyBrowserE2e': '运行现有浏览器 E2E',
      'run.generateBenchmark': '生成性能基准',
      'run.verifyBenchmark': '运行现有性能基准',
      'run.failed': '无法启动运行。',
      'run.noProject': '请先选择或新建一个项目目录。',
      'run.dirty': '请先保存项目设置。',
      'run.active': '当前运行',
      'run.progress': '测试运行中',
      'run.queuedCount': '另有 {count} 个排队的运行',
      'run.chatHint': '在对话里让助手测试当前项目时，测试任务会在当前对话继续执行，不新开对话；侧边栏的生成按钮会新开对话。',
      'run.viewReport': '查看报告',
      'run.viewStdout': '查看完整输出',
      'run.viewStderr': '查看完整错误',
      'history.title': '测试日志与运行记录',
      'history.description': '仅显示当前项目的运行；展开运行可查看错误、完整测试输出和报告。',
      'history.empty': '当前项目还没有运行记录。生成测试、运行现有测试、检查 PR 或检测到本地代码变化来开始。',
      'history.open': '打开对话',
      'history.opening': '正在打开…',
      'history.sessionNotListed': '对话尚未出现在会话列表中，请稍后再试。',
      'history.openFor': '打开对话：{title}',
      'mode.generate': '生成测试',
      'mode.verify': '测试验证',
      'mode.record': '录制回归基线',
      'mode.refresh': '刷新回归期望',
      'type.unit': '单元测试',
      'type.integration': '集成测试',
      'type.api_e2e': 'API E2E',
      'type.browser_e2e': '浏览器 E2E',
      'type.benchmark': '性能基准',
      'type.regression': '回归测试',
      'type.bootstrap': '项目装载',
      'type.project_map': '项目地图',
      'trigger.chat': '对话',
      'trigger.chatInline': '当前对话',
      'trigger.change': '代码变化',
      'trigger.sidebar': '侧边栏',
      'trigger.pr': 'PR #{number}',
      'trigger.auto': '自动',
      'trigger.load': '项目装载',
      'bootstrap.modeGenerate': '生成装载脚本',
      'bootstrap.modeVerify': '执行装载脚本',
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
      'run.integrationDoc': '集成测试文档',
      'run.suiteDoc': '测试文档',
      'run.plan': '测试计划',
      'run.benchmarkMetrics': '基准指标',
      'run.hostVerified': '宿主已独立复跑测试命令',
      'run.command': '命令',
      'run.details': '详情与日志',
      'run.focusLine': '关注点：{focus}',
      'run.stdout': '测试输出',
      'run.stderr': '错误输出',
      'run.reportPath': '运行报告',
      'assets.title': '测试资产',
      'assets.description': '先选择项目；下面只显示该项目的装载脚本、测试用例、测试文档、测试计划、运行报告和覆盖率数据。',
      'assets.empty': '当前项目还没有测试资产。生成或验证测试后，这里会列出装载脚本、测试用例、测试文档、测试计划、报告和覆盖率数据。',
      'assets.projectLabel': '项目',
      'assets.projectHint': '先选择项目，下面只显示该项目的资产。',
      'assets.selectProject': '请先选择一个项目，再查看它的测试资产。',
      'assets.noProjects': '还没有项目。请在「设置」中创建项目后，再查看资产。',
      'assets.goSettings': '去设置',
      'assets.testCases': '测试用例',
      'assets.testDocs': '测试文档',
      'assets.reports': '运行报告',
      'assets.coverage': '覆盖率数据',
      'assets.plan': '测试计划',
      'assets.loaderScripts': '装载脚本',
      'assets.loaderScriptsEmpty': '尚未生成装载脚本',
      'assets.loaderScript': '装载脚本',
      'assets.loaderScriptDescription': '项目环境装配脚本',
      'assets.view': '查看',
      'assets.viewFor': '查看 {name}',
      'assets.viewerTitle': '测试资产查看',
      'assets.close': '关闭',
      'assets.loading': '加载中…',
      'assets.truncated': '文件较大，仅显示前 512 KB。',
      'assets.file': '文件',
      'bootstrap.title': '项目装载',
      'bootstrap.description': '首次装载会生成并保存可复用的环境装配脚本，并自动安装依赖、初始化、启动和验证本地登录。脚本会保留在项目资产中；重新下载源码或环境被删除后会自动复用。',
      'bootstrap.load': '装载项目',
      'bootstrap.loading': '正在启动…',
      'bootstrap.firstLoadHint': '首次点击“装载项目”即可；之后的安装和重复装载会自动进行。需要本地登录时，这里会提示输入账号密码。',
      'bootstrap.generateAgain': '重新生成脚本',
      'bootstrap.execute': '执行装载脚本',
      'bootstrap.retry': '重试执行',
      'bootstrap.retryLogin': '重新输入凭据并重试',
      'bootstrap.loginTitle': '输入本地登录凭据',
      'bootstrap.loginDescription': '装载脚本需要以下凭据。凭据只传给本次运行，不会保存或写入日志。',
      'bootstrap.loginSubmit': '登录并装载',
      'bootstrap.credentialsRequired': '请填写所有必需的凭据。',
      'bootstrap.status.not_loaded': '尚未装载',
      'bootstrap.status.generating': '正在生成装载脚本…',
      'bootstrap.status.script_ready': '脚本已生成，等待执行',
      'bootstrap.status.awaiting_login': '等待登录凭据',
      'bootstrap.status.running': '正在装载…',
      'bootstrap.status.ready': '已装载',
      'bootstrap.status.failed': '装载失败',
      'bootstrap.status.source_missing': '源码目录不存在，等待重新下载',
      'bootstrap.viewScript': '查看装载脚本',
      'bootstrap.scriptPath': '装载脚本：{path}',
      'bootstrap.readyAt': '上次装载：{time}',
      'bootstrap.auto': '重新下载后自动装载',
      'bootstrap.autoPaused': '自动装载已在失败后暂停，请检查错误并重试。',
      'bootstrap.lastError': '失败原因',
      'bootstrap.notes': '脚本说明',
      'bootstrap.scriptMissing': '已保存的装载脚本文件不存在，请重新生成脚本。',
      'bootstrap.loginRequiredHint': '脚本声明了本地登录步骤，请先填写凭据。',
      'bootstrap.runActive': '正在执行项目装载：{title}',
      'bootstrap.generatingRun': '正在生成装载脚本：{title}',
      'bootstrap.noScript': '还没有装载脚本。',
      'bootstrap.autoReuse': '自动复用已启用',
      'bootstrap.autoReuseOff': '自动复用已关闭',
      'bootstrap.loadStarted': '已开始生成项目装载脚本。',
      'bootstrap.executeStarted': '已开始执行装载脚本。',
      'bootstrap.regenerateStarted': '已开始重新生成装载脚本。',
      'bootstrap.regenerateConfirm': '重新生成会替换已保存的装载脚本，并重新建立环境。继续？',
      'bootstrap.regenerateHint': '如项目安装流程发生变化，可重新生成脚本。',
      'bootstrap.scriptAsset': '装载脚本',
      'bootstrap.loginPromptLater': '脚本执行前会在这里提示输入凭据。',
      'cases.managerTitle': '测试用例库',
      'cases.searchLabel': '搜索测试用例',
      'cases.searchPlaceholder': '搜索功能、模块、代码位置或期望输出',
      'cases.groupBy': '分组方式',
      'cases.bySuite': '按测试流程',
      'cases.byModule': '按功能模块',
      'cases.filterLabel': '按测试流程筛选',
      'cases.moduleFilter': '功能模块',
      'cases.allModules': '全部模块',
      'cases.mapModulesGroup': '地图功能模块',
      'cases.otherModulesGroup': '未收录用例模块',
      'cases.moduleEmpty': '该功能模块暂时没有测试用例。',
      'cases.mapTitle': '项目地图（文档树）',
      'cases.mapDescription': '读取源码和项目文档，维护代码结构、功能模块和测试映射。模块留空时，AI 会先读地图再定位；生成地图不会修改生产代码。',
      'cases.mapRead': '读取项目建地图',
      'cases.mapRefresh': '刷新项目地图',
      'cases.mapReading': '正在读取项目…',
      'cases.mapPrompt': '补充说明（可选）',
      'cases.mapPromptPlaceholder': '例如：重点整理新建对话、会话管理和设置模块',
      'cases.mapQueued': '已提交，AI 将在新对话中读取项目并更新地图。',
      'cases.mapModules': '{count} 个模块',
      'cases.mapAreas': '{count} 个区域',
      'cases.mapGaps': '{count} 个模块/区域缺口',
      'cases.mapShow': '查看模块树',
      'cases.mapHide': '收起模块树',
      'cases.mapAreasTitle': '代码区域',
      'cases.mapModulesTitle': '功能模块',
      'cases.mapNoModules': '地图中还没有功能模块。',
      'cases.mapNoAreas': '地图中还没有代码区域。',
      'cases.mapModuleCases': '{count} 个用例',
      'cases.mapUnmappedModules': '{count} 个模块只有用例、未收录在地图',
      'cases.mapUnmappedAreas': '{count} 个代码区域没有关联模块',
      'cases.mapModulesWithoutCases': '{count} 个模块未纳入用例库',
      'cases.mapModulesWithoutAnyCases': '{count} 个模块没有任何可发现的测试',
      'cases.mapDiscoveredTests': '{count} 个已发现测试未纳入用例库',
      'cases.mapStatus.missing': '尚未建立',
      'cases.mapStatus.generating': '正在读取项目',
      'cases.mapStatus.ready': '地图已建立',
      'cases.mapStatus.stale': '源码已变化，建议刷新',
      'cases.mapStatus.error': '地图文件无效或读取失败',
      'cases.mapSourceMissing': '源码目录不存在，当前显示缓存地图。',
      'cases.mapLastError': '上次读取失败：{error}',
      'cases.all': '全部',
      'cases.uncategorized': '未分类',
      'cases.count': '{count} 个用例',
      'cases.empty': '还没有测试用例。可以使用 AI 为某个模块生成，或先运行测试来发现已有用例。',
      'cases.filteredEmpty': '没有符合筛选条件的测试用例。',
      'cases.loading': '正在加载测试用例…',
      'cases.refresh': '刷新',
      'cases.catalogPath': '用例目录：{path}',
      'cases.catalogMissing': '尚未创建 docs/testing/test-cases.json；下面显示自动发现的测试用例，可用 AI 补全功能说明和期望输出。',
      'cases.activeTask': 'AI 正在处理测试用例：{title}',
      'cases.ai': 'AI 生成 / 修改用例',
      'cases.aiTitle': 'AI 生成 / 修改测试用例',
      'cases.aiDescription': '复用现有生成流程更新测试代码、测试文档和用例目录，不会修改生产代码。',
      'cases.aiMode': '操作',
      'cases.aiModeGenerate': '生成 / 补充用例',
      'cases.aiModeModify': '修改选中的用例',
      'cases.aiSuite': '测试流程',
      'cases.aiModule': '功能模块（可选）',
      'cases.aiModulePlaceholder': '可留空，由模型根据代码定位',
      'cases.aiModuleHint': '可输入已有模块或新建模块；留空时由模型查看源码和现有用例后确定。',
      'cases.aiCases': '选择要修改的用例',
      'cases.aiCaseSearch': '搜索要修改的用例',
      'cases.aiCasesEmpty': '该测试流程下没有可选择的用例。',
      'cases.aiPrompt': '给大模型的指令',
      'cases.aiPromptPlaceholder': '例如：测试新建对话功能的浏览器端到端流程；把断言改为验证返回的 JSON。',
      'cases.aiSubmit': '提交',
      'cases.aiWorking': '提交中…',
      'cases.aiCancel': '取消',
      'cases.aiQueued': '已提交，AI 将在新对话中处理。完成后测试用例会自动刷新。',
      'cases.aiNeedPrompt': '请先输入给大模型的指令。',
      'cases.aiNeedCases': '请至少选择一个要修改的用例。',
      'cases.aiLimit': '一次最多修改 {count} 个用例。',
      'cases.aiSelected': '已选择 {count} 个',
      'cases.aiSelectMissing': '选择待补全用例',
      'cases.aiNoMissing': '当前列表中没有说明待补全的用例。',
      'cases.aiMissingPrompt': '为选中的用例补充功能说明、前置条件/步骤和期望输出，并更新 docs/testing/test-cases.json。',
      'cases.codeLocation': '代码位置',
      'cases.testName': '测试名',
      'cases.module': '功能模块',
      'cases.source': '来源',
      'cases.source.generated': '生成',
      'cases.source.manual': '手工',
      'cases.source.imported': '导入',
      'cases.source.discovered': '自动发现',
      'cases.description': '功能说明',
      'cases.logic': '用例逻辑',
      'cases.preconditions': '前置条件',
      'cases.steps': '步骤',
      'cases.expected': '期望输出',
      'cases.tags': '标签',
      'cases.notes': '备注',
      'cases.missingDescription': '尚未填写功能说明，可在 AI 生成 / 修改时补全。',
      'cases.noLogic': '尚未记录用例逻辑、步骤或期望输出。',
      'cases.metadataMissing': '说明待补全',
      'cases.codeMissing': '测试文件不存在',
      'cases.codeUnverified': '未能自动匹配测试声明',
      'cases.missingValue': '未提供',
      'cases.expand': '查看详情',
      'cases.collapse': '收起详情',
      'cases.aiRunning': 'AI 正在处理：{title}',
      'live.active': 'Auto testing：{title}，状态：{status}。',
      'live.finished': 'Auto testing：{title} 已结束，状态：{status}。',
      'api.badResponse': 'Auto testing 返回了无法识别的响应。请刷新页面后重试。',
      'api.requestFailed': 'Auto testing 请求失败（HTTP {status}）。',
      dismiss: '关闭提示',
      stateDir: '状态目录',
      capability: '目前实现了单元测试、集成测试、API E2E、浏览器 E2E、性能基准、覆盖率门禁和回归测试（回放/录制/刷新）。组合测试和会话快照尚未实现。',
      tabsLabel: 'Auto testing 分区',
      'tab.overview': '概览',
      'tab.suites': '套件',
      'tab.timing': '时机',
      'tab.history': '历史',
      'tab.assets': '资产',
      'tab.settings': '设置',
      'overview.attention': '需要处理',
      'overview.recent': '最近运行',
      'overview.noRun': '当前项目还没有运行记录。',
      'overview.manageSuites': '查看套件',
      'overview.configureTiming': '配置时机',
      'overview.unsaved': '有未保存的设置更改。',
      'overview.unsavedAction': '去设置',
      'overview.noProject': '先选择一个项目，或新建项目。',
      'overview.createProject': '新建项目',
      'overview.viewRun': '查看运行',
      'overview.viewAll': '查看全部历史',
      'overview.timing': '自动时机',
      'suites.title': '测试套件',
      'suites.description': '当前项目可运行的测试套件。生成会在新对话或当前对话中编写并验证测试，运行现有测试会直接在本地工作树执行命令。',
      'suites.unit': '单元测试',
      'suites.unitDescription': '在当前本地工作树中生成或运行单元测试。',
      'suites.regression': '回归测试',
      'suites.regressionDescription': '优先复用项目现有确定性回归套件；没有套件时可生成测试和影响面清单。PR 可只运行受影响的核心用例。',
      'suites.regressionConfigureHint': '回归命令、录制/刷新、fixture 目录和影响面清单在「设置 · 回归测试」中维护。',
      'suites.available': '可用',
      'suites.configureHint': '测试命令和覆盖率在「设置」中维护。',
      'suites.commandAuto': '自动识别',
      'suites.futureTitle': '后续测试类型',
      'suites.futureDescription': '以下类型尚未实现，先保留入口，暂不可用。',
      'suites.integration': '集成测试',
      'suites.integrationDescription': '通过真实入口验证模块、服务和依赖之间的协作。',
      'suites.integrationCommandAuto': '自动识别或由计划提供',
      'suites.integrationHint': '生成时先写入集成计划、真实入口和外部边界；宿主会独立复跑集成命令。',
      'suites.integrationNoCoverage': '不套用单元测试覆盖率门禁',
      'suites.e2eApi': 'API E2E',
      'suites.e2eApiDescription': '通过真实 API 或服务入口验证端到端流程。',
      'suites.apiE2eHint': '生成时先写入 API 场景计划；宿主校验场景覆盖和生产源码保护，并独立复跑 API E2E 命令。',
      'suites.apiE2eRequiredEnv': '必需环境变量：{names}',
      'suites.apiE2eNoRequiredEnv': '未配置必需环境变量',
      'suites.noUnitCoverage': '不套用单元测试覆盖率门禁',
      'suites.e2eBrowser': '浏览器 E2E',
      'suites.e2eBrowserDescription': '使用真实浏览器验证用户可见流程。',
      'suites.browserE2eHint': '生成时写入浏览器场景计划；保持真实浏览器和应用组成，只替换不确定的外部边界，宿主会独立复跑。',
      'suites.benchmark': '性能基准',
      'suites.benchmarkDescription': '用固定合成负载和明确预算测量关键路径。',
      'suites.benchmarkHint': '生成时写入负载、采样和预算计划；命令必须在超出预算时失败，宿主会独立复跑。',
      'suites.notImplemented': '尚未实现',
      'timing.title': '触发时机',
      'timing.description': '配置自动检查的开关和间隔；手动触发在「套件」页。',
      'timing.manualTitle': '手动触发',
      'timing.manualDescription': '在「套件」页点击生成或运行按钮，或在对话里要求运行测试。',
      'timing.localTitle': '本地代码变化',
      'timing.localSwitch': '定期检查本地代码变化',
      'timing.prTitle': 'PR 检查',
      'timing.prSwitch': '每个新 PR 提交都运行测试',
      'timing.scope': '适用套件：单元测试、回归测试',
      'timing.enabled': '已开启',
      'timing.disabled': '已关闭',
      'timing.futureTitle': '后续触发方式',
      'timing.futureDescription': '定时触发尚未实现，先保留入口。',
      'timing.schedule': '定时触发',
      'timing.scheduleDescription': '按固定间隔或 cron 运行指定套件。',
      'timing.regression': '回归计划',
      'timing.regressionDescription': '选择套件和测试范围，并基于基线做差异验证。',
      'history.filterLabel': '按状态筛选',
      'history.filter.all': '全部',
      'history.filter.passed': '通过',
      'history.filter.failed': '失败',
      'history.filter.active': '运行中',
      'history.filteredEmpty': '没有符合当前筛选的运行。',
      'assets.tabsLabel': '资产类别',
      'assets.back': '返回资产',
      'assets.categoryEmpty': '该类别暂无资产。',
      'settings.groupLabel': '设置分组',
      'settings.group.project': '项目',
      'settings.group.coverage': '覆盖率',
      'settings.group.regression': '回归测试',
    }

    const en = {
      panel: 'Auto testing',
      title: 'Auto testing',
      subtitle: 'Manage the selected project\'s test suites, trigger timing, runs and test assets.',
      loading: 'Loading…',
      loadFailed: 'Could not load Auto testing state.',
      apiOffline: 'Auto testing could not be reached. Refresh the page or check that the plugin is active.',
      'settings.title': 'Project settings',
      'settings.description': 'Maintain the project directory, GitHub repository, unit/integration/API e2e/browser e2e/benchmark tests, coverage and regression settings.',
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
      'testCommand.hint': 'Used by unit-test generation, direct verification and PR checks. Leave empty to detect the project\'s test command.',
      'integrationCommand.label': 'Integration test command (optional)',
      'integrationCommand.placeholder': 'For example: pytest -q tests/integration',
      'integrationCommand.hint': 'Used by integration verification and generation. Leave empty to detect a test:integration script or a pytest/vitest integration directory.',
      'apiE2eCommand.label': 'API e2e command (optional)',
      'apiE2eCommand.placeholder': 'For example: pytest -q tests/api-e2e',
      'apiE2eCommand.hint': 'Used by API e2e generation and verification. Leave empty to detect test:api-e2e, test:e2e:api, api:e2e, and similar scripts; a bare test:e2e is used when no browser runner is present.',
      'apiE2eRequiredEnv.label': 'Required API environment variables (optional)',
      'apiE2eRequiredEnv.placeholder': 'For example: DEEPSEEK_API_KEY, PROVIDER_KEY',
      'apiE2eRequiredEnv.hint': 'Comma or newline separated. Before an API e2e run starts, the Host checks that these names exist in the environment; values are never read into state.',
      'browserE2eCommand.label': 'Browser e2e command (optional)',
      'browserE2eCommand.placeholder': 'For example: playwright test',
      'browserE2eCommand.hint': 'Used by browser e2e generation and verification. Leave empty to detect test:web, test:browser and similar scripts, or a Playwright/Cypress configuration.',
      'benchmarkCommand.label': 'Benchmark command (optional)',
      'benchmarkCommand.placeholder': 'For example: npm run test:bench',
      'benchmarkCommand.hint': 'Used by benchmark generation and verification. Leave empty to detect test:bench, test:benchmark, benchmark, bench or test:perf scripts.',
      'prWatch.label': 'Test every new PR head',
      'prWatch.description': 'GitHub projects only: polls open pull requests and runs enabled unit tests and regression replay in a detached worktree. Already-open PRs are recorded as a baseline when watching starts; new PRs and new pushes run.',
      'prWatch.note': 'PR checks run enabled unit and regression suites. Regression is replay-only, selects affected core tests when possible, and falls back to full.',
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
      'coverage.enabledDescription': 'Runs the coverage command and parses a machine-readable report (Istanbul JSON, coverage.py JSON or LCOV). A threshold turns it into a gate for unit runs.',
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
      'regression.enabledLabel': 'Enable regression testing',
      'regression.enabledDescription': 'Prefer the project\'s existing deterministic regression suite; when none exists, generate one in a conversation. Replay must use no live API and must not update fixtures.',
      'regression.replayLabel': 'Regression replay command',
      'regression.replayHint': 'Required; deterministic and read-only, exiting non-zero on a mismatch.',
      'regression.recordLabel': 'Record command (optional)',
      'regression.recordHint': 'May call a live model or network and change fixtures; local manual use only.',
      'regression.refreshLabel': 'Refresh command (optional)',
      'regression.refreshHint': 'Rebuilds derived expectations without a live model.',
      'regression.selectLabel': 'Selected-test command template (optional)',
      'regression.selectPlaceholder': 'For example: vitest run {tests}',
      'regression.selectHint': 'Must contain {tests}; PR selection replaces it with the affected test list.',
      'regression.fixtureDirsLabel': 'Fixture directories (comma separated)',
      'regression.fixtureDirsHint': 'Record and refresh may change only these project-relative paths.',
      'regression.manifestLabel': 'Impact manifest',
      'regression.manifestHint': 'Project-relative path; defaults to regression.manifest.json.',
      'regression.runOnPrLabel': 'Run regression replay on PRs',
      'regression.runOnPrDescription': 'Each new PR head first runs full verification; after that the impact manifest selects core tests, and uncertain changes fall back to full.',
      'regression.generate': 'Generate regression tests',
      'regression.run': 'Run regression',
      'regression.record': 'Record baseline',
      'regression.refresh': 'Refresh expectations',
      'regression.generating': 'Starting…',
      'regression.verifying': 'Starting…',
      'regression.recording': 'Starting…',
      'regression.refreshing': 'Starting…',
      'regression.recordConfirm': 'Recording may use a live model or network and change fixtures. Continue?',
      'regression.refreshConfirm': 'Refreshing rewrites expected output. Continue?',
      'regression.confirm': 'Confirm',
      'regression.cancel': 'Cancel',
      'regression.notConfigured': 'No deterministic regression command has been detected. Generate a regression suite to add one.',
      'regression.unavailable': 'Not configured',
      'regression.available': 'Available',
      'regression.verified': 'Full baseline verified',
      'regression.needsVerify': 'Full replay verification needed',
      'regression.audit': 'Write audit: {mode}',
      'regression.full': 'Full replay',
      'regression.selected': 'Affected replay',
      'regression.reason': 'Selection reason: {reason}',
      'regression.selectedTests': 'Selected tests',
      'regression.fixtureChanges': 'Fixture changes',
      'regression.unexpectedChanges': 'Unexpected file changes',
      'regression.unknownChanges': 'Unmapped changes',
      'regression.details': 'Regression scope',
      'regression.recordRequiresFixtures': 'Recording or refreshing requires fixture directories.',
      'projects.title': 'Projects',
      'projects.description': 'Each project keeps its own settings, runs, test assets and test logs. Switch projects to view the matching content.',
      'projects.label': 'Project',
      'projects.new': 'New project…',
      'projects.local': 'Local',
      'projects.github': 'GitHub',
      'projects.empty': 'No projects yet. Enter a local directory in Settings and save to create the first project.',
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
      'run.generateIntegration': 'Generate integration tests',
      'run.verifyIntegration': 'Run existing integration tests',
      'run.generateApiE2e': 'Generate API e2e tests',
      'run.verifyApiE2e': 'Run existing API e2e tests',
      'run.generateBrowserE2e': 'Generate browser e2e tests',
      'run.verifyBrowserE2e': 'Run existing browser e2e tests',
      'run.generateBenchmark': 'Generate performance benchmarks',
      'run.verifyBenchmark': 'Run existing benchmarks',
      'run.failed': 'Could not start the run.',
      'run.noProject': 'Select or create a project directory first.',
      'run.dirty': 'Save the project settings first.',
      'run.active': 'Active run',
      'run.progress': 'Test run',
      'run.queuedCount': '{count} more queued',
      'run.chatHint': 'When you ask the assistant in chat to test the current project, the task continues in that conversation without opening a new one. The sidebar Generate button still opens a new conversation.',
      'run.viewReport': 'View report',
      'run.viewStdout': 'View full output',
      'run.viewStderr': 'View full error',
      'history.title': 'Test logs and runs',
      'history.description': 'Only the current project\'s runs are shown. Expand a run to see errors, full test output and the report.',
      'history.empty': 'This project has no runs yet. Generate tests, run existing tests, check a pull request or detect local code changes to start one.',
      'history.open': 'Open conversation',
      'history.opening': 'Opening…',
      'history.sessionNotListed': 'The conversation is not in the session list yet. Try again in a moment.',
      'history.openFor': 'Open conversation: {title}',
      'mode.generate': 'Generated tests',
      'mode.verify': 'Verification',
      'mode.record': 'Record regression baseline',
      'mode.refresh': 'Refresh regression expectations',
      'type.unit': 'Unit tests',
      'type.integration': 'Integration tests',
      'type.api_e2e': 'API e2e',
      'type.browser_e2e': 'Browser e2e',
      'type.benchmark': 'Performance benchmarks',
      'type.regression': 'Regression tests',
      'type.bootstrap': 'Project load',
      'type.project_map': 'Project map',
      'trigger.chat': 'Conversation',
      'trigger.chatInline': 'This conversation',
      'trigger.change': 'Code change',
      'trigger.sidebar': 'Sidebar',
      'trigger.pr': 'PR #{number}',
      'trigger.auto': 'Auto',
      'trigger.load': 'Project load',
      'bootstrap.modeGenerate': 'Generate loader script',
      'bootstrap.modeVerify': 'Run loader script',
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
      'run.integrationDoc': 'Integration test document',
      'run.suiteDoc': 'Test document',
      'run.plan': 'Test plan',
      'run.benchmarkMetrics': 'Benchmark metrics',
      'run.hostVerified': 'Host independently reran the test command',
      'run.command': 'Command',
      'run.details': 'Details and logs',
      'run.focusLine': 'Focus: {focus}',
      'run.stdout': 'Test output',
      'run.stderr': 'Error output',
      'run.reportPath': 'Run report',
      'assets.title': 'Test assets',
      'assets.description': 'Select a project first; below you will see only that project\'s loader script, test cases, documents, plans, run reports and coverage data.',
      'assets.empty': 'This project has no test assets yet. The loader script, test cases, documents, plans, reports and coverage data will appear here after generation or verification.',
      'assets.projectLabel': 'Project',
      'assets.projectHint': 'Select a project to see its assets below.',
      'assets.selectProject': 'Select a project first to view its test assets.',
      'assets.noProjects': 'There are no projects yet. Create one in Settings, then return to Assets.',
      'assets.goSettings': 'Go to Settings',
      'assets.testCases': 'Test cases',
      'assets.testDocs': 'Test documents',
      'assets.reports': 'Run reports',
      'assets.coverage': 'Coverage data',
      'assets.plan': 'Test plans',
      'assets.loaderScripts': 'Loader script',
      'assets.loaderScriptsEmpty': 'No loader script yet',
      'assets.loaderScript': 'Loader script',
      'assets.loaderScriptDescription': 'Project environment bootstrap script',
      'assets.view': 'View',
      'assets.viewFor': 'View {name}',
      'assets.viewerTitle': 'Test asset viewer',
      'assets.close': 'Close',
      'assets.loading': 'Loading…',
      'assets.truncated': 'The file is large; only the first 512 KB is shown.',
      'assets.file': 'File',
      'bootstrap.title': 'Project loading',
      'bootstrap.description': 'The first load generates and stores a reusable environment bootstrap script, then installs dependencies, initializes, starts and verifies local login automatically. The script remains a project asset and is reused after the checkout or local environment is deleted.',
      'bootstrap.load': 'Load project',
      'bootstrap.loading': 'Starting…',
      'bootstrap.firstLoadHint': 'Click "Load project" once; installation and later reloads proceed automatically. When local login is needed, the form here prompts for the account and password.',
      'bootstrap.generateAgain': 'Regenerate script',
      'bootstrap.execute': 'Run loader script',
      'bootstrap.retry': 'Retry',
      'bootstrap.retryLogin': 'Retry with credentials',
      'bootstrap.loginTitle': 'Enter local login credentials',
      'bootstrap.loginDescription': 'The loader script needs the credentials below. They are passed only to this run and are never saved or written to logs.',
      'bootstrap.loginSubmit': 'Log in and load',
      'bootstrap.credentialsRequired': 'Fill in all required credentials.',
      'bootstrap.status.not_loaded': 'Not loaded',
      'bootstrap.status.generating': 'Generating loader script…',
      'bootstrap.status.script_ready': 'Script ready to run',
      'bootstrap.status.awaiting_login': 'Waiting for login credentials',
      'bootstrap.status.running': 'Loading…',
      'bootstrap.status.ready': 'Loaded',
      'bootstrap.status.failed': 'Loading failed',
      'bootstrap.status.source_missing': 'Checkout is missing; waiting for download',
      'bootstrap.viewScript': 'View loader script',
      'bootstrap.scriptPath': 'Loader script: {path}',
      'bootstrap.readyAt': 'Loaded {time}',
      'bootstrap.auto': 'Load automatically after re-download',
      'bootstrap.autoPaused': 'Automatic loading paused after a failure. Review the error and retry.',
      'bootstrap.lastError': 'Error',
      'bootstrap.notes': 'Script notes',
      'bootstrap.scriptMissing': 'The saved loader script file is missing. Regenerate the script.',
      'bootstrap.loginRequiredHint': 'This loader declares a local login step. Enter credentials first.',
      'bootstrap.runActive': 'Running project loader: {title}',
      'bootstrap.generatingRun': 'Generating loader script: {title}',
      'bootstrap.noScript': 'No loader script yet.',
      'bootstrap.autoReuse': 'Automatic reuse is enabled',
      'bootstrap.autoReuseOff': 'Automatic reuse is off',
      'bootstrap.loadStarted': 'Loader generation started.',
      'bootstrap.executeStarted': 'Loader script execution started.',
      'bootstrap.regenerateStarted': 'Loader script regeneration started.',
      'bootstrap.regenerateConfirm': 'Regenerating replaces the saved loader script and rebuilds the environment. Continue?',
      'bootstrap.regenerateHint': 'Regenerate if the project installation flow changed.',
      'bootstrap.scriptAsset': 'Loader script',
      'bootstrap.loginPromptLater': 'A credential prompt appears here before the script runs.',
      'cases.managerTitle': 'Test-case library',
      'cases.searchLabel': 'Search test cases',
      'cases.searchPlaceholder': 'Search descriptions, modules, code locations or expected results',
      'cases.groupBy': 'Group by',
      'cases.bySuite': 'By test suite',
      'cases.byModule': 'By functional module',
      'cases.filterLabel': 'Filter by test suite',
      'cases.moduleFilter': 'Functional module',
      'cases.allModules': 'All modules',
      'cases.mapModulesGroup': 'Map modules',
      'cases.otherModulesGroup': 'Case-only modules',
      'cases.moduleEmpty': 'This functional module has no test cases yet.',
      'cases.mapTitle': 'Project map (document tree)',
      'cases.mapDescription': 'Reads source and project docs to maintain code structure, functional modules and their test mapping. With no module entered, AI reads this map before locating code; building the map does not modify production code.',
      'cases.mapRead': 'Read project and build map',
      'cases.mapRefresh': 'Refresh project map',
      'cases.mapReading': 'Reading project…',
      'cases.mapPrompt': 'Additional instruction (optional)',
      'cases.mapPromptPlaceholder': 'For example: focus on new-conversation, session management and settings modules',
      'cases.mapQueued': 'Submitted. AI will read the project and update the map in a new conversation.',
      'cases.mapModules': '{count} modules',
      'cases.mapAreas': '{count} areas',
      'cases.mapGaps': '{count} module/area gaps',
      'cases.mapShow': 'Show module tree',
      'cases.mapHide': 'Hide module tree',
      'cases.mapAreasTitle': 'Code areas',
      'cases.mapModulesTitle': 'Functional modules',
      'cases.mapNoModules': 'The map has no functional modules yet.',
      'cases.mapNoAreas': 'The map has no code areas yet.',
      'cases.mapModuleCases': '{count} cases',
      'cases.mapUnmappedModules': '{count} case modules are not in the map',
      'cases.mapUnmappedAreas': '{count} code areas have no mapped module',
      'cases.mapModulesWithoutCases': '{count} modules have no catalog cases',
      'cases.mapModulesWithoutAnyCases': '{count} modules have no discoverable tests',
      'cases.mapDiscoveredTests': '{count} discovered tests are not in the catalog',
      'cases.mapStatus.missing': 'Not built yet',
      'cases.mapStatus.generating': 'Reading project',
      'cases.mapStatus.ready': 'Map is ready',
      'cases.mapStatus.stale': 'Source changed; refresh recommended',
      'cases.mapStatus.error': 'Map file is invalid or unreadable',
      'cases.mapSourceMissing': 'The source directory is missing; showing the cached map.',
      'cases.mapLastError': 'Last read failed: {error}',
      'cases.all': 'All',
      'cases.uncategorized': 'Uncategorized',
      'cases.count': '{count} cases',
      'cases.empty': 'No test cases yet. Ask AI to generate some for a module, or run tests to discover existing cases.',
      'cases.filteredEmpty': 'No test cases match the current filter.',
      'cases.loading': 'Loading test cases…',
      'cases.refresh': 'Refresh',
      'cases.catalogPath': 'Catalog: {path}',
      'cases.catalogMissing': 'docs/testing/test-cases.json has not been created yet; discovered tests are shown below. Use AI to add descriptions and expected results.',
      'cases.activeTask': 'AI is working on test cases: {title}',
      'cases.ai': 'Generate / modify with AI',
      'cases.aiTitle': 'Generate or modify test cases with AI',
      'cases.aiDescription': 'Uses the existing generation flow to update tests, docs and the catalog; production code is protected.',
      'cases.aiMode': 'Action',
      'cases.aiModeGenerate': 'Generate / enrich',
      'cases.aiModeModify': 'Modify selected cases',
      'cases.aiSuite': 'Test suite',
      'cases.aiModule': 'Functional module (optional)',
      'cases.aiModulePlaceholder': 'Leave blank for the model to locate it',
      'cases.aiModuleHint': 'Enter an existing or new module, or leave blank for the model to infer it from the source and existing cases.',
      'cases.aiCases': 'Select cases to modify',
      'cases.aiCaseSearch': 'Search cases to modify',
      'cases.aiCasesEmpty': 'This suite has no selectable cases.',
      'cases.aiPrompt': 'Instruction for the model',
      'cases.aiPromptPlaceholder': 'For example: test the browser flow for a new conversation; change the assertion to check the returned JSON.',
      'cases.aiSubmit': 'Submit',
      'cases.aiWorking': 'Submitting…',
      'cases.aiCancel': 'Cancel',
      'cases.aiQueued': 'Submitted; AI will work in a new conversation. Cases refresh automatically when it finishes.',
      'cases.aiNeedPrompt': 'Enter an instruction for the model first.',
      'cases.aiNeedCases': 'Select at least one case to modify.',
      'cases.aiLimit': 'A task can modify at most {count} cases.',
      'cases.aiSelected': '{count} selected',
      'cases.aiSelectMissing': 'Select missing-case metadata',
      'cases.aiNoMissing': 'No cases in this list are missing descriptions.',
      'cases.aiMissingPrompt': 'Add function descriptions, preconditions/steps and expected results to the selected cases, and update docs/testing/test-cases.json.',
      'cases.codeLocation': 'Code location',
      'cases.testName': 'Test name',
      'cases.module': 'Functional module',
      'cases.source': 'Source',
      'cases.source.generated': 'Generated',
      'cases.source.manual': 'Manual',
      'cases.source.imported': 'Imported',
      'cases.source.discovered': 'Discovered',
      'cases.description': 'What it protects',
      'cases.logic': 'Test logic',
      'cases.preconditions': 'Preconditions',
      'cases.steps': 'Steps',
      'cases.expected': 'Expected result',
      'cases.tags': 'Tags',
      'cases.notes': 'Notes',
      'cases.missingDescription': 'No description yet; ask AI to add one.',
      'cases.noLogic': 'Test logic, steps and expected result are not recorded yet.',
      'cases.metadataMissing': 'Description missing',
      'cases.codeMissing': 'Test file not found',
      'cases.codeUnverified': 'Could not match a test declaration',
      'cases.missingValue': 'Not provided',
      'cases.expand': 'Show details',
      'cases.collapse': 'Hide details',
      'cases.aiRunning': 'AI is working: {title}',
      'live.active': 'Auto testing: {title} is {status}.',
      'live.finished': 'Auto testing: {title} finished with status {status}.',
      'api.badResponse': 'Auto testing returned an unexpected response. Reload the page and try again.',
      'api.requestFailed': 'Auto testing request failed (HTTP {status}).',
      dismiss: 'Dismiss',
      stateDir: 'State directory',
      capability: 'Unit tests, integration tests, API e2e, browser e2e, performance benchmarks, coverage gating and regression testing (replay, record, refresh) are implemented. Combination and session snapshot suites are not implemented yet.',
      tabsLabel: 'Auto testing sections',
      'tab.overview': 'Overview',
      'tab.suites': 'Suites',
      'tab.timing': 'Timing',
      'tab.history': 'History',
      'tab.assets': 'Assets',
      'tab.settings': 'Settings',
      'overview.attention': 'Needs attention',
      'overview.recent': 'Recent runs',
      'overview.noRun': 'This project has no runs yet.',
      'overview.manageSuites': 'View suites',
      'overview.configureTiming': 'Configure timing',
      'overview.unsaved': 'There are unsaved settings changes.',
      'overview.unsavedAction': 'Go to settings',
      'overview.noProject': 'Select a project first, or create one.',
      'overview.createProject': 'Create project',
      'overview.viewRun': 'View run',
      'overview.viewAll': 'View all history',
      'overview.timing': 'Automatic timing',
      'suites.title': 'Test suites',
      'suites.description': 'Test suites runnable for this project. Generation writes and verifies tests in a new or current conversation; Run existing executes the saved command in the local working tree.',
      'suites.unit': 'Unit tests',
      'suites.unitDescription': 'Generate or run unit tests in the current local working tree.',
      'suites.regression': 'Regression tests',
      'suites.regressionDescription': 'Prefer the project\'s existing deterministic regression suite. When none exists, generate tests and an impact manifest. PR runs can select only affected core tests.',
      'suites.regressionConfigureHint': 'Regression commands, recording/refresh, fixture directories and the impact manifest live in Settings → Regression.',
      'suites.available': 'Available',
      'suites.configureHint': 'The test command and coverage are configured in Settings.',
      'suites.commandAuto': 'Auto-detected',
      'suites.futureTitle': 'Later test types',
      'suites.futureDescription': 'These types are not implemented yet; the entries are reserved and disabled.',
      'suites.integration': 'Integration tests',
      'suites.integrationDescription': 'Verify collaboration between modules, services and dependencies through their real entry points.',
      'suites.integrationCommandAuto': 'Detected or supplied by the plan',
      'suites.integrationHint': 'Generation writes an integration plan with the real entry and external boundaries; the Host reruns the integration command independently.',
      'suites.integrationNoCoverage': 'Unit coverage gate not applied',
      'suites.e2eApi': 'API e2e',
      'suites.e2eApiDescription': 'Verify end-to-end flows through the real API or service entry.',
      'suites.apiE2eHint': 'Generation writes an API scenario plan; the Host checks scenario coverage, guards production sources and independently reruns the API e2e command.',
      'suites.apiE2eRequiredEnv': 'Required env: {names}',
      'suites.apiE2eNoRequiredEnv': 'No required environment variables',
      'suites.noUnitCoverage': 'Unit coverage gate not applied',
      'suites.e2eBrowser': 'Browser e2e',
      'suites.e2eBrowserDescription': 'Verify user-visible flows in a real browser.',
      'suites.browserE2eHint': 'Generation writes a browser scenario plan; keep the browser and app composition real, replace only nondeterministic external boundaries, and the Host reruns the command.',
      'suites.benchmark': 'Performance benchmarks',
      'suites.benchmarkDescription': 'Measure critical paths with fixed synthetic workloads and explicit budgets.',
      'suites.benchmarkHint': 'Generation writes a workload, sampling and budget plan; the command must fail when a budget is exceeded, and the Host reruns it.',
      'suites.notImplemented': 'Not implemented',
      'timing.title': 'Trigger timing',
      'timing.description': 'Configure automatic checks and intervals. Manual runs live in Suites.',
      'timing.manualTitle': 'Manual triggers',
      'timing.manualDescription': 'Use the generate or run buttons in Suites, or ask for tests in a conversation.',
      'timing.localTitle': 'Local code changes',
      'timing.localSwitch': 'Periodically check local code changes',
      'timing.prTitle': 'PR checks',
      'timing.prSwitch': 'Test every new PR head',
      'timing.scope': 'Suites: Unit tests, regression tests',
      'timing.enabled': 'On',
      'timing.disabled': 'Off',
      'timing.futureTitle': 'Later trigger types',
      'timing.futureDescription': 'Scheduled triggers are not implemented yet; the entry is reserved.',
      'timing.schedule': 'Scheduled trigger',
      'timing.scheduleDescription': 'Run selected suites on an interval or cron schedule.',
      'timing.regression': 'Regression plans',
      'timing.regressionDescription': 'Select suites and test scope, then verify changes against a baseline.',
      'history.filterLabel': 'Filter by status',
      'history.filter.all': 'All',
      'history.filter.passed': 'Passed',
      'history.filter.failed': 'Failed',
      'history.filter.active': 'Active',
      'history.filteredEmpty': 'No runs match the current filter.',
      'assets.tabsLabel': 'Asset categories',
      'assets.back': 'Back to assets',
      'assets.categoryEmpty': 'No assets in this category.',
      'settings.groupLabel': 'Settings groups',
      'settings.group.project': 'Project',
      'settings.group.coverage': 'Coverage',
      'settings.group.regression': 'Regression',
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
.at-assets-gate { display: flex; flex-direction: column; gap: 8px; }
.at-asset-project { gap: 8px; padding: 14px 18px; }
.at-asset-project .at-select { max-width: 440px; }
.at-bootstrap { gap: 10px; }
.at-bootstrap-head { display: flex; align-items: flex-start; justify-content: space-between; gap: 12px; flex-wrap: wrap; }
.at-bootstrap-copy { display: flex; flex-direction: column; gap: 4px; min-width: 0; max-width: 72ch; }
.at-bootstrap-status { display: inline-flex; align-items: center; gap: 6px; flex: none; font-size: 12px; line-height: 18px; color: var(--dsw-alias-label-tertiary, var(--dsw-alias-label-secondary)); }
.at-bootstrap-active { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 8px; padding: 8px 10px; border: 0.5px solid var(--dsw-alias-border-l3, var(--dsw-alias-border-l2)); border-radius: 10px; background: var(--dsw-alias-bg-layer-2); font-size: 12px; line-height: 18px; color: var(--dsw-alias-label-secondary); overflow-wrap: anywhere; }
.at-bootstrap-script { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 10px; padding: 8px 10px; border: 0.5px solid var(--dsw-alias-border-l3, var(--dsw-alias-border-l2)); border-radius: 10px; background: var(--dsw-alias-bg-layer-2); }
.at-bootstrap-script-info { display: flex; flex-direction: column; gap: 2px; min-width: 0; }
.at-bootstrap-script-label { font-size: 12px; line-height: 18px; color: var(--dsw-alias-label-tertiary, var(--dsw-alias-label-secondary)); }
.at-bootstrap-login { display: flex; flex-direction: column; gap: 10px; padding: 12px; border: 0.5px solid var(--dsw-alias-border-l3, var(--dsw-alias-border-l2)); border-radius: 12px; background: var(--dsw-alias-bg-layer-2); }
.at-bootstrap-login h3 { margin: 0; font-size: 13px; line-height: 20px; font-weight: 600; }
.at-bootstrap-error, .at-bootstrap-notes { display: flex; flex-direction: column; gap: 4px; min-width: 0; }
.at-bootstrap .at-pre { max-height: 180px; }
.at-bootstrap-script .at-code { overflow-wrap: anywhere; }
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
/* Tabbed panel layout. */
.at-page { display: flex; flex-direction: column; height: 100%; overflow: hidden; padding: 0; }
.at-shell { box-sizing: border-box; width: 100%; max-width: 960px; flex: 1; min-height: 0; margin: 0 auto; padding: 28px clamp(16px, 4vw, 48px) 0; display: flex; flex-direction: column; }
.at-top { flex: none; display: flex; flex-direction: column; gap: 12px; }
.at-scroll { flex: 1; min-height: 0; overflow: auto; scrollbar-gutter: stable; padding: 20px 0 48px; }
.at-page-content { display: flex; flex-direction: column; gap: 24px; min-width: 0; }
.at-header { align-items: flex-start; justify-content: space-between; gap: 12px 16px; flex-wrap: wrap; }
.at-header-main { display: flex; align-items: flex-start; gap: 12px; min-width: 0; flex: 1 1 320px; }
.at-header-copy { min-width: 0; }
.at-subtitle { max-width: 60ch; }
.at-project { display: flex; align-items: center; gap: 8px; min-width: 0; flex: 0 1 auto; }
.at-project label { flex: none; font-size: 12px; line-height: 18px; color: var(--dsw-alias-label-tertiary, var(--dsw-alias-label-secondary)); }
.at-project .at-select { width: min(340px, 46vw); min-width: 0; }
.at-tabs { flex: none; display: flex; align-items: flex-end; gap: 20px; overflow-x: auto; border-bottom: 0.5px solid var(--dsw-alias-border-l3, var(--dsw-alias-border-l2)); padding: 0; scrollbar-width: thin; }
.at-tab { flex: none; height: 34px; padding: 0 2px; border: 0; border-radius: 0; background: none; color: var(--dsw-alias-label-tertiary, var(--dsw-alias-label-secondary)); font: inherit; font-size: 14px; line-height: 20px; white-space: nowrap; cursor: pointer; }
.at-tab:hover { color: var(--dsw-alias-label-primary); }
.at-tab[aria-selected='true'] { color: var(--dsw-alias-label-primary); font-weight: 500; box-shadow: inset 0 -1.5px 0 var(--dsw-alias-label-primary); }
.at-tab:focus-visible { outline: 2px solid var(--dsw-alias-brand-primary); outline-offset: -2px; border-radius: 4px; }
.at-alerts { position: static; background: transparent; padding: 0; }
.at-page-head { display: flex; flex-direction: column; gap: 4px; }
.at-page-head h2 { margin: 0; font-size: 20px; line-height: 28px; font-weight: 600; letter-spacing: -0.01em; }
.at-page-head p { margin: 0; max-width: 72ch; font-size: 13px; line-height: 20px; color: var(--dsw-alias-label-secondary); }
.at-section { display: flex; flex-direction: column; gap: 8px; min-width: 0; }
.at-section-head { display: flex; flex-wrap: wrap; align-items: baseline; gap: 8px; min-width: 0; }
.at-section-head h2 { margin: 0; font-size: 13px; line-height: 20px; font-weight: 600; color: var(--dsw-alias-label-secondary); }
.at-section p { margin: 0; font-size: 13px; line-height: 20px; color: var(--dsw-alias-label-secondary); }
.at-section-actions { margin-left: auto; display: flex; flex-wrap: wrap; gap: 8px; }
.at-filter { display: flex; flex-wrap: wrap; gap: 6px; }
.at-segments { align-self: flex-start; display: inline-flex; flex-wrap: wrap; gap: 2px; max-width: 100%; padding: 3px; border-radius: 9px; background: var(--dsw-alias-interactive-bg-hover, var(--dsw-alias-bg-layer-2)); }
.at-segment { height: 28px; padding: 0 12px; border: 0; border-radius: 7px; background: transparent; color: var(--dsw-alias-label-secondary); font: inherit; font-size: 13px; line-height: 20px; font-weight: 500; white-space: nowrap; cursor: pointer; }
.at-segment:hover { color: var(--dsw-alias-label-primary); }
.at-segment[aria-pressed='true'] { color: var(--dsw-alias-label-primary); background: var(--dsw-alias-bg-layer-1); }
.at-segment:focus-visible { outline: 2px solid var(--dsw-alias-brand-primary); outline-offset: -2px; }
.at-kv { display: grid; grid-template-columns: minmax(88px, 120px) minmax(0, 1fr); gap: 4px 12px; align-items: baseline; min-width: 0; }
.at-kv-label { font-size: 12px; line-height: 18px; color: var(--dsw-alias-label-tertiary, var(--dsw-alias-label-secondary)); }
.at-issue { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 8px 12px; padding: 8px 10px; border: 0.5px solid var(--dsw-alias-border-l3, var(--dsw-alias-border-l2)); border-radius: 10px; }
.at-issue p { flex: 1 1 200px; margin: 0; font-size: 12px; line-height: 18px; color: var(--dsw-alias-label-secondary); overflow-wrap: anywhere; }
.at-suite { padding: 16px; border-radius: 14px; }
.at-suite-head { display: flex; flex-wrap: wrap; align-items: flex-start; justify-content: space-between; gap: 8px 12px; }
.at-suite-info { display: flex; flex-direction: column; gap: 2px; min-width: 0; flex: 1 1 auto; }
.at-suite-info h2 { margin: 0; font-size: 15px; line-height: 22px; font-weight: 600; }
.at-suite-meta { display: flex; flex-wrap: wrap; gap: 4px 12px; min-width: 0; font-size: 12px; line-height: 18px; color: var(--dsw-alias-label-tertiary, var(--dsw-alias-label-secondary)); }
.at-tag { display: inline-flex; align-items: center; align-self: flex-start; flex: none; padding: 0 7px; border-radius: 999px; background: var(--dsw-alias-bg-module-platform, var(--dsw-alias-bg-layer-2)); color: var(--dsw-alias-label-tertiary, var(--dsw-alias-label-secondary)); font-size: 11px; line-height: 18px; white-space: nowrap; }
.at-future-list { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 8px; }
.at-future-item { display: flex; align-items: flex-start; justify-content: space-between; gap: 10px; padding: 10px 12px; border: 0.5px dashed var(--dsw-alias-border-l3, var(--dsw-alias-border-l2)); border-radius: 10px; opacity: 0.72; }
.at-future-info { display: flex; flex-direction: column; gap: 2px; min-width: 0; }
.at-future-info strong { font-size: 13px; line-height: 20px; font-weight: 500; }
.at-future-info p { margin: 0; font-size: 12px; line-height: 18px; color: var(--dsw-alias-label-tertiary, var(--dsw-alias-label-secondary)); }
.at-suite-line { display: flex; flex-wrap: wrap; align-items: flex-start; justify-content: space-between; gap: 8px 12px; padding: 10px 12px; border: 0.5px solid var(--dsw-alias-border-l3, var(--dsw-alias-border-l2)); border-radius: 10px; background: var(--dsw-alias-bg-layer-1); }
.at-suite-line .at-suite-info strong { font-size: 13px; line-height: 20px; font-weight: 500; }
.at-suite-line .at-status { display: inline-flex; align-items: center; gap: 6px; flex: none; }
.at-scope { margin: 0; font-size: 12px; line-height: 18px; color: var(--dsw-alias-label-tertiary, var(--dsw-alias-label-secondary)); }
.at-savebar { position: sticky; bottom: 0; z-index: 2; display: flex; flex-wrap: wrap; align-items: center; justify-content: flex-end; gap: 8px; padding: 12px 0; border-top: 0.5px solid var(--dsw-alias-border-l2); background: var(--dsw-alias-bg-base); }
.at-savebar .at-status { margin-right: auto; }
.at-settings { display: grid; grid-template-columns: 140px minmax(0, 1fr); gap: 24px; align-items: start; min-width: 0; }
.at-settings-nav { position: sticky; top: 0; display: flex; flex-direction: column; gap: 2px; }
.at-settings-link { padding: 6px 10px; border: 0; border-radius: 8px; background: none; color: var(--dsw-alias-label-secondary); font: inherit; font-size: 14px; text-align: left; cursor: pointer; }
.at-settings-link:hover { color: var(--dsw-alias-label-primary); }
.at-settings-link[aria-current='page'] { background: var(--dsw-alias-bg-module-platform, var(--dsw-alias-bg-layer-2)); color: var(--dsw-alias-label-primary); font-weight: 500; }
.at-settings-link:focus-visible { outline: 2px solid var(--dsw-alias-brand-primary); outline-offset: 2px; }
.at-settings-body { display: flex; flex-direction: column; gap: 14px; min-width: 0; }
.at-settings-body h2 { margin: 0; font-size: 15px; line-height: 22px; font-weight: 600; }
.at-run-toggle { display: flex; flex-direction: column; gap: 6px; width: 100%; padding: 0; border: 0; background: none; color: inherit; font: inherit; text-align: left; cursor: pointer; }
.at-run-toggle:hover .at-run-title { text-decoration: underline; text-underline-offset: 2px; }
.at-run-toggle:focus-visible { outline: 2px solid var(--dsw-alias-brand-primary); outline-offset: 2px; border-radius: 6px; }
.at-run-detail { display: flex; flex-direction: column; gap: 6px; min-width: 0; padding-bottom: 2px; }
[data-platform='darwin'] .at-shell { padding-top: calc(28px + var(--dsh-frame-top-clearance, 0px)); }
@media (max-width: 640px) {
  .at-shell { padding: 20px 14px 0; }
  .at-scroll { padding: 16px 0 32px; }
  .at-header-main { flex-basis: 100%; }
  .at-project { width: 100%; }
  .at-project .at-select { flex: 1 1 auto; width: auto; }
  .at-page-head h2 { font-size: 17px; line-height: 24px; }
  .at-tab { font-size: 13px; }
  .at-kv { grid-template-columns: 1fr; gap: 2px; }
  .at-settings { grid-template-columns: 1fr; gap: 12px; }
  .at-settings-nav { position: static; flex-direction: row; flex-wrap: wrap; }
}
/* Managed test-case library. */
.at-case-manager { gap: 12px; }
.at-case-manager-head { display: flex; flex-wrap: wrap; align-items: flex-start; justify-content: space-between; gap: 10px; }
.at-case-manager-title { display: flex; flex-direction: column; gap: 3px; min-width: 0; }
.at-case-manager-title h2 { margin: 0; font-size: 14px; line-height: 20px; font-weight: 600; }
.at-case-manager-title p { margin: 0; font-size: 12px; line-height: 18px; color: var(--dsw-alias-label-secondary); }
.at-case-body { display: flex; flex-direction: column; gap: 14px; min-width: 0; }
.at-case-toolbar { display: flex; flex-direction: column; gap: 10px; }
.at-case-filters { display: flex; flex-wrap: wrap; gap: 5px; }
.at-case-filter { min-height: 28px; padding: 0 10px; border: 0.5px solid var(--dsw-alias-border-l3, var(--dsw-alias-border-l2)); border-radius: 999px; background: transparent; color: var(--dsw-alias-label-secondary); font: inherit; font-size: 12px; line-height: 18px; white-space: nowrap; cursor: pointer; }
.at-case-filter:hover { color: var(--dsw-alias-label-primary); background: var(--dsw-alias-interactive-bg-hover, var(--dsw-alias-bg-layer-2)); }
.at-case-filter[aria-pressed='true'] { color: var(--dsw-alias-brand-primary); border-color: color-mix(in srgb, var(--dsw-alias-brand-primary) 45%, transparent); background: color-mix(in srgb, var(--dsw-alias-brand-primary) 8%, transparent); }
.at-case-filter:focus-visible { outline: 2px solid var(--dsw-alias-brand-primary); outline-offset: 2px; }
.at-case-tools { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }
.at-case-search { flex: 1 1 230px; max-width: 360px; height: 34px; }
.at-case-tools .at-segments { align-self: center; }
.at-case-groups { display: flex; flex-direction: column; gap: 18px; min-width: 0; }
.at-case-group { display: flex; flex-direction: column; gap: 9px; min-width: 0; }
.at-case-group-head { display: flex; align-items: baseline; justify-content: space-between; gap: 8px; padding-bottom: 5px; border-bottom: 0.5px solid var(--dsw-alias-border-l2); }
.at-case-group-head h3 { margin: 0; font-size: 14px; line-height: 20px; font-weight: 600; }
.at-case-group-head span, .at-case-subgroup-head span { color: var(--dsw-alias-label-tertiary, var(--dsw-alias-label-secondary)); font-size: 11px; line-height: 18px; }
.at-case-subgroup { display: flex; flex-direction: column; gap: 2px; min-width: 0; }
.at-case-subgroup-head { display: flex; align-items: baseline; justify-content: space-between; gap: 8px; padding: 4px 2px 0; }
.at-case-subgroup-head h4 { margin: 0; font-size: 12px; line-height: 18px; font-weight: 500; color: var(--dsw-alias-label-secondary); }
.at-case-list { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; min-width: 0; }
.at-case-item { min-width: 0; border-top: 0.5px solid var(--dsw-alias-border-l2); }
.at-case-item:first-child { border-top: 0; }
.at-case-toggle { display: flex; align-items: flex-start; gap: 10px; width: 100%; padding: 10px 2px; border: 0; border-radius: 8px; background: transparent; color: inherit; font: inherit; text-align: left; cursor: pointer; }
.at-case-toggle:hover { background: var(--dsw-alias-interactive-bg-hover, var(--dsw-alias-bg-layer-2)); }
.at-case-toggle:focus-visible { outline: 2px solid var(--dsw-alias-brand-primary); outline-offset: -2px; }
.at-case-main { display: flex; flex-direction: column; gap: 2px; flex: 1; min-width: 0; }
.at-case-title-row { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; min-width: 0; }
.at-case-name { font-size: 13px; line-height: 20px; font-weight: 500; overflow-wrap: anywhere; }
.at-case-summary { font-size: 12px; line-height: 18px; color: var(--dsw-alias-label-secondary); overflow-wrap: anywhere; }
.at-case-chevron { flex: none; margin-top: 3px; color: var(--dsw-alias-label-tertiary, var(--dsw-alias-label-secondary)); transition: transform 120ms ease; }
.at-case-chevron[data-open='true'] { transform: rotate(90deg); }
.at-case-badge { display: inline-flex; align-items: center; padding: 0 6px; border-radius: 999px; font-size: 11px; line-height: 18px; white-space: nowrap; }
.at-case-badge-warn { color: var(--dsw-alias-state-warn-primary, var(--dsw-alias-label-secondary)); background: var(--dsw-alias-bg-module-platform, var(--dsw-alias-bg-layer-2)); }
.at-case-detail { display: flex; flex-direction: column; gap: 11px; margin: 0 0 10px 26px; padding: 12px; border: 0.5px solid var(--dsw-alias-border-l3, var(--dsw-alias-border-l2)); border-radius: 12px; background: var(--dsw-alias-bg-layer-2); }
.at-case-detail-grid { display: grid; grid-template-columns: minmax(76px, 104px) minmax(0, 1fr); gap: 5px 12px; align-items: baseline; min-width: 0; }
.at-case-detail-label { color: var(--dsw-alias-label-tertiary, var(--dsw-alias-label-secondary)); font-size: 12px; line-height: 18px; }
.at-case-detail-value { min-width: 0; color: var(--dsw-alias-label-secondary); font-size: 12px; line-height: 18px; overflow-wrap: anywhere; }
.at-case-detail-block { display: flex; flex-direction: column; gap: 3px; min-width: 0; }
.at-case-detail-block p { margin: 0; font-size: 12px; line-height: 18px; color: var(--dsw-alias-label-secondary); overflow-wrap: anywhere; white-space: pre-wrap; }
.at-case-steps { margin: 0; padding-left: 18px; display: flex; flex-direction: column; gap: 2px; font-size: 12px; line-height: 18px; color: var(--dsw-alias-label-secondary); overflow-wrap: anywhere; }
.at-case-tags { display: flex; flex-wrap: wrap; gap: 4px; }
.at-case-warning { margin: 0; font-size: 12px; line-height: 18px; color: var(--dsw-alias-state-warn-primary, var(--dsw-alias-label-secondary)); }
.at-case-ai { display: flex; flex-direction: column; gap: 12px; padding: 14px; border: 0.5px solid var(--dsw-alias-border-l3, var(--dsw-alias-border-l2)); border-radius: 12px; background: var(--dsw-alias-bg-layer-2); }
.at-case-ai-head { display: flex; flex-wrap: wrap; align-items: flex-start; justify-content: space-between; gap: 8px; }
.at-case-ai-head h3 { margin: 0; font-size: 13px; line-height: 20px; font-weight: 600; }
.at-case-ai-head p { margin: 3px 0 0; font-size: 12px; line-height: 18px; color: var(--dsw-alias-label-secondary); }
.at-case-ai-form { display: flex; flex-direction: column; gap: 12px; }
.at-case-ai-row { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); gap: 12px; }
.at-case-ai-cases { display: flex; flex-direction: column; gap: 5px; max-height: 230px; overflow: auto; padding: 8px; border: 0.5px solid var(--dsw-alias-border-l3, var(--dsw-alias-border-l2)); border-radius: 10px; background: var(--dsw-alias-bg-base); }
.at-case-ai-case { display: flex; align-items: flex-start; gap: 7px; font-size: 12px; line-height: 18px; cursor: pointer; }
.at-case-ai-case input { flex: none; margin-top: 2px; }
.at-case-ai-case-text { display: flex; flex-direction: column; min-width: 0; gap: 1px; overflow-wrap: anywhere; }
.at-case-ai-case-file { color: var(--dsw-alias-label-tertiary, var(--dsw-alias-label-secondary)); font-size: 11px; line-height: 16px; }
.at-case-chips { display: flex; flex-wrap: wrap; gap: 4px; margin-top: 4px; }
.at-case-chip { min-height: 24px; padding: 0 8px; border: 0.5px solid var(--dsw-alias-border-l3, var(--dsw-alias-border-l2)); border-radius: 999px; background: transparent; color: var(--dsw-alias-label-secondary); font: inherit; font-size: 11px; line-height: 18px; cursor: pointer; }
.at-case-chip:hover { color: var(--dsw-alias-label-primary); background: var(--dsw-alias-interactive-bg-hover, var(--dsw-alias-bg-layer-2)); }
.at-case-ai-actions { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }
.at-case-module-filter { min-width: 140px; max-width: 220px; }
.at-project-map { display: flex; flex-direction: column; gap: 10px; padding: 14px; border: 0.5px solid var(--dsw-alias-border-l3, var(--dsw-alias-border-l2)); border-radius: 12px; background: var(--dsw-alias-bg-layer-2); }
.at-project-map-head { display: flex; flex-wrap: wrap; align-items: flex-start; justify-content: space-between; gap: 8px; }
.at-project-map-title h3 { margin: 0; font-size: 13px; line-height: 20px; font-weight: 600; }
.at-project-map-title p { margin: 3px 0 0; max-width: 680px; font-size: 12px; line-height: 18px; color: var(--dsw-alias-label-secondary); }
.at-project-map-status { flex: none; padding: 2px 8px; border-radius: 999px; font-size: 11px; line-height: 18px; color: var(--dsw-alias-label-secondary); background: var(--dsw-alias-bg-module-platform, var(--dsw-alias-bg-layer-2)); }
.at-project-map-status-ready { color: var(--dsw-alias-state-success-primary); }
.at-project-map-status-stale, .at-project-map-status-generating { color: var(--dsw-alias-state-warn-primary, var(--dsw-alias-label-secondary)); }
.at-project-map-status-error { color: var(--dsw-alias-state-error-primary); }
.at-project-map-summary, .at-project-map-gaps { display: flex; flex-wrap: wrap; gap: 5px; }
.at-project-map-count, .at-project-map-gap { padding: 1px 7px; border-radius: 999px; font-size: 11px; line-height: 18px; color: var(--dsw-alias-label-secondary); background: var(--dsw-alias-bg-base); }
.at-project-map-form { display: flex; flex-direction: column; gap: 5px; }
.at-project-map-prompt-label { font-size: 12px; line-height: 18px; color: var(--dsw-alias-label-secondary); }
.at-project-map-form-row { display: flex; align-items: center; gap: 8px; }
.at-project-map-form-row .at-input { flex: 1; min-width: 0; }
.at-project-map-tree { margin-top: 2px; }
.at-project-map-tree-body { display: flex; flex-direction: column; gap: 8px; padding-top: 6px; }
.at-project-map-tree-body h4 { margin: 0; font-size: 12px; line-height: 18px; font-weight: 600; color: var(--dsw-alias-label-secondary); }
.at-project-map-modules, .at-project-map-areas { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 6px; }
.at-project-map-module { display: flex; flex-direction: column; gap: 2px; padding-left: 8px; border-left: 2px solid var(--dsw-alias-border-l3, var(--dsw-alias-border-l2)); }
.at-project-map-depth-1 { margin-left: 14px; }
.at-project-map-depth-2 { margin-left: 28px; }
.at-project-map-depth-3 { margin-left: 42px; }
.at-project-map-module-head { display: flex; flex-wrap: wrap; align-items: baseline; justify-content: space-between; gap: 6px; }
.at-project-map-module-head strong { font-size: 12px; line-height: 18px; }
.at-project-map-module-count, .at-project-map-more, .at-project-map-area-desc { font-size: 11px; line-height: 16px; color: var(--dsw-alias-label-tertiary, var(--dsw-alias-label-secondary)); }
.at-project-map-module-desc { margin: 0; font-size: 12px; line-height: 18px; color: var(--dsw-alias-label-secondary); overflow-wrap: anywhere; }
.at-project-map-paths { display: flex; flex-wrap: wrap; gap: 4px; }
.at-project-map-area { display: flex; flex-wrap: wrap; align-items: baseline; gap: 6px; font-size: 12px; line-height: 18px; }
.at-project-map-area-desc { flex-basis: 100%; }
@media (max-width: 640px) {
  .at-case-ai-row { grid-template-columns: 1fr; }
  .at-case-detail { margin-left: 0; }
  .at-case-search { max-width: none; }
  .at-case-detail-grid { grid-template-columns: 1fr; gap: 2px; }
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

    function ChevronIcon({ open }) {
      return h('svg', {
        width: 16, height: 16, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor',
        strokeWidth: 1.8, strokeLinecap: 'round', strokeLinejoin: 'round',
        className: 'at-case-chevron', 'data-open': open ? 'true' : 'false', 'aria-hidden': 'true',
      }, h('path', { d: 'M9 6l6 6-6 6' }))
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
        integrationCommand: project?.integrationCommand ?? '',
        apiE2eCommand: project?.apiE2eCommand ?? '',
        apiE2eRequiredEnv: Array.isArray(project?.apiE2eRequiredEnv)
          ? project.apiE2eRequiredEnv.join(', ')
          : '',
        browserE2eCommand: project?.browserE2eCommand ?? '',
        benchmarkCommand: project?.benchmarkCommand ?? '',
        prWatch: project?.prWatch?.enabled ?? false,
        codeWatch: project?.codeWatch?.enabled ?? false,
        codeIntervalMinutes: String(Math.round((project?.codeWatch?.intervalSeconds ?? 300) / 60)),
        coverageEnabled: project?.coverage?.enabled === true,
        coverageCommand: project?.coverage?.command ?? '',
        coverageReport: project?.coverage?.report ?? '',
        coverageThreshold: String(project?.coverage?.threshold ?? 0),
        coveragePerFile: project?.coverage?.perFile === true,
        regressionEnabled: project?.regression?.enabled === true,
        regressionReplayCommand: project?.regression?.replayCommand ?? '',
        regressionRecordCommand: project?.regression?.recordCommand ?? '',
        regressionRefreshCommand: project?.regression?.refreshCommand ?? '',
        regressionSelectCommand: project?.regression?.selectCommand ?? '',
        regressionFixtureDirs: Array.isArray(project?.regression?.fixtureDirs)
          ? project.regression.fixtureDirs.join(', ')
          : '',
        regressionManifest: project?.regression?.manifest ?? 'regression.manifest.json',
        regressionRunOnPr: project?.regression?.runOnPr !== false,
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

    function initialRoute() {
      try {
        const stored = JSON.parse(sessionStorage.getItem(ROUTE_KEY) ?? 'null')
        return {
          page: PAGES.includes(stored?.page) ? stored.page : DEFAULT_ROUTE.page,
          group: SETTINGS_GROUPS.includes(stored?.group) ? stored.group : DEFAULT_ROUTE.group,
        }
      } catch {
        return { ...DEFAULT_ROUTE }
      }
    }

    function rememberRoute(route) {
      try { sessionStorage.setItem(ROUTE_KEY, JSON.stringify(route)) } catch {}
    }

    function matchesHistoryFilter(run, filter) {
      if (filter === 'passed') return run.status === 'passed'
      if (filter === 'failed') return run.status === 'failed' || run.status === 'error'
      if (filter === 'active') return run.status === 'running' || run.status === 'queued'
      return true
    }

    function prWatchStatusText(project, watcher, ghMissing, t) {
      if (!project || project.local) return ''
      if (ghMissing) return t('watcher.ghMissing')
      if (!project.prWatch?.enabled) return t('watcher.disabled')
      if (watcher?.lastError) return t('watcher.error', { message: watcher.lastError })
      if (watcher?.running) return t('watcher.checking')
      return [
        watcher?.lastCheckAt
          ? t('watcher.last', { time: formatTime(watcher.lastCheckAt) ?? watcher.lastCheckAt })
          : t('watcher.never'),
        watcher?.lastOpenCount ? t('watcher.open', { count: watcher.lastOpenCount }) : null,
      ].filter(Boolean).join(' · ')
    }

    function prWatchSummary(project, watcher, ghMissing, t) {
      if (!project) return ''
      if (project.local) return t('prWatch.local')
      if (!project.prWatch?.enabled) return t('timing.disabled')
      return prWatchStatusText(project, watcher, ghMissing, t)
    }

    function codeWatchStatusText(project, t) {
      if (!project?.codeWatch?.enabled) return t('timing.disabled')
      if (project.codeWatchState?.lastError) return t('codeWatch.error', { message: project.codeWatchState.lastError })
      if (!project.codeWatchState?.initialized || !project.codeWatchState?.lastCheckAt) return t('codeWatch.initializing')
      return [
        t('codeWatch.lastCheck', { time: formatTime(project.codeWatchState.lastCheckAt) ?? project.codeWatchState.lastCheckAt }),
        project.codeWatchState.lastChangeAt
          ? t('codeWatch.lastChange', { time: formatTime(project.codeWatchState.lastChangeAt) ?? project.codeWatchState.lastChangeAt })
          : null,
      ].filter(Boolean).join(' · ')
    }

    function PageHeader({ title, description }) {
      return h('header', { className: 'at-page-head' },
        h('h2', null, title),
        description ? h('p', null, description) : null)
    }

    function Section({ title, action, children }) {
      const body = children === undefined ? [] : Array.isArray(children) ? children : [children]
      return h('section', { className: 'at-section' },
        h('div', { className: 'at-section-head' },
          h('h2', null, title),
          action ? h('div', { className: 'at-section-actions' }, action) : null),
        ...body)
    }

    function SwitchRow({ id, label, description, extra, checked, disabled, onChange }) {
      return h('div', { className: 'at-switch-row' },
        h('div', { className: 'at-switch-text' },
          h('strong', { id }, label),
          h('span', null, description),
          extra ?? null),
        h('button', {
          type: 'button', className: 'at-switch', role: 'switch', 'aria-checked': checked,
          'aria-labelledby': id, disabled,
          onClick: () => onChange(!checked),
        }, h('span', { className: 'at-switch-thumb' })))
    }

    function PageTabs({ page, onChange, t }) {
      const listRef = useRef(null)
      const onKeyDown = event => {
        const index = PAGES.indexOf(page)
        const next = { ArrowRight: index + 1, ArrowLeft: index - 1, Home: 0, End: PAGES.length - 1 }[event.key]
        if (next === undefined) return
        event.preventDefault()
        const target = PAGES[(next + PAGES.length) % PAGES.length]
        if (target !== page) onChange(target)
        requestAnimationFrame(() => {
          const node = listRef.current?.querySelector('[role="tab"][aria-selected="true"]')
          if (node?.focus) node.focus()
        })
      }
      return h('div', {
        ref: listRef, role: 'tablist', 'aria-label': t('tabsLabel'), className: 'at-tabs', onKeyDown,
      }, PAGES.map(value => h('button', {
        key: value, id: `at-tab-${value}`, type: 'button', role: 'tab', className: 'at-tab',
        'aria-controls': 'at-panel', 'aria-selected': value === page, tabIndex: value === page ? 0 : -1,
        onClick: () => onChange(value),
      }, t(`tab.${value}`))))
    }

    function Spin() {
      return h('span', { className: 'at-spinner', 'aria-hidden': 'true' })
    }

    function Mounted({ ctx, t }) {
      const state = usePoll(() => api('state', 'GET'), 2500)
      const [route, setRoute] = useState(initialRoute)
      const [form, setForm] = useState(emptyForm())
      const initializedRef = useRef(false)
      const revisionRef = useRef(0)
      const selectedIdRef = useRef(null)
      const [dirty, setDirty] = useState(false)
      const [busy, setBusy] = useState('')
      const [actionError, setActionError] = useState('')
      const [notice, setNotice] = useState('')
      const [focus, setFocus] = useState('')
      const [pendingRegression, setPendingRegression] = useState('')
      const [opening, setOpening] = useState('')
      const [viewer, setViewer] = useState(null)
      const [historyFilter, setHistoryFilter] = useState('all')
      const [expandedRunId, setExpandedRunId] = useState('')
      const [assetCategory, setAssetCategory] = useState('cases')
      const [caseView, setCaseView] = useState({ data: null, error: '', loading: false })
      const [caseGroupBy, setCaseGroupBy] = useState('suite')
      const [caseSuiteFilter, setCaseSuiteFilter] = useState('all')
      const [caseSearch, setCaseSearch] = useState('')
      const [expandedCaseId, setExpandedCaseId] = useState('')
      const [caseReload, setCaseReload] = useState(0)
      const [caseAiOpen, setCaseAiOpen] = useState(false)
      const [caseAiMode, setCaseAiMode] = useState('generate')
      const [caseAiSuite, setCaseAiSuite] = useState('unit')
      const [caseAiModule, setCaseAiModule] = useState('')
      const [caseAiIds, setCaseAiIds] = useState([])
      const [caseAiPrompt, setCaseAiPrompt] = useState('')
      const [caseAiSearch, setCaseAiSearch] = useState('')
      const [caseAiError, setCaseAiError] = useState('')
      const [caseAiBusy, setCaseAiBusy] = useState(false)
      const [caseModuleFilter, setCaseModuleFilter] = useState('all')
      const [caseMapPrompt, setCaseMapPrompt] = useState('')
      const [caseMapBusy, setCaseMapBusy] = useState(false)
      const [caseMapError, setCaseMapError] = useState('')
      const [caseMapOpen, setCaseMapOpen] = useState(false)
      const [bootstrapCredentials, setBootstrapCredentials] = useState({})
      const [bootstrapLoginOpen, setBootstrapLoginOpen] = useState(false)
      const caseIdRef = useRef('')
      const caseRequestRef = useRef(0)
      const viewerRef = useRef(null)
      const viewerTitleRef = useRef(null)
      const scrollRef = useRef(null)

      useEffect(() => { rememberRoute(route) }, [route])

      useEffect(() => {
        if (scrollRef.current) scrollRef.current.scrollTop = 0
      }, [route.page, route.group])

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
          setExpandedRunId('')
          if (changedExternally) {
            const nextProject = state.data.projects?.find(project => project.id === serverSelected)
            if (nextProject) setNotice(t('projects.autoSelected', { name: nextProject.name }))
          }
        }
      }, [state.data, dirty])

      useEffect(() => { setFocus('') }, [form.id])
      useEffect(() => { setPendingRegression('') }, [form.id])
      useEffect(() => {
        setBootstrapCredentials({})
        setBootstrapLoginOpen(false)
      }, [form.id])
      useEffect(() => {
        if (route.page !== 'assets') {
          setBootstrapCredentials({})
          setBootstrapLoginOpen(false)
        }
      }, [route.page])
      useEffect(() => {
        caseIdRef.current = ''
        setCaseView({ data: null, error: '', loading: false })
        setExpandedCaseId('')
        setCaseAiOpen(false)
        setCaseAiError('')
        setCaseAiBusy(false)
        setCaseAiIds([])
        setCaseAiPrompt('')
        setCaseAiSearch('')
        setCaseAiModule('')
        setCaseSuiteFilter('all')
        setCaseSearch('')
        setCaseAiSuite('unit')
      }, [form.id])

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
            integrationCommand: form.integrationCommand,
            apiE2eCommand: form.apiE2eCommand,
            apiE2eRequiredEnv: form.apiE2eRequiredEnv
              .split(/[,\n]/).map(item => item.trim()).filter(Boolean),
            browserE2eCommand: form.browserE2eCommand,
            benchmarkCommand: form.benchmarkCommand,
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
          const regressionPresent = form.regressionEnabled
            || form.regressionReplayCommand.trim()
            || form.regressionRecordCommand.trim()
            || form.regressionRefreshCommand.trim()
            || form.regressionSelectCommand.trim()
            || form.regressionFixtureDirs.trim()
          if (!form.isNew || regressionPresent) {
            const fixtureDirs = form.regressionFixtureDirs
              .split(/[,\n]/).map(item => item.trim()).filter(Boolean)
            payload.regression = {
              enabled: form.regressionEnabled,
              replayCommand: form.regressionReplayCommand,
              recordCommand: form.regressionRecordCommand,
              refreshCommand: form.regressionRefreshCommand,
              selectCommand: form.regressionSelectCommand,
              fixtureDirs,
              manifest: form.regressionManifest.trim() || 'regression.manifest.json',
              runOnPr: form.regressionRunOnPr,
            }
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
          setExpandedRunId('')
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

      const startRun = async (action, options = {}) => {
        if (busy) return
        const type = options.type ?? 'unit'
        const busyKey = type === 'unit' ? action : `${type}-${action}`
        setBusy(busyKey)
        setActionError('')
        setNotice('')
        try {
          const payload = {
            action,
            focus: action === 'generate' ? focus : '',
            projectId: form.id,
          }
          if (type !== 'unit') payload.type = type
          if (options.confirm === true) payload.confirm = true
          await api('run', 'POST', payload)
          setPendingRegression('')
          state.refresh()
        } catch (error) {
          setActionError(`${t('run.failed')} ${messageOf(error, t)}`)
        } finally { setBusy('') }
      }

      const requestRegression = (action, confirmed = false) => {
        if ((action === 'record' || action === 'refresh') && !confirmed) {
          setPendingRegression(action)
          setActionError('')
          setNotice('')
          return
        }
        void startRun(action, { type: 'regression', confirm: confirmed })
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
        if (route.page !== 'assets') setRoute(previous => ({ ...previous, page: 'assets' }))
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

      const selectPage = page => {
        if (page === route.page) {
          if (page === 'assets') setViewer(null)
          if (page === 'history') setExpandedRunId('')
          return
        }
        if (page === 'history') setExpandedRunId('')
        setRoute(previous => ({ ...previous, page }))
      }

      const openSettings = group => {
        setRoute(previous => ({ ...previous, page: 'settings', group: group ?? previous.group }))
      }

      const openRunInHistory = runId => {
        setExpandedRunId(runId ?? '')
        setRoute(previous => ({ ...previous, page: 'history' }))
      }

      const openHistory = () => {
        setExpandedRunId('')
        setRoute(previous => ({ ...previous, page: 'history' }))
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
      const caseRunSignature = runs.map(run => `${run.id}:${run.status}`).join('|')
      useEffect(() => {
        if (!project || route.page !== 'assets' || assetCategory !== 'cases' || viewer) return
        const requestId = caseRequestRef.current + 1
        caseRequestRef.current = requestId
        caseIdRef.current = project.id
        setCaseView(previous => ({ ...previous, loading: true, error: '' }))
        void (async () => {
          try {
            const value = await api(`test-cases?projectId=${encodeURIComponent(project.id)}`, 'GET')
            if (caseRequestRef.current !== requestId || caseIdRef.current !== project.id) return
            setCaseView({ data: value, error: '', loading: false })
          } catch (error) {
            if (caseRequestRef.current !== requestId || caseIdRef.current !== project.id) return
            setCaseView(previous => ({
              data: previous.data && previous.data.projectId === project.id ? previous.data : null,
              error: messageOf(error, t), loading: false,
            }))
          }
        })()
      }, [project?.id, route.page, assetCategory, caseRunSignature, caseReload, viewer?.runId, viewer?.path])
      const regression = project?.regression ?? null
      const regressionConfigured = !!regression?.replayCommand
      const regressionVerified = !!project?.regressionState?.verifiedAt
      const bootstrapState = project?.bootstrap ?? null
      const bootstrapLoginFields = bootstrapState?.login?.required
        ? (Array.isArray(bootstrapState.login.fields) ? bootstrapState.login.fields : [])
        : []
      const bootstrapActiveRun = runs.find(run =>
        run.type === 'bootstrap' && (run.status === 'queued' || run.status === 'running'))
      const bootstrapScript = bootstrapState?.script ?? null
      const repoPresent = form.repo.trim().length > 0
      const externalSelectedProject = dirty && !form.isNew && data?.selectedProjectId && data.selectedProjectId !== form.id
        ? (data.projects?.find(item => item.id === data.selectedProjectId) ?? null)
        : null

      const setBootstrapCredential = (id, value) => {
        setBootstrapCredentials(previous => ({ ...previous, [id]: value }))
      }

      const runBootstrap = async (action, credentials = null, options = {}) => {
        if (busy || !project || dirty) return
        setBusy(`bootstrap-${action}`)
        setActionError('')
        setNotice('')
        try {
          const payload = { projectId: project.id, action }
          if (credentials) payload.credentials = credentials
          await api('bootstrap/run', 'POST', payload)
          setBootstrapCredentials({})
          setBootstrapLoginOpen(false)
          setNotice(t(action === 'generate'
            ? (options.regenerate ? 'bootstrap.regenerateStarted' : 'bootstrap.loadStarted')
            : 'bootstrap.executeStarted'))
          state.refresh()
        } catch (error) {
          setActionError(`${t('run.failed')} ${messageOf(error, t)}`)
        } finally {
          setBusy('')
        }
      }

      const submitBootstrapLogin = event => {
        event.preventDefault()
        if (busy || !project || dirty || !bootstrapLoginFields.length) return
        const credentials = {}
        for (const field of bootstrapLoginFields) {
          const value = bootstrapCredentials[field.id] ?? ''
          if (!value) {
            setActionError(t('bootstrap.credentialsRequired'))
            return
          }
          credentials[field.id] = value
        }
        void runBootstrap('verify', credentials)
      }

      const openBootstrapScript = async () => {
        if (!project || !bootstrapScript) return
        const name = bootstrapScript.name || t('assets.loaderScript')
        setViewer({
          kind: 'bootstrap', bootstrapProjectId: project.id, runId: null, path: bootstrapScript.path,
          title: name, loading: true, error: '', content: '', truncated: false,
        })
        if (route.page !== 'assets') setRoute(previous => ({ ...previous, page: 'assets' }))
        try {
          const value = await api(`bootstrap?projectId=${encodeURIComponent(project.id)}`, 'GET')
          if (!value.script || value.script.missing) throw new Error(t('bootstrap.scriptMissing'))
          setViewer(previous => (previous?.kind === 'bootstrap' && previous.bootstrapProjectId === project.id
            ? {
                kind: 'bootstrap', bootstrapProjectId: project.id, runId: null,
                path: value.script.path ?? bootstrapScript.path, title: value.script.name || name,
                loading: false, error: '', content: value.script.content ?? '', truncated: !!value.script.truncated,
              }
            : previous))
        } catch (error) {
          setViewer(previous => (previous?.kind === 'bootstrap' && previous.bootstrapProjectId === project.id
            ? {
                kind: 'bootstrap', bootstrapProjectId: project.id, runId: null, path: bootstrapScript.path,
                title: name, loading: false, error: messageOf(error, t), content: '', truncated: false,
              }
            : previous))
        }
      }

      const summaryFor = run => (run && (run.mode !== 'verify' || run.type === 'regression' || run.type === 'integration' || run.type === 'bootstrap')
        ? (run.summary ?? '') : '')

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
        if (run.regression) {
          const details = run.regression
          const pathList = (key, label, entries, format) => (Array.isArray(entries) && entries.length
            ? h('div', { key },
                h('p', { className: 'at-details-label' }, label),
                h('ul', { className: 'at-asset-list' }, entries.slice(0, 20).map((entry, index) => h('li', { key: `${key}-${index}` },
                  h('code', { className: 'at-mono at-code' }, format(entry))))),
                entries.length > 20 ? h('p', { className: 'at-footnote' }, t('coverage.showing', { shown: 20 })) : null)
            : null)
          blocks.push(h('div', { key: 'regression', className: 'at-detail-block' },
            h('p', { className: 'at-details-label' }, t('regression.details')),
            h('p', { key: 'regression-mode', className: 'at-run-summary' },
              details.full === false ? t('regression.selected') : t('regression.full')),
            details.reason ? h('p', { key: 'regression-reason', className: 'at-run-summary' },
              t('regression.reason', { reason: details.reason })) : null,
            details.auditMode ? h('p', { key: 'regression-audit', className: 'at-run-summary' },
              t('regression.audit', { mode: details.auditMode })) : null,
            pathList('regression-selected', t('regression.selectedTests'), details.selected, test => test),
            pathList('regression-unknown', t('regression.unknownChanges'), details.unknown, file => file),
            pathList('regression-fixtures', t('regression.fixtureChanges'), details.fixtureChanges, change => `${change.status}: ${change.path}`),
            pathList('regression-unexpected', t('regression.unexpectedChanges'), details.unexpectedChanges, change => `${change.status}: ${change.path}`)))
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
        h('div', { className: 'at-header-main' },
          h('span', { className: 'at-mark' }, h(Glyph, { size: 22 })),
          h('div', { className: 'at-header-copy' },
            h('h1', null, t('title')),
            h('p', { className: 'at-subtitle' }, t('subtitle')))),
        h('div', { className: 'at-project' },
          h('label', { htmlFor: 'at-project-select' }, t('projects.label')),
          h('select', {
            id: 'at-project-select', className: 'at-input at-select',
            value: form.isNew ? '__new__' : (form.id ?? data?.selectedProjectId ?? '__new__'),
            disabled: !data || !!busy || dirty,
            onChange: event => {
              const value = event.target.value
              if (value === '__new__') {
                setForm(emptyForm())
                setDirty(true)
                setViewer(null)
                setExpandedRunId('')
                setActionError('')
                setNotice('')
                setRoute(previous => ({ ...previous, page: 'settings', group: 'project' }))
                return
              }
              if (value !== form.id) void selectProject(value)
            },
          },
          ...(data?.projects ?? []).map(item => h('option', { key: item.id, value: item.id },
            projectOptionLabel(item, t))),
          h('option', { key: '__new__', value: '__new__' }, t('projects.new')))))

      const externalBanner = externalSelectedProject ? h('div', { className: 'at-banner', role: 'status' },
        h('span', null, t('projects.externalSelected', { name: externalSelectedProject.name })),
        h('button', {
          type: 'button', className: 'at-button at-outline', disabled: !!busy,
          onClick: discardChanges,
        }, t('projects.discardSwitch'))) : null

      const saveBar = h('div', { className: 'at-savebar' },
        dirty ? h('span', { className: 'at-status', role: 'status' }, t('save.dirty')) : h('span', { className: 'at-status' }),
        dirty ? h('button', {
          type: 'button', className: 'at-button at-outline', disabled: !!busy,
          onClick: discardChanges,
        }, t('projects.discard')) : null,
        h('button', { type: 'submit', className: 'at-button at-primary', disabled: !dirty || !!busy },
          busy === 'save' ? h(Spin) : null,
          busy === 'save' ? (form.prWatch && repoPresent ? t('save.checkingPrs') : t('saving')) : t('save')))

      const focusField = h('div', { className: 'at-field' },
        h('label', { htmlFor: 'at-focus' }, t('run.focusLabel')),
        h('textarea', {
          id: 'at-focus', className: 'at-textarea', placeholder: t('run.focusPlaceholder'), value: focus,
          disabled: !!busy || !project, onChange: event => setFocus(event.target.value),
        }))

      const regressionFocusField = h('div', { className: 'at-field' },
        h('label', { htmlFor: 'at-regression-focus' }, t('run.focusLabel')),
        h('textarea', {
          id: 'at-regression-focus', className: 'at-textarea', placeholder: t('run.focusPlaceholder'), value: focus,
          disabled: !!busy || !project, onChange: event => setFocus(event.target.value),
        }))

      const integrationFocusField = h('div', { className: 'at-field' },
        h('label', { htmlFor: 'at-integration-focus' }, t('run.focusLabel')),
        h('textarea', {
          id: 'at-integration-focus', className: 'at-textarea', placeholder: t('run.focusPlaceholder'), value: focus,
          disabled: !!busy || !project, onChange: event => setFocus(event.target.value),
        }))

      const suiteFocusField = id => h('div', { className: 'at-field' },
        h('label', { htmlFor: id }, t('run.focusLabel')),
        h('textarea', {
          id, className: 'at-textarea', placeholder: t('run.focusPlaceholder'), value: focus,
          disabled: !!busy || !project, onChange: event => setFocus(event.target.value),
        }))
      const apiE2eFocusField = suiteFocusField('at-api-e2e-focus')
      const browserE2eFocusField = suiteFocusField('at-browser-e2e-focus')
      const benchmarkFocusField = suiteFocusField('at-benchmark-focus')

      const latestRun = active ?? lastFinished ?? null
      const latestIntegrationRun = runs.find(run => run.type === 'integration')
      const latestApiE2eRun = runs.find(run => run.type === 'api_e2e')
      const latestBrowserE2eRun = runs.find(run => run.type === 'browser_e2e')
      const latestBenchmarkRun = runs.find(run => run.type === 'benchmark')
      const latestRegressionRun = runs.find(run => run.type === 'regression')

      const trigger = run => {
        if (run.pr) {
          return run.pr.url
            ? h('a', { className: 'at-link', href: run.pr.url, target: '_blank', rel: 'noreferrer' }, t('trigger.pr', { number: run.pr.number }))
            : t('trigger.pr', { number: run.pr.number })
        }
        if (run.trigger === 'chat') return run.inline ? t('trigger.chatInline') : t('trigger.chat')
        if (run.trigger === 'change') return t('trigger.change')
        if (run.trigger === 'auto') return t('trigger.auto')
        if (run.trigger === 'load') return t('trigger.load')
        return t('trigger.sidebar')
      }

      const runHead = run => h('span', { className: 'at-run-head' },
        h('span', { className: 'at-dot', 'data-status': run.status, 'aria-hidden': 'true' }),
        h('span', { className: 'at-run-title' }, run.title),
        h('span', { className: 'at-run-status', 'data-status': run.status }, t(`status.${run.status}`)))

      const runMeta = run => {
        const time = formatTime(run.finishedAt || run.startedAt || run.createdAt)
        return h('span', { className: 'at-run-meta' },
          h('span', null, t(`type.${run.type ?? 'unit'}`)),
          h('span', null, run.type === 'bootstrap'
            ? t(run.mode === 'generate' ? 'bootstrap.modeGenerate' : 'bootstrap.modeVerify')
            : t(`mode.${run.mode}`)),
          h('span', null, trigger(run)),
          time ? h('span', null, time) : null,
          run.tests ? h('span', null, t('tests', run.tests)) : null,
          run.coverage ? h('span', null, t('coverage.badge', { percent: formatPercent(run.coverage.percent) })) : null,
          run.trigger === 'pr' && run.pr ? h('span', { className: 'at-mono' }, run.pr.headSha.slice(0, 10)) : null)
      }

      const sessionButton = run => run.sessionId ? h('button', {
        type: 'button', className: 'at-button at-outline', disabled: !!opening,
        'aria-label': t('history.openFor', { title: run.title }),
        onClick: () => { void openSession(run.sessionId) },
      }, opening === run.sessionId ? h(Spin) : null,
      opening === run.sessionId ? t('history.opening') : t('history.open')) : null

      const historyItem = run => {
        const expanded = expandedRunId === run.id
        const session = sessionButton(run)
        return h('li', { className: 'at-run', key: run.id },
          h('button', {
            type: 'button', className: 'at-run-toggle', 'aria-expanded': expanded,
            onClick: () => setExpandedRunId(current => current === run.id ? '' : run.id),
          }, runHead(run), runMeta(run)),
          expanded ? h('div', { className: 'at-run-detail' },
            run.focus ? h('p', { className: 'at-run-summary' }, t('run.focusLine', { focus: run.focus })) : null,
            summaryFor(run) ? h('p', { className: 'at-run-summary' }, summaryFor(run)) : null,
            run.command ? h('div', { className: 'at-run-meta' },
              h('span', null, t('run.command')),
              h('code', { className: 'at-mono at-code' }, run.command)) : null,
            run.plan ? h('div', { className: 'at-run-meta' },
              h('span', null, t('run.plan')),
              h('code', { className: 'at-mono at-code' }, run.plan)) : null,
            run.integrationDoc ? h('div', { className: 'at-run-meta' },
              h('span', null, t('run.integrationDoc')),
              h('code', { className: 'at-mono at-code' }, run.integrationDoc)) : null,
            run.suiteDoc ? h('div', { className: 'at-run-meta' },
              h('span', null, t('run.suiteDoc')),
              h('code', { className: 'at-mono at-code' }, run.suiteDoc)) : null,
            run.unitDoc ? h('div', { className: 'at-run-meta' },
              h('span', null, t('run.unitDoc')),
              h('code', { className: 'at-mono at-code' }, run.unitDoc)) : null,
            run.benchmark?.metrics?.length
              ? h('div', { className: 'at-run-meta' },
                  h('span', null, t('run.benchmarkMetrics')),
                  h('span', null, run.benchmark.metrics.map(metric =>
                    `${metric.measure || metric.id}: ${metric.value}${metric.unit ? ` ${metric.unit}` : ''}${metric.passed === true ? ' ✓' : metric.passed === false ? ' ✗' : ''}`).join(' · ')))
              : null,
            run.hostVerified ? h('p', { className: 'at-footnote' }, t('run.hostVerified')) : null,
            detailsFor(run),
            session ? h('div', { className: 'at-actions' }, session) : null) : null)
      }

      const caseData = project && caseView.data && caseView.data.projectId === project.id ? caseView.data : null
      const caseItems = Array.isArray(caseData?.cases) ? caseData.cases : []
      const caseModuleOf = item => item.mapModule || item.module || ''
      const projectMap = caseData?.projectMap ?? null
      const caseModuleOptions = Array.isArray(caseData?.modules)
        ? caseData.modules
        : (Array.isArray(projectMap?.moduleOptions) ? projectMap.moduleOptions : [])
      const caseModuleNames = caseModuleOptions.length
        ? [...new Set(caseModuleOptions.map(item => item.name).filter(Boolean))]
        : [...new Set(caseItems.map(caseModuleOf).filter(Boolean))].sort((left, right) => left.localeCompare(right))
      const hasMapModuleOptions = caseModuleOptions.some(item => item.inMap === true)
      const caseMapModuleNames = hasMapModuleOptions
        ? caseModuleOptions.filter(item => item.inMap !== false).map(item => item.name).filter(Boolean)
        : caseModuleNames
      const caseOtherModuleNames = caseModuleNames.filter(name => !caseMapModuleNames.includes(name))
      const caseModuleFilterOptions = hasMapModuleOptions
        ? [
            caseMapModuleNames.length ? h('optgroup', { label: t('cases.mapModulesGroup') },
              caseMapModuleNames.map(module => h('option', { key: module, value: module }, module))) : null,
            caseOtherModuleNames.length ? h('optgroup', { label: t('cases.otherModulesGroup') },
              caseOtherModuleNames.map(module => h('option', { key: module, value: module }, module))) : null,
          ].filter(Boolean)
        : caseModuleNames.map(module => h('option', { key: module, value: module }, module))
      const caseActiveModule = caseModuleFilter !== 'all' && caseModuleNames.includes(caseModuleFilter)
        ? caseModuleFilter
        : 'all'
      const activeMapRun = runs.find(run => run.type === 'project_map' && (run.status === 'queued' || run.status === 'running'))
      const mapState = projectMap?.state ?? null
      const mapStatus = (activeMapRun || caseMapBusy) ? 'generating' : (projectMap?.status ?? 'missing')
      const caseSuitesPresent = CASE_SUITES.filter(suite => caseItems.some(item => item.suite === suite))
      const caseSuiteCounts = Object.fromEntries(CASE_SUITES.map(suite => [suite, caseItems.filter(item => item.suite === suite).length]))
      const caseActiveFilter = caseSuiteFilter !== 'all' && caseSuiteCounts[caseSuiteFilter] > 0 ? caseSuiteFilter : 'all'
      const caseFilterOptions = [
        { key: 'all', title: t('cases.all'), count: caseItems.length },
        ...caseSuitesPresent.map(suite => ({ key: suite, title: t(`type.${suite}`), count: caseSuiteCounts[suite] })),
      ]
      const caseSearchNeedle = caseSearch.trim().toLowerCase()
      const caseSearchableText = item => [
        item.title, item.description, item.testName, item.module, item.mapModule, item.file, item.expected, item.notes,
        ...(Array.isArray(item.tags) ? item.tags : []),
      ].filter(Boolean).join('\n').toLowerCase()
      const visibleCaseItems = caseItems.filter(item =>
        (caseActiveFilter === 'all' || item.suite === caseActiveFilter)
        && (caseActiveModule === 'all' || caseModuleOf(item) === caseActiveModule)
        && (!caseSearchNeedle || caseSearchableText(item).includes(caseSearchNeedle)))
      const caseModuleOrder = (left, right) => {
        if (left === right) return 0
        if (!left) return 1
        if (!right) return -1
        return left.localeCompare(right)
      }
      const groupCases = items => {
        if (caseGroupBy === 'suite') {
          return CASE_SUITES.map(suite => {
            const suiteItems = items.filter(item => item.suite === suite)
            if (!suiteItems.length) return null
            const byModule = new Map()
            for (const item of suiteItems) {
              const key = caseModuleOf(item)
              if (!byModule.has(key)) byModule.set(key, [])
              byModule.get(key).push(item)
            }
            return {
              key: `suite-${suite}`,
              title: t(`type.${suite}`),
              count: suiteItems.length,
              subgroups: [...byModule.entries()]
                .sort(([left], [right]) => caseModuleOrder(left, right))
                .map(([module, cases]) => ({
                  key: `suite-${suite}-module-${module || 'none'}`,
                  title: module || t('cases.uncategorized'),
                  count: cases.length,
                  cases,
                })),
            }
          }).filter(Boolean)
        }
        const byModule = new Map()
        for (const item of items) {
          const key = caseModuleOf(item)
          if (!byModule.has(key)) byModule.set(key, [])
          byModule.get(key).push(item)
        }
        return [...byModule.entries()]
          .sort(([left], [right]) => caseModuleOrder(left, right))
          .map(([module, moduleItems]) => ({
            key: `module-${module || 'none'}`,
            title: module || t('cases.uncategorized'),
            count: moduleItems.length,
            subgroups: CASE_SUITES.map(suite => {
              const suiteItems = moduleItems.filter(item => item.suite === suite)
              return suiteItems.length ? {
                key: `module-${module || 'none'}-suite-${suite}`,
                title: t(`type.${suite}`),
                count: suiteItems.length,
                cases: suiteItems,
              } : null
            }).filter(Boolean),
          }))
      }
      const caseGroups = groupCases(visibleCaseItems)
      const caseAiNeedle = caseAiSearch.trim().toLowerCase()
      const caseAiCases = caseItems
        .filter(item => item.suite === caseAiSuite)
        .filter(item => !caseAiNeedle || [item.title, item.testName, item.module, item.mapModule, item.file].filter(Boolean).join('\n').toLowerCase().includes(caseAiNeedle))
        .sort((left, right) => caseModuleOrder(caseModuleOf(left), caseModuleOf(right)) || String(left.title).localeCompare(String(right.title)))
      const caseAiModules = caseModuleNames
      const activeCaseTasks = runs.filter(run => run.testCaseTask && (run.status === 'queued' || run.status === 'running'))
      const caseLoading = caseView.loading && !caseData

      const openCaseAi = () => {
        setCaseAiOpen(true)
        setCaseAiError('')
        setCaseAiMode('generate')
        setCaseAiIds([])
        setCaseAiSearch('')
        setCaseAiModule('')
        setCaseAiPrompt('')
        if (caseActiveFilter !== 'all') setCaseAiSuite(caseActiveFilter)
      }

      const toggleCaseAiCase = (id, checked) => {
        if (checked && caseAiIds.length >= CASE_AI_MAX) {
          setCaseAiError(t('cases.aiLimit', { count: CASE_AI_MAX }))
          return
        }
        setCaseAiError('')
        setCaseAiIds(previous => checked
          ? (previous.includes(id) ? previous : [...previous, id])
          : previous.filter(item => item !== id))
      }

      const selectMissingCaseMetadata = () => {
        const missing = caseAiCases.filter(item => item.metadataMissing)
        if (!missing.length) {
          setCaseAiError(t('cases.aiNoMissing'))
          return
        }
        setCaseAiIds(missing.slice(0, CASE_AI_MAX).map(item => item.id))
        setCaseAiError(missing.length > CASE_AI_MAX ? t('cases.aiLimit', { count: CASE_AI_MAX }) : '')
        setCaseAiPrompt(current => current.trim() ? current : t('cases.aiMissingPrompt'))
      }

      const submitCaseAi = async () => {
        if (caseAiBusy || !project) return
        const prompt = caseAiPrompt.trim()
        if (!prompt) { setCaseAiError(t('cases.aiNeedPrompt')); return }
        const selectedIds = caseAiIds.filter(id => caseItems.some(item => item.id === id && item.suite === caseAiSuite))
        if (caseAiMode === 'modify' && !selectedIds.length) {
          setCaseAiError(t('cases.aiNeedCases'))
          return
        }
        setCaseAiBusy(true)
        setCaseAiError('')
        try {
          await api('test-cases/run', 'POST', {
            projectId: project.id,
            suite: caseAiSuite,
            mode: caseAiMode,
            module: caseAiMode === 'generate' ? caseAiModule.trim() : '',
            caseIds: caseAiMode === 'modify' ? selectedIds : [],
            prompt,
          })
          setCaseAiOpen(false)
          setCaseAiIds([])
          setCaseAiPrompt('')
          setCaseAiModule('')
          setCaseAiSearch('')
          setCaseAiError('')
          setNotice(t('cases.aiQueued'))
          state.refresh()
          setCaseReload(value => value + 1)
        } catch (error) {
          setCaseAiError(messageOf(error, t))
        } finally {
          setCaseAiBusy(false)
        }
      }

      const submitProjectMap = async () => {
        if (!project || caseMapBusy || activeMapRun) return
        const focus = caseMapPrompt.trim()
        setCaseMapBusy(true)
        setCaseMapError('')
        try {
          await api('project-map/run', 'POST', { projectId: project.id, focus })
          setCaseMapPrompt('')
          setNotice(t('cases.mapQueued'))
          state.refresh()
          setCaseReload(value => value + 1)
        } catch (error) {
          setCaseMapError(messageOf(error, t))
        } finally {
          setCaseMapBusy(false)
        }
      }

      const docAssets = collectAssets(
        runs,
        run => [
          ...(run.unitDocPath ? [run.unitDocPath] : []),
          ...(run.integrationDocPath ? [run.integrationDocPath] : []),
          ...(run.suiteDocPath ? [run.suiteDocPath] : []),
        ],
        (run, path) => run.unitDoc || run.integrationDoc || run.suiteDoc || baseName(path),
      )
      const planAssets = collectAssets(
        runs,
        run => {
          const plan = run.planArtifactPath || run.planPath
          return plan ? [plan] : []
        },
        (run, path) => run.plan || run.title || baseName(path),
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
      const loaderAssets = bootstrapScript
        ? [{ key: 'bootstrap:loader', kind: 'bootstrap', runId: null, label: t('assets.loaderScript'), path: bootstrapScript.path }]
        : []
      const assetGroups = [
        { key: 'loader', title: t('assets.loaderScripts'), items: loaderAssets, count: loaderAssets.length },
        { key: 'cases', title: t('assets.testCases'), items: [], count: caseItems.length },
        { key: 'docs', title: t('assets.testDocs'), items: docAssets },
        { key: 'plans', title: t('assets.plan'), items: planAssets },
        { key: 'reports', title: t('assets.reports'), items: reportAssets },
        { key: 'coverage', title: t('assets.coverage'), items: coverageAssets },
      ]
      const selectedAssetGroup = assetGroups.find(group => group.key === assetCategory) ?? assetGroups[0]

      const assetItem = asset => h('li', { className: 'at-asset-item', key: asset.kind === 'bootstrap' ? asset.key : asset.path },
        h('div', { className: 'at-asset-info' },
          h('span', { className: 'at-asset-name' }, asset.label),
          h('code', { className: 'at-mono at-asset-path' }, asset.path)),
        h('button', {
          type: 'button', className: 'at-button at-outline',
          'aria-label': t('assets.viewFor', { name: asset.label }),
          onClick: () => {
            if (asset.kind === 'bootstrap') { void openBootstrapScript(); return }
            void openAsset(asset.runId, asset.path, asset.label)
          },
        }, t('assets.view')))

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
        }, t('assets.back'))),
      h('p', { className: 'at-footnote at-mono' }, viewer.path),
      viewer.loading ? h('p', { className: 'at-empty', role: 'status' }, h(Spin), t('assets.loading'))
        : viewer.error ? h('p', { className: 'at-alert', role: 'alert' }, viewer.error)
        : h('pre', { className: 'at-pre' }, viewer.content),
      viewer.truncated ? h('p', { className: 'at-footnote' }, t('assets.truncated')) : null) : null

      const bootstrapHasScript = !!bootstrapScript
      const bootstrapLoginNeeded = bootstrapLoginFields.length > 0
      const bootstrapBusy = String(busy ?? '').startsWith('bootstrap')
      const bootstrapStatusValue = bootstrapState?.status ?? 'not_loaded'
      const bootstrapLoginVisible = bootstrapLoginNeeded
        && !bootstrapActiveRun
        && (bootstrapStatusValue === 'awaiting_login' || bootstrapStatusValue === 'failed' || bootstrapLoginOpen)
      const bootstrapCanAct = !!project && !dirty && !bootstrapActiveRun && !busy
      const bootstrapStatusLabel = t(`bootstrap.status.${bootstrapStatusValue}`)
      const bootstrapDotStatus = bootstrapActiveRun?.status
        ?? (bootstrapStatusValue === 'ready' ? 'passed'
          : bootstrapStatusValue === 'failed' ? 'failed'
            : bootstrapStatusValue === 'awaiting_login' || bootstrapStatusValue === 'script_ready' ? 'queued'
              : bootstrapStatusValue === 'generating' || bootstrapStatusValue === 'running' ? 'running'
                : 'cancelled')
      const bootstrapActions = []
      if (!bootstrapActiveRun) {
        if (!bootstrapHasScript) {
          bootstrapActions.push(h('button', {
            key: 'load', type: 'button', className: 'at-button', disabled: !bootstrapCanAct,
            onClick: () => { void runBootstrap('generate') },
          }, bootstrapBusy ? h(Spin) : null, t('bootstrap.load')))
        } else if (!bootstrapLoginVisible) {
          if (bootstrapLoginNeeded) {
            bootstrapActions.push(h('button', {
              key: 'execute', type: 'button', className: 'at-button', disabled: !bootstrapCanAct,
              onClick: () => setBootstrapLoginOpen(true),
            }, t('bootstrap.execute')))
          } else {
            bootstrapActions.push(h('button', {
              key: 'execute', type: 'button', className: 'at-button', disabled: !bootstrapCanAct,
              onClick: () => { void runBootstrap('verify') },
            }, bootstrapBusy ? h(Spin) : null,
            t(bootstrapStatusValue === 'failed' ? 'bootstrap.retry' : 'bootstrap.execute')))
          }
        }
        if (bootstrapHasScript) {
          bootstrapActions.push(h('button', {
            key: 'regenerate', type: 'button', className: 'at-button at-outline', disabled: !bootstrapCanAct,
            title: t('bootstrap.regenerateHint'),
            onClick: () => { void runBootstrap('generate', null, { regenerate: true }) },
          }, t('bootstrap.generateAgain')))
        }
      }
      const bootstrapLoginForm = bootstrapLoginVisible ? h('form', {
        className: 'at-bootstrap-login', onSubmit: submitBootstrapLogin,
      },
      h('h3', null, t('bootstrap.loginTitle')),
      h('p', { className: 'at-footnote' }, t('bootstrap.loginDescription')),
      ...bootstrapLoginFields.map(field => h('div', { className: 'at-field', key: field.id },
        h('label', { htmlFor: `at-bootstrap-credential-${field.id}` }, field.label || field.id),
        h('input', {
          id: `at-bootstrap-credential-${field.id}`,
          className: 'at-input',
          type: field.secret ? 'password' : 'text',
          value: bootstrapCredentials[field.id] ?? '',
          autoComplete: 'off',
          spellCheck: false,
          disabled: !!busy || dirty,
          onChange: event => setBootstrapCredential(field.id, event.target.value),
        }))),
      h('p', { className: 'at-footnote' }, t('bootstrap.loginRequiredHint')),
      h('div', { className: 'at-actions' },
        h('button', {
          type: 'submit', className: 'at-button', disabled: !!busy || dirty,
        }, bootstrapBusy ? h(Spin) : null,
        t(bootstrapStatusValue === 'failed' ? 'bootstrap.retryLogin' : 'bootstrap.loginSubmit')))) : null
      const bootstrapCard = project ? h('section', {
        className: 'at-card at-bootstrap', 'aria-labelledby': 'at-bootstrap-title',
      },
      h('div', { className: 'at-bootstrap-head' },
        h('div', { className: 'at-bootstrap-copy' },
          h('h2', { id: 'at-bootstrap-title' }, t('bootstrap.title')),
          h('p', { className: 'at-footnote' }, t('bootstrap.description'))),
        h('div', { className: 'at-bootstrap-status', role: 'status' },
          h('span', { className: 'at-dot', 'data-status': bootstrapDotStatus, 'aria-hidden': 'true' }),
          bootstrapActiveRun ? h(Spin) : null,
          h('span', null, bootstrapActiveRun
            ? t(`status.${bootstrapActiveRun.status}`)
            : bootstrapStatusLabel))),
      bootstrapHasScript ? null : h('p', { className: 'at-footnote' }, t('bootstrap.firstLoadHint')),
      bootstrapActiveRun ? h('div', { className: 'at-bootstrap-active' },
        h('span', null, bootstrapActiveRun.mode === 'generate'
          ? t('bootstrap.generatingRun', { title: bootstrapActiveRun.title })
          : t('bootstrap.runActive', { title: bootstrapActiveRun.title })),
        sessionButton(bootstrapActiveRun)) : null,
      bootstrapScript ? h('div', { className: 'at-bootstrap-script' },
        h('div', { className: 'at-bootstrap-script-info' },
          h('span', { className: 'at-bootstrap-script-label' }, t('bootstrap.scriptAsset')),
          h('code', { className: 'at-mono at-code' }, bootstrapScript.path)),
        h('button', {
          type: 'button', className: 'at-button at-outline',
          onClick: () => { void openBootstrapScript() },
        }, t('bootstrap.viewScript'))) : null,
      bootstrapLoginForm,
      bootstrapState?.lastError ? h('div', { className: 'at-bootstrap-error' },
        h('p', { className: 'at-details-label' }, t('bootstrap.lastError')),
        h('pre', { className: 'at-pre' }, bootstrapState.lastError)) : null,
      bootstrapState?.notes ? h('div', { className: 'at-bootstrap-notes' },
        h('p', { className: 'at-details-label' }, t('bootstrap.notes')),
        h('p', null, bootstrapState.notes)) : null,
      bootstrapHasScript ? h('p', { className: 'at-footnote' },
        bootstrapState?.auto ? t('bootstrap.autoReuse') : t('bootstrap.autoReuseOff')) : null,
      bootstrapState?.autoBlocked ? h('p', { className: 'at-alert' }, t('bootstrap.autoPaused')) : null,
      bootstrapState?.lastReadyAt ? h('p', { className: 'at-footnote' },
        t('bootstrap.readyAt', { time: formatTime(bootstrapState.lastReadyAt) })) : null,
      h('div', { className: 'at-actions' },
        ...bootstrapActions,
        bootstrapState?.lastRunId ? h('button', {
          type: 'button', className: 'at-button at-outline',
          onClick: () => openRunInHistory(bootstrapState.lastRunId),
        }, t('overview.viewRun')) : null)) : null

      const assetProjects = data?.projects ?? []
      const assetProjectValue = form.isNew ? '' : (form.id ?? '')
      const assetProjectPicker = h('section', { className: 'at-card at-asset-project' },
        h('div', { className: 'at-field' },
          h('label', { htmlFor: 'at-assets-project' }, t('assets.projectLabel')),
          h('select', {
            id: 'at-assets-project', className: 'at-input at-select',
            value: assetProjectValue,
            disabled: !data || !assetProjects.length || !!busy || dirty,
            onChange: event => {
              const value = event.target.value
              if (value && value !== form.id) void selectProject(value)
            },
          },
          !assetProjectValue ? h('option', { key: 'placeholder', value: '' }, t('assets.selectProject')) : null,
          ...assetProjects.map(item => h('option', { key: item.id, value: item.id },
            projectOptionLabel(item, t))))),
        h('p', { className: 'at-footnote' }, t('assets.projectHint')))

      const caseDetailId = item => `at-case-detail-${String(item.id).replace(/[^A-Za-z0-9_-]/g, '-')}`
      const caseDetail = item => {
        const title = item.title || item.testName || item.id
        const location = item.file ? `${item.file}${item.line ? `:${item.line}` : ''}` : t('cases.missingValue')
        const steps = Array.isArray(item.steps) ? item.steps.filter(Boolean) : []
        const tags = Array.isArray(item.tags) ? item.tags.filter(Boolean) : []
        const logicPresent = !!item.preconditions || steps.length > 0 || !!item.expected
        const sourceKey = ['generated', 'manual', 'imported', 'discovered'].includes(item.source) ? item.source : 'manual'
        const warnings = []
        if (item.metadataMissing) warnings.push(t('cases.missingDescription'))
        if (item.codeStatus === 'missing') warnings.push(t('cases.codeMissing'))
        else if (item.codeStatus === 'unverified') warnings.push(t('cases.codeUnverified'))
        return h('div', {
          className: 'at-case-detail', id: caseDetailId(item), role: 'region', 'aria-label': title,
        },
        h('div', { className: 'at-case-detail-grid' },
          h('span', { className: 'at-case-detail-label' }, t('cases.codeLocation')),
          h('div', { className: 'at-case-detail-value' },
            h('code', { className: 'at-mono at-code' }, location)),
          h('span', { className: 'at-case-detail-label' }, t('cases.testName')),
          h('div', { className: 'at-case-detail-value' },
            h('code', { className: 'at-mono at-code' }, item.testName || t('cases.missingValue'))),
          h('span', { className: 'at-case-detail-label' }, t('cases.module')),
          h('div', { className: 'at-case-detail-value' }, caseModuleOf(item) || t('cases.uncategorized')),
          h('span', { className: 'at-case-detail-label' }, t('cases.source')),
          h('div', { className: 'at-case-detail-value' }, t(`cases.source.${sourceKey}`))),
        warnings.length ? h('div', { className: 'at-case-detail-block' },
          warnings.map((warning, index) => h('p', { className: 'at-case-warning', key: index }, warning))) : null,
        h('div', { className: 'at-case-detail-block' },
          h('p', { className: 'at-case-detail-label' }, t('cases.logic')),
          item.preconditions ? h('p', null,
            h('strong', null, `${t('cases.preconditions')}: `), item.preconditions) : null,
          steps.length ? h('div', { className: 'at-case-detail-block' },
            h('p', { className: 'at-case-detail-label' }, t('cases.steps')),
            h('ol', { className: 'at-case-steps' },
              steps.map((step, index) => h('li', { key: index }, step)))) : null,
          item.expected ? h('p', null,
            h('strong', null, `${t('cases.expected')}: `), item.expected) : null,
          logicPresent ? null : h('p', null, t('cases.noLogic'))),
        tags.length ? h('div', { className: 'at-case-detail-block' },
          h('p', { className: 'at-case-detail-label' }, t('cases.tags')),
          h('div', { className: 'at-case-tags' },
            tags.map(tag => h('span', { className: 'at-tag', key: tag }, tag)))) : null,
        item.notes ? h('div', { className: 'at-case-detail-block' },
          h('p', { className: 'at-case-detail-label' }, t('cases.notes')),
          h('p', null, item.notes)) : null)
      }

      const caseRow = item => {
        const title = item.title || item.testName || item.id
        const expanded = expandedCaseId === item.id
        const detailId = caseDetailId(item)
        return h('li', { className: 'at-case-item', key: item.id },
          h('button', {
            type: 'button', className: 'at-case-toggle',
            'aria-expanded': expanded, 'aria-controls': detailId,
            onClick: () => setExpandedCaseId(current => current === item.id ? '' : item.id),
          },
          h('span', { className: 'at-case-main' },
            h('span', { className: 'at-case-title-row' },
              h('span', { className: 'at-case-name' }, title),
              item.metadataMissing ? h('span', { className: 'at-case-badge at-case-badge-warn' }, t('cases.metadataMissing')) : null,
              item.codeStatus === 'missing' ? h('span', { className: 'at-case-badge at-case-badge-warn' }, t('cases.codeMissing')) : null),
            h('span', { className: 'at-case-summary' }, item.description || t('cases.missingDescription'))),
          h(ChevronIcon, { open: expanded })),
          expanded ? caseDetail(item) : null)
      }

      const caseToolbar = h('div', { className: 'at-case-toolbar' },
        h('div', { className: 'at-case-filters', role: 'group', 'aria-label': t('cases.filterLabel') },
          caseFilterOptions.map(option => h('button', {
            key: option.key, type: 'button', className: 'at-case-filter',
            'aria-pressed': caseActiveFilter === option.key,
            onClick: () => { setCaseSuiteFilter(option.key); setExpandedCaseId('') },
          }, `${option.title} ${option.count}`))),
        h('div', { className: 'at-case-tools' },
          h('input', {
            id: 'at-case-search', type: 'search', className: 'at-input at-case-search',
            'aria-label': t('cases.searchLabel'), placeholder: t('cases.searchPlaceholder'),
            value: caseSearch,
            onChange: event => { setCaseSearch(event.target.value); setExpandedCaseId('') },
          }),
          h('select', {
            id: 'at-case-module-filter', className: 'at-input at-select at-case-module-filter',
            'aria-label': t('cases.moduleFilter'), value: caseActiveModule,
            onChange: event => { setCaseModuleFilter(event.target.value); setExpandedCaseId('') },
          },
          h('option', { value: 'all' }, t('cases.allModules')),
          caseModuleFilterOptions),
          h('div', { className: 'at-segments', role: 'group', 'aria-label': t('cases.groupBy') },
            h('button', {
              type: 'button', className: 'at-segment', 'aria-pressed': caseGroupBy === 'suite',
              onClick: () => { setCaseGroupBy('suite'); setExpandedCaseId('') },
            }, t('cases.bySuite')),
            h('button', {
              type: 'button', className: 'at-segment', 'aria-pressed': caseGroupBy === 'module',
              onClick: () => { setCaseGroupBy('module'); setExpandedCaseId('') },
            }, t('cases.byModule')))))

      const caseGroupsView = h('div', { className: 'at-case-groups' },
        caseGroups.map(group => h('section', { className: 'at-case-group', key: group.key },
          h('div', { className: 'at-case-group-head' },
            h('h3', null, group.title),
            h('span', null, t('cases.count', { count: group.count }))),
          group.subgroups.map(subgroup => h('div', { className: 'at-case-subgroup', key: subgroup.key },
            h('div', { className: 'at-case-subgroup-head' },
              h('h4', null, subgroup.title),
              h('span', null, t('cases.count', { count: subgroup.count }))),
            h('ul', { className: 'at-case-list' }, subgroup.cases.map(caseRow)))))))

      const caseAiComposer = caseAiOpen ? h('section', { className: 'at-case-ai', 'aria-label': t('cases.aiTitle') },
        h('div', { className: 'at-case-ai-head' },
          h('div', null,
            h('h3', null, t('cases.aiTitle')),
            h('p', null, t('cases.aiDescription'))),
          h('button', {
            type: 'button', className: 'at-button at-outline', 'aria-label': t('cases.aiCancel'),
            onClick: () => setCaseAiOpen(false),
          }, '×')),
        h('form', {
          className: 'at-case-ai-form',
          onSubmit: event => { event.preventDefault(); void submitCaseAi() },
        },
        h('div', { className: 'at-field' },
          h('label', null, t('cases.aiMode')),
          h('div', { className: 'at-segments', role: 'group', 'aria-label': t('cases.aiMode') },
            h('button', {
              type: 'button', className: 'at-segment', 'aria-pressed': caseAiMode === 'generate',
              onClick: () => { setCaseAiMode('generate'); setCaseAiError('') },
            }, t('cases.aiModeGenerate')),
            h('button', {
              type: 'button', className: 'at-segment', 'aria-pressed': caseAiMode === 'modify',
              onClick: () => { setCaseAiMode('modify'); setCaseAiError('') },
            }, t('cases.aiModeModify')))),
        h('div', { className: 'at-case-ai-row' },
          h('div', { className: 'at-field' },
            h('label', { htmlFor: 'at-case-ai-suite' }, t('cases.aiSuite')),
            h('select', {
              id: 'at-case-ai-suite', className: 'at-input at-select', value: caseAiSuite,
              onChange: event => {
                setCaseAiSuite(event.target.value)
                setCaseAiIds([])
                setCaseAiSearch('')
                setCaseAiError('')
              },
            }, CASE_SUITES.map(suite => h('option', { key: suite, value: suite }, t(`type.${suite}`))))),
          caseAiMode === 'generate' ? h('div', { className: 'at-field' },
            h('label', { htmlFor: 'at-case-ai-module' }, t('cases.aiModule')),
            h('input', {
              id: 'at-case-ai-module', type: 'text', className: 'at-input',
              placeholder: t('cases.aiModulePlaceholder'), value: caseAiModule,
              list: 'at-case-ai-module-list',
              onChange: event => setCaseAiModule(event.target.value),
            }),
            h('datalist', { id: 'at-case-ai-module-list' },
              caseAiModules.map(module => h('option', { key: module, value: module }))),
            h('small', null, t('cases.aiModuleHint')),
            caseAiModules.length ? h('div', { className: 'at-case-chips' },
              caseAiModules.slice(0, 12).map(module => h('button', {
                key: module, type: 'button', className: 'at-case-chip',
                onClick: () => setCaseAiModule(module),
              }, module))) : null) : null),
        caseAiMode === 'modify' ? h('div', { className: 'at-field' },
          h('label', { htmlFor: 'at-case-ai-search' }, t('cases.aiCases')),
          h('input', {
            id: 'at-case-ai-search', type: 'search', className: 'at-input',
            placeholder: t('cases.aiCaseSearch'), value: caseAiSearch,
            onChange: event => setCaseAiSearch(event.target.value),
          }),
          caseAiCases.some(item => item.metadataMissing) ? h('div', { className: 'at-case-ai-actions' },
            h('button', {
              type: 'button', className: 'at-case-chip',
              onClick: selectMissingCaseMetadata,
            }, t('cases.aiSelectMissing'))) : null,
          h('div', { className: 'at-case-ai-cases' },
            caseAiCases.length
              ? caseAiCases.map(item => h('label', { className: 'at-case-ai-case', key: item.id },
                h('input', {
                  type: 'checkbox', checked: caseAiIds.includes(item.id),
                  onChange: event => toggleCaseAiCase(item.id, event.target.checked),
                }),
                h('span', { className: 'at-case-ai-case-text' },
                  h('span', null, item.title || item.testName),
                  h('code', { className: 'at-mono at-case-ai-case-file' },
                    `${item.file}${item.line ? `:${item.line}` : ''}`))))
              : h('p', { className: 'at-empty' }, t('cases.aiCasesEmpty'))),
          h('small', null, t('cases.aiSelected', { count: caseAiIds.length }))) : null,
        h('div', { className: 'at-field' },
          h('label', { htmlFor: 'at-case-ai-prompt' }, t('cases.aiPrompt')),
          h('textarea', {
            id: 'at-case-ai-prompt', className: 'at-textarea', rows: 3, maxLength: 4000,
            placeholder: t('cases.aiPromptPlaceholder'), value: caseAiPrompt,
            onChange: event => setCaseAiPrompt(event.target.value),
          })),
        caseAiError ? h('p', { className: 'at-alert', role: 'alert' }, caseAiError) : null,
        h('div', { className: 'at-case-ai-actions' },
          h('button', {
            type: 'submit', className: 'at-button at-primary', disabled: caseAiBusy,
          }, caseAiBusy ? t('cases.aiWorking') : t('cases.aiSubmit')),
          h('button', {
            type: 'button', className: 'at-button at-outline',
            onClick: () => setCaseAiOpen(false),
          }, t('cases.aiCancel'))))) : null

      const mapModules = Array.isArray(projectMap?.modules) ? projectMap.modules : []
      const mapAreas = Array.isArray(projectMap?.areas) ? projectMap.areas : []
      const mapGaps = projectMap?.gaps ?? {}
      const mapGapCount = (mapGaps.modulesWithoutCatalogCases?.length ?? 0)
        + (mapGaps.unmappedModules?.length ?? 0)
        + (mapGaps.unmappedAreas?.length ?? 0)
      const mapGapLines = [
        mapGaps.modulesWithoutCatalogCases?.length
          ? t('cases.mapModulesWithoutCases', { count: mapGaps.modulesWithoutCatalogCases.length }) : null,
        mapGaps.modulesWithoutAnyCases?.length
          ? t('cases.mapModulesWithoutAnyCases', { count: mapGaps.modulesWithoutAnyCases.length }) : null,
        mapGaps.unmappedModules?.length
          ? t('cases.mapUnmappedModules', { count: mapGaps.unmappedModules.length }) : null,
        mapGaps.unmappedAreas?.length
          ? t('cases.mapUnmappedAreas', { count: mapGaps.unmappedAreas.length }) : null,
        Number.isInteger(mapGaps.discoveredTests) && mapGaps.discoveredTests > 0
          ? t('cases.mapDiscoveredTests', { count: mapGaps.discoveredTests }) : null,
      ].filter(Boolean)
      const mapModuleRows = (() => {
        const byParent = new Map()
        for (const module of mapModules) {
          const parent = module.parentId && mapModules.some(item => item.id === module.parentId)
            ? module.parentId : null
          if (!byParent.has(parent)) byParent.set(parent, [])
          byParent.get(parent).push(module)
        }
        for (const list of byParent.values()) {
          list.sort((left, right) => String(left.name).localeCompare(String(right.name)))
        }
        const rows = []
        const seen = new Set()
        const visit = (parent, depth) => {
          for (const module of byParent.get(parent) ?? []) {
            if (seen.has(module.id)) continue
            seen.add(module.id)
            rows.push({ module, depth })
            visit(module.id, depth + 1)
          }
        }
        visit(null, 0)
        for (const module of mapModules) {
          if (!seen.has(module.id)) rows.push({ module, depth: 0 })
        }
        return rows
      })()
      const mapDisabled = !!activeMapRun || caseMapBusy || !project
      const mapButtonLabel = (activeMapRun || caseMapBusy)
        ? t('cases.mapReading')
        : (projectMap?.exists ? t('cases.mapRefresh') : t('cases.mapRead'))
      const caseMapCard = caseData && projectMap ? h('section', {
        className: 'at-project-map', 'aria-label': t('cases.mapTitle'),
      },
      h('div', { className: 'at-project-map-head' },
        h('div', { className: 'at-project-map-title' },
          h('h3', null, t('cases.mapTitle')),
          h('p', null, t('cases.mapDescription'))),
        h('span', { className: `at-project-map-status at-project-map-status-${mapStatus}` },
          t(`cases.mapStatus.${mapStatus}`))),
      projectMap.sourceMissing
        ? h('p', { className: 'at-banner' }, t('cases.mapSourceMissing')) : null,
      projectMap.error
        ? h('p', { className: 'at-alert', role: 'alert' }, projectMap.error) : null,
      mapState?.status === 'failed' && mapState.lastError
        ? h('p', { className: 'at-alert', role: 'alert' }, t('cases.mapLastError', { error: mapState.lastError })) : null,
      caseMapError
        ? h('p', { className: 'at-alert', role: 'alert' }, caseMapError) : null,
      projectMap.exists ? h('div', { className: 'at-project-map-summary' },
        h('span', { className: 'at-project-map-count' }, t('cases.mapModules', { count: mapModules.length })),
        h('span', { className: 'at-project-map-count' }, t('cases.mapAreas', { count: mapAreas.length })),
        h('span', { className: 'at-project-map-count' }, t('cases.mapGaps', { count: mapGapCount }))) : null,
      projectMap.exists && mapGapLines.length ? h('div', { className: 'at-project-map-gaps' },
        mapGapLines.map((line, index) => h('span', { className: 'at-project-map-gap', key: index }, line))) : null,
      h('form', {
        className: 'at-project-map-form',
        onSubmit: event => { event.preventDefault(); void submitProjectMap() },
      },
      h('label', { className: 'at-project-map-prompt-label', htmlFor: 'at-case-map-prompt' }, t('cases.mapPrompt')),
      h('div', { className: 'at-project-map-form-row' },
        h('input', {
          id: 'at-case-map-prompt', type: 'text', className: 'at-input',
          placeholder: t('cases.mapPromptPlaceholder'), value: caseMapPrompt, disabled: mapDisabled,
          onChange: event => setCaseMapPrompt(event.target.value),
        }),
        h('button', {
          type: 'submit', className: 'at-button at-primary', disabled: mapDisabled,
          'aria-busy': activeMapRun || caseMapBusy,
        }, mapButtonLabel))),
      projectMap.exists ? h('details', {
        className: 'at-details at-project-map-tree', open: caseMapOpen,
        onToggle: event => setCaseMapOpen(!!event?.currentTarget?.open),
      },
      h('summary', null, caseMapOpen ? t('cases.mapHide') : t('cases.mapShow')),
      h('div', { className: 'at-project-map-tree-body' },
        h('h4', null, t('cases.mapModulesTitle')),
        mapModuleRows.length
          ? h('ul', { className: 'at-project-map-modules' },
            mapModuleRows.map(({ module, depth }) => h('li', {
              key: module.id,
              className: `at-project-map-module at-project-map-depth-${Math.min(depth, 3)}`,
            },
            h('div', { className: 'at-project-map-module-head' },
              h('strong', null, module.name),
              h('span', { className: 'at-project-map-module-count' },
                t('cases.mapModuleCases', { count: module.caseCount ?? 0 }))),
            module.description
              ? h('p', { className: 'at-project-map-module-desc' }, module.description) : null,
            Array.isArray(module.paths) && module.paths.length ? h('div', { className: 'at-project-map-paths' },
              module.paths.slice(0, 4).map(path => h('code', {
                key: path, className: 'at-mono at-code',
              }, path)),
              module.paths.length > 4
                ? h('span', { className: 'at-project-map-more' }, `+${module.paths.length - 4}`) : null) : null)))
          : h('p', { className: 'at-empty' }, t('cases.mapNoModules')),
        h('h4', null, t('cases.mapAreasTitle')),
        mapAreas.length
          ? h('ul', { className: 'at-project-map-areas' },
            mapAreas.map(area => h('li', { key: area.id, className: 'at-project-map-area' },
              h('strong', null, area.name),
              h('code', { className: 'at-mono at-code' }, area.path),
              area.summary ? h('span', { className: 'at-project-map-area-desc' }, area.summary) : null)))
          : h('p', { className: 'at-empty' }, t('cases.mapNoAreas')))) : null) : null

      const caseManager = h('section', { className: 'at-card at-case-manager' },
        h('div', { className: 'at-case-manager-head' },
          h('div', { className: 'at-case-manager-title' },
            h('h2', null, t('cases.managerTitle')),
            h('p', null, t('cases.catalogPath', { path: caseData?.path || 'docs/testing/test-cases.json' }))),
          h('div', { className: 'at-actions' },
            h('button', {
              type: 'button', className: 'at-button at-outline', disabled: caseView.loading,
              onClick: () => setCaseReload(value => value + 1),
            }, t('cases.refresh')),
            h('button', {
              type: 'button', className: 'at-button at-primary',
              'aria-expanded': caseAiOpen,
              onClick: () => { if (caseAiOpen) setCaseAiOpen(false); else openCaseAi() },
            }, t('cases.ai')))),
        activeCaseTasks.length ? h('p', { className: 'at-banner' },
          t('cases.activeTask', { title: activeCaseTasks[0].title })) : null,
        caseView.error ? h('p', { className: 'at-alert', role: 'alert' }, caseView.error) : null,
        caseData?.error ? h('p', { className: 'at-alert', role: 'alert' }, caseData.error) : null,
        caseData && !caseData.hasCatalog && caseItems.length
          ? h('p', { className: 'at-banner' }, t('cases.catalogMissing')) : null,
        caseMapCard,
        caseAiComposer,
        caseLoading ? h('p', { className: 'at-empty', role: 'status' }, h(Spin), t('cases.loading'))
          : !caseData && caseView.error ? null
            : caseItems.length === 0 ? h('p', { className: 'at-empty' }, t('cases.empty'))
              : h('div', { className: 'at-case-body' },
                caseToolbar,
                visibleCaseItems.length === 0
                  ? h('p', { className: 'at-empty' }, caseActiveModule !== 'all' ? t('cases.moduleEmpty') : t('cases.filteredEmpty'))
                  : caseGroupsView))

      const directoryField = h('div', { className: 'at-field' },
        h('label', { htmlFor: 'at-directory' }, t('directory.label')),
        h('div', { className: 'at-dir' },
          h('input', {
            id: 'at-directory', className: 'at-input', type: 'text', autoComplete: 'off', spellCheck: false,
            placeholder: t('directory.placeholder'), value: form.directory, disabled: !!busy,
            onChange: event => update({ directory: event.target.value }),
          }),
          h('button', { type: 'button', className: 'at-button at-outline', disabled: !!busy, onClick: () => { void pickDirectory() } },
            t('directory.choose'))),
        h('small', null, t('directory.hint')))

      const repoField = h('div', { className: 'at-field' },
        h('label', { htmlFor: 'at-repo' }, t('repo.label')),
        h('input', {
          id: 'at-repo', className: 'at-input', type: 'text', autoComplete: 'off', spellCheck: false,
          placeholder: t('repo.placeholder'), value: form.repo, disabled: !!busy,
          onChange: event => update({ repo: event.target.value }),
        }),
        h('small', null, t('repo.hint')))

      const testCommandField = h('div', { className: 'at-field' },
        h('label', { htmlFor: 'at-test-command' }, t('testCommand.label')),
        h('input', {
          id: 'at-test-command', className: 'at-input at-mono', type: 'text', autoComplete: 'off', spellCheck: false,
          placeholder: t('testCommand.placeholder'), value: form.testCommand, disabled: !!busy,
          onChange: event => update({ testCommand: event.target.value }),
        }),
        h('small', null, t('testCommand.hint')))

      const integrationCommandField = h('div', { className: 'at-field' },
        h('label', { htmlFor: 'at-integration-command' }, t('integrationCommand.label')),
        h('input', {
          id: 'at-integration-command', className: 'at-input at-mono', type: 'text', autoComplete: 'off', spellCheck: false,
          placeholder: t('integrationCommand.placeholder'), value: form.integrationCommand, disabled: !!busy,
          onChange: event => update({ integrationCommand: event.target.value }),
        }),
        h('small', null, t('integrationCommand.hint')))

      const apiE2eCommandField = h('div', { className: 'at-field' },
        h('label', { htmlFor: 'at-api-e2e-command' }, t('apiE2eCommand.label')),
        h('input', {
          id: 'at-api-e2e-command', className: 'at-input at-mono', type: 'text', autoComplete: 'off', spellCheck: false,
          placeholder: t('apiE2eCommand.placeholder'), value: form.apiE2eCommand, disabled: !!busy,
          onChange: event => update({ apiE2eCommand: event.target.value }),
        }),
        h('small', null, t('apiE2eCommand.hint')))

      const apiE2eRequiredEnvField = h('div', { className: 'at-field' },
        h('label', { htmlFor: 'at-api-e2e-required-env' }, t('apiE2eRequiredEnv.label')),
        h('input', {
          id: 'at-api-e2e-required-env', className: 'at-input at-mono', type: 'text', autoComplete: 'off', spellCheck: false,
          placeholder: t('apiE2eRequiredEnv.placeholder'), value: form.apiE2eRequiredEnv, disabled: !!busy,
          onChange: event => update({ apiE2eRequiredEnv: event.target.value }),
        }),
        h('small', null, t('apiE2eRequiredEnv.hint')))

      const browserE2eCommandField = h('div', { className: 'at-field' },
        h('label', { htmlFor: 'at-browser-e2e-command' }, t('browserE2eCommand.label')),
        h('input', {
          id: 'at-browser-e2e-command', className: 'at-input at-mono', type: 'text', autoComplete: 'off', spellCheck: false,
          placeholder: t('browserE2eCommand.placeholder'), value: form.browserE2eCommand, disabled: !!busy,
          onChange: event => update({ browserE2eCommand: event.target.value }),
        }),
        h('small', null, t('browserE2eCommand.hint')))

      const benchmarkCommandField = h('div', { className: 'at-field' },
        h('label', { htmlFor: 'at-benchmark-command' }, t('benchmarkCommand.label')),
        h('input', {
          id: 'at-benchmark-command', className: 'at-input at-mono', type: 'text', autoComplete: 'off', spellCheck: false,
          placeholder: t('benchmarkCommand.placeholder'), value: form.benchmarkCommand, disabled: !!busy,
          onChange: event => update({ benchmarkCommand: event.target.value }),
        }),
        h('small', null, t('benchmarkCommand.hint')))

      const projectGroup = h('div', { className: 'at-settings-body' },
        h('h2', null, t('settings.group.project')),
        directoryField,
        repoField,
        testCommandField,
        integrationCommandField,
        apiE2eCommandField,
        apiE2eRequiredEnvField,
        browserE2eCommandField,
        benchmarkCommandField,
        h('p', { className: 'at-footnote' }, t('stateDir'), ' ',
          h('code', { className: 'at-mono at-code' }, data?.stateDir ?? '—')))

      const coverageGroup = h('div', { className: 'at-settings-body' },
        h('h2', null, t('settings.group.coverage')),
        h(SwitchRow, {
          id: 'at-coverage-label', label: t('coverage.enabledLabel'),
          description: t('coverage.enabledDescription'),
          checked: form.coverageEnabled, disabled: !!busy,
          onChange: value => update({ coverageEnabled: value }),
        }),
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
        form.coverageEnabled ? h(SwitchRow, {
          id: 'at-coverage-per-file-label', label: t('coverage.perFileLabel'),
          description: t('coverage.perFileDescription'),
          checked: form.coveragePerFile, disabled: !!busy,
          onChange: value => update({ coveragePerFile: value }),
        }) : null)

      const regressionGroup = h('div', { className: 'at-settings-body' },
        h('h2', null, t('settings.group.regression')),
        h(SwitchRow, {
          id: 'at-regression-label', label: t('regression.enabledLabel'),
          description: t('regression.enabledDescription'),
          checked: form.regressionEnabled, disabled: !!busy,
          onChange: value => update({ regressionEnabled: value }),
        }),
        h('div', { className: 'at-field' },
          h('label', { htmlFor: 'at-regression-replay' }, t('regression.replayLabel')),
          h('input', {
            id: 'at-regression-replay', className: 'at-input at-mono', type: 'text', autoComplete: 'off', spellCheck: false,
            value: form.regressionReplayCommand, disabled: !!busy,
            onChange: event => update({ regressionReplayCommand: event.target.value }),
          }),
          h('small', null, t('regression.replayHint'))),
        h('div', { className: 'at-field' },
          h('label', { htmlFor: 'at-regression-record' }, t('regression.recordLabel')),
          h('input', {
            id: 'at-regression-record', className: 'at-input at-mono', type: 'text', autoComplete: 'off', spellCheck: false,
            value: form.regressionRecordCommand, disabled: !!busy,
            onChange: event => update({ regressionRecordCommand: event.target.value }),
          }),
          h('small', null, t('regression.recordHint'))),
        h('div', { className: 'at-field' },
          h('label', { htmlFor: 'at-regression-refresh' }, t('regression.refreshLabel')),
          h('input', {
            id: 'at-regression-refresh', className: 'at-input at-mono', type: 'text', autoComplete: 'off', spellCheck: false,
            value: form.regressionRefreshCommand, disabled: !!busy,
            onChange: event => update({ regressionRefreshCommand: event.target.value }),
          }),
          h('small', null, t('regression.refreshHint'))),
        h('div', { className: 'at-field' },
          h('label', { htmlFor: 'at-regression-select' }, t('regression.selectLabel')),
          h('input', {
            id: 'at-regression-select', className: 'at-input at-mono', type: 'text', autoComplete: 'off', spellCheck: false,
            placeholder: t('regression.selectPlaceholder'), value: form.regressionSelectCommand, disabled: !!busy,
            onChange: event => update({ regressionSelectCommand: event.target.value }),
          }),
          h('small', null, t('regression.selectHint'))),
        h('div', { className: 'at-field' },
          h('label', { htmlFor: 'at-regression-fixtures' }, t('regression.fixtureDirsLabel')),
          h('input', {
            id: 'at-regression-fixtures', className: 'at-input at-mono', type: 'text', autoComplete: 'off', spellCheck: false,
            value: form.regressionFixtureDirs, disabled: !!busy,
            onChange: event => update({ regressionFixtureDirs: event.target.value }),
          }),
          h('small', null, t('regression.fixtureDirsHint'))),
        h('div', { className: 'at-field' },
          h('label', { htmlFor: 'at-regression-manifest' }, t('regression.manifestLabel')),
          h('input', {
            id: 'at-regression-manifest', className: 'at-input at-mono', type: 'text', autoComplete: 'off', spellCheck: false,
            value: form.regressionManifest, disabled: !!busy,
            onChange: event => update({ regressionManifest: event.target.value }),
          }),
          h('small', null, t('regression.manifestHint'))),
        h(SwitchRow, {
          id: 'at-regression-pr-label', label: t('regression.runOnPrLabel'),
          description: t('regression.runOnPrDescription'),
          checked: form.regressionRunOnPr, disabled: !!busy,
          onChange: value => update({ regressionRunOnPr: value }),
        }))

      const settingsPage = h('form', {
        className: 'at-page-content',
        onSubmit: event => { event.preventDefault(); void save() },
      },
      h(PageHeader, {
        title: t('settings.title'),
        description: form.isNew ? t('settings.newDescription') : t('settings.description'),
      }),
      h('div', { className: 'at-settings' },
        h('nav', { className: 'at-settings-nav', 'aria-label': t('settings.groupLabel') },
          SETTINGS_GROUPS.map(group => h('button', {
            key: group, type: 'button', className: 'at-settings-link',
            'aria-current': route.group === group ? 'page' : undefined,
            onClick: () => setRoute(previous => ({ ...previous, group })),
          }, t(`settings.group.${group}`)))),
        route.group === 'regression' ? regressionGroup : route.group === 'coverage' ? coverageGroup : projectGroup),
      saveBar)

      const futureSuites = []

      const futureTriggers = [
        { key: 'schedule', titleKey: 'timing.schedule', descKey: 'timing.scheduleDescription' },
      ]

      const futureList = items => h('ul', { className: 'at-future-list' },
        items.map(item => h('li', { className: 'at-future-item', key: item.key },
          h('div', { className: 'at-future-info' },
            h('strong', null, t(item.titleKey)),
            h('p', null, t(item.descKey))),
          h('span', { className: 'at-tag' }, t('suites.notImplemented')))))

      const unitSuite = h('section', { className: 'at-card at-suite' },
        h('div', { className: 'at-suite-head' },
          h('div', { className: 'at-suite-info' },
            h('h2', null, t('suites.unit')),
            h('p', null, t('suites.unitDescription'))),
          h('span', { className: 'at-tag' }, t('suites.available'))),
        h('div', { className: 'at-suite-meta' },
          h('span', null, h('span', { className: 'at-details-label' }, t('run.command')), ' ',
            h('code', { className: 'at-mono at-code' }, form.testCommand.trim() || t('suites.commandAuto'))),
          form.coverageEnabled ? h('span', null, t('coverage.enabledLabel')) : null),
        h('p', { className: 'at-footnote' }, t('suites.configureHint')),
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
          : dirty ? h('p', { className: 'at-status' }, t('run.dirty')) : null)

      const integrationSuite = h('section', { className: 'at-card at-suite' },
        h('div', { className: 'at-suite-head' },
          h('div', { className: 'at-suite-info' },
            h('h2', null, t('suites.integration')),
            h('p', null, t('suites.integrationDescription'))),
          h('span', { className: 'at-tag' }, t('suites.available'))),
        h('div', { className: 'at-suite-meta' },
          h('span', null, h('span', { className: 'at-details-label' }, t('run.command')), ' ',
            h('code', { className: 'at-mono at-code' }, form.integrationCommand.trim() || t('suites.integrationCommandAuto'))),
          h('span', null, t('suites.integrationNoCoverage'))),
        h('p', { className: 'at-footnote' }, t('suites.integrationHint')),
        integrationFocusField,
        h('div', { className: 'at-actions' },
          h('button', {
            type: 'button', className: 'at-button at-primary', disabled: !canRun || !!busy,
            onClick: () => { void startRun('generate', { type: 'integration' }) },
          }, busy === 'integration-generate' ? h(Spin) : null,
          busy === 'integration-generate' ? t('run.generating') : t('run.generateIntegration')),
          h('button', {
            type: 'button', className: 'at-button at-outline', disabled: !canRun || !!busy,
            onClick: () => { void startRun('verify', { type: 'integration' }) },
          }, busy === 'integration-verify' ? h(Spin) : null,
          busy === 'integration-verify' ? t('run.verifying') : t('run.verifyIntegration'))),
        h('p', { className: 'at-footnote' }, t('run.chatHint')),
        !project ? h('p', { className: 'at-status' }, t('run.noProject'))
          : dirty ? h('p', { className: 'at-status' }, t('run.dirty')) : null)

      const advancedSuiteCard = (options) => h('section', { className: 'at-card at-suite', key: options.type },
        h('div', { className: 'at-suite-head' },
          h('div', { className: 'at-suite-info' },
            h('h2', null, t(options.titleKey)),
            h('p', null, t(options.descriptionKey))),
          h('span', { className: 'at-tag' }, t('suites.available'))),
        h('div', { className: 'at-suite-meta' },
          h('span', null, h('span', { className: 'at-details-label' }, t('run.command')), ' ',
            h('code', { className: 'at-mono at-code' },
              (form[options.commandField] ?? '').trim() || t('suites.commandAuto'))),
          options.meta ?? null,
          h('span', null, t('suites.noUnitCoverage'))),
        h('p', { className: 'at-footnote' }, t(options.hintKey)),
        options.focusField,
        h('div', { className: 'at-actions' },
          h('button', {
            type: 'button', className: 'at-button at-primary', disabled: !canRun || !!busy,
            onClick: () => { void startRun('generate', { type: options.type }) },
          }, busy === `${options.type}-generate` ? h(Spin) : null,
          busy === `${options.type}-generate` ? t('run.generating') : t(options.generateLabel)),
          h('button', {
            type: 'button', className: 'at-button at-outline', disabled: !canRun || !!busy,
            onClick: () => { void startRun('verify', { type: options.type }) },
          }, busy === `${options.type}-verify` ? h(Spin) : null,
          busy === `${options.type}-verify` ? t('run.verifying') : t(options.verifyLabel))),
        h('p', { className: 'at-footnote' }, t('run.chatHint')),
        !project ? h('p', { className: 'at-status' }, t('run.noProject'))
          : dirty ? h('p', { className: 'at-status' }, t('run.dirty')) : null)

      const apiEnvNames = form.apiE2eRequiredEnv.split(/[,\n]/).map(item => item.trim()).filter(Boolean)
      const apiE2eSuite = advancedSuiteCard({
        type: 'api_e2e',
        titleKey: 'suites.e2eApi',
        descriptionKey: 'suites.e2eApiDescription',
        hintKey: 'suites.apiE2eHint',
        commandField: 'apiE2eCommand',
        focusField: apiE2eFocusField,
        generateLabel: 'run.generateApiE2e',
        verifyLabel: 'run.verifyApiE2e',
        meta: apiEnvNames.length
          ? h('span', null, t('suites.apiE2eRequiredEnv', { names: apiEnvNames.join(', ') }))
          : h('span', null, t('suites.apiE2eNoRequiredEnv')),
      })
      const browserE2eSuite = advancedSuiteCard({
        type: 'browser_e2e',
        titleKey: 'suites.e2eBrowser',
        descriptionKey: 'suites.e2eBrowserDescription',
        hintKey: 'suites.browserE2eHint',
        commandField: 'browserE2eCommand',
        focusField: browserE2eFocusField,
        generateLabel: 'run.generateBrowserE2e',
        verifyLabel: 'run.verifyBrowserE2e',
      })
      const benchmarkSuite = advancedSuiteCard({
        type: 'benchmark',
        titleKey: 'suites.benchmark',
        descriptionKey: 'suites.benchmarkDescription',
        hintKey: 'suites.benchmarkHint',
        commandField: 'benchmarkCommand',
        focusField: benchmarkFocusField,
        generateLabel: 'run.generateBenchmark',
        verifyLabel: 'run.verifyBenchmark',
      })

      const regressionSuite = h('section', { className: 'at-card at-suite' },
        h('div', { className: 'at-suite-head' },
          h('div', { className: 'at-suite-info' },
            h('h2', null, t('suites.regression')),
            h('p', null, t('suites.regressionDescription'))),
          h('span', { className: 'at-tag' }, regressionConfigured ? t('regression.available') : t('regression.unavailable'))),
        regressionConfigured
          ? h('div', { className: 'at-suite-meta' },
              h('span', null, h('span', { className: 'at-details-label' }, t('run.command')), ' ',
                h('code', { className: 'at-mono at-code' }, regression.replayCommand)),
              h('span', null, regressionVerified ? t('regression.verified') : t('regression.needsVerify')),
              Array.isArray(regression?.fixtureDirs) && regression.fixtureDirs.length
                ? h('span', null, t('regression.fixtureDirsLabel'), ': ',
                    h('code', { className: 'at-mono at-code' }, regression.fixtureDirs.join(', ')))
                : null)
          : h('p', { className: 'at-status' }, t('regression.notConfigured')),
        h('p', { className: 'at-footnote' }, t('suites.regressionConfigureHint')),
        regressionFocusField,
        h('div', { className: 'at-actions' },
          h('button', {
            type: 'button', className: 'at-button at-primary', disabled: !canRun || !!busy,
            onClick: () => { void requestRegression('generate') },
          }, busy === 'regression-generate' ? h(Spin) : null,
          busy === 'regression-generate' ? t('regression.generating') : t('regression.generate')),
          h('button', {
            type: 'button', className: 'at-button at-outline', disabled: !canRun || !!busy || !regressionConfigured,
            onClick: () => { void requestRegression('verify') },
          }, busy === 'regression-verify' ? h(Spin) : null,
          busy === 'regression-verify' ? t('regression.verifying') : t('regression.run')),
          h('button', {
            type: 'button', className: 'at-button at-outline',
            disabled: !canRun || !!busy || !regression?.recordCommand,
            onClick: () => requestRegression('record'),
          }, busy === 'regression-record' ? h(Spin) : null,
          busy === 'regression-record' ? t('regression.recording') : t('regression.record')),
          h('button', {
            type: 'button', className: 'at-button at-outline',
            disabled: !canRun || !!busy || !regression?.refreshCommand,
            onClick: () => requestRegression('refresh'),
          }, busy === 'regression-refresh' ? h(Spin) : null,
          busy === 'regression-refresh' ? t('regression.refreshing') : t('regression.refresh'))),
        pendingRegression
          ? h('div', { className: 'at-banner', role: 'status' },
              h('span', null, pendingRegression === 'record' ? t('regression.recordConfirm') : t('regression.refreshConfirm')),
              h('div', { className: 'at-actions' },
                h('button', {
                  type: 'button', className: 'at-button at-outline', disabled: !!busy,
                  onClick: () => { setPendingRegression('') },
                }, t('regression.cancel')),
                h('button', {
                  type: 'button', className: 'at-button at-primary', disabled: !!busy,
                  onClick: () => { requestRegression(pendingRegression, true) },
                }, t('regression.confirm'))))
          : null,
        h('p', { className: 'at-footnote' }, t('run.chatHint')),
        !project ? h('p', { className: 'at-status' }, t('run.noProject'))
          : dirty ? h('p', { className: 'at-status' }, t('run.dirty')) : null)

      const activeCard = active ? h('div', { className: 'at-active' },
        h('div', { className: 'at-active-head' },
          h('span', { className: 'at-dot', 'data-status': active.status, 'aria-hidden': 'true' }),
          h('span', { className: 'at-active-title' }, active.title),
          h('span', { className: 'at-run-status', 'data-status': active.status }, t(`status.${active.status}`))),
        active.focus ? h('p', { className: 'at-run-summary' }, t('run.focusLine', { focus: active.focus })) : null,
        h('div', {
          className: 'at-progress', role: 'progressbar', 'aria-label': t('run.progress'), 'aria-valuetext': t(`status.${active.status}`),
        }, h('div', { className: 'at-progress-bar' })),
        queuedCount > 0 ? h('p', { className: 'at-status' }, t('run.queuedCount', { count: queuedCount })) : null,
        summaryFor(active) ? h('p', { className: 'at-run-summary' }, summaryFor(active)) : null,
        detailsFor(active),
        sessionButton(active) ? h('div', { className: 'at-actions' }, sessionButton(active)) : null) : null

      const suiteSummary = project ? h(Section, {
        title: t('suites.title'),
        action: h('button', {
          type: 'button', className: 'at-button at-outline',
          onClick: () => selectPage('suites'),
        }, t('overview.manageSuites')),
      },
      h('div', { className: 'at-suite-line' },
        h('div', { className: 'at-suite-info' },
          h('strong', null, t('suites.unit')),
          h('p', null, t('suites.unitDescription'))),
        h('span', { className: 'at-status' },
          latestRun ? [h('span', { key: 'status', className: 'at-dot', 'data-status': latestRun.status, 'aria-hidden': 'true' }),
            t(`status.${latestRun.status}`)] : t('overview.noRun'))),
      h('div', { className: 'at-suite-line' },
        h('div', { className: 'at-suite-info' },
          h('strong', null, t('suites.integration')),
          h('p', null, t('suites.integrationDescription'))),
        h('span', { className: 'at-status' },
          latestIntegrationRun ? [h('span', { key: 'status', className: 'at-dot', 'data-status': latestIntegrationRun.status, 'aria-hidden': 'true' }),
            t(`status.${latestIntegrationRun.status}`)] : t('overview.noRun'))),
      h('div', { className: 'at-suite-line' },
        h('div', { className: 'at-suite-info' },
          h('strong', null, t('suites.e2eApi')),
          h('p', null, t('suites.e2eApiDescription'))),
        h('span', { className: 'at-status' },
          latestApiE2eRun ? [h('span', { key: 'status', className: 'at-dot', 'data-status': latestApiE2eRun.status, 'aria-hidden': 'true' }),
            t(`status.${latestApiE2eRun.status}`)] : t('overview.noRun'))),
      h('div', { className: 'at-suite-line' },
        h('div', { className: 'at-suite-info' },
          h('strong', null, t('suites.e2eBrowser')),
          h('p', null, t('suites.e2eBrowserDescription'))),
        h('span', { className: 'at-status' },
          latestBrowserE2eRun ? [h('span', { key: 'status', className: 'at-dot', 'data-status': latestBrowserE2eRun.status, 'aria-hidden': 'true' }),
            t(`status.${latestBrowserE2eRun.status}`)] : t('overview.noRun'))),
      h('div', { className: 'at-suite-line' },
        h('div', { className: 'at-suite-info' },
          h('strong', null, t('suites.benchmark')),
          h('p', null, t('suites.benchmarkDescription'))),
        h('span', { className: 'at-status' },
          latestBenchmarkRun ? [h('span', { key: 'status', className: 'at-dot', 'data-status': latestBenchmarkRun.status, 'aria-hidden': 'true' }),
            t(`status.${latestBenchmarkRun.status}`)] : t('overview.noRun'))),
      h('div', { className: 'at-suite-line' },
        h('div', { className: 'at-suite-info' },
          h('strong', null, t('suites.regression')),
          h('p', null, t('suites.regressionDescription'))),
        h('span', { className: 'at-status' },
          latestRegressionRun ? [h('span', { key: 'status', className: 'at-dot', 'data-status': latestRegressionRun.status, 'aria-hidden': 'true' }),
            t(`status.${latestRegressionRun.status}`)] : regressionConfigured ? t('regression.needsVerify') : t('regression.notConfigured')))) : null

      const timingSummary = project ? h(Section, {
        title: t('overview.timing'),
        action: h('button', {
          type: 'button', className: 'at-button at-outline',
          onClick: () => selectPage('timing'),
        }, t('overview.configureTiming')),
      },
      h('div', { className: 'at-kv' },
        h('span', { className: 'at-kv-label' }, t('timing.prTitle')),
        h('span', { className: 'at-status' }, prWatchSummary(project, watcher, ghMissing, t))),
      h('div', { className: 'at-kv' },
        h('span', { className: 'at-kv-label' }, t('timing.localTitle')),
        h('span', { className: 'at-status' }, codeWatchStatusText(project, t)))) : null

      const recentRuns = runs.slice(0, 3)
      const recentSection = project ? h(Section, {
        title: t('overview.recent'),
        action: runs.length ? h('button', {
          type: 'button', className: 'at-button at-outline', onClick: openHistory,
        }, t('overview.viewAll')) : null,
      },
      recentRuns.length ? h('ul', { className: 'at-runs' },
        recentRuns.map(run => h('li', { className: 'at-run', key: run.id },
          h('button', {
            type: 'button', className: 'at-run-toggle',
            onClick: () => openRunInHistory(run.id),
          }, runHead(run), runMeta(run))))) : h('p', { className: 'at-empty' }, t('overview.noRun'))) : null

      const currentSection = active ? h(Section, {
        title: t('run.active'),
        action: h('button', {
          type: 'button', className: 'at-button at-outline', onClick: () => openRunInHistory(active.id),
        }, t('overview.viewRun')),
      },
      h('div', { className: 'at-active' },
        h('div', { className: 'at-active-head' },
          h('span', { className: 'at-dot', 'data-status': active.status, 'aria-hidden': 'true' }),
          h('span', { className: 'at-active-title' }, active.title),
          h('span', { className: 'at-run-status', 'data-status': active.status }, t(`status.${active.status}`))),
        active.focus ? h('p', { className: 'at-run-summary' }, t('run.focusLine', { focus: active.focus })) : null,
        h('div', {
          className: 'at-progress', role: 'progressbar', 'aria-label': t('run.progress'), 'aria-valuetext': t(`status.${active.status}`),
        }, h('div', { className: 'at-progress-bar' })),
        queuedCount > 0 ? h('p', { className: 'at-status' }, t('run.queuedCount', { count: queuedCount })) : null,
        summaryFor(active) ? h('p', { className: 'at-run-summary' }, summaryFor(active)) : null,
        sessionButton(active) ? h('div', { className: 'at-actions' }, sessionButton(active)) : null)) : null

      const overviewIssues = []
      if (dirty) overviewIssues.push({
        key: 'dirty', text: t('overview.unsaved'), action: t('overview.unsavedAction'),
        onClick: () => openSettings('project'),
      })
      if (!project) overviewIssues.push({
        key: 'noProject', text: t('overview.noProject'), action: t('overview.createProject'),
        onClick: () => openSettings('project'),
      })
      if (project && !project.local && ghMissing) overviewIssues.push({
        key: 'ghMissing', text: t('watcher.ghMissing'), action: t('overview.configureTiming'),
        onClick: () => selectPage('timing'),
      })
      else if (project && !project.local && watcher?.lastError) overviewIssues.push({
        key: 'watcher', text: t('watcher.error', { message: watcher.lastError }), action: t('overview.configureTiming'),
        onClick: () => selectPage('timing'),
      })
      if (project?.codeWatch?.enabled && project.codeWatchState?.lastError) overviewIssues.push({
        key: 'codeWatch', text: t('codeWatch.error', { message: project.codeWatchState.lastError }),
        action: t('overview.configureTiming'), onClick: () => selectPage('timing'),
      })

      const overviewAttention = overviewIssues.length ? h(Section, { title: t('overview.attention') },
        overviewIssues.map(issue => h('div', { className: 'at-issue', key: issue.key },
          h('p', null, issue.text),
          h('button', { type: 'button', className: 'at-button at-outline', onClick: issue.onClick }, issue.action)))) : null

      const overviewPage = h('div', { className: 'at-page-content' },
        overviewAttention,
        currentSection,
        suiteSummary,
        timingSummary,
        recentSection)

      const historyFiltered = runs.filter(run => matchesHistoryFilter(run, historyFilter))
      const historyPage = h('div', { className: 'at-page-content' },
        h(PageHeader, { title: t('history.title'), description: t('history.description') }),
        project ? h('div', { className: 'at-filter', role: 'group', 'aria-label': t('history.filterLabel') },
          HISTORY_FILTERS.map(filter => h('button', {
            key: filter, type: 'button', className: 'at-segment',
            'aria-pressed': historyFilter === filter,
            onClick: () => { setHistoryFilter(filter); setExpandedRunId('') },
          }, t(`history.filter.${filter}`)))) : null,
        !project ? h('p', { className: 'at-empty' }, t('run.noProject'))
          : runs.length === 0 ? h('p', { className: 'at-empty' }, t('history.empty'))
          : historyFiltered.length === 0 ? h('p', { className: 'at-empty' }, t('history.filteredEmpty'))
          : h('ul', { className: 'at-runs' }, historyFiltered.map(historyItem)))

      const selectedAssetBody = selectedAssetGroup.key === 'cases'
        ? caseManager
        : selectedAssetGroup.key === 'loader'
          ? selectedAssetGroup.items.length
            ? h('ul', { className: 'at-asset-list' }, selectedAssetGroup.items.map(assetItem))
            : h('p', { className: 'at-empty' }, t('assets.loaderScriptsEmpty'))
        : selectedAssetGroup.items.length
          ? h('ul', { className: 'at-asset-list' }, selectedAssetGroup.items.map(assetItem))
          : h('p', { className: 'at-empty' }, t('assets.categoryEmpty'))
      const assetsBody = viewer ? assetViewer
        : !project ? h('div', { className: 'at-assets-gate' },
          h('p', { className: 'at-empty' }, assetProjects.length ? t('assets.selectProject') : t('assets.noProjects')),
          assetProjects.length ? null : h('div', { className: 'at-actions' },
            h('button', {
              type: 'button', className: 'at-button at-outline',
              onClick: () => openSettings('project'),
            }, t('assets.goSettings'))))
        : h('div', { className: 'at-assets' },
          bootstrapCard,
          h('div', {
            className: 'at-segments', role: 'group', 'aria-label': t('assets.tabsLabel'),
          }, assetGroups.map(group => h('button', {
            key: group.key, type: 'button', className: 'at-segment',
            'aria-pressed': assetCategory === group.key,
            onClick: () => {
              setAssetCategory(group.key)
              setViewer(null)
              if (group.key !== 'cases') setCaseAiOpen(false)
            },
          }, `${group.title} ${group.count ?? group.items.length}`))),
          selectedAssetBody)
      const assetsPage = h('div', { className: 'at-page-content' },
        h(PageHeader, { title: t('assets.title'), description: t('assets.description') }),
        assetProjectPicker,
        assetsBody)

      const suitesPage = h('div', { className: 'at-page-content' },
        h(PageHeader, { title: t('suites.title'), description: t('suites.description') }),
        unitSuite,
        integrationSuite,
        apiE2eSuite,
        browserE2eSuite,
        benchmarkSuite,
        regressionSuite,
        active ? h(Section, { title: t('run.active') }, activeCard) : null,
        futureSuites.length ? h(Section, { title: t('suites.futureTitle') },
          h('p', { className: 'at-footnote' }, t('suites.futureDescription')),
          futureList(futureSuites)) : null)

      const timingPage = h('form', {
        className: 'at-page-content',
        onSubmit: event => { event.preventDefault(); void save() },
      },
      h(PageHeader, { title: t('timing.title'), description: t('timing.description') }),
      h(Section, { title: t('timing.manualTitle') },
        h('p', null, t('timing.manualDescription'))),
      h(Section, { title: t('timing.localTitle') },
        h(SwitchRow, {
          id: 'at-code-watch-label', label: t('timing.localSwitch'),
          description: t('codeWatch.description'),
          checked: form.codeWatch, disabled: !!busy,
          onChange: value => update({ codeWatch: value }),
        }),
        h('p', { className: 'at-scope' }, t('timing.scope')),
        form.codeWatch ? h('div', { className: 'at-field' },
          h('label', { htmlFor: 'at-code-interval' }, t('codeWatch.intervalLabel')),
          h('input', {
            id: 'at-code-interval', className: 'at-input', type: 'number', min: 1, max: 1440, step: 1,
            value: form.codeIntervalMinutes, disabled: !!busy,
            onChange: event => update({ codeIntervalMinutes: event.target.value }),
          }),
          h('small', null, t('codeWatch.intervalHint'))) : null,
        project?.codeWatch?.enabled && form.codeWatch ? h('div', {
          className: 'at-status', role: 'status', 'aria-live': 'polite',
          'data-tone': project.codeWatchState?.lastError ? 'error' : 'normal',
        }, codeWatchStatusText(project, t)) : null),
      h(Section, { title: t('timing.prTitle') },
        h(SwitchRow, {
          id: 'at-pr-watch-label', label: t('timing.prSwitch'),
          description: t('prWatch.description'),
          extra: !repoPresent ? h('small', null, t('prWatch.local')) : null,
          checked: form.prWatch && repoPresent,
          disabled: !!busy || !repoPresent,
          onChange: value => update({ prWatch: value }),
        }),
        h('p', { className: 'at-scope' }, t('timing.scope')),
        project && !project.local ? h('div', { className: 'at-actions' },
          h('button', {
            type: 'button', className: 'at-button at-outline', disabled: checkDisabled || !data,
            onClick: () => { void checkPrs() },
          }, busy === 'pr' ? h(Spin) : null, busy === 'pr' ? t('watcher.checkingButton') : t('watcher.check')),
          dirty ? h('span', { className: 'at-status' }, t('watcher.dirty')) : null) : null,
        project && !project.local ? h('div', {
          className: 'at-status', role: 'status', 'aria-live': 'polite',
          'data-tone': ghMissing || watcher?.lastError ? 'error' : 'normal',
        }, prWatchStatusText(project, watcher, ghMissing, t)) : null,
        project && !project.local ? h('p', { className: 'at-footnote' }, t('prWatch.note')) : null),
      h(Section, { title: t('timing.futureTitle') },
        h('p', { className: 'at-footnote' }, t('timing.futureDescription')),
        futureList(futureTriggers)),
      saveBar)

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

      const pageContent = route.page === 'overview' ? overviewPage
        : route.page === 'suites' ? suitesPage
        : route.page === 'timing' ? timingPage
        : route.page === 'history' ? historyPage
        : route.page === 'assets' ? assetsPage
        : settingsPage

      return h('div', { className: 'at-page' },
        h('style', null, CSS),
        h('p', { className: 'at-sr-only', role: 'status', 'aria-live': 'polite' }, liveText),
        h('div', { className: 'at-shell' },
          h('div', { className: 'at-top' },
            header,
            h(PageTabs, { page: route.page, onChange: selectPage, t }),
            alerts,
            externalBanner),
          h('main', {
            ref: scrollRef, id: 'at-panel', role: 'tabpanel',
            'aria-labelledby': `at-tab-${route.page}`,
            className: 'at-scroll',
          }, loading ?? (ready ? pageContent : null))))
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
