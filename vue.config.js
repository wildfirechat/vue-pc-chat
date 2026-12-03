// vue.config.js

const path = require('path');

// const webpack = require('webpack')
// const PreloadPlugin = require('@vue/preload-webpack-plugin')

const pkg = require('./package.json');
const CopywebpackPlugin = require('copy-webpack-plugin')

function resolve(dir) {
    return path.join(__dirname, dir);
}

module.exports = {
    publicPath: '.',
    chainWebpack: config => {
        config.module.rules.delete('eslint');
    },
    devServer: {
        open: false,
    },
    configureWebpack: {
        // Webpack configuration applied to web builds and the electron renderer process
        target: "electron-renderer",
        resolve: {
            mainFields: ['main', 'browser'],
            alias: {
                '@': resolve('src'),
            },
        }
    },

    pluginOptions: {
        chainWebpack: config => {
            config.module.rules.delete('eslint');
        },
        electronBuilder: {
            preload: 'src/ui/workspace/bridgeClientImpl.js',
            externals: ['electron-screenshots'],
            chainWebpackMainProcess: (config) => {
                // Chain webpack config for electron main process only
                config.module
                    .rule('native')
                    .test(/\.node$/)
                    .use('native-ext-loader')
                    .loader('native-ext-loader')
                    .end();
                // config.externals({
                //     'electron-screenshots': 'require("electron-screenshots")'
                // });
                config.plugin('copy').use(CopywebpackPlugin, [
                    [
                        {
                            from: `${__dirname}/public/**/*`,
                            to: `${__dirname}/dist_electron`,
                        },
                    ]
                ]);
            },
            chainWebpackRendererProcess: (config) => {
                // Chain webpack config for electron renderer process only (won't be applied to web builds)
                config.module
                    .rule("vue")
                    .use("vue-loader")
                    .loader("vue-loader")
                    .tap(options => {
                        // options.compilerOptions.directives = {
                        //     html(node, directiveMeta) {
                        //         (node.props || (node.props = [])).push({
                        //             name: "innerHTML",
                        //             value: `xss(_s(${directiveMeta.value}), xssOptions())`
                        //         });
                        //     }
                        // };
                        options.compilerOptions = {
                            compatConfig: {
                                MODE: 3
                            }
                        }
                        return options;
                    });
                let rcAddonLoaderOptions = {}
                if (process.env.NODE_ENV !== 'production') {
                    rcAddonLoaderOptions = {
                        rewritePath: path.resolve(__dirname, ".")
                    }
                } else {
                    rcAddonLoaderOptions = {
                        basePath: ['.']
                    }
                }
                config.module
                    .rule('native')
                    .test(/\.node$/)
                    .use('native-ext-loader')
                    .loader('native-ext-loader')
                    .options(rcAddonLoaderOptions)
                    .end();
            },
            // nodeIntegration: true,
            contextIsolation: false,
            webSecurity: false,
            // Use this to change the entrypoint of your app's main process
            // mainProcessFile: 'src/myBackgroundFile.js',
            // Use this to change the entry point of your app's render process. default src/[main|index].[js|ts]
            // rendererProcessFile: 'src/myMainRenderFile.js',
            // Provide an array of files that, when changed, will recompile the main process and restart Electron
            // Your main process file will be added by default
            // mainProcessWatch: ['src/myFile1', 'src/myFile2'],
            // Provide a list of arguments that Electron will be launched with during "electron:serve",
            // which can be accessed from the main process (src/background.js).
            // Note that it is ignored when --debug flag is used with "electron:serve", as you must launch Electron yourself
            // Command line args (excluding --debug, --dashboard, and --headless) are passed to Electron as well
            // mainProcessArgs: ['--arg-name', 'arg-value']
            mainProcessArgs: ['--disable-background-timer-throttling', ''],
            // outputDir: 'release',
            builderOptions: {
                // 产品名称
                productName: '野火IM',
                // 修改appId是，需要同时修改backgroud.js里面设置的appUserModelId，设置见：app.setAppUserModelId(xxx)
                appId: pkg.appId,
                compression: 'normal',
                // 本项目没有需要按 Electron ABI 重编的 native npm 依赖：
                // electron-clipboard-ex 是 N-API，并自带 darwin-x64/darwin-arm64 的 prebuilds，
                // 运行时由 node-gyp-build 按架构选择。若交给 @electron/rebuild 重编，它在
                // universal 打包的两个 arch 阶段里会产生主机架构(arm64)的 build/Release，
                // 被同时打进 x64/arm64 两个包，最后 lipo 合并报 "same architectures (arm64)"。
                npmRebuild: false,
                // macOS 下给主程序和 Helper 换专属的 Mach-O UUID，否则「本地网络」权限会和其他同版本 Electron App 混淆，原因见脚本注释
                afterPack: './scripts/mac-unique-uuid.js',
                artifactName: '${productName}-${version}-${os}-${arch}.${ext}',
                files: [
                    "**/*",
                    "!**/*.js.map",
                    // 排除本地可能残留的重编产物（npm install 的 postinstall 会跑 install-app-deps）：
                    // 运行时 node-gyp-build 在没有 build/Release 时会回退到 prebuilds，双架构各自正确。
                    "!**/node_modules/electron-clipboard-ex/build/**"
                ],
                protocols: {
                    name: "wf-deep-linking",
                    schemes: ["wfc"]
                },
                mac: {
                    extendInfo: {
                        NSCameraUsageDescription: "This app requires camera access to record video.",
                        NSMicrophoneUsageDescription: "This app requires microphone access to record audio.",
                        // macOS 15 起访问局域网地址（如 192.168.x.x）要用户授权「本地网络」权限，未授权时请求报 net::ERR_ADDRESS_UNREACHABLE
                        NSLocalNetworkUsageDescription: "This app requires local network access to connect to the server for messaging and audio/video calls. If not allowed, you may be unable to sign in or send and receive messages."
                    },
                    // 上面权限描述的中文翻译，放到 Contents/Resources/<语言>.lproj/InfoPlist.strings，系统按用户的系统语言选用，其他语言显示上面的英文。
                    // 目录名要和 Electron 自带的 zh_CN.lproj、zh_TW.lproj 一致，修改上面的描述时要同步修改这里的翻译
                    extraResources: [
                        {
                            from: './build/mac/zh_CN.lproj',
                            to: 'zh_CN.lproj'
                        },
                        {
                            from: './build/mac/zh_TW.lproj',
                            to: 'zh_TW.lproj'
                        }
                    ],
                    hardenedRuntime: true,
                    gatekeeperAssess: false,
                    // universal 合并由 @electron/universal 逐文件 lipo：x64 包和 arm64 包里
                    // 内容完全相同（同架构、同 SHA）的 Mach-O 文件会被认为“重复架构”而失败。
                    // 这里声明的文件跳过 lipo，保留 x64 包里的那一份：
                    // - electron-clipboard-ex/prebuilds：每个文件是某个架构的 N-API 预编译产物，
                    //   两个包里都有一整套（darwin-x64 + darwin-arm64），运行时按架构各取所需；
                    // - node-screenshots-*：按平台/架构命名的预编译包，mac 上由系统 screencapture
                    //   兜底（见 background.js），不参与 lipo。
                    x64ArchFiles: "**/node_modules/{electron-clipboard-ex/prebuilds,node-screenshots-*}/**",
                    // 签名加速（原因与实测见 docs/MAC_SIGNING.md）：
                    // @electron/osx-sign 会把所有 isbinaryfile 判定为二进制的文件逐个 codesign，
                    // 其中 669 个是 Chromium 的 .pak 语言包等纯数据，真正需要签名的 Mach-O 只有 ~35 个；
                    // 而且每个文件默认都带 --timestamp，逐个走一次 Apple 时间戳服务，签名因此很慢。
                    signIgnore: [
                        // 纯数据 / 跨平台二进制：mac 上不需要签名（.dylib/.so/.node 和可执行文件不在其中，必须保留签名）
                        ".*\\.(?:pak|bin|dat|wasm|trie|blob|rdb|a|lib|exe|dll|pdb|nib|png|jpe?g|gif|webp|avif|icns|woff2?|ttf|otf|eot|svgz?|pdf|zip|gz|br|map)$",
                        // asar 是资源包，不是可执行代码
                        ".*/Contents/Resources/app\\.asar$",
                        // extraResources 里是图标、证书等数据
                        ".*extraResources/.*",
                        // electron-clipboard-ex 里给 Windows/Linux 的预编译产物，mac 上不会加载
                        ".*node_modules/electron-clipboard-ex/prebuilds/(?:win32|linux)-.*"
                    ],
                    entitlements: "build/mac/entitlements.mac.plist",
                    entitlementsInherit: "build/mac/entitlements.mac.plist",
                    // 本地/内部分发构建默认不向 Apple 时间戳服务逐文件请求（--timestamp=none），
                    // 这是签名慢的另一半原因；需要公证/Developer ID 正式分发时用
                    // CSC_TIMESTAMP=required 打包，恢复逐文件 --timestamp。
                    timestamp: process.env.CSC_TIMESTAMP === 'required' ? undefined : 'none',
                    target: [
                        {
                            target: 'default',
                            arch: [
                                'universal'
                            ]

                        }
                    ],
                    // 如需启用自动更新，请取消下面注释并配置实际的服务器地址
                    // 自动更新地址。不能用 ${arch}：universal 包是先分别打 x64、arm64 再合并的，
                    // 两边写入的 app-update.yml 不一样（mac-x64 / mac-arm64），合并时会报 non-binary files 的 SHA 不一致
                    // publish: {
                    //     provider: 'generic',
                    //     url: 'https://your-update-server.com/releases/mac-universal'
                    // }
                },
                linux: {
                    category: "Chat",
                    executableName: '野火IM',
                    target: [
                        'deb',
                        'AppImage'
                    ],
                    // 如需启用自动更新，请取消下面注释并配置实际的服务器地址
                    // 自动更新地址，${arch} 展开为 x64、arm64。只有 AppImage 支持自动更新
                    // publish: {
                    //     provider: 'generic',
                    //     url: 'https://your-update-server.com/releases/linux-${arch}'
                    // }
                },
                deb: {
                    afterInstall: 'entries/install.sh'
                },
                extraResources: [
                    {
                        from: './build/icons',
                        to: 'extraResources/icons'
                    },
                    {
                        from: './build/certs',
                        to: 'extraResources/certs'
                    }
                ],
                extraFiles: [
                    {
                        from: 'entries',
                        to: 'entries'
                    }
                ],
                win: {
                    target: "nsis",
                    requestedExecutionLevel: "asInvoker",
                    // 如需启用自动更新，请取消下面注释并配置实际的服务器地址
                    // 自动更新地址，${arch} 展开为 x64、ia32。x64 和 ia32 的 latest.yml 同名，要放不同目录
                    // publish: {
                    //     provider: 'generic',
                    //     url: 'https://your-update-server.com/releases/win-${arch}'
                    // }
                },
                nsis: {
                    oneClick: false,
                    allowToChangeInstallationDirectory: true,
                    artifactName: '${productName}-${version}-${os}-${arch}-setup.${ext}',
                    deleteAppDataOnUninstall: true,
                    perMachine: false,
                    createDesktopShortcut: true,
                    shortcutName: '${productName}',
                },
                // 自动更新地址配置在上面的 mac、linux、win 里，各平台一个目录，目录名是 url 的最后一级。
                // 双网环境下，src/config.js 里的 UPDATE_SERVER 要配置成这些目录的上一级，UPDATE_BACKUP_SERVER 是备选网络对应的地址
            }
        }
    },
}
