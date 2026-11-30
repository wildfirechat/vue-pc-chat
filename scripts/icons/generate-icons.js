#!/usr/bin/env node
/**
 * 从 build/icon.svg 一键生成各平台图标。
 *
 * 生成内容：
 *  - build/icons/<size>x<size>.png     Linux 桌面/商店（UOS、麒麟、AppImage、deb）与 electron-builder 用
 *  - build/icon-rounded.svg            圆角版矢量图标（商店用 hicolor/scalable/apps 图标，和 PNG 外观一致）
 *  - build/icon.icns                   macOS 应用图标（按 macOS HIG 留白 824/1024 + 柔和阴影，需要 macOS 的 iconutil）
 *  - build/icon.ico                    Windows 应用图标（多尺寸 PNG 压缩 ICO）
 *  - public/favicon.ico                网页 favicon
 *  - public/images/icon.png (256)      主进程窗口/托盘（非 macOS）图标
 *  - public/images/dock.png (256)      macOS 开发态 Dock 图标（同 icon.icns，按 macOS HIG 留白）
 *  - public/images/tray.png (16)       macOS 菜单栏托盘图标
 *  - public/images/tray@2x.png (32)    同上 HiDPI
 *  - src/assets/images/icon.png (256)  登录页/关于页/二维码等界面 logo
 *
 * 用法：
 *   node scripts/icons/generate-icons.js                 # 默认按旧图标风格做 22% 圆角，macOS 图标按 80.5% 留白
 *   node scripts/icons/generate-icons.js --radius 0      # 完全按 SVG 原图（满幅方角）
 *   node scripts/icons/generate-icons.js --radius 22 --mac-scale 80.5 --svg build/icon.svg
 *
 * 依赖：
 *  - playwright-core（随 @matthijsburgh/vue-cli-plugin-electron-builder 安装）用于渲染 SVG；
 *    优先使用本机已安装的 Chrome（channel: 'chrome'），没有则尝试 playwright 自带 chromium。
 *  - iconutil（macOS 自带）用于生成 .icns；在非 macOS 上会跳过 icns 只生成 PNG/ICO。
 *
 * 说明：SVG 是满幅方形背景，macOS/Windows 的应用图标通常需要自带圆角，故默认套用与旧图标一致的
 * 22% 圆角遮罩；需要完全按原图出方角图标时用 --radius 0。
 */
'use strict';

const fs = require('fs');
const path = require('path');
const os = require('os');
const { execFileSync } = require('child_process');

const ROOT = path.resolve(__dirname, '..', '..');
const DEFAULT_SVG = path.join(ROOT, 'build', 'icon.svg');
const ROUNDED_SVG = path.join(ROOT, 'build', 'icon-rounded.svg');

// 需要生成的文件（相对仓库根目录）
const PNG_OUTPUTS = [
    {file: 'build/icons/16x16.png', size: 16},
    {file: 'build/icons/24x24.png', size: 24},
    {file: 'build/icons/32x32.png', size: 32},
    {file: 'build/icons/48x48.png', size: 48},
    {file: 'build/icons/64x64.png', size: 64},
    {file: 'build/icons/96x96.png', size: 96},
    {file: 'build/icons/128x128.png', size: 128},
    {file: 'build/icons/256x256.png', size: 256},
    {file: 'build/icons/512x512.png', size: 512},
    {file: 'build/icons/1024x1024.png', size: 1024},
    {file: 'public/images/icon.png', size: 256},
    {file: 'public/images/dock.png', size: 256, macos: true},
    {file: 'public/images/tray.png', size: 16},
    {file: 'public/images/tray@2x.png', size: 32},
    {file: 'src/assets/images/icon.png', size: 256}
];

// macOS iconset：文件名 -> 复用哪个尺寸
const ICONSET = [
    ['icon_16x16.png', 16],
    ['icon_16x16@2x.png', 32],
    ['icon_32x32.png', 32],
    ['icon_32x32@2x.png', 64],
    ['icon_128x128.png', 128],
    ['icon_128x128@2x.png', 256],
    ['icon_256x256.png', 256],
    ['icon_256x256@2x.png', 512],
    ['icon_512x512.png', 512],
    ['icon_512x512@2x.png', 1024]
];

const ICO_SIZES = [16, 24, 32, 48, 64, 128, 256];
const FAVICON_SIZES = [16, 32, 48, 256];

function parseArgs(argv) {
    const args = {};
    for (let i = 2; i < argv.length; i++) {
        const key = argv[i];
        if (!key.startsWith('--')) continue;
        const name = key.slice(2);
        const next = argv[i + 1];
        if (next === undefined || next.startsWith('--')) {
            args[name] = true;
        } else {
            args[name] = next;
            i++;
        }
    }
    return args;
}

function log(msg) {
    console.log(`[icons] ${msg}`);
}

/**
 * 生成圆角版 SVG：把原 SVG 的内容包一层圆角矩形 clipPath。
 * 这样 PNG 和商店用的矢量图标外观一致（不是对 PNG 后处理）。
 */
function buildRoundedSvg(svgText, radiusPct) {
    const innerMatch = /<svg[^>]*>([\s\S]*)<\/svg>\s*$/i.exec(svgText);
    if (!innerMatch) throw new Error('无法解析 SVG 内容');
    const inner = innerMatch[1];
    const radius = (512 * radiusPct / 100).toFixed(2);
    return '<svg viewBox="0 0 512 512" xmlns="http://www.w3.org/2000/svg">' +
        `<defs><clipPath id="wf-icon-round"><rect width="512" height="512" rx="${radius}" ry="${radius}"/></clipPath></defs>` +
        `<g clip-path="url(#wf-icon-round)">${inner}</g></svg>`;
}

/**
 * 生成 macOS App Icon / Dock 专用 SVG：
 * 按 Apple macOS Big Sur+ HIG 规范，在 1024×1024 画布中图标主体占 824×824（约 80.5%），
 * 四周留出透明安全边距并加柔和投影，避免在 Dock / 访达 / 切换器中显得比其他应用大一圈。
 */
function buildMacosSvg(svgText, radiusPct, macScalePct) {
    const innerMatch = /<svg[^>]*>([\s\S]*)<\/svg>\s*$/i.exec(svgText);
    if (!innerMatch) throw new Error('无法解析 SVG 内容');
    const inner = innerMatch[1];
    const scale = macScalePct / 100;
    const offset = ((512 * (1 - scale)) / 2).toFixed(2);
    const effectiveRadiusPct = radiusPct > 0 ? radiusPct : 22.5;
    const radius = (512 * effectiveRadiusPct / 100).toFixed(2);
    return '<svg viewBox="0 0 512 512" xmlns="http://www.w3.org/2000/svg">' +
        '<defs>' +
        `<clipPath id="wf-icon-mac-round"><rect width="512" height="512" rx="${radius}" ry="${radius}"/></clipPath>` +
        '<filter id="wf-icon-mac-shadow" x="-15%" y="-15%" width="130%" height="135%">' +
        '<feDropShadow dx="0" dy="6" stdDeviation="5" flood-color="#000000" flood-opacity="0.28"/>' +
        '</filter>' +
        '</defs>' +
        `<g filter="url(#wf-icon-mac-shadow)">` +
        `<g transform="translate(${offset}, ${offset}) scale(${scale.toFixed(6)})">` +
        `<g clip-path="url(#wf-icon-mac-round)">${inner}</g>` +
        '</g></g></svg>';
}

/** 用 canvas 渲染 SVG 到指定尺寸的 PNG（返回 Buffer） */
async function renderSvg(page, svgB64, size) {
    const dataUrl = await page.evaluate(async ({svgB64, size}) => {
        const img = new Image();
        img.src = 'data:image/svg+xml;base64,' + svgB64;
        await img.decode();
        const canvas = document.createElement('canvas');
        canvas.width = size;
        canvas.height = size;
        const ctx = canvas.getContext('2d');
        ctx.clearRect(0, 0, size, size);
        ctx.drawImage(img, 0, 0, size, size);
        return canvas.toDataURL('image/png');
    }, {svgB64, size});
    return Buffer.from(dataUrl.split(',')[1], 'base64');
}

/** 多尺寸 PNG 压缩 ICO（与项目原有 icon.ico 格式一致，Windows Vista+ 支持） */
function writeIco(pngs, outFile) {
    const header = Buffer.alloc(6);
    header.writeUInt16LE(0, 0);
    header.writeUInt16LE(1, 2);
    header.writeUInt16LE(pngs.length, 4);
    let offset = 6 + pngs.length * 16;
    const entries = [];
    for (const {size, data} of pngs) {
        const entry = Buffer.alloc(16);
        entry.writeUInt8(size >= 256 ? 0 : size, 0);
        entry.writeUInt8(size >= 256 ? 0 : size, 1);
        entry.writeUInt8(0, 2);
        entry.writeUInt8(0, 3);
        entry.writeUInt16LE(1, 4);
        entry.writeUInt16LE(32, 6);
        entry.writeUInt32LE(data.length, 8);
        entry.writeUInt32LE(offset, 12);
        entries.push(entry);
        offset += data.length;
    }
    fs.mkdirSync(path.dirname(outFile), {recursive: true});
    fs.writeFileSync(outFile, Buffer.concat([header, ...entries, ...pngs.map(p => p.data)]));
    log(`生成 ${path.relative(ROOT, outFile)}（${pngs.map(p => p.size).join('/')}）`);
}

function writeIcns(rendered, outFile) {
    if (process.platform !== 'darwin') {
        log('非 macOS，跳过 .icns（在 macOS 上重新执行可生成）');
        return false;
    }
    // iconutil 要求目录名以 .iconset 结尾
    const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'wf-icons-'));
    const iconsetDir = path.join(tmpRoot, 'icon.iconset');
    fs.mkdirSync(iconsetDir);
    try {
        for (const [name, size] of ICONSET) {
            fs.writeFileSync(path.join(iconsetDir, name), rendered.get(size));
        }
        execFileSync('iconutil', ['-c', 'icns', iconsetDir, '-o', outFile]);
        log(`生成 ${path.relative(ROOT, outFile)}`);
        return true;
    } finally {
        fs.rmSync(tmpRoot, {recursive: true, force: true});
    }
}

async function main() {
    const args = parseArgs(process.argv);
    const svgFile = path.resolve(ROOT, args.svg || DEFAULT_SVG);
    const radiusPct = args.radius === undefined ? 22 : Number(args.radius);
    // macOS Big Sur+ HIG 规范：1024 画布中图标主体 824（80.47%），四边各留约 100px 透明边距
    const macScalePct = args['mac-scale'] === undefined ? (824 / 1024 * 100) : Number(args['mac-scale']);
    if (!fs.existsSync(svgFile)) {
        console.error(`[icons] SVG 不存在：${svgFile}`);
        process.exit(1);
    }
    if (!Number.isFinite(radiusPct) || radiusPct < 0 || radiusPct > 50) {
        console.error('[icons] --radius 取值 0~50（百分比）');
        process.exit(1);
    }
    if (!Number.isFinite(macScalePct) || macScalePct <= 50 || macScalePct > 100) {
        console.error('[icons] --mac-scale 取值 (50, 100]（百分比）');
        process.exit(1);
    }

    let chromium;
    try {
        ({chromium} = require('playwright-core'));
    } catch (e) {
        console.error('[icons] 缺少 playwright-core。它在 @matthijsburgh/vue-cli-plugin-electron-builder 的依赖里；' +
            '如确实没有，执行 npm i -D playwright-core');
        process.exit(1);
    }

    // 圆角版 SVG 作为所有图标的唯一源，保证 PNG / ICNS / ICO / scalable SVG 外观一致
    const sourceSvg = fs.readFileSync(svgFile, 'utf8');
    const effectiveSvg = radiusPct > 0 ? buildRoundedSvg(sourceSvg, radiusPct) : sourceSvg;
    if (radiusPct > 0) {
        fs.writeFileSync(ROUNDED_SVG, effectiveSvg + '\n');
        log(`生成 ${path.relative(ROOT, ROUNDED_SVG)}（${radiusPct}% 圆角）`);
    } else if (fs.existsSync(ROUNDED_SVG)) {
        // 方角模式：删除旧的圆角 SVG，避免商店打包误用
        fs.rmSync(ROUNDED_SVG);
    }

    // 优先用本机 Chrome，没有则用 playwright 自带 chromium
    let browser;
    try {
        browser = await chromium.launch({channel: 'chrome', headless: true});
    } catch (e) {
        try {
            browser = await chromium.launch({headless: true});
        } catch (e2) {
            console.error('[icons] 启动浏览器失败：需要本机安装 Chrome，或执行 npx playwright install chromium。' + e2.message);
            process.exit(1);
        }
    }

    const svgB64 = Buffer.from(effectiveSvg).toString('base64');
    const macSvg = macScalePct < 100 ? buildMacosSvg(sourceSvg, radiusPct, macScalePct) : effectiveSvg;
    const macSvgB64 = Buffer.from(macSvg).toString('base64');
    const page = await browser.newPage({viewport: {width: 8, height: 8}});
    await page.goto('about:blank');

    log(`渲染源：${path.relative(ROOT, svgFile)}，圆角：${radiusPct}%，macOS 主体占比：${macScalePct.toFixed(1)}%`);
    const sizes = [...new Set([...PNG_OUTPUTS.filter(o => !o.macos).map(o => o.size), ...ICO_SIZES, ...FAVICON_SIZES])]
        .sort((a, b) => a - b);
    const rendered = new Map();
    for (const size of sizes) {
        rendered.set(size, await renderSvg(page, svgB64, size));
    }
    const macSizes = [...new Set([...PNG_OUTPUTS.filter(o => o.macos).map(o => o.size), ...ICONSET.map(i => i[1])])]
        .sort((a, b) => a - b);
    const macRendered = new Map();
    for (const size of macSizes) {
        macRendered.set(size, await renderSvg(page, macSvgB64, size));
    }
    await browser.close();

    for (const {file, size, macos} of PNG_OUTPUTS) {
        const abs = path.join(ROOT, file);
        fs.mkdirSync(path.dirname(abs), {recursive: true});
        fs.writeFileSync(abs, (macos ? macRendered : rendered).get(size));
        log(`生成 ${file}（${size}x${size}${macos ? '，macOS HIG 留白' : ''}）`);
    }

    writeIco(ICO_SIZES.map(size => ({size, data: rendered.get(size)})), path.join(ROOT, 'build', 'icon.ico'));
    writeIco(FAVICON_SIZES.map(size => ({size, data: rendered.get(size)})), path.join(ROOT, 'public', 'favicon.ico'));
    writeIcns(macRendered, path.join(ROOT, 'build', 'icon.icns'));

    log('完成。改完图标后记得重新打包（mac/win/linux 商店包都会用到这些文件）。');
}

if (require.main === module) {
    main().catch(e => {
        console.error('[icons] 生成失败：', e);
        process.exit(1);
    });
}
