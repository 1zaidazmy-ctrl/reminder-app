import { env } from '../env.js'
import { BridgeProvider } from './bridge.js'
import { CloudProvider } from './cloud.js'
import { DryRunProvider } from './dry.js'
import { PROVIDER_IDS, ProviderError, type ProviderId, type WhatsAppProvider } from './types.js'

export const cloudProvider = new CloudProvider()
export const bridgeProvider = new BridgeProvider()
export const dryProvider = new DryRunProvider()

const REGISTRY: Record<ProviderId, WhatsAppProvider> = {
  cloud: cloudProvider,
  bridge: bridgeProvider,
  dry: dryProvider,
}

export function isProviderId(value: string): value is ProviderId {
  return (PROVIDER_IDS as string[]).includes(value)
}

export function getProvider(id: string): WhatsAppProvider {
  if (!isProviderId(id)) throw new ProviderError(`Unknown provider "${id}"`)
  return REGISTRY[id]
}

export function defaultProviderId(): ProviderId {
  return isProviderId(env.defaultProvider) ? env.defaultProvider : 'dry'
}

export async function allProviderStatuses() {
  return Promise.all(PROVIDER_IDS.map((id) => REGISTRY[id].status()))
}

export * from './types.js'
