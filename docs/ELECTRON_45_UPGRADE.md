# Electron 22 → 45 升级记录

本文件记录把本仓库桌面端从 Electron 22 升级到 Electron 45 的改动与验证情况。
升级参照 `electron45` 分支已完成的实践，**只迁移与桌面运行时升级相关的内容**
（不包含该分支上的 DSH / 邮件 / 打包裁剪等业务改动）。

当前分支 `master-electron45` 是从 `master` 遴选（cherry-pick）上述升级提交得到的，
代码主体与 `poc/aiwork` 分支的升级一致；因为 master 的登录页拖拽布局更新过，
`LoginPage.vue` 的适配方式与 poc 分支不同，见第 3 节。

## 目标与版本

| 项 | 版本 |
|---|---|
| Electron | 45.3.4（Chromium 156.0.8078.100 / Node 24.22.3 / V8 15.6 / ABI 150） |
| electron-builder | 26.18.0 |
| 开发/编译/打包 Node（`nvm use`） | 22.23.3（最低 `>=22.12`，见下） |
| 构建 webpack | 5.91.0（与 vue-cli 插件统一），terser-webpack-plugin 5.6.1 |
| @achrinza/node-ipc | 9.2.10（override，避免 Node 22 下 EBADENGINE 警告） |

### 构建 Node 与 Electron 运行时 Node 是两回事

- **编译/打包用哪个 Node**：`22.23.3`（本仓库 `.nvmrc` 已从过时的 `18` 更新为 `22.23.3`）。
  硬性下限来自 `electron@45` / `@electron/rebuild@4` 的 `engines: >=22.12.0` 和
  `node-gyp@12`（`^20.17.0 || >=22.9.0`）；Node 18 会在这个组合下失败。Node 24
  也满足 engines，但参考分支和本次验证都是用 Node 22.23.3，建议保持一致。
- **Electron 45 内置的 Node（主进程运行时代码用）**：Node 24.22.3、ABI 150。
  主进程/原生模块的代码与 ABI 以它为准，与编译时用的 Node 版本无关。
- 原生模块（`electron-clipboard-ex`）由 `electron-builder install-app-deps` 按
  Electron 45 的头文件重编，用的是「编译 Node + Electron 的 ABI」，不是编译 Node 的 ABI；
  `marswrapper.node` 是 N-API，无需按新 Electron 重编。

## 代码迁移

### 1. 自定义协议：旧 API → `protocol.handle`

Electron 25+ 弃用并移除 `registerFileProtocol` / `registerBufferProtocol` 等旧协议 API。

- `src/createProtocol.js`：`app://` 静态资源改用 `protocol.handle` +
  `net.fetch(pathToFileURL(file), {bypassCustomProtocolHandlers: true})`，保留流式/Range。
- `src/background.js`：`local-resource://` 与 `file://` 同样迁移到 `protocol.handle`；
  响应统一补 `Access-Control-Allow-Origin: *`（`withCorsHeaders`），否则 Electron 45 下
  字体、媒体等子资源会被 CORS 拦截。
- `protocol.registerSchemesAsPrivileged` 的 `app` scheme 增加
  `corsEnabled / supportFetchAPI / stream` 权限；`supportFetchAPI` 原本已有（贴纸包 fetch）。
- **额外修复（实测发现，参考分支未覆盖）**：`local-resource` scheme 也要在
  `registerSchemesAsPrivileged` 里登记（`secure / supportFetchAPI / corsEnabled / stream`）。
  迁移到 `protocol.handle` 后，未登记权限的自定义 scheme 加载 `<audio>/<video>` 会直接报
  `MediaError 4（MEDIA_ERR_SRC_NOT_SUPPORTED）`：本地视频发缩略图、本地媒体播放都会失败
  （图片 `<img>` 不受影响，所以容易漏测）。登记后图片、音频、视频均正常（已用
  打包产物 + CDP 实测）。保持非 `standard`，避免 Windows 盘符路径被 URL 规范化破坏。

### 2. 移除/调整已废弃的 API

- 删除 `webPreferences.nativeWindowOpen`（Electron 22 起该选项已无效，45 不再接受）。
- `getMediaSourceId` IPC 中删除 `BrowserWindow.fromBrowserView` 兜底（该 API 已不适用于
  新版本；主窗口/窗口级采集回退到主窗口即可）。
- 主进程 `import * as os from 'node:os'` 改回 `import * as os from 'os'`
  （主进程由 webpack 5 编译，`node:` 前缀会干扰解析）。

### 3. 窗口拖拽区域（Chromium 156 的 app-region 级联变化）

Chromium 156（Electron 44+）起 `app-region` 变为**继承属性**，且根节点上的 no-drag 会被
当成覆盖整个窗口的 no-drag 区域。原来 `global.css` 里 `* { -webkit-app-region: no-drag }`
会让 Electron 算出 0 个可拖拽矩形，登录页/主界面拖不动窗口。

- `src/style/global.css`：去掉全局 `*` 上的 no-drag（本分支基于 master，原来是
  `*:where(:not(#wf-watermark)) { -webkit-app-region: no-drag }`）；改为只对可交互元素
  （`button/input/textarea/select/a/img/[contenteditable]/[role=button]/.i-button-wrapper`）
  显式声明 no-drag；新增 Windows/Linux 下禁用「会话标题栏/空会话」全宽拖拽的规则。
  水印浮层 `#wf-watermark` 是 `pointer-events:none` 且不再声明 app-region，
  不会像原来那样擦掉下层拖拽区。
- `src/ui/main/LoginPage.vue`：本分支登录页整块 `.login-container` 是拖拽容器，Electron 44+
  子元素会继承 drag，因此给可点击的 `.qr-container` / `.tip`（切换登录方式、注册）/
  `.diagnose`（开发诊断）和二维码图片显式补 `app-region: no-drag`，`.drag-area` 补标准
  `app-region: drag`。（poc/aiwork 分支的旧版布局对应的是「顶部拖拽条 z-index:-1 收不到
  命中」的修法，两个分支不完全相同。）
- `src/ui/main/HomePage.vue`：侧边栏整体 drag 后，`.i-button-wrapper` 显式 no-drag，否则
  侧边栏按钮点击会被窗口拖动吃掉。
- `src/ui/main/conversation/ConversationView.vue`：空会话区域、会话标题栏可拖拽窗口，
  标题/在线状态/操作按钮显式 no-drag；Windows/Linux 上按平台规则关闭全宽拖拽，
  避免盖住右上角自绘的最小化/最大化/关闭按钮。
- `src/App.vue`：Electron 下给 `<html>` 设置 `data-platform`，供上面的平台区分规则使用。
- `src/ui/main/search/SearchResultView.vue`：搜索结果浮层挂在拖拽容器（搜索框）下面，
  显式 no-drag，避免继承 drag 后搜索结果点不动（这是本次升级额外发现的点）。
- `src/style/global.css`（全屏浮层统一 no-drag）：Electron 44+ 的 app-region 是
  「所有 drag 矩形并集 − 所有 no-drag 矩形」，**与 DOM 层级/z-index 无关**。任何盖在
  拖拽区上的全屏浮层/弹窗遮罩，如果根节点不声明 no-drag，在浮层上按下鼠标会被当成
  拖动整个窗口（典型问题：验证码登录的滑动验证**滑块拖不动、反而把窗口拖走**；
  弹窗遮罩点击关闭失效）。已在 global.css 里对 `.slide-verify-overlay`、`.vm--overlay`、
  `.large-text-overlay`、`.dialog-overlay`、`.sub-window-mask`、`.lock-screen-container`、
  `.cool-lightbox` 等根类统一声明 no-drag；**新增全屏浮层时要把根类名加进该列表**，
  否则在登录页（整块 `.login-container` 是 drag 容器）上会重现该问题。

  验证方式：用 `ELECTRON_DEBUG_DRAGGABLE_REGIONS=1`（仅 `app.isPackaged=false` 生效）
  启动源码版应用，日志的 `hit-test region ... rect(s)` 显示登录页 10 rect(s)；
  滑动验证弹层打开后应变为 0 rect(s)（否则就是整个窗口都可拖拽）。

### 4. 构建链

- `devDependencies` 增加 `electron-builder@^26.18.0`、`terser-webpack-plugin@^5.3.10`，
  Electron 升到 `^45.3.4`。
- `overrides` 固定 `electron-builder / webpack(5.91.0) / terser-webpack-plugin /
  @achrinza/node-ipc(9.2.10)`，避免 `@matthijsburgh/vue-cli-plugin-electron-builder`
  自带的 webpack 4 与根 webpack 5 混用导致
  `The 'compilation' argument must be an instance of Compilation`。
- `marswrapper.node` 是 N-API 原生模块，无需按新 Electron 重编；
  `electron-clipboard-ex` 也带 prebuilds（N-API）。打包阶段已关闭 native 重编
  （`npmRebuild: false`），原因与 universal 合并的处理见下一节。
- Electron 45 的 npm 包改为**首次运行/构建时懒下载二进制**（`install-electron`），
  `npm install` 不再自动下载 `dist`；国内环境可设置
  `ELECTRON_MIRROR=https://npmmirror.com/mirrors/electron/` 后执行
  `npx install-electron` 或直接启动应用触发下载。

### 5. macOS universal 打包（lipo "same architectures" 失败）

Electron 45 + electron-builder 26 下，默认的 macOS universal 打包（`npm run package`）
会在合并 x64/arm64 两个包时失败：

```
lipo ... electron-clipboard-ex/build/Release/bindings.node ...
lipo: same architectures (arm64) found in '...' and '...'
```

原因链：

1. `electron-clipboard-ex` 是 N-API 模块，自带 `prebuilds/darwin-x64` 与
   `prebuilds/darwin-arm64` 的预编译产物；
2. `@electron/rebuild@4` 的 prebuildify 检测对 arm64 找的是 `node.napi.armv8.node`，
   而该包实际文件名是 `node.napi.arm64` 目录下的 `node.napi.node`，导致 **arm64 阶段
   误走 node-gyp 重编**，在 `build/Release/bindings.node` 生成主机架构（arm64）的二进制；
3. electron-builder 的 universal 流程是「x64 打包 → arm64 打包 → 合并」，该
   `build/Release` 会被同时打进两个包，`@electron/universal` 用 `lipo` 合并时两边都是
   arm64，报 `same architectures`。

修复（`vue.config.js` 的 `builderOptions`）：

- `npmRebuild: false`：本项目没有必须按 Electron ABI 重编的 native npm 依赖
  （`electron-clipboard-ex` 是 N-API，`marswrapper.node` 是外部拷入的 universal 二进制），
  打包阶段不做 native 重编；
- `files` 增加 `"!**/node_modules/electron-clipboard-ex/build/**"`：排除本地
  `npm install`（postinstall 的 `install-app-deps`）可能留下的重编产物，运行时
  `node-gyp-build` 会回退到 prebuilds，按架构各取所需；
- `mac.x64ArchFiles` 覆盖 `electron-clipboard-ex/prebuilds` 与
  `node-screenshots-*`：这些 Mach-O 文件在 x64/arm64 两个包里完全相同（同架构同 SHA），
  声明后跳过 lipo，保留 x64 包里的对应文件（各自都是正确的单架构预编译产物）。

已验证：`vue-cli-service electron:build --universal --dir` 成功；产物主程序与
Electron Framework 均为 `x86_64 arm64`；arm64 启动冒烟通过；从产物中
`require('electron-clipboard-ex')` 正常加载（使用 prebuilds）。

> 注意：以后若引入必须按 Electron ABI 重编的 native 依赖，需要重新评估
> `npmRebuild: false` 与 `x64ArchFiles` 配置。

## 已适配的 Electron 45 行为变化（须知）

- **屏幕采集**：`getUserMedia` 的 `chromeMediaSource: 'desktop'` 不再接受 WebContents
  类型的 source id（会报 Invalid state）。抓取窗口/标签页需要改 `chromeMediaSource: 'tab'`
  或主进程 `session.setDisplayMediaRequestHandler`。会议/屏幕共享相关代码在 vendored
  音视频 SDK 内，需要真机回归。
- **clipboard**：Electron 45 起 renderer 进程不再能访问 `clipboard` 模块，主进程
  `clipboard` 读接口（`readImage` 等）已移除、`readText/writeText` 改为 Promise。
  本仓库 renderer 已使用 `navigator.clipboard`；主进程仅 `FILE_PASTE` 里还有
  `clipboard.readImage()`，而该分支在 `MessageInputView.vue` 中该路径被
  `isElectron() && false` 关闭（死代码），运行时不会触发。若后续重新启用「粘贴剪贴板图片」，
  需改用 `clipboard.read()`（async）。
- **沙箱 preload**：Electron 45 移除了 sandboxed preload 里的 `events/timers/url` shim 与
  `Buffer/setImmediate` 全局。本仓库主窗口与工作台 webview 均为
  `nodeIntegration: true`（sandbox: false），不受影响。
- **32 位平台**：Electron 45 不再发布 Windows ia32 / Linux armv7l 预编译产物，
  `cross-package-win32`（ia32）在 45 上无法打包；如确有 32 位 Windows 需求需留在 Electron 22
  或自行编译。macOS 最低支持提升到 13 (Ventura)。
- **`window.open()` 子窗口**：无沙箱窗口弹出的子窗口默认进入独立沙箱进程；本仓库对外部链接
  由 `setWindowOpenHandler` 直接 `deny` 后交给系统浏览器打开，不受影响。

## 验证清单

本机（macOS arm64、unsigned、无业务服务连通）已完成：

- [x] `npm install`（含 overrides）依赖解析通过；`npx install-electron` 下载 Electron 45.3.4 二进制
- [x] `electron-builder install-app-deps` 按 Electron 45.3.4 重编 `electron-clipboard-ex` 成功
- [x] mac 签名优化：产物 730 个“二进制”文件过滤到 35 个，`--timestamp=none` 下
      直接调用 `@electron/osx-sign` 签名 universal 包耗时 **3.8s**，`codesign --verify
      --deep --strict` 通过（详见 [MAC_SIGNING.md](MAC_SIGNING.md)）
- [x] 主进程/渲染进程 webpack 5 编译通过（含 terser，无 webpack4/5 混用报错）
- [x] `vue-cli-service electron:build`（`--dir --arm64`，unsigned）打包成功，产物可启动
- [x] macOS universal 打包（`--universal --dir`，unsigned）成功，主程序/Electron Framework
      均为 `x86_64 arm64`；产物可从 `app.asar.unpacked` 正常加载 `electron-clipboard-ex`
      （prebuilds），arm64 启动冒烟通过
- [x] 主窗口加载 `app://./index.html`（CDP 实测 URL、`process.versions.electron=45.3.4`）
- [x] Vue 挂载、登录页渲染完整；`app://` fetch 200、字体资源 200 且带
      `Access-Control-Allow-Origin: *`
- [x] 登录页 `.drag-area` 计算样式 `app-region: drag`、`z-index: 1`；普通元素为 `none`
      （全局 no-drag 已移除，未污染继承）
- [x] 拖拽区实测（`ELECTRON_DEBUG_DRAGGABLE_REGIONS=1`）：登录页 `10 rect(s)`；
      滑动验证弹层（`.slide-verify-overlay`）打开后 `0 rect(s)`，此时在滑块上
      mousedown/mousemove 能正常拖动滑块（不会被当成拖动窗口）
- [x] 渲染进程点击事件正常（CDP 点击「使用密码/验证码登录」后密码表单正确渲染）
- [x] `file://` 协议正常（electron-screenshots 的 `file://.../electron.html` 页面成功加载）
- [x] `local-resource://` 图片 `<img>` 加载正常、音频 `canplay/readyState=4/可 seek`、
      fetch 200 + CORS 头
- [x] 无业务服务连通时启动无 JS 崩溃（二维码登录失败属环境无法访问 app-server，
      与升级无关）

仍需在具备业务服务的环境/真机回归：

- [ ] 登录、多账号切换、消息收发（含 line0/line2）、图片/文件/语音/视频消息
- [ ] 会话列表置顶/免打扰、搜索、@提及、群操作、设置保存
- [ ] 截图窗口交互、托盘/关闭行为、通知、自动更新
- [ ] 开放平台工作台 webview（preload 桥接、新标签页、外链）
- [ ] 屏幕共享/会议共享窗口（见上方已知问题）
- [ ] `npm run package` 正式产物 + 签名/公证构建单独回归

## 已知遗留 / 后续

1. 屏幕共享的 `chromeMediaSource: 'desktop' → 'tab'` / `setDisplayMediaRequestHandler`
   迁移需要真机回归后处理（代码在 vendored `avenginekit` 内）。
2. `FILE_PASTE` 剪贴板读图逻辑（当前为死代码）在 Electron 46 之前需改为异步
   `clipboard.read()`；Electron 45 已移除同步读图 API。
3. Windows ia32 / Linux armv7l 打包目标需要与产品确认是否放弃。
4. `.github/workflows/github-actions-package.yml` 仍是 `macos-11` runner + Node 14.18.x
   + `npm install node-gyp@8`，无法构建 Electron 45（runner 已下线、Node 低于
   engines 下限、lockfile v3 也不被 npm 6 支持）。CI 打包需要单独升级：
   runner 改 `macos-14`（或更新的 macOS）、Node 22、`actions/setup-node@v4` /
   `actions/upload-artifact@v4`，去掉 node-gyp 覆盖，并移除 Electron 45 已不支持的
   `cross-package-win32`（ia32）步骤。
