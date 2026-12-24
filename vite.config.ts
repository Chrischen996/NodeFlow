import { defineConfig, loadEnv, type Plugin } from 'vite'
import react from '@vitejs/plugin-react'
import { handleAiRequest } from './server/ai.mjs'

function nodeflowAiProxy(): Plugin {
  return {
    name: 'nodeflow-ai-proxy',
    configureServer(server) {
      server.middlewares.use(async (request, response, next) => {
        const pathname = new URL(request.url ?? '/', 'http://localhost').pathname
        if (!pathname.startsWith('/api/ai/')) return next()
        try {
          const handled = await handleAiRequest(request, response, pathname)
          if (!handled) next()
        } catch (error) {
          next(error instanceof Error ? error : new Error('AI 代理处理失败'))
        }
      })
    },
  }
}

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '')
  for (const [key, value] of Object.entries(env)) {
    if (process.env[key] === undefined) process.env[key] = value
  }
  return {
    plugins: [react(), nodeflowAiProxy()],
  }
})
