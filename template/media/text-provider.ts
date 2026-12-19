export const textProviders = ['bf16', 'openrouter', 'sub2api'] as const
export type MediaTextProvider = typeof textProviders[number]

const openRouterModelPattern = /^[A-Za-z0-9][A-Za-z0-9._:/-]{0,159}$/
const sub2ApiModelPattern = /^[A-Za-z0-9][A-Za-z0-9._:/-]{0,159}$/

export interface TextProviderMediaInput {
  ownerMode?: unknown
  acceptanceOnly?: unknown
  textProvider?: unknown
  bf16Model?: unknown
  openrouterModel?: unknown
  sub2apiModel?: unknown
  sub2apiBaseUrl?: unknown
  units?: Record<string, number>
}

export interface ResolvedTextProviderConfig {
  provider: MediaTextProvider
  needsText: boolean
  secretKey: 'BF16_API_KEY' | 'OPENROUTER_API_KEY' | 'SUB2API_API_KEY' | null
  modelBinding: { key: 'BF16_MODEL' | 'OPENROUTER_MODEL' | 'SUB2API_MODEL'; value: string } | null
  baseUrlBinding: { key: 'SUB2API_BASE_URL'; value: string } | null
  selectorBinding: { key: 'MEDIA_TEXT_PROVIDER'; value: 'openrouter' | 'sub2api' } | null
}

export function validOpenRouterModel(value: unknown): string | null {
  if (typeof value !== 'string') return null
  const trimmed = value.trim()
  return trimmed && openRouterModelPattern.test(trimmed) ? trimmed : null
}

export function validSub2ApiModel(value: unknown): string | null {
  if (typeof value !== 'string') return null
  const trimmed = value.trim()
  return trimmed && sub2ApiModelPattern.test(trimmed) ? trimmed : null
}

// Accept the Sub2API origin, or the client Base URL that ends in /v1.
// The adapter always calls `{origin}/v1/chat/completions`.
export function secureSub2ApiOrigin(value: unknown): string | null {
  if (typeof value !== 'string' || !value.trim()) return null
  try {
    const url = new URL(value.trim())
    const pathOk = url.pathname === '/' || url.pathname === '/v1' || url.pathname === '/v1/'
    if (url.protocol !== 'https:' || url.username || url.password || url.search || url.hash || !pathOk ||
        !url.hostname.includes('.')) {
      return null
    }
    return url.origin
  } catch {
    return null
  }
}

export function resolveTextProviderConfig(media: TextProviderMediaInput | undefined): ResolvedTextProviderConfig {
  if (media?.ownerMode !== undefined && typeof media.ownerMode !== 'boolean') {
    throw new Error('Use a JSON boolean for media.ownerMode.')
  }
  if (media?.acceptanceOnly !== undefined && typeof media.acceptanceOnly !== 'boolean') {
    throw new Error('Use a JSON boolean for media.acceptanceOnly.')
  }
  const raw = media?.textProvider
  let provider: MediaTextProvider = 'bf16'
  if (raw !== undefined) {
    if (typeof raw !== 'string' || !textProviders.includes(raw.trim().toLowerCase() as MediaTextProvider)) {
      throw new Error('Use bf16, openrouter, or sub2api for media.textProvider.')
    }
    provider = raw.trim().toLowerCase() as MediaTextProvider
  }

  if (media?.ownerMode === true && (provider !== 'bf16' || media.openrouterModel !== undefined ||
      media.sub2apiModel !== undefined || media.sub2apiBaseUrl !== undefined)) {
    throw new Error(
      'Owner studio currently supports only the default BF16.ai + EvoLink provider pair. Use standard Commerce live media for OpenRouter or Sub2API, or remove media.textProvider and the matching model fields.',
    )
  }

  if (media?.acceptanceOnly === true && (provider !== 'bf16' || media.openrouterModel !== undefined ||
      media.sub2apiModel !== undefined || media.sub2apiBaseUrl !== undefined)) {
    throw new Error(
      'Paid acceptance mode currently supports only the default BF16.ai + EvoLink provider pair. Use standard Commerce live media for OpenRouter or Sub2API.',
    )
  }

  const prices = media?.units ?? {}
  const needsText = Boolean(prices['launch-assistant'] || prices['agent-api'])

  if (provider === 'openrouter') {
    if (media?.bf16Model !== undefined) {
      throw new Error('Remove media.bf16Model when media.textProvider is openrouter; set media.openrouterModel instead.')
    }
    if (media?.sub2apiModel !== undefined || media?.sub2apiBaseUrl !== undefined) {
      throw new Error('Remove media.sub2apiModel and media.sub2apiBaseUrl when media.textProvider is openrouter.')
    }
    const model = media?.openrouterModel === undefined ? null : validOpenRouterModel(media.openrouterModel)
    if (media?.openrouterModel !== undefined && !model) {
      throw new Error('Set media.openrouterModel to an explicit OpenRouter model ID without whitespace.')
    }
    if (needsText && !model) {
      throw new Error('Set media.openrouterModel to an explicit OpenRouter model ID when media.textProvider is openrouter.')
    }
    return {
      provider: 'openrouter',
      needsText,
      secretKey: needsText ? 'OPENROUTER_API_KEY' : null,
      modelBinding: needsText && model ? { key: 'OPENROUTER_MODEL', value: model } : null,
      baseUrlBinding: null,
      selectorBinding: needsText ? { key: 'MEDIA_TEXT_PROVIDER', value: 'openrouter' } : null,
    }
  }

  if (provider === 'sub2api') {
    if (media?.bf16Model !== undefined) {
      throw new Error('Remove media.bf16Model when media.textProvider is sub2api; set media.sub2apiModel instead.')
    }
    if (media?.openrouterModel !== undefined) {
      throw new Error('Remove media.openrouterModel when media.textProvider is sub2api.')
    }
    const model = media?.sub2apiModel === undefined ? null : validSub2ApiModel(media.sub2apiModel)
    if (media?.sub2apiModel !== undefined && !model) {
      throw new Error('Set media.sub2apiModel to an explicit Sub2API model ID without whitespace.')
    }
    if (needsText && !model) {
      throw new Error('Set media.sub2apiModel to an explicit Sub2API model ID when media.textProvider is sub2api.')
    }
    const origin = media?.sub2apiBaseUrl === undefined ? null : secureSub2ApiOrigin(media.sub2apiBaseUrl)
    if (media?.sub2apiBaseUrl !== undefined && !origin) {
      throw new Error('Set media.sub2apiBaseUrl to an HTTPS Sub2API origin, or the same origin with a /v1 suffix.')
    }
    if (needsText && !origin) {
      throw new Error('Set media.sub2apiBaseUrl to the HTTPS origin of your Sub2API deployment when media.textProvider is sub2api.')
    }
    return {
      provider: 'sub2api',
      needsText,
      secretKey: needsText ? 'SUB2API_API_KEY' : null,
      modelBinding: needsText && model ? { key: 'SUB2API_MODEL', value: model } : null,
      baseUrlBinding: needsText && origin ? { key: 'SUB2API_BASE_URL', value: origin } : null,
      selectorBinding: needsText ? { key: 'MEDIA_TEXT_PROVIDER', value: 'sub2api' } : null,
    }
  }

  if (media?.openrouterModel !== undefined) {
    throw new Error('Set media.textProvider to "openrouter" before configuring media.openrouterModel.')
  }
  if (media?.sub2apiModel !== undefined || media?.sub2apiBaseUrl !== undefined) {
    throw new Error('Set media.textProvider to "sub2api" before configuring media.sub2apiModel or media.sub2apiBaseUrl.')
  }

  const bf16Model = typeof media?.bf16Model === 'string' && media.bf16Model ? media.bf16Model : null
  return {
    provider: 'bf16',
    needsText,
    secretKey: needsText ? 'BF16_API_KEY' : null,
    modelBinding: bf16Model ? { key: 'BF16_MODEL', value: bf16Model } : null,
    baseUrlBinding: null,
    selectorBinding: null,
  }
}
