# 单元测试文档

本文档记录 auto-testing 插件的单元测试范围、与需求/功能的映射、从入口到被测行为的代码流程、测试用例与边界，以及最新一次真实运行结果和尚未覆盖的风险。

最近更新：2026-12-15。测试框架为 Node 内置 `node:test` + `node:assert/strict`，没有新增第三方依赖；测试数据全部放在临时目录，PR 集成用例使用临时“假 gh”脚本，不访问网络。

## 1. 测试范围与需求映射

本次重点针对新增的“单元测试运行生命周期”以及插件整体代码流程：

| 关注点 | 行为 | 实现位置 | 测试位置 |
|---|---|---|---|
| 运行队列 | 串行执行、先入先出、`activeRunId`/状态转换、等待与取消、历史裁剪、重启恢复 | `src/runner.js` 的 `createRun`、`pruneRuns`、`queueGenerate`、`queueVerify`、`pump`、`finishRun`、`waitForRun`、`resume` | `test/queue.test.mjs`、`test/runner.test.mjs` |
| `result.json` 校验 | 字段/计数一致性、通过必须有测试、失败必须有失败测试或错误、`unitDoc` 必须存在且在项目内、`testFiles` 解析 | `src/core.js` 的 `validateTestResult`、`resolveInside`；`src/runner.js` 的 `finalizeGenerate` | `test/core.test.mjs`、`test/generate.test.mjs` |
| 直接验证计数 | 子进程真实执行、退出码与解析计数共同决定状态、零测试、无摘要、stderr 计数、命令识别与配置优先级、无命令报错 | `src/runner.js` 的 `verifyRun`、`runCommand`；`src/core.js` 的 `detectTestCommand`、`parseTestCounts` | `test/verify.test.mjs`、`test/runner.test.mjs`、`test/core.test.mjs` |
| PR 去重 | 首次基线、按 `(number, headSha)` 去重、关闭/重开后重跑、PR 检查单飞、失败保留基线、配置变更重置/保留跟踪、PR 运行入队 | `src/core.js` 的 `stepPrTracking`；`src/runner.js` 的 `checkPrs`、`runPrCheck`、`saveProject`、`createRun`；`src/gh.js` 的 `normalizePr`、`listOpenPrs` | `test/pr.test.mjs`、`test/core.test.mjs` |
| 生成运行与提示词 | 新建会话、权限、重命名、提示词落盘、清理旧 `result.json`、提交失败包装、中止信号、无结果重试、覆盖率指令 | `src/runner.js` 的 `startGenerate`、`watchGenerate`、`finalizeGenerate`、`scheduleGenerateFinalize`；`src/core.js` 的 `buildGeneratePrompt` | `test/generate.test.mjs`、`test/core.test.mjs` |
| 插件入口 | `apply` 注册工具与 Web 路由；工具 `configure/verify/status` 驱动真实生命周期；递归调用与参数校验 | `index.js` 的 `apply`、`toolDefinition`、`parseToolArgs`；`src/runner.js` | `test/plugin.test.mjs` |
| HTTP API | `/auto-testing/api` 的同源头校验、项目保存、验证启动、状态/结果读取和 404 | `index.js` 的 `sameOrigin` 和路由分发；`src/runner.js` | `test/api.test.mjs` |
| 客户端注册与文案 | 模块工厂/注入、`main` 与 `sidebar.panellist` 注册、静态 `t()` 键在 zh/en 中齐全 | `client.js` | `test/client.test.mjs` |
| 状态持久化 | 原子写入、同引用保存、损坏备份、临时文件清理 | `src/store.js` | `test/store.test.mjs` |
| 代码流程文档 | 入口 → 工具/侧边栏/PR → 队列 → 执行器 → 报告/结果的完整链路 | `index.js`、`src/runner.js`、`src/core.js`、`src/gh.js`、`src/git.js`、`src/store.js`、`client.js` | 本文第 2 节与 `docs/ARCHITECTURE.md` |

不纳入本次单元测试：组合测试、真实 API e2e、会话快照、浏览器 e2e、性能基准；也不启动真实 DSH、真实 GitHub CLI 或网络服务。

## 2. 代码流程（入口到被测行为）

### 2.1 Host 插件入口

1. `index.js` 导出 `apply(ctx, rawConfig)`。`resolveHostConfig` 计算状态目录（`DSH_HOME/state/auto-testing/<profile>` 或配置的绝对 `stateDir`）、`ghPath` 与 `generateTimeoutMs`/`verifyTimeoutMs`。
2. `new StateStore(config.stateDir)` 加载 `state.json`；损坏文件会被复制为 `state.json.corrupt-<timestamp>.json` 并从 `emptyState()` 开始。
3. `new AutoTesting({ ctx, store, config, logger })` 创建服务；构造函数解析 `gh` 路径并创建用于中止会话提交的 `this.lifetime = new AbortController()`。
4. `apply` 通过 `ctx.effect` 注册销毁回调、通过 `ctx.tools.register(toolDefinition(service))` 注册 `auto_testing` 工具、通过 `ctx.webServer.register({ kind: 'prefix', path: '/auto-testing', ... })` 注册同源管理 API。
5. `await service.start()`：监听 `session/event`（`turn/end`）和 `agent/error`，调用 `resume()` 恢复或清理上次活动运行，`ensurePrTimer()` 启动 PR 轮询，并在启用 PR 监听时安排一次启动检查。

### 2.2 运行入队与串行队列

- 工具 `unit`/`verify` → `toolDefinition.execute`（`index.js`）解析参数并检查递归调用；`unit` 调用 `service.queueGenerate`，`verify` 调用 `service.queueVerify`。
- 参数解析中 `unit` 默认 `wait=false`（创建后台运行后立即返回，主对话可继续），`verify` 默认 `wait=true`；显式 `wait` 覆盖默认。显式等待的 `maxWaitSeconds` 默认 600。
- 侧边栏 HTTP `POST /auto-testing/api/run` 同样调用 `queueGenerate`/`queueVerify`。
- `queueGenerate`/`queueVerify` → `createRun`：确认 `hasProject()`，用 `publicProject` 快照项目设置，用 `newRunId` 生成 ID，构造 `queued` 运行记录（`mode`、`trigger`、`pr`、`focus` 等），`state.runs.unshift(run)` 后 `pruneRuns`。
- 随后 `persist()` 并通过 `pump()` 启动队列。`pump`：若 `stopped` 直接返回；若已有非终态 `activeRunId` 则等待；否则按 `createdAt` 升序（同一时间戳按写入顺序）选出最老的 `queued` 运行，设置 `activeRunId`、`status = 'running'`、`startedAt`，`persist()` 后异步调用 `execute`，并捕获异常转成 `finishRun(..., status: 'error')`。
- `execute` 按 `mode` 分派：`generate` → `startGenerate`，其余 → `verifyRun`。
- `finishRun`：终态运行不重复处理；写入 patch 与 `finishedAt`；清空 `activeRunId`；写 `runs/<id>/report.md`；保存状态；`notifyWaiters` 唤醒 `waitForRun` 的等待者；最后再次 `pump()` 启动下一个运行。
- `waitForRun`：已终态立即返回；否则登记等待者并设置超时计时器（默认 600 秒），支持 `AbortSignal` 取消等待（不取消运行本身）。
- `resume`：有活动运行且已终态则清理并 `pump`；`verify` 运行因进程丢失被标记为 `error`；`generate` 运行尝试 `resolveAgent` 重新挂接，失败则标记 `error`。

### 2.3 生成运行（`unit`）

1. `startGenerate` 检查项目目录存在且为目录，创建 `runs/<id>`，读取 Host 运行时路径。
2. `ctx.workspaceRegistry.create(project.directory)` 获取/创建工作区；`ctx.sessionController.create({ sessionId: 'auto-testing-<id>', workspaceId, agentPreset: 'standard' })` 新建会话。
3. 通过 `ctx.sessionController.resolveAgent` 解析 agent，`ctx.permissionPresets.set(..., 'danger-full-access')` 设置权限，尝试 `rename` 标题。
4. 从 `agent.session.snapshotEvents()` 记录 `startSeq`；`buildGeneratePrompt` 生成提示词并写入 `runs/<id>/prompt.md`；删除旧的 `runs/<id>/result.json`。
5. `ctx.sessionController.prompt({ requestId, sessionId, mode: 'queue', content }, this.lifetime.signal)` 提交提示词；提交失败会被包装为 `Could not submit the prompt to the unit-test conversation: ...`，并且 `lifetime.signal` 会在插件销毁时中止。随后 `watchGenerate` 挂接 2 秒轮询。
6. `session/event` 的 `turn/end`（seq 大于 `startSeq`）或 `tickGenerate` 检测到 turn 结束/agent 消失后 `scheduleGenerateFinalize`，延迟调用 `finalizeGenerate`。
7. `finalizeGenerate`：没有 `result.json` 时最多重试到 attempt 2，仍缺失则结束为 `error`；否则读取并 `validateTestResult(json, { requireCounts: true, requireUnitDoc: true })`，`resolveInside` 校验 `unitDoc` 并检查文件存在，`testFiles` 在项目内解析、越界者保留原字符串，最后 `finishRun` 写入状态、计数、文档路径、`codeFlow` 与结果文件路径。
8. 超时、agent 错误与无效结果都会结束为 `error`，无效/缺失结果会附带最后一条 assistant 文本便于诊断。

### 2.4 直接验证运行（`verify` 与 PR）

1. `verifyRun` 创建 `runs/<id>`；如果运行携带 `pr`，调用 `src/git.js` 的 `createPrWorktree`：`runGit rev-parse --show-toplevel`、`fetchPullRef`（`git fetch` PR head、可选 token 头、OpenSSL→Schannel 重试、核对 headSha）、`git worktree add --detach`；返回 worktree 内镜像项目相对路径的 `cwd`。
2. `detectTestCommand(cwd)`：优先 `package.json` 的 `scripts.test:unit`、`scripts.test`，再识别 Vitest/Jest、pytest、Go、Cargo；配置的 `testCommand` 优先于自动识别。
3. 用 `withExtraPath` 把 `<cwd>/node_modules/.bin` 和 DSH 自带 Node/Python 路径前置到子进程 PATH。
4. `runCommand` 以 `spawn(..., { shell: true, detached })` 运行命令，stdout/stderr 各保留尾部 4 MiB；超时用 `killTree` 杀进程树并标记 `timedOut`。
5. 写 `stdout.log`/`stderr.log`；`parseTestCounts(stdout + stderr)` 解析 Node TAP、Jest、Vitest、pytest、Mocha 摘要。
6. 状态判定：未超时、退出码 0、解析出的 failed 为 0、且解析到 total 为 0 时也标为 `failed`；否则 `passed`/`failed`。错误文本区分超时、零测试、非零退出。
7. `finally` 中 `removeWorktree` 清理 PR worktree；随后 `validateTestResult` 生成规范结果，写入 `runs/<id>/result.json`，再用 `finishRun` 写入 `exitCode`、`timedOut`、日志尾巴与结果路径。

### 2.5 PR 轮询与去重

- `ensurePrTimer` 在项目存在且 `prWatch.enabled` 时每 `intervalSeconds` 秒调用 `checkPrs('timer')`。
- `checkPrs` 单飞：已有 `checkInFlight` 时返回同一个 Promise；否则启动 `runPrCheck` 并在结束时清空。
- `runPrCheck`：无项目返回跳过；无 `ghPath` 记录 `lastError`；`listOpenPrs(ghPath, repo)`（`src/gh.js` 执行 `gh pr list --state open --json ...` 并用 `normalizePr` 规范化）失败时保留上次成功基线，只更新 `lastError`/`lastCheckAt`。
- 成功时调用 `stepPrTracking(state.pr, prs)`：首次成功检查只建立基线与 `seen`；之后 `seen[number] !== headSha`（新 PR、head 变更、重开）才产生 `newPrs`；当前列表之外的 PR 从 `seen` 移除，因此关闭后重开会再次触发。
- 对每个 `newPrs` 调用 `createRun({ mode: 'verify', trigger: 'pr', pr })`，合并跟踪状态后统一 `persist()`，有新运行时 `pump()` 入队（活动运行仍会被串行等待）。
- `saveProject` 在 `checkInFlight` 结束后切换项目设置；只有仓库、目录或 `state.pr.repo` 变化时才重置跟踪，仅改命令/开关保留 `seen`。

### 2.6 状态、报告与侧边栏

- `StateStore.save` 通过兄弟临时文件 + `renameSync` 原子替换，`sanitizeState` 规范化读取结果并限制历史记录条数。
- `finishRun` 生成的 `report.md` 包含状态、模式、触发器、仓库/目录、PR、会话、命令、计数、耗时、退出码、摘要/错误、代码流程、测试文件、测试文档与日志尾巴。
- `client.js` 以相对路径轮询 `GET /auto-testing/api/state` 并展示/操作上述状态；这部分没有单元测试（UI 由浏览器 e2e 覆盖，超出本次范围）。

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
| `test/generate.test.mjs` | `startGenerate creates the conversation, writes the prompt and removes a stale result` | 工作区/会话创建参数、权限、重命名、提示词落盘、删除旧结果、prompt 参数与 `AbortSignal`、watch 注册、`dispose` 中止信号并清理 watch |
| `test/generate.test.mjs` | `startGenerate wraps a prompt submission failure` | prompt 拒绝时错误被包装、不注册 watch |
| `test/pr.test.mjs` | `PR checks baseline once, queue new or changed heads, and retrigger reopened PRs` | 假 `gh`（`node pr list ...`）驱动完整 `checkPrs`：首次基线不排队、不变不排队、head 变化/新 PR 入队、PR 运行字段与标题、运行中仍去重、关闭/重开后再次触发（含 draft） |
| `test/pr.test.mjs` | `a failed PR check keeps the last successful head baseline and recovers` | gh 输出非法 JSON / 进程失败的 `lastError`；`seen` 与 `initialized` 保留；恢复后按变化触发 |
| `test/pr.test.mjs` | `saving project settings resets PR tracking only for a new repository or directory` | 仅改命令保留 `seen`/`lastCheckAt`；改目录或仓库重置 `initialized`/`seen`/`lastCheckAt` |
| `test/pr.test.mjs` | `checkPrs is single-flight and records a missing GitHub CLI` | 并发 `checkPrs` 返回同一个 Promise；无 gh 时记录 lastError 且 `checkInFlight` 复位 |
| `test/pr.test.mjs` | `checkPrs skips before a project is configured` | 未配置项目时返回 skipped 且不写 lastCheckAt |
| `test/pr.test.mjs` | `normalizePr maps GitHub CLI rows and rejects rows without a head commit` | `headRefOid`→`headSha`、默认标题/URL/author/draft、数字字符串、缺失 number/head 的拒绝 |
| `test/plugin.test.mjs` | `apply registers the auto_testing tool and the run lifecycle works through it` | `apply` 注册工具与 `/auto-testing` 路由；通过工具 `configure` → `verify` → `status` 驱动真实队列与子进程 |
| `test/plugin.test.mjs` | `the tool refuses recursive calls and rejects invalid arguments` | 自动测试会话递归调用拒绝；未知 action/参数、非法 maxWaitSeconds、configure 缺参、未知 runId；`unit` 默认后台/`verify` 默认等待；空状态 status |
| `test/api.test.mjs` | `the management API rejects requests without the same-origin signal` | 缺少自定义请求头、非回环 Host、跨源 Origin 均返回 403；同端口的 localhost 拼写被接受 |
| `test/api.test.mjs` | `the management API saves a project, starts verification and exposes its result` | 通过注册的 HTTP 路由处理器保存项目、启动验证、轮询状态、读取单个运行和 404 |
| `test/client.test.mjs` | `the client module registers both slots and every static locale key exists in zh and en` | 加载浏览器模块工厂但不渲染；校验插件注入、两个槽位注册和静态文案键完整性 |

### 3.2 既有用例（保留）

| 测试文件 | 用例 | 覆盖行为 |
|---|---|---|
| `test/core.test.mjs` | `parseRepo accepts the supported GitHub spellings` / `parseRepo rejects links that are not one GitHub repository` | 仓库链接解析与非法仓库拒绝 |
| `test/core.test.mjs` | `normalizeProject validates and normalizes sidebar settings` | 项目设置规范化、绝对路径/存在性/interval/命令字符校验 |
| `test/core.test.mjs` | `detectTestCommand prefers unit scripts and understands common projects` | package.json 脚本优先级、Vitest、pytest 与无命令 |
| `test/core.test.mjs` | `validateTestResult enforces honest result shapes` | 基本结果形状、计数一致性、通过/失败约束 |
| `test/core.test.mjs` | `parseTestCounts reads Node, Jest, Vitest, pytest and Mocha output` | 五类 runner 摘要解析与未知输出 |
| `test/core.test.mjs` | `stepPrTracking baselines, triggers head changes, and forgets closed PRs` | 基线、head 变更、关闭后遗忘与重开触发 |
| `test/core.test.mjs` | `resolveInside rejects path escape` | 文档/文件路径越界拒绝 |
| `test/core.test.mjs` | `buildGeneratePrompt includes deliverables, guardrails and runtime paths` | 提示词约束、交付物、运行时路径、覆盖率要求 |
| `test/core.test.mjs` | `findRuntimePaths finds bundled runtimes and withExtraPath prepends them` | 运行时发现与 PATH 前置（含 Windows Path 大小写） |
| `test/core.test.mjs` | `runtime files exist in the current checkout` | 检查仓库源文件存在 |
| `test/store.test.mjs` | 3 个用例 | 状态同引用保存/重载、损坏备份、原子写入无临时文件 |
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

最近一次真实运行（2026-12-15，Node.js v24.22.3，win32，退出码 0）：

```text
ℹ tests 49
ℹ suites 0
ℹ pass 49
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 1481.1179
```

即：49 个通过，0 个失败，0 个跳过（无 skipped 用例），没有 TODO/cancelled。测试文件：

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
test/client.test.mjs
```

共享测试辅助代码在 `test-support/helpers.mjs`（放在 `test/` 外，避免被 `node --test` 当作测试文件执行）。

## 5. Gaps 与风险

1. **真实 gh / GitHub / git 未覆盖**：PR 流程用 Node 执行临时 `pr` 脚本模拟 `gh pr list`，并替换 `execute` 避免真的创建 worktree，因此 `listOpenPrs` 的进程级参数/认证、`createPrWorktree` 的 fetch/headSha 校验/Schannel 重试、`removeWorktree` 与 PR worktree 中的真实测试执行都没有单元测试覆盖。
2. **生成会话的真实 DSH 交互未覆盖**：`startGenerate`/`finalizeGenerate` 使用伪 `ctx.sessionController`、`workspaceRegistry`、`permissionPresets`、`agents`；`session/event` 的 `turn/end`、`tickGenerate` 轮询、`agent/error`、超时取消、`lastAssistantText` 诊断等分支没有端到端验证。DSH 会话行为属于集成/快照测试范围。
3. **超时杀进程树与输出截断未覆盖**：`runCommand` 的超时、`killTree`（Windows `taskkill /T /F`）、4 MiB 输出截断和 15 秒硬超时没有测试；这些路径涉及真实计时和进程树清理，测试会变慢且依赖环境。
4. **客户端 UI 未覆盖**：`/auto-testing/api/*` 的同源头校验、项目保存、验证启动和结果读取现由 `test/api.test.mjs` 覆盖（请求/响应是测试内构造的对象）；`test/client.test.mjs` 只覆盖浏览器模块工厂、槽位注册和静态文案键完整性。实际轮询、渲染、按钮、目录选择器和会话打开行为仍未在已登录的浏览器中做视觉验证；这属于后续浏览器 e2e 范围。
5. **平台差异**：测试在 win32 上运行；Linux/macOS 的路径分隔、`killTree` 进程组和 gh 查找分支没有在本机验证。`findRuntimePaths`/`withExtraPath` 通过显式 `platform` 参数覆盖了两种 PATH 形式，但真实运行时目录结构可能不同。
6. **时间相关断言使用 mock.timers**：`finalizeGenerate` 的 750ms 重试只验证了调度逻辑，没有验证真实时间流逝；若未来调整重试延迟或次数，需要同步更新测试。
7. **未发现生产缺陷**：本次所有用例通过，没有保留失败用例。若后续修改 `src/runner.js` 的队列/校验/计数逻辑导致测试失败，应先判断是生产回归还是测试预期需要更新。
