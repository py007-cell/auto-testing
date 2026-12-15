# mini-agent 单元测试说明

本文档记录 `src/mini_agent` 核心模块的单元测试范围、代码流程、用例与最新覆盖率结果。行为约定以
[docs/requirements.md](../requirements.md) 为准；测试只验证公共接口的行为，不检查源码文本。

## 1. 测试范围

| 需求条目 | 实现位置 | 测试文件 |
| --- | --- | --- |
| 2.1 `ToolRegistry`：注册校验、重复注册、查找、顺序、`len`/`in` | `src/mini_agent/registry.py` | `tests/test_registry.py` |
| 2.2 数据模型：`ToolSpec`、`ToolCall`、`FinalAnswer`、`Observation`、`AgentState`、`AgentResult` | `src/mini_agent/models.py` | `tests/test_models.py` |
| 2.3 `RetryPolicy`：默认值与参数校验（含 `bool` 非法） | `src/mini_agent/runtime.py` | `tests/test_retry_policy.py` |
| 2.4 `AgentRuntime`：构造校验、规划器循环、步骤上限、工具执行、重试与观察记录 | `src/mini_agent/runtime.py` | `tests/test_runtime.py` |
| 3 错误类型层级（含 `InvalidDecisionError` 同时是 `TypeError`） | `src/mini_agent/errors.py` | `tests/test_errors.py` |

不在范围内：真实大模型调用、网络请求、持久化、并行工具调用、JSON Schema 参数校验（见需求第 4 节“非目标”）。

## 2. 代码流程

从测试入口到被测行为的主路径：

1. 公共入口 `src/mini_agent/__init__.py` 重新导出 `ToolRegistry`、`AgentRuntime`、`RetryPolicy`、决策与观察模型以及错误类型。
2. 工具准备：`ToolRegistry.register(name, description, handler)`（`registry.py`）依次校验名称正则 `^[a-z][a-z0-9_]*$`、非空描述（去首尾空白）、可调用处理器与重名，生成并保存 `ToolSpec`；`get(name)` 查不到或名称不是字符串时抛出 `ToolNotFoundError`。`names()`、`specs()` 按注册顺序返回元组。
3. 运行入口：`AgentRuntime.run(task, decide)`（`runtime.py`）先校验 `task` 为非空字符串、`decide` 可调用。
4. 每轮循环用 `AgentState(task, self.registry.specs(), tuple(observations))` 构造快照并调用 `decide(state)`：
   - 返回 `FinalAnswer`：结束，返回 `AgentResult(answer, observations=tuple(...), steps=len(observations))`；
   - 返回非 `ToolCall`/`FinalAnswer`：抛出 `InvalidDecisionError`；
   - `ToolCall.arguments` 不是 `Mapping`：抛出 `InvalidDecisionError`；
   - 已记录观察数达到 `max_steps` 仍返回 `ToolCall`：在执行前抛出 `StepLimitExceeded`；此时返回 `FinalAnswer` 允许；
   - 否则复制参数字典并调用 `_execute(name, arguments)`，把返回的 `Observation` 追加到列表。
5. `AgentRuntime._execute` 先用 `registry.get(name)` 取工具；`ToolNotFoundError` 被转为 `ok=False, attempts=0` 的观察（不向 `run` 外抛出）。随后按 `retry_policy.max_attempts` 循环调用 `handler(**arguments)`：
   - 成功：记录 `ok=True`、`output` 与实际 `attempts`；
   - `TransientToolError`：未用尽尝试时按 `base_delay * 2 ** (attempts - 1)` 计算延迟，仅延迟大于 0 时调用注入的 `sleep`；用尽后记录失败观察，`attempts=max_attempts`；
   - 其他 `Exception`：不重试，记录 `attempts=1` 的失败观察；错误文本由 `_format_error` 生成 `ExceptionType: message`（无消息时只用类型名）；
   - `BaseException`（如 `KeyboardInterrupt`）不被捕获，直接传播。
6. `AgentRuntime.__init__` 负责依赖校验与默认值：`registry` 必须为 `ToolRegistry`；`max_steps` 为正整数（`bool` 非法）；`retry_policy` 省略时为 `RetryPolicy()`，否则必须为 `RetryPolicy`；`sleep` 省略时为 `time.sleep`，否则必须可调用。

## 3. 测试用例

### 3.1 `tests/test_registry.py`

| 用例 | 覆盖行为与边界 |
| --- | --- |
| `test_register_accepts_valid_names` | 名称 `a`、`a1`、`a1_b2`、`tool_name_9` 可注册，返回的 `ToolSpec` 与存储对象一致 |
| `test_register_rejects_invalid_names` | 空名、大写、数字开头、连字符、空格、下划线开头、特殊字符、非 ASCII、`None`、整数、`bytes` 均抛 `ToolRegistrationError`，注册表保持为空 |
| `test_register_rejects_invalid_descriptions` | 空串、纯空白、`None`、非字符串描述被拒绝 |
| `test_register_rejects_non_callable_handlers` | `None`、字符串、整数、普通对象处理器被拒绝 |
| `test_register_trims_description_and_preserves_handler` | 描述去首尾空白，处理器对象保持原样 |
| `test_names_and_specs_preserve_registration_order` | `names()`/`specs()` 保持注册顺序，描述已去空白 |
| `test_duplicate_registration_raises_without_overwriting_original` | 重复注册抛 `ToolRegistrationError`，原工具不被覆盖 |
| `test_get_unknown_name_raises_tool_not_found_error_with_name` | 未知名称抛 `ToolNotFoundError`，消息包含名称 |
| `test_get_non_string_name_raises_tool_not_found_error_with_name` | `None`/整数/列表名称抛 `ToolNotFoundError`，消息包含名称表示 |
| `test_len_and_contains_track_registered_tools` | `len` 与 `name in registry` 随注册变化，非字符串成员判断为假 |

### 3.2 `tests/test_models.py`

| 用例 | 覆盖行为与边界 |
| --- | --- |
| `test_tool_call_defaults_to_empty_arguments` | `ToolCall.arguments` 默认空字典 |
| `test_tool_call_instances_do_not_share_default_arguments` | 默认字典不共享（`default_factory`） |
| `test_final_answer_exposes_text` | `FinalAnswer.text` |
| `test_observation_defaults_and_fields` | 成功/失败观察字段及 `output`、`error`、`attempts` 默认值 |
| `test_agent_state_is_frozen_and_exposes_fields` | `AgentState` 暴露 `task`/`tools`/`observations` 且不可变 |
| `test_agent_result_exposes_fields` | `AgentResult` 的 `answer`/`observations`/`steps` |

### 3.3 `tests/test_retry_policy.py`

| 用例 | 覆盖行为与边界 |
| --- | --- |
| `test_defaults` | `max_attempts=1`、`base_delay=0.0` |
| `test_accepts_positive_integer_max_attempts` | 正整数 `1`、`2`、`10` 可接受 |
| `test_rejects_invalid_max_attempts` | `0`、负数、`bool`（`True`/`False`）、浮点、字符串、`None` 抛 `ValueError` |
| `test_accepts_non_negative_delays` | `0`、`0.0`、小数、整型延迟可接受 |
| `test_rejects_invalid_base_delay` | 负数、`bool`、字符串、`None` 抛 `ValueError` |

### 3.4 `tests/test_errors.py`

| 用例 | 覆盖行为与边界 |
| --- | --- |
| `test_agent_errors_derive_from_exception` | 各错误类型均继承 `Exception`/`AgentError` |
| `test_tool_errors_derive_from_tool_error` | 工具相关错误继承 `ToolError` |
| `test_invalid_decision_error_is_agent_and_type_error` | `InvalidDecisionError` 同时是 `AgentError` 与 `TypeError` |
| `test_step_limit_exceeded_is_agent_error` | `StepLimitExceeded` 继承 `AgentError` |

### 3.5 `tests/test_runtime.py`

| 用例 | 覆盖行为与边界 |
| --- | --- |
| `test_run_executes_tool_and_returns_final_answer` | 一次工具调用 + `FinalAnswer`，结果答案、观察与 `steps` 正确 |
| `test_planner_receives_state_before_and_after_tool_execution` | 规划器依次收到任务、工具元组与累积观察元组 |
| `test_final_answer_without_tool_calls_returns_empty_observations` | 直接结束：空观察、`steps=0` |
| `test_successful_tool_can_return_none` | 返回 `None` 仍是成功观察 |
| `test_tool_call_arguments_may_be_any_mapping_and_are_stored_as_dict` | `MappingProxyType`、`UserDict` 参数可用，观察中保存为 `dict` |
| `test_tool_call_arguments_must_be_a_mapping` | `None`、列表、字符串、整数参数抛 `InvalidDecisionError` |
| `test_observation_arguments_are_a_defensive_copy` | 处理器修改 kwargs、调用方随后修改原字典都不影响观察中的参数副本 |
| `test_arguments_mismatch_is_recorded_as_tool_failure_without_retry` | 参数不匹配产生 `TypeError` 观察，不重试、不睡眠 |
| `test_unknown_tool_records_failure_and_continues_loop` | 未知工具记录 `attempts=0` 失败观察并继续；错误含工具名 |
| `test_invalid_planner_decision_raises_invalid_decision_error` | 返回 `None`/字符串/整数/字典/列表抛 `InvalidDecisionError` |
| `test_step_limit_stops_before_executing_extra_tool_call` | 达到 `max_steps` 后收到 `ToolCall` 在执行前抛 `StepLimitExceeded`，处理器只执行上限次数 |
| `test_final_answer_is_allowed_after_reaching_step_limit` | 达到上限后返回 `FinalAnswer` 允许 |
| `test_transient_error_is_retried_with_exponential_backoff` | 前两次失败后成功：`attempts=3`，睡眠延迟为 `base_delay*1`、`base_delay*2` |
| `test_transient_error_exhausting_attempts_records_failure` | 用尽尝试：`ok=False`、`attempts=max_attempts`、错误文本、只在失败后到下次尝试前睡眠 |
| `test_zero_base_delay_does_not_call_sleep` | 延迟为 0 时不调用 `sleep` |
| `test_single_attempt_policy_does_not_retry_or_sleep` | `max_attempts=1` 时不重试、不睡眠 |
| `test_non_transient_error_is_not_retried` | 普通 `ValueError` 不重试，`attempts=1`，错误为 `ValueError: bad value` |
| `test_plain_tool_error_is_not_retried` | 非 `TransientToolError` 的 `ToolError` 不重试 |
| `test_error_without_message_uses_exception_type_only` | 无消息异常的错误文本仅为类型名 |
| `test_base_exception_is_not_caught` | 工具抛 `KeyboardInterrupt` 直接传播 |
| `test_default_sleep_uses_time_sleep` | 未注入 `sleep` 时使用 `time.sleep`（`monkeypatch` 替换，确定性验证调用参数） |
| `test_observations_are_kept_in_execution_order` | 成功、未知工具、失败、成功按顺序保留，`steps` 等于观察数 |
| `test_constructor_requires_tool_registry` | `registry` 非 `ToolRegistry` 抛 `TypeError` |
| `test_constructor_rejects_invalid_max_steps` | `0`、负数、`bool`、浮点、字符串、`None` 抛 `ValueError` |
| `test_constructor_rejects_invalid_retry_policy` | 非 `RetryPolicy` 抛 `TypeError` |
| `test_constructor_rejects_non_callable_sleep` | 非可调用 `sleep` 抛 `TypeError` |
| `test_constructor_defaults` | 默认 `max_steps=8`、默认 `RetryPolicy()`、保存传入注册表 |
| `test_run_rejects_invalid_task` | 空串、纯空白、非字符串任务抛 `ValueError`，且不调用规划器 |
| `test_run_rejects_non_callable_planner` | 非可调用规划器抛 `TypeError` |

## 4. 运行命令与最新结果

工作目录：项目根目录（`examples/python-agent`）。使用项目内 `.venv`，不安装额外依赖。

```powershell
.\.venv\Scripts\python.exe -m pytest --cov=src --cov-report=term-missing
```

最新一次运行结果（Python 3.12.14，pytest 9.2.0，pytest-cov 7.1.0）：

- 收集 134 项：**134 passed，0 failed，0 skipped**，耗时 0.54s。
- 覆盖率（`tests coverage` 报告，含分支覆盖）：

```text
Name                         Stmts   Miss Branch BrPart  Cover   Missing
------------------------------------------------------------------------
src\mini_agent\__init__.py       5      0      0      0   100%
src\mini_agent\errors.py         7      0      0      0   100%
src\mini_agent\models.py        34      0      0      0   100%
src\mini_agent\registry.py      35      0     10      0   100%
src\mini_agent\runtime.py       76      1     30      1    98%   152
------------------------------------------------------------------------
TOTAL                          157      1     40      1    99%
```

总覆盖率 **99%**，其中 `runtime.py` 为 **98%**，其余模块 100%（含分支覆盖）。

## 5. 未覆盖区域与风险

- `src/mini_agent/runtime.py` 第 151–158 行是 `_execute` 末尾的防御性兜底 `return`（以及 `while` 循环未进入的分支）。在 `RetryPolicy` 已保证 `max_attempts >= 1` 的前提下该路径不可达，属于实现层防御代码，因此未专门构造非法策略去强行覆盖。
- 测试通过注入的 `sleep` 或 `monkeypatch` 的 `time.sleep` 验证退避，不产生真实等待；不访问网络或大模型。
- 未测试并发/线程安全与字典/映射在运行期间被其他线程修改的场景，需求未作约定。
- 未知工具的调用会被记录为观察并计入 `steps`（实现按观察数计算）；测试已按该行为验证，若后续需求调整“已执行工具调用”的计数口径，需要同步更新相关断言。
- 测试依赖 `pyproject.toml` 中的 `pythonpath = ["src"]` 与 `testpaths = ["tests"]`；通过项目根目录运行命令可稳定导入 `mini_agent`。
