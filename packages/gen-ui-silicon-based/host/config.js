import z from '@deepseek-ai/schemastery'

// Volatile keeps the Host mounted so the OpenUI prompt can follow the setting live.
export const Config = z.object({
  enabled: z.boolean().default(false).volatile(),
})

const defaults = Config({})

export function readEnabled(config) {
  const field = config?.enabled ?? defaults.enabled
  return (typeof field?.get === 'function' ? field.get() : field) === true
}
