# 前端页面与导航

更新：2026-12-03，Asia/Shanghai。状态：现行。相关实现：`frontend/control-ui/`、`mirally/framework_ui/`。

前端由 Mirally 维护，沿用原有的布局、主题、动画和伙伴体验。第三方源码、许可证和固定提交见[前端来源](../../frontend/control-ui/UPSTREAM.md)。

## 页面

| 入口 | 内容与数据来源 |
| --- | --- |
| 对话 / 快捷开始 | 流式 Markdown、材料、工具详情、历史和成果；请求进入同一 DSH Session。原准备页保留为快捷开始，不建立独立工作 |
| 消息 `/inbox` | 产品收件箱中的提醒与主动联系；主动联系标出类型并折叠显示联系依据，已撤回的联系不显示正文与依据；明确标记已读，可回到原会话 |
| 提醒 `/reminders` | 创建、查看、取消本机提醒，显示本地时间与实际状态 |
| 日历 | 日程与关联提醒的列表、编辑、取消和回到关联会话 |
| 活动 `/activity` | 活动采集状态、范围确认、暂停/恢复、历史浏览入口 |
| 记忆 `/memory` | 来源/类型/状态/日期筛选、正文分页、明确创建与纠正 |
| 扩展 `/plugins` | Skill、MCP、可信插件的配置与启停，展示真实工具/资源/模板/提示目录 |
| 设置 | 通用、我的偏好、模型连接、主动联系、关于；消息渠道是独立页面 |
| 手机 `/mobile` | 独立受限页面，默认显示会话；见[消息渠道](channels.md) |

内部保留少量原路由 ID 以兼容已有壳和组件，例如 `custodian` 对应消息、`cron` 对应提醒、`settings` 对应通用。产品 URL 和可见名称使用 Mirally 语义。导航只提供 Mirally 已接入的页面和操作。

## 高频操作与页面层级

- 侧栏以文字显示“新对话”，沿用现有导航、快捷键与权限准入；新对话仍使用链接语义。设置通过底部“我的 Mirally”菜单进入，不再独立占用侧栏一行。
- 默认 Mirally 明暗主题以统一中性色阶组织画布、侧栏、菜单、文字与边界，去除背景纹理；明亮主题用白色与浅灰区分层次，暗色主题使用对应深灰层次，蓝色用于交互重点。普通对话输入区使用不透明表面，普通用户消息气泡使用中性色；显式发送者身份 tint、录音与焦点等状态、系统强制颜色模式及其他可选主题保留。
- 桌面对话输入使用 14px 正文级字号，随文字大小设置缩放，触屏最低 16px。
- 欢迎页的建议只在草稿为空时填入输入框并聚焦，不自动发送；点击时读取最新草稿，已有输入（包括空白）不被覆盖。输入过程中保留建议区，不再用折叠动画改变输入框位置。
- 模型连接先呈现服务、模型与凭据等连接信息，模型参数通过原生折叠区展开；保存连接、分配用途和检查连接分别保留入口。编辑模型列表中的草稿时禁用会替换该草稿的连接切换和编辑操作。
- 网页研究与工作区文字写入使用复选框，与授权目录和网页连接一同保存；勾选表示待保存选择。首次读取失败时提供重试，不显示未确认的可编辑权限；保存后的重新读取也成功才显示保存反馈。
- 消息、提醒与日程列表刷新期间继续显示上次成功读取的内容，失败或返回不完整数据时保留该份内容并显示错误；首次加载、读取失败、空列表与没有未读消息分别呈现，时区确认提示只在设置读取成功且未确认时出现。列表按消息投递或提醒标识复用行；切换页面清除旧页面内容，过期响应不能回填。日程编辑草稿绑定打开编辑时的时区，时区改变后保留未保存的标题、备注和提醒，把时间标记为待复核并阻止保存，用户确认时间或取消编辑后才继续；设置响应不完整时按读取失败处理并保留上次有效设置。

排版和控件继续使用[视觉基线](../standards/ui-visual-system.md)及既有主题、品牌和伙伴资源；这些行为改动不代表全界面已完成体验验收。

## 实现接缝

- `frontend/control-ui/ui/src/` 复用原 Lit 壳、对话和外观组件；`pages/mirally/` 维护自有内容页和产品 API。
- `ui/src/app/mirally-client.ts` 向原客户端工厂提供 Mirally HTTP/SSE 传输，把已实现操作映射到本机鉴权接口；不建立第二条会话或模型循环。
- `mirally/framework_ui/native-bridge.js` 将活动、记忆、成果等产品消息接入当前 owner；`mirally-product/src/presentation.mjs` 同源提供品牌与伙伴资源。
- 原 Context 与组件继续管理页面草稿和状态；DSH Session 保留唯一聊天事实。刷新、切换会话或重试时保留应保留的草稿、材料和焦点。
- 提醒与手动记忆的未确认表单在 `sessionStorage` 保存草稿和请求编号；刷新后重试沿用同一编号，不自动提交。成功后清空，不把它当作产品事实副本。
- 模型连接、偏好、提醒、记忆、扩展和渠道页面以产品 owner 回执为准；加载失败不展示成“没有数据”，密钥不回显。

## 来源维护

- 原组件、样式和翻译来源记录在 `upstream-files.json` 与 `locales/upstream.json`；自有维护的原文件和理由登记在 `local-changes.json`，其余源文件继续逐字节校验。
- 这是固定来源后的自主维护，不再承诺全部页面保持上游原样；许可证与第三方声明保留。
- 构建先在临时目录完成，检查浏览器模块不含未打包的裸 import，再原子发布到 `dist/`。失败保留上次成功输出并明确报错，缺少成功构建时宿主提示准备步骤。

只重建前端：

```powershell
npm --prefix frontend/control-ui ci --ignore-scripts --no-audit --no-fund
npm --prefix frontend/control-ui run verify:source
npm --prefix frontend/control-ui run build
```

## 品牌与首次状态

- 首次未配置模型页、空状态、重连/失败状态、静态与运行时图标、安装清单均使用 Mirally 品牌；页面访客复用原水獭伙伴资源。
- 产品组件、内部事件与展示文案使用 Mirally 命名。翻译在插值前应用产品文案，第三方原始目录保留来源校验。
- 输入框不提供未接入的“只读/工作区/全权”会话权限模式；旧草稿或恢复请求显式携带该模式时，在创建会话前拒绝，不悄悄降级。

## 验证

```powershell
npm --prefix frontend/control-ui run verify:source
npm --prefix frontend/control-ui run build
node --test tests/test_framework_model_onboarding_ui.mjs tests/test_framework_model_validation_ui.mjs tests/test_framework_capabilities_settings_ui.mjs tests/test_framework_messages_ui.mjs tests/test_framework_calendar_panel_ui.mjs
# 对显式 --test-mode --home 的隔离宿主，GUI 顺序运行：
node tools/verify_framework_browser.mjs <隔离home/runtime.json>
node tools/verify_framework_experience.mjs <隔离home/runtime.json>
node tools/verify_framework_messages.mjs <隔离home/runtime.json>
node tools/verify_framework_product_pages.mjs <隔离home/runtime.json>
node tools/verify_framework_mobile_browser.mjs <隔离home/runtime.json>
```

真实页面、窄窗口、放大文字、明暗主题和错误状态需实际检查；构建或 DOM 断言不能代替体验验收。
