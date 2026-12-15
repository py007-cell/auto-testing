# mini-agent (Python 示例)

一个本地、确定性的 Python Agent 核心示例，用来演示 **Auto testing** 的 `unit` 动作。它不调用大模型，也不访问网络；重点是可测试的工具注册、规划器接口、工具调用循环、重试和步骤上限。

## 结构

```text
src/mini_agent/
  errors.py      异常类型
  models.py      ToolSpec、ToolCall、FinalAnswer、Observation、AgentState、AgentResult
  registry.py    工具注册表
  runtime.py     AgentRuntime 与 RetryPolicy
docs/requirements.md   需求与行为约定
```

`AgentRuntime` 接受一个 `decide(state)` 规划器回调；规划器返回 `ToolCall` 时执行工具，返回 `FinalAnswer` 时结束。真实的 LLM 规划器可以接在这个接口后面。

## 开发与测试环境

本示例使用 Python 3.11+，并在项目内准备一个 `.venv`：

```powershell
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements-dev.txt
```

在 Windows PowerShell 中运行单元测试和覆盖率：

```powershell
.\.venv\Scripts\python.exe -m pytest --cov=src --cov-report=term-missing
```

在 Unix 上把解释器路径换成 `.venv/bin/python` 即可。测试使用 `pytest`，覆盖率使用 `pytest-cov`。

需求与精确行为约定见 [docs/requirements.md](docs/requirements.md)。Auto testing 生成或更新后的单元测试说明见 [docs/testing/unit-tests.md](docs/testing/unit-tests.md)（当前为 134 项 pytest 测试、总覆盖率 99%）。
