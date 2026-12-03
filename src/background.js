import fs from 'fs';
import tmp from 'tmp';
import {
    app,
    BrowserWindow,
    clipboard,
    crashReporter,
    dialog,
    globalShortcut,
    ipcMain,
    Menu,
    nativeImage as NativeImage,
    powerMonitor,
    protocol,
    screen,
    session,
    shell,
    Tray,
    desktopCapturer,
    webContents,
    systemPreferences,
    autoUpdater as nativeAutoUpdater,
    net
} from 'electron';
import { pathToFileURL } from 'url';
import Screenshots from "electron-screenshots";
import windowStateKeeper from 'electron-window-state';
import i18n from 'i18n';
import proto from '../marswrapper.node';
// import rcProto from '../rc.node';

import pkg from '../package.json';
import IPCEventType from "./ipcEventType";
import nodePath from 'path'
import { loadSelfSignedCertificates, logSelfSignedCertificates, createCertificateVerifyProc, createHttpsAgent } from './selfSignedCert'
import {init as initProtoMain} from "./wfc/proto/proto_main";
import createProtocol from "./createProtocol";
import { autoUpdater } from 'electron-updater';

console.log('start crash report', app.getPath('crashDumps'))
// crashReporter.start({uploadToServer: false});
crashReporter.start({
    companyName: pkg.company,
    productName: pkg.name,
    submitURL: 'https://imndxx_gmail_com.bugsplat.com/post/electron/crash.php',
    compress: true,
    ignoreSystemCrashHandler: false,
    extra: {
        'key': 'application key',
        'email': 'user email',
        'comments': 'comment'
    }
})

// Scheme must be registered before the app is ready
protocol.registerSchemesAsPrivileged([
    // supportFetchAPI：内置贴纸包（public/stickers/）通过 fetch 读取
    // corsEnabled/stream：Electron 25+ 的 protocol.handle 响应默认不带 CORS 头，
    // 字体等子资源会被 “Cross origin requests are only supported for ...” 拦截。
    {scheme: 'app', privileges: {secure: true, standard: true, bypassCSP: true, supportFetchAPI: true, corsEnabled: true, stream: true}},
    // local-resource：本地文件（图片/音视频）直读。迁移到 protocol.handle 后，未登记的
    // 自定义 scheme 加载 <audio>/<video> 会报 MediaError 4（不支持），也不支持 fetch/Range，
    // 这里显式登记权限（保持非 standard，避免 Windows 盘符路径被 URL 规范化破坏）。
    {scheme: 'local-resource', privileges: {secure: true, supportFetchAPI: true, corsEnabled: true, stream: true}}
])

const isDevelopment = process.env.NODE_ENV !== 'production'

const workingDir = isDevelopment ? `${__dirname}/public` : `${__dirname}`;

// ===================== 自签名证书支持 =====================
// 信任规则和涉及的网络通道见 src/selfSignedCert.js，公签证书不受影响。
// mars 原生层需要 PEM 文件路径，写到 userData 下（只有当前用户可写）
const selfSignedCerts = loadSelfSignedCertificates(nodePath.join(app.getPath('userData'), 'self-signed-certs'));
// 主进程 Node 的 https 请求使用；没有内置证书时为 undefined，即 Node 默认行为
const selfSignedHttpsAgent = createHttpsAgent(selfSignedCerts.certificates);

// 渲染进程调用 wfc.UseTls 之前，同步取回 PEM 文件路径
ipcMain.on(IPCEventType.GET_SELF_SIGNED_CERT_FILES, (event) => {
    event.returnValue = selfSignedCerts.files;
});

// 给 Chromium 网络栈安装证书校验回调，必须在窗口发起请求之前调用
function installSelfSignedCertificateSupport() {
    logSelfSignedCertificates(selfSignedCerts);
    if (!selfSignedCerts.certificates.length) {
        return;
    }
    const verifyProc = createCertificateVerifyProc(selfSignedCerts.certificates);
    // 渲染进程的 axios、头像/图片/视频等
    session.defaultSession.setCertificateVerifyProc(verifyProc);
    // electron-updater 用自己的分区 session 发请求，分区名和参数与 electron-updater 内部保持一致
    session.fromPartition('electron-updater', {cache: false}).setCertificateVerifyProc(verifyProc);
}
// =================== 自签名证书支持结束 ===================


let Locales = {};
i18n.configure({
    locales: ['en', 'ch'],
    directory: workingDir + '/locales',
    register: Locales
});
Locales.setLocale('ch');

// app.commandLine.appendSwitch('js-flags', '--expose-gc')
// 忽略证书错误
//app.commandLine.appendSwitch('ignore-certificate-errors')

process.on('uncaughtException', (error) => {
    console.log('--------uncaughtException-----------', error)
})

let forceQuit = false;
let downloading = false;
let manualUpdateCheck = false;
// 更新包已下载完、交给安装程序了。之后的 error 是安装阶段的错误，
// 如 macOS 上 Squirrel.Mac 解压、校验签名、准备安装失败，这时用户已经看到"更新已就绪"，必须提示
let updateDownloaded = false;

// 更新日志写到文件，打包版看不到 console 输出，排查更新失败要靠它。
// 位置：macOS ~/Library/Logs/<应用名>/updater.log，Windows %APPDATA%\<应用名>\logs\updater.log
const UPDATER_LOG_MAX_SIZE = 1024 * 1024;
let updaterLogFile = null;

function writeUpdaterLog(level, args) {
    let text = args.map(a => a instanceof Error ? (a.stack || a.message) : (typeof a === 'string' ? a : JSON.stringify(a))).join(' ');
    let line = `[${new Date().toISOString()}] [${level}] ${text}`;
    level === 'error' ? console.error(line) : console.log(line);
    try {
        if (!updaterLogFile) {
            let dir = app.getPath('logs');
            fs.mkdirSync(dir, {recursive: true});
            updaterLogFile = nodePath.join(dir, 'updater.log');
            // 超过大小时换成 .old，只保留一份旧日志
            if (fs.existsSync(updaterLogFile) && fs.statSync(updaterLogFile).size > UPDATER_LOG_MAX_SIZE) {
                fs.renameSync(updaterLogFile, updaterLogFile + '.old');
            }
        }
        fs.appendFileSync(updaterLogFile, line + '\n');
    } catch (e) {
        console.error('write updater log error', e);
    }
}

const updaterLogger = {
    info: (...args) => writeUpdaterLog('info', args),
    warn: (...args) => writeUpdaterLog('warn', args),
    error: (...args) => writeUpdaterLog('error', args),
    debug: (...args) => writeUpdaterLog('debug', args),
};
autoUpdater.logger = updaterLogger;

function isAutoUpdaterSupported() {
    if (isDevelopment) return false;
    // Linux 仅 AppImage 支持自动更新，deb/rpm 等不支持
    if (process.platform === 'linux' && !process.env.APPIMAGE) return false;
    return true;
}

const APP_UPDATE_CONFIG_PATH = nodePath.join(process.resourcesPath, 'app-update.yml');

// electron-updater 没有 feedUrl 属性，不能用它判断是否配置了更新服务器；
// vue.config.js 中配置了 publish 时，打包会生成 resources/app-update.yml。
// 即使用 setFeedURL 指定了地址，electron-updater 下载更新时也要读 app-update.yml，所以 publish 必须配置
function isUpdaterConfigured() {
    return fs.existsSync(APP_UPDATE_CONFIG_PATH);
}

// 当前平台的更新目录，即 app-update.yml 里 publish.url 的最后一级目录，如 mac-universal、win-x64。
// 从打包结果里取，${arch} 已经展开，也不用在代码里再维护一份 mac 打的是 universal 包之类的规则
function getUpdatePlatformDir() {
    let content = fs.readFileSync(APP_UPDATE_CONFIG_PATH, 'utf-8');
    let url = /^url:\s*['"]?([^'"\s]+)/m.exec(content)[1];
    return url.replace(/\/+$/, '').split('/').pop();
}

// 双网环境下，更新地址由主窗口按当前网络选择（Config.getUpdateServer()），这里只发请求
function requestCheckForUpdates(manual) {
    mainWindow.webContents.send(IPCEventType.REQUEST_CHECK_FOR_UPDATES, manual);
}

function shouldShowUpdateMenu() {
    return isAutoUpdaterSupported() && isUpdaterConfigured();
}

function filterMenuTemplate(template) {
    return template.map(item => {
        if (item.submenu) {
            return {
                ...item,
                submenu: item.submenu.filter(sub => {
                    return !(sub.id === 'menu-check-update' && !shouldShowUpdateMenu());
                })
            };
        }
        return item;
    }).filter(item => {
        return !(item.id === 'menu-check-update' && !shouldShowUpdateMenu());
    });
}
let mainWindow;
let fileWindow;
let multimediaPreviewWindow;
// 聊天记录(合并消息)窗口：每条记录（包括嵌套的）各开一个新窗口，按 url 区分，同一条再点只置顶
let compositeMessageWindows = new Map();
let openPlatformAppHostWindows = new Map();
let conversationMessageHistoryMessageWindow;
let messageHistoryMessageWindow;
// 设置：单个独立窗口，再次打开时置顶
let settingsWindow = null;
let conversationWindowMap = new Map();
let screenshots;
let tray;
let trayIcon;
let downloadFileMap = new Map()
let settings = {};
let isFullScreen = false;
let isMainWindowFocusedWhenStartScreenshot = false;
let screenShotWindowId = 0;
let isOsx = process.platform === 'darwin';
let userId = ''

let isSuspend = false;
let closeWindowToExit = true;
let userData = app.getPath('userData');
let imagesCacheDir = `${userData}/images`;
let voicesCacheDir = `${userData}/voices`;
const MAIN_WINDOW_RECOVER_WINDOW_MS = 30 * 1000;
const MAIN_WINDOW_RECOVER_MAX_TIMES = 3;
let mainWindowRecoverState = {
    startAt: 0,
    count: 0,
};
let mainMenu = [
    {
        label: pkg.name,
        submenu: [
            {
                label: Locales.__('Main').About,
                selector: 'orderFrontStandardAboutPanel:',
            },
            {
                label: Locales.__('Main').Preferences,
                accelerator: 'Cmd+,',
                click() {
                    mainWindow.show();
                    mainWindow.webContents.send('show-settings');
                }
            },
            {
                type: 'separator'
            },
            {
                role: 'hide'
            },
            {
                role: 'hideothers'
            },
            {
                role: 'unhide'
            },
            {
                id: 'menu-check-update',
                label: Locales.__('Main').Check,
                accelerator: 'Cmd+U',
                click() {
                    requestCheckForUpdates(true);
                }
            },
            {
                type: 'separator'
            },
            {
                label: Locales.__('Main').Quit,
                accelerator: 'Command+Q',
                selector: 'terminate:',
                click() {
                    forceQuit = true;
                    mainWindow = null;
                    disconnectAndQuit();
                }
            }
        ]
    },
    {
        label: Locales.__('Edit').Title,
        submenu: [
            {
                role: 'undo',
                label: Locales.__('Edit').Undo
            },
            {
                role: 'redo',
                label: Locales.__('Edit').Redo
            },
            {
                type: 'separator'
            },
            {
                role: 'cut',
                label: Locales.__('Edit').Cut
            },
            {
                role: 'copy',
                label: Locales.__('Edit').Copy
            },
            {
                role: 'paste',
                label: Locales.__('Edit').Paste
            },
            {
                role: 'pasteandmatchstyle',
                label: Locales.__('Edit').PasteMatch
            },
            {
                role: 'delete',
                label: Locales.__('Edit').Delete
            },
            {
                role: 'selectall',
                label: Locales.__('Edit').SelectAll
            }
        ]
    },
    {
        label: Locales.__('View').Title,
        submenu: [
            {
                label: isFullScreen ? Locales.__('View').ExitFull : Locales.__('View').EnterFull,
                accelerator: 'Shift+Cmd+F',
                click() {
                    isFullScreen = !isFullScreen;

                    mainWindow.show();
                    mainWindow.setFullScreen(isFullScreen);
                }
            },
            {
                label: Locales.__('View').ToggleConversations,
                accelerator: 'Shift+Cmd+M',
                click() {
                    mainWindow.show();
                    mainWindow.webContents.send('show-conversations');
                }
            },
            {
                type: 'separator',
            },
            {
                type: 'separator',
            },
            {
                role: 'toggledevtools',
                label: Locales.__('View').ToggleDevtools
            },
            {
                role: 'togglefullscreen',
                label: Locales.__('View').ToggleFull
            }
        ]
    },
    {
        label: Locales.__('Window').Title,
        role: 'window',
        submenu: [
            {
                label: Locales.__('Window').Min,
                role: 'minimize'
            },
            {
                label: Locales.__('Window').Close,
                role: 'close'
            }
        ]
    },
    {
        label: Locales.__('Help').Title,
        role: 'help',
        submenu: [
            {
                label: Locales.__('Help').FeedBack,
                click() {
                    shell.openExternal('https://github.com/wildfirechat/vue-pc-chat/issues');
                }
            },
            {
                label: Locales.__('Help').Fork,
                click() {
                    shell.openExternal('https://github.com/wildfirechat/vue-pc-chat');
                }
            },
            {
                type: 'separator'
            },
            {
                role: 'reload',
                label: Locales.__('Help').Reload
            },
            {
                role: 'forcereload',
                label: Locales.__('Help').ForceReload
            },
        ]
    }
];
let trayMenu = [
    {
        label: Locales.__('Main').ToggleMainWindow,
        click() {
            let isVisible = mainWindow.isVisible();
            isVisible ? mainWindow.hide() : mainWindow.show();
        }
    },
    {
        type: 'separator'
    },
    {
        id: 'menu-check-update',
        label: Locales.__('Main').Check,
        click() {
            requestCheckForUpdates(true);
        }
    },
    {
        type: 'separator'
    },
    {
        label: Locales.__('Help').Fork,
        click() {
            shell.openExternal('https://github.com/wildfirechat/vue-pc-chat');
        }
    },
    {
        label: Locales.__('View').ToggleDevtools,
        accelerator: 'Alt+Command+I',
        click() {
            mainWindow.show();
            mainWindow.toggleDevTools();
        }
    },
    {
        type: 'separator'
    },
    {
        label: Locales.__('Main').Quit,
        accelerator: 'Command+Q',
        selector: 'terminate:',
        click() {
            forceQuit = true;
            mainWindow = null;
            proto.disconnect(0);
            console.log('--------------- disconnect', proto);
            setTimeout(() => {
                app.exit(0);
            }, 1000);
        }
    }
];
let blink = null

// server：主窗口按当前网络选好的 Config.UPDATE_SERVER 或 UPDATE_BACKUP_SERVER
function checkForUpdates(manual = false, server = null) {
    manualUpdateCheck = manual;
    if (!isAutoUpdaterSupported()) {
        if (manual) {
            dialog.showMessageBox({
                type: 'info',
                buttons: ['OK'],
                title: pkg.name,
                message: Locales.__('Update').Unsupported,
                detail: Locales.__('Update').UnsupportedDetail
            });
        }
        return;
    }

    if (downloading) {
        dialog.showMessageBox({
            type: 'info',
            buttons: ['OK'],
            title: pkg.name,
            message: Locales.__('Update').Downloading,
            detail: Locales.__('Update').DownloadingDetail
        });
        return;
    }

    if (!isUpdaterConfigured()) {
        if (manual) {
            dialog.showMessageBox({
                type: 'info',
                buttons: ['OK'],
                title: pkg.name,
                message: Locales.__('Update').NotConfigured,
                detail: Locales.__('Update').NotConfiguredDetail
            });
        }
        return;
    }

    // 双网环境下切到当前网络的更新地址；为空时使用 app-update.yml 里的 publish.url
    // latest.yml 里的安装包路径是相对路径，下载也会走这个地址
    if (server) {
        autoUpdater.setFeedURL({
            provider: 'generic',
            url: `${server}/${getUpdatePlatformDir()}`
        });
    }

    updaterLogger.info('checkForUpdates', {manual, server, version: app.getVersion(), execPath: process.execPath});
    // 新一轮检查开始，之前的"已下载"状态作废；更新仍在缓存里的话，会再次触发 update-downloaded
    updateDownloaded = false;
    autoUpdater.checkForUpdates().catch(err => {
        updaterLogger.error('checkForUpdates error', err);
        downloading = false;
        if (manualUpdateCheck) {
            dialog.showMessageBox({
                type: 'error',
                buttons: ['OK'],
                title: pkg.name,
                message: Locales.__('Update').Error,
                detail: err.message
            });
        }
        manualUpdateCheck = false;
    });
}

autoUpdater.on('checking-for-update', () => {
    updaterLogger.info('Checking for update...');
});

autoUpdater.on('update-available', (info) => {
    updaterLogger.info('Update available.', info);
    downloading = true;
});

autoUpdater.on('update-not-available', (info) => {
    updaterLogger.info('Update not available.', info);
    if (manualUpdateCheck) {
        dialog.showMessageBox({
            type: 'info',
            buttons: ['OK'],
            title: pkg.name,
            message: Locales.__('Update').NotAvailable,
            detail: Locales.__('Update').NotAvailableDetail
        });
    }
    manualUpdateCheck = false;
});

autoUpdater.on('download-progress', (progressObj) => {
    let logMessage = `Download speed: ${progressObj.bytesPerSecond}`;
    logMessage += ` - Downloaded ${progressObj.percent}%`;
    logMessage += ` (${progressObj.transferred}/${progressObj.total})`;
    console.log(logMessage);
});

// macOS 上 electron-updater 下载完就会发 update-downloaded，之后 Squirrel.Mac 才开始解压、校验签名、准备安装，
// 所以弹出"更新已就绪"时安装不一定能成功，失败会走下面的 error
autoUpdater.on('update-downloaded', (info) => {
    updaterLogger.info('Update downloaded.', info);
    downloading = false;
    updateDownloaded = true;
    dialog.showMessageBox({
        type: 'info',
        buttons: [Locales.__('Update').Restart, Locales.__('Update').Later],
        title: pkg.name,
        message: Locales.__('Update').Downloaded,
        detail: Locales.__('Update').DownloadedDetail
    }).then(({ response }) => {
        // 安装阶段已经出错的话，用户已经看到错误提示，不再重启
        if (response === 0 && updateDownloaded) {
            updaterLogger.info('quitAndInstall');
            autoUpdater.quitAndInstall();
        }
    });
    manualUpdateCheck = false;
});

// Squirrel.Mac 出错时，electron-updater 会发两次 error（转发原生 error 一次，下载流程 reject 再发一次），
// 靠弹框后清掉 manualUpdateCheck、updateDownloaded 避免重复弹框
autoUpdater.on('error', (err) => {
    updaterLogger.error('Auto updater error', err);
    downloading = false;
    if (manualUpdateCheck || updateDownloaded) {
        dialog.showMessageBox({
            type: 'error',
            buttons: ['OK'],
            title: pkg.name,
            message: updateDownloaded ? Locales.__('Update').InstallError : Locales.__('Update').Error,
            detail: updateDownloaded ? `${Locales.__('Update').InstallErrorDetail}\n\n${err.message}` : err.message
        });
    }
    manualUpdateCheck = false;
    updateDownloaded = false;
});

// macOS 的 quitAndInstall 会先关闭所有窗口，全部关闭后才退出并安装，而 before-quit 要等窗口都关闭后才发出。
// 这里提前置 forceQuit，否则主窗口的 close 会被拦截（隐藏到托盘），应用不退出，更新也装不上。
// electron-updater 的 autoUpdater 不转发这个事件，要监听 Electron 原生的 autoUpdater
if (isOsx) {
    nativeAutoUpdater.on('before-quit-for-update', () => {
        updaterLogger.info('before-quit-for-update');
        forceQuit = true;
    });
}

function updateTray(unread = 0) {
    settings.showOnTray = true;

    if (settings.showOnTray) {
        if (tray
            && updateTray.lastUnread === unread) {
            return;
        }

        let contextmenu = Menu.buildFromTemplate(filterMenuTemplate(trayMenu));
        if (!trayIcon) {
            let iconPath;
            if (!isOsx) {
                iconPath = `${workingDir}/images/icon.png`;
            } else {
                iconPath = `${workingDir}/images/tray.png`;
            }
            trayIcon = NativeImage.createFromPath(iconPath);
        }


        // Make sure the last tray has been destroyed
        setTimeout(() => {
            if (!tray) {
                // Init tray icon
                tray = new Tray(trayIcon);
                if (process.platform === 'linux') {
                    tray.setContextMenu(contextmenu);
                }

                tray.on('right-click', () => {
                    tray.popUpContextMenu(contextmenu);
                });

                tray.on('click', () => {
                    mainWindow.show();
                });
            }

            if (isOsx) {
                tray.setTitle(unread > 0 ? ' ' + unread : '');
            }

            tray.setImage(trayIcon);
            execBlink(unread > 0);
            // Avoid tray icon been recreate
            updateTray.lastUnread = unread;
        });
    } else {
        if (!tray) return;

        // if (!isOsx) {
        tray.destroy();
        // }
        tray = null;
    }


}

function createMenu() {
    var template = filterMenuTemplate(mainMenu);
    var menu = Menu.buildFromTemplate(template);

    if (isOsx) {
        Menu.setApplicationMenu(menu);
    } else {
        mainWindow.setMenu(null);
    }
}

function regShortcut() {
    // if(isWin) {
    globalShortcut.register('CommandOrControl+G', () => {
        mainWindow.webContents.toggleDevTools();
    })
    // }
    globalShortcut.register('Control+F5', () => {
        mainWindow.webContents.reload();
    })
    globalShortcut.register('CommandOrControl+shift+a', () => {
        isMainWindowFocusedWhenStartScreenshot = mainWindow.isFocused();
        console.log('isMainWindowFocusedWhenStartScreenshot', mainWindow.isFocused());
        screenshots.startCapture()
    });
    // 调试用，主要用于处理 windows 不能打开子窗口的控制台
    // 打开所有窗口控制台
    globalShortcut.register('ctrl+shift+i', () => {
        let windows = BrowserWindow.getAllWindows();
        windows.forEach(win => win.openDevTools())

    });
    globalShortcut.register('ctrl+shift+d', () => {
        let heapdump = require('@nearform/heap-profiler');
        console.log('generateHeapSnapshot dir', __dirname)
        heapdump.generateHeapSnapshot({
            destination: __dirname + "/" + Date.now() + ".heapsnapshot"
        }, (err) => {
            console.log('generateHeapSnapshot cb', err)
        })
    });
}

const downloadHandler = (event, item, webContents) => {
    // 设置保存路径,使Electron不提示保存对话框。
    // item.setSavePath('/tmp/save.pdf')
    let fileName = downloadFileMap.get(item.getURL()).fileName;
    item.setSaveDialogOptions({defaultPath: fileName})

    item.on('updated', (event, state) => {
        try {
            if (state === 'interrupted') {
                console.log('Download is interrupted but can be resumed')
            } else if (state === 'progressing') {
                if (item.isPaused()) {
                    console.log('Download is paused')
                } else {
                    // console.log(`Received bytes: ${fileName} ${item.getReceivedBytes()}, ${item.getTotalBytes()}`)
                    let downloadFile = downloadFileMap.get(item.getURL());
                    let messageUid = downloadFile.messageUid;
                    webContents.send('file-download-progress', {
                            messageUid: messageUid,
                            receivedBytes: item.getReceivedBytes(),
                            totalBytes: item.getTotalBytes()
                        }
                    );
                }
            }

        } catch (e) {
            console.log('downloadHandler updated error', e)
        }
    })
    item.once('done', (event, state) => {
        try {
            let downloadFile = downloadFileMap.get(item.getURL());
            if (!downloadFile) {
                return;
            }
            let messageUid = downloadFile.messageUid
            if (state === 'completed') {
                console.log('Download successfully')
                webContents.send('file-downloaded', {messageUid: messageUid, filePath: item.getSavePath()});
            } else {
                webContents.send('file-download-failed', {messageUid: messageUid});
                console.log(`Download failed: ${state}`)
            }
            downloadFileMap.delete(item.getURL());

        } catch (e) {
            console.log('downloadHandler done error', e)
        }
    })
}

const createMainWindow = async () => {
    let mainWindowState = windowStateKeeper({
        defaultWidth: 960,
        defaultHeight: 600,
    });

    mainWindow = new BrowserWindow({
        x: mainWindowState.x,
        y: mainWindowState.y,
        width: 960,
        height: 600,
        minWidth: 960,
        minHeight: 600,
        opacity: process.platform === 'win32' ? 0 : 1,
        titleBarStyle: 'hidden',
        trafficLightPosition: {x: 4, y: 8},
        maximizable: false,
        resizable: isDevelopment,
        backgroundColor: 'none',
        // 以下两属性设置时会导致win不能正常unmaximize. electron bug
        // transparent: true,
        // resizable: false,
        webPreferences: {
            scrollBounce: false,
            nodeIntegration: true,
            contextIsolation: false,
            webSecurity: false,
            webviewTag: true,
            zoomFactor: 1.0

            // 如果想打包之后的版本，不能打开调试控制台，请取消下面的注释
            // devTools: !app.isPackaged,
        },
        frame: isOsx,
    });
    mainWindow.center();

    if (process.env.WEBPACK_DEV_SERVER_URL) {
        // Load the url of the dev server if in development mode
        await mainWindow.loadURL(process.env.WEBPACK_DEV_SERVER_URL)
        //if (!process.env.IS_TEST) mainWindow.webContents.openDevTools()
    } else {
        createProtocol('app')
        // Load the index.html when not in development
        mainWindow.loadURL('app://./index.html')
    }
    // mainWindow.webContents.openDevTools()
    mainWindow.webContents.on('did-finish-load', (e) => {
        try {
            mainWindow.show();
            mainWindow.focus();
            if (deepLinkUrl) {
                onDeepLink(deepLinkUrl)
            }
            if (process.platform === 'win32') {
            setTimeout(() => mainWindow.setOpacity(1), 1000 / 60);
            }
        } catch (ex) {
            // do nothing
        }
    });

    // open url in default browser, electron 22-
    mainWindow.webContents.on('will-navigate', (event, url) => {
        event.preventDefault(); // 必须拦截，防止应用刷新/跳转
        if (!isInternalUrl(url)) {
            console.log('will-navigate to external', url)
            shell.openExternal(url);
        }
    });

    if(mainWindow.webContents.setWindowOpenHandler) {
        // open url in default browser, electron 22+
        mainWindow.webContents.setWindowOpenHandler(details => {
            if (!isInternalUrl(details.url)) {
                console.log('main windowOpenHandler external', details.url)
                shell.openExternal(details.url);
            }
            return {action: 'deny'} // 必须返回 deny，防止 Electron 自动打开新窗口
        });
    } else {
        mainWindow.webContents.on('new-window', (event, url) => {
            event.preventDefault();
            if (!isInternalUrl(url)) {
                console.log('opening external url', url)
                shell.openExternal(url);
            }
        });
    }

    const tryRecoverMainWindow = (reason, details) => {
        if (!mainWindow || mainWindow.isDestroyed()) {
            return;
        }
        const now = Date.now();
        if (!mainWindowRecoverState.startAt || now - mainWindowRecoverState.startAt > MAIN_WINDOW_RECOVER_WINDOW_MS) {
            mainWindowRecoverState = {
                startAt: now,
                count: 0,
            };
        }
        mainWindowRecoverState.count += 1;
        if (mainWindowRecoverState.count > MAIN_WINDOW_RECOVER_MAX_TIMES) {
            console.error('[main-window-auto-recover] skipped, too many reloads', reason, details);
            return;
        }

        console.error('[main-window-auto-recover] reload main window', reason, details);
        try {
            mainWindow.webContents.reloadIgnoringCache();
        } catch (e) {
            console.error('[main-window-auto-recover] reload failed', e);
        }
    };

    mainWindow.webContents.on('render-process-gone', (event, details) => {
        if (details && details.reason === 'clean-exit') {
            return;
        }
        tryRecoverMainWindow('render-process-gone', details);
    });

    mainWindow.webContents.on('did-fail-load', (event, errorCode, errorDescription, validatedURL, isMainFrame) => {
        if (!isMainFrame || errorCode === 0) {
            return;
        }
        tryRecoverMainWindow('did-fail-load', {errorCode, errorDescription, validatedURL});
    });

    mainWindow.on('close', e => {
        if (forceQuit || !tray || closeWindowToExit) {
            mainWindow = null;
            disconnectAndQuit();
        } else {
            e.preventDefault();
            if (mainWindow.isFullScreen()) {
                mainWindow.setFullScreen(false);
                mainWindow.once('leave-full-screen', () => mainWindow.hide())
            } else {
                mainWindow.hide();
            }
        }
    });

    mainWindow.webContents.session.on('will-download', downloadHandler);

    ipcMain.handle('create-thumbnail', (event, filePath, size) => {
        return NativeImage.createThumbnailFromPath(filePath, size);
    });

    ipcMain.on(IPCEventType.START_SCREEN_SHOT, (event, args) => {
        // console.log('main voip-message event', args);
        // 申请截图权限，由截图插件申请的权限好像是屏幕录制权限，导致无法截图
        if(process.platform === 'openharmony') {
            console.log('Start request screen capture permission');
            systemPreferences.callArkTSFunction('PermissionManagerAdapter.RequestPermissionCode','void', ['screen_capture'])
                .then(r => {
                    // 由于 callArkTSFunction 暂不支持调用的函数callback 返回或异步返回，导致现在无法实现申请结果查询，或检测是否已授权
                    // 故这儿直接尝试进行截图
                    // 截图插件里面，可能会触发屏幕录制权限申请弹框，目前无法去除
                    console.log('request screen capture permission end', r)
        screenShotWindowId = event.sender.id;
        screenshots.startCapture();
                })
        }else {
            screenShotWindowId = event.sender.id;
            screenshots.startCapture();
        }
    });

    ipcMain.on('voip-message', (event, args) => {
        // console.log('main voip-message event', args);
        mainWindow.webContents.send('voip-message', args);
    });

    ipcMain.on('update-call-start-message', (event, args) => {
        // console.log('main update-call-start-message event', args);
        mainWindow.webContents.send('update-call-start-message', args);
    });

    ipcMain.on('conference-request', (event, args) => {
        // console.log('main voip-message event', args);
        mainWindow.webContents.send('conference-request', args);
    });

    ipcMain.on(IPCEventType.START_SCREEN_SHARE, (event, args) => {
        let pointer = screen.getCursorScreenPoint();
        let display = screen.getDisplayNearestPoint(pointer)
        mainWindow.webContents.send(IPCEventType.START_SCREEN_SHARE, {width: display.size.width, ...args});
    });

    ipcMain.on(IPCEventType.STOP_SCREEN_SHARE, (event, args) => {
        mainWindow.webContents.send(IPCEventType.STOP_SCREEN_SHARE, args);
    });

    ipcMain.on(IPCEventType.CLICK_NOTIFICATION, (event, args) => {
        let targetMediaSourceId = args;
        let targetWin = null;
        if (mainWindow.getMediaSourceId() === targetMediaSourceId) {
            targetWin = mainWindow;
        } else {
            for (let win of conversationWindowMap.values()) {
                if (win.getMediaSourceId() === targetMediaSourceId) {
                    targetWin = win;
                    break;
                }
            }
        }
        if (targetWin && !targetWin.isVisible() || targetWin.isMinimized()) {
            targetWin.show();
            targetWin.focus();
        }
    });

    ipcMain.on('exec-blink', (event, args) => {
        var isBlink = args.isBlink;
        execBlink(isBlink, args.interval);
    });

    ipcMain.on(IPCEventType.UPDATE_BADGE, (event, args) => {
        let count = args;
        //if (settings.showOnTray) {
        updateTray(count);
        app.badgeCount = count;
        //}
    });

    ipcMain.on(IPCEventType.FILE_PASTE, (event) => {
        let args = {hasImage: false};

        if (process.platform !== 'linux') {
            const clipboardEx = require('electron-clipboard-ex')
            // only support windows and mac
            if (clipboardEx) {
                const filePaths = clipboardEx.readFilePaths();
                if (filePaths && filePaths.length > 0) {
                    args = {
                        files: [],
                    };
                    filePaths.forEach(path => {
                        let stat = fs.statSync(path);
                        if (stat.isFile()) {
                            args.files.push({
                                path: path,
                                name: nodePath.basename(path),
                                size: stat.size,
                            })
                        }
                    })
                }
            }

            args.hasFile = args.files && args.files.length > 0;
        }

        if (!args.hasFile) {
            let image = clipboard.readImage();
            console.log('file-paste', image.isEmpty(), image.isTemplateImage(), image.isMacTemplateImage);
            if (!image.isEmpty()) {
                let filename = tmp.tmpNameSync() + '.png';

                args = {
                    hasImage: true,
                    filename: filename,
                    raw: image.toPNG(),
                };

                fs.writeFileSync(filename, image.toPNG());
            }
        }

        event.returnValue = args;
    });
    ipcMain.on(IPCEventType.PASTE, (event) => {
        event.sender.paste();
    });
    ipcMain.on(IPCEventType.FILE_COPY, (event, args) => {
        if (process.platform !== 'linux') {
            const clipboardEx = require('electron-clipboard-ex')
            console.log('copy path', args.path);
            clipboardEx.writeFilePaths([args.path]);
        }
    });

    ipcMain.on(IPCEventType.DOWNLOAD_FILE, async (event, args) => {
        let remotePath = args.remotePath;
        let messageUid = args.messageUid;
        let windowId = args.windowId;
        remotePath = remotePath.replace(':80/', '/');
        downloadFileMap.set(encodeURI(remotePath), {messageUid: messageUid, fileName: args.fileName, windowId: windowId});

        let windows = BrowserWindow.getAllWindows();
        windows.forEach(w => {
            if (w.getMediaSourceId() === windowId) {
                w.webContents.downloadURL(remotePath)
            }
        })
    });

    ipcMain.on(IPCEventType.SHOW_FILE_WINDOW, async (event, args) => {
        console.log('on show-file-window', fileWindow, args)
        if (!fileWindow) {
            let win = createWindow(args.url, 960, 600, 640, 400, true, true);

            // win.webContents.openDevTools();
            win.on('close', () => {
                fileWindow = null;
            });
            win.webContents.session.on('will-download', downloadHandler);
            win.show();
            fileWindow = win;
        } else {
            fileWindow.show();
            fileWindow.focus();
        }
    });

    ipcMain.on(IPCEventType.SHOW_MULTIMEDIA_PREVIEW_WINDOW, async (event, args) => {
        console.log('on show-multimedia-preview-window', multimediaPreviewWindow, args)
        if (!multimediaPreviewWindow) {
            // 窗口固定为默认大小，不随图片/视频尺寸变化；标题栏由预览页面的工具栏自绘
            let win = createWindow(args.url, 960, 680, 640, 480, true, true, false, false, false,
                isOsx ? {titleBarStyle: 'hidden', trafficLightPosition: {x: 14, y: 16}} : {frame: false});

            // win.webContents.openDevTools();
            win.on('close', () => {
                multimediaPreviewWindow = null;
            });
            win.webContents.on('unload', () => {
                win.loadURL('about:blank')
            });
            win.center();
            win.show();
            multimediaPreviewWindow = win;
        } else {
            multimediaPreviewWindow.webContents.loadURL(args.url);
            multimediaPreviewWindow.show();
            multimediaPreviewWindow.focus();
        }
    });
    ipcMain.on(IPCEventType.SHOW_COMPOSITE_MESSAGE_WINDOW, async (event, args) => {
        console.log('on show-composite-message-window', args)
        let messageUid = args.messageUid;
        let url = messageUid ? (args.url + ('?messageUid=' + messageUid)) : args.url;
        let win = compositeMessageWindows.get(url);
        if (win && !win.isDestroyed()) {
            win.show();
            win.focus();
            return;
        }
        win = createWindow(url, 960, 600, 640, 400, false, false);
        compositeMessageWindows.set(url, win);
        win.on('close', () => {
            compositeMessageWindows.delete(url);
        });
        win.show();
    });

    ipcMain.on(IPCEventType.OPEN_H5_APP_WINDOW, async (event, args) => {
        console.log('on open-h5-app-window', args)
        let win = openPlatformAppHostWindows.get(args.hostUrl);
        if (!win) {
            win = createWindow(args.url, 960, 600, 640, 400, true, true);
            openPlatformAppHostWindows.set(args.hostUrl, win);
            win.on('close', () => {
                openPlatformAppHostWindows.delete(args.hostUrl);
            });
            win.show();
        } else {
            win.webContents.send('new-open-platform-app-tab', args);
            win.show();
            win.focus();
        }
    });

    ipcMain.on(IPCEventType.WORKSPACE_NEW_TAB_WEB_CONTENT, async (event, args) => {
        console.log('on workspace-new-tab-web-content', args)
        let id = args.id;
        let _webContents = webContents.fromId(id)
        if(_webContents.setWindowOpenHandler){
            _webContents.setWindowOpenHandler(details => {
                console.log('workspace windowOpenHandler', details)
                mainWindow.webContents.send(IPCEventType.WORKSPACE_ADD_NEW_TAB, {url: encodeURI(details.url), frameName: details.frameName})
                return {action: 'deny'}
            });
        } else {
            _webContents.on('new-window', (event, url, frameName, disposition, options, additionalFeatures) => {
                console.log('workspace new-window', event, url)
                mainWindow.webContents.send(IPCEventType.WORKSPACE_ADD_NEW_TAB, {url: encodeURI(url), frameName: frameName})
            })
        }
    });

    ipcMain.on(IPCEventType.showConversationMessageHistoryPage, async (event, args) => {
        console.log(`on ${IPCEventType.showConversationMessageHistoryPage}`, conversationMessageHistoryMessageWindow, args)
        // keyword 用于从通用搜索「命中多条聊天记录」进入时带入关键词
        let query = `type=${args.type}&target=${args.target}&line=${args.line}`;
        if (args.keyword) {
            query += `&keyword=${encodeURIComponent(args.keyword)}`;
        }
        if (!conversationMessageHistoryMessageWindow) {
            let url = args.url + ('?' + query)
            // 参考微信聊天记录窗口：窄长、可调整大小，高度不超过当前屏幕可用区域
            let workArea = screen.getDisplayNearestPoint(screen.getCursorScreenPoint()).workArea;
            let height = Math.min(720, workArea.height - 40);
            conversationMessageHistoryMessageWindow = createWindow(url, 570, height, 480, Math.min(520, height), true, false, false, false);
            conversationMessageHistoryMessageWindow.on('close', () => {
                conversationMessageHistoryMessageWindow = null;
            });
            conversationMessageHistoryMessageWindow.show();
        } else {
            let url = args.url + ('?' + query)
            try {
                await conversationMessageHistoryMessageWindow.loadURL(url)
            } catch (e) {
                // 不知道为啥，loadURL 会失败，reload 就好了
                conversationMessageHistoryMessageWindow.reload();
            }
            conversationMessageHistoryMessageWindow.show();
            conversationMessageHistoryMessageWindow.focus();
        }
    });

    ipcMain.on(IPCEventType.showMessageHistoryPage, async (event, args) => {
        console.log(`on ${IPCEventType.showMessageHistoryPage}`, messageHistoryMessageWindow, args)
        if (!messageHistoryMessageWindow) {
            messageHistoryMessageWindow = createWindow(args.url, 960, 600, 640, 400, false, false, true);
            messageHistoryMessageWindow.on('close', () => {
                messageHistoryMessageWindow = null;
            });
            messageHistoryMessageWindow.show();
        } else {
            messageHistoryMessageWindow.show();
            messageHistoryMessageWindow.focus();
        }
    });

    // 设置等页面的独立窗口。URL 由渲染进程拼好（如 #/setting），单实例复用
    const showPageWindow = (current, url, width, height, minWidth, minHeight, onClosed, extraOptions = {}) => {
        if (current && !current.isDestroyed()) {
            if (current.webContents.getURL() !== url) {
                current.loadURL(url);
            }
            current.show();
            current.focus();
            if (current.moveTop) {
                current.moveTop();
            }
            return current;
        }
        let win = createWindow(url, width, height, minWidth, minHeight, true, false, true, false, true, extraOptions);
        // 和主窗口一样：页面里的链接不许把窗口导走，外部地址交给系统浏览器
        win.webContents.on('will-navigate', (e, navUrl) => {
            e.preventDefault();
            if (!isInternalUrl(navUrl)) {
                shell.openExternal(navUrl);
            }
        });
        // 用 closed：设置窗口备份中会在 beforeunload 里拦下关窗，close 事件发出时窗口不一定真关了
        win.on('closed', onClosed);
        clampToScreen(win, mainWindow);
        win.show();
        return win;
    };

    ipcMain.on(IPCEventType.SHOW_SETTINGS_WINDOW, (event, args) => {
        // 窗口开着 node，只加载应用自己的页面
        if (!args || !args.url || !isInternalUrl(args.url)) {
            return;
        }
        // 设置窗口只留关闭：不能最小化、最大化，macOS 绿灯也不能全屏
        settingsWindow = showPageWindow(settingsWindow, args.url, 880, 640, 720, 520, () => {
            settingsWindow = null;
        }, {minimizable: false, fullscreenable: false});
    });

    ipcMain.on(IPCEventType.CLOSE_SUB_WINDOWS, () => {
        closeSubWindows();
    });

    ipcMain.on(IPCEventType.showConversationFloatPage, async (event, args) => {
        console.log(`on ${IPCEventType.showConversationFloatPage}`, messageHistoryMessageWindow, args)
        let url = args.url + (`?type=${args.type}&target=${args.target}&line=${args.line}`)
        let key = args.type + '-' + args.target + '-' + args.line;
        let win = conversationWindowMap.get(key);
        if (!win) {
            win = createWindow(url, 960, 600, 480, 320, true, true, true);
            win.on('close', () => {
                conversationWindowMap.delete(key);
                mainWindow.send('floating-conversation-window-closed', {
                        type: args.type,
                        target: args.target,
                        line: args.line
                    }
                );
            });
            win.show();
            conversationWindowMap.set(key, win);
        } else {
            win.show();
            win.focus();
        }
    });

    ipcMain.on(IPCEventType.OPEN_MAIN_DEV_TOOLS, async (event, args) => {
            if (isDevelopment) mainWindow.webContents.openDevTools()
    });

    // 直接在ui层处理了
    // ipcMain.on('open-file', async (event, filename) => {
    //     shell.openItem(filename);
    // });
    //
    // ipcMain.on('open-folder', async (event, dir) => {
    //     shell.openItem(dir);
    // });

    ipcMain.on('open-map', (event, args) => {
        event.preventDefault();
        shell.openExternal(args.map);
    });

    ipcMain.on(IPCEventType.IS_SUSPEND, (event, args) => {
        event.returnValue = isSuspend;
    });

    ipcMain.on(IPCEventType.LOGIN, (event, args) => {
        closeWindowToExit = args.closeWindowToExit;
        mainWindow.resizable = true;
        mainWindow.maximizable = true;
        mainWindow.minimizable = true;
        mainWindow.setMinimumSize(960, 600);
        mainWindow.setSize(mainWindowState.width, mainWindowState.height);
        mainWindow.center();
        // 主窗口 reload（崩溃自动恢复、Ctrl+F5、开发时页面整页刷新）后会自动登录、再发一次 LOGIN，中间没有 LOGOUT；
        // manage() 每次都往窗口上加一套 resize/move/close/closed 监听，先 unmanage 再 manage，不然会一直叠加
        mainWindowState.unmanage();
        mainWindowState.manage(mainWindow);

        userId = args.userId
        // for multi-instance
        // app.requestSingleInstanceLock({userId: args.userId})
    });

    ipcMain.on(IPCEventType.LOGOUT, (event, args) => {
        closeSubWindows();
        // 可能是在设置窗口里退出的，把主窗口（登录页）带到前面
        mainWindow.show();
        mainWindow.focus();
        mainWindowState.unmanage();
        mainWindow.resizable = isDevelopment;
        mainWindow.maximizable = false;
        mainWindow.setMinimumSize(400, 500);
        mainWindow.setSize(400, 500);
        mainWindow.center();

        // 清未读数
        updateTray(0);
        app.badgeCount = 0;

        // 请缓存
        session.defaultSession.clearCache();
        session.defaultSession.clearAuthCache();
        session.defaultSession.clearStorageData();
    });

    ipcMain.on(IPCEventType.RESTART_APP, (event, args) => {
        app.relaunch({ args: process.argv.slice(1).concat(['--relaunch']) });
        app.exit(0);
    });

    ipcMain.on(IPCEventType.RESIZE_LOGIN_WINDOW, (event, args) => {
        mainWindowState.unmanage();
        mainWindow.resizable = isDevelopment;
        mainWindow.maximizable = false;
        mainWindow.setMinimumSize(400, 500);
        mainWindow.setSize(400, 500);
        mainWindow.center();
    });

    ipcMain.on(IPCEventType.ENABLE_CLOSE_WINDOW_TO_EXIT, (event, enable) => {
        closeWindowToExit = enable;
    });

    ipcMain.on('start-secret-server', (event, args) => {
        startSecretDecodeServer(args.port);
    })
    ipcMain.on('start-op-server', (event, args) => {
        startOpenPlatformServer(args.port);
    })

    ipcMain.handle('getMediaSourceId', (event, args) => {
        // BrowserWindow.fromBrowserView 在新版本已移除；webview 内的采集请求回退到主窗口。
        let senderWindow = BrowserWindow.fromWebContents(event.sender); // BrowserWindow or null
        senderWindow = senderWindow ? senderWindow : mainWindow;
        return senderWindow.getMediaSourceId();
    });

    ipcMain.handle(IPCEventType.GET_SOURCE, (event, args) => {
        return desktopCapturer.getSources(args)
    });

    powerMonitor.on('resume', () => {
        isSuspend = false;
        mainWindow.webContents.send('os-resume');
        proto.onAppResume();
    });

    powerMonitor.on('suspend', () => {
        isSuspend = true;
        proto.onAppSuspend();
    });

    if (isOsx) {
        app.setAboutPanelOptions({
            applicationName: pkg.productName,
            applicationVersion: pkg.version,
            copyright: 'Made with 💖 by wildfiechat. \n https://github.com/wildfirechat/vue-pc-chat',
            version: pkg.version
        });
    }

    [imagesCacheDir, voicesCacheDir].map(e => {
        if (!fs.existsSync(e)) {
            fs.mkdirSync(e);
        }
    });

    mainWindow.webContents.setUserAgent('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_12_6) AppleWebKit/603.3.8 (KHTML, like Gecko) Version/10.1.2 Safari/603.3.8');
    // Protocol handler for win32
    if (process.platform === 'win32') {
        // Keep only command line / deep linked arguments
        let args = process.argv.slice(1)
        if (args.length > 0 && args[0].startsWith(DEEP_LINK_PROTOCOL + "://")) {
            deepLinkUrl = args[0];
        }
    }
    createMenu();
};

// TODO titleBarStyle
// 把新窗口放到参考窗口附近，并保证整窗落在某个显示器的工作区里
function clampToScreen(win, refWin) {
    try {
        const {screen} = require('electron');
        const bounds = win.getBounds();
        let display = null;
        if (refWin && !refWin.isDestroyed()) {
            display = screen.getDisplayMatching(refWin.getBounds());
        }
        if (!display) {
            display = screen.getPrimaryDisplay();
        }
        const area = display.workArea;
        const x = refWin && !refWin.isDestroyed()
            ? Math.round(refWin.getBounds().x + 40)
            : Math.round(area.x + (area.width - bounds.width) / 2);
        const y = refWin && !refWin.isDestroyed()
            ? Math.round(refWin.getBounds().y + 40)
            : Math.round(area.y + (area.height - bounds.height) / 2);
        win.setBounds({
            x: Math.max(area.x, Math.min(x, area.x + area.width - bounds.width)),
            y: Math.max(area.y, Math.min(y, area.y + area.height - bounds.height)),
            width: Math.min(bounds.width, area.width),
            height: Math.min(bounds.height, area.height),
        });
    } catch (e) {
        console.warn('clampToScreen failed', e && e.message);
    }
}

// 放在模块级：主窗口和 createWindow 创建的子窗口都要用
function isInternalUrl(url) {
    if (!url || url === 'about:blank') {
        return true;
    }
    if (process.env.WEBPACK_DEV_SERVER_URL && url.startsWith(process.env.WEBPACK_DEV_SERVER_URL)) {
        return true;
    }
    if (url.startsWith('app://')) {
        return true;
    }
    return false;
}

// 退出登录、被踢下线等回到登录页时，关掉所有子窗口：里面都是上一个账号的东西（对齐 wf-enterprise-chat cc6e5d78）。
// 通话窗口由通话自己收尾（avenginekitproxy.forceCloseVoipWindow），截图窗口是复用的，都不动
function closeSubWindows() {
    BrowserWindow.getAllWindows().forEach(win => {
        if (win === mainWindow || win.isDestroyed()) {
            return;
        }
        if (screenshots && win === screenshots.$win) {
            return;
        }
        if (win.webContents.getURL().indexOf('#/voip') >= 0) {
            return;
        }
        // 设置窗口备份中会在 beforeunload 里拦下关窗，这里不管，直接关
        win.webContents.once('will-prevent-unload', e => e.preventDefault());
        win.close();
    });
}

function createWindow(url, w, h, mw, mh, resizable = true, maximizable = true, showTitle = true, webSecurity = false, minimizable = true, extraOptions = {}) {
    let win = new BrowserWindow(
        {
            width: w,
            height: h,
            minWidth: mw,
            minHeight: mh,
            resizable: resizable,
            maximizable: maximizable,
            minimizable: minimizable,
            titleBarStyle: showTitle ? 'default' : 'hiddenInset',
            // titleBarStyle: 'customButtonsOnHover',
            webPreferences: {
                scrollBounce: false,
                nodeIntegration: true,
                contextIsolation: false,
                webviewTag: true,
                webSecurity: webSecurity,
            },
            // frame:false
            ...extraOptions,
        }
    );
    win.removeMenu();

    win.loadURL(url);
    console.log('create windows url', url)
    if(win.webContents.setWindowOpenHandler){
        win.webContents.setWindowOpenHandler(details => {
            if (!isInternalUrl(details.url)) {
                console.log('main windowOpenHandler external', details.url)
                shell.openExternal(details.url);
            }
            return {action: 'deny'} // 必须返回 deny，防止 Electron 自动打开新窗口
        });
    }else {
        win.webContents.on('new-window', (event, url) => {
            event.preventDefault();
            console.log('new-windows', url)
            shell.openExternal(url);
        });
    }
    return win;
}

// deep link，需要和 vue.config.js 里面的 wf-deep-linking 对应上
const DEEP_LINK_PROTOCOL = 'wfc';
let deepLinkUrl;

function onDeepLink(url) {
    console.log('onOpenDeepLink', url)
    deepLinkUrl = url;
    if (mainWindow) {
        mainWindow.webContents.send('deep-link', url);
    }
}

app.setAsDefaultProtocolClient(DEEP_LINK_PROTOCOL);
// pls refer to: https://blog.csdn.net/youyudexiaowangzi/article/details/118676790
// windows 7、openharmony 模拟器，如果启动黑屏，请将下面注释打开
//app.disableHardwareAcceleration();
if((process.platform === 'openharmony' && process.env.NODE_ENV !== 'production')
    || (process.platform === 'win32' && os.release().startsWith('6.1'))) {
    app.disableHardwareAcceleration();
}

app.on('open-url', (event, url) => {
    onDeepLink(url);
})

app.setName(pkg.name);
const icon = `${workingDir}/images/dock.png`;
isDevelopment && app.dock && app.dock.setIcon(icon);

// comment the following for multi-instance, start
if (!app.requestSingleInstanceLock()) {
    console.log('only allow start one instance!')
    app.quit()
}
// end

app.on('second-instance', (event, argv, workingDir, additionalData) => {
    // for multi-instance
    // if (additionalData && additionalData.userId && additionalData.userId === userId){
    //     app.quit()
    // }
    if (mainWindow) {
        if (mainWindow.isMinimized()) mainWindow.restore()
        mainWindow.focus()
        mainWindow.show()
    }
    let url = argv.find((arg) => arg.startsWith(DEEP_LINK_PROTOCOL));
    if (url) {
        onDeepLink(url)
    }
})

// windows上，需要正确设置appUserModelId，才能正常显示通知，不然通知的应用标识会显示为：electron.app.xxx
app.on('will-finish-launching', () => {
    app.setAppUserModelId(pkg.appId)
})

/** 给本地文件响应补 CORS 头：app:// 页面跨源加载图片/音视频/字体需要。 */
async function withCorsHeaders(response) {
    try {
        const headers = new Headers(response.headers);
        headers.set('Access-Control-Allow-Origin', '*');
        return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
    } catch (e) {
        return response;
    }
}

function registerLocalResourceProtocol() {
    // Electron 25+ 用 protocol.handle 取代了 registerFileProtocol。
    // 交给 net.fetch(file://) 读取本地文件，保留流式/ Range 支持（音视频拖动）。
    protocol.handle('local-resource', (request) => {
        const url = request.url.replace(/^local-resource:\/\//, '');
        // Decode URL to prevent errors when loading filenames with UTF-8 chars or chars like "#"
        const decodedUrl = decodeURI(url) // Needed in case URL contains spaces
        try {
            return net.fetch(pathToFileURL(decodedUrl).toString(), { bypassCustomProtocolHandlers: true })
                .then(withCorsHeaders);
        } catch (error) {
            console.error('ERROR: registerLocalResourceProtocol: Could not get file path:', error);
            return new Response('not found', { status: 404 });
        }
    });

    protocol.handle('file', (request) => {
        // bypassCustomProtocolHandlers 防止再次进入本处理器造成递归。
        return net.fetch(request.url, { bypassCustomProtocolHandlers: true }).then(withCorsHeaders);
    });
}

app.on('ready', () => {
        // 渲染进程的 axios/图片等请求走 Chromium，先把内置自签证书装上，必须在窗口发起请求之前
        installSelfSignedCertificateSupport();

        initProtoMain(proto);
        // initRCMain(rcProto);

        createMainWindow();

        regShortcut();

        registerLocalResourceProtocol();

        screenshots = new Screenshots({
            // 带时间戳的日志，用于定位截图各阶段（capture/reset/show）耗时
            logger: (...args) => console.log('[screenshots]', Date.now(), ...args),
            singleWindow: true,
        })

        // node-screenshots 在 macOS 15+ 抓屏必定失败，在 Windows 上因 Electron 不允许原生模块创建外部 Buffer 也必定失败（Failed to create napi buffer），
        // 失败后再回退到 desktopCapturer，白白浪费时间。这里 macOS 直接使用系统 screencapture，Windows 直接使用 desktopCapturer
        if (process.platform === 'darwin' || process.platform === 'win32') {
            const originCapture = screenshots.capture.bind(screenshots);
            const captureWithScreencapture = async (display, file) => {
                const {x, y, width, height} = display;
                await new Promise((resolve, reject) => {
                    require('child_process').execFile('screencapture', ['-x', '-t', 'png', `-R${x},${y},${width},${height}`, file],
                        {timeout: 5000}, err => err ? reject(err) : resolve());
                });
                const data = fs.readFileSync(file);
                if (data.length === 0) {
                    throw new Error('empty screencapture');
                }
                return 'data:image/png;base64,' + data.toString('base64');
            };
            const captureWithDesktopCapturer = async (display) => {
                const sources = await desktopCapturer.getSources({
                    types: ['screen'],
                    thumbnailSize: {width: display.width, height: display.height}
                });
                const source = sources.length === 1
                    ? sources[0]
                    : sources.find(s => s.display_id === display.id.toString() || s.id.startsWith(`screen:${display.id}:`));
                if (!source || source.thumbnail.isEmpty()) {
                    throw new Error("Can't find screen source");
                }
                return source.thumbnail.toDataURL();
            };
            screenshots.capture = async (display) => {
                const file = tmp.tmpNameSync() + '.png';
                try {
                    return process.platform === 'darwin'
                        ? await captureWithScreencapture(display, file)
                        : await captureWithDesktopCapturer(display);
                } catch (e) {
                    console.log('capture failed, fallback', e);
                    return originCapture(display);
                } finally {
                    fs.unlink(file, () => {
                    });
                }
            };
        }

        // electron-screenshots 自身没有处理 Esc：截图时按 Esc 没反应，只能去点「取消」按钮。
        // 这里监听截图页面（BrowserView）的键盘事件，按 Esc 时走和「取消」按钮完全相同的 ipc，
        // 由库自己复位并隐藏截图窗口，同时触发下面注册的 cancel 回调（恢复主窗口显示等）。
        // $view 在 Screenshots 构造时就创建好了，所以这里绑定一次即可。
        {
            const screenshotWebContents = screenshots && screenshots.$view && screenshots.$view.webContents;
            if (screenshotWebContents && !screenshotWebContents.isDestroyed()) {
                screenshotWebContents.on('before-input-event', (event, input) => {
                    if (input.type !== 'keyDown' || (input.key !== 'Escape' && input.code !== 'Escape')) {
                        return;
                    }
                    console.log('[screenshots] esc pressed, cancel');
                    // 阻止 Esc 继续传给页面（避免编辑文字时被输入框吃掉）
                    event.preventDefault();
                    ipcMain.emit('SCREENSHOTS:cancel');
                });
            }
        }

        const onScreenShotEnd = (result) => {
            console.log('onScreenShotEnd', isMainWindowFocusedWhenStartScreenshot, screenShotWindowId);
            if (isMainWindowFocusedWhenStartScreenshot) {
                if (result) {
                    mainWindow.webContents.send('screenshots-ok', result);
                }
                mainWindow.show();
                isMainWindowFocusedWhenStartScreenshot = false;
            } else if (screenShotWindowId) {
                let windows = BrowserWindow.getAllWindows();
                let tms = windows.filter(win => win.webContents.id === screenShotWindowId);
                if (tms.length > 0) {
                    if (result) {
                        tms[0].webContents.send('screenshots-ok', result);
                    }
                    tms[0].show();
                }
                screenShotWindowId = 0;
            }
        }

        // 点击确定按钮回调事件
        screenshots.on('ok', (e, buffer, bounds) => {
            let filename = tmp.tmpNameSync() + '.png';
            let image = NativeImage.createFromBuffer(buffer);
            fs.writeFileSync(filename, image.toPNG());

            console.log('screenshots ok', e)
            onScreenShotEnd({filePath: filename});
        })

        // 点击取消按钮回调事件
        screenshots.on('cancel', e => {
            // 执行了preventDefault
            // 点击取消不会关闭截图窗口
            // e.preventDefault()
            // console.log('capture', 'cancel2')
            console.log('screenshots cancel', e)
            onScreenShotEnd()
        })
        // 点击保存按钮回调事件
        screenshots.on('save', (e, {viewer}) => {
            console.log('screenshots save', e)
            onScreenShotEnd()
        })
        session.defaultSession.webRequest.onBeforeSendHeaders(
            (details, callback) => {
                // 可根据实际需求，配置 Origin，默认置为空
                // details.requestHeaders.Origin = '';
                callback({cancel: false, requestHeaders: details.requestHeaders});
            }
        );
        try {
            updateTray()
        } catch (e) {
            // do nothing
        }

        // 如需启动后自动检查更新，请取消下面注释
        // if (isAutoUpdaterSupported()) {
        //     setTimeout(() => {
        //         requestCheckForUpdates(false);
        //     }, 60 * 1000); // 启动1分钟后检查
        // }

        ipcMain.on(IPCEventType.CHECK_FOR_UPDATES, (event, args = {}) => {
            checkForUpdates(args.manual !== false, args.server);
        });

        ipcMain.handle('is-updater-configured', () => {
            return shouldShowUpdateMenu();
        });

        ipcMain.handle('get-app-version', () => {
            return app.getVersion();
        });

    }
);

// app.on('window-all-closed', () => {
//     if (process.platform !== 'darwin') {
//         app.quit()
//     }
// })

app.on('before-quit', () => {
    // Fix issues #14
    forceQuit = true;

    if (!tray) return;
    // if (!isOsx) {
    tray.destroy();
    tray = null;
    // }
});
app.on('activate', e => {
    if (!mainWindow.isVisible()) {
        mainWindow.show();
    }
});

function disconnectAndQuit() {
    proto.setConnectionStatusListener(() => {
        // 仅仅是为了让渲染进程不收到 ConnectionStatusLogout
        // do nothing
    });
    proto.disconnect(0);
    setTimeout(() => {
        app.quit();
    }, 1000)
}

function clearBlink() {
    if (blink) {
        clearInterval(blink)
    }
    blink = null
}

let blinkIcons;

function execBlink(flag, _interval) {
    let interval = _interval ? _interval : 500;
    if (!blinkIcons) {
        blinkIcons = [NativeImage.createFromPath(`${workingDir}/images/tray.png`),
            NativeImage.createFromPath(`${workingDir}/images/Remind_icon.png`)];
    }

    let count = 0;
    if (flag) {
        if (blink) {
            return;
        }
        blink = setInterval(function () {
            toggleTrayIcon(blinkIcons[count++]);
            count = count > 1 ? 0 : 1;
        }, interval);
    } else {
        clearBlink();
        toggleTrayIcon(blinkIcons[0]);
    }

}

function toggleTrayIcon(icon) {
    if (tray) {
        tray.setImage(icon);
    }
}

var secretDecodeServer;

function startSecretDecodeServer(port) {
    if (secretDecodeServer) {
        return;
    }
    console.log('startSecretDecodeServer', port)
    let http = require('http');
    let url = require('url')
    let https = require('https');
    secretDecodeServer = http.createServer((req, orgRes) => {
        console.log('req', req.url);
        let urlWithStringQuery = url.parse(req.url, true);
        let target = urlWithStringQuery.query.target;
        let mediaUrl = urlWithStringQuery.query.url;

        if (!target || !mediaUrl) {
            orgRes.statusCode = 403;
            orgRes.end('invalid request');
            return;
        }

        let protocol = mediaUrl.startsWith("https") ? https : http
        // https 使用支持内置自签证书的 agent
        let options = protocol === https ? {agent: selfSignedHttpsAgent} : {}

        protocol.get(mediaUrl, options, res => {
            let data = [];
            res.on('data', function (chunk) {
                data.push(chunk);
            }).on('end', function () {
                //at this point data is an array of Buffers
                //so Buffer.concat() can make us a new Buffer
                //of all of them together
                let buffer = Buffer.concat(data);
                let ab = toArrayBuffer(buffer);
                let decodedAb = proto.decodeSecretChatMediaData(target, ab);
                let decodedBuff = toBuffer(decodedAb);

                let rawHeaders = res.rawHeaders;
                for (let i = 0; i < rawHeaders.length;) {
                    if (rawHeaders[i] !== 'Content-Length' && rawHeaders[i] !== 'content-Length') {
                        orgRes.setHeader(rawHeaders[i], rawHeaders[i + 1])
                    }
                    i += 2;
                }
                orgRes.setHeader('Content-Length', decodedBuff.byteLength)
                orgRes.end(decodedBuff)
            });

        });
    });
    secretDecodeServer.listen(port, 'localhost', function () {
        // do nothing
    });
}

var openPlatformServer;

function startOpenPlatformServer(port) {
    if (openPlatformServer) {
        return
    }
    const WebSocket = require('ws');
    const wss = new WebSocket.Server({host: '127.0.0.1', port: port ? port : 7983});

    console.log('starting websocket server...');
    wss.on('connection', (ws) => {
        console.log('op server, connection')
        ws.on('message', (data) => {
            wss.clients.forEach((client) => {
                if (client.readyState === WebSocket.OPEN) {
                    client.send(data);
                }
            });
        });
    });

    openPlatformServer = wss;
}

function toArrayBuffer(buf) {
    const ab = new ArrayBuffer(buf.length);
    const view = new Uint8Array(ab);
    for (let i = 0; i < buf.length; ++i) {
        view[i] = buf[i];
    }
    return ab;
}

function toBuffer(ab) {
    const buf = Buffer.alloc(ab.byteLength);
    const view = new Uint8Array(ab);
    for (let i = 0; i < buf.length; ++i) {
        buf[i] = view[i];
    }
    return buf;
}

// ===================== 实时语音识别 =====================
// 渲染进程的 AsrWebSocketClient 通过 IPC 在主进程建立 WebSocket 连接：浏览器的 WebSocket 不能设置 authCode header，
// 也不会使用内置的自签名证书，主进程的 ws 两者都可以
// key 是 `${webContents.id}-${连接 ID}`
const asrStreamSockets = new Map();

ipcMain.on(IPCEventType.ASR_STREAM_CONNECT, (event, {id, url, authCode}) => {
    const WebSocket = require('ws');
    const sender = event.sender;
    const key = `${sender.id}-${id}`;
    const notify = (args) => {
        if (!sender.isDestroyed()) {
            sender.send(IPCEventType.ASR_STREAM_EVENT, {id, ...args});
        }
    };

    let ws;
    try {
        ws = new WebSocket(url, {
            // asr-api 从这个 HTTP header 中取认证码
            headers: authCode ? {authCode} : {},
            handshakeTimeout: 5000,
            agent: url.startsWith('wss:') ? selfSignedHttpsAgent : undefined,
        });
    } catch (e) {
        // 地址格式错误等
        notify({type: 'error', message: e.message});
        return;
    }
    // 窗口关闭时断开连接
    const onSenderDestroyed = () => ws.terminate();
    sender.once('destroyed', onSenderDestroyed);
    asrStreamSockets.set(key, ws);

    ws.on('open', () => notify({type: 'open'}));
    ws.on('message', (data, isBinary) => {
        if (!isBinary) {
            notify({type: 'message', text: data.toString()});
        }
    });
    ws.on('error', (error) => notify({type: 'error', message: error.message}));
    ws.on('close', (code, reason) => {
        sender.removeListener('destroyed', onSenderDestroyed);
        if (asrStreamSockets.get(key) === ws) {
            asrStreamSockets.delete(key);
        }
        notify({type: 'close', code, reason: reason.toString()});
    });
});

ipcMain.on(IPCEventType.ASR_STREAM_SEND, (event, {id, data}) => {
    const ws = asrStreamSockets.get(`${event.sender.id}-${id}`);
    if (ws && ws.readyState === ws.OPEN) {
        // 字符串是文本消息，Uint8Array 是二进制消息
        ws.send(data);
    }
});

ipcMain.on(IPCEventType.ASR_STREAM_CLOSE, (event, {id}) => {
    const key = `${event.sender.id}-${id}`;
    const ws = asrStreamSockets.get(key);
    if (ws) {
        asrStreamSockets.delete(key);
        ws.close(1000);
    }
});
// =================== 实时语音识别结束 ===================

// Add VOIP window management handlers
ipcMain.handle('create-voip-window', async (event, windowOptions) => {
    try {
        const win = new BrowserWindow(windowOptions);
        const winId = win.id;

        // Set up listeners for window events
        win.on('closed', () => {
            event.sender.send(`voip-window-closed`);
        });

        win.webContents.on('did-finish-load', () => {
            event.sender.send(`voip-window-webContents-did-finish-load`);
        });
        win.loadURL(windowOptions.url)
        win.removeMenu();

        return win.id;
    } catch (error) {
        console.error('Error creating VOIP window:', error);
        return null;
    }
});

import './remote.js'
import * as os from 'os';
