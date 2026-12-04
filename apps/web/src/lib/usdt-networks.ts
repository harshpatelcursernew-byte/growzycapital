/** Fixed USDT token — investors only pick the network. */
export const USDT_TOKEN = 'USDT' as const

export const USDT_NETWORKS = [
  { id: 'TRC20', label: 'Tron (TRC20)' },
  { id: 'BEP20', label: 'BEP20' },
  { id: 'ERC20', label: 'ETH (ERC20)' },
  { id: 'POLYGON', label: 'Polygon' },
  { id: 'SOLANA', label: 'Solana' },
] as const

export type UsdtNetworkId = (typeof USDT_NETWORKS)[number]['id']

export function isUsdtNetworkId(value: string): value is UsdtNetworkId {
  return USDT_NETWORKS.some((n) => n.id === value)
}

export function usdtNetworkLabel(id: string): string {
  return USDT_NETWORKS.find((n) => n.id === id)?.label ?? id
}

export function defaultUsdtPayoutLabel(network: UsdtNetworkId): string {
  return `USDT · ${network}`
}
