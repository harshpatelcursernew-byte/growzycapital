'use client'

/**
 * Withdrawal flow uses the investor's saved KYC / settings payout method automatically.
 * No rail or destination picker — amount → review → email OTP → submit.
 */

import Link from 'next/link'
import { useMemo, useState } from 'react'
import { ROUTES, type MoneyString, type PayoutMethod, type Withdrawal } from '@meridian/shared'
import {
  ArrowLeft,
  ArrowRight,
  Building2,
  CheckCircle2,
  ShieldCheck,
  Wallet,
} from 'lucide-react'

import { DualMoney } from '@/components/common/dual-money'
import { Money } from '@/components/common/money'
import { PageHeader, SectionHeader } from '@/components/common/page-header'
import { StatCard } from '@/components/common/stat-card'
import { StatusPill } from '@/components/dashboard/status-pill'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { FormField } from '@/components/ui/form-field'
import { Input } from '@/components/ui/input'
import { toast } from '@/components/ui/toast'
import {
  useCreateWithdrawal,
  usePayoutMethods,
  useRequestWithdrawalOtp,
  useWithdrawalLimits,
  useWithdrawals,
} from '@/features/withdrawals/hooks'
import { ApiError } from '@/lib/api-client'
import { formatDateTime } from '@/lib/format'
import { filterUsdInvestorPaymentMethods } from '@/lib/usd-only-investor-payments'
import { useSession } from '@/providers/session-provider'

type Step = 'home' | 'review' | 'otp' | 'done'

const PENDING_STATUSES = new Set(['PENDING', 'UNDER_REVIEW', 'APPROVED', 'PROCESSING'])

function isCryptoType(type: string) {
  return ['CRYPTO', 'USDT_TRC20', 'USDT_BEP20', 'BTC', 'ETH'].includes(type)
}

function toNumber(value: string | undefined) {
  const parsed = Number(value ?? 0)
  return Number.isFinite(parsed) ? parsed : 0
}

function money(value: number): MoneyString {
  return value.toFixed(2) as MoneyString
}

function errorMessage(error: unknown) {
  return error instanceof ApiError
    ? error.message
    : error instanceof Error
      ? error.message
      : 'Something went wrong. Please try again.'
}

function methodKindLabel(method: PayoutMethod) {
  if (method.type === 'BANK_TRANSFER') return 'Bank transfer'
  if (method.type === 'UPI') return 'UPI'
  return 'Crypto'
}

function destinationDetail(method: PayoutMethod) {
  const details = method.details ?? {}
  if (isCryptoType(method.type)) {
    const network = details.network || method.type.replace(/^USDT_/, '')
    const address = details.address
    return {
      primary: address || method.maskedDetails,
      secondary: `${details.coin || 'USDT'} · ${network}`,
    }
  }
  if (method.type === 'BANK_TRANSFER') {
    return {
      primary: method.maskedDetails,
      secondary: [
        details.accountHolderName,
        details.bankName,
        details.ifscCode ? `IFSC ${details.ifscCode}` : null,
      ]
        .filter(Boolean)
        .join(' · '),
    }
  }
  return { primary: method.maskedDetails, secondary: method.label }
}

function pickDefaultMethod(methods: PayoutMethod[]) {
  return methods.find((m) => m.isDefault) ?? methods[0] ?? null
}

function WithdrawalHistory({ rows, isLoading }: { rows: Withdrawal[]; isLoading: boolean }) {
  return (
    <Card variant="glass" className="p-5 sm:p-6">
      <SectionHeader title="Withdrawal history" as="h3" description="API-backed payout requests." />
      {isLoading ? (
        <p className="mt-4 text-body-sm text-fg-subtle">Loading withdrawals…</p>
      ) : rows.length === 0 ? (
        <p className="mt-4 text-body-sm text-fg-subtle">No withdrawals yet.</p>
      ) : (
        <ul className="divide-line/70 mt-4 divide-y">
          {rows.map((row) => (
            <li
              key={row.id}
              className="flex flex-wrap items-center justify-between gap-3 py-3.5 first:pt-0"
            >
              <div className="min-w-0">
                <p className="text-body-sm text-fg font-medium">{row.reference || row.id}</p>
                <p className="text-caption text-fg-subtle">
                  {row.destinationLabel} · {formatDateTime(row.createdAt)}
                </p>
              </div>
              <div className="flex items-center gap-3">
                <DualMoney
                  usd={row.amount}
                  inr={row.amountInr ?? row.withdrawInr}
                  className="text-body-sm font-medium"
                />
                <StatusPill status={row.status} />
              </div>
            </li>
          ))}
        </ul>
      )}
    </Card>
  )
}

export function WithdrawWorkspace() {
  const { session } = useSession()
  const enabled = Boolean(session)
  const { data: limits } = useWithdrawalLimits({ enabled })
  const { data: payoutMethods, isLoading: methodsLoading } = usePayoutMethods({ enabled })
  const { data: withdrawalsData, isLoading: withdrawalsLoading } = useWithdrawals(undefined, {
    enabled,
  })
  const requestOtp = useRequestWithdrawalOtp()
  const createWithdrawal = useCreateWithdrawal()

  const methods = filterUsdInvestorPaymentMethods(payoutMethods ?? [])
  const selectedMethod = useMemo(() => pickDefaultMethod(methods), [methods])
  const withdrawals = withdrawalsData?.items ?? []
  const available = toNumber(limits?.availableBalance)
  const pendingWithdrawal = useMemo(
    () =>
      withdrawals
        .filter((w) => PENDING_STATUSES.has(w.status))
        .reduce((sum, w) => sum + toNumber(w.amount), 0),
    [withdrawals],
  )

  const [step, setStep] = useState<Step>('home')
  const [withdrawUsd, setWithdrawUsd] = useState('')
  const [otp, setOtp] = useState('')
  const [otpExpiresHint, setOtpExpiresHint] = useState<string | null>(null)
  const [submitted, setSubmitted] = useState<Withdrawal | null>(null)
  const [busy, setBusy] = useState(false)

  const amountNum = toNumber(withdrawUsd)
  const amountError = (() => {
    if (!withdrawUsd.trim()) return 'Enter a withdrawal amount.'
    if (!(amountNum > 0)) return 'Amount must be a positive number.'
    if (amountNum > available) return 'Amount cannot exceed available balance.'
    if (limits?.min && amountNum < toNumber(limits.min)) {
      return `Minimum withdrawal is $${limits.min}.`
    }
    if (limits?.dailyRemaining && amountNum > toNumber(limits.dailyRemaining)) {
      return 'Amount exceeds remaining daily limit.'
    }
    return null
  })()

  function onUsdChange(raw: string) {
    setWithdrawUsd(raw.replace(/[^\d.]/g, ''))
  }

  function goHome() {
    setStep('home')
    setOtp('')
    setOtpExpiresHint(null)
  }

  function continueFromHome() {
    if (amountError) {
      toast.error(amountError)
      return
    }
    if (!selectedMethod) {
      toast.error('Add a payout account in Settings before withdrawing.')
      return
    }
    setStep('review')
  }

  async function sendOtpAndContinue() {
    if (!selectedMethod) {
      toast.error('No saved payout account found.')
      return
    }
    setBusy(true)
    try {
      const res = await requestOtp.mutateAsync({
        amount: withdrawUsd.trim(),
        payoutMethodId: selectedMethod.id,
      })
      setOtp('')
      setOtpExpiresHint(
        res.expiresAt
          ? `Expires ${formatDateTime(res.expiresAt)}`
          : res.message ?? 'Code expires in 10 minutes.',
      )
      setStep('otp')
      toast.success('OTP sent', 'Check your registered email.')
    } catch (error) {
      toast.error(errorMessage(error))
    } finally {
      setBusy(false)
    }
  }

  async function verifyOtpAndCreate() {
    if (!selectedMethod || !otp.trim()) {
      toast.error('Enter the OTP from your email.')
      return
    }
    setBusy(true)
    try {
      const withdrawal = await createWithdrawal.mutateAsync({
        amount: withdrawUsd.trim(),
        payoutMethodId: selectedMethod.id,
        otp: otp.trim(),
      })
      setSubmitted(withdrawal)
      setStep('done')
      toast.success('Withdrawal submitted', 'Status: Pending Review')
    } catch (error) {
      toast.error(errorMessage(error))
    } finally {
      setBusy(false)
    }
  }

  function resetAll() {
    setWithdrawUsd('')
    setSubmitted(null)
    goHome()
  }

  const destination = selectedMethod ? destinationDetail(selectedMethod) : null
  const stepLabel =
    step === 'home'
      ? 'Step 1 · Amount'
      : step === 'review'
        ? 'Step 2 · Review'
        : step === 'otp'
          ? 'Step 3 · OTP'
          : 'Submitted'

  return (
    <div className="space-y-6 lg:space-y-8">
      <PageHeader
        title="Withdraw"
        description="Enter an amount, confirm your saved account, then verify with email OTP."
      />

      <div className="grid gap-4 sm:grid-cols-3">
        <StatCard
          label="Available Balance"
          icon={Wallet}
          value={<Money value={limits?.availableBalance ?? ('0.00' as MoneyString)} />}
          hint="Maximum amount available for a new request."
        />
        <StatCard
          label="Locked Balance"
          icon={ShieldCheck}
          value={<Money value={limits?.lockedBalance ?? ('0.00' as MoneyString)} />}
        />
        <StatCard
          label="Pending Withdrawal"
          icon={Building2}
          value={<Money value={money(pendingWithdrawal)} />}
        />
      </div>

      <Card variant="glass" className="p-5 sm:p-6">
        <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
          <SectionHeader title="Withdrawal" description="Uses your saved payout account." as="h3" />
          <p className="text-caption text-fg-subtle tabular-nums">{stepLabel}</p>
        </div>

        {step !== 'home' && step !== 'done' ? (
          <button
            type="button"
            className="text-caption text-fg-subtle mb-4 inline-flex items-center gap-1.5 hover:text-fg"
            onClick={() => {
              if (step === 'review') setStep('home')
              else if (step === 'otp') setStep('review')
            }}
          >
            <ArrowLeft className="size-3.5" aria-hidden />
            Back
          </button>
        ) : null}

        {step === 'home' ? (
          <div className="space-y-5">
            {methodsLoading ? (
              <p className="text-body-sm text-fg-subtle">Loading saved payout account…</p>
            ) : selectedMethod && destination ? (
              <div className="border-line/60 bg-inset/40 rounded-2xl border p-4">
                <p className="text-caption text-fg-subtle">Payout to</p>
                <p className="text-body-sm text-fg mt-1 font-medium">
                  {methodKindLabel(selectedMethod)}
                </p>
                <p className="text-body-sm text-fg mt-1 break-all font-mono">{destination.primary}</p>
                {destination.secondary ? (
                  <p className="text-caption text-fg-muted mt-1">{destination.secondary}</p>
                ) : null}
                <p className="text-caption text-fg-subtle mt-2">
                  Change account in{' '}
                  <Link
                    href={ROUTES.dashboard.settings.payoutMethods}
                    className="text-accent-200 underline-offset-2 hover:underline"
                  >
                    Settings → Payout methods
                  </Link>
                  .
                </p>
              </div>
            ) : (
              <div className="border-warning/30 bg-warning/10 rounded-2xl border p-4">
                <p className="text-body-sm text-fg font-medium">No payout account saved</p>
                <p className="text-caption text-fg-muted mt-1">
                  Add a bank account or USDT wallet before withdrawing.
                </p>
                <Button asChild size="sm" className="mt-3" variant="secondary">
                  <Link href={ROUTES.dashboard.settings.payoutMethods}>Open payout methods</Link>
                </Button>
              </div>
            )}

            <FormField
              label="Amount (USD)"
              required
              hint={`Available $${limits?.availableBalance ?? '0.00'}${
                limits?.min ? ` · Min $${limits.min}` : ''
              }`}
              error={withdrawUsd.trim() ? amountError ?? undefined : undefined}
            >
              <Input
                prefix="$"
                inputMode="decimal"
                value={withdrawUsd}
                onChange={(e) => onUsdChange(e.target.value)}
                placeholder="Enter USD amount"
              />
            </FormField>

            <Button
              type="button"
              className="w-full sm:w-auto"
              disabled={!selectedMethod || Boolean(amountError)}
              onClick={continueFromHome}
            >
              Continue
              <ArrowRight aria-hidden />
            </Button>
          </div>
        ) : null}

        {step === 'review' && selectedMethod && destination ? (
          <div className="space-y-5">
            <div className="border-line/60 bg-inset/40 grid gap-3 rounded-2xl border p-4 sm:grid-cols-2">
              <div>
                <p className="text-caption text-fg-subtle">Amount</p>
                <p className="text-heading-sm text-fg tabular-nums">${withdrawUsd}</p>
              </div>
              <div>
                <p className="text-caption text-fg-subtle">Method</p>
                <p className="text-body-sm text-fg font-medium">
                  {methodKindLabel(selectedMethod)}
                </p>
              </div>
              <div className="sm:col-span-2">
                <p className="text-caption text-fg-subtle">
                  {isCryptoType(selectedMethod.type) ? 'Wallet address' : 'Bank account'}
                </p>
                <p className="text-body-sm text-fg break-all font-mono">{destination.primary}</p>
                {destination.secondary ? (
                  <p className="text-caption text-fg-muted mt-1">{destination.secondary}</p>
                ) : null}
              </div>
              <div className="sm:col-span-2">
                <p className="text-caption text-fg-subtle">Estimated processing time</p>
                <p className="text-body-sm text-fg">1–24 hours after admin approval</p>
              </div>
            </div>
            <Button
              type="button"
              className="w-full sm:w-auto"
              loading={busy}
              onClick={() => void sendOtpAndContinue()}
            >
              Continue — send email OTP
              <ArrowRight aria-hidden />
            </Button>
          </div>
        ) : null}

        {step === 'otp' ? (
          <div className="mx-auto max-w-md space-y-4">
            <p className="text-body-sm text-fg-muted">
              Enter the code emailed to your registered address. The withdrawal is created only after
              OTP verification.
            </p>
            {otpExpiresHint ? (
              <p className="text-caption text-fg-subtle">{otpExpiresHint}</p>
            ) : null}
            <FormField label="Email OTP" required>
              <Input
                value={otp}
                onChange={(e) => setOtp(e.target.value)}
                inputMode="numeric"
                autoComplete="one-time-code"
                placeholder="6-digit code"
                autoFocus
              />
            </FormField>
            <div className="flex flex-wrap gap-3">
              <Button
                type="button"
                loading={busy}
                disabled={!otp.trim()}
                onClick={() => void verifyOtpAndCreate()}
              >
                Verify OTP & submit
              </Button>
              <Button
                type="button"
                variant="secondary"
                disabled={busy}
                onClick={() => void sendOtpAndContinue()}
              >
                Resend OTP
              </Button>
            </div>
          </div>
        ) : null}

        {step === 'done' && submitted ? (
          <div className="space-y-4 text-center">
            <CheckCircle2 className="text-success mx-auto size-10" aria-hidden />
            <div>
              <p className="text-heading-sm text-fg">Pending review</p>
              <p className="text-body-sm text-fg-muted mt-1">
                {submitted.reference} · ${submitted.amount} · {submitted.status}
              </p>
            </div>
            <Button type="button" variant="secondary" onClick={resetAll}>
              New withdrawal
            </Button>
          </div>
        ) : null}
      </Card>

      <WithdrawalHistory rows={withdrawals} isLoading={withdrawalsLoading} />
    </div>
  )
}
