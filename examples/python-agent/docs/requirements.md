# mini-agent 需求与行为约定

## 1. 目标

为“工具调用型 agent”提供一个无网络、无大模型依赖的 Python 核心示例：

- 注册可用工具；
- 用一个可注入的规划器逐步决定调用工具或给出最终回答；
- 执行工具调用、记录观察结果、在可重试错误上按指数退避重试；
- 用最大步数限制防止无限循环；
- 所有行为都可以用单元测试确定性地验证。

## 2. 组件

### 2.1 `ToolRegistry`

公共方法：

- `register(name, description, handler) -> ToolSpec`
  - `name` 必须是字符串并匹配 `^[a-z][a-z0-9_]*$`；
  - `description` 必须是非空字符串；首尾空白在注册时去除；
  - `handler` 必须可调用；
  - 以上任意一项不满足时抛出 `ToolRegistrationError`；
  - 重复注册同名工具时抛出 `ToolRegistrationError`，不覆盖原工具。
  - 成功时返回实际注册的 `ToolSpec`。
- `get(name) -> ToolSpec`
  - 不存在或 `name` 不是字符串时抛出 `ToolNotFoundError`；错误消息包含该名称。
- `names() -> tuple[str, ...]` 和 `specs() -> tuple[ToolSpec, ...]`
  - 按注册顺序返回；`specs()` 中的 `description` 是去除首尾空白后的值。
- `len(registry)` 返回工具数；`name in registry` 对已注册字符串为真。

### 2.2 数据模型

- `ToolSpec(name, description, handler)`：注册工具的描述。
- `ToolCall(name, arguments)`：规划器要求调用工具；`arguments` 为字典，默认空字典。
- `FinalAnswer(text)`：规划器结束任务。
- `Observation(tool_name, arguments, ok, output=None, error=None, attempts=0)`：
  一次工具调用的观察。成功时 `ok=True`、`output` 为返回值、`error=None`；失败时
  `ok=False`、`output=None`，`error` 为可读的 `"ExceptionType: message"`（无消息时只写类型名）。
- `AgentState(task, tools, observations)`：传给规划器的只读快照。`tools` 是当前注册表的
  `ToolSpec` 元组，`observations` 是到目前为止的 `Observation` 元组。
- `AgentResult(answer, observations, steps)`：运行结束后的结果；`steps` 等于已执行并记录的工具调用数。

### 2.3 `RetryPolicy`

字段：`max_attempts`（总尝试次数，默认 1）和 `base_delay`（秒，默认 0.0）。

- `max_attempts` 必须是正整数；`base_delay` 必须是非负数；否则构造时抛出 `ValueError`。
- `bool` 不算合法的整数/数字。

### 2.4 `AgentRuntime`

构造：`AgentRuntime(registry, *, max_steps=8, retry_policy=None, sleep=None)`。

- `registry` 必须是 `ToolRegistry`，否则 `TypeError`；
- `max_steps` 必须是正整数，否则 `ValueError`；
- `retry_policy` 省略时使用默认 `RetryPolicy()`；不是 `RetryPolicy` 时 `TypeError`；
- `sleep` 省略时使用 `time.sleep`；不是可调用对象时 `TypeError`。

运行：`run(task, decide) -> AgentResult`。

1. `task` 必须是非空字符串；`decide` 必须可调用；否则分别抛出 `ValueError`/`TypeError`。
2. 每次循环都把含当前 `AgentState` 传给 `decide(state)`。
3. 如果返回 `FinalAnswer`，返回 `AgentResult(answer=text, observations=当前观察, steps=已执行工具数)`。
4. 如果返回的不是 `ToolCall` 或 `FinalAnswer`，抛出 `InvalidDecisionError`。
5. `ToolCall.arguments` 必须是 `Mapping`；`ToolCall` 的参数字典在观察中保存为副本。
6. 如果已经执行了 `max_steps` 次工具调用，但规划器仍返回 `ToolCall`，在执行前抛出 `StepLimitExceeded`；
   在同样情况下返回 `FinalAnswer` 是允许的。
7. 工具执行使用关键字参数 `handler(**arguments)`。
8. 工具名不存在：不抛出到 `run` 外，而是记录一条 `ok=False`、`attempts=0` 的观察，循环继续。
9. 工具抛出 `TransientToolError`：
   - 在 `max_attempts` 内重试；
   - 第 n 次失败后、下一次尝试前的延迟为 `base_delay * 2**(n-1)` 秒；延迟为 0 时不调用 `sleep`；
   - 用尽尝试后记录失败观察，`attempts=max_attempts`，循环继续。
10. 工具抛出其他 `Exception`：不重试，记录 `attempts=1` 的失败观察，循环继续。
11. 工具成功：记录 `ok=True`、output 和实际 attempts，循环继续。
12. 执行器按顺序保留所有观察。`AgentRuntime` 不检查工具返回值是否可 JSON 序列化，也不捕获
    `BaseException`（如 `KeyboardInterrupt`）。

## 3. 错误类型

- `AgentError(Exception)`
- `ToolError(AgentError)`
- `ToolRegistrationError(ToolError)`、`ToolNotFoundError(ToolError)`、`TransientToolError(ToolError)`
- `InvalidDecisionError(AgentError, TypeError)`
- `StepLimitExceeded(AgentError)`

## 4. 非目标

- 不实现真实大模型调用、提示词模板、网络请求或持久化；
- 不实现内置工具；工具由调用方通过注册表提供；
- 不实现并行工具调用；
- 不负责参数 JSON Schema 校验；参数不匹配由 Python 调用时的 `TypeError` 进入观察结果。

## 5. 测试与覆盖率

- 测试位于 `tests/`，使用 `pytest`；
- 覆盖率通过 `pytest-cov` 测量 `src/`；
- 命令：`.venv\Scripts\python.exe -m pytest --cov=src --cov-report=term-missing`；
- 在 Windows PowerShell 中也可以使用 `./.venv/Scripts/python.exe`。
