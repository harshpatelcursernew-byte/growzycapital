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

export function realDepositWhere(extra: Prisma.DepositWhereInput = {}): Prisma.DepositWhereInput {
  return { AND: [{ user: realInvestorUser }, extra] }
}

/**
 * Admin deposit queues: real investors always, plus lookalike bank-transfer
 * deposits that still need manual UTR/proof review (INR rail testing / ops).
 */
export function adminDepositWhere(extra: Prisma.DepositWhereInput = {}): Prisma.DepositWhereInput {
  return {
    AND: [
      {
        OR: [
          { user: realInvestorUser },
          {
            user: lookalikeInvestorUser,
            status: { in: ['PENDING', 'UNDER_REVIEW'] },
            paymentMethod: { type: 'BANK_TRANSFER' },
          },
        ],
      },
      extra,
    ],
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

/** Lookalike bank deposits may be reviewed; other lookalike finance stays hidden. */
export function isManualBankDepositMethod(type: string | null | undefined): boolean {
  return type === 'BANK_TRANSFER'
}

