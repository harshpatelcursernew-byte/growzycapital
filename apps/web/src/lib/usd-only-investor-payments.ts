/**
 * Deposit: INR bank + crypto. Withdraw: saved crypto wallets and/or bank accounts
 * captured at KYC (or updated later in Settings → Payout methods).
 */
export const USD_ONLY_INVESTOR_PAYMENTS = false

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

export function isInvestorWithdrawPaymentType(type: string): boolean {
  return isUsdInvestorPaymentType(type) || type === 'BANK_TRANSFER'
}

/** Withdraw destinations: crypto + bank (no UPI). */
export function filterUsdInvestorPaymentMethods<T extends { type: string }>(methods: T[]): T[] {
  return methods.filter((m) => isInvestorWithdrawPaymentType(m.type))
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
  return [
    {
      id: 'CRYPTO',
      title: 'Crypto (USDT)',
      desc: 'Saved USDT / crypto wallet',
      soon: false,
    },
    {
      id: 'BANK',
      title: 'Bank transfer',
      desc: 'Saved INR bank account',
      soon: false,
    },
  ]
}
