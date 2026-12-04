import type { PaymentMethodType } from '@prisma/client'

import { badRequest } from '../../utils/errors.js'

function last4(value: string) {
  return value.replace(/\s+/g, '').slice(-4).padStart(4, '•')
}

/** Normalize + mask investor payout destination details (bank / UPI / crypto). */
export function normalizePayoutDetails(
  type: PaymentMethodType,
  details: Record<string, string>,
): { details: Record<string, string>; maskedDetails: string } {
  if (type === 'BANK_TRANSFER') {
    const accountHolderName = details.accountHolderName?.trim()
    const bankName = details.bankName?.trim()
    const accountNumber = details.accountNumber?.trim()
    const ifscCode = details.ifscCode?.trim().toUpperCase()
    if (!accountHolderName || !bankName || !accountNumber || !ifscCode) {
      throw badRequest('Bank account name, bank name, account number and IFSC are required.')
    }
    return {
      details: { accountHolderName, bankName, accountNumber, ifscCode },
      maskedDetails: `${bankName} ••••${last4(accountNumber)}`,
    }
  }

  if (type === 'UPI') {
    const upiId = details.upiId?.trim()
    if (!upiId) throw badRequest('UPI ID is required.')
    return {
      details: { upiId },
      maskedDetails: `UPI ${upiId.replace(/^(.{2}).+(@.+)$/, '$1••••$2')}`,
    }
  }

  const coin = (details.coin?.trim() || type.replace(/_.+$/, '')).toUpperCase()
  const network = (details.network?.trim() || type.replace(/^USDT_/, '')).toUpperCase()
  const address = details.address?.trim()
  if (!address) throw badRequest('Wallet address is required.')
  return {
    details: { coin, network, address },
    maskedDetails: `${coin} ${network} ••••${last4(address)}`,
  }
}

export function defaultPayoutLabel(
  type: PaymentMethodType,
  details: Record<string, string>,
): string {
  if (type === 'BANK_TRANSFER') {
    const bank = details.bankName?.trim() || 'Bank'
    const acct = details.accountNumber?.trim() || ''
    return `${bank} ${acct.slice(-4)}`.trim()
  }
  if (type === 'UPI') return details.upiId?.trim() || 'UPI'
  const coin = (details.coin?.trim() || 'USDT').toUpperCase()
  const network = (details.network?.trim() || '').toUpperCase()
  return network ? `${coin} ${network}` : coin
}
