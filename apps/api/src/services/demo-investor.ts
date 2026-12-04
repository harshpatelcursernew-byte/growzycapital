import type { Prisma } from '@prisma/client'

import { prisma } from '../database/prisma.js'

/** Prisma filter: live self-registered / Google investors only (never lookalike or staff). */
export const realInvestorUser: Prisma.UserWhereInput = {
  createdByAdminId: null,
  role: 'USER',
  deletedAt: null,
}

/** Admin-created lookalike / demo investor accounts. */
export const lookalikeInvestorUser: Prisma.UserWhereInput = {
  createdByAdminId: { not: null },
  role: 'USER',
  deletedAt: null,
}

/** Any investor account (real or lookalike) — used by admin deposit/withdrawal consoles. */
export const adminInvestorUser: Prisma.UserWhereInput = {
  role: 'USER',
  deletedAt: null,
}

export function realDepositWhere(extra: Prisma.DepositWhereInput = {}): Prisma.DepositWhereInput {
  return { AND: [{ user: realInvestorUser }, extra] }
}

/**
 * INR / bank-transfer deposit markers — method type and/or submission JSON
 * written by createDeposit (rail, inputCurrency, gateway).
 */
export const inrBankDepositWhere: Prisma.DepositWhereInput = {
  OR: [
    { paymentMethod: { type: { in: ['BANK_TRANSFER', 'UPI', 'MANUAL'] } } },
    { submissionDetails: { path: ['rail'], equals: 'INR' } },
    { submissionDetails: { path: ['inputCurrency'], equals: 'INR' } },
    { submissionDetails: { path: ['gateway'], equals: 'BANK_TRANSFER' } },
  ],
}

/**
 * Admin Deposits console — same visibility as Admin → Users → Deposits:
 * every non-deleted investor deposit (real + lookalike). Metrics/reports still
 * use realDepositWhere so lookalike activity does not inflate live KPIs.
 */
export function adminDepositWhere(extra: Prisma.DepositWhereInput = {}): Prisma.DepositWhereInput {
  return {
    AND: [{ user: adminInvestorUser }, extra],
  }
}

export function realWithdrawalWhere(
  extra: Prisma.WithdrawalWhereInput = {},
): Prisma.WithdrawalWhereInput {
  return { AND: [{ user: realInvestorUser }, extra] }
}

export function realKycWhere(
  extra: Prisma.KycSubmissionWhereInput = {},
): Prisma.KycSubmissionWhereInput {
  return { AND: [{ user: realInvestorUser }, extra] }
}

export function realProfitWhere(
  extra: Prisma.ProfitDistributionWhereInput = {},
): Prisma.ProfitDistributionWhereInput {
  return { AND: [{ user: realInvestorUser }, extra] }
}

export async function isDemoInvestor(userId: string): Promise<boolean> {
  const row = await prisma.user.findFirst({
    where: { id: userId, createdByAdminId: { not: null }, deletedAt: null },
    select: { id: true },
  })
  return Boolean(row)
}

/** Lookalike bank / INR deposits may be reviewed; other lookalike finance stays hidden. */
export function isManualBankDepositMethod(type: string | null | undefined): boolean {
  return type === 'BANK_TRANSFER' || type === 'UPI' || type === 'MANUAL'
}

export function isInrBankDeposit(input: {
  paymentMethodType?: string | null
  submissionDetails?: unknown
}): boolean {
  if (isManualBankDepositMethod(input.paymentMethodType)) return true
  const details =
    input.submissionDetails &&
    typeof input.submissionDetails === 'object' &&
    !Array.isArray(input.submissionDetails)
      ? (input.submissionDetails as Record<string, unknown>)
      : null
  if (!details) return false
  return (
    details.rail === 'INR' ||
    details.inputCurrency === 'INR' ||
    details.gateway === 'BANK_TRANSFER'
  )
}
