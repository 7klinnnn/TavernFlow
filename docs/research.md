# 源码研究与兼容边界

## TauriTavern 2.2.0 Canary

- TT 构建 `223be954afa7` 的流式正文经过 `messageFormatting`、流式节流和 HTML 提交判定。相同 HTML 在部分非终稿情况下已有写入跳过逻辑。最终正文提交后，该构建顺序等待 `MESSAGE_RECEIVED` 和 `CHARACTER_MESSAGE_RENDERED`，之后才走生成 checkpoint。这段等待顺序是前端卡住可能影响保存的具体路径。生成事件也供脚本和变量更新使用，改变监听器顺序或提前保存会改变语义。[目标构建 script.js](https://github.com/Darkatse/TauriTavern/blob/223be954afa7b60c8637a44a43319524a185ea11/src/script.js) · [EventEmitter](https://github.com/Darkatse/TauriTavern/blob/223be954afa7b60c8637a44a43319524a185ea11/src/lib/eventemitter.js)
- 关闭原生虚拟化时仍可启用宿主 Embedded Runtime 的静态兼容模式。`auto` 在移动 UA 会选择 `mobile-safe`，有活跃和软停车两套预算。消息 HTML 事务会尝试保留前端源码序列相同的 wrapper。DOM wrapper 身份与 iframe document 是否存活需要分别验证。面板运行时和未纳入适配的渲染器不受这套托管机制覆盖。[Embedded Runtime](https://github.com/Darkatse/TauriTavern/blob/223be954afa7b60c8637a44a43319524a185ea11/docs/CurrentState/EmbeddedRuntime.md)
- ChatSurface v1 暴露 `protocolVersion`、`isManagedOwnershipRequired()` 和 `registerParticipant()`。注册须在首次投影前完成，参与者只可申请自己在 detached content 中声明的 source。公开接口没有转移既有 iframe 所有权、配置原生运行时预算、重排其他参与者或运行时热注销的方法。内部 RuntimeAdmission 会分帧 grant，ResourceLease 同步 abort 和清理属于该生命周期的资源。[ChatSurface v1](https://github.com/Darkatse/TauriTavern/blob/223be954afa7b60c8637a44a43319524a185ea11/docs/API/ChatSurface.md)
- 该构建里 bounded layout 只接受直接楼层、虚拟占位和 `.style-pins`。其余直接子节点可触发 `unknown direct child`，错误本身不能确定是哪一个扩展造成的。新快照调整了外部节点处理和内容预备，并将流式写入改为按正文块更新。它们位于宿主写入路径内部，旧版的扩展事件无法获得同样的写入控制权。[旧版 DOM 适配器](https://github.com/Darkatse/TauriTavern/blob/223be954afa7b60c8637a44a43319524a185ea11/src/tauri/main/adapters/chat-surface/chat-dom-adapter.js) · [新快照 script.js](https://github.com/Darkatse/TauriTavern/blob/9e19cdfae3044ec95ca99b84e220abb5d3ca37d7/src/script.js)

## 酒馆助手

- 两个上游快照都有对 TT ChatSurface 的能力检测。静态分支监听聊天载入、楼层渲染、编辑更新、切换回复和加载历史等事件。受影响楼层会重新收集符合条件的 `pre` 并按条件替换 Vue Teleport 运行时。即使流式渲染关闭，终稿仍可触发这些监听器。仅凭事件数量不能推断每次都会重建或认定哪些正则重复执行。
- iframe 由酒馆助手创建，带有 `loading="lazy"`；内容通过 `srcdoc` 或 Blob URL 装载。iframe 内通过 `ResizeObserver` 请求测量高度并写回父页面，每帧至多测量一次。重复安装原生 lazy 属性不会接管这条链路。JSR 自己的 managed participant 才能声明 source 并在回收时卸载自己的 Vue 实例。
- 上游源码能力不能用来推断某台手机上已装版本或某个设置条目对应的扩展正在运行。静态路径的实际挂载次数仍需从实机事件或渲染记录确认。[Darkatse / JS-Slash-Runner 快照](https://github.com/Darkatse/JS-Slash-Runner/tree/98ebd43af2afc590c6c9f9a5c68918a3e90ae551/src) · [N0VI028 / JS-Slash-Runner 快照](https://github.com/N0VI028/JS-Slash-Runner/tree/326fb95b5dad16594e8f39bdafe325ee59fbb64f/src)

## SillyTavern 与 iOS

- SillyTavern 1.18.0 的扩展管理器以仓库根目录的 `manifest.json` 发现第三方扩展；`SillyTavern.getContext()` 提供 `eventSource`、事件类型和聊天上下文。生成拦截器面向发送给模型的上下文。它不提供拦截终稿格式化、替换酒馆助手监听器或重排 DOM 提交的扩展契约。改变发送上下文不能算渲染优化。[扩展加载器](https://github.com/SillyTavern/SillyTavern/blob/51ad27fb86d39a3daca3adaa970375c9670c12df/public/scripts/extensions.js) · [ST 1.18.0 生成管线](https://github.com/SillyTavern/SillyTavern/blob/51ad27fb86d39a3daca3adaa970375c9670c12df/public/script.js)
- iOS 挂起和 WebContent 进程终止分别由操作系统和原生 WKWebView 管理。WebContent 终止回调属于原生 `WKNavigationDelegate`；JavaScript 扩展无法替它完成进程重建。音频能继续并不等于非音频的生成处理、前端变量更新和最终聊天持久化都有后台时限保证。[Apple UIKit 后台执行](https://developer.apple.com/documentation/uikit/extending-your-app-s-background-execution-time) · [Apple WKNavigationDelegate](https://developer.apple.com/documentation/webkit/wknavigationdelegate/webviewwebcontentprocessdidterminate(_:))

## 发布判定

| 提案 | 证据与判定 |
| --- | --- |
| 拆分既有酒馆助手终稿渲染 | 静态模式的渲染器是事件消费者，公开事件无第三方排队或合并契约。 |
| 限制或复用历史 iframe | 原生 admission 的资源上限有浏览器对照数据，撤销有状态 fixture 后交互计数归零。以独立扩展管理现有 iframe 会越过其生命周期边界。 |
| 用公开事件去重正则或聊天更新 | 事件没有仅执行必要变量逻辑而跳过重复 UI 的语义，无法安全消重。 |
| 后台生成保护 | 终稿保存属于宿主流程。本地备份只是对已接收数据的辅助恢复，也依赖浏览器活着，当前未纳入。 |

## 来源版权

TauriTavern 和 SillyTavern 的所审阅快照使用 GNU AGPL v3。Darkatse 的 JS-Slash-Runner 分支快照标注 Aladdin Free Public License 9，N0VI028 的快照标注 PolyForm Noncommercial 1.0.0。此仓库未分发上游源码、打包文件或素材。浏览器测试使用运行时获取的未修改 TT 源码。
