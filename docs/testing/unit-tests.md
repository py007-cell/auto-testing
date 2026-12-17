# 测试文档（单元测试与回归测试）

本文档记录 auto-testing 插件的单元测试范围、与需求/功能的映射、从入口到被测行为的代码流程、测试用例与边界，以及最新一次真实运行结果和尚未覆盖的风险。

最近更新：2026-12-17。测试框架为 Node 内置 `node:test` + `node:assert/strict`，没有新增第三方依赖；测试数据全部放在临时目录，PR 集成用例使用临时“假 gh”脚本，不访问网络。

## 1. 测试范围与需求映射

本次重点针对“项目装载脚本与自动复用、在对话内执行测试、可选本地代码变化检查、按项目测试用例/资产、项目地图与模块联动”以及插件整体代码流程：

| 关注点 | 行为 | 实现位置 | 测试位置 |
|---|---|---|---|
| 运行队列 | 串行执行、先入先出、`activeRunId`/状态转换、等待与取消、历史裁剪、重启恢复 | `src/runner.js` 的 `createRun`、`pruneRuns`、`queueGenerate`、`queueVerify`、`pump`、`finishRun`、`waitForRun`、`resume` | `test/queue.test.mjs`、`test/runner.test.mjs` |
| `result.json` 校验 | 字段/计数一致性、通过必须有测试、失败必须有失败测试或错误、`unitDoc` 必须存在且在项目内、`testFiles` 解析 | `src/core.js` 的 `validateTestResult`、`resolveInside`；`src/runner.js` 的 `finalizeGenerate` | `test/core.test.mjs`、`test/generate.test.mjs` |
| 直接验证计数 | 子进程真实执行、退出码与解析计数共同决定状态、零测试、无摘要、stderr 计数、命令识别与配置优先级、无命令报错 | `src/runner.js` 的 `verifyRun`、`runCommand`；`src/core.js` 的 `detectTestCommand`、`parseTestCounts` | `test/verify.test.mjs`、`test/runner.test.mjs`、`test/core.test.mjs` |
| PR 去重 | 首次基线、按 `(number, headSha)` 去重、关闭/重开后重跑、按项目单飞、失败保留基线、仓库/目录变更重置跟踪、PR 运行入队 | `src/core.js` 的 `stepPrTracking`；`src/runner.js` 的 `checkPrs`、`checkDuePrs`、`runPrCheck`、`saveProject`、`createRun`；`src/gh.js` 的 `normalizePr`、`listOpenPrs` | `test/pr.test.mjs`、`test/core.test.mjs` |
| 生成运行与提示词 | 新建会话路径（侧边栏/代码变化）、权限、重命名、提示词落盘、无结果重试、覆盖率指令；代码变化提示词附带 diff 和跳过指令 | `src/runner.js` 的 `startGenerate`、`watchGenerate`、`finalizeGenerate`、`scheduleGenerateFinalize`；`src/core.js` 的 `buildGeneratePrompt` | `test/generate.test.mjs`、`test/core.test.mjs` |
| 对话触发内联生成 | 对话 `unit` 不新建会话；用当前 Agent 的 `followup` 在当前对话下一轮执行；标记消息、忽略排队时的 turn/end、工作区结果回收与清理；内联结果不允许 `skipped` | `src/runner.js` 的 `startInlineGenerate`、`markerEvent`、`taskFinished`、`finalizeGenerate`、`cleanupInlineResultSource`；`src/core.js` 的 `inlineFollowupMessage`、`followupMessageId`；`index.js` 的 `unit` 工具 | `test/generate.test.mjs`、`test/core.test.mjs`、`test/project.test.mjs` |
| 本地代码变化检查 | 每项目可选 `codeWatch`、间隔、首次基线、源码过滤、文件快照/哈希、新增/修改/删除分类、diff 摘要、忙时合并、非 git 项目、目录/开关变更；检测到变化新开对话，由测试助手判断并在不需要时 `skipped` | `src/core.js` 的 `normalizeProject`/`sanitizeProjectRecord`/`publicProject`；`src/runner.js` 的 `saveProject`、`watchedCodeProjects`、`ensureCodeTimer`、`checkDueCodeChanges`、`checkCodeChanges`；`src/code-watch.js`；`client.js` 的代码检查设置与状态 | `test/code-watch.test.mjs`、`test/code-watch-runner.test.mjs`、`test/core.test.mjs`、`test/plugin.test.mjs`、`test/api.test.mjs` |
| 覆盖率统计与门禁 | 每项目可选 `coverage`（`enabled`、`command`、`report`、`threshold`、`perFile`）；验证运行优先使用覆盖率命令，解析 Istanbul `coverage-final.json`/`coverage-summary.json`、coverage.py `coverage.json` 和 LCOV；阈值未达标时把测试通过改为 `failed` 并记录结构化覆盖率与 `coverage.json`；生成运行按助手产出的报告执行同一门禁；缺失/损坏报告给出可操作错误；报告路径限制在项目内；运行前快照报告并拒绝未在本次运行新建/更新的旧报告（LCOV `FN` 兼容旧式与 2.x 结束行格式）；配置采用部分合并 | `src/coverage.js` 的 `findCoverageReport`、`snapshotCoverageReports`、`reportWasUpdated`、`parseCoverageReport`、`applyCoverageGate`、`collectCoverage`、`coverageGateMessage`；`src/core.js` 的 `normalizeCoverageSettings`、`normalizeProject`、`publicProject`、`sanitizeProjectRecord`、`buildGeneratePrompt`；`src/runner.js` 的 `saveProject`、`startGenerate`、`verifyRun`、`finalizeGenerate`、`finishRun`、`getRunAsset`；`index.js` 的 `parseToolArgs`、`projectSummary`、`runResult` | `test/coverage.test.mjs`、`test/coverage-runner.test.mjs`、`test/core.test.mjs`、`test/verify.test.mjs`、`test/generate.test.mjs`、`test/api.test.mjs`、`test/plugin.test.mjs` |
| 回归测试 | 显式回归脚本识别、只读回放、写入审计、录制/刷新确认与全量执行、影响面清单、PR 首次全量后选测、安全回退、回归生成对话与配置安装 | `src/regression.js`；`src/runner.js` 的 `queueRegression*`、`verifyRegressionRun`、`startGenerate`、`finalizeGenerate`、`applyGeneratedRegression`；`src/core.js` 的 `validateTestResult`、`buildRegressionGeneratePrompt`；`src/gh.js` 的 `listPrFiles` | `test/regression.test.mjs`、`test/regression-runner.test.mjs`、`test/api.test.mjs`、`test/plugin.test.mjs`、`test/pr.test.mjs`、`test/client-ui.test.mjs` |
| 集成测试 | 独立 `integrationCommand`、计划/结果 schema、真实入口/外部边界/场景 oracle 与证据、场景覆盖、宿主独立复跑、失败覆盖声称通过、生产源码保护、集成命令自动识别、单元覆盖率门禁不作用于集成运行 | `src/integration.js`；`src/core.js` 的 `buildIntegrationPrompt`/`detectIntegrationTestCommand`；`src/runner.js` 的 `finalizeIntegrationGenerate`/`runIntegrationCommand`/`verifyIntegrationRun`；`index.js` 的 `integration` 动作与 `/run` 的 `type` | `test/integration.test.mjs`、`test/plugin.test.mjs`、`test/api.test.mjs`、`test/project.test.mjs`、`test/store.test.mjs`、`test/code-watch.test.mjs` |
| API E2E/浏览器 E2E/性能基准 | 三套件独立命令与自动识别、API 必需环境变量预检、E2E 计划/场景/证据、browser 入口约束、基准固定负载/指标/预算、生产源码保护、宿主独立复跑、全跳过拒绝与指标记录 | `src/core.js` 的 `buildApiE2ePrompt`/`buildBrowserE2ePrompt`/`buildBenchmarkPrompt`/`detectApiE2eCommand`/`detectBrowserE2eCommand`/`detectBenchmarkCommand`；`src/integration.js` 的 suite 计划/结果；`src/benchmark.js`；`src/runner.js` 的 `finalizeE2eGenerate`/`finalizeBenchmarkGenerate`/`runSuiteCommand`/`verifyAdvancedSuiteRun`；`index.js` 的对应动作和 API type | `test/advanced-suites.test.mjs`、`test/plugin.test.mjs`、`test/api.test.mjs`、`test/project.test.mjs`、`test/store.test.mjs`、`test/client-ui.test.mjs` |
| 项目装载 | 一次点击生成装载脚本；提示词约束 Windows PowerShell 5.1 的长路径暂存、无 BOM UTF-8 项目脚本和低完整性 TEMP 处理；脚本路径/平台/shell 校验；登录字段与 `AUTO_TESTING_BOOTSTRAP_*` 环境变量契约；脚本副本写入状态目录；`-ProjectRoot`/`--project-root` 调用；幂等执行、旧标记清理、执行后源码保护；退出码 0 且 `.auto-testing/bootstrap-ready.json` 存在才成功；装载脚本进程退出后即结算，不等待其启动的常驻服务关闭继承的 stdio 管道；凭据只进子进程环境且日志/结果/状态脱敏；源码/环境删除后自动检测并复用；有登录要求时进入 `awaiting_login`，无登录要求时自动验证；失败暂停自动重试 | `src/bootstrap.js` 的 `validateBootstrapResult`、`bootstrapCredentialsEnv`、`redactBootstrapSecrets`、`sanitizeBootstrapState`；`src/runner.js` 的 `runCommand`、`queueBootstrapGenerate`、`queueBootstrapExecute`、`finalizeBootstrapGenerate`、`verifyBootstrapRun`、`checkBootstrapProjects`、`finishRun`、`getBootstrap`；`src/core.js` 的 `buildBootstrapPrompt`、`publicProject`、`sanitizeProjectRecord`；`index.js` 的 `bootstrap` 工具动作、`/bootstrap`、`/bootstrap/run` | `test/bootstrap.test.mjs`、`test/client-ui.test.mjs` |
| `skipped` 结果 | 仅 `trigger=change` 的生成运行允许 `skipped`；可省略 command/tests/unitDoc；其他运行仍要求 passed/failed 的完整结果；侧边栏显示“无需测试” | `src/core.js` 的 `validateTestResult`、`TERMINAL_STATUSES`；`src/runner.js` 的 `finalizeGenerate`；`client.js` 的 status/trigger 文案 | `test/core.test.mjs`、`test/generate.test.mjs`、`test/client.test.mjs` |
| 插件入口 | `apply` 注册工具与 Web 路由；工具 `configure/verify/status` 驱动真实生命周期；本地项目无需仓库；`codeWatch` 配置；递归/内联运行中的调用守卫与参数校验 | `index.js` 的 `apply`、`toolDefinition`、`parseToolArgs`；`src/runner.js` | `test/plugin.test.mjs`、`test/project.test.mjs` |
| 本地项目与多项目 | 仓库可选、项目记录独立、从对话 `cwd`/显式目录自动登记并选中、项目切换、旧版单项目状态迁移、按项目运行记录 | `src/core.js` 的 `migrateState`、`directoriesEqual`、`directoryContains`、`looksLikeProjectDirectory`；`src/runner.js` 的 `saveProject`、`selectProject`、`resolveProjectTarget`、`createRun`、`getState`；`src/store.js` | `test/project.test.mjs`、`test/store.test.mjs`、`test/plugin.test.mjs` |
| 测试用例资产与日志 | 仓库 `docs/testing/test-cases.json` 校验；Node/Vitest/Jest/pytest/Go/Rust 测试声明发现；目录/发现按文件+测试名匹配；代码位置可解析/缺失/未验证状态；按测试流程与功能模块分组；用例详情（功能、代码位置、前置条件、步骤、期望输出、标签、来源）；AI 用例任务（可自动定位功能模块的生成/补充、选中用例修改、作用域保留、目录缺失/删除/非法校验）；目录缓存；运行目录目录快照；运行带 `projectId` 的文档/计划/报告资产读取限制 512 KiB | `src/test-cases.js` 的 `validateTestCaseCatalog`、`buildTestCaseView`、`discoverTestCases`、`auditTestCaseCatalogUpdate`、`appendTestCaseInstructions`；`src/runner.js` 的 `getTestCases`、`queueTestCaseTask`、`finalizeTestCaseCatalog`、`summarizeRun`、`getRunAsset`、`getState`；`index.js` 的 `/test-cases`、`/test-cases/run` 与 `test_cases` 工具动作；`client.js` 的用例库管理与 AI composer | `test/test-cases.test.mjs`、`test/api.test.mjs`、`test/plugin.test.mjs`、`test/client-ui.test.mjs` |
| 项目地图（文档树） | 每项目 `docs/testing/project-map.json`（version 1）与状态缓存；AI 在单独对话中读取源码、测试、文档和清单，生成代码区域、功能模块、入口、文档和测试流程；校验路径存在性、唯一 ID/名称、层级、套件和敏感路径；刷新保留已有模块 ID/名称；运行前后源码/测试/文档指纹保护；失败恢复旧地图；装载成功后自动排队和缓存复用；已发现测试按模块名/路径/层级前缀归入地图模块；侧边栏地图卡片、模块筛选（地图模块优先）与 AI 模块候选并集、模块/区域缺口显示；API 与 `project_map` 工具动作 | `src/project-map.js` 的 `validateProjectMap`、`validateProjectMapUpdate`、`readProjectMap`、`writeProjectMap`、`projectSourceStamp`、`buildProjectMapSeed`、`buildProjectMapPrompt`、`buildProjectMapView`、`readProjectMapCache`/`writeProjectMapCache`、`sanitizeProjectMapState`；`src/runner.js` 的 `queueProjectMap`、`maybeQueueProjectMapAfterLoad`、`snapshotProjectMapInputs`、`generationPrompt`、`finalizeProjectMapGenerate`、`getTestCases`、`getProjectMap`、`verifyBootstrapRun`；`src/core.js` 的 `publicProject`/`sanitizeProjectRecord`；`index.js` 的 `/project-map`、`/project-map/run`、`project_map` 动作；`client.js` 的地图卡片、模块筛选和 AI 模块候选 | `test/project-map.test.mjs`、`test/client-ui.test.mjs`、`test/api.test.mjs`、`test/plugin.test.mjs`、`test/bootstrap.test.mjs` |
| HTTP API | `/auto-testing/api` 的同源头校验、项目保存（含可选代码检查配置与基线状态）、项目选择、验证启动、状态/结果读取、测试用例列表与作用域任务、项目地图视图与地图运行、测试资产读取和 404 | `index.js` 的 `sameOrigin` 和路由分发；`src/runner.js` | `test/api.test.mjs` |
| 客户端注册与文案 | 模块工厂/注入、`main` 与 `sidebar.panellist` 注册、静态 `t()` 键在 zh/en 中齐全、动态状态键、宿主主题 token 兜底 | `client.js` | `test/client.test.mjs` |
| 侧边栏标签页面板 | 概览/套件/时机/历史/资产/设置六个分区；`sessionStorage` 记住路由与设置分组、非法或损坏存储回退；标签方向键/Home/End 循环导航；历史按通过/失败/运行中筛选；资产默认进入“测试用例”库，支持按测试流程/功能模块切换、搜索、筛选、用例详情展开，保留测试文档/计划/报告/覆盖率分类与查看器；项目地图卡片、模块筛选和 AI 模块候选；需处理项与最近运行跳转；本地/远程项目的代码检查与 PR 开关和状态展示 | `client.js` 的 `initialRoute`、`rememberRoute`、`matchesHistoryFilter`、`collectAssets`、`prWatchSummary`、`codeWatchStatusText`、`PageTabs`、`Mounted`、用例分组、地图卡片与 AI composer | `test/client-ui.test.mjs`、`test-support/client-renderer.mjs`、`test-support/client-harness.mjs` |
| 状态持久化 | 原子写入、同引用保存、损坏备份、临时文件清理、v1→v3 项目迁移与回归默认值 | `src/store.js`、`src/core.js` 的 `migrateState` | `test/store.test.mjs` |
| 代码流程文档 | 入口 → 工具/侧边栏/PR → 队列 → 执行器 → 报告/结果的完整链路 | `index.js`、`src/runner.js`、`src/core.js`、`src/gh.js`、`src/git.js`、`src/store.js`、`client.js` | 本文第 2 节与 `docs/ARCHITECTURE.md` |

不纳入本次单元测试：组合测试、会话快照、真实外部 API/浏览器服务调用；也不启动真实 DSH、真实 GitHub CLI 或网络服务。三套件的计划/预算/宿主复跑和用例目录校验使用临时项目与本地子进程覆盖；客户端用例库使用最小 React 渲染器覆盖，真实浏览器视觉与模型驱动的生成对话仍不属于 Node 单元测试。

## 2. 代码流程（入口到被测行为）

### 2.1 Host 插件入口

1. `index.js` 导出 `apply(ctx, rawConfig)`。`resolveHostConfig` 计算状态目录（`DSH_HOME/state/auto-testing/<profile>` 或配置的绝对 `stateDir`）、`ghPath` 与 `generateTimeoutMs`/`verifyTimeoutMs`。
2. `new StateStore(config.stateDir)` 加载 `state.json`；损坏文件会被复制为 `state.json.corrupt-<timestamp>.json` 并从 `emptyState()` 开始。
3. `new AutoTesting({ ctx, store, config, logger })` 创建服务；构造函数解析 `gh` 路径并创建用于中止会话提交的 `this.lifetime = new AbortController()`。
4. `apply` 通过 `ctx.effect` 注册销毁回调、通过 `ctx.tools.register(toolDefinition(service))` 注册 `auto_testing` 工具、通过 `ctx.webServer.register({ kind: 'prefix', path: '/auto-testing', ... })` 注册同源管理 API。
5. `await service.start()`：监听 `session/event`（`turn/end`）和 `agent/error`，调用 `resume()` 恢复或清理上次活动运行，`ensurePrTimer()` 为所有开启监听 PR 的 GitHub 项目安排定时检查，`ensureCodeTimer()` 为开启本地代码检查的项目安排检查；随后为两类被监听项目各安排一次启动检查。

### 2.2 运行入队与串行队列

- 工具 `unit`/`verify` → `toolDefinition.execute`（`index.js`）解析参数并检查递归调用与内联会话守卫；先通过 `service.resolveProjectTarget` 确定项目：显式 `projectId` → 显式 `directory` → 包含当前 session `header.cwd` 的项目 → 对有项目标记的 `cwd` 自动登记 → 仅当选中项目位于 `cwd` 内时回退选中项目 → 与已登记项目无关的 `cwd` 要求显式目录/`projectId`。随后 `unit` 调用 `service.queueGenerate({ trigger: 'chat', inline: true, sessionId: exec.agent.id, ... })`，`verify` 调用 `service.queueVerify`。
- 参数解析中 `unit` 默认 `wait=false`；`unit` 会立即返回，`wait` 被忽略，因为测试任务只能在当前回复结束后进入当前对话的下一轮。`verify` 默认 `wait=true`；显式等待的 `maxWaitSeconds` 默认 600。
- 侧边栏 HTTP `POST /auto-testing/api/run` 同样调用 `queueGenerate`/`queueVerify`。
- `queueGenerate`/`queueVerify` → `createRun`：按 `projectId` 找到项目，用 `publicProject` 快照项目设置，用 `newRunId` 生成 ID，构造带 `projectId` 的 `queued` 运行记录（`mode`、`trigger`、`pr`、`focus`、`inline`、`markerId`、`changeSummary`、`changeFiles` 等），`state.runs.unshift(run)` 后 `pruneRuns`。内联 `queueGenerate` 要求当前会话 `sessionId`，并设置稳定标记 ID `auto-testing:<run-id>`。
- 随后 `persist()` 并通过 `pump()` 启动队列。`pump`：若 `stopped` 直接返回；若已有非终态 `activeRunId` 则等待；否则按 `createdAt` 升序（同一时间戳按写入顺序）选出最老的 `queued` 运行，设置 `activeRunId`、`status = 'running'`、`startedAt`，`persist()` 后异步调用 `execute`，并捕获异常转成 `finishRun(..., status: 'error')`。
- `execute` 按 `mode` 分派：`generate` → `startGenerate`，其余 → `verifyRun`。
- `finishRun`：终态运行不重复处理；写入 patch 与 `finishedAt`；清空 `activeRunId`；写 `runs/<id>/report.md`；保存状态；`notifyWaiters` 唤醒 `waitForRun` 的等待者；最后再次 `pump()` 启动下一个运行。
- `waitForRun`：已终态立即返回；否则登记等待者并设置超时计时器（默认 600 秒），支持 `AbortSignal` 取消等待（不取消运行本身）。
- `resume`：有活动运行且已终态则清理并 `pump`；`verify` 运行因进程丢失被标记为 `error`；`generate` 运行尝试 `resolveAgent` 重新挂接，失败则标记 `error`。内联生成运行在重启后继续按保存的 `markerId`/`startSeq` 识别后续 turn，不新建会话。

### 2.3 生成运行（`unit`）

生成运行有两条交付路径：

**新建对话路径（侧边栏生成、本地代码变化触发）**

1. `startGenerate` 检查项目目录存在且为目录，创建 `runs/<id>`，读取 Host 运行时路径。
2. `ctx.workspaceRegistry.create(project.directory)` 获取/创建工作区；`ctx.sessionController.create({ sessionId: 'auto-testing-<id>', workspaceId, agentPreset: 'standard' })` 新建会话。
3. 通过 `ctx.sessionController.resolveAgent` 解析 agent，`ctx.permissionPresets.set(..., 'danger-full-access')` 设置权限，尝试 `rename` 标题。
4. 记录 `startSeq`；`buildGeneratePrompt` 生成提示词并写入 `runs/<id>/prompt.md`，删除旧 `runs/<id>/result.json`。代码变化触发的运行会把 `changeSummary` 和 `allowSkip: true` 传给提示词；其他生成运行不传跳过说明。
5. `ctx.sessionController.prompt({ requestId, sessionId, mode: 'queue', content }, this.lifetime.signal)` 提交提示词；提交失败会被包装为 `Could not submit the prompt to the unit-test conversation: ...`，`lifetime.signal` 会在插件销毁时中止。随后 `watchGenerate` 挂接 2 秒轮询。

**内联对话路径（从对话触发的 `unit`）**

1. 工具把 `exec.agent.id`、`inline: true` 传给 `queueGenerate`；运行记录保存当前 `sessionId`、`markerId = auto-testing:<run-id>` 和 `startSeq`。
2. `startInlineGenerate` 解析当前对话的 Agent，**不调用** `sessionController.create`、`workspaceRegistry.create`、`rename` 或 `permissionPresets.set`。它沿用当前对话的模型、权限和工作区。
3. 结果临时文件写到 `<session header.cwd>/.auto-testing/<run-id>/result.json`，提示词写到 `runs/<id>/prompt.md`；旧临时结果会先删除。提示词明确要求在当前对话继续、不得新建/分叉会话。
4. 通过 `Agent.followup(inlineFollowupMessage(...))` 提交消息：`id` 为标记 ID，`role: 'user'`，`source: { kind: 'auto-testing', form: 'relay' }`。消息进入当前对话的下一轮，不会打开新会话窗口；工具立即返回 `inline: true`、`newConversation: false`，`wait` 被忽略。
5. `markerEvent` 在 `session.snapshotEvents()` 中查找 `seq > startSeq` 且 `type === 'user/message'`、`data.id === markerId` 的事件。`taskFinished` 对带标记的运行要求先看到该标记，再看到它之后的 `turn/end`，因此排队这条任务的当前 turn 结束时不会被误判为测试完成；`onTurnEnd` 与 `tickGenerate` 都使用该判断。
6. 超时只把运行标为 `error` 并停止观察，不自动取消用户当前对话；agent 错误在标记任务开始前忽略、开始后按普通失败处理。

**共享收尾**

1. 读取 `run.resultSourceFile`（内联）或 `runs/<id>/result.json`（新建对话）。缺失时最多重试到 attempt 2，仍缺失则结束为 `error`。
2. 校验内容：常规结果必须是 `passed`/`failed`；只有 `trigger === 'change'` 的运行允许 `skipped`。`passed` 需要命令、计数、至少一个通过测试、零失败测试和存在的 `unitDoc`；`failed` 需要失败测试或 `error`；`skipped` 不要求 command、tests、unitDoc、testFiles 与 codeFlow，summary 会被保留，缺省时使用插件默认值。`unitDoc` 必须通过 `resolveInside` 解析到项目内存在的文件，`testFiles` 在项目内解析、越界者保留原字符串。
3. 内联结果成功后会复制到 `runs/<id>/result.json` 并清理工作区临时文件及空目录；无效内联结果可能留下 `runs/<id>/invalid-result.json` 以便诊断。随后 `finishRun` 写入状态、计数、文档路径、`codeFlow`、变更文件与结果文件路径，并写报告、通知等待者。
4. 超时、agent 错误与无效结果都会结束为 `error`；无效/缺失结果会附带最后一条 assistant 文本便于诊断。内联成功后的 `resultPath` 总是插件运行目录中的副本，侧边栏资产读取只看到该副本。

### 2.4 本地代码变化检查

- 项目设置新增可选 `codeWatch: { enabled, intervalSeconds, initialized, lastCheckAt, lastError, lastChangeAt }`；`intervalSeconds` 允许 60–86400（侧边栏按分钟输入，1–1440，默认 5 分钟）。`normalizeProject`/`sanitizeProjectRecord`/`publicProject`/`getState` 分别负责校验、持久化、公开配置和状态；`saveProject` 在首次启用、关闭代码检查或修改目录时清空快照并重置状态，只改间隔时保留基线。
- `start()` 调用 `ensureCodeTimer()` 并安排启动检查。`ensureCodeTimer` 取所有已启用项目的最小间隔；`checkDueCodeChanges` 按每个项目自己的 `lastCheckAt` 和间隔调用 `checkCodeChanges`。
- `checkCodeChanges(projectId, trigger)` 先处理无项目/未启用；如果该项目已有非终态 `trigger=change` 运行则只更新 `lastCheckAt` 并返回 `busy`，不排队另一个对话。否则调用 `src/code-watch.js` 的 `checkProjectCode`。
- `checkProjectCode` 首次检查（或目录不匹配/快照损坏）会清空旧快照并写入 `manifest.json` 与内容寻址对象，返回 `baseline: true`，不触发对话。之后每次比较前后哈希：
  - 扫描代码扩展名和常见 manifest；
  - 忽略测试目录/文件、文档、示例、依赖/构建/缓存目录、`.auto-testing`、二进制以及大于 512 KiB 的文件；
  - 输出 `added`/`modified`/`deleted` 分类、有界变更文件名摘要和每个文件的 diff/前后内容；
  - 首 check 或变更后写回新 manifest 并清理未引用对象。
- 检测到变化时，`checkCodeChanges` 更新 `lastChangeAt`，调用 `createRun({ mode: 'generate', trigger: 'change', changeSummary, changeFiles, ... })`，保存并 `pump()`；这会创建**新的 DSH 对话**，而不是内联到当前对话。提示词包含 `## Local source changes`，允许测试助手在无需新测试时写 `skipped`。
- 插件不调用模型做预筛选；是否需要测试由新对话中的测试助手判断。扫描不依赖 git，非 git 本地项目也支持；远程仓库变化继续由 2.6 的 PR 轮询处理，本检查不轮询远程默认分支。

### 2.5 直接验证运行（`verify` 与 PR）

1. `verifyRun` 创建 `runs/<id>`；如果运行携带 `pr`，调用 `src/git.js` 的 `createPrWorktree`：`runGit rev-parse --show-toplevel`、`fetchPullRef`（`git fetch` PR head、可选 token 头、OpenSSL→Schannel 重试、核对 headSha）、`git worktree add --detach`；返回 worktree 内镜像项目相对路径的 `cwd`。
2. `detectTestCommand(cwd)`：优先 `package.json` 的 `scripts.test:unit`、`scripts.test`，再识别 Vitest/Jest、pytest、Go、Cargo；配置的 `testCommand` 优先于自动识别。
3. 用 `withExtraPath` 把 `<cwd>/node_modules/.bin` 和 DSH 自带 Node/Python 路径前置到子进程 PATH。
4. `runCommand` 以 `spawn(..., { shell: true, detached })` 运行命令，stdout/stderr 各保留尾部 4 MiB；超时用 `killTree` 杀进程树并标记 `timedOut`。装载 verify 传入 `resolveOnExit`：当装载脚本本身退出、其启动的常驻服务仍持有继承的 stdout/stderr 管道时，短暂等待管道排空后按脚本退出码结算，不等待服务结束。
5. 写 `stdout.log`/`stderr.log`；`parseTestCounts(stdout + stderr)` 解析 Node TAP、Jest、Vitest、pytest、Mocha 摘要。
6. 状态判定：未超时、退出码 0、解析出的 failed 为 0、且解析到 total 为 0 时也标为 `failed`；否则 `passed`/`failed`。错误文本区分超时、零测试、非零退出。
7. `finally` 中 `removeWorktree` 清理 PR worktree；随后 `validateTestResult` 生成规范结果，写入 `runs/<id>/result.json`，再用 `finishRun` 写入 `exitCode`、`timedOut`、日志尾巴与结果路径。

### 2.6 PR 轮询与去重

- `ensurePrTimer` 为所有 `repo && prWatch.enabled` 的项目设置一个按最短间隔触发的定时器；每次触发 `checkDuePrs` 只检查已到各自间隔的项目。本地项目（`repo` 为空）不会进入该集合。
- `checkPrs(trigger, projectId)` 按项目单飞：`prChecks` 中已有该项目 Promise 时返回同一个；结束时删除。无项目返回跳过，本地项目返回跳过并说明没有 PR。
- `runPrCheck(project, trigger)`：项目的 `pr` 记录缺失 `ghPath` 时写 `lastError`；`listOpenPrs(ghPath, project.repo)` 失败时保留上次成功基线，只更新 `lastError`/`lastCheckAt`。
- 成功时调用 `stepPrTracking(project.pr, prs)`：首次成功检查只建立基线与 `seen`；之后 `seen[number] !== headSha`（新 PR、head 变更、重开）才产生 `newPrs`；当前列表之外的 PR 从 `seen` 移除，因此关闭后重开会再次触发。
- 对每个 `newPrs` 调用 `createRun({ mode: 'verify', trigger: 'pr', pr, projectId })`，写回该项目的 `pr` 后统一 `persist()`，有新运行时 `pump()` 入队（活动运行仍会被串行等待）。
- `saveProject` 先等待进行中的 PR 检查；同一项目只有仓库或目录变化时才重置其 `pr` 跟踪，仅改命令/开关保留 `seen`。创建新项目或从对话登记本地项目不影响其他项目的跟踪。

### 2.7 状态、报告与侧边栏

- `StateStore.save` 通过兄弟临时文件 + `renameSync` 原子替换；`sanitizeState` 调用 `migrateState` 将 v1 单项目状态迁移成 v2 多项目状态；运行对象原地更新 `projectId` 以保持队列/测试中的引用。
- `getState()` 返回 `projects`、`selectedProjectId`、带 `watcher` 与 `codeWatchState` 的选中项目（并保留兼容的 `project`/`watcher` 别名）；`createRun` 生成的运行带 `projectId` 与项目快照；运行摘要带 `inline` 与 `changeFiles`，`skipped` 也是终态。
- `getRunAsset(runId, path)` 只接受该运行记录过的 `testFiles`（必须解析到项目内）、`unitDocPath`、`reportPath`、`resultPath`、`stdoutLogPath`、`stderrLogPath`，读取为 UTF-8 文本并限制 512 KiB；API 路由 `GET /auto-testing/api/runs/:id/asset?path=...` 负责返回。
- `finishRun` 生成的 `report.md` 包含状态、模式（区分当前对话、新对话、代码变化新对话与验证）、触发器、项目、仓库/目录、PR、会话、命令、计数、耗时、退出码、摘要/错误、代码流程、变更文件、测试文件、测试文档与日志尾巴。
- `client.js` 以相对路径轮询 `GET /auto-testing/api/state`。界面现在拆成六个标签页：`overview`（需处理项、当前运行、套件与自动时机摘要、最近三次运行）、`suites`（六个套件入口）、`timing`（本地代码变化与 PR 检查开关/间隔、状态）、`history`（按状态筛选并展开运行详情）、`assets`（默认“测试用例”库；其余分类为测试文档/测试计划/运行报告/覆盖率数据及查看器）、`settings`（项目、覆盖率与回归测试三组设置）。`initialRoute` 从 `sessionStorage` 的 `auto-testing/route` 读取并校验 `page`/`group`（六个页面与 `project`/`coverage`/`regression` 三组），`rememberRoute` 在路由变化时写回；`PageTabs` 处理方向键、Home、End 并循环切换。`matchesHistoryFilter` 把 `failed`/`error` 归入失败、`running`/`queued` 归入运行中；`collectAssets` 遍历当前项目运行收集路径并按路径去重；`prWatchStatusText`/`prWatchSummary`/`codeWatchStatusText` 生成概览和时机页的状态文案。套件页的 `run.generate`/`run.verify` 按钮调用 `startRun` 发送 `POST /auto-testing/api/run`（`generate` 带 `focus`，`verify` 不带）并在设置未保存时禁用；`openAsset` 从历史详情或资产列表调用 `GET /auto-testing/api/runs/:id/asset` 并切换到资产页展示内容，`openAsset`/`openSettings`/`openRunInHistory` 负责跨页跳转；设置表单的 `save` 发送 `PUT /auto-testing/api/project`，`__new__` 项目选项会进入空的设置表单。这些行为由 `test/client-ui.test.mjs` 通过最小 React 渲染器挂载 `Mounted` 验证；真实浏览器中的视觉布局、焦点滚动、CSS 呈现、实际定时轮询和网络交互仍属于浏览器 e2e 范围。
- **测试用例库与 AI composer**：资产页在 `cases` 分类下调用 `GET /auto-testing/api/test-cases?projectId=...`，维护用例视图、当前测试流程筛选、搜索、分组方式（套件/模块）、展开用例、刷新和可选的 AI composer。composer 的生成模式提交 `suite`、`prompt` 和可选 `module`（留空时由模型根据源码和现有用例定位）；修改模式提交 `suite`、`caseIds`、`prompt`，成功后关闭并刷新。用例目录视图在项目切换时清空，运行状态变化或手动刷新时重新加载；查看文档等资产时暂不请求用例。运行摘要中的 `testCaseTask` 用于显示正在处理的 AI 用例任务。

### 2.8 覆盖率统计与门禁

- **配置入口**：`index.js` 的 `parseToolArgs` 接受可选的 `coverage` 对象（`unit`/`verify`/`status` 的参数校验拒绝非对象），`toolDefinition` 的 `configure` 将其传给 `service.resolveProjectTarget`/`saveProject`；Web 路由 `PUT /auto-testing/api/project` 同样经 `saveProject` 保存。`normalizeCoverageSettings` 校验字段集合、布尔/字符串/数值类型、命令与报告的字符和长度、`threshold` 的 0–100 范围（保留两位小数），并拒绝绝对路径、盘符路径或包含 `..` 的报告路径；`normalizeProject` 缺省返回 `{ enabled: false, command: '', report: '', threshold: 0, perFile: false }`。`saveProject` 把 `coverage` 与已有项目设置做部分合并后交给 `normalizeProject`；`sanitizeProjectRecord`/`publicProject` 清理坏数据并对外发布覆盖配置；`projectSummary`/`runResult` 在 API 与工具结果中返回 `coverage` 和 `coveragePath`。
- **报告定位与解析**：`src/coverage.js` 的 `findCoverageReport(root, report)` 优先使用配置的相对报告路径（越界抛错，缺失返回 `null`），否则按 `coverage/coverage-final.json`、`coverage/coverage-summary.json`、`coverage.json`、`coverage/lcov.info`、`lcov.info` 的顺序查找第一个文件。`parseCoverageReport` 拒绝不存在/非文件/空文件/超过 32 MiB 的文件，按 JSON 结构优先识别 coverage.py、Istanbul summary、Istanbul final，否则识别带 `SF:`/`TN:` 的 LCOV；解析结果为统一结构：`format`、`percent`、`lines`/`statements`/`branches`/`functions`（`{covered,total,percent}` 或 `null`）、每个文件的指标、有界 `uncovered` 位置和 `uncoveredCount`。显示的百分比统一由 `floorPercent` 向下取整到两位小数（如 2/3 → 66.66、5/12 → 41.66），不再四舍五入。解析前严格校验输入：计数器必须是非负数字/整数，`covered` 不得超过 `total`；Istanbul 的 `statementMap`/`fnMap`/`branchMap` 必须与 `s`/`f`/`b` 的键一一对应，位置 `start.line` 必须为正整数、`start.column` 可省略但不得为负；`b[id]` 必须是数组且 `branchMap[id].locations` 存在时长度必须与计数数组一致；coverage.py 的 totals/每文件 summary 必须提供合法的 `covered_lines`/`num_statements` 整数，`num_branches` 与 `covered_branches` 必须成对出现，`missing_lines`/`missing_branches` 必须是数组且行号为正整数、分支计数为非负整数；LCOV 的 `DA`/`FN`/`FNDA`/`BRDA`/`LF`/`LH`/`FNF`/`FNH`/`BRF`/`BRH` 必须是合法数字，`SF` 不能为空，仅有 `LF` 而无 `LH`（或反之）或 `LH > LF` 时报错；存在 `DA` 逐行记录时同样校验 `LF`/`LH` 必须成对且 `LH ≤ LF`，两者都缺失或与 `DA` 统计不一致但自身合法时不报错，行指标始终以 `DA` 为准；没有逐行记录时才回退到 `LF`/`LH` 汇总。Istanbul final 的行覆盖按语句起始行统计（不再展开语句的 `end.line` 区间），每个文件的函数优先使用 `decl`、否则使用 `loc`，分支无 `locations` 时回退到 `loc`；statementMap/fnMap/branchMap 的缺少项会抛出带具体位置的错误。coverage.py 使用 totals 和每文件 summary、`missing_lines`/`missing_branches`（分支项可为 `[line, block, branch, ...]` 数组或单个行号）；LCOV 优先使用 `DA`/`FN`/`FNDA`/`BRDA` 记录，缺失时回退到 `LF`/`LH`、`FNF`/`FNH`、`BRF`/`BRH` 汇总计数，`BRDA` 的 `-` 视为 0。LCOV `FN` 同时解析旧式 `FN:<起始行>,<函数名>` 和 coverage.py 7.x 使用的 `FN:<起始行>,<结束行>,<函数名>`。Istanbul summary 只有聚合指标、没有逐行位置，因此 `parseIstanbulSummary` 不再用 `total - covered` 推算未覆盖项：即使 totals 或文件指标存在缺口，也报告 `uncovered=[]` 且 `uncoveredCount=0`，而 `percent`/`lines`/`statements`/`branches`/`functions` 仍按原值精确返回；`collectCoverage` 同样保留该计数为零。summary 无任何文件条目、coverage.py 无文件条目、Istanbul final 无文件条目以及 LCOV 无文件记录都会报错。`snapshotCoverageReports(root, report)` 在运行前记录配置报告或所有候选报告的存在性、`mtimeMs` 与大小；`collectCoverage` 通过 `before` 参数要求最终选中的报告相对快照新建或更新，否则拒绝旧报告。
- **门禁与持久化**：`applyCoverageGate(parsed, { threshold, perFile })` 在 `threshold <= 0` 时返回 `passed: null`（只记录）；否则要求总行覆盖率不小于阈值，`perFile` 时还要求每个文件不小于阈值。门禁比较使用精确行覆盖率比值（`covered * 100 >= threshold * total`），不受显示百分比向下取整的影响；文件的 `lines.total === 0` 视为 100% 通过，没有 `lines` 指标时回退到 `percent`。失败文件按精确比值升序、再按文件路径排序，输出仍使用向下取整后的 `lines.percent`。`collectCoverage` 读取报告、执行门禁、限制失败文件/未覆盖位置数量，并附带实际覆盖率命令。
- **验证路径**：`verifyRun` 在 `run.project.coverage.enabled === true` 时用 `coverage.command || run.project.testCommand || detected.command` 作为要执行的命令，并在执行命令前对项目目录（或 PR worktree）中的目标报告调用 `snapshotCoverageReports`；执行测试与计数解析后把快照传给 `collectCoverage`，把结果写到 `runs/<id>/coverage.json`；若测试状态为 `passed` 而门禁 `passed === false`，改为 `failed` 并写入 `Coverage gate failed: ...` 错误与摘要；若报告缺失、无法解析或本次未更新且测试通过，同样改为 `failed` 并写入 `Coverage could not be measured`；最终 `result.json` 附带 `coverage`，`finishRun` 保存 `coverage`/`coveragePath`，`report.md` 渲染 `## Coverage`、指标、门禁结果和未覆盖位置，`getRunAsset` 允许读取 `coveragePath`。
- **生成路径**：`buildGeneratePrompt` 在启用覆盖率时追加覆盖率命令、门禁要求、报告路径与“宿主会解析报告并执行门禁、不要自行向 `result.json` 添加 coverage”的指令，并要求生成本次运行的新报告；`startGenerate` 在提示助手前调用 `snapshotCoverageReports` 并把结果保存为 `run.coverageBefore`；`finalizeGenerate` 对非 `skipped` 且启用覆盖率的运行调用 `collectCoverage({ root: run.project.directory, ..., before: run.coverageBefore })`，把结果写入运行目录 `coverage.json`，在测试通过但门禁失败时翻转状态和错误/摘要，缺失、损坏或未更新的报告会给出对应错误，并可在保留原测试失败结果的同时记录/忽略覆盖率。`skipped` 运行和未启用覆盖率时完全不测量覆盖率。

### 2.9 回归测试运行（`regression`）

- **设置与识别**：`src/core.js` 的 `normalizeProject` 在未提供 `regression` 时调用 `detectRegressionSettings`；只接受 `package.json` 中显式的 `test:regression`/`test:snapshot` 脚本以及对应的 `:record`/`:refresh` 和已知 fixture 目录。`normalizeRegressionSettings` 校验命令、相对路径、`{tests}` 占位符和 fixture 目录；Windows 下去除环境变量前缀并转为 `set "NAME=value" && ...`。`saveProject` 合并部分回归设置，并在设置变化时清理 `regressionState`。
- **排队与控制**：`queueRegressionGenerate`、`queueRegressionVerify` 和 `queueRegressionMaintenance` 创建 `type: "regression"` 运行。录制/刷新只接受本地 sidebar/chat 触发、显式 `confirm`、已配置命令和 fixture 目录；入队时清除已验证标记。PR 检查在回归启用且 `runOnPr` 为真时追加一个回归回放运行。
- **命令选择**：`verifyRegressionRun` 对本地运行使用全量回放，对录制/刷新使用对应命令。PR 回放只有在 `regressionState.verifiedAt` 对应当前正式回放命令、选测命令存在、PR 影响面清单有效且 `listPrFiles` 能取得文件列表时才调用 `selectRegressionPlan`；未验证、清单/命令缺失、文件列表不可用、全局触发、未映射文件、项目子目录之外的改动或空选择都会回退全量。选中的 selector 经 `buildSelectedRegressionCommand` 转义后替换 `{tests}`。
- **只读审计**：运行前后，Git 项目通过 `git status --porcelain -z` 的已变更路径及内容哈希比较，非 Git 项目扫描 fixture 目录。回放修改任何项目文件即失败；录制/刷新只允许改 `fixtureDirs`；报告写入 `regression.auditMode`、`fixtureChanges` 和 `unexpectedChanges`。
- **验证状态与生成**：全量回放通过才写入 `regressionState.verifiedAt/verifiedCommand`；全量失败和录制/刷新会清除它；选测不会覆盖全量基线。`finalizeGenerate` 接受回归运行返回的 `regression` 配置，生成通过后可在项目尚无回放命令时安装它或重新识别脚本；不覆盖已有回归命令。回归生成提示词禁止真实录制，要求提供确定性边界、fixture 输入/期望、失败路径证明和影响面清单。

### 2.10 测试用例目录与 AI 用例任务

- **长期目录**：`docs/testing/test-cases.json` 顶层为 `{ version: 1, cases: [...] }`。每个条目要求唯一 `id`、已知 `suite`、非空 `module`、`title`、`description`、项目相对 `file`、稳定 `testName`、非空 `expected`，并接受可选 `line`、`preconditions`、`steps`、`tags`、`source`、`notes`。`src/test-cases.js` 的 `validateTestCaseCatalog` 拒绝非 v1、重复 id、未知套件、绝对/`..` 路径、非法行号和过长字段。
- **发现、匹配与位置**：`buildTestCaseView` 读取目录，并扫描 JavaScript/TypeScript 的 `test`/`it`、pytest 的 `test_*`、Go 的 `Test*`/`Benchmark*`/`Fuzz*`、Rust 的 `#[test]` 声明；已知运行 `testFiles` 和目录条目中的自定义命名文件即使不符合测试文件命名也会被扫描。目录条目按 `file + testName` 一一匹配发现结果，匹配后使用实际测试行号；文件不存在标为 `missing`，文件存在但测试名未匹配标为 `unverified`；未收录的测试作为 `discovered:<hash>` 条目返回并标记 `metadataMissing`。套件优先从保留运行的类型映射推断，再按路径推断；模块根据路径去除常见测试/源码根目录后推断。
- **视图与缓存**：`AutoTesting.getTestCases` 组装 `{ path, hasCatalog, catalogHash, cases, summary, error, catalogError, discoveryError }`，并把项目视图写入 `<stateDir>/test-cases/<project-id>.json`；目录缺失时可回退到缓存并标记 `stale`。`GET /auto-testing/api/test-cases?projectId=...` 返回该视图。
- **AI 生成/修改**：`index.js` 的 `test_cases` 工具动作和 `POST /auto-testing/api/test-cases/run` 调用 `queueTestCaseTask`。生成模式允许不填 `module`：模型根据源码、测试布局和现有用例目录定位一个功能模块，宿主从新增/修改的目录条目推断并回填 `module` 与 `moduleAuto=true`；填写时仍按指定模块校验。修改模式解析 `caseIds`，拒绝不存在的用例、跨套件选择和超过 30 个目标。任务以 `testCaseTask` 记录 `kind`、`suite`、`module`、`caseIds`、`prompt` 和选中的 `targets`（含是否来自目录），并复用目标套件的生成队列与结果校验。
- **提示词与最终校验**：所有生成提示词都附加目录维护要求；作用域任务附带用户提示词、目标模块/用例和保留规则。`startGenerate` 在运行前保存 `test-cases-before.json`；`finalizeTestCaseCatalog` 校验运行后的目录：普通生成保留其他套件用例，作用域任务要求保留全部既有目录条目，目录条目目标保留原 id，发现条目目标补入目录，指定模块的生成目标要求最终至少有一个同套件同模块条目；未指定模块时，从新增或内容变化的目录条目推断唯一模块，忽略仅行号变化，并在多模块或无变化时失败。缺目录、非法目录、删除未授权条目会令运行进入 `error`。通过后复制为运行目录的 `test-cases.json` 并记录 `testCaseCatalog`。
- **侧边栏**：资产页第一个分类为测试用例。用例库支持测试流程筛选、搜索、默认按套件→模块分组、切换为模块→套件分组、单条用例展开和刷新；AI composer 支持自动定位模块的生成/补充和选中用例修改，提交后排队并自动刷新。

### 2.11 项目装载（Bootstrap）

- **入口与状态**：资产页先要求选择项目，选择器只列出已保存项目；项目状态中的 `bootstrap` 由 `sanitizeBootstrapState` 投影，包含状态、脚本元数据、登录字段（只有 id/标签/secret/环境变量名）、`auto`、`autoBlocked` 和最近运行/错误。`GET /auto-testing/api/bootstrap?projectId=...` 返回状态和状态目录中的脚本内容；`POST /auto-testing/api/bootstrap/run` 的 `generate`/`verify` 分别调用 `queueBootstrapGenerate`/`queueBootstrapExecute`；`auto_testing` 的 `bootstrap` 动作提供同样的生成/执行入口和可选的临时 `credentialFile`。
- **首次生成**：`queueBootstrapGenerate` 创建 `type=bootstrap, mode=generate` 运行并新开标准 DSH 对话。`buildBootstrapPrompt` 要求助手生成兼容 PowerShell 5.1 或 POSIX bash 的单个幂等脚本，接受 `-ProjectRoot`/`--project-root`，安装工具链和依赖、初始化/迁移、启动并验证本地登录，最后写入 `.auto-testing/bootstrap-ready.json`；提示词要求不要在生成对话中执行完整安装，也不得修改生产源码或把凭据写入脚本。`finalizeBootstrapGenerate` 用 `validateBootstrapResult` 校验结果，检查平台/shell、项目内脚本文件、大小和既有生产源码快照，把脚本副本写入 `stateDir/bootstrap/<project-id>/<name>`，保存哈希/大小/登录字段并删除旧标记。有登录字段时状态为 `awaiting_login`；无登录要求时自动排队一次 `queueBootstrapExecute(trigger=auto)`。
- **执行**：`verifyBootstrapRun` 从状态目录读取脚本（缺失时可回退项目内副本），校验哈希，调用 `powershell.exe -NoProfile -ExecutionPolicy Bypass -File <script> -ProjectRoot <project>` 或 `bash`/`sh <script> --project-root <project>`，超时上限 60 分钟。运行前删除旧标记，快照既有生产源码；运行后以退出码 0、标记存在、无源码变更作为通过条件，写 `stdout.log`/`stderr.log`/`result.json` 与报告。状态更新为 `ready` 或 `failed`；失败时 `autoBlocked=true`。`finishRun` 在状态保存后同步更新装载状态，并删除运行期间的凭据映射。
- **凭据**：`bootstrapCredentialsEnv` 只把结果声明的字段映射为 `AUTO_TESTING_BOOTSTRAP_*` 子进程环境变量；`redactBootstrapSecrets` 在保存 stdout/stderr/错误前替换 secret 字段；凭据不进入命令行、状态、运行摘要、报告或 `result.json`。`credentialFile` 只在工具执行开始时读取临时 JSON，侧边栏默认使用登录表单。
- **自动复用**：`ensureBootstrapTimer` 每 5 秒调用 `checkBootstrapProjects`。目录消失时标记 `source_missing`；目录与标记同时恢复/缺失时进入 `script_ready` 并等待至少 3 秒稳定期，之后有登录要求进入 `awaiting_login`，无登录要求排队 `trigger=auto` 的验证运行。失败暂停自动重试；首次脚本生成仍要求用户点击“装载项目”，插件不会自行凭空生成装载脚本。
- **客户端**：资产页项目选择器过滤所有资产；选中项目后显示装载卡片（状态、说明、脚本资产入口、查看、重新生成、执行/重试和登录表单）以及“装载脚本”分类。`openBootstrapScript` 通过 GET 接口读取状态目录副本；输入只保存在组件状态，提交或切换项目/页面后清空。

### 2.12 项目地图（文档树）

- **状态与入口**：`publicProject`/`sanitizeProjectRecord` 用 `sanitizeProjectMapState` 投影 `projectMap`（状态、路径、哈希、时间、源码指纹、模块/区域/缺口计数、最近运行和错误）。`GET /auto-testing/api/project-map` 返回地图视图；`POST /auto-testing/api/project-map/run` 和 `auto_testing` 的 `project_map` 动作调用 `queueProjectMap`，创建 `type=project_map, mode=generate` 运行并新开对话。`maybeQueueProjectMapAfterLoad` 在装载验证成功后按需排队 `trigger=load` 地图运行；`projectMapAuto`（测试辅助默认关闭）或项目 `projectMap.auto=false` 可关闭自动建图。当前源码指纹未变时，缓存地图可直接恢复到仓库而不调用模型。
- **提示词与快照**：`generationPrompt` 对 `project_map` 提前返回：从 `getTestCases` 汇总目录和已发现测试模块（含计数），从源码/测试/文档/清单构造结构种子，附带已有地图模块和用户补充说明；提示词要求把关联测试路径写入模块 `paths`，优先更新已有模块而不是为测试目录新增模块，新增模块 id 使用小写 ASCII slug。`startGenerate` 调用 `snapshotProjectMapInputs` 保存已有地图快照和源码指纹。
- **校验与收尾**：`finalizeGenerate` 先分派 `project_map` 到 `finalizeProjectMapGenerate`。该路径不要求 `result.json`，而是要求 `docs/testing/project-map.json`；缺失时重试，检查源码指纹、模块 ID/名称保留、路径存在性/安全约束和父级层级，然后写入 `source`、运行产物、状态缓存和项目地图状态，并计算模块/区域缺口（已发现测试数单独报告，不计入该缺口）。通过后更新运行地图摘要并写结果；失败时恢复运行前地图、标记项目地图失败并返回可操作错误。地图运行不执行测试命令。
- **视图与侧边栏**：`getTestCases` 返回 `projectMap` 和 `modules`。视图将目录用例按模块名精确匹配（大小写不敏感）；已发现测试先按模块名精确匹配，再按包含测试文件的最长模块路径匹配，最后按模块名的层级前缀匹配；未能归入地图的模块保留为 case-only。归入地图的用例条目附带 `mapModule`/`mapModuleId`，客户端用它对用例分组、筛选和显示功能模块；模块筛选使用服务端 `modules`（地图模块优先，再列 case-only），不回填原始发现目录模块。`moduleOptions` 先列地图模块再列 case-only 模块。客户端地图卡片显示状态、模块/区域/缺口、模块树与区域、补充说明表单；测试用例模块筛选按两组展示，AI composer 使用同一并集（含零用例地图模块）和完整 datalist。
- **失败与缓存**：没有地图或源码变化时自动排队；地图无效是错误而不是静默复用；源码目录不存在时使用状态缓存并在卡片标记；重新下载后若指纹一致，恢复地图。地图卡片和运行摘要不使用“覆盖率”措辞，避免把模块映射误读为行覆盖率。

## 3. 测试用例与边界

### 3.1 新增/扩展用例

| 测试文件 | 用例 | 覆盖行为与边界 |
|---|---|---|
| `test/core.test.mjs` | `validateTestResult rejects inconsistent counts and malformed fields` | 字符串 JSON 输入；负数/非整数计数；`tests` 非对象；`requireCounts` 缺测试；0 测试通过；空命令；`testFiles` 非数组/空字符串；`codeFlow` 非字符串；非对象结果；失败但无测试 + error；无 `tests` 时返回 null；命令/文件/代码流程的 trim 与过滤 |
| `test/core.test.mjs` | `stepPrTracking treats an empty first check as a baseline and deduplicates repeated PR rows` | 空列表首次检查仍建立 baseline 并清空旧 `seen`；后续出现 PR 触发；同一 PR 重复行以最后一条为准且只产生一个 newPr |
| `test/queue.test.mjs` | `queued runs execute one at a time in creation order` | 第一个运行立即 running、后续 queued；`activeRunId` 切换；`finishRun` 后按创建顺序启动；完成后 active 为 null；历史按最新优先 |
| `test/queue.test.mjs` | `waitForRun resolves when the run finishes and cancels cleanly through an AbortSignal` | 未完成时等待；`finishRun` 后 Promise 解析且计时器/等待者清理；`AbortSignal` 取消等待但运行继续 |
| `test/queue.test.mjs` | `run history is trimmed while active and queued runs are preserved` | 达到 `runLimit` 时保留 active 与 queued；仅终态旧记录被裁剪 |
| `test/queue.test.mjs` | `resume marks an interrupted verification as error and starts the next queued run` | 重启时遗留 running 的 verify 变为 error、写报告、持久化；随后启动下一个 queued |
| `test/queue.test.mjs` | `resume marks a generation run that cannot be reattached as error` | generate 运行无法解析会话时变为 error 并释放 active |
| `test/verify.test.mjs` | `a zero exit code still fails when the parsed counts report failures` | 退出码 0 但计数有 failed 时仍为 failed；`result.json` 写入 failed 与计数 |
| `test/verify.test.mjs` | `a zero-test summary fails a verification even with a zero exit code` | 解析到 total=0 时失败并给出 “reported zero tests” |
| `test/verify.test.mjs` | `a non-zero exit code without a test summary is failed and keeps the exit code` | 非零退出且无摘要：tests 为 null、exitCode 保留、错误文本正确 |
| `test/verify.test.mjs` | `test counts written to stderr are still parsed` | 仅 stderr 输出摘要也能通过；stdout 为空、stderr 日志落盘 |
| `test/verify.test.mjs` | `verification discovers a package.json test:unit script when no command is configured` | 未配置命令时自动识别 `scripts.test:unit` 并真实执行 |
| `test/verify.test.mjs` | `a configured command wins over the command detected from the project` | 配置命令优先于项目内 `scripts.test` |
| `test/verify.test.mjs` | `verification without any runnable command ends in error and writes no result` | 无命令：error、无 `result.json`、记录错误 |
| `test/generate.test.mjs` | `finalizeGenerate accepts a valid result.json, resolves its paths and records the run` | 合法 result：状态/命令/计数/测试文件/文档路径/codeFlow/summary/resultPath；`unitDoc` 存在；报告内容；释放 active |
| `test/generate.test.mjs` | `finalizeGenerate preserves a failed result that reports failed tests` | 失败结果带失败测试时保留 failed 与计数，error 可为空 |
| `test/generate.test.mjs` | `finalizeGenerate rejects every invalid result.json shape without completing the run` | 0 测试通过、缺 `unitDoc`、文档文件不存在、文档越界、非法 JSON、失败但无失败测试且无 error、total 小于 passed+failed：全部变 error 且不设置 resultPath |
| `test/generate.test.mjs` | `finalizeGenerate keeps testFiles that escape the project as written` | 越界 `testFiles` 保留原字符串，项目内路径解析为绝对路径 |
| `test/generate.test.mjs` | `finalizeGenerate retries a missing result.json and then reports an error` | 使用 `mock.timers`：缺失 `result.json` 延迟重试，最终 error 并说明文件缺失 |
| `test/generate.test.mjs` | `startGenerate creates the conversation, writes the prompt and removes a stale result` | 工作区/会话创建参数、权限、重命名、提示词落盘、删除旧结果、prompt 参数与 `AbortSignal`、watch 注册、启用覆盖率时在提示前保存报告快照、`dispose` 中止信号并清理 watch |
| `test/generate.test.mjs` | `startGenerate wraps a prompt submission failure` | prompt 拒绝时错误被包装、不注册 watch |
| `test/pr.test.mjs` | `PR checks baseline once, queue new or changed heads, and retrigger reopened PRs` | 假 `gh`（`node pr list ...`）驱动完整 `checkPrs`：首次基线不排队、不变不排队、head 变化/新 PR 入队、PR 运行字段与标题、运行中仍去重、关闭/重开后再次触发（含 draft） |
| `test/pr.test.mjs` | `a failed PR check keeps the last successful head baseline and recovers` | gh 输出非法 JSON / 进程失败的 `lastError`；`seen` 与 `initialized` 保留；恢复后按变化触发 |
| `test/pr.test.mjs` | `saving project settings preserves PR tracking for the same project and resets it when repository or directory changes` | 同一项目仅改命令保留 `seen`/`lastCheckAt`；改目录或仓库重置该项目的 `initialized`/`seen`/`lastCheckAt`；另建项目拥有独立跟踪，不覆盖第一个项目 |
| `test/pr.test.mjs` | `checkPrs is single-flight and records a missing GitHub CLI` | 同一项目并发 `checkPrs` 返回同一个 Promise；无 gh 时记录 lastError 且该项目的 `prChecks` 条目清理 |
| `test/pr.test.mjs` | `checkPrs skips before a project is configured` | 未配置项目时返回 skipped 且不写 lastCheckAt |
| `test/pr.test.mjs` | `normalizePr maps GitHub CLI rows and rejects rows without a head commit` | `headRefOid`→`headSha`、默认标题/URL/author/draft、数字字符串、缺失 number/head 的拒绝 |
| `test/plugin.test.mjs` | `apply registers the auto_testing tool and the run lifecycle works through it` | `apply` 注册工具与 `/auto-testing` 路由；通过工具 `configure` → `verify` → `status` 驱动真实队列与子进程 |
| `test/plugin.test.mjs` | `the tool refuses recursive calls and rejects invalid arguments` | 自动测试会话递归调用拒绝；未知 action/参数、非法 maxWaitSeconds、configure 缺参、未知 runId；`codeWatch`/`codeIntervalMinutes` 参数校验；`unit`/`verify` 等待默认值；空状态 status |
| `test/plugin.test.mjs` | `the tool configures and verifies a local project without a GitHub repository` | 仅用 directory/testCommand/codeWatch 创建本地项目：repo 为空、local=true、PR 关闭、代码检查间隔与基线初始化；随后 verify 使用该项目运行并返回本地项目字段 |
| `test/api.test.mjs` | `the management API rejects requests without the same-origin signal` | 缺少自定义请求头、非回环 Host、跨源 Origin 均返回 403；同端口的 localhost 拼写被接受 |
| `test/api.test.mjs` | `the management API saves a project, starts verification and exposes its result` | 通过注册的 HTTP 路由处理器保存项目（含 `codeWatch` 配置与基线状态）、启动验证、轮询状态、读取单个运行和 404 |
| `test/api.test.mjs` | `the management API registers local projects, switches projects and serves run assets` | 无 repo 保存本地项目、创建第二个项目并切换选择；verify 返回 projectId；资产接口读取报告与 stdout、拒绝未登记路径、缺 path 返回 400 |
| `test/project.test.mjs` | `resolveProjectTarget registers local projects from the conversation workspace and rejects unrelated workspaces` | 基于 session cwd 找到已登记项目；工作区包含选中项目时回退该选中项目；有项目标记的新目录自动登记为本地项目；子目录归属当前项目；无关工作区报错而不是静默选错项目 |
| `test/project.test.mjs` | `a new local project can be registered explicitly without a GitHub repository` | 显式目录自动建项目；repo 为空、local=true、PR 关闭；本地项目 PR 检查返回 skipped |
| `test/project.test.mjs` | `the unit tool targets the current conversation workspace and queues the task in the current conversation` | 伪服务验证 `unit` 将 `exec.agent.session.header.cwd` 传给项目解析，传入当前 `sessionId` 与 `inline: true` 调用 `queueGenerate`；`wait:true` 仍立即返回，结果为 `newConversation:false` |
| `test/project.test.mjs` | `runs and recorded test assets stay grouped by project` | 两个项目的运行按 projectId 区分；`getState` 返回各项目 runCount/项目名/目录；`getRunAsset` 只读该项目运行登记过的测试文件和文档，拒绝其他项目文件与未登记文件 |
| `test/project.test.mjs` | `getState returns every retained run so per-project assets are not hidden by a global page` | 33 个保留运行全部出现在 `getState().runs`，不会像旧实现那样被全局 30 条截断导致项目资产不可见 |
| `test/client.test.mjs` | `the client module registers both slots and every static locale key exists in zh and en` | 加载浏览器模块工厂但不渲染；校验插件注入、两个槽位注册、静态文案键完整性及动态状态键（含 `status.skipped`） |
| `test/client.test.mjs` | `client CSS only references host theme tokens or provides a fallback` | 对照当前宿主提供的主题 token 集合；未列入集合的 alias 必须带 fallback |
| `test/code-watch.test.mjs` | `isWatchableSource keeps code and manifests and ignores tests, docs, locks and generated trees` | 源码扩展名/常见 manifest 被监视；测试、文档、示例、依赖/构建/缓存目录、锁文件和 `.auto-testing` 被忽略 |
| `test/code-watch.test.mjs` | `the first check is a baseline and later checks report only source additions, edits and deletions` | 首次检查只建基线；之后报告 modified/added/deleted；测试/文档/依赖变更不产生变化；摘要含旧/新行；无变化时 quiet；清空快照 |
| `test/code-watch.test.mjs` | `the snapshot tracks file contents even when only an untracked source file changes` | 只修改一个未纳入 git 跟踪的源文件也能基于内容哈希检测到 modified |
| `test/code-watch-runner.test.mjs` | `code watch baselines on enable, opens a code-change conversation once per detected change set, and coalesces while busy` | 启用即建基线；源码变化创建 `trigger=change` 的新对话运行并保存 changeFiles/summary；运行中再次变化返回 busy 且不重复排队；完成后检测下一次变化 |
| `test/code-watch-runner.test.mjs` | `disabling code watch resets the baseline and clears the snapshot` | 关闭后清除基线状态与快照；不再进入 watched 集合；后续 check 返回 disabled |
| `test/code-watch-runner.test.mjs` | `changing the code-watch interval preserves a running baseline` | 仅修改检查间隔不会重置 `initialized`/`lastCheckAt` |
| `test/core.test.mjs` | `normalizeProject validates optional local code watching and publishes its configuration` | 代码检查默认关闭/300 秒；对象与布尔输入、分钟参数、60–86400 秒校验、`publicProject` 输出 |
| `test/core.test.mjs` | `validateTestResult accepts a skipped code-change result only when explicitly allowed` | 未允许时拒绝 `skipped`；允许时可省略 command/tests/unitDoc；缺省 summary；其余 passed/failed 约束保留 |
| `test/core.test.mjs` | `buildGeneratePrompt describes an inline follow-up and the skip path for local code changes` | 内联对话/禁止新会话提示；工作区 resultFile 路径；代码变化摘要、diff、跳过 JSON 与“存疑则写测试”规则；`followupMessageId`/消息结构 |
| `test/generate.test.mjs` | `startGenerate queues a plugin follow-up in the current conversation without creating a session` | 不调用 session create/workspace/rename/permission/prompt；调用 Agent.followup，标记 ID/source/text 正确；结果写到会话 cwd；主 turn 的 turn/end 被忽略、标记后的 turn/end 才触发收尾 |
| `test/generate.test.mjs` | `finalizeGenerate reads an inline result from the conversation workspace and copies it into run artifacts` | 从工作区读取内联结果、复制到运行目录、清理临时 result 与空目录、记录 unitDoc 与报告 |
| `test/generate.test.mjs` | `a code-change run can complete with skipped when no feature needs new tests` | `trigger=change` 的 skipped 结果成为运行状态 skipped，counts/command/unitDoc 为空，active 释放 |
| `test/generate.test.mjs` | `a skipped result is rejected for an ordinary chat generation run` | 普通 chat 生成运行不允许 skipped，失败为 error |
| `test/generate.test.mjs` | `startGenerate for a code-change run opens a new conversation with the diff and skip instructions` | 代码变化运行走新对话路径；提示词含变更摘要/跳过说明；session id 与 prompt 提交参数正确 |
| `test/client-ui.test.mjs` | `the panel opens on overview, renders the six section tabs and remembers tab changes` | 默认选中 `overview`；六个标签 id 与顺序完整；`aria-labelledby` 指向当前标签；标签显示 `history.title`；点击标签后路由写入 `sessionStorage` 的 `auto-testing/route` |
| `test/client-ui.test.mjs` | `a stored settings route is restored and its groups can be switched and remembered` | 预存 `settings/coverage` 时直接进入覆盖率分组且对应开关可见；切到项目分组显示目录输入并写回存储；切回覆盖率分组并打开 `coverage.enabled` 后显示命令/报告/阈值输入；切换标签后分组保持 |
| `test/client-ui.test.mjs` | `invalid or corrupt stored routes fall back to overview and the project group` | 非法页面与分组、非 JSON 存储都回退到概览和项目分组；存储中的合法分组在页面非法时仍保留，进入设置后选中该分组 |
| `test/client-ui.test.mjs` | `the tab list supports arrow, Home and End navigation with wrapping` | 左右方向键、Home、End 切换标签；首尾循环；无关按键不改变选中项且不调用 `preventDefault` |
| `test/client-ui.test.mjs` | `history filters runs by passed, failed and active status for the current project` | 只显示当前项目运行；`all` 显示全部；`failed` 含 `failed`/`error`，`active` 含 `running`/`queued`，`passed` 仅通过；筛选按钮 `aria-pressed` 正确；其他项目运行被排除 |
| `test/client-ui.test.mjs` | `history shows an empty-filter message when no run matches the active filter` | 当前项目只有通过运行时选择失败筛选显示 `history.filteredEmpty`，不显示运行条目 |
| `test/client-ui.test.mjs` | `assets show managed test cases, docs, reports and coverage data` | 资产页默认进入测试用例分类并请求 `GET /auto-testing/api/test-cases?projectId=...`；分类计数（装载脚本 0、测试用例 2、文档 1、计划 0、报告 0、覆盖率 1）；用例库展示用例标题；文档/覆盖率分类仍可打开查看器，报告空分类显示 `assets.categoryEmpty` |
| `test/client-ui.test.mjs` | `assets start with an empty test-case library and show category empty messages` | 无目录用例时显示测试用例库与 `cases.empty`；切到报告分类显示空分类文案 |
| `test/client-ui.test.mjs` | `assets are gated by project selection` | 无项目时资产页显示项目选择器、禁用状态、`assets.noProjects` 与去设置按钮，不渲染资产分类 |
| `test/client-ui.test.mjs` | `project loading starts from one click and queues the first load` | 未装载时“装载项目”按钮提交 `{ projectId, action:'generate' }` 到 `POST /bootstrap/run` |
| `test/client-ui.test.mjs` | `a saved loader script is a project asset and asks for local login credentials` | 已保存脚本显示“装载脚本”分类和路径；`awaiting_login` 时自动显示用户名/密码字段，密码输入为 password 类型；提交只发送声明的字段到 `POST /bootstrap/run` 的 `credentials`；可从卡片查看保存的脚本内容 |
| `test/client-ui.test.mjs` | `test cases group by suite or module and reveal code location, logic and expected output` | 默认按套件→模块分组；切换为模块→套件后组标题变化；搜索按功能/期望等字段过滤；展开用例显示 `test/config.test.js:12`、前置条件、步骤、期望输出，且 `aria-expanded` 正确 |
| `test/client-ui.test.mjs` | `the test-case AI composer submits explicit or model-resolved generation and selected-case modification` | 打开 composer；生成模式提交显式模块或空模块（由模型定位）；关闭后再次打开并切换修改模式，选择用例后提交 `mode=modify` 与 `caseIds`；请求路径为 `POST /test-cases/run`，带同源请求头 |
| `test/client-ui.test.mjs` | `the project-map card shows map modules and gaps, filters the catalog and posts a focused map request` | 地图卡片显示标题、状态、模块/区域/缺口；模块树；模块筛选按地图模块/未收录两组展示，包含地图中零用例的模块并显示空态；带 `mapModule` 的发现用例按功能模块筛选；AI 模块输入使用完整模块 datalist；提交 `POST /project-map/run` 携带 `projectId` 和 `focus` |
| `test/client-ui.test.mjs` | `a running project-map task is shown as generating and disables another map request` | 活动地图运行显示 `cases.mapStatus.generating`、按钮 `cases.mapReading`，并禁用地图输入与再次提交 |
| `test/client-ui.test.mjs` | `overview shows attention items and routes them to timing and settings` | 代码检查错误触发 `overview.attention` 并跳转到时机页，代码检查开关与 5 分钟间隔正确回填；修改目录后概览出现 `overview.unsaved`，点击去设置保留未保存值 |
| `test/client-ui.test.mjs` | `overview lists three recent runs and opening one routes to its expanded history entry` | 概览只显示最近三次运行；“查看全部历史”按钮存在；点击最近运行跳到历史页并展开对应运行，历史列出全部五次运行 |
| `test/client-ui.test.mjs` | `timing switches code-watch and PR inspection, disabling PR checks without a repository` | 本地项目 PR 开关禁用并显示 `prWatch.local`；打开本地代码检查显示间隔输入（5 分钟）和未保存提示；关闭后间隔输入消失 |
| `test/client-ui.test.mjs` | `timing shows PR status for a GitHub project and disables checking when gh is missing` | GitHub 项目 PR 开关勾选且可用；缺少 gh 时显示 `watcher.ghMissing`、隐藏 `prWatch.local` 并禁用 `watcher.check` |
| `test/client-ui.test.mjs` | `overview without a project offers to create one and opens the empty settings form` | 无项目时概览显示 `overview.noProject`、不显示最近运行；点击新建项目进入设置页并显示新建描述、空目录输入与默认路由 |
| `test/client-ui.test.mjs` | `suites shows the unit suite and future placeholders and starts generate and verify runs` | 套件页显示单元套件、已配置命令与四个未实现占位；生成/验证按钮同时可用；输入 focus 后点击生成发送 `POST /auto-testing/api/run`（`action=generate`、带 focus），点击验证发送 `action=verify`、空 focus，均带同源请求头与 projectId |
| `test/client-ui.test.mjs` | `suites reports unsaved settings and disables starting a run while dirty` | 干净状态下生成/验证按钮可用；修改设置后未保存时套件页显示 `run.dirty` 并禁用生成/验证按钮，focus 输入仍可用 |
| `test/client-ui.test.mjs` | `opening a run report from history switches to assets and loads its content` | 展开历史运行并点击查看报告后切换到资产页；请求 `GET /auto-testing/api/runs/run-1/asset?path=...`（路径编码、同源请求头）；查看器显示内容与截断提示；关闭查看器后可切到报告分类并看到资产路径 |
| `test/client-ui.test.mjs` | `choosing the new project option opens an empty project settings form` | 项目下拉选择 `__new__` 后路由到设置页项目分组、显示新建描述与空目录输入、写回存储、表单进入未保存状态 |
| `test/client-ui.test.mjs` | `saving settings from the coverage group sends the normalized coverage and watch payload` | 在覆盖率分组打开开关并填写命令/报告/阈值后提交表单，发送 `PUT /auto-testing/api/project`，载荷含 id、目录/命令、coverage（阈值转数字）、PR 与代码检查设置；保存成功显示 `save.saved` |

| `test/coverage.test.mjs` | `parseCoverageReport reads Istanbul coverage-final.json with per-file metrics and uncovered locations` | Istanbul final 的行/语句/函数/分支指标、文件相对路径、未覆盖语句/函数/分支位置与计数 |
| `test/coverage.test.mjs` | `parseCoverageReport counts Istanbul line coverage by statement start lines` | 行覆盖只按语句起始行统计（跨行语句不再展开 `end.line` 区间），`lines`/`statements` 与未覆盖语句位置正确 |
| `test/coverage.test.mjs` | `parseCoverageReport reads Istanbul coverage-summary.json totals and per-file entries` | summary 类型 totals 与文件条目的指标、百分比向下取整（5/6 → 83.33）、概要不含逐行位置时 `uncovered=[]`、`uncoveredCount=0` |
| `test/coverage.test.mjs` | `parseCoverageReport reports no uncovered locations for Istanbul summaries with metric gaps` | 多文件 summary 的 totals/文件指标均存在覆盖缺口时，四类指标与百分比保持精确，但 `uncovered=[]` 且 `uncoveredCount=0`（不再按指标差值推算）；`collectCoverage` 保留零计数并仍按总行覆盖率应用阈值 |
| `test/coverage.test.mjs` | `parseCoverageReport floors displayed percentages and rejects impossible summary metrics` | 2/3 显示 66.66；`covered > total`、非整数计数、summary 无文件条目均抛出可操作错误 |
| `test/coverage.test.mjs` | `parseCoverageReport reads coverage.py coverage.json including missing lines and branches` | coverage.py totals/文件 summary、分支指标、`missing_lines` 与 `missing_branches` 映射为未覆盖位置 |
| `test/coverage.test.mjs` | `parseCoverageReport reads LCOV line, function and branch records` | LCOV `DA`/`FN`/`FNDA`/`BRDA` 解析、未覆盖行/函数/分支、函数起始行查找、同名行去重取最大命中 |
| `test/coverage.test.mjs` | `parseCoverageReport reads LCOV FN records with an end line` | LCOV `FN:<start>,<end>,<name>`（coverage.py 7.x）解析、函数未覆盖位置使用起始行 |
| `test/coverage.test.mjs` | `parseCoverageReport parses LCOV function names with commas and numeric names` | 旧式 `FN:<start>,<name>` 且函数名含逗号或纯数字时不被误判为结束行；2.x 记录 `FN:<start>,<end>,obj,method` 保留逗号分隔的函数名；函数起始行定位正确 |
| `test/coverage.test.mjs` | `parseCoverageReport falls back to LCOV LF/LH summary counters when no DA records exist` | 没有 `DA`/`FNDA`/`BRDA` 时使用 `LF`/`LH`、`FNF`/`FNH`、`BRF`/`BRH` 汇总；无逐行记录时 `uncoveredCount=0` |
| `test/coverage.test.mjs` | `parseCoverageReport reports missing, empty, malformed and unsupported reports` | 路径不存在、空文件、非法 JSON、未知 JSON、未知文本、summary 缺行指标（`Coverage summary total.lines is required`）、传入目录的报错 |
| `test/coverage.test.mjs` | `parseCoverageReport rejects malformed coverage entries and counters` | Istanbul 缺少 `branchMap`、`fnMap`/`f` 键不匹配、非数字计数器；summary 文件条目缺 `lines`；coverage.py 条目缺 `summary` 与非法 totals；LCOV 非法 `LF` 与缺少行数据 |
| `test/coverage.test.mjs` | `parseCoverageReport validates Istanbul coverage-final locations and branch counters` | 语句起始行 ≤0、列为负、`path` 非字符串、计数器无对应 map 条目、`b[id]` 非数组、分支位置数量与计数不一致、分支计数非法；函数回退 `loc`、分支回退 `loc` 的正向路径与未覆盖列号 |
| `test/coverage.test.mjs` | `parseCoverageReport validates coverage.py counters and missing locations` | `covered_lines > num_statements`、分支字段不成对、分支覆盖超总数、`missing_lines` 非数组/行号非正、`missing_branches` 空数组/计数非法、字面分支行号解析、文件无缺失记录时回退 totals 缺失计数、totals 缺失计数非法、无文件条目报错 |
| `test/coverage.test.mjs` | `parseCoverageReport rejects malformed LCOV records and inconsistent counters` | 空 `SF`、`DA`/`FN`/`FNDA`/`BRDA` 缺字段或缺名字、非法行号/命中数/结束行/分支计数、仅有 `LF` 无 `LH`、`LH > LF`；`BRDA` 的 `-` 计为未覆盖；无 `BRDA` 时回退 `BRF`/`BRH` 与 `FNF`/`FNH` |
| `test/coverage.test.mjs` | `parseCoverageReport validates paired LCOV LF/LH summaries alongside DA records` | 存在 `DA` 记录时：只有 `LH` 缺少 `LF`、或 `LH > LF` 均抛出带文件名的错误；`DA` 存在而 `LF`/`LH` 都缺失、`LH === LF`、以及 `LF`/`LH` 与 `DA` 统计不一致但自身合法时都接受，行指标以 `DA` 为准，`LF`/`LH` 只作一致性校验 |
| `test/coverage.test.mjs` | `findCoverageReport prefers known candidates and honours a configured relative path` | 候选顺序（`coverage/lcov.info` 优先于根 `lcov.info`）、配置相对路径、配置缺失返回 `null`、`..` 与绝对路径越界拒绝 |
| `test/coverage.test.mjs` | `applyCoverageGate applies an optional total or per-file threshold` | `threshold=0` 只记录（`passed=null`）、总阈值通过/失败、边界相等通过、`perFile` 仅列失败文件并计数、排序与全部达标 |
| `test/coverage.test.mjs` | `applyCoverageGate compares exact line ratios while displayed percentages are floored` | 19999/20000 显示 99.99 但按精确比值判定：阈值 100 失败、99.99 通过；`perFile` 失败文件百分比同样向下取整 |
| `test/coverage.test.mjs` | `applyCoverageGate sorts failed files by exact line ratio and accepts zero-total files` | 显示百分比相同的失败文件按精确比值排序（9999/10000 在 19999/20000 之前）；`lines.total === 0` 的文件视为达标 |
| `test/coverage.test.mjs` | `collectCoverage reads the report, records the gate and exposes the relative report path` | 统一结构、相对报告路径、门禁字段、命令记录、`threshold=0`、配置报告缺失与自动发现缺失的错误信息 |
| `test/coverage.test.mjs` | `collectCoverage rejects a coverage report that was not created or updated after the snapshot` | 运行前不存在、运行后新建的报告可通过；快照时已存在且未变化的报告被拒绝并给出门禁错误 |
| `test/coverage.test.mjs` | `snapshotCoverageReports records snapshots for configured or candidate report files` | 未配置时记录全部候选报告的存在性/`mtimeMs`/大小（缺失为 `{exists:false}`）；配置报告时只快照该路径；配置路径越出项目目录被拒绝 |
| `test/coverage.test.mjs` | `collectCoverage accepts an existing report updated after the snapshot` | 已存在报告内容与 mtime 完全不变时被拒绝；仅大小变化或仅 mtime 变化（`utimesSync` 固定时间）时被接受，覆盖“旧报告刷新”的正向分支 |
| `test/coverage.test.mjs` | `coverageGateMessage describes total and per-file failures` | 未失败/`null` 返回空串、总覆盖率失败文案、`perFile` 最多列 5 个文件并追加剩余数量、0 个失败文件文案 |
| `test/coverage-runner.test.mjs` | `verification runs the configured coverage command and records a passing gate` | 验证运行采用 `coverage.command` 而非 `testCommand`；记录 90% 覆盖率、`coverage.json`、`result.json.coverage`、摘要与报告 `## Coverage`/门禁通过 |
| `test/coverage-runner.test.mjs` | `verification fails a passing test run when the coverage threshold is not met` | 测试通过但覆盖率 75% 低于 80% 时改为 `failed`，错误与摘要带门禁信息，退出码与计数保留，报告门禁失败 |
| `test/coverage-runner.test.mjs` | `verification fails a passing test run when coverage is enabled but no report exists` | 启用覆盖率但自动发现不到报告：`failed`、`coverage=null`、`result.json` 无 `coverage`、摘要说明无法测量 |
| `test/coverage-runner.test.mjs` | `verification rejects a coverage report left by an earlier run` | 运行前已有报告且命令未更新时：`failed`、`coverage=null`、错误提示报告未被本次运行更新 |
| `test/coverage-runner.test.mjs` | `verification accepts an existing coverage report refreshed by the coverage command` | 运行前已有一份旧报告（40%），覆盖率命令重新写入 95% 报告时验证通过并记录新百分比与门禁通过，证明快照检查不会误杀本次新生成的报告 |
| `test/coverage-runner.test.mjs` | `a disabled coverage setting is ignored even when its report is missing` | `coverage.enabled=false` 时忽略阈值和缺失报告，不写 `coverage.json`，正常运行通过 |
| `test/coverage-runner.test.mjs` | `finalizeGenerate records coverage for a generated run and renders it in the report` | 生成运行按项目覆盖率配置读取报告、写 `coverage.json` 与 `result.json.coverage`、报告渲染覆盖率与门禁通过 |
| `test/coverage-runner.test.mjs` | `finalizeGenerate turns a passing generated result into failed when the coverage gate fails` | 生成结果通过但覆盖率 40% 低于 80% 时改为 `failed`，保留测试计数并写入门禁错误 |
| `test/coverage-runner.test.mjs` | `finalizeGenerate rejects a coverage report left by an earlier run` | 生成运行开始前已有且未更新的报告被拒绝，测试通过但运行改为 `failed` 且不写入覆盖率 |
| `test/coverage-runner.test.mjs` | `finalizeGenerate fails a passing generated result when the configured report is missing` | 配置的报告路径缺失时改为 `failed`，错误指出缺失报告路径，摘要为无法测量，不写入 `coverage` |
| `test/coverage-runner.test.mjs` | `finalizeGenerate skips coverage measurement for a skipped code-change result` | `trigger=change` 的 `skipped` 结果在启用覆盖率且报告缺失时仍为 `skipped`，不测量覆盖率 |
| `test/coverage-runner.test.mjs` | `saving a project merges partial coverage settings and publishes the normalized values` | 首次保存规范化命令/报告/两位小数阈值；仅更新 `threshold` 保留其他字段；关闭 `enabled` 保留阈值；非法阈值与越界报告被拒绝 |
| `test/core.test.mjs` | `normalizeProject validates coverage gate settings and publishes them` | 缺省覆盖率、字段规范化、两位小数阈值、`publicProject` 发布；对数组/字符串/数字、未知字段、类型错误、过长命令、NUL 字符、绝对/盘符/`..` 报告、阈值越界、NaN、非布尔 `perFile` 全部拒绝 |
| `test/core.test.mjs` | `buildGeneratePrompt explains an enabled coverage gate and its machine-readable report` | 启用覆盖率时提示覆盖率命令、阈值、报告路径、机器可读报告要求、必须写本次运行的新报告（旧报告不被接受）与禁止向 `result.json` 自加 coverage |
| `test/verify.test.mjs` | `verification records structured coverage and a passing gate`、`verification fails the coverage gate even when the tests pass`、`verification prefers the coverage command over the test command`、`verification fails with an actionable error when an enabled coverage report is missing` | 验证路径覆盖率记录、门禁翻转、覆盖率命令优先于测试命令、缺失报告的可操作错误及 `result.json`/报告内容 |
| `test/generate.test.mjs` | `finalizeGenerate attaches host-parsed coverage and writes it to result.json and the report`、`finalizeGenerate turns a passing result into a failed coverage gate`、`finalizeGenerate fails a passing result when an enabled coverage report is missing`、`a skipped code-change result does not require coverage` | 生成路径的覆盖率附带、门禁失败、缺失报告失败与 skipped 运行豁免 |
| `test/api.test.mjs` | `the management API saves coverage settings and rejects invalid thresholds` | Web API 保存并规范化覆盖率配置、部分更新保留字段、非法阈值返回 400 |
| `test/plugin.test.mjs` | `the tool refuses recursive calls and rejects invalid arguments`（扩展） | 工具参数接受 `coverage` 对象并原样传给服务；`coverage: 'yes'` 被拒绝 |
| `test/integration.test.mjs` | 12 个集成套件用例 | 计划/结果 schema、真实入口与边界、场景 oracle/证据、计划覆盖、提示词要求；生成运行在宿主复跑通过、失败和缺场景时的状态；内联生成回收；生产源码改动拦截；集成命令自动识别；集成运行忽略单元覆盖率门禁 |
| `test/advanced-suites.test.mjs` | 14 个三套件用例 | 项目设置/命令识别；全跳过计数解析；API/浏览器计划、suite 文档与场景覆盖；基准计划、指标预算与比较；提示词约束；API/浏览器 E2E 生成与宿主复跑；browser 入口约束；全跳过拒绝；基准生成与指标合并；基准宿主失败覆盖声称通过；API 环境变量预检；三套件直接验证与覆盖率隔离；生产源码保护 |
| `test/bootstrap.test.mjs` | 7 个用例 | 登录字段与 `AUTO_TESTING_BOOTSTRAP_*` 环境变量契约、脚本路径、依赖目录和重复字段的拒绝；临时凭据文件接受 UTF-8 BOM 并拒绝非对象/非字符串值；提示词固定 PowerShell/bash 调用参数、登录字段契约、全局 PATH/注册表不残留、Windows 脚本 UTF-8 BOM/长路径暂存/低完整性 TEMP 约束、重新生成时原地替换的路径约定和生产源码保护要求；重新生成仅豁免已记录的装载脚本路径、仍拒绝其他既有源码变化；生成结果校验并把脚本副本保存为项目资产；`awaiting_login` 时缺凭据拒绝、成功后凭据只在环境变量中且日志/结果/状态脱敏；退出码 0 且标记存在才通过；删除并重建源码目录后自动检测并排队 `trigger=auto` 的复用运行；装载命令在脚本进程退出后结算，不等待常驻服务持有的继承 stdio 管道 |
| `test/test-cases.test.mjs` | 10 个用例 | 目录 schema（必填字段、唯一 id、安全路径、行号/版本校验）；JS/pytest/Go/Rust/已知文件发现与套件/模块推断；目录/发现合并、匹配行号、missing/unverified/metadataMissing；损坏/缺失目录错误；状态目录缓存；`getTestCases` 与已知运行文件；作用域任务参数、所选用例解析、显式模块与自动定位提示词；目录保留/目标审计（生成/修改、目录/发现目标）；无模块生成从新增/修改条目推断模块、拒绝多模块和空变更；单元生成 `finalizeGenerate` 记录目录、复制快照并拒绝删除其他套件；模块推断结果的 `moduleAuto` 持久化 |
| `test/project-map.test.mjs` | 15 个用例 | 地图 schema、唯一 ID/名称、层级/环、已有路径、忽略目录/隐藏路径/套件校验；刷新保留模块 ID/名称；源码/测试/文档指纹与地图/依赖/密钥排除；结构种子；地图与用例模块并集、未纳入用例库模块、未收录模块、未覆盖区域和发现测试缺口；已发现测试按模块名/测试路径/层级前缀归并、目录用例保留显式模块；测试用例视图为归入地图的发现用例附加 `mapModule`/`mapModuleId`；地图提示词（含目录和已发现测试模块）；地图任务入队与去重；最终校验、路径解析、缓存/产物/侧边栏状态；删除/重命名已有模块、运行期间源码变化、缺失地图时的失败与旧地图恢复；自动装载排队与当前缓存恢复；地图生成提示词集成 |
| `test/api.test.mjs` | `the management API lists test cases and queues scoped test-case tasks` | Web API 返回目录/发现视图；`POST /test-cases/run` 入队生成和修改任务并保存 `testCaseTask`；不填 module 也可入队并记录空 module |
| `test/api.test.mjs` | `the management API exposes the project map and queues a focused map run` | `GET /project-map` 返回地图存在性和模块；`GET /test-cases` 携带地图模块；`POST /project-map/run` 入队 `project_map` 生成任务并更新项目地图状态 |
| `test/plugin.test.mjs` | `the tool refuses recursive calls and rejects invalid arguments`（扩展 test_cases） | `test_cases` 的 suite/focus/module/caseIds 解析；缺 suite/focus 与超过 30 个用例的拒绝；`wait` 默认 false |
| `test/plugin.test.mjs` | `the auto_testing tool queues a project-map task` | `project_map` 动作接受 focus；返回 `project_map` 类型、`generate` 模式和项目 ID；`wait` 默认 false |
| `test/api.test.mjs`、`test/plugin.test.mjs`、`test/project.test.mjs`、`test/store.test.mjs`、`test/client-ui.test.mjs` | API、工具、项目、状态与侧边栏扩展用例 | `/run` 与工具校验/验证三套件；动作与配置字段入队；新命令、必需环境变量、计划和 suite 文档持久化/发布；侧边栏六套件卡片、新设置字段、API 环境变量保存、资产/历史标签 |
| `test/plugin.test.mjs`、`test/api.test.mjs`、`test/project.test.mjs`、`test/store.test.mjs`、`test/code-watch.test.mjs` | 集成动作与验证扩展用例 | 工具 `integration`/`verify type=integration`、API `type` 参数、`integrationCommand` 保存/迁移、集成运行的测试资产、生产源码保护路径识别 |

### 3.2 既有用例（保留）

| 测试文件 | 用例 | 覆盖行为 |
|---|---|---|
| `test/core.test.mjs` | `parseRepo accepts the supported GitHub spellings` / `parseRepo rejects links that are not one GitHub repository` | 仓库链接解析与非法仓库拒绝 |
| `test/core.test.mjs` | `normalizeProject validates and normalizes sidebar settings` | 项目设置规范化、绝对路径/存在性/interval/命令字符校验；repo 可省略、本地项目的 PR 开关强制关闭、publicProject 的 local 标记 |
| `test/core.test.mjs` | `local project helpers identify project folders and derive portable names` | 项目标记检测、目录名派生、父子目录判断 |
| `test/core.test.mjs` | `detectTestCommand prefers unit scripts and understands common projects` | package.json 脚本优先级、Vitest、pytest 与无命令 |
| `test/core.test.mjs` | `validateTestResult enforces honest result shapes` | 基本结果形状、计数一致性、通过/失败约束 |
| `test/core.test.mjs` | `parseTestCounts reads Node, Jest, Vitest, pytest and Mocha output` | 五类 runner 摘要解析与未知输出 |
| `test/core.test.mjs` | `stepPrTracking baselines, triggers head changes, and forgets closed PRs` | 基线、head 变更、关闭后遗忘与重开触发 |
| `test/core.test.mjs` | `resolveInside rejects path escape` | 文档/文件路径越界拒绝 |
| `test/core.test.mjs` | `buildGeneratePrompt includes deliverables, guardrails and runtime paths` | 提示词约束、交付物、运行时路径、覆盖率要求 |
| `test/core.test.mjs` | `buildGeneratePrompt marks a local project without a GitHub repository` | 本地项目提示词包含 Project 名与 Repository: none，并明确不要访问 GitHub |
| `test/core.test.mjs` | `findRuntimePaths finds bundled runtimes and withExtraPath prepends them` | 运行时发现与 PATH 前置（含 Windows Path 大小写） |
| `test/core.test.mjs` | `runtime files exist in the current checkout` | 检查仓库源文件存在 |
| `test/store.test.mjs` | 4 个用例 | 状态同引用保存/重载（含 codeWatch 基线状态）、损坏备份、原子写入无临时文件、v1 单项目状态迁移为按目录分组的多个项目并回填 run.projectId、旧项目 codeWatch 默认关闭 |
| `test/runner.test.mjs` | 3 个用例 | 真实子进程通过/失败结果、日志/报告/result.json、无项目拒绝 |

## 4. 运行命令与最近结果

在 Windows 上，如果 `node` 不在 `PATH`，先执行：

```powershell
$env:Path = "<DSH runtime node bin>;$env:Path"
```

测试命令（与 `package.json` 的 `scripts.test` 等价）：

```powershell
node --test
```

> 环境说明：本机 DSH 自带的 Node 目录只有 `node.exe`，没有 `npm`。因此本机直接运行验证使用等价的 `node --test`，退出码为 0；仓库的 GitHub Actions 也运行 `node --test`（由 `actions/setup-node` 提供 Node.js 24）。

最近一次真实运行（2026-12-17，本地工作树 `auto-testing-cases` 的 `feat/project-map`，Node.js v24.22.3，win32，`node --test`，退出码 0）：

```text
ℹ tests 243
ℹ suites 0
ℹ pass 243
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 24674.8434
```

即：243 个通过，0 个失败，0 个跳过（无 skipped 用例），没有 TODO/cancelled。其中 `test/client-ui.test.mjs` 为 28 个通过、0 个失败，`test/test-cases.test.mjs` 为 10 个通过、0 个失败，`test/bootstrap.test.mjs` 为 7 个通过、0 个失败，`test/project-map.test.mjs` 为 15 个通过、0 个失败。仓库没有覆盖率命令或覆盖率依赖，本次没有运行覆盖率报告。测试文件：

```text
test/core.test.mjs
test/runner.test.mjs
test/store.test.mjs
test/queue.test.mjs
test/verify.test.mjs
test/generate.test.mjs
test/pr.test.mjs
test/plugin.test.mjs
test/api.test.mjs
test/project.test.mjs
test/code-watch.test.mjs
test/code-watch-runner.test.mjs
test/client.test.mjs
test/client-ui.test.mjs
test/coverage.test.mjs
test/coverage-runner.test.mjs
test/regression.test.mjs
test/regression-runner.test.mjs
test/integration.test.mjs
test/advanced-suites.test.mjs
test/test-cases.test.mjs
test/project-map.test.mjs
test/bootstrap.test.mjs
```

共享测试辅助代码在 `test-support/helpers.mjs`、`test-support/client-renderer.mjs` 和 `test-support/client-harness.mjs`（放在 `test/` 外，避免被 `node --test` 当作测试文件执行）。`client-renderer.mjs` 只实现客户端用到的 `useState`/`useEffect`/`useRef`/`useCallback` 与 `createElement`，把宿主节点渲染成普通对象；`client-harness.mjs` 注入临时 `document`/`sessionStorage`/`fetch`/缺失的定时器，加载 `client.js` 并挂载 `main` 槽位组件。

### 手工集成验证（不属于上面的 Node 单元测试）

1. **本地项目登记与资产分组**：早先在没有 GitHub 仓库的 `local-agent-demo` 目录调用 `unit` 时，插件自动登记并选中本地项目、生成 146 项 pytest 测试（全部通过）和 99% 覆盖率，并把测试文件/测试文档/报告归到该项目下。另用不传 `directory` 的 `verify` 运行 `ver-mxoex6od-2458a9` 通过包含选中项目的会话工作区解析到它，146/146 通过。这次早先运行发生在“对话触发改为当前对话”之前，当时的 `unit` 会新开对话；它证明的是登记、目标解析和按项目资产，不是现在的内联行为。示例目录的 `.venv` 与生成物不在仓库内。
2. **本地代码变化检查（真实 DSH 端到端）**：在仓库外创建临时本地项目 `code-watch-demo`（`package.json` + `src/calculator.js`），通过 `auto_testing` 的 `configure` 设置 `codeWatch:true`、`codeIntervalMinutes:1`。工具返回基线 `initialized:true`（`lastCheckAt=2026-12-15T08:49:44.886Z`）。随后给 `src/calculator.js` 增加 `multiply` 函数。约一分钟后定时检查发现 `modified src/calculator.js`，创建新对话 `auto-testing-gen-mxogorot-d1433d`（运行 `gen-mxogorot-d1433d`，`trigger=change`，`inline=false`，`changeFiles=[src/calculator.js]`）。该对话生成 `test/calculator.test.js` 和 `docs/testing/unit-tests.md`，`node --test` 6/6 通过，测试文档/报告/结果均写入；之后关闭该演示项目的代码检查，测试产物和运行记录保留。这验证了基线、定时检测、快照过滤、变化对话创建和结果回收。
3. **对话内联路径（真实 DSH 握手，停在权限审批）**：临时创建一个普通会话 `inline-check-mxogqhxk` 并要求它调用 `auto_testing` 的 `unit`。工具创建运行 `gen-mxogqit9-5e2899`，`inline:true`、`sessionId=inline-check-mxogqhxk`、`newConversation:false`。会话事件显示 turn 1 正常结束，turn 2 由标记消息 `id=auto-testing:gen-mxogqit9-5e2899`、`source={kind:"auto-testing",form:"relay"}` 开启；助手随即开始该测试任务。随后它请求把沙箱升级到 `danger-full-access` 以便 `node --test` 子进程运行，触发 `approval/asked`；因为调试会话没有真实用户可批准，测试后取消了该 turn（`approval/decided outcome:"cancelled"`、`turn/end reason:"aborted"`），运行被标为 `error` 并留下说明。该验证证明了**同会话后续轮次执行和权限审批路径**；真实内联运行在正常用户点击批准后才继续写结果，而“实际完成并回收内联 result”的结果路径目前由上面的 Node 单元测试覆盖。
4. **覆盖率门禁与旧报告防护（真实 coverage.py）**：在仓库外 `coverage-gate-demo` 中用 pytest-cov 7.1.0 / coverage.py 7.18.0 通过插件 service 执行真实覆盖率命令。新生成的 `coverage.json` 被解析为 66.66%（8/12 行），阈值 50 时测试 3/3 通过、门禁通过；同一命令生成的 LCOV 中未覆盖函数 `multiply` 被定位到第 10 行。随后把 `coverage.command` 改成一个不写报告的 pytest 命令，测试仍为 3/3 通过，但运行因报告未被本次运行更新而失败，且不写入覆盖率。修复前，预先放置一份 100% 旧报告并运行同样的不写报告命令时，运行会误判为通过。
5. **CoPaw/QwenPaw 首次装载与删除后自动复用（真实 DSH 端到端）**：从 `https://github.com/agentscope-ai/CoPaw.git` 浅克隆（HEAD `287dde1`，项目界面显示为 QwenPaw）到本地 `copaw-practice`。最初生成的脚本选择 8088，但本机已有无关服务占用；脚本按设计拒绝停止陌生进程并失败，改用 `127.0.0.1:8090` 重新生成。随后按真实 Host 日志继续修正脚本：短路径暂存 Node/uv，避免 Windows PowerShell 5.1 `Expand-Archive` 的 MAX_PATH 失败；为无 BOM 的 UTF-8 官方 `scripts/install.ps1` 写带 UTF-8 BOM 的临时副本并用子进程执行；在项目内设置 `TEMP`/`TMP`/`TMPDIR`，避开低完整性工作区中 esbuild 删除用户 TEMP 临时文件被拒；设置 `QWENPAW_DEPENDENCY_STATE_DIR`，避免依赖协调锁写入用户目录。最终生成运行 `bootgen-mxr3xi9q-1a26ba` 保存了 57,560 字节的脚本资产（SHA-256 `234a5d0e6809e4cde2e0d4fd185031b156dfacbae4d4ffab4e3c946e8fd542fb`，端口 8090，登录字段 username/password，环境变量 `AUTO_TESTING_BOOTSTRAP_*`）。首次验证运行 `bootrun-mxr3z4ra-ad85f7` 通过，标记为 `authVerified:true`、`consolePageReady:true`、`userPathRestored:true`；用临时 BOM 凭据文件独立调用 `/api/auth/status`、`/api/auth/login`、`/api/auth/verify` 均返回 200，登录用户 `copaw-test`，令牌有效。该次运行当时因旧版宿主等待常驻服务持有的继承 stdout/stderr 管道而停留在 running；停止项目服务后运行才结算，因此给宿主增加 `resolveOnExit` 结算并单独用 Node 用例覆盖。删除项目源码、本地环境和标记（受限工作区权限下 Windows 曾拒绝删除子目录，切换到完全权限后完成）后，插件自动把项目标记为 `source_missing`。重新克隆同一仓库到同一路径（新克隆中没有 `scripts/auto-testing` 或 `.auto-testing`），插件自动检测到新源码并进入 `awaiting_login`，仍引用已保存的脚本资产；再次用临时 BOM 凭据文件执行 `auto_testing bootstrap verify`，运行 `bootrun-mxr4zgzt-e0daf6` 通过，服务 PID 14416 在运行结束后保持在线，标记与独立 `/api/auth/*` 检查再次全部通过。用户 PATH 与装载前快照（270 字符）完全一致，CurrentUser 执行策略恢复为 Undefined；最后以 `ver-mxr4ibjo-e5f9a7` 复跑 `node --test`，221/221 通过。
6. **项目地图真实 DSH 端到端（CoPaw）**：第一轮 `mapgen-mxrb3px4-41de02` 通过，生成 28 模块/36 区域，源码指纹、路径、模块稳定性和缓存/产物均通过；当时把 19,119 个已发现但未入用例库的测试计入了地图缺口（历史摘要 19,253），且发现用例按目录模块未全部归入功能模块。随后 Host 修正缺口语义（模块/区域缺口单列，已发现测试数单独展示），增加模块名/路径/层级归并、`mapModule` 标注、地图模块优先的模块筛选和测试模块/测试路径提示词。第二轮 `mapgen-mxrbhxk5-493cde` 因模型给新模块使用了非法 id 被 Host 拒绝并恢复旧地图；这证明失败恢复生效，随后补充了“优先给已有模块补测试路径、新模块 id 用小写 slug”的提示和带值错误。第三轮 `mapgen-mxrburu0-7e8113` 通过：29 模块、36 区域、27 个模块/区域缺口（25 个模块未入用例库 + 2 个未覆盖区域），仅 1 个模块（`browser / sdk`）没有任何可发现测试，0 个未归并的用例模块；19,142/19,155 个用例归入地图模块，29 个地图模块、0 个 case-only 模块，28/29 个模块有测试路径。地图状态为 ready，`lastError` 为空；运行历史保留前两轮的成功/失败记录。真实浏览器侧边栏的视觉呈现因当前调试浏览器未登录 DSH Web 而未做；侧边栏交互由 Node 客户端用例覆盖，真实工具/服务和地图运行已端到端验证。

## 5. Gaps 与风险

1. **真实 gh / GitHub / git 未覆盖**：PR 流程用 Node 执行临时 `pr` 脚本模拟 `gh pr list`，并替换 `execute` 避免真的创建 worktree，因此 `listOpenPrs` 的进程级参数/认证、`createPrWorktree` 的 fetch/headSha 校验/Schannel 重试、`removeWorktree` 与 PR worktree 中的真实测试执行都没有单元测试覆盖。
2. **生成会话的真实 DSH 交互未覆盖**：`startGenerate`/`finalizeGenerate` 使用伪 `ctx.sessionController`、`workspaceRegistry`、`permissionPresets`、`agents`；`session/event` 的 `turn/end`、`tickGenerate` 轮询、`agent/error`、超时取消、`lastAssistantText` 诊断等分支没有端到端验证。内联路径的真实 DSH 握手已在临时会话中验证：`Agent.followup` 在 turn 2 以标记消息开启同一会话；但该临时会话没有真实用户可批准 `node --test` 的沙箱升级，turn 在审批处取消，所以“真实会话中完成测试并回收内联 result”和超时/错误诊断仍没有端到端覆盖。DSH 会话行为属于集成/快照测试范围。
3. **超时杀进程树与输出截断未覆盖**：`runCommand` 的超时、`killTree`（Windows `taskkill /T /F`）、4 MiB 输出截断和 15 秒硬超时没有测试；这些路径涉及真实计时和进程树清理，测试会变慢且依赖环境。
4. **客户端 UI 的覆盖边界**：`/auto-testing/api/*` 的同源头校验、项目保存/选择、验证启动、结果和资产读取由 `test/api.test.mjs` 覆盖（请求/响应是测试内构造的对象）；`test/client.test.mjs` 覆盖浏览器模块工厂、槽位注册、静态文案键完整性和 CSS 主题 token fallback；`test/client-ui.test.mjs` 通过测试内最小 React 渲染器挂载 `Mounted`，覆盖标签页路由与持久化、键盘导航、历史筛选、资产分类/去重、概览需处理项与最近运行跳转、时机页开关和 PR/代码检查状态、套件页生成/验证请求与未保存禁用、新项目表单跳转、设置保存载荷，以及历史详情打开资产查看器后的请求与渲染（接口由测试内构造的响应代替）。以下仍没有真实浏览器验证：CSS 视觉布局与主题、焦点/滚动行为、真实 `setInterval` 轮询与页面可见性切换、真实网络请求与失败提示、文件选择器、会话打开、资产查看器的 Escape 关闭与加载/错误状态、`useEffect` 在真实 React 调度下的清理时机，以及标签页在窄屏下的布局。它们属于后续浏览器 e2e 范围。
5. **平台差异**：测试在 win32 上运行；Linux/macOS 的路径分隔、`killTree` 进程组和 gh 查找分支没有在本机验证。`findRuntimePaths`/`withExtraPath` 通过显式 `platform` 参数覆盖了两种 PATH 形式，但真实运行时目录结构可能不同。
6. **时间相关断言使用 mock.timers**：`finalizeGenerate` 的 750ms 重试只验证了调度逻辑，没有验证真实时间流逝；若未来调整重试延迟或次数，需要同步更新测试。
7. **代码变化检查是启发式的**：只监控常见源码扩展名和 manifest；测试、文档、示例、依赖/构建产物、二进制及大于 512 KiB 的文件被忽略，超过 5000 个候选文件会报错；没有代码审查意义上的“功能”判定器，功能是否变化由新对话中的测试助手判断。远程仓库变化仅沿用现有 PR 监听，不检查默认分支，也不自动拉取/提交。
8. **覆盖率解析与门禁的覆盖边界**：仓库的 `package.json` 没有覆盖率命令或覆盖率依赖，自动化测试仍主要使用手工构造的 Istanbul/coverage.py/LCOV 报告样本；仓库外的 `coverage-gate-demo` 已用真实 pytest-cov 7.1.0 / coverage.py 7.18.0 手工验证 coverage.py JSON/LCOV、真实门禁和旧报告拒绝。旧报告快照检查的单元测试已覆盖“未新建”“已存在且未变化被拒”“仅大小变化或仅 mtime 变化被接受”“配置路径越界”以及验证/生成两条路径；但该检查只依据 `mtimeMs` 与大小，若工具在同一文件系统时间粒度内以相同大小重写报告，仍可能被误判为未更新（已通过固定时间/大小差异的确定性用例避免测试自身抖动）。本次新增用例覆盖了向下取整百分比、按语句起始行统计行覆盖、精确比值门禁与失败文件排序、零可执行行文件、以及 Istanbul/coverage.py/LCOV 的严格输入校验（计数器、键匹配、位置、缺失数据、畸形记录等）。尚未覆盖真实 nyc/vitest 输出差异、超过 32 MiB 的报告、未覆盖位置 500 条/失败文件 100 条的截断上限，以及真实工具下的 `perFile` 和“测试本身失败时仍附加覆盖率”分支。Istanbul summary 与只有 `LF`/`LH` 等汇总计数的 LCOV 没有逐行/逐函数记录，当前实现报告 `uncovered=[]` 且 `uncoveredCount=0`。`metric` 内部对 `covered > total` 返回 `null` 的防御分支已由各解析入口的前置校验拦截，未单独构造用例。
9. **未发现生产缺陷**：本次所有用例通过，没有保留失败用例。若后续修改 `src/runner.js` 的队列/校验/计数逻辑或 `src/coverage.js` 的解析/门禁逻辑导致测试失败，应先判断是生产回归还是测试预期需要更新。
10. **测试用例发现是静态启发式**：当前只识别常见的单行 `test`/`it`、pytest `def test_*`、Go `Test*/Benchmark*/Fuzz*`、Rust `#[test]` 声明；`describe`/`test.each`/参数化名称、跨行字符串或自定义 runner 可能无法自动匹配，目录条目会保留为 `unverified` 并显示在详情中。模块推断只依据目录路径，不能替代功能模块标注；扫描有文件数、深度和单文件大小上限。
11. **AI 用例生成没有真实模型调用验证**：本次验证覆盖了任务参数、作用域解析、提示词内容、目录保留/目标审计、生成队列和 API 路由；没有在验证过程中让真实模型执行一次生成/修改对话，也没有验证模型生成的目录条目质量。真实运行时会消耗模型调用并修改项目工作树，字段、提示词和宿主校验需要由真实使用持续检查。
12. **项目地图的真实模型质量与边界**：Host 只验证结构、路径、模块 ID/名称稳定性和源码指纹，不判断功能模块拆分是否合理，也不能证明测试覆盖完整。真实 CoPaw 三轮运行显示：模型会给新模块使用非法 ID，Host 会拒绝并恢复旧地图；刷新一轮可能耗时数分钟并消耗较多上下文。地图刷新优先增加测试路径而不是新增模块，但不同模型/项目仍可能遗漏路径或产生层级偏差。地图缺口是模块/区域索引提示，不是行覆盖率；19,119 个已发现测试未写入用例库是测试用例目录的缺口，单独显示。真实浏览器侧边栏视觉呈现因调试浏览器未登录 DSH Web 仍未验证；侧边栏行为由 Node 客户端用例覆盖，真实 Host 工具、地图队列和地图状态已端到端验证。
