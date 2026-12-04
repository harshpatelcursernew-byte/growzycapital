import { describe, expect, it } from 'vitest'

import {
  BANK_INR_DEPOSIT_ENABLED,
  USD_ONLY_INVESTOR_PAYMENTS,
  filterInvestorDepositPaymentMethods,
  filterUsdInvestorPaymentMethods,
  investorDepositRailCards,
  investorWithdrawRailCards,
} from './usd-only-investor-payments'

describe('investor payment UI rails', () => {
  it('allows bank + crypto withdraw destinations (KYC-captured)', () => {
    expect(USD_ONLY_INVESTOR_PAYMENTS).toBe(false)
  })

  it('enables INR bank deposit rail', () => {
    expect(BANK_INR_DEPOSIT_ENABLED).toBe(true)
  })

  it('deposit cards show INR bank and Crypto', () => {
    const cards = investorDepositRailCards()
    expect(cards).toHaveLength(2)
    expect(cards.some((c) => c.id === 'BANK' && !c.soon)).toBe(true)
    expect(cards.some((c) => c.id === 'CRYPTO' && c.title === 'Crypto (USDT)' && !c.soon)).toBe(true)
    expect(cards.some((c) => c.id === 'UPI')).toBe(false)
  })

  it('withdrawal cards show Crypto and Bank', () => {
    const cards = investorWithdrawRailCards()
    expect(cards).toHaveLength(2)
    expect(cards.some((c) => c.id === 'CRYPTO' && !c.soon)).toBe(true)
    expect(cards.some((c) => c.id === 'BANK' && !c.soon)).toBe(true)
    expect(cards.some((c) => c.id === 'UPI')).toBe(false)
  })

  it('withdraw method filter keeps bank transfer and crypto, drops UPI', () => {
    const filtered = filterUsdInvestorPaymentMethods([
      { type: 'BANK_TRANSFER', name: 'Bank' },
      { type: 'UPI', name: 'UPI' },
      { type: 'USDT_TRC20', name: 'USDT' },
      { type: 'CRYPTO', name: 'Crypto' },
    ])
    expect(filtered.map((m) => m.type)).toEqual(['BANK_TRANSFER', 'USDT_TRC20', 'CRYPTO'])
  })

  it('deposit method filter keeps bank transfer and crypto', () => {
    const filtered = filterInvestorDepositPaymentMethods([
      { type: 'BANK_TRANSFER', name: 'Bank' },
      { type: 'UPI', name: 'UPI' },
      { type: 'USDT_TRC20', name: 'USDT' },
      { type: 'CRYPTO', name: 'Crypto' },
    ])
    expect(filtered.map((m) => m.type)).toEqual(['BANK_TRANSFER', 'USDT_TRC20', 'CRYPTO'])
  })
})
