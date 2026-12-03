# macOS 打包签名为什么慢 & 怎么调

## 现象

`npm run package` 在 macOS 上大部分时间花在 **signing** 阶段，日志停在：

```
• signing file=dist_electron/mac-universal/野火IM.app platform=darwin type=distribution identityName=... provisioningProfile=none
```

CPU/磁盘都不高，看起来像卡住；网络不好时会非常久（偶尔还会因为 codesign 超时失败）。

## 根因

1. electron-builder 用 `@electron/osx-sign` 签名，其实现是：
   - 遍历 `YourApp.app/Contents/**` 的**所有文件**；
   - 用 `isbinaryfile` 的启发式判断“像不像二进制”，像的就 `codesign` 一次
     （**不是只签 Mach-O**，`.pak` / `.png` / `.bin` / `.dat` 这类数据文件也会被签）；
   - 每个文件默认带 `--timestamp`，即**逐文件向 Apple 时间戳服务器发一次网络请求**。
2. 本项目 universal 产物实测（Electron 45.3.4）：

   | 项 | 数量 |
   |---|---|
   | App 内文件总数 | 767 |
   | `isbinaryfile` 判定为“二进制” | **730** |
   | 其中真正需要签名的 Mach-O（无扩展名可执行文件 + `.dylib` + `.node`） | **35** |

   这 730 个“二进制”里：

   | 类型 | 数量 | 说明 |
   |---|---|---|
   | `.pak` | 669 | Chromium 语言包（Electron Framework 的 Resources 里） |
   | `.png` | 10 | 图片资源 |
   | `.dylib` | 6 | **真正要签** |
   | `.bin` | 6 | V8 snapshot / ICU 数据等 |
   | `.node` | 5 | **真正要签**（含 `electron-clipboard-ex` 的 Windows 预编译产物 2 个，mac 上不加载） |
   | `.nib` | 3 | 菜单 nib 资源 |
   | `.dat` | 3 | ICU 数据 |
   | `.asar` | 1 | 资源包，不是可执行代码 |
   | `.icns` | 1 | 应用图标 |
   | 无扩展名可执行文件 | 26 | **真正要签**（Electron 主程序 / Helper / Framework 等） |

3. 所以签名耗时 ≈ 730 次 codesign × 每次一次时间戳网络请求（网络慢时更长），
   和 App 体积关系不大，主要是「文件数 × 网络往返」。

## 已做的修复（`vue.config.js` 的 `mac`）

### 1. 扩大 `mac.signIgnore`

只保留真正需要签名的 Mach-O（`.node` / `.dylib` / `.so` / 无扩展名可执行文件），
其余按扩展名/目录排除：

```js
signIgnore: [
  // 纯数据 / 跨平台二进制：mac 上不需要签名（.dylib/.so/.node 和可执行文件不在其中，必须保留签名）
  ".*\\.(?:pak|bin|dat|wasm|trie|blob|rdb|a|lib|exe|dll|pdb|nib|png|jpe?g|gif|webp|avif|icns|woff2?|ttf|otf|eot|svgz?|pdf|zip|gz|br|map)$",
  // asar 是资源包，不是可执行代码
  ".*/Contents/Resources/app\\.asar$",
  // extraResources 里是图标、证书等数据
  ".*extraResources/.*",
  // electron-clipboard-ex 里给 Windows/Linux 的预编译产物，mac 上不会加载
  ".*node_modules/electron-clipboard-ex/prebuilds/(?:win32|linux)-.*"
]
```

效果（对本项目 universal 产物实测模拟）：**需签名文件 730 → 35**。
注意 `.node` / `.dylib` / `.so` 以及无扩展名可执行文件**不能**被排除，否则签名不完整。

### 2. 默认关闭逐文件时间戳

```js
mac: {
  // 本地/内部分发：不请求 Apple 时间戳（--timestamp=none）
  timestamp: process.env.CSC_TIMESTAMP === 'required' ? undefined : 'none',
}
```

- 默认 `--timestamp=none`：codesign 只做本地签名，不再每个文件走一次网络；
- 需要 **公证 / Developer ID 正式分发** 时用：

  ```bash
  CSC_TIMESTAMP=required npm run package
  ```

  恢复逐文件 `--timestamp`（Apple 安全时间戳）。

> 不带时间戳的签名在证书有效期内仍可正常安装运行，只是不能用于公证；
> 证书过期后已安装旧包的签名校验会受影响，所以正式发布请用 `CSC_TIMESTAMP=required`。
> 另外，用户日志里的 identity 是 `Apple Development: ...`，内部分发够用；对外发布/公证
> 需要 `Developer ID Application` 证书。

### 3. 与 universal 打包的配合

上面两条只解决“签名慢”。universal 打包本身（x64+arm64 合并）的 lipo 报错是另一个问题，
见 [ELECTRON_45_UPGRADE.md](ELECTRON_45_UPGRADE.md) 的「macOS universal 打包」一节
（`npmRebuild` / `x64ArchFiles` / 排除 `electron-clipboard-ex/build`）。

## 验证方法

```bash
# 打包前统计 App 里还有多少文件会被 osx-sign 当成二进制（模拟 signIgnore 效果）
node -e "
const fs=require('fs'),path=require('path');const {isBinaryFileSync}=require('isbinaryfile');
const root='dist_electron/mac-universal/野火IM.app';
const files=[];(function w(d){for(const c of fs.readdirSync(d)){const p=path.join(d,c);fs.statSync(p).isDirectory()?w(p):files.push(p)}})(root);
const bins=files.filter(f=>isBinaryFileSync(f));
const ign=[/.*\.(?:pak|bin|dat|wasm|trie|blob|rdb|a|lib|exe|dll|pdb|nib|png|jpe?g|gif|webp|avif|icns|woff2?|ttf|otf|eot|svgz?|pdf|zip|gz|br|map)$/,/.*\/Contents\/Resources\/app\.asar$/,/.*extraResources\/.*/,/.*node_modules\/electron-clipboard-ex\/prebuilds\/(?:win32|linux)-.*/];
console.log('二进制',bins.length,'-> 需签名',bins.filter(f=>!ign.some(r=>r.test(f))).length);
"

# 看最终签名是否完整
codesign --verify --deep --strict dist_electron/mac-universal/野火IM.app

# 签名过程中实际在签什么
ps -Ao pid,etime,command | grep "codesign --sign"
```

预期：修复后需签名文件从 730 降到 35，签名阶段从数分钟降到 **十几秒** 量级，
整体打包时间主要剩 webpack 构建 + electron-builder 压缩。
