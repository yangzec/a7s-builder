// Self-contained built-in Sub2API text adapter for a self-hosted OpenAI-compatible deployment.
// Compatibility invariant: import ONLY from core modules that already existed in v1.0.3
// (../config, ../contracts, ../store, ./contracts, ./http-transport). Never import ./text-script
// or media/text-provider, and never require SUB2API_* fields on MediaEnv, so a leftover copy of
// this file still typechecks when --add writes it into an older project.
import { ownerMode } from '../config'
import { digest, object, type MediaEnv } from '../contracts'
import type { Work } from '../store'
import { ProviderError, type TextGenerationResult, type TextProvider, type TextScript } from './contracts'
import { readObject, validText, wire } from './http-transport'

const SUB2API_CHAT_PATH = '/v1/chat/completions'
const SUB2API_MODEL_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:/-]{0,159}$/

const LAUNCH_SCRIPT_SYSTEM_PROMPT =
  'Write in the language of the description. Output only a JSON object with copy (max 350 characters), scene (max 400 characters, portrait video visual with no text), and lines (exactly two narration lines, each at most 65 characters and spoken under six seconds: first a product introduction, second an action to take). No markup or sound directives in lines.'

const COPY_ONLY_SYSTEM_PROMPT =
  'Write concise product launch copy in the language of the description. Return only the copy.'

function systemPromptForText(launch: boolean): string {
  return launch ? LAUNCH_SCRIPT_SYSTEM_PROMPT : COPY_ONLY_SYSTEM_PROMPT
}

function parseChatCompletionScript(payload: Record<string, unknown> | null, launch: boolean): TextScript {
  if (!payload) throw new ProviderError('unknown', 'upstream_unavailable')
  const choice = Array.isArray(payload.choices) ? object(payload.choices[0]) : null
  const content = validText(object(choice?.message)?.content, 2400)
  if (!launch) return { copy: content, scene: '', lines: [] }
  let script: Record<string, unknown> | null
  try {
    script = object(JSON.parse(content))
  } catch {
    throw new ProviderError('failed', 'invalid_script')
  }
  if (!Array.isArray(script?.lines) || script.lines.length !== 2) {
    throw new ProviderError('failed', 'invalid_script')
  }
  return {
    copy: validText(script.copy, 350),
    scene: validText(script.scene, 400),
    lines: script.lines.map(line => validText(line, 65).replace(/[\r\n\t]+/g, ' ')),
  }
}

function validSub2ApiModel(value: string): boolean {
  return SUB2API_MODEL_PATTERN.test(value)
}

// Accept the deployment origin, or the client Base URL that ends in /v1.
function secureSub2ApiOrigin(value: string): string | null {
  try {
    const url = new URL(value)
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

function readEnvString(env: MediaEnv, key: string): string | null {
  if (!env || typeof env !== 'object') return null
  const value = (env as unknown as Record<string, unknown>)[key]
  if (typeof value !== 'string') return null
  const trimmed = value.trim()
  return trimmed || null
}

function acceptanceOnly(env: MediaEnv): boolean {
  return readEnvString(env, 'MEDIA_ACCEPTANCE_ONLY') === 'true'
}

export function configuredSub2ApiModel(env: MediaEnv): string | null {
  const model = readEnvString(env, 'SUB2API_MODEL')
  return model && validSub2ApiModel(model) ? model : null
}

export function configuredSub2ApiOrigin(env: MediaEnv): string | null {
  const base = readEnvString(env, 'SUB2API_BASE_URL')
  return base ? secureSub2ApiOrigin(base) : null
}

export class Sub2ApiTextProvider implements TextProvider {
  readonly name = 'sub2api'
  private readonly env: MediaEnv
  private readonly fetcher: typeof fetch

  constructor(env: MediaEnv, fetcher: typeof fetch = fetch) {
    this.env = env
    this.fetcher = fetcher
  }

  isReady(env: MediaEnv = this.env): boolean {
    if (ownerMode(env) || acceptanceOnly(env)) return false
    return Boolean(readEnvString(env, 'SUB2API_API_KEY') && configuredSub2ApiModel(env) && configuredSub2ApiOrigin(env))
  }

  async generateCopy(work: Work, _idempotencyKey: string): Promise<TextGenerationResult> {
    if (ownerMode(this.env) || acceptanceOnly(this.env) || work.acceptance) {
      throw new ProviderError('failed', 'provider_configuration')
    }
    const apiKey = readEnvString(this.env, 'SUB2API_API_KEY')
    const model = configuredSub2ApiModel(this.env)
    const origin = configuredSub2ApiOrigin(this.env)
    if (!apiKey || !model || !origin) {
      throw new ProviderError('failed', 'provider_configuration')
    }
    const launch = work.input.kind === 'launch-assistant'
    const user = await digest(JSON.stringify([work.account?.accountId, work.account?.userId]))
    const response = await wire(
      this.fetcher,
      origin + SUB2API_CHAT_PATH,
      {
        method: 'POST',
        headers: {
          Authorization: 'Bearer ' + apiKey,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          model,
          messages: [{ role: 'system', content: systemPromptForText(launch) }, { role: 'user', content: work.input.intro }],
          max_tokens: 768,
          user,
          stream: false,
          ...(launch ? { response_format: { type: 'json_object' } } : {}),
        }),
      },
      'submit',
    )
    const payload = await readObject(response)
    return {
      script: parseChatCompletionScript(payload, launch),
      cost: undefined,
    }
  }
}
