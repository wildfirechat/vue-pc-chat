import { protocol, net } from 'electron'
import * as path from 'path'
import { pathToFileURL } from 'url'

/**
 * 为 app:// 这类自定义协议注册静态文件处理器。
 *
 * Electron 25+ 弃用了 registerBufferProtocol 等旧 API，这里统一用
 * protocol.handle（配合 net.fetch 读取本地文件，支持流式/Range）。
 */
export default (scheme, customProtocol) => {
  const target = customProtocol || protocol
  target.handle(scheme, async (request) => {
    let url = request.url
    // 解决无法加载 app://font/xxx 对应的字体等
    if (url.startsWith('app://') && !url.startsWith('app://./')) {
      url = url.replace('app://', 'app://./')
    }
    let pathName = new URL(url).pathname
    pathName = decodeURI(pathName) // Needed in case URL contains spaces
    const file = path.join(__dirname, pathName)
    try {
      const response = await net.fetch(pathToFileURL(file).toString(), { bypassCustomProtocolHandlers: true })
      // 自定义协议响应需要显式允许跨源（字体/媒体等子资源），否则会被 CORS 拦截。
      const headers = new Headers(response.headers)
      headers.set('Access-Control-Allow-Origin', '*')
      return new Response(response.body, { status: response.status, statusText: response.statusText, headers })
    } catch (error) {
      console.error(`Failed to read ${pathName} on ${scheme} protocol`, error)
      return new Response('not found', { status: 404 })
    }
  })
}
