# 验证与未覆盖边界

更新：2026-11-06，Asia/Shanghai。状态：现行。本文只保留稳定的验证范围、复现命令和未覆盖边界；各阶段具体测试数量、临时 home 和截图记录属于当次环境，可在 Git 历史中追溯。

## 原则

- 隔离测试使用显式 `--home`、回环模型/iLink fixture 和独立端口，不读取或修改用户当前产品数据、微信绑定、凭据和模型服务。
- GUI 验证顺序运行，只操作自己创建的窗口；不同时运行会抢占桌面或原生窗口的检查。
- 回环测试证明协议与产品链路，不代表真实供应商、真实微信账号、所有显示器或长期运行已经通过。
- 模型生成、桌面动作和外部投递分别验收；“收到”“已排队”“接口接受”“用户已读”和“任务完成”不能互相替代。

## 离线验证

### GitHub Actions 检查范围

[PR 工作流](../../.github/workflows/mirally-pr.yml)在 PR、`main` push 和手动运行时保留开发工具测试、源码与文档链接检查。只有改动完全属于[范围选择器](../../tools/check_ci_scope.py)列出的文档、开发工具和网站路径时，才跳过 Windows 产品依赖安装、内核/前端构建及产品测试；产品代码及依赖、产品或共享 CI 配置、选择器本身和未知路径仍运行原有完整离线子集（包含记忆测试）。检查名称保持不变，跳过的产品 job 显示 `skipped`。轻量 `workflow-tooling` job 在源码守卫前用 `actions/setup-node@v4` 准备 Node.js 24：`tools/check_sources.py` 除冲突标记、Python 语法与空白外，还对全部仓库自有 `.mjs`/`.cjs` 逐个执行 `node --check`（仅解析，不执行、不解析 import、不装依赖）；`windows-core` 不重复该检查。

`windows-core` 的 Python 子集是纯离线、秒级的产品核心回归保护，清单位于「Test Python product core」步骤的 `$tests`。新增纯离线测试模块默认在同一 PR 加入该子集，或显式注明为什么暂不入：没有被 CI 执行的回归保护合并后只靠人工重跑。清单按模块名唯一、字母序排列，追加时按“读取现有清单 → 去重 → 与目标模块取并集 → 字母序写回”执行，重复运行不产生重复条目；[`tests/development/test_ci_scope.py`](../../tests/development/test_ci_scope.py) 校验清单唯一、有序且对应测试文件存在。

PR 比较事件的 base 与 GitHub 合并预览提交，`main` push 比较事件的 before/after；删除和重命名也计入。浅历史缺少比较基线、分类失败、空 diff 或开发工具检查失败时运行完整产品检查。手动 `workflow_dispatch` 始终运行完整检查，可用于复核或排查。代码 Draft PR 与正式 PR 使用相同规则，合并后的产品集成验证继续保留。

pip、npm 和 pnpm 缓存只复用包下载；每次仍安装依赖并重新构建，不复用 `.venv`、`node_modules` 或构建产物。缓存未命中时照常安装。CI 的离线子集不替代受影响领域的本地验证或实际页面验收。

### 网站独立验证

网站使用 `website/package-lock.json`，不需要 Python、产品配置或模型凭据。在仓库根目录运行：

```powershell
npm --prefix website ci --no-audit --no-fund
npm --prefix website run build
npm --prefix website run export:html
npm --prefix website run preview
```

`dist/` 和单文件 `exports/Mirally.html` 均位于 `website/`，属于可重新生成的忽略产物。[网站工作流](../../.github/workflows/website.yml)在网站相关 PR 中独立构建；`main` push 确认存在网站变更后发布 Pages，手动运行仅允许从 `main` 发布。网站检查不替代产品检查，混合改动分别验证。

发布目标为 `https://lyingloong.github.io/Mirally/`。核验 Actions 部署结果，并实际访问首页、`/updates/` 和日期深链接，检查图片、字体、窄窗口与键盘操作。旧站链接的现状见[网站说明](../../website/README.md)，迁移前的验收证据见[历史验收记录](../../website/VERIFICATION.md)。

### 本地命令

DOM 与浏览器验收使用独立的[测试工具依赖](../../tools/testing/README.md)，每个新 worktree 在仓库根目录准备一次：

```powershell
npm --prefix tools/testing ci --ignore-scripts --no-audit --no-fund
node --test tests/test_test_dependencies.cjs
```

```powershell
# 产品 Python 测试
.\.venv\Scripts\python.exe -m unittest discover -s tests -v

# 记事本与桌面、微信回环链路（先构建内核）
.\.venv\Scripts\python.exe -m unittest tests.test_framework_notebook -v
node --test tests/test_framework_notebook_tools.mjs tests/test_framework_notebook_e2e.mjs

# Node/产品链路测试
node --test tests/test_*.mjs
node --test kernel/dsh/packages/mirally/mirally-product/tests/*.test.mjs
node --test kernel/dsh/packages/mirally/mirally-extensions/tests/*.test.mjs

# 独立浏览器 Edge 本机验收（需本机 Edge，headless；不随 PR 自动执行）
node --test tests/test_framework_browser_capabilities.mjs

# 构建内核、启动真实 Host、回环模型与协议子进程
.\.venv\Scripts\python.exe tools\verify_framework.py

# 固定前端来源与正式构建
npm --prefix frontend/control-ui run verify:source
npm --prefix frontend/control-ui run build

# 源码守卫：冲突标记、Python 语法、.mjs/.cjs 语法（node --check，需 Node 24+，见 README.md）与行尾空白
.\.venv\Scripts\python.exe tools\check_sources.py

# 文档相对链接与仓库内锚点
.\\.venv\\Scripts\\python.exe tools\\check_docs_links.py
# 主题文档索引覆盖：docs/README.md 与 docs/development/README.md 须各自索引主题子页
```

`tools/verify_framework.py` 不访问外部 API；它验证会话、工具、停止、重启、Skill、脚本产物、MCP 协议、原生插件、微信回环和主动入箱等链路。浏览器验收使用本机 Edge，独立 `playwright-core` 包不下载浏览器；可通过 `MIRALLY_PLAYWRIGHT` 显式选择模块或路径。相对路径基于仓库根目录，与执行时工作目录无关。独立浏览器读取的边界回归（正文按 `offset` 加 `text_version` 分页、文本/元素截断标记、同 URL 正文被改写后续读回到开头）与点击、填写的确认前目标解析（唯一匹配给出可读标识、无匹配、多匹配、非法 selector、无已打开页面、非法地址）在 `tests/test_framework_browser_lifecycle.mjs` 用假页面对象纯离线驱动，已入 PR Node 离线清单；`tests/test_framework_browser_capabilities.mjs` 覆盖本机长页面渲染后读取、续读与页面自行改写正文，并核对真实确认详情里的目标标识与确认前失败提示，需装有 Edge 的本机单独验收。

未来 schema 启动拒绝由 `tests.test_framework_worker_protocol`、`tests.test_framework_lifecycle` 和 `node --test tests/test_framework_sidecar_startup.mjs` 离线验证。真实降级安装包和非 Windows 启动器另行验收。

完整 Python 套件依赖可写的临时目录；同一 `TEMP` 目录残留旧数据时，个别记忆/观察分页用例可能报与本改动无关的失败。重跑前换用新的可写临时目录（例如 `$env:TEMP` 指向仓库内 gitignored 的空目录）即可复现全绿；CI runner 使用真实 Temp，不需要此覆盖。

验证产物统一写到 `output/tmp/<工具或开发点>/<运行标识>/`。保留 `output/agent-workflow/` 的本机开发状态。仓库根如有未被忽略的 `tmp*` 条目，用只读检查确认：

```powershell
.\.venv\Scripts\python.exe tools\check_local_artifacts.py
```

`check_local_artifacts.py` 只报告仓库根的 `tmp*` 条目。退出码 `0` 表示干净，`1` 表示有未忽略的条目，`2` 表示不是仓库根。要检查 `output/tmp/` 下过期的运行目录，可执行 `tools/check_cleanup_local_artifacts.py` 预览。该命令只有显式加 `--apply` 才清理符合条件的目录。

```powershell
# 对显式 --test-mode --home 的隔离宿主，GUI 顺序运行
node tools/verify_framework_browser.mjs <隔离home/runtime.json>
node tools/verify_framework_experience.mjs <隔离home/runtime.json>
node tools/verify_framework_product_pages.mjs <隔离home/runtime.json>
node tools/verify_framework_mobile_browser.mjs <隔离home/runtime.json>
node tools/verify_framework_weixin_browser.mjs <隔离home/runtime.json>

# 原生窗口、托盘、伙伴与退出
.\.venv\Scripts\python.exe tools\verify_framework_shell.py
.\.venv\Scripts\python.exe tools\verify_framework_shell.py --close-exit
.\.venv\Scripts\python.exe tools\verify_framework_shell.py --page-quit --reuse-host
.\.venv\Scripts\python.exe tools\verify_framework_desktop_observation.py --require-image
```

手机网页脚本以隔离宿主的 `runtime.json` 为入口。它创建合成会话、从桌面配对手机、验证消息往返和设备偏好，再撤销本次配对。默认把截图写到 `output/tmp/verify-framework-mobile-browser/`。

`--test-mode` 必须同时指定独立 `--home`，用于确定性 UI 测试，不是生产失败回退。

## 已验证范围

| 范围 | 主要证据与说明 |
| --- | --- |
| 产品状态与会话 | 命令去重、停止、冷重启、会话元数据、分叉、模型选择、历史材料投影和归档只读 |
| 原生 DSH 继承 | 完整 base 组合、原生文件/命令/沙箱、压缩、子代理、计划、问题、todo/goal/workflow 挂载 |
| 模型链路 | 本地回环协议、Chat/Responses/Anthropic 适配、推理档位、图片附件、工具续轮；DeepSeek 官方连接另做过一次隔离实测 |
| 微信与日历 | 隔离 iLink、真实 DSH、本地模型：助理/直接会话、委托、编号选择、问题回答、日程与提醒投递、定时执行权限 |
| 手机网页 | 一次性配对、受限 RPC、会话与偏好、设备撤销；headless Edge 覆盖桌面/手机窄屏 |
| 活动与记忆 | 采集器、真实 UIA/WGC/OCR fixture、知识投影、事件视图、历史浏览器、记忆召回与纠正 |
| 扩展 | 纯说明 Skill、资源 Skill、脚本确认与指纹、MCP 全部接入面、可信插件启停 |
| 桌面 | WebView2 原生裁剪、命中区域、最小化/托盘、伙伴交互、关闭与明确退出；真实窗口顺序运行 |
| Windows 控件操作 | 在测试窗口用真实 UIA 检查编号、标注图、填值回读、按钮效果及失效目标；窗口列表只含 DWM 确认显示的窗口，cloaked 过滤、单窗口确认不了时的拒绝，以及「查询全部失败才报错、确认无可见窗口才正常为空」由离线用例覆盖，cloak 往返、拒绝文案与这两种列表结果在自建窗口实测。会话审批与来源用隔离测试验证 |
| 前端 | 固定来源逐文件校验、正式构建、浏览器模块 import 检查、主要产品页面与窄屏 |

最近一批完整记录集中在 2026-10-29 的微信、日历和定时能力；2026-10-31 的会话中心重构（移除工作 owner、通用后台作业、摘要）以对应提交的隔离测试和实际页面检查为准，本文不重复抄录每次数量。

## 未覆盖

- **安装**：没有已签名安装包，也没有在全新 Windows 机器上完成安装演练；不同目录、空格/中文路径、工作目录变化仍需按机器验证。
- **真实外部模型**：除一次 DeepSeek 官方连接实测外，未对所有供应商、模型、代理和长期成本做验收；模型质量与任务成功率不能由短用例保证。
- **真实微信**：当前用户完成过扫码和一次文字往返；媒体格式、长期主动发送、平台限流、断线恢复和多账号差异仍需实机验证。
- **桌面环境**：多显示器、混合 DPI、RDP、锁屏/UAC、不同捕获驱动和长时间采集未完整覆盖。
- **桌面动作**：第三方应用的 UIA 控件支持率、混合 DPI、长期使用和真实微信操作需要单独验收。当前支持可定位控件的按钮触发与填值。
- **语音**：真实麦克风、系统权限、微信语音编码、本地 Whisper 模型和不同设备兼容性仍需实测。
- **手机远程**：私人 HTTPS 转发、公网可达性、实体手机长期使用和跨网络恢复未验证。
- **长期运行**：长时间后台模型预算、内存/磁盘增长、崩溃恢复和主动联系质量没有完整长周期数据。
- **未实现能力**：QQ、邮件推送、跨设备同步、外部日历同步、完整语音回复、插件市场等不在当前验收范围。

## 记录方式

新功能或修复的验证说明应写明：改了什么、如何复现、使用什么隔离环境、实际观察到什么、哪些没有验证。不要把规划、mock 测试、页面截图或构建通过写成完整体验已验收；真实账号、桌面和外部服务的副作用需在任务授权内单独记录。
