# TavernFlow · 酒馆轻载

面向 SillyTavern 1.18.0 和 TauriTavern 2.2.0 Canary 的移动端渲染研究。目前仓库只有可复跑的测试和源码分析，安装版 1.0 尚未发布。

目标构建的公开 ChatSurface 接口管理由扩展自己声明的运行时。它没有委托其他扩展管理酒馆助手现有 iframe 的接口。关闭 TT 原生虚拟化时，JS-Slash-Runner 走自己的静态渲染路径。此时独立扩展无法通过公开接口接管其 iframe 创建、调度或释放。

对照实验运行目标构建的真实 RuntimeAdmission 与 ResourceLease。它验证分帧授予和限制活跃 iframe 数确实可以减少浏览器资源占用，同时验证撤销有状态 iframe 会使交互状态丢失。原生机制的对照结果不能当作 TavernFlow 的扩展收益。

[源码研究及兼容说明](docs/research.md) · [对照结果及测量口径](docs/results.md)

## 复跑

使用 Node.js 24。测试启动本地静态服务器，下载固定提交的公开 TT 源码，用合成内容运行 Chromium 或 Linux WebKit。测试页面的网络请求限制在本地服务器。

```sh
npm ci
npx playwright install chromium
npm run benchmark

# 可选，在 Linux WebKit 复跑
npx playwright install webkit
BENCH_BROWSER=webkit BENCH_OUTPUT=results.local.json npm run benchmark
```

默认每组运行三次，结果写入 `results.local.json`。可指定 `BENCH_REPS`、`CPU_RATE`、`CHROMIUM_PATH` 和 `BENCH_OUTPUT`。离线复跑时可用 `TT_SOURCE` 指向已下载的精确提交源码。GitHub Actions 在 Chromium 和 Linux WebKit 上对每种场景各运行一次，时序数据随运行保留，断言针对行为和资源数量。

## 许可证

本仓库的测试代码采用 MIT。测试按需获取并直接运行原版 TauriTavern 模块，源码由上游提供并继续适用 AGPL-3.0。有关其他上游分析对象及许可证，见源码研究。
