import z from '@deepseek-ai/schemastery'

// Volatile fields stay live while the plugin remains mounted, so a switch
// changed in the settings page applies to the next event without a reload.
export const Config = z.object({
  enabled: z.boolean().default(true).volatile(),
  completed: z.boolean().default(true).volatile(),
  input: z.boolean().default(true).volatile(),
  errors: z.boolean().default(true).volatile(),
  whenFocused: z.boolean().default(false).volatile(),
  sound: z.union(['off', 'system', 'silicon']).default('system').volatile(),
})

const defaults = Config({})

/** Read the current Host Config, unwrapping Schemastery's volatile values. */
export function readSettings(config) {
  const values = {}
  for (const [field, fallback] of Object.entries(defaults)) {
    const setting = config?.[field] ?? fallback
    values[field] = typeof setting?.get === 'function' ? setting.get() : setting
  }
  return values
}
