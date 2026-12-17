# auto-testing

一个面向 DeepSeek Harness（DSH）的自动化测试插件。它借鉴 Superagent 的侧边栏形态：支持**本地项目**和 **GitHub 项目**，每个项目独立保存设置、运行记录、测试用例目录、测试资产和测试日志；支持一次点击生成可复用的项目装载脚本，并在源码或本地环境消失后自动重新装载；在对话里发起测试会在当前对话继续执行，侧边栏的生成按钮会新开测试对话；可选定期检查本地代码变化，GitHub 项目还可以在每个新的 PR 提交上自动运行单元测试和回归测试。可选的覆盖率门禁会解析机器可读覆盖率报告，记录结构化覆盖率并在低于项目阈值时让运行失败。集成、API E2E 和浏览器 E2E 生成会先写入计划，并由宿主独立复跑命令；性能基准会先写入固定负载和预算计划。测试用例目录由生成流程维护，侧边栏按测试流程和功能模块管理用例，并支持通过提示词生成或修改用例；项目地图持续维护代码结构、功能模块与测试的对应关系，模块留空时 AI 可先读地图再定位。

> **当前阶段：单元测试、集成测试、API E2E、浏览器 E2E、性能基准、覆盖率门禁和回归测试。** 回归测试优先使用项目已有的确定性回放命令；没有套件时由对话建立测试套件和影响面清单。集成、API E2E 和浏览器 E2E 通过侧边栏或对话手动生成/验证，生成时先生成机器可读场景计划，完成后由宿主独立复跑命令。性能基准生成时先声明固定合成负载、采样和预算，命令必须在超预算时失败并由宿主复跑。PR 监听会运行已启用的单元测试与回归回放；回归按影响面选择用例，无法安全选择时回退全量。PR 监听和本地代码变化检查暂不触发集成、API E2E、浏览器 E2E 或基准测试。组合测试和会话快照尚未实现。

> 覆盖率是独立的结构化结果与门禁层：每个项目可配置覆盖率命令、报告路径、行覆盖率阈值（可按文件）和只记录模式。verify 与生成运行都由宿主解析 Istanbul `coverage-final.json`/`coverage-summary.json`、coverage.py `coverage.json` 或 LCOV 报告，把指标、未覆盖位置和门禁结果写入运行记录、`result.json`、`report.md` 与侧边栏。插件不安装覆盖率依赖；启用覆盖率但报告缺失、无法解析或不是本次运行生成时，运行会失败并给出可操作的错误。覆盖率门禁仅适用于单元测试；集成、API E2E、浏览器 E2E 和基准运行由计划、证据和宿主复跑校验。

## 它做什么

- **多项目侧边栏**：本地项目和 GitHub 项目都可以登记，GitHub 仓库可选。每个项目独立保存目录、单元/集成/API E2E/浏览器 E2E/基准测试命令及其配置、回归命令、PR 开关、本地代码检查开关/间隔、运行记录、测试资产和测试日志。面板按 **概览 / 套件 / 时机 / 历史 / 资产 / 设置** 分区；单元测试、集成测试、API E2E、浏览器 E2E、性能基准和回归测试都可直接生成或运行，定时触发以禁用占位保留。
- **一次装载、自动复用**：在「资产」页先选择项目，再点击 **装载项目**。首次会生成并保存一个可重复执行的环境装配脚本（默认 PowerShell；POSIX 为 bash），由它安装运行时和依赖、初始化/迁移、启动并验证本地登录。脚本和登录字段作为项目资产保存在状态目录中；源码目录或本地环境被删除、重新下载后，插件会自动复用该脚本。需要本地账号密码时，侧边栏会提示输入；凭据只传给当次运行，不写入状态、日志或命令。详细说明见“项目装载（Bootstrap）”。
- **对话中登记本地项目并生成测试**：在对话里要求助手测试当前项目，或给刚完成的本地功能补测试时，助手调用 `auto_testing` 的 `unit`、`integration`、`api_e2e`、`browser_e2e` 或 `benchmark` 动作。插件会按当前对话工作目录或显式目录自动登记本地项目、选中它，并把测试任务排队到**当前对话的下一轮**继续执行，不新开对话窗口。侧边栏的生成按钮仍会新建测试对话。
- **本地代码变化检查（可选）**：每个项目可以设置 1–1440 分钟的检查间隔；首次启用只建立快照基线，之后发现本地源码新增、修改或删除时，新开一个测试对话并在提示词中附上变更摘要，由测试助手判断是否需要补充测试。GitHub 仓库的 PR 变化继续由 PR 监听处理。
- **测试用例资产**：每个项目维护 `docs/testing/test-cases.json`（version 1）作为用例目录。每个用例记录测试流程、功能模块、标题、功能说明、代码位置（文件 + 稳定测试名 + 行号）、前置条件/步骤、期望输出、标签和来源。侧边栏“资产”页把“测试文件”改为“测试用例”，默认按 **测试流程 → 功能模块** 分组，也可切换为 **功能模块 → 测试流程**；用例行显示功能说明，展开后显示代码位置和用例逻辑/期望输出。
- **手工测试自动发现**：目录不存在或缺少条目时，Host 会静态发现 Node/Vitest/Jest/Mocha、pytest、Go 和 Rust 的测试声明，把用例与其文件/行号关联起来，并用 `说明待补全` 标记缺少说明的条目。代码位置会从实际测试文件重新匹配；文件不存在或无法匹配声明时在详情中标出。
- **AI 生成/修改测试用例**：资产页提供提示词入口，可通过提示词自动定位功能模块并生成/补充用例，也可选中已有用例后“AI 修改所选用例”。任务复用现有的测试生成队列，新开测试对话，并更新测试代码、测试文档和用例目录；Host 会校验用例目录、禁止删除未授权用例、保持跨套件用例，并独立复跑对应套件。
- **项目地图（文档树）**：每个项目维护 `docs/testing/project-map.json`，记录代码区域、功能模块、入口、关联文档和测试流程。资产页“测试用例”分类提供“读取项目建地图”和可选提示词；装载成功后会自动触发建图，源码或本地环境重新下载后若内容未变则复用缓存地图。地图建好后，AI 用例的模块候选、模块筛选会同步地图中的全部模块（包括暂时没有用例的模块），并显示未纳入用例库的模块、未收录的用例模块和未覆盖的代码区域。地图读取源码和原文档，不修改生产代码；Host 校验路径存在性、模块 ID/名称稳定性和源码未变化，失败时恢复上一版地图。
- **测试资产与日志**：侧边栏按项目显示测试文档、测试计划、运行报告和覆盖率数据，并支持打开查看；运行记录按项目展示命令、错误、完整测试输出和完整错误日志。
- **结构化覆盖率门禁**：可选测量行覆盖率、statements、branches 和 functions，设置总阈值或按文件阈值；运行记录保存结构化覆盖率、低覆盖文件列表和精确的未覆盖 `file:line:column` 位置，侧边栏可查看，门禁失败时运行标记为 `failed`。
- **直接验证**：`verify` 动作或侧边栏按钮直接在当前本地工作树运行已配置/自动识别的测试命令，不新建对话；`type` 选择 unit、integration、api_e2e、browser_e2e 或 benchmark。
- **集成测试**：生成运行先写 `integration-plan.json`，声明真实入口、替换的外部边界、共享 harness 和每个场景的 oracle/证据；随后写测试、`docs/testing/integration-tests.md` 和结果。宿主会校验计划、场景覆盖和生产源码是否被改动，并独立复跑集成命令。
- **API E2E**：面向项目公开 API 或服务入口。生成先写 `api_e2e` 场景计划，声明入口、外部依赖、场景 oracle/证据和命令；宿主校验场景覆盖、生产源码保护和独立复跑。配置 `apiE2eRequiredEnv` 后，宿主会在启动生成或验证前检查这些环境变量名是否存在，不会读取或保存其值；命令退出成功但所有测试都被跳过也会判为失败，避免“无密钥却绿色”的假通过。
- **浏览器 E2E**：驱动真实浏览器和真实应用入口，计划要求 `entry.kind: "browser"`，并记录场景、用户可见 oracle 与独立证据。生成提示要求使用项目现有浏览器框架、确定性外部边界、稳定定位器和状态等待，避免固定 sleep 与 `networkidle`。
- **性能基准**：生成先写 `benchmark` 计划，声明固定合成负载、预热/采样和每个指标的预算与比较方式。结果记录指标值、样本数和环境信息；宿主校验计划/指标覆盖与预算，并独立复跑基准命令。超预算必须由项目命令以非零退出状态体现。
- **回归测试**：优先自动识别项目已有的 `test:regression` / `test:snapshot` 命令及录制、刷新脚本和 fixture 目录；回放只读并 fail-closed 地检查意外写入。PR 可按影响面清单选择受影响用例，缺少验证、清单、选择命令或出现未映射变更时回退全量。没有套件时通过 `regression` 的 `generate` 模式在对话中建立测试套件和影响面清单。
- **GitHub PR 提交触发**：GitHub 项目开启监听后，插件轮询打开的 PR。每个新的 head commit 都会进入队列，在从 PR 拉取的独立 git worktree 中运行单元测试和已启用的回归回放，记录日志和报告。
- **运行记录**：侧边栏展示每个项目的运行状态、测试计数、对话入口、资产和文档路径；每次运行在状态目录写入可追溯的报告。

## 快速开始

前置条件：

- DSH `0.3.0-rc.2`（插件声明 `engines.dsh` 为 `^0.3.0-rc.2`）；
- Node.js 22.19+ 或 24+；
- Git（仅 GitHub PR 检查需要）；
- GitHub CLI（`gh`）已安装并登录（仅 GitHub PR 检查需要）；
- 本地目录是目标项目的根目录；不要求它是 git 仓库。GitHub 项目则应处于要开发的分支上。

1. 在 DSH 的 **插件 → 添加插件** 中选择本仓库目录，或在 DSH 中使用本地目录安装 bundle。安装后左侧栏出现 **Auto testing** 图标。
2. 打开面板，在 **项目** 选择器旁选择 **新建项目…**，然后填写：
   - **本地目录**：绝对路径；
   - **GitHub 仓库（可选）**：例如 `https://github.com/py007-cell/auto-testing`；纯本地项目留空；
   - **单元测试命令**：可留空，按项目自动识别；
   - **集成测试命令**：可留空，尝试识别 `test:integration` 脚本或 pytest/vitest 的 `tests/integration` 目录；
   - **API E2E 命令**：可留空，尝试识别 `test:api-e2e`、`test:e2e:api`、`api:e2e` 等脚本；有明确浏览器脚本时的 `test:e2e` 也会作为 API E2E；没有浏览器执行器时 `test:e2e` 作为回退；
   - **必需的 API 环境变量**：可选，逗号或换行分隔的变量名；每次 API E2E 生成/验证前，宿主只检查它们是否存在，不读取或保存值；
   - **浏览器 E2E 命令**：可留空，尝试识别 `test:web`、`test:browser` 等脚本及 Playwright/Cypress 配置；
   - **性能基准命令**：可留空，尝试识别 `test:bench`、`benchmark`、`bench`、`test:perf` 等脚本；有 vitest 和 `benchmarks` 目录时也可识别 `vitest bench`；
   - **每个新 PR 提交都运行测试**：仅 GitHub 项目可用，本地项目会自动关闭。
   - **定期检查本地代码变化**：可选，默认关闭；开启后可填写 1–1440 分钟的检查间隔（默认 5 分钟）。首次开启或修改目录时只建立基线。
   - **测量覆盖率**：可选；填写覆盖率命令、报告路径（可留空自动查找）、行覆盖率阈值（0 只管记录不门禁）和是否按文件应用阈值。
   - **回归测试**：在「设置 · 回归测试」中维护回放命令、录制/刷新命令、`{tests}` 选测命令模板、fixture 目录、影响面清单路径和 PR 开关；新建项目时若存在显式的 `test:regression` 或 `test:snapshot` 脚本，会先自动识别并填入。
3. 点击 **保存设置**。如果开启了 PR 监听，保存时会把当前已经打开的 PR 记录为基线，这些 PR 不会立即运行；之后新开的 PR 或新的提交会运行。开启本地代码检查时，保存会建立当前源码基线，不立即触发对话。
4. 在面板点击对应的生成或运行按钮会新开对应的测试对话（或直接运行）；在对话里要求助手调用 `auto_testing` 时，任务会在当前对话继续执行，不新开窗口。真实项目可以直接在对话里说：“这是一个本地项目，帮我测试刚完成的功能”；插件会自动登记该目录并选中项目。

首次使用某个项目时，在 **资产** 页选择该项目，然后点击 **装载项目**。此后安装、启动和重新下载后的复用会自动进行；若装载脚本声明了本地登录字段，侧边栏会在执行前提示输入账号密码。

## 在对话里使用

`auto_testing` 工具的动作：

| 动作 | 用途 | 主要参数 |
|---|---|---|
| `unit` | 在当前对话的下一轮继续执行，不新建对话会话；侧边栏生成仍新开对话 | `focus` 可选；`directory` 可指向本地项目并自动登记；`wait` 被忽略 |
| `integration` | 生成集成测试并按计划验证真实入口、边界和场景；在当前对话的下一轮继续执行 | `focus` 可选；`directory` 可指向本地项目并自动登记；`wait` 被忽略 |
| `api_e2e` | 生成 API E2E，写场景计划、suite 文档和结果；宿主校验场景覆盖、生产源码保护并独立复跑 | `focus`；`directory`；`wait` 被忽略 |
| `browser_e2e` | 生成真实浏览器 E2E，写 browser 场景计划、suite 文档和结果；宿主追踪浏览器入口并独立复跑 | `focus`；`directory`；`wait` 被忽略 |
| `benchmark` | 生成性能基准，写固定负载、采样和预算计划；宿主校验指标/预算并独立复跑 | `focus`；`directory`；`wait` 被忽略 |
| `bootstrap` | 首次生成项目装载脚本，或执行已保存的装载脚本；生成会新开装载对话，完成后宿主自动执行脚本；脚本保存为项目资产 | `mode`：`generate`（默认）或 `verify`；`directory`/`projectId`；`focus`；`verify` 时可用 `credentialFile` 指向临时凭据 JSON；`wait`（生成忽略；verify 默认不等待，传 `true` 才等待） |
| `test_cases` | 自动定位功能模块并生成/补充用例，或修改选中的用例；更新测试、文档和 `docs/testing/test-cases.json`，宿主校验用例保留规则并复跑对应套件 | `suite`（必填）；`focus`（提示词，必填）；生成用可选 `module`，留空时由模型定位并由宿主校验回填；修改用 `caseIds`（最多 30 个）；`wait` 被忽略 |
| `project_map` | 读取源码和原文档，建立/更新项目地图；地图保存为 `docs/testing/project-map.json`，宿主校验路径、模块 ID/名称和源码稳定性，并同步侧边栏的模块候选 | `focus`（可选补充说明）；`projectId`/`directory`；新开项目地图对话，不修改生产代码；`wait` 被忽略 |
| `verify` | 在当前本地工作树直接运行现有测试命令；`type` 默认 `unit` | `type: "unit" \| "integration" \| "api_e2e" \| "browser_e2e" \| "benchmark"`；`directory` 可选；`wait`，`maxWaitSeconds` |
| `regression` | 生成/回放/录制/刷新回归测试；`generate` 排队到当前对话，`verify` 运行只读回放，`record`/`refresh` 需要显式确认 | `mode`：`generate`/`verify`/`record`/`refresh`，省略时已有回放命令则 `verify`，否则 `generate`；`confirm`；`focus` |
| `status` | 查询运行；省略 `runId` 时列出项目和最近运行 | `runId` |
| `configure` | 创建或更新项目设置（与侧边栏共用） | `directory` 或 `projectId`，可选 `repo`、`testCommand`、`integrationCommand`、`apiE2eCommand`、`apiE2eRequiredEnv`、`browserE2eCommand`、`benchmarkCommand`、`coverage`、`regression`、`prWatch`、`codeWatch`、`codeIntervalMinutes` |
| `check_prs` | 立即检查一次 GitHub 项目的 PR | 可选 `projectId`/`directory` |

示例：

> 给刚新增的配置校验功能写单元测试并运行，顺便梳理相关代码流程。

助手会调用：

```json
{ "action": "unit", "focus": "新增的配置校验功能" }
```

要求补充集成测试：

```json
{ "action": "integration", "focus": "订单创建从 HTTP 入口到数据库的协作" }
```

要求 API E2E、浏览器 E2E 或性能基准：

```json
{ "action": "api_e2e", "focus": "创建订单与查询订单的真实 HTTP 流程" }
{ "action": "browser_e2e", "focus": "登录后在浏览器中创建订单的完整流程" }
{ "action": "benchmark", "focus": "启动后首个请求的延迟预算" }
```

为某个模块补充测试用例，或修改选中的用例：

```json
{ "action": "test_cases", "suite": "unit", "module": "配置校验", "focus": "补充边界和错误分支用例" }
{ "action": "test_cases", "suite": "unit", "caseIds": ["unit-config-threshold"], "focus": "把断言改为验证错误消息" }
```

直接运行并选择套件：

```json
{ "action": "verify", "type": "api_e2e" }
```

直接运行已有集成命令：

```json
{ "action": "verify", "type": "integration" }
```

如果目标是一个尚未登记在侧边栏的本地项目，可以显式带上项目目录：

```json
{ "action": "unit", "focus": "刚完成的本地功能", "directory": "D:\\work\\local-agent" }
```

省略 `directory` 时，插件会优先寻找包含当前对话工作目录的项目，或把看起来像项目的工作目录自动登记为本地项目；如果当前工作目录没有被任何项目包含，只有当侧边栏选中的项目位于该工作目录内时才会回退到它，否则要求显式提供目录或 `projectId`，避免静默测试错项目。`repo` 可以省略。

`unit`、`integration`、`api_e2e`、`browser_e2e`、`benchmark` 或 `test_cases` 从对话触发时不会新建对话：工具立即返回运行 ID 和 `running`/`queued` 状态，并把测试任务作为一条插件来源的消息排队到**当前对话的下一轮**；当前回复结束后，同一个助手继续在该对话中写测试、运行测试和写文档。`wait` 参数对这些生成动作都会被忽略；`sessionId` 是当前对话。侧边栏生成按钮仍创建独立对话，本地代码变化触发也会新开对话；PR 运行继续在独立 worktree 中直接验证，不新建对话。

`verify` 默认等待命令完成，可传 `wait:false` 在排队后返回；`maxWaitSeconds` 默认 600 秒，等待超时后运行仍会继续。`unit` 的结果最终会包含项目、测试文件、测试命令、通过/失败/总数、测试文档路径；本地代码变化对话若判断无需测试，会以 `skipped` 结束并给出原因。`integration` 生成运行的结果包含计划路径、方案覆盖、场景列表、独立复跑结果和证据，只有宿主复跑通过且结果如实报告通过时才会标记为 `passed`。

## 项目装载（Bootstrap）

项目装载用于把一个还没准备好的源码目录变成可开发、可启动、可验证的项目。第一次点击“装载项目”后，插件不再需要重复生成环境准备步骤；保存下来的脚本会在源码或本地环境缺失时自动复用。

### 首次装载

1. 在侧边栏 **资产** 页先选择项目，再点击 **装载项目**。资产页的项目选择器会过滤下面的所有资产；没有选中项目时不会显示任何资产。
2. 插件排队一次 `bootstrap` 生成运行，并新开一个标准 DSH 对话。装载助手会阅读项目文档、安装脚本、包管理器和登录配置，写出一个可重复执行的环境装配脚本，并在对话结果中声明脚本路径、目标平台、shell、登录字段和说明。
3. Host 校验并保存脚本。脚本必须位于项目内（推荐 `scripts/auto-testing/bootstrap.ps1`；POSIX 为 `.sh`），不能位于依赖/构建目录。Host 把脚本内容复制到状态目录 `bootstrap/<project-id>/<script-name>`，并把路径、平台、shell、哈希、大小、登录字段和最近运行状态写入项目的 `bootstrap` 字段。
4. 脚本作为 **装载脚本** 资产显示在资产页，可从资产页或装载卡片查看。即使源码目录被删除，状态目录中的脚本仍保留。
5. 如果没有登录要求，Host 在生成完成后自动执行脚本；如果需要本地登录（例如 CoPaw 的本地 Web 账号），项目进入 `awaiting_login`，资产页会显示账号/密码表单。输入后 Host 才开始执行脚本。
6. 点击重新生成脚本时，装载助手应在项目已记录的脚本路径上原地替换；Host 只对该已记录路径豁免生产源码保护，仍会拒绝其他既有生产源码的文件改动。

### 脚本契约

- 脚本运行在当前平台：Windows 使用兼容 Windows PowerShell 5.1 的 `.ps1`，由 `powershell.exe -NoProfile -ExecutionPolicy Bypass -File <script> -ProjectRoot <project>` 调用；POSIX 使用 `.sh`，由 `bash`/`sh` 加 `--project-root <project>` 调用。
- 脚本必须从参数或脚本位置推导项目根，不能硬编码原目录；从其他位置复制脚本并重新下载源码后也要能运行。
- 脚本应幂等：检测/安装运行时与工具、按锁文件安装依赖、创建或迁移环境、执行项目初始化和迁移、启动服务并检查就绪。项目不需要常驻服务时，也应完成文档化的构建或启动检查。
- 脚本不得永久修改用户的 PATH、shell profile、注册表或其他每用户配置使其指向项目内路径；如果项目官方安装器会这样修改，脚本必须在成功退出前记录并恢复原值，避免删除源码后留下失效的全局路径。
- Windows PowerShell 5.1 的 `Expand-Archive` 对 MAX_PATH 敏感；解压 Node.js/Python 等大型依赖压缩包时应使用短的临时目录（例如 `%TEMP%` 下的短名），不要使用带长 GUID 的深层 staging 路径，并在解压后清理临时目录。
- Windows PowerShell 5.1 会把没有 BOM 的 UTF-8 项目脚本按 ANSI 解析；含非 ASCII 注释的官方 `install.ps1` 直接执行可能报语法错误。装载脚本应按 UTF-8 读取并执行带 UTF-8 BOM 的临时副本（或使用子进程 `powershell.exe -File`），并保留退出码和清理流程。
- 如果 DSH 沙箱把工作区内可执行文件标为低完整性，Node/Vite/esbuild 可能无法在用户 TEMP 中创建或删除临时文件（例如 `[vite:define] remove ... Access is denied`）。此时应把 `TEMP`/`TMP`/`TMPDIR` 指向项目内短的临时目录运行构建，结束后清理并恢复原值。
- 所有成功步骤完成后，脚本必须重写项目根下的 `.auto-testing/bootstrap-ready.json`。Host 会在执行前删除旧标记，并在执行后用退出码 0 且该标记存在作为成功条件；这样旧的“已就绪”状态不会被误用。
- 脚本应把进度写到 stdout/stderr；失败时必须非零退出。日志和结果中不能出现明文凭据。
- Host 会拒绝装载任务对既有生产源码文件的修改，也会在执行脚本后再次比较生产源码快照；依赖、构建和 `.auto-testing` 等生成目录不计入源码守卫。

### 登录与凭据

脚本结果中的 `login.fields` 声明需要的字段，每个字段有 `id`、标签、是否 secret 和宿主环境变量名（默认以 `AUTO_TESTING_BOOTSTRAP_` 开头）。脚本优先读取该环境变量；人工直接运行时再提示隐藏输入（PowerShell `Read-Host -AsSecureString`，POSIX `read -s`）。Host 只在当前运行期间把值放进子进程环境，不使用命令行参数，不写入 `state.json`、运行记录、报告、日志或 `result.json`，并会在保存 stdout/stderr 前按声明脱敏 secret 字段。凭据映射在运行结束时删除，失败重试时需要重新输入。

侧边栏表单是交互用户的默认入口。自动化调用 `bootstrap` 的 `verify` 模式时，可以用 `credentialFile` 指向一个临时 JSON 对象（字段 id 为 key）；Host 只在运行开始时读取，兼容 Windows PowerShell 常见的 UTF-8 BOM，文件路径和内容都不会持久化。推荐在验证成功后立即删除临时文件。不要通过对话参数传递密码。

### 自动复用

- 首次成功执行后，`bootstrap.auto=true`。Host 每 5 秒检查一次各项目的源码目录和就绪标记。
- 源码目录被删除时状态变为 `source_missing`；目录恢复且就绪标记缺失时，脚本会被识别为需要重新装载。没有登录要求时会排队一个 `trigger=auto` 的验证运行；有登录要求时会再次进入 `awaiting_login`，由侧边栏提示凭据。
- 装载失败会把项目标记为失败并暂停自动重试（`autoBlocked=true`），避免对同一损坏环境反复启动重装。用户可在侧边栏重试或重新生成脚本；成功执行会清除暂停状态。首次生成脚本仍然只能由用户点击“装载项目”触发，插件不会在没有任何脚本的情况下自行生成。
- 脚本、源码目录、标记和运行日志都按项目隔离；切换项目不会看到其他项目的装载资产。

### 工具调用示例

首次生成装载脚本：

```json
{ "action": "bootstrap", "directory": "C:\\work\\CoPaw", "focus": "启用本地 Web 认证，并验证账号密码登录" }
```

执行已保存的脚本（凭据文件只在启动时读取）：

```json
{ "action": "bootstrap", "mode": "verify", "projectId": "project-...", "credentialFile": "C:\\temp\\local-loader-credentials.json" }
```

临时凭据文件示例（不要提交或长期保存）：

```json
{ "username": "local-test-user", "password": "<one-time local test password>" }
```

`bootstrap` 生成始终立即返回；`verify` 默认不等待，传 `wait: true` 可在 `maxWaitSeconds` 内等待结果。装载脚本执行超时上限为 60 分钟，日志和结果会出现在历史中。宿主在装载脚本进程退出并短暂排空输出管道后按退出码结算，即使脚本启动的常驻服务仍继承着 stdout/stderr 管道也不等待其结束；服务日志和 PID 记录仍由脚本写入 `.auto-testing/bootstrap-ready.json`。

## 示例：Python agent 的单元测试与覆盖率

仓库内的 [examples/python-agent/README.md](examples/python-agent/README.md) 是一个本地确定性 Python agent 示例。它的测试和测试文档由本插件的 `unit` 动作生成，并随新增的运行事件回调功能同步补充；当前结果为 **164 项 pytest 测试全部通过、总覆盖率 99%**（pytest-cov，含分支覆盖），详情见 [examples/python-agent/docs/testing/unit-tests.md](examples/python-agent/docs/testing/unit-tests.md)。

示例有自己的 `.venv`，测试命令为：

```powershell
.\.venv\Scripts\python.exe -m pytest --cov=src --cov-report=term-missing
```

在侧边栏配置时，本地目录指向 `examples/python-agent`，测试命令填上面的命令，GitHub 仓库留空即可。从对话里调用 `unit` 会在当前对话继续执行；从侧边栏点击生成会新开测试对话。生成期间侧边栏显示运行进度，本地代码变化检查可作为可选的后续触发方式。

## 生成的测试对话

从侧边栏生成或由本地代码变化触发时，插件创建标题形如 `auto-testing · <项目名> · <短运行 ID>` 的新对话（使用 DSH 的 `standard` preset）；集成测试生成标题带有 `integration`，其他套件分别带有 `api e2e`、`browser e2e`、`benchmark` 或 `regression`；从对话触发的生成动作不新建对话，而是在当前对话的下一轮继续执行。PR 运行使用 `auto-testing · PR #<编号> · <项目名或仓库>`。本地项目没有 GitHub 仓库时，提示词会明确说明不要执行任何 GitHub、fetch、push 或 PR 操作。

- 阅读 README、需求/设计文档、manifest、现有测试和实现代码；
- 针对指定功能补充确定性的单元测试，覆盖关键代码路径、错误和边界；
- 实际运行测试，报告真实的命令与计数；
- 如果 `focus` 要求覆盖率，或项目已有覆盖率命令，则运行覆盖率并将百分比、命令和主要未覆盖区域写入测试文档和结果总结；
- 写入/更新 `docs/testing/unit-tests.md`，包含测试范围、代码流程、用例表和最新结果；
- 最后写入 `result.json`，供插件校验和展示。

本地代码变化触发的新对话会在提示词中收到变更文件列表和有界的 diff 摘要，并在写测试前先判断这些变化是否新增/修改/删除了需要测试的功能；如果不需要，就不修改测试或测试文档，只写 `status:"skipped"` 的结果和原因。判断由该对话中的测试助手完成，插件不做额外的模型预筛选。

约束包括：只能修改测试、测试辅助和测试文档，不能为了通过测试而改生产代码；发现生产 bug 时保留失败测试并报告；不能 commit、push 或创建 PR；不得引入组合、API e2e、会话快照、浏览器 e2e 或性能测试。项目已有文档语言时沿用该语言，否则使用中文。

**集成测试生成**使用同一套对话流程，但先生成并保存一个机器可读的集成计划（推荐 `tests/integration/plan.json`）：声明真实入口、替换的外部边界、共享 harness 和每个场景的 oracle/证据。随后写入集成测试、`docs/testing/integration-tests.md` 和结果。宿主会在开始时记录生产源码哈希，结束时检查已有生产源码未被修改或删除；随后校验计划结构、场景覆盖和路径，并独立复跑集成命令。只有宿主复跑通过且结果报告通过时，运行才标记为 `passed`。集成运行不套用单元测试的覆盖率门禁。

**API E2E 生成**沿用计划/场景/证据协议（`tests/api-e2e/plan.json`、`suiteDoc` 和 `scenarios`），但在计划中声明 API 入口和可替换的外部提供方，提示词参考 DSH 的 real-API e2e 流程：使用真实协议，禁止把被测 API 换成 mock，凭据只来自环境或项目已有测试配置，不在仓库、日志或结果中写入密钥。`apiE2eRequiredEnv` 会在运行前做预检；没有配置预检时，命令退出成功但所有测试被跳过（或运行器报告零个已执行测试）仍判为失败，避免无凭据伪绿色。

**浏览器 E2E 生成**写入 `tests/browser-e2e/plan.json`、`docs/testing/browser-e2e-tests.md` 和结果。提示词参考 DSH 的 keyless browser-e2e 车道：保持真实浏览器、真实应用组成和真实客户端/服务端传输，只替换昂贵或不稳定的外部边界；要求场景 oracle、用户可见或独立宿主侧证据、稳定定位器、确定性视图/语言/时区、状态等待和失败证据，禁止用 `networkidle` 或零散 sleep 作为同步手段。没有可用浏览器或 runner 时报告阻塞，不把浏览器场景降级成 HTTP-only/jsdom 测试。

**性能基准生成**写入 `tests/benchmark/plan.json`、`docs/testing/benchmark-tests.md` 和结果。计划必须给出固定合成负载、预热/采样和每个指标的预算/比较方式；结果记录真实指标值、样本数和环境信息。宿主校验计划的指标覆盖和预算，并独立复跑基准命令。项目命令必须在超出预算时以非零退出码失败；宿主复跑失败的基准不能因为生成结果声称通过而变为通过。基准运行不套用单元覆盖率门禁。

**权限说明**：为了让新对话在无人值守时能写文件、运行测试，侧边栏生成和本地代码变化创建的新对话被设为 `danger-full-access`。从对话触发的测试在当前对话中执行，沿用该对话已有的权限和工作区规则，插件不会自动提升权限；写项目文件或运行测试命令（例如需要子进程的 `node --test`）可能触发当前会话的沙箱升级/工具审批，测试助手会在原对话中请求批准。新对话仍然受上述行为约束，但拥有与当前用户相同的本机权限。不要将插件指向不受信任的仓库。

## 直接验证与 PR 验证

`verify` 和 PR 检查都在实际终端进程中运行测试命令：

- 配置了 `testCommand` 时使用它；
- 否则尝试识别：
  - `package.json` 的 `scripts.test:unit`，其次 `scripts.test`（直接执行脚本内容，不要求 npm/pnpm 在 PATH 上）；
  - Vitest / Jest 配置或依赖；
  - pytest 配置（`pytest.ini`、`tox.ini`、`setup.cfg`、`pyproject.toml`）；
  - `go.mod`、`Cargo.toml`。
- DSH 自带的 Node/Python 运行时会加入子进程 PATH，因此即使 `node` 不在系统 PATH 上，`node --test` 也能运行；
- stdout/stderr 分别写入运行目录，命令退出码、测试计数（可识别 Node TAP、Jest、Vitest、pytest、Mocha 摘要）和超时状态会被记录。

当 `verify` 指定套件时，分别使用对应配置，未配置时尝试识别：

- `integration`：`integrationCommand`，`test:integration`/`integration`/`test:int` 脚本，以及 pytest/vitest 的 `tests/integration` 目录；
- `api_e2e`：`apiE2eCommand`，`test:api-e2e`/`test:e2e:api`/`api:e2e`/`api-e2e`/`test:api`，以及无浏览器执行器或存在明确浏览器脚本时的 `test:e2e`；
- `browser_e2e`：`browserE2eCommand`，`test:web`/`test:browser`/`test:e2e:browser`/`browser:e2e`，或 Playwright/Cypress 配置与依赖；
- `benchmark`：`benchmarkCommand`，`test:bench`/`test:benchmark`/`benchmark`/`bench`/`test:perf`/`perf`，或 vitest `benchmarks` 目录。

除单元测试外的套件不套用覆盖率门禁。API E2E/浏览器 E2E/基准运行会拒绝“命令退出 0 但所有测试被跳过”的情况；性能基准不要求测试计数，但必须由命令体现预算是否通过。

PR 检查的具体行为：

- 仅对配置了 GitHub 仓库且开启监听的**每个项目**执行；
- 通过 `gh pr list` 读取打开的 PR（包括草稿），草稿也会被测试；
- 第一次成功检查只建立基线；之后按 `(PR number, headSha)` 去重，只有在 PR 新开、重新打开、关闭后重开或 headSha 变化时才会排队；
- 拉取 `refs/pull/<number>/head` 到 `refs/auto-testing/pr/<number>`，核对 headSha 后创建分离式 worktree，测试在 worktree 中运行；
- 每个新的 PR head 会运行单元测试；项目启用回归且 `runOnPr` 为真时，还会排队一个回归回放运行。回归只有在项目已通过全量验证、清单与选测命令可用且 PR 文件均可映射时才选择子集；否则回退全量。录制和刷新永远不会由 PR 触发；集成、API E2E、浏览器 E2E 和性能基准目前不随 PR 自动运行；
- 测试结束后移除该 worktree（失败时报告会注明是否成功移除），日志和结果留在状态目录；
- 所有运行串行执行：同一本地目录不会被多个自动测试同时改动。

**依赖限制**：PR worktree 是干净 checkout，不包含本地 `node_modules` 或其他未跟踪依赖。需要安装依赖的项目请把安装步骤放进测试命令，例如 `npm ci && npm test`，或先确保测试所需的依赖已随仓库提供。

## API E2E、浏览器 E2E 与性能基准

这三个套件与 unit/integration/regression 并列，通常从侧边栏或 `auto_testing` 的对应动作手动生成/验证；PR 监听、本地代码变化检查暂不自动触发它们。每个套件都有自己的命令、计划、文档和结果校验，生成运行不套用单元测试覆盖率门禁。

| 套件 | 项目设置 | 生成产物（推荐路径） | 宿主校验 |
|---|---|---|---|
| `api_e2e` | `apiE2eCommand`、`apiE2eRequiredEnv` | `tests/api-e2e/plan.json`、`docs/testing/api-e2e-tests.md` | API 场景计划、场景覆盖/证据、生产源码保护、必需环境变量预检、独立复跑、拒绝全部跳过 |
| `browser_e2e` | `browserE2eCommand` | `tests/browser-e2e/plan.json`、`docs/testing/browser-e2e-tests.md` | 必须声明 `entry.kind: "browser"`；场景覆盖/证据、生产源码保护、独立复跑、拒绝全部跳过 |
| `benchmark` | `benchmarkCommand` | `tests/benchmark/plan.json`、`docs/testing/benchmark-tests.md` | 固定负载/采样/指标定义、预算比较、计划覆盖、生产源码保护、独立复跑 |

- 生成结果必须写 `result.json`：API/浏览器 E2E 使用 `suiteDoc`、`plan`、`scenarios` 和命令；性能基准使用 `suiteDoc`、`plan`、`benchmark.metrics` 和命令。
- 计划的 `version` 必须为 1，`suite` 必须与套件一致；plan 会被校验后复制到运行目录，作为资产可查看。
- 生成开始前保存生产源码哈希，结束时检查已有生产源码未被修改或删除；只允许测试、测试辅助、测试配置和文档变化。
- API E2E 的 `apiE2eRequiredEnv` 只保存环境变量名，不保存也不输出值；缺少变量时生成/验证在启动命令前失败。
- API E2E 命令退出成功但测试全部跳过（或解析到没有任何已执行测试）会判定失败；这对应 DSH real-API e2e 的“缺少密钥不能产生假绿色”原则。没有配置预检时，项目仍可通过自跳过支持无密钥 CI，但 auto-testing 不会把全跳过记为通过。
- 浏览器套件提示词要求复用项目现有 Playwright/Cypress 等配置、真实浏览器和真实应用入口，仅替换外部不确定边界；不要求插件内置浏览器，也不支持把浏览器场景降级为 HTTP-only 测试。浏览器快照的 record/refresh 目前由项目自己的命令负责，本插件没有单独的浏览器录制模式。
- 基准计划必须声明固定合成输入、预热/采样、指标、单位、预算和比较方式；结果记录真实指标、样本数和环境信息。宿主校验计划/指标/预算并独立复跑命令。宿主不解析任意第三方的基准输出格式；项目命令必须自己在预算失败时非零退出，否则无法证明预算被强制执行。
- 三个套件的结果、计划和文档都会出现在侧边栏的历史/资产中；API E2E/浏览器 E2E 运行失败时保留命令输出和宿主复跑日志，基准运行还在详情中显示指标和预算判定。

## 测试用例管理

测试用例是项目的长期资产，不依赖最近 60 条运行记录存活。

- **仓库目录**：`docs/testing/test-cases.json`，顶层 `version: 1` 和 `cases` 数组。每个条目包含 `id`、`suite`、`module`、`title`、`description`、`file`、`testName`、`expected`，以及可选的 `line`、`preconditions`、`steps`、`tags`、`source`、`notes`。`description` 说明功能，`expected` 说明可观察的期望输出；`id` 稳定且唯一，`file` 必须是项目相对路径。
- **侧边栏**：资产页首个分类是“测试用例”，默认按测试流程（单元、集成、API E2E、浏览器 E2E、性能基准、回归）分组，组内再按功能模块分组；顶部可切换为“按功能模块”分组。支持搜索、测试流程筛选和刷新。用例行显示功能说明，展开详情显示代码位置（`file:line`）、测试名、模块、来源、前置条件、步骤、期望输出、标签和备注。
- **目录校验与发现**：Host 读取并校验目录结构、必填字段、唯一 ID 和路径安全。没有目录或目录未覆盖手工测试时，静态发现常见测试框架中的测试声明（JavaScript/TypeScript 的 `test`/`it`、pytest 的 `test_*`、Go 的 `Test*`/`Benchmark*`/`Fuzz*`、Rust 的 `#[test]`），并关联文件与行号。找不到说明的用例标记为“说明待补全”；目录文件缺失或测试声明无法匹配时在详情中提示。
- **套件推断**：未出现在已知运行记录中的文件按目录结构推断测试流程，最外层的显式套件目录优先：`unit`/`contract` → unit，`integration` → integration，`regression` → regression，`api-e2e`/`api_e2e` → api_e2e，`browser-e2e`/`browser_e2e` → browser_e2e，`e2e`、`playwright`、`cypress` → browser_e2e；`benchmark`/`benchmarks` 或 `*.bench.*` 仍归为 benchmark。只有路径中没有显式套件目录时，才把 `browser` 或 `web` 目录当作 browser_e2e 线索。因此 `tests/unit/browser/...`、`tests/contract/browser/...`、`tests/unit/playwright/...` 不会被模块目录名提升为 browser_e2e；`tests/browser/...` 等既有浏览器目录约定仍保持 browser_e2e。
- **代码位置**：已匹配的目录条目使用从实际测试文件解析出的行号；目录里的旧行号会被当前解析结果覆盖。`file` 不存在或测试名无法匹配时分别标记 `missing` / `unverified`，不会冒充已定位。
- **状态缓存**：Host 会把每个项目最后一次解析结果写入状态目录的 `test-cases/<project-id>.json`，用于缓存和目录暂时不可用时的只读回退。仓库目录仍是唯一长期来源。
- **AI 生成与修改**：资产页的提示词入口有两种操作：
- 自动定位功能模块并生成/补充用例（`suite` + prompt；可选 `module`，留空时由模型定位后回填）；
  - 选择已有用例后修改（`suite` + `caseIds` + prompt）。

  任务复用现有生成流程：在测试对话中修改测试代码、测试文档和用例目录，Host 继续执行生产源码保护、对应套件的计划/结果校验、独立复跑和用例目录校验。Host 会拒绝删除未授权用例：普通测试生成只能更新本套件用例并保留其他套件；作用域任务必须保留作用域内已存在的用例和选中的目录条目，发现到的用例被修改时必须补入目录。
- API：`GET /auto-testing/api/test-cases?projectId=...` 返回用例视图；`POST /auto-testing/api/test-cases/run` 排队生成/修改任务，正文为 `suite`、`mode`（`generate`/`modify`）、可选 `module` 或 `caseIds`、`prompt`。

## 项目地图（文档树）

项目地图是每个项目长期保存的代码索引，供 AI 用例生成定位功能模块，也供侧边栏展示代码结构和测试映射。地图和测试用例目录是两份资产：地图记录“代码/文档在哪里、属于哪个功能模块、关联哪些测试流程”，用例目录继续作为用例条目的唯一来源。

- **文件**：`docs/testing/project-map.json`（version 1）。顶层包含 `project`、`areas`、`modules`，`source` 由 Host 写入。`areas` 描述物理代码结构，`modules` 描述功能模块。支持 1–3 层 `parentId`；ID 小写且唯一，名称唯一；每个模块必须至少引用一个存在的项目相对路径。路径必须是精确的文件或目录，不能包含通配符、绝对路径、`node_modules`/构建/缓存目录、`.env` 或密钥文件。新增模块时优先把测试路径补到已有模块；确需新增时 id 必须是小写 ASCII slug（空格和斜线转为 `-`，例如 `API server` → `api-server`）。
- **读取与种子**：Host 扫描源码、测试、文档和清单生成紧凑的“结构种子”，并列出测试用例视图中的测试模块（目录用例和已发现测试，含计数）；提示词要求 AI 将有测试的目录或文件也写入模块 `paths`。AI 在独立对话中读取 README/docs、清单和源码后写地图。地图只做索引，不复制代码或用例内容。
- **校验与稳定 ID**：Host 校验 JSON/Schema、唯一 ID/名称、父级环与深度、路径存在与安全限制；刷新地图时保留已有模块的 `id` 和 `name`，拒绝删除或重命名；Host 给地图写入 `source.stamp` 和 `generatedAt`。地图运行不能修改生产代码、测试、用例目录或其他文件；Host 在运行前后比较源码/测试/文档指纹，任何变化都会让运行失败并恢复上一版地图。
- **缓存与复用**：成功的地图同时写入 `<stateDir>/project-map/<project-id>.json`。源码目录或本地环境被删除后，侧边栏仍可显示缓存地图并标记源码缺失；重新下载后若当前源码、测试和文档指纹与缓存一致，Host 直接恢复 `docs/testing/project-map.json`，不调用模型。源码变化时地图标记为“建议刷新”。
- **自动与手动**：项目装载（bootstrap）验证成功后，Host 会在装载运行结束后自动排队一个项目地图运行（遵守项目上的 `projectMap.auto` 设置，默认开启；不阻塞装载脚本）。自动运行只在地图缺失、无效或源码指纹变化时创建。资产页的“项目地图（文档树）”卡片提供“读取项目建地图/刷新项目地图”、可选补充说明和模块树查看；也可通过工具动作 `project_map` 触发。地图运行不会自动执行测试命令。
- **侧边栏联动**：已发现测试按模块名精确匹配、`paths` 最长路径匹配或模块名层级前缀匹配归到地图模块；目录用例仍按其 `module` 字段保留，无法归入地图的模块保留在用例模块并集和地图缺口中。归入地图的测试条目同时附带 `mapModule`/`mapModuleId`，侧边栏按它分组、筛选和显示功能模块，原始 `module` 仍保留在用例数据中。测试用例的 AI 模块候选和模块筛选读取地图模块与用例模块的并集，先列地图模块，再列未收录用例模块，因此地图中零用例的模块也能被选择；地图卡片显示模块数、代码区域数、未纳入用例库的模块、没有任何可发现测试的模块、未收录的用例模块和未覆盖的代码区域。模块筛选选择零用例模块时显示空态。地图卡片的地图缺口只统计模块和区域映射；“已发现测试未纳入用例库”作为单独信息行显示，不计入地图缺口。地图不是覆盖率报告，不能用“模块已映射”推断行覆盖率或测试完整性。
- **API 与工具**：`GET /auto-testing/api/project-map` 返回地图视图；`POST /auto-testing/api/project-map/run` 接收 `projectId`、`focus` 并排队地图运行；测试用例视图也携带 `projectMap` 和模块并集。`auto_testing` 的 `project_map` 动作与侧边栏共用队列、校验和缓存。
- **失败处理**：无效 JSON、非法模块 ID、未知或不存在的路径、删除/重命名已有模块、运行期间源码变化、模型没有写出地图，都会使运行失败；Host 尽力恢复运行前的地图文件，保留错误供侧边栏显示。真实模型生成的内容仍可能遗漏模块或标题不够准确，需要使用和刷新。

## 回归测试

回归测试把项目已有的确定性测试作为主要入口。插件不替项目定义行为，只控制何时录制、何时回放、哪些文件可以改变、PR 应该跑哪些用例，以及证据保存在哪里。

### 自动识别与配置

新建项目时，如果 `package.json` 中存在显式的 `test:regression` 或 `test:snapshot` 脚本，插件会自动填入已启用的回归配置。只识别这些显式名称，不会把普通的 `test` / `test:unit` 当作回归套件。存在同名的 `:record`、`:refresh` 脚本和已知 fixture 目录（包括 `snapshots`、`__snapshots__`、`recordings` 等）时，也会一并识别。Windows 上会对脚本开头的 `NAME=value` 环境变量前缀做适配，避免直接运行 POSIX 语法。

侧边栏「设置 · 回归测试」或 `auto_testing` 的 `configure` 动作可以覆盖以下设置：

| 字段 | 默认值 | 说明 |
|---|---|---|
| `enabled` | `false` | 是否启用回归；启用时必须有 `replayCommand` |
| `replayCommand` | 空 | 确定性、只读的全量回放命令；PR 与本地运行使用 |
| `recordCommand` | 空 | 可选的录制命令；可能访问真实模型或网络并写 fixture |
| `refreshCommand` | 空 | 可选的无模型刷新命令；从回放输入重写派生期望 |
| `selectCommand` | 空 | 可选的选测命令模板，必须包含 `{tests}` |
| `fixtureDirs` | `[]` | 录制/刷新允许修改的项目内目录；配置录制或刷新命令时不能为空 |
| `manifest` | `regression.manifest.json` | 项目内影响面清单路径 |
| `runOnPr` | `true` | 每个新 PR head 是否运行回归回放 |

`regression` 工具动作的 `mode` 为 `generate` 时，会在当前对话（或侧边栏的新对话）中建立或扩展回归套件；已有回放命令时可以补充场景。`record` 和 `refresh` 只能从本地侧边栏或对话调用，并且必须带显式确认。PR 监听、`record` 之外的后台触发不会录制，也不会自动运行更新快照的命令。

回放模式会检查运行前后的文件状态：如果回放修改了项目文件，本次运行判为失败；录制/刷新只允许改变 `fixtureDirs`，改动其他路径同样失败。Git 项目使用仓库状态审计；非 Git 本地项目只能审计 fixture 目录，报告会显示审计模式。全量回放成功后才会把当前 `replayCommand` 记为「已验证」，后续 PR 才允许根据影响面选择子集；录制/刷新会清除该验证状态。验证基线还不存在时，PR 会先运行一次全量回放；通过后下一次 PR 才会进入受影响测试选择。

### 影响面清单与 PR 选测

没有影响面清单或无法安全判断时，PR 始终回退到全量 `replayCommand`。清单是项目内的普通 JSON 文件，随代码提交和评审：

```json
{
  "version": 1,
  "alwaysRun": ["tests/regression/core.test.ts"],
  "globalTriggers": ["package.json", "pnpm-lock.yaml", "src/schema/**"],
  "ignore": ["README.md", "docs/**"],
  "capabilities": [
    {
      "id": "session-resume",
      "paths": ["src/session/resume/**"],
      "tests": ["tests/regression/resume.test.ts"]
    }
  ],
  "unknownChange": "full"
}
```

`alwaysRun` 是每次都运行的核心 selector；`capabilities` 把源码路径映射到测试 selector；`globalTriggers` 命中时直接全量；`ignore` 中的文档类变更不触发未映射回退。修改了未被映射的源码、全局配置、共享依赖、清单自身或无法取得 PR 文件列表时，全部回退全量。选择结果、原因、未映射文件和测试列表写入运行记录与报告。

选测需要可执行的 `selectCommand`。自动识别只在回放命令直接使用 Vitest、Jest、`node --test` 或 `pytest` 时补上 ` {tests}`；其他包装命令需要项目自己配置。PR 选测只传递 manifest 中的 selector；插件不解析测试框架内部用例名。

### 录制与刷新

- `record` 可能调用真实模型、网络并改写 fixture；保存配置后在侧边栏点击“录制基线”并再次确认，或由用户在对话中明确要求 `regression` 的 `record` 模式。
- `refresh` 只重放已有输入并重写派生期望，不调用真实模型；同样需要显式确认。
- 两者都默认运行完整 fixture 命令，不按影响面子集执行；完成后会清除「已验证」状态，下一次全量回放通过后才重新启用 PR 选测。
- fixture 和影响面清单属于项目，应提交进项目 Git 仓库；插件状态目录只保留运行记录和日志。

### 没有回归套件时

项目没有可用回归命令时，通过 `regression` 的 `generate` 模式启动对话。助手会在现有测试框架内建立最小的确定性测试基础设施，遵循以下边界：

- 只固定真实运行之外的不确定边界（模型流、HTTP、时钟等），真实入口、业务逻辑、工具和持久化继续执行；
- 输入 fixture 和期望输出证据保持可追溯，错误、取消和无法由真实模型复现的情况显式声明；
- 只标准化已知不稳定 ID、时间和路径，保留未预期字段；
- 缺失、未使用、孤立或未清理的 fixture 直接失败，不自动更新快照；
- 创建或更新影响面清单，并验证回放命令在期望值变化时确实会失败；
- 不在生成阶段调用真实录制，也不提交代码或创建 PR。

生成成功后，宿主会把对话返回的 `regression` 配置或重新识别到的脚本写入项目配置；如果项目中已有回归配置，则保留既有设置。生成结果和测试文档路径写入运行记录。

## 覆盖率门禁

覆盖率门禁适用于单元测试运行。每个项目可以在侧边栏或 `configure` 的 `coverage` 对象中配置覆盖率（默认关闭）：

| 字段 | 默认值 | 说明 |
|---|---|---|
| `enabled` | `false` | 启用后要求本次运行生成或更新一份可读的覆盖率报告；只记录或同时设置阈值 |
| `command` | 空 | 覆盖率命令；留空时 verify 使用项目的 `testCommand`，生成运行使用已配置的测试命令 |
| `report` | 空 | 项目根目录内的相对报告路径；留空按顺序自动查找 `coverage/coverage-final.json`、`coverage/coverage-summary.json`、`coverage.json`、`coverage/lcov.info`、`lcov.info` |
| `threshold` | `0` | 行覆盖率阈值（0–100）；0 只记录，非 0 时低于阈值即失败 |
| `perFile` | `false` | `true` 时每个文件的行覆盖率都必须达到阈值，并在失败时列出低于阈值的文件 |

支持的机器可读报告：

- Istanbul `coverage-final.json`：statements、branches、functions、lines 与精确的未覆盖 statement/branch/function 位置；
- Istanbul `coverage-summary.json`：汇总和每个文件的指标，不包含具体未覆盖位置；
- coverage.py `coverage.json`：行与分支指标，以及缺失行和缺失分支；
- LCOV `lcov.info`：行、函数与分支记录。

门禁比较的是行覆盖率。对包含逐行/逐函数位置的报告，未覆盖位置最多保存前 500 条，`uncoveredCount` 保持精确；Istanbul summary 和没有逐条记录的 LCOV 汇总只有覆盖率指标，无法定位具体缺口，因此 `uncovered` 为空且 `uncoveredCount` 为 0。低于阈值的文件最多保存前 100 个，`failedFileCount` 保持精确。

阈值比较使用报告中的原始 `covered/total` 计数，而不是展示用的百分比；展示百分比向下取整到两位小数，避免把未完全覆盖报告显示成 100% 后误过 100% 阈值。解析器会校验报告结构：Istanbul final 缺少 `statementMap`/`s`/`fnMap`/`f`/`branchMap`/`b`、计数器不是非负数字、LCOV 计数不是数字或文件记录没有任何行数据等都会失败并指出具体文件或字段。Istanbul final 的 `lines` 按每个 statement 的 `start.line` 汇总，与 Istanbul 标准一致，而不是把 statement 的整个区间行数都计入。

覆盖率命令必须在本次运行中创建或更新报告。`verify`/PR 运行会在执行命令前记录目标报告的元数据，生成运行会在开始时保存快照；如果运行结束后报告仍是运行前的旧文件，宿主不会使用它，原本通过的测试结果会变为 `failed` 并提示报告未被本次运行更新。`verify`/PR 运行在移除 PR worktree 前完成解析；生成运行由提示词要求测试助手生成机器可读报告，宿主在最终确定结果时解析报告并应用门禁。启用覆盖率但报告缺失、无法解析或未更新时，原本通过的测试结果会变为 `failed` 并附带可操作错误；`threshold` 为 0 时只记录覆盖率。结构化结果写入 `runs/<run-id>/coverage.json`，包含 `format`、`report`、`percent`、`lines`/`statements`/`branches`/`functions`、`threshold`、`perFile`、`passed`、`failedFiles`、`failedFileCount`、`uncovered`、`uncoveredCount` 和 `command`。

## 本地代码变化检查

每个项目可以在侧边栏单独开启 **定期检查本地代码变化**，或通过 `configure` 的 `codeWatch`/`codeIntervalMinutes` 配置；默认关闭。可选间隔为 1–1440 分钟（默认 5 分钟；状态文件保存秒数）。

- 首次启用或修改项目目录只建立基线，不立即新建对话；之后按间隔比较本地源码快照。
- 检查源码扩展名和常见项目 manifest，忽略测试目录/文件、文档、示例、依赖/构建/缓存目录（如 `node_modules`、`.venv`、`dist`、`build`、`docs`、`tests`）和 `.auto-testing`；二进制或大于 512 KiB 的文件不计入监控。
- 检测到源码文件新增、修改或删除时，会创建一个触发类型为“代码变化”的**新 DSH 对话**，提示词包含变更文件列表和有界的 diff 摘要。该对话中的测试助手先判断是否新增/修改/删除了需要测试的功能；如果不需要，就在结果中写 `status:"skipped"`，不修改测试或测试文档；如果需要，则按常规生成单元测试。**判断由新对话中的测试助手完成，插件不会额外调用模型做预筛选。**
- 同一项目已有排队或运行中的代码变化对话时，不会重复排队；变化会在后续检查中基于上次快照再次比较。
- 非 git 本地项目同样支持（使用文件快照，不依赖 `git diff`）。GitHub 仓库的 PR 变化继续由 PR 监听处理；本检查不轮询远程默认分支，也不会自动拉取或提交。

## 状态与运行产物

默认状态目录：

```text
$DSH_HOME/state/auto-testing/<profile>/
```

其中 `<profile>` 来自 `DSH_PROFILE`，或 profile 目录名；没有 profile 时使用 `default`。面板底部会显示实际目录。

```text
<stateDir>/
  state.json                 # 多项目配置、每个项目的 PR 基线、最近运行（不含凭据）
  runs/<run-id>/
    prompt.md                # 生成对话的提示（按套件选择）
    result.json              # 结构化结果（生成对话或验证进程写入）
    integration-plan.json    # 宿主复制的集成计划快照
    api-e2e-plan.json        # API E2E 计划快照
    browser-e2e-plan.json    # 浏览器 E2E 计划快照
    benchmark-plan.json      # 性能基准计划快照
    source-before.json       # 集成/API E2E/浏览器 E2E/基准生成开始前的生产源码哈希
    coverage.json            # 结构化覆盖率结果与门禁（启用覆盖率时）
    report.md                # 统一的可读运行报告
    stdout.log / stderr.log  # verify 运行或宿主复跑
  code-watch/<project-hash>/
    manifest.json            # 源码路径与内容哈希快照
    objects/                 # 内容寻址的源码快照，用于 diff
  worktrees/<run-id>/        # PR 验证期间的临时 worktree
```

`state.json` 保存多项目配置、每个项目的本地目录、可选仓库、单元/集成/API E2E/浏览器 E2E/基准测试命令、API 必需环境变量名、运行类型、覆盖率设置、回归设置与最近验证状态、项目装载状态、PR 基线、本地代码快照状态，以及带 `projectId` 的运行摘要；不保存 GitHub token 或模型密钥。项目装载状态记录脚本路径/平台/shell/哈希/大小、登录字段（标签、id、环境变量名）、`auto`、`autoBlocked`、状态和最近错误，不保存任何凭据值。装载脚本副本保存在状态目录 `bootstrap/<project-id>/<script-name>`，运行时的就绪标记是项目根下的 `.auto-testing/bootstrap-ready.json`。运行记录中的 `testFiles`、`unitDocPath`、`integrationDocPath`、`suiteDocPath`、`planPath`、`planArtifactPath`、`harnessFiles`、`reportPath`、`resultPath`、`coveragePath`、`stdoutLogPath`、`stderrLogPath` 和测试用例目录快照 `testCaseCatalog.artifactPath` 是可追溯的运行资产；资产查看接口只允许读取该次运行登记过的文件。测试用例的长期来源是项目中的 `docs/testing/test-cases.json`，侧边栏从 `GET /auto-testing/api/test-cases` 获取合并了模板元数据与静态发现的视图，Host 把最后一次解析结果缓存到状态目录的 `test-cases/<project-id>.json`。装载脚本的资产内容通过 `GET /auto-testing/api/bootstrap` 和侧边栏“装载脚本”资产查看；凭据只存在于当次运行的进程环境中。运行摘要还会记录 `testCaseTask`（作用域、模式、目标模块或用例）和 `testCaseCatalog`（路径、哈希、数量、运行目录快照）。回归运行记录命令类型、全量/选测、选中的测试、影响面原因、fixture 变更和意外写入；集成/API E2E/浏览器 E2E 生成记录计划哈希、场景结果、Host 复跑日志和证据；基准运行记录指标、预算、样本数、环境信息和 Host 复跑日志。这些内容在 `result.json` 和 `report.md` 中可追溯。从对话触发的测试把临时结果写到当前会话工作区的 `.auto-testing/<run-id>/result.json`，插件读取后复制进 `runs/<run-id>/` 并清理临时文件。

## 配置项

bundle 行 `auto-testing` 的 `config` 支持（都可省略）：

| 字段 | 默认值 | 说明 |
|---|---|---|
| `stateDir` | 上文默认目录 | 必须是绝对路径 |
| `ghPath` | 自动查找 | 真实 `gh` 可执行文件路径；Windows 上会跳过 PATH 中仅供 POSIX shell 使用的 `gh` 包装脚本 |
| `generateTimeoutMinutes` | `30` | 生成对话的超时，1–240 分钟 |
| `verifyTimeoutMinutes` | `20` | 直接验证/PR 验证命令的超时，1–240 分钟 |

项目级的 `testCommand`、`integrationCommand`、`apiE2eCommand`、`apiE2eRequiredEnv`、`browserE2eCommand`、`benchmarkCommand`、`coverage`、`regression`、`prWatch` 与 `codeWatch`/`codeIntervalMinutes` 在侧边栏或 `auto_testing` 的 `configure` 动作中设置，不属于上面的 Host 级配置。`apiE2eRequiredEnv` 只保存变量名，不保存值。

示例（写入 profile patch）：

```yaml
- id: auto-testing
  config:
    stateDir: C:/Users/me/.dsh/state/auto-testing/desktop
    verifyTimeoutMinutes: 30
```

## 权限与安全边界

- 本插件会执行本地测试命令，测试代码本身是任意代码；请只对可信目录启用。本地项目不需要 GitHub 或 `gh`。
- API E2E 的 `apiE2eRequiredEnv` 只保存变量名；宿主只检查存在性，不读取或持久化值。测试助手被要求从环境或项目已有测试配置读取凭据，不把凭据写入仓库、日志、fixture 或结果。浏览器 E2E 和性能基准也不应在资源或输出中记录凭据、用户数据或未知网络内容。
- 项目装载脚本会安装依赖、启动服务并可能执行项目提供的安装程序，权限和风险等同于在本地手动运行这些命令；请只装载可信源码。Host 会把装载对话提升为 `danger-full-access` 以完成本地安装，生成后校验生产源码未变，并在每次执行脚本后再次校验。装载结果声明为 secret 的凭据值不会写入状态、日志、报告或命令参数；`credentialFile` 仅是自动化运行的临时输入，调用方应在成功后删除。
- PR 检查使用本机已登录的 GitHub CLI 读取 GitHub 数据。拉取 PR head 时，插件会用本机 `gh` 的登录态（如果有）为 `https://github.com` 请求加请求头；token 只在子进程内存环境中使用，不写入插件状态或日志。
- 每个开启监听的 GitHub 项目默认每 60 秒检查一次（允许 15–3600 秒），不是 webhook。DSH 或插件关闭期间发生的 PR 变更会在下一次成功检查时比较 headSha 后补跑。
- PR 检查只覆盖打开的 PR；合并/关闭后从跟踪集合中移除，所以重开同一个 PR 会重新触发。
- 生成对话和 PR 检查可能并行排队，但实际运行按队列串行执行。生成对话运行期间，PR 运行会排队等待，反之亦然。
- 从对话触发的生成任务（unit、integration、API E2E、浏览器 E2E、benchmark 或 regression）在当前对话的下一轮执行，沿用该对话的权限和工作区规则，不会自动提升为 `danger-full-access`；写测试文件或运行测试命令可能需要当前对话的沙箱升级/工具审批。超时只会让运行标记为 `error`，不会自动取消用户的当前对话。
- 本地代码变化检查只检查本地源码文件，首次启用/目录变更只建立基线；同一项目同时最多有一个排队/运行中的代码变化对话。它不轮询远程默认分支、不自动拉取或提交；GitHub 仓库变化仍由 PR 监听处理。二进制、大于 512 KiB 的文件和测试/文档/依赖/构建产物不参与变化检测。
- 代码变化对话中的测试助手可以在判断不需要测试时写 `status:"skipped"` 结果，运行状态显示为“无需测试”；插件本身不调用模型做预筛选。
- 该版本不会自动安装依赖、自动提交、自动推送，也不会把生成的测试写回 PR；需要人审查后提交。
- 该版本不自动配置仓库的 GitHub Actions/分支保护；PR 检查是插件侧行为。
- 侧边栏目前没有取消运行的按钮/API，长时间运行依赖生成超时或验证超时；侧边栏按项目展示保留的运行记录，状态文件保留最近 60 条运行（这是全项目共享的保留上限）。Host 级选项（`ghPath`、超时等）通过 profile patch 设置，尚未在侧边栏编辑。
- 界面文案有中文和英文；模型生成的总结、技术错误细节可能随项目语言或模型语言变化，Host 直接抛出的验证错误、`gh` / git 诊断信息目前可能为英文。

## 代码结构与流程

```text
index.js                  Host 入口：工具、HTTP API、配置、服务生命周期
client.js                 浏览器侧边栏（无 JSX，无 Harness Client 包导入）
src/core.js               纯函数：项目/本地项目规范化、旧状态迁移、命令识别、结果校验、计数解析、PR 去重
src/integration.js        集成/API E2E/浏览器 E2E 的计划/结果/schema 校验、场景覆盖核对
src/benchmark.js          基准计划/结果/预算比较、指标覆盖与报告合并
src/test-cases.js         测试用例目录校验、测试声明发现、目录/发现合并、状态缓存与生成提示词作用域
src/bootstrap.js          装载脚本路径/结果校验、登录字段契约、凭据环境映射与脱敏
src/coverage.js           覆盖率报告解析（Istanbul/coverage.py/LCOV）、报告发现与阈值门禁
src/regression.js         回归命令识别、设置校验、影响面清单、PR 选测与安全回退
src/code-watch.js         本地源码快照、变化分类与 diff 摘要
src/store.js              JSON 状态持久化、损坏恢复
src/runner.js             运行队列、生成对话、套件计划和宿主复跑、直接验证子进程、回归审计、PR 轮询、报告
src/gh.js                 gh 定位、gh PR 列表读取、PR 规范化
src/git.js                PR head 拉取、worktree 创建/移除
test/                     Node 内置测试运行器下的单元测试
docs/ARCHITECTURE.md      详细实现流程与状态机
```

主流程：

```text
对话/侧边栏/自动 PR 检查/本地代码变化
        │
        ▼
AutoTesting.createRun ──▶ state.json (queued)
        │
        ▼
     pump() 串行取队列
        │
        ├─ 对话 unit ─▶ 当前 DSH 对话的下一轮 ─▶ 提示词/结果/测试文档
        ├─ 侧边栏生成 / 代码变化 ─▶ 新建 DSH 对话 ─▶ 提示词/结果/测试文档
        │                                  └─ 监听 turn/end、校验 result.json
        ├─ integration/API E2E/browser E2E 生成 ─▶ 校验 plan/场景 ─▶ 宿主独立复跑
        ├─ benchmark 生成 ─▶ 校验 plan/预算/指标 ─▶ 宿主独立复跑基准
        ├─ 用例目录变更 ─▶ 校验作用域/保留规则 ─▶ 运行目录用例快照
        │
        └─ mode=verify ──▶ (可选) PR worktree ─▶ 子进程运行测试命令
                                           ─▶ stdout/stderr/result/report
        │
        ▼
   report.md + state.json 更新 ─▶ 通知等待者 / 下一个队列
```

更细的流程图、状态字段和扩展点见 [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)。

## 开发与测试

```sh
node --test
```

也可以运行 `npm test`（等价于 `node --test`）。仓库不依赖第三方 npm 包，测试使用 Node 内置 `node:test`。PR 也会触发 GitHub Actions 中的单元测试工作流。

测试范围、需求映射、完整代码流程、用例表和最近一次真实运行结果见 [docs/testing/unit-tests.md](docs/testing/unit-tests.md)。该文档由本插件的 `unit` 动作在一个新 DSH 对话中生成，后续实现变更会同步维护。

GitHub Actions 现在包含两个 job：`unit` 运行插件的 Node 单元测试，`python-example` 在 `examples/python-agent` 中运行 pytest 和覆盖率。

当前针对插件自身核心逻辑、状态存储和直接验证子进程的单元测试覆盖：

- 仓库链接解析与拒绝；
- 项目设置校验、路径约束、命令识别；
- 覆盖率报告解析、自动发现、结构化结果与总/按文件阈值门禁；
- 集成计划/结果校验、场景覆盖、真实入口/边界/证据约束，以及宿主独立复跑；
- API E2E/浏览器 E2E 计划与结果校验、browser 入口约束、API 预检和全跳过拒绝；
- 性能基准计划/指标/预算校验、环境记录和宿主复跑；
- 回归命令识别、影响面清单、安全回退、录制/刷新写入审计与 PR 回归排队；
- 多项目状态迁移、本地项目识别/自动登记、项目切换；
- 对话工具按当前工作目录或显式目录选择本地项目，并排队到当前对话后续轮次；
- 本地代码变化快照、路径过滤、增删改分类和 diff 摘要；
- 可选的本地代码变化定时检查、基线重置、并发合并和代码变化对话触发；
- 从对话触发的 `unit` 结果回收，以及 `result.json` 中 `skipped` 结果校验和 UI 状态；
- 按项目记录运行，以及测试文件/测试文档/报告/日志的受控读取；
- 结果 JSON 校验、测试计数解析；
- PR 基线与 headSha 去重；
- 提示词中的约束、路径与运行事实；
- 状态保存/重载/损坏恢复；
- 实际启动子进程并通过/失败结果记录。
- HTTP 管理 API 的同源头校验与路由；
- 浏览器模块的槽位注册、静态中文/英文文案键完整性。

## Roadmap

- [x] 侧边栏多项目配置与 PR 开关
- [x] 本地项目、对话内自动登记与项目切换
- [x] 对话触发测试在当前对话后续轮次执行，不新开会话
- [x] 可选本地代码变化检查，并在变化时新开测试对话
- [x] 按项目显示测试资产、报告与测试日志查看
- [x] 测试用例目录、按套件/模块分组、代码位置与用例逻辑详情
- [x] 资产页提示词生成/修改用例，宿主校验用例保留与套件复跑
- [x] `auto_testing` 工具（单元/集成/API E2E/浏览器 E2E/基准生成、验证、回归、状态、配置、PR 检查）
- [x] 从对话触发时在当前对话继续生成测试；侧边栏/代码变化新开对话
- [x] 直接运行单元、集成、API E2E、浏览器 E2E 和基准测试命令
- [x] PR 每个新 head 触发单元测试验证
- [x] 回归测试接入（项目回归命令、录制/刷新、PR 影响面选测与安全回退）
- [x] 自动生成集成测试：场景计划、真实入口、外部边界、生产源码保护与宿主独立复跑
- [x] API E2E：计划/场景/证据、必需环境变量预检、生产源码保护与宿主独立复跑
- [x] 浏览器 E2E：真实浏览器入口、场景计划/证据、确定性边界与宿主独立复跑
- [x] 性能基准：固定合成负载、采样/预算计划、指标记录与宿主独立复跑
- [x] 项目装载：一次点击生成可复用装配脚本、登录字段与凭据脱敏、源码/环境删除后自动复用
- [ ] 组合测试
- [ ] 会话快照专用适配器/引擎
- [ ] PR 全套测试矩阵与结果汇总
- [ ] 依赖安装/缓存的标准化

## License

[MIT](LICENSE)
