import z from '@deepseek-ai/schemastery'

export const DIRECTIONS = ['default', 'concise', 'detailed', 'structured']
export const LANGUAGES = ['zh', 'en']
export const MODES = ['fast', 'full']
export const EFFORTS = ['lowest', 'session']
export const TOKEN_CHOICES = [4096, 8192, 16384, 32768]
export const TIMEOUT_CHOICES = [60, 120, 300, 600]
export const TEMPERATURE_CHOICES = [0, 0.2, 0.5, 1]

// Volatile fields keep the optimizer routes mounted while preferences change.
export const Config = z.object({
  direction: z.union(DIRECTIONS).default('default').volatile(),
  language: z.union(LANGUAGES).default('zh').volatile(),
  // 'provider/model'; empty follows the current Session's model selection.
  model: z.string().default('').volatile(),
  // 'provider/model'; empty disables the fallback route.
  fallbackModel: z.string().default('').volatile(),
  mode: z.union(MODES).default('fast').volatile(),
  reasoningEffort: z.union(EFFORTS).default('lowest').volatile(),
  maxTokens: z.union(TOKEN_CHOICES).default(8192).volatile(),
  timeoutSeconds: z.union(TIMEOUT_CHOICES).default(120).volatile(),
  temperature: z.union(TEMPERATURE_CHOICES).default(0.2).volatile(),
  autoMaxTokens: z.boolean().default(true).volatile(),
  includeContext: z.boolean().default(true).volatile(),
})

const defaults = Config({})

export function readSettings(config) {
  const values = {}
  for (const [field, fallback] of Object.entries(defaults)) {
    const setting = config?.[field] ?? fallback
    values[field] = typeof setting?.get === 'function' ? setting.get() : setting
  }
  return values
}

export function registerHostSettings(ctx) {
  ctx.inject(['settings'], child => {
    child.effect(() => child.settings.configure({ auto: false }, ctx.fiber))
  })
}
