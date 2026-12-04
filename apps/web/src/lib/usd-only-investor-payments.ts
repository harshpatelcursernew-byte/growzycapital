/**
 * Withdraw stays crypto-only. Deposit supports INR bank transfer + crypto checkout.
 * Do not mutate payment-method rows in the database for this flag.
 */
export const USD_ONLY_INVESTOR_PAYMENTS = true

/** Manual INR bank-transfer deposits (admin bank details + UTR + proof). */
export const BANK_INR_DEPOSIT_ENABLED = true

export const USD_INVESTOR_PAYMENT_TYPES = [
  'CRYPTO',
  'USDT_TRC20',
  'USDT_BEP20',
  'BTC',
  'ETH',
] as const

export function isUsdInvestorPaymentType(type: string): boolean {
  return (USD_INVESTOR_PAYMENT_TYPES as readonly string[]).includes(type)
}

export function isBankDepositPaymentType(type: string): boolean {
  return type === 'BANK_TRANSFER'
}

/** Crypto-only filter (withdraw / legacy). */
export function filterUsdInvestorPaymentMethods<T extends { type: string }>(methods: T[]): T[] {
  if (!USD_ONLY_INVESTOR_PAYMENTS) return methods
  return methods.filter((m) => isUsdInvestorPaymentType(m.type))
}

/** Investor deposit methods: crypto + active BANK_TRANSFER when INR bank is enabled. */
export function filterInvestorDepositPaymentMethods<T extends { type: string }>(methods: T[]): T[] {
  return methods.filter((m) => {
    if (isUsdInvestorPaymentType(m.type)) return true
    if (BANK_INR_DEPOSIT_ENABLED && isBankDepositPaymentType(m.type)) return true
    return false
  })
}

export type InvestorRailCard = {
  id: 'CRYPTO' | 'BANK' | 'UPI'
  title: string
  desc: string
  soon: boolean
}

export function investorDepositRailCards(): InvestorRailCard[] {
  const crypto: InvestorRailCard = {
    id: 'CRYPTO',
    title: 'Crypto (USDT)',
    desc: 'Pay via secure crypto checkout',
    soon: false,
  }
  if (!BANK_INR_DEPOSIT_ENABLED) return [crypto]
  return [
    {
      id: 'BANK',
      title: 'INR (Bank transfer)',
      desc: 'Transfer to our bank account',
      soon: false,
    },
    crypto,
  ]
}

export function investorWithdrawRailCards(): InvestorRailCard[] {
  const crypto: InvestorRailCard = {
    id: 'CRYPTO',
    title: 'Crypto (USDT)',
    desc: 'USDT, BTC, ETH',
    soon: false,
  }
  if (USD_ONLY_INVESTOR_PAYMENTS) return [crypto]
  return [
    crypto,
    { id: 'BANK', title: 'Bank', desc: 'Coming Soon', soon: true },
    { id: 'UPI', title: 'UPI', desc: 'Coming Soon', soon: true },
  ]
}
