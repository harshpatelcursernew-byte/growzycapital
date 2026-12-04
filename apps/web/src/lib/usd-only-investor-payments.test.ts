import { describe, expect, it } from 'vitest'

import {
  BANK_INR_DEPOSIT_ENABLED,
  USD_ONLY_INVESTOR_PAYMENTS,
  filterInvestorDepositPaymentMethods,
  filterUsdInvestorPaymentMethods,
  investorDepositRailCards,
  investorWithdrawRailCards,
} from './usd-only-investor-payments'

describe('USD-only investor payment UI', () => {
  it('keeps USD-only investor payments explicit for withdraw', () => {
    expect(USD_ONLY_INVESTOR_PAYMENTS).toBe(true)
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

  it('withdrawal cards show Crypto and not Bank/UPI Coming Soon', () => {
    const cards = investorWithdrawRailCards()
    expect(cards).toHaveLength(1)
    expect(cards.some((c) => c.id === 'CRYPTO' && c.title === 'Crypto (USDT)')).toBe(true)
    expect(cards.some((c) => c.id === 'BANK' || c.id === 'UPI')).toBe(false)
    expect(cards.some((c) => c.soon || /Coming Soon|Amount \(INR\)/i.test(c.desc))).toBe(false)
  })

  it('filters Bank/UPI payment methods out of USD-only selectors', () => {
    const filtered = filterUsdInvestorPaymentMethods([
      { type: 'BANK_TRANSFER', name: 'Bank' },
      { type: 'UPI', name: 'UPI' },
      { type: 'USDT_TRC20', name: 'USDT' },
      { type: 'CRYPTO', name: 'Crypto' },
    ])
    expect(filtered.map((m) => m.type)).toEqual(['USDT_TRC20', 'CRYPTO'])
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
