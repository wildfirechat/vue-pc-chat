## 野火IM解决方案

野火IM是专业级即时通讯和实时音视频整体解决方案，由北京野火无限网络科技有限公司维护和支持。

主要特性有：私有部署安全可靠，性能强大，功能齐全，全平台支持，开源率高，部署运维简单，二次开发友好，方便与第三方系统对接或者嵌入现有系统中。详细情况请参考[在线文档](https://docs.wildfirechat.cn)。

主要包括一下项目：

| [GitHub仓库地址(主站)](https://github.com/wildfirechat)            | [码云仓库地址(镜像)](https://gitee.com/wfchat)                | 说明                                                             | 备注                      |
|--------------------------------------------------------------|-------------------------------------------------------|----------------------------------------------------------------|-------------------------|
| [im-server](https://github.com/wildfirechat/im-server)       | [im-server](https://gitee.com/wfchat/im-server)       | IM Server                                                      |                         |
| [android-chat](https://github.com/wildfirechat/android-chat) | [android-chat](https://gitee.com/wfchat/android-chat) | 野火IM Android SDK源码和App源码                                       | 可以很方便地进行二次开发，或集成到现有应用当中 |
| [ios-chat](https://github.com/wildfirechat/ios-chat)         | [ios-chat](https://gitee.com/wfchat/ios-chat)         | 野火IM iOS SDK源码和App源码                                           | 可以很方便地进行二次开发，或集成到现有应用当中 |
| [pc-chat](https://github.com/wildfirechat/vue-pc-chat)       | [pc-chat](https://gitee.com/wfchat/vue-pc-chat)       | 基于[Electron](https://electronjs.org/)开发的PC 端                   |                         |
| [web-chat](https://github.com/wildfirechat/vue-chat)         | [web-chat](https://gitee.com/wfchat/vue-chat)         | 野火IM Web 端, [体验地址](http://web.wildfirechat.cn)                 |                         |
| [wx-chat](https://github.com/wildfirechat/wx-chat)           | [wx-chat](https://gitee.com/wfchat/wx-chat)           | 小程序平台的Demo(支持微信、百度、阿里、字节、QQ 等小程序平台)                            |                         |
| [app server](https://github.com/wildfirechat/app_server)     | [app server](https://gitee.com/wfchat/app_server)     | 应用服务端                                                          |                         |
| [robot_server](https://github.com/wildfirechat/robot_server) | [robot_server](https://gitee.com/wfchat/robot_server) | 机器人服务端                                                         |                         |
| [push_server](https://github.com/wildfirechat/push_server)   | [push_server](https://gitee.com/wfchat/push_server)   | 推送服务器                                                          |                         |
| [docs](https://github.com/wildfirechat/docs)                 | [docs](https://gitee.com/wfchat/docs)                 | 野火IM相关文档，包含设计、概念、开发、使用说明，[在线查看](https://docs.wildfirechat.cn/) |                         |

野火IM Vue Electron Demo，演示如何将野火IM的能力集成到Vue Electron项目。

## 前置说明

1. 本项目所使用的`PC SDK`是需要付费的，价格请参考[费用详情](https://docs.wildfirechat.cn/price/)
2. `PC SDK`支持试用，具体请看[试用说明](https://docs.wildfirechat.cn/trial/)
3. 本项目默认只能连接到官方服务，购买或申请试用之后，替换`PC SDK`，即可连到自行部署的服务

## 分支说明

1. `master`：基于`Vue 3`开发，是未来的开发重心
2. `vue2`：基于`Vue 2`开发，进入维护模式，不再开发新功能，鉴于`Vue 2`已经终止支持且不再维护，建议客户升级到`Vue 3`版本

## 环境依赖

#### mac系统

1. macOS 13 (Ventura) 及以上（Electron 45 运行要求）
2. 最新版本的Xcode（含命令行工具）
3. nodejs v22.23.3（Electron 45 要求 Node `>=22.12`；仓库 `.nvmrc` 已固定该版本，`nvm use` 即可）
4. npm v10.9.9（随 Node 22.23.3 自带）
5. python 3.x（node-gyp 12 已不支持 python 2）
6. git

> 不需要再全局安装 `node-gyp@8.3.0`：项目依赖里已带 node-gyp 12（由 `electron-builder` /
> `@electron/rebuild` 使用），全局旧版本反而可能造成冲突。

#### windows系统

1. nodejs v22.23.3（Electron 45 要求 Node `>=22.12`）
2. python 3.x（node-gyp 12 已不支持 python 2）
3. git
4. npm v10.9.9（随 Node 22.23.3 自带）
5. 安装 Visual Studio 2022 Build Tools，并勾选「使用 C++ 的桌面开发」工作负荷
   > 参考[手动安装 C++ 构建工具](./tools/readme.md)进行安装
   > 
   > 本步安装windows开发环境的安装内容较多，如果网络情况不好可能需要等较长时间，选择早上网络较好时安装是个好的选择
   > 
   > 不需要再全局安装 `node-gyp@8.3.0`，项目依赖里已带 node-gyp 12
6. Electron 45 只支持 64 位 Windows 10 及以上，不再支持 Windows 7/8 与 32 位（ia32）系统


#### linux系统

1. nodejs v22.23.3（Electron 45 要求 Node `>=22.12`）
2. python 3.x（node-gyp 12 已不支持 python 2）
3. git
4. binutils
   > 未安装binutils，会导致打包失败，提示：need executable ar to convert dir to deb

## 开发
> 项目请勿放到中文路径下，放到中文路径下时，依赖可能安装失败。
1. demo 默认只能连到官方服务，如果想要连到自行私有化部署的服务，则需要修改相关配置
   1. 将`config.js`里面的 `APP_SERVER`修改为自己部署的`app-server`的地址
   2. 用通过邮件获取到的 pc sdk，替换`proto_addon`目录下的对应文件
2. 在`.npmrc`文件中，添加相关镜像配置：
    > 可通过`npm config list -l`查看`.npmrc`文件的位置，`npm config list`输出中的`; userconfig`行后面的即为`.npmrc`的文件路径
    ```
   ELECTRON_MIRROR=https://npmmirror.com/mirrors/electron/
   ELECTRON_BUILDER_BINARIES_MIRROR=https://npmmirror.com/mirrors/electron-builder-binaries/
   registry=https://registry.npmmirror.com/
   ```
3. `npm install`或`npm ci`
   > Electron 45 的 npm 包不再在 `npm install` 阶段自动下载二进制，首次 `npm run dev` /
   > `npm run package` 时才下载；国内环境先按第 2 步配置镜像，也可手动执行
   > `npx install-electron` 提前下载。
4. ```npm run dev```

注意避免使用```cnpm```，我们使用```cnpm```出现过一些奇怪问题的情况。如果您使用```cnpm```当遇到问题时请切换到```npm```试一下。另外代码路径中，不能有中文或者有空格，否则可能开发和打包过程中可能有问题。

## vue-devtool 调试

1. ```npm install -g vue-devtools```
2. 启动`vue-devtools`
3. 根据第 2 步的提示，将`script`注入到`public/index.html`的`head`里面
4. 项目目录下执行`npm run dev`

## 打包
 > 请先参考 **开发** 前 3 步，安装相关依赖
 
打包为当前平台架构软件

```
// arm64 Linux平台，不支持直接打包，需要在 amd64 Linux 进行交叉打包
npm run package
```

> 如果使用 yarn，则使用如下方式打包：

1. ```yarn install --ignore-engines```
2. ```yarn run package```

## GitHub 在线打包

1. fork 本仓库
2. 新增、修改功能等
3. 阅读```.github/workflows/github-actions-package.yml```里面的注释，并根据实际情况修改，比如是否打包Linux版本等
4. 浏览器访问 GitHub fork后的仓库， actions -> 打包 vue-pc-chat -> run workflow -> 选择分支等 -> Run workflow，具体可以参考[这儿](https://docs.github.com/en/actions/managing-workflow-runs/manually-running-a-workflow)

> **注意**：当前 workflow 仍是按 Electron 22 配置的（`macos-11` runner、Node 14.18.x、
> 全局 `node-gyp@8`），升级到 Electron 45 后无法直接使用。需要先把它改成
> macOS 14 runner + Node 22（`actions/setup-node@v4` / `actions/upload-artifact@v4`），
> 并去掉 Electron 45 已不支持的 `cross-package-win32` 步骤，详见
> [docs/ELECTRON_45_UPGRADE.md](docs/ELECTRON_45_UPGRADE.md) 的「已知遗留」。

## 交叉打包

打包为其它平台架构软件
> 1. macOS 可交叉打包 Windows 和 Linux
> 2. Linux 可交叉打包 Windows
> 3. Windows 不能交叉打包

```
#打包windows系统amd64架构
npm run cross-package-win

#打包linux系统amd64架构
npm run cross-package-linux

#打包linux系统arm64架构
npm run cross-package-linux-arm64

```

> Electron 45 不再发布 Windows 32 位（ia32）预编译产物，`npm run cross-package-win32`
> 在 45 上无法打包；如仍有 32 位 Windows 需求，请使用 Electron 22 的旧版本分支。

## 自动升级

本项目已集成基于 `electron-updater` 的自动升级功能，支持 Windows、macOS 和 Linux AppImage 平台。默认配置下自动升级处于关闭状态，如需启用，请参考详细文档进行配置：

📄 **[Electron 应用自动升级实现指南](https://docs.wildfirechat.cn/blogs/electron-auto-updater-guide.html)**

## Electron版本

1. 当前分支已升级到 Electron `45.3.4`（Chromium 156.0.8078.100 / 内置 Node 24.22.3 /
   ABI 150），配套 electron-builder `26.18.0`；升级改动、验证记录和遗留项见
   [docs/ELECTRON_45_UPGRADE.md](docs/ELECTRON_45_UPGRADE.md)。
2. 构建用的 Node 和 Electron 内置的 Node 是两套：构建/打包要求 Node `>=22.12`
   （仓库 `.nvmrc` 固定 `22.23.3`），Electron 45 运行时内置 Node 24.22.3。
3. Electron 45 只提供 64 位产物：不再发布 Windows 32 位（ia32）与 Linux armv7l 预编译包；
   运行时要求 Windows 10+、macOS 13+（Ventura+）。
4. 历史上 Electron `22.3.27` 是最后一个支持 Windows 7 的版本（也是在 macOS 26 上可能有
   性能问题的版本，见 https://github.com/electron/electron/issues/48311 ）；如需继续支持
   Windows 7，请使用未升级的旧版本分支。

## 音视频

默认附带免费版本音视频，关于野火音视频可以参考[野火音视频使用说明](https://docs.wildfirechat.cn/webrtc/)和[野火音视频简介](https://docs.wildfirechat.cn/blogs/野火音视频简介.html)。如果使用音视频高级版，请参考[音视频高级版切换方法](./src/wfc/av/internal/README.MD)。

## 自签名证书

私有化部署时，IM 服务、应用服务、媒体服务等可能使用自签名证书。客户端同时支持公签证书和自签名证书：公签证书始终走默认校验，不需要任何配置；自签名证书放进证书目录即可。

Electron 里有**三条相互独立的网络通道**，本项目都已处理，规则和实现在 `src/selfSignedCert.js`：

| 通道 | 网络栈 | 处理方式 |
| --- | --- | --- |
| IM 长连接、协议栈内的媒体上传下载 | mars 原生（主进程） | `src/main.js` 里的 `wfc.UseTls(false, certPaths)`，证书文件路径由主进程通过 IPC 提供 |
| 渲染进程的 axios 请求（应用服务、投票、接龙等）、头像/图片/视频，`electron-updater` 检查更新 | Chromium | `src/background.js` 对 `defaultSession` 和 `electron-updater` 分区调用 `setCertificateVerifyProc` |
| 主进程 Node 的 https 请求（密聊媒体解密服务） | Node TLS | `createHttpsAgent` 生成的 `https.Agent` |

### 1. 放证书

放的是**服务端证书本身**（TLS 握手时服务端发出的那张证书），不是给它签发的 CA。客户端会扫描目录下所有 `.crt`、`.pem`、`.cer`、`.der` 文件，可以同时放多个域名/IP 各自的证书，一个 `.pem` 文件里也可以放多张（重复的会自动去重）：

1. 开发模式：`build/certs/` 目录
2. 打包之后：`resources/extraResources/certs/` 目录（`vue.config.js` 里的 `extraResources` 已经把整个 `build/certs` 目录拷贝过去）

证书格式支持 PEM 和 DER。主进程启动时扫描一次，把证书统一写成 PEM 文件放到 `userData/self-signed-certs/` 下（mars 需要的是 PEM 文件路径）。

### 2. 信任规则

自签名证书要**同时满足**下面三条才会被信任，否则按默认规则校验：

1. 服务端发来的证书和目录里的某张证书**完全一致**（按 SHA-256 指纹比对）。目录里的证书不会被当作 CA，由它签发的其它证书不会被信任
2. 在有效期内
3. 证书 SAN 包含客户端实际连接的地址：IP 直连要有 **IP SAN**，域名连接要有 **DNS SAN**（支持 `*.example.com` 通配）。不看 CN，没有 SAN 的证书不会被信任

Chromium 通道只在错误属于「证书不受信任」时才接管：`net::ERR_CERT_AUTHORITY_INVALID`，以及 macOS 对缺少 `extendedKeyUsage=serverAuth` 等不满足其策略的证书报的 `net::ERR_CERT_INVALID`。吊销、弱密钥等其它错误仍然按 Chromium 的校验结果处理。

> 注意 `setCertificateVerifyProc` 的回调值容易记错：`0` 是信任，**`-2` 是拒绝**，`-3` 才是"使用 Chromium 的校验结果"。

项目里默认带的 `build/certs/ip.crt`，SAN 是 `IP:101.35.103.221, IP:10.0.16.12`，所以只能用这两个 IP 直连，`src/config.js` 里的 `APP_BACKUP_SERVER` 也要与之对应。

### 3. 签发证书

建议用下面的命令签发（OpenSSL 1.1.1 及以上），`subjectAltName` 换成客户端实际连接的地址：

```bash
openssl req -x509 -newkey rsa:2048 -nodes -days 3650 \
  -keyout server.key -out server.crt -subj "/CN=101.35.103.221" \
  -addext "subjectAltName=IP:101.35.103.221,DNS:im.example.com" \
  -addext "basicConstraints=critical,CA:FALSE" \
  -addext "extendedKeyUsage=serverAuth"
```

- `server.key` 和 `server.crt` 配置到服务端，`server.crt` 放进证书目录
- `CA:FALSE`：避免这张证书在 mars 原生层等使用标准信任库的地方被当成 CA，用来给其它地址签发证书
- `extendedKeyUsage=serverAuth`：标准的 TLS 服务端证书用途，macOS 的 TLS 策略要求有这一项

### 4. 排障

启动时主进程控制台会打印加载到的证书，不会被信任或不建议的配置会在括号里提示：

```
[cert] 已加载 2 张自签证书: /path/to/build/certs
[cert]   ip.crt SAN=[IP Address:101.35.103.221, IP Address:10.0.16.12] 有效期至 Aug 18 23:29:29 2125 GMT（CA:TRUE，建议重新签发为 CA:FALSE）
[cert]   dns.crt SAN=[DNS:a.example.com, DNS:*.example.com] 有效期至 Dec 11 05:53:38 2028 GMT
```

没有找到证书文件时打印：

```
[cert] 未在 /path/to/build/certs 找到自签证书，使用系统默认证书校验
```

Chromium 通道里证书校验失败、又没有被内置证书接管时，每个地址会打印一次原因，例如：

```
[cert] 101.35.103.221: 服务端证书 SAN=[IP Address:101.35.103.221] 不在内置证书中，使用 Chromium 校验结果 net::ERR_CERT_AUTHORITY_INVALID
```

常见原因：证书没放进证书目录或扩展名不对；服务端实际使用的证书和目录里的不是同一张（例如服务端换过证书）；证书不在有效期内；证书 SAN 不包含实际连接的地址（例如证书是给域名签发的，客户端却用 IP 连接）。

### 5. 兜底方案（不推荐）

临时调试时，可以在 `src/background.js` 中取消下面这行的注释，让 Chromium 忽略所有证书错误：

```js
//app.commandLine.appendSwitch('ignore-certificate-errors')
```

它必须在 `app.on('ready')` 之前调用，会放过**所有**证书错误（包括中间人攻击），不要在生产环境使用；它也不影响主进程 Node 的请求。

## 常见开发问题

1. 如何调试？PC使用了Electron，内嵌Chrome浏览器，跟在浏览器上开发调试是一样的。快捷键Ctrl
   +g(MAC下是CMD+g)打开开发者模式。

2. 打包时，如果一直显示```installing production dependencies  platform=win32 arch=ia32 appDir=C:\<your path>\pc-chat\dist```，
   或者提示下载什么之类的，可将```dep```目录下对应平台的electron依赖，解压到对应的目录。
   ```
   // windows
   C:\Users\<你的用户名>\.electron-gyp
   // mac/linux
   ~/.electron-gyp
    ```
3. 打包时，如果下载electron版本超时，可以国内的electron镜像。比如使用华为的electron镜像的命令是：```npm config set electron_mirror https://mirrors.huaweicloud.com/electron/```。

4. windows上需要严格按照环境进行安装，mac上环境比较简单一些，安装node和node-gyp就可以了
   另外如果还有问题，请试试命令```npm cache clean --force ```，然后删掉node_modules，再重新在非管理员权限下```npm ci --registry=https://mirrors.huaweicloud.com/repository/npm/```

5. 有些杀毒软件会对electron打包的软件报病毒，详情请参考[electron报病毒](https://www.baidu.com/s?wd=electron%20360%E6%8A%A5%E7%97%85%E6%AF%92&pn=0&oq=electron%20360%E6%8A%A5%E7%97%85%E6%AF%92&tn=84053098_3_dg&ie=utf-8&rsv_pq=ec2a876200198701&rsv_t=e981739vB2ZMksgGv8ZOV%2Fb4WIhJDXXzLTfMv24NmIN0itMzRiGjMNnh1qARt19Uzf1s%2FA)
。安装时可能被杀毒软件限制安装，这时候可以让用户使用绿色免安装版（打包后release目录下的unpacked目录）。如果运行时报错，请在杀毒软件里加上例外。另外有条件的公司可以考虑去[360官方](https://open.soft.360.cn)或其他杀软的官方提交检测。

6. ubuntu下，启动时，若提示，```A JavaScript error occurred in the main process Uncaught Exception:Error: Cannot open /opt/wildfirechat/resources/app.asar/marswrapper.node: Error: libdouble-conversion.so.1: cannot open shared object file: No such file or directory```
   ，可安装[libdouble-conversion1](https://packages.debian.org/buster/libdouble-conversion1) 解决

7. win平台野火客户端依赖Visual C++ Redistributable Package runtime。如果用户PC上没有安装就需要安装之后才能运行，请从微软官方下载安装
   https://www.microsoft.com/zh-CN/download/details.aspx?id=48145 。注意这个安装包是有32位/64位区分的，需要安装对应架构的版本。

8. MAC应用截屏时只能截屏空白桌面，无法截图窗口内容。这是因为没有通过mac系统的安全许可，在设置-》安全与隐私-》切换到隐私那个标签-》屏幕录制-》在野火IM PC应用前打勾，并重启应用。

9. ```npm install``` 报```Unexpected end of JSON input while parsing near...```错误

   如果常见问题4解决不了，可以尝试```　 npm config set registry https://mirrors.huaweicloud.com/repository/npm/ ```，然后在按常见问题4的步骤进行

10. 音视频相关问题，请参考以下文档
    1. [av readme](src/wfc/av/internal/README.MD)
    2. [音视频常见问题](https://docs.wildfirechat.cn/faq/webrtc.html?h=webrtc)

11. 纯内网环境，不能显示表情
    1. 将```src/assets/twemoji```目录上传到一个内网能访问的服务器，比如部署```app server```的服务器
    2. 确保通过```http(s)://base_twemoji_url/72x72/1f1e6.png```能访问到对应表情，此处```1f1e6.png```蓝底白字大写字母A
    3. 修改```config.js```，将```https://static.wildfirechat.net/twemoji/assets/``` 替换成新部署的```http(s)://base_twemoji_url/```，需要注意，最后一个```/```不能省略
    4. 动态表情类似处理，内置动态表情资源在`src/assets/sticker.zip`

12. 想自己部署表情图片

    请常见问题11

13. 一直提示：`Electron failed to install correctly, please delete node_modules/electron and try installing again`
    Electron 45 起 Electron 二进制改为懒下载（`npm install` 不再自动下载），出现这个提示基本是
    下载失败：先按上面「开发」第 2 步配置 Electron 镜像（`ELECTRON_MIRROR` /
    `npm config set electron_mirror https://npmmirror.com/mirrors/electron/`），再执行
    `npx install-electron` 重新下载；仍失败时删除 `node_modules/electron` 后重试。

14. windows 7 无法正常启动，显示黑屏或白屏（仅适用于 Electron 22 及更早版本；Electron 45
    已不支持 Windows 7，运行要求 Windows 10 及以上）
    1. ```background.js``` 里面找到下面代码，并取消```//app.disableHardwareAcceleration();```前面的注释
    ```
       // pls refer to: https://blog.csdn.net/youyudexiaowangzi/article/details/118676790
       // windows 7 下面，如果启动黑屏，请将下面注释打开
       //app.disableHardwareAcceleration();
    ```
15. MAC打包的版本是Universal版本，可以同时支持x64架构和arm64架构。Universal版本比单架构版本要大一下，如果想要打包单架构的版本，可以把野火SDK瘦身到对应单一架构，然后打包对应平台。具体实现方法请自行查找。

16. MAC系统要求签名才可以运行，有可能需要对野火的SDK重新签名才可以，签名的方法请网络搜索。

17. Linux Arm64版本打包时，在linux+arm64的环境下打包deb格式的版本时会出问题，因为有个依赖软件fpm是x64架构的，必须在x64架构的机器下交叉打包，系统可以是windows/mac/linux都行（mac的arm64机器也可以，因为mac系统有rosetta可以运行x64软件）。

18. 压力测试发现，Vue 内置的```keep-alive```组件，可能有缓慢的内存泄漏问题，可将```HomePage.vue```里面的```keep-alive```移除，由于```activated```和```deactivated```回调，要使用```keep-alive```组件才生效，需要妥善处理这两个回调里面的逻辑。

19. 如果使用专业版IM服务且使用野火对象存储服务，需要使野火对象存储服务支持https，PC客户端和Web客户端需要使用HTTPS上传。

20. 打包失败，提示`Error in script "<stdin>" on line 75 -- aborting creation process`

    系统的用户名是中文，或者项目放在中文路径下，会导致打包失败，请避免使用中文用户名或中文路径进行打包，可参考[这儿](cnblogs.com/NUNA/p/17434401.html)

21. Windows 打包失败，提示`ERR_ELECTRON_BUILDER_CANNOT_EXECUTE`

    每次打包之前，打开任务管理器，查看是否有`electron`进程运行，必须全部杀掉才能正常打包。可参考[github issue](https://github.com/electron-userland/electron-builder/issues/5134)
22. ubuntu 24 上`npm run dev`时，提示`The SUID sandbox helper binary was found...`，无法正常启动
    
    可以在`package.json`文件里面 `--disable-background-timer-throttling` 后面添加 `--no-sandbox`临时解决，具体原因分析请参考[这个链接](https://github.com/electron/electron/issues/42510)
23. ubuntu 24 上启动时，提示`he SUID sandbox helper binary was found...`，无法正常启动`

    可以在启动命令后添加`--no-sandbox`

24. arm64 版 UOS 上启动失败，通过终端启动时，提示：` error while loading shared libraries: libz.so: cannot open shared object file: No such file or directory`

    一般是依赖缺失导致的，安装依赖：`sudo apt install zlib1g zlib1g-dev`
     
    如果还有问题，可参考：https://github.com/AppImage/AppImageKit/issues/1092
     
25. 使用自签名证书报错

    请参考上面的 [自签名证书](#自签名证书) 章节，本项目已内置 IM 长连接（mars）、Chromium（渲染进程、electron-updater）、主进程 Node 三条通道的证书处理。临时调试也可以在 `background.js` 里面取消下面这行的注释（会忽略所有证书错误，不推荐生产使用）：
    ```
    //app.commandLine.appendSwitch('ignore-certificate-errors')
    ```

26. macOS 打包（universal）失败，提示 `lipo: same architectures (arm64) found in ... electron-clipboard-ex/build/Release/bindings.node`

    这是 `electron-clipboard-ex`（N-API 模块，自带 x64/arm64 预编译产物）在 universal 打包时，
    主机架构的 `build/Release` 被同时打进 x64 和 arm64 两个包，合并时 lipo 失败。
    `vue.config.js` 的 `builderOptions` 已处理（`npmRebuild: false` + 排除
    `electron-clipboard-ex/build` + `mac.x64ArchFiles`），升级到 Electron 45 后请勿删除这些配置；
    如果自己改过打包配置后又出现该错误，可对照
    [docs/ELECTRON_45_UPGRADE.md](docs/ELECTRON_45_UPGRADE.md) 的「macOS universal 打包」一节排查。

27. macOS 打包签名（signing）特别慢，一直停在 `signing file=... 野火IM.app`

    `@electron/osx-sign` 会把所有 `isbinaryfile` 判定为二进制的文件逐个 codesign，其中大量是
    Chromium `.pak` 语言包、图片、`bin/dat` 数据（本项目产物 730 个里只有 35 个是真 Mach-O），
    而且每个文件默认都带 `--timestamp` 走一次 Apple 时间戳网络请求。
    `vue.config.js` 已配置 `mac.signIgnore`（730 → 35 个文件）和默认 `timestamp: 'none'`，
    签名阶段可降到十几秒。需要公证/Developer ID 正式分发时用 `CSC_TIMESTAMP=required npm run package`
    恢复时间戳，详见 [docs/MAC_SIGNING.md](docs/MAC_SIGNING.md)。

28. 验证码登录的滑动验证滑块拖不动，反而把整个窗口拖走了（弹窗遮罩也点不动）

    Electron 44+ 的 `app-region` 是「所有 drag 矩形并集 − 所有 no-drag 矩形」，**与 DOM 层级 /
    z-index 无关**：登录页整块 `.login-container` 是 drag 容器，盖在它上面的全屏浮层如果不声明
    `no-drag`，在浮层上按下鼠标就会被当成拖动整个窗口。
    [src/style/global.css](src/style/global.css) 已对 `.slide-verify-overlay`、`.vm--overlay`
    等全屏浮层根类统一加 `app-region: no-drag`；**新增全屏浮层时记得把根类名加进该列表**，
    详见 [docs/ELECTRON_45_UPGRADE.md](docs/ELECTRON_45_UPGRADE.md) 第 3 节。

## 截图

![](http://static.wildfirechat.cn/pc-home.png)
![](http://static.wildfirechat.cn/pc-conversastion.png)
![](http://static.wildfirechat.cn/pc-emoji.png)
![](http://static.wildfirechat.cn/pc-contact.png)
![](http://static.wildfirechat.cn/pc-channel.png)
![](http://static.wildfirechat.cn/pc-fav.png)
![](http://static.wildfirechat.cn/pc-file-history.png)
![](http://static.wildfirechat.cn/pc-workspace.png)
![](http://static.wildfirechat.cn/pc-setting.png)
![](http://static.wildfirechat.cn/pc-multi-video-call.png)
![](http://static.wildfirechat.cn/pc-multi-audio-call.png)

## License

1. Under the Creative Commons Attribution-NoDerivs 3.0 Unported license. See the [LICENSE](https://github.com/wildfirechat/vue-chat/blob/master/LICENSE) file for details.
