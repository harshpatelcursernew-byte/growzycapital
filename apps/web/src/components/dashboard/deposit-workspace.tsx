'use client'

/**
 * Investor deposit flow — rail chooser (INR bank | Crypto OxaPay).
 * Crypto checkout path is unchanged; INR uses manual bank transfer + UTR + proof.
 */

import { useMemo, useState } from 'react'
import { API_ROUTES, type Deposit, type PaymentMethod } from '@meridian/shared'
import { ArrowLeft, ArrowRight, Bitcoin, Building2, CheckCircle2 } from 'lucide-react'

import { DepositProofViewer } from '@/components/common/deposit-proof-viewer'
import { DualMoney } from '@/components/common/dual-money'
import { PageHeader, SectionHeader } from '@/components/common/page-header'
import { StatusPill } from '@/components/dashboard/status-pill'
import { BankCard } from '@/components/wallet/bank-card'
import { ProofUpload } from '@/components/wallet/proof-upload'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { FormField } from '@/components/ui/form-field'
import { Input } from '@/components/ui/input'
import { toast } from '@/components/ui/toast'
import {
  useCreateDeposit,
  useCreateOxapayDeposit,
  useDepositMethods,
  useDeposits,
  useOxapayStatus,
  useUploadDepositProof,
} from '@/features/deposits/hooks'
import { useExchangeRate } from '@/hooks/use-exchange-rate'
import { ApiError } from '@/lib/api-client'
import { formatDateTime } from '@/lib/format'
import { formatInr } from '@/lib/fx'
import {
  BANK_INR_DEPOSIT_ENABLED,
  filterInvestorDepositPaymentMethods,
  investorDepositRailCards,
  isBankDepositPaymentType,
  isUsdInvestorPaymentType,
} from '@/lib/usd-only-investor-payments'
import { useSession } from '@/providers/session-provider'

type Rail = 'BANK' | 'CRYPTO' | null
type CryptoStep = 'amount' | 'gateway'

function isCryptoType(type: string) {
  return isUsdInvestorPaymentType(type)
}

function parseAmount(raw: string) {
  const n = Number(raw.trim())
  return Number.isFinite(n) ? n : NaN
}

function DepositHistory() {
  const { session } = useSession()
  const { data, isLoading } = useDeposits(undefined, { enabled: Boolean(session) })
  const [openId, setOpenId] = useState<string | null>(null)
  const rows = data?.items ?? []
  const openRow = rows.find((r) => r.id === openId) ?? null

  return (
    <Card variant="glass" className="p-5 sm:p-6">
      <SectionHeader title="Deposit history" description="API-backed requests only." as="h3" />
      {isLoading ? (
        <p className="text-body-sm text-fg-subtle mt-4">Loading…</p>
      ) : rows.length === 0 ? (
        <p className="text-body-sm text-fg-subtle mt-4">No deposits yet.</p>
      ) : (
        <ul className="divide-line/70 mt-4 divide-y">
          {rows.map((row) => (
            <li key={row.id} className="space-y-3 py-3.5 first:pt-0">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-body-sm text-fg font-medium">{row.reference || row.id}</p>
                  <p className="text-caption text-fg-subtle">
                    {row.method?.name ?? 'Deposit'} · {formatDateTime(row.createdAt)}
                    {row.hasProof ? ' · Proof on file' : ''}
                  </p>
                </div>
                <div className="flex items-center gap-3">
                  <DualMoney
                    usd={row.amount}
                    inr={row.amountInr ?? row.depositInr}
                    className="text-body-sm font-medium"
                  />
                  <StatusPill status={row.status} />
                  {row.hasProof || row.proofImageUrl ? (
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      onClick={() => setOpenId(openId === row.id ? null : row.id)}
                    >
                      {openId === row.id ? 'Hide proof' : 'View proof'}
                    </Button>
                  ) : null}
                </div>
              </div>
              {openRow?.id === row.id ? (
                <DepositProofViewer
                  proofUrl={row.proofImageUrl ?? row.proofUrl ?? API_ROUTES.deposits.proofFile(row.id)}
                  hasProof={row.hasProof}
                  compact
                />
              ) : null}
            </li>
          ))}
        </ul>
      )}
    </Card>
  )
}

function RailChooser({
  onSelect,
}: {
  onSelect: (rail: 'BANK' | 'CRYPTO') => void
}) {
  const cards = investorDepositRailCards()
  return (
    <Card variant="glass" className="p-5 sm:p-6">
      <SectionHeader
        title="New deposit"
        description="Choose how you want to fund your wallet."
        as="h3"
      />
      <div className="mt-5 grid gap-3 sm:grid-cols-2">
        {cards.map((card) => {
          const Icon = card.id === 'BANK' ? Building2 : Bitcoin
          return (
            <button
              key={card.id}
              type="button"
              disabled={card.soon || (card.id !== 'BANK' && card.id !== 'CRYPTO')}
              onClick={() => {
                if (card.id === 'BANK' || card.id === 'CRYPTO') onSelect(card.id)
              }}
              className="border-line hover:border-line-strong hover:bg-hover/40 flex items-start gap-3 rounded-2xl border bg-inset/35 p-4 text-left transition disabled:cursor-not-allowed disabled:opacity-50"
            >
              <span className="bg-inset/80 text-fg-muted grid size-11 shrink-0 place-items-center rounded-xl">
                <Icon className="size-5" aria-hidden />
              </span>
              <span className="min-w-0">
                <span className="text-body text-fg block font-semibold">{card.title}</span>
                <span className="text-caption text-fg-subtle mt-0.5 block">{card.desc}</span>
                {card.soon ? (
                  <span className="text-caption text-warning mt-2 inline-block">Coming soon</span>
                ) : null}
              </span>
            </button>
          )
        })}
      </div>
    </Card>
  )
}

/** OxaPay crypto checkout — same behaviour as before; do not alter gateway logic. */
function CryptoDepositFlow({
  methods: rawMethods,
  onBack,
}: {
  methods: PaymentMethod[]
  onBack: () => void
}) {
  const methods = rawMethods.filter((m) => isCryptoType(m.type))
  const createOxapay = useCreateOxapayDeposit()
  const { data: oxapayStatus } = useOxapayStatus()
  const oxapayEnabled = Boolean(oxapayStatus?.enabled)

  const selected = methods[0] ?? null
  const [step, setStep] = useState<CryptoStep>('amount')
  const [depositUsd, setDepositUsd] = useState('')
  const [notes, setNotes] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [submitted, setSubmitted] = useState<Deposit | null>(null)

  const min = Number(selected?.minAmount ?? '1')
  const max = selected?.maxAmount ? Number(selected.maxAmount) : null
  const amountNum = parseAmount(depositUsd)
  const amountError = useMemo(() => {
    if (!depositUsd.trim()) return 'Enter a deposit amount.'
    if (!Number.isFinite(amountNum) || amountNum <= 0) return 'Amount must be a positive number.'
    if (amountNum < min) return `Minimum deposit is $${Number(selected?.minAmount ?? min).toFixed(2)}.`
    if (max != null && amountNum > max) {
      return `Maximum deposit is $${Number(selected?.maxAmount).toFixed(2)}.`
    }
    return null
  }, [amountNum, depositUsd, max, min, selected?.maxAmount, selected?.minAmount])

  function onAmountChange(raw: string) {
    setDepositUsd(raw.replace(/[^\d.]/g, ''))
  }

  async function startOxapayCheckout() {
    if (!selected) return
    if (amountError) {
      toast.error(amountError)
      return
    }
    if (!oxapayEnabled) {
      toast.error('Crypto checkout is not available right now. Contact support.')
      return
    }
    setSubmitting(true)
    try {
      const deposit = await createOxapay.mutateAsync({
        amount: depositUsd.trim(),
        methodId: selected.id,
        notes: notes.trim() || undefined,
      })
      const paymentUrl = deposit.paymentUrl
      if (!paymentUrl) {
        throw new Error('Checkout URL was not returned. Please try again.')
      }
      setSubmitted(deposit)
      setStep('gateway')
      toast.success('Checkout ready', 'Complete payment in the OxaPay window.')
      window.location.assign(paymentUrl)
    } catch (error) {
      toast.error(
        error instanceof ApiError
          ? error.message
          : error instanceof Error
            ? error.message
            : 'Could not start crypto checkout.',
      )
    } finally {
      setSubmitting(false)
    }
  }

  function resetFlow() {
    setStep('amount')
    setDepositUsd('')
    setNotes('')
    setSubmitted(null)
  }

  if (methods.length === 0) {
    return (
      <Card variant="glass" className="p-6">
        <Button type="button" variant="ghost" size="sm" onClick={onBack} className="mb-3 -ml-2">
          <ArrowLeft aria-hidden /> Back
        </Button>
        <p className="text-body-sm text-fg-subtle">
          Crypto checkout is not configured yet. Contact support.
        </p>
      </Card>
    )
  }

  return (
    <div className="space-y-5">
      <Card variant="glass" className="p-5 sm:p-6">
        <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
          <div>
            <Button type="button" variant="ghost" size="sm" onClick={onBack} className="-ml-2 mb-2">
              <ArrowLeft aria-hidden /> Back
            </Button>
            <SectionHeader
              title="Crypto deposit"
              description="Enter an amount and pay securely through crypto checkout."
              as="h3"
            />
          </div>
          <p className="text-caption text-fg-subtle tabular-nums">
            {step === 'amount' ? 'Amount' : 'Checkout'}
          </p>
        </div>

        {step === 'amount' && selected ? (
          <div className="mx-auto max-w-md space-y-4">
            <FormField
              label="Investment amount (USDT)"
              required
              hint={`Minimum $${Number(selected.minAmount).toFixed(2)}${selected.maxAmount ? ` · Maximum $${Number(selected.maxAmount).toFixed(2)}` : ''}`}
              error={depositUsd.trim() ? amountError ?? undefined : undefined}
            >
              <Input
                prefix="USDT"
                inputMode="decimal"
                value={depositUsd}
                onChange={(e) => onAmountChange(e.target.value)}
                placeholder="Enter USDT amount"
                className="pl-16"
                autoFocus
              />
            </FormField>

            <FormField label="Notes (optional)">
              <Input
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Optional note for this deposit"
              />
            </FormField>

            {oxapayEnabled ? (
              <Button
                type="button"
                className="w-full"
                onClick={() => void startOxapayCheckout()}
                disabled={Boolean(amountError) || submitting}
                loading={submitting}
              >
                {submitting ? 'Opening checkout…' : 'Pay with crypto checkout'}
                <ArrowRight aria-hidden />
              </Button>
            ) : (
              <p className="text-body-sm text-warning text-center">
                Crypto checkout is temporarily unavailable. Please try again later or contact
                support.
              </p>
            )}
            <p className="text-caption text-fg-subtle text-center">
              Your balance updates after the payment gateway confirms the transfer.
            </p>
          </div>
        ) : null}

        {step === 'gateway' && submitted ? (
          <div className="mx-auto max-w-md space-y-4 text-center">
            <CheckCircle2 className="text-accent-300 mx-auto size-10" aria-hidden />
            <SectionHeader
              title="Complete payment in OxaPay"
              description="Your balance updates only after OxaPay confirms the payment on the server. Returning to this site alone does not credit funds."
              as="h3"
            />
            <p className="text-caption text-fg-subtle">
              Reference {submitted.reference}
              {submitted.oxapayTrackId ? ` · Track ${submitted.oxapayTrackId}` : ''}
            </p>
            {submitted.paymentUrl ? (
              <Button type="button" className="w-full" asChild>
                <a href={submitted.paymentUrl}>Open checkout again</a>
              </Button>
            ) : null}
            <Button type="button" variant="secondary" className="w-full" onClick={resetFlow}>
              Start another deposit
            </Button>
          </div>
        ) : null}
      </Card>

      <DepositHistory />
    </div>
  )
}

function InrDepositFlow({
  methods: rawMethods,
  onBack,
}: {
  methods: PaymentMethod[]
  onBack: () => void
}) {
  const bankMethods = rawMethods.filter(
    (m) => isBankDepositPaymentType(m.type) && Boolean(m.bank?.accountNumber),
  )
  const selected = bankMethods[0] ?? null
  const createDeposit = useCreateDeposit()
  const uploadProof = useUploadDepositProof()
  const { rate, inrToUsd } = useExchangeRate()

  const [amountInr, setAmountInr] = useState('')
  const [utr, setUtr] = useState('')
  const [notes, setNotes] = useState('')
  const [proofFile, setProofFile] = useState<File | null>(null)
  const [submitting, setSubmitting] = useState(false)
  const [submitted, setSubmitted] = useState<Deposit | null>(null)

  const usdPreview = useMemo(() => (amountInr.trim() ? inrToUsd(amountInr.trim()) : ''), [amountInr, inrToUsd])
  const minUsd = Number(selected?.minAmount ?? '1')
  const maxUsd = selected?.maxAmount ? Number(selected.maxAmount) : null
  const usdNum = parseAmount(usdPreview)

  const amountError = useMemo(() => {
    if (!amountInr.trim()) return 'Enter an INR amount.'
    if (!/^\d+$/.test(amountInr.trim())) return 'INR amount must be a whole number.'
    if (!usdPreview || !Number.isFinite(usdNum) || usdNum <= 0) {
      return 'Amount is too small for the current rate.'
    }
    if (usdNum < minUsd) {
      return `Minimum deposit is about ${formatInr(String(Math.ceil(minUsd * Number(rate))))} ($${minUsd.toFixed(2)}).`
    }
    if (maxUsd != null && usdNum > maxUsd) {
      return `Maximum deposit is about ${formatInr(String(Math.floor(maxUsd * Number(rate))))} ($${maxUsd.toFixed(2)}).`
    }
    return null
  }, [amountInr, maxUsd, minUsd, rate, usdNum, usdPreview])

  const utrError = useMemo(() => {
    if (!utr.trim()) return 'Enter the bank transaction / UTR number.'
    if (utr.trim().length < 6) return 'UTR / transaction number looks too short.'
    return null
  }, [utr])

  async function submitInrDeposit() {
    if (!selected) return
    if (amountError) {
      toast.error(amountError)
      return
    }
    if (utrError) {
      toast.error(utrError)
      return
    }
    if (!proofFile) {
      toast.error('Upload a photo or PDF of the transfer receipt.')
      return
    }

    setSubmitting(true)
    try {
      const deposit = await createDeposit.mutateAsync({
        inputCurrency: 'INR',
        amountInr: amountInr.trim(),
        methodId: selected.id,
        userReference: utr.trim(),
        notes: notes.trim() || undefined,
      })
      const withProof = await uploadProof.mutateAsync({ id: deposit.id, file: proofFile })
      setSubmitted(withProof)
      toast.success('Deposit submitted', 'We will verify your transfer and credit USDT to your wallet.')
    } catch (error) {
      toast.error(
        error instanceof ApiError
          ? error.message
          : error instanceof Error
            ? error.message
            : 'Could not submit INR deposit.',
      )
    } finally {
      setSubmitting(false)
    }
  }

  function resetFlow() {
    setAmountInr('')
    setUtr('')
    setNotes('')
    setProofFile(null)
    setSubmitted(null)
  }

  if (!BANK_INR_DEPOSIT_ENABLED) {
    return (
      <Card variant="glass" className="p-6">
        <Button type="button" variant="ghost" size="sm" onClick={onBack} className="mb-3 -ml-2">
          <ArrowLeft aria-hidden /> Back
        </Button>
        <p className="text-body-sm text-fg-subtle">INR bank deposits are not available.</p>
      </Card>
    )
  }

  if (!selected) {
    return (
      <Card variant="glass" className="p-6">
        <Button type="button" variant="ghost" size="sm" onClick={onBack} className="mb-3 -ml-2">
          <ArrowLeft aria-hidden /> Back
        </Button>
        <p className="text-body-sm text-fg-subtle">
          Bank transfer details are not configured yet. Contact support or use crypto checkout.
        </p>
      </Card>
    )
  }

  if (submitted) {
    return (
      <div className="space-y-5">
        <Card variant="glass" className="p-5 sm:p-6">
          <div className="mx-auto max-w-md space-y-4 text-center">
            <CheckCircle2 className="text-accent-300 mx-auto size-10" aria-hidden />
            <SectionHeader
              title="INR deposit submitted"
              description="Our team will verify your bank transfer and credit the matching USDT to your wallet."
              as="h3"
            />
            <p className="text-caption text-fg-subtle">
              Reference {submitted.reference}
              {submitted.userReference ? ` · UTR ${submitted.userReference}` : ''}
            </p>
            <DualMoney
              usd={submitted.amount}
              inr={submitted.amountInr ?? submitted.depositInr}
              className="text-body justify-center font-medium"
            />
            <Button type="button" variant="secondary" className="w-full" onClick={resetFlow}>
              Submit another INR deposit
            </Button>
            <Button type="button" variant="ghost" className="w-full" onClick={onBack}>
              Choose another method
            </Button>
          </div>
        </Card>
        <DepositHistory />
      </div>
    )
  }

  const bank = selected.bank!

  return (
    <div className="space-y-5">
      <Card variant="glass" className="p-5 sm:p-6">
        <Button type="button" variant="ghost" size="sm" onClick={onBack} className="-ml-2 mb-2">
          <ArrowLeft aria-hidden /> Back
        </Button>
        <SectionHeader
          title="INR bank transfer"
          description="Transfer the INR amount to our account, then submit your UTR and receipt for manual approval."
          as="h3"
        />

        <div className="mx-auto mt-5 max-w-lg space-y-5">
          <BankCard
            accountName={bank.accountHolderName}
            bankName={bank.bankName}
            accountNumber={bank.accountNumber}
            ifsc={bank.ifscCode}
            branch={bank.branch ?? undefined}
          />

          {selected.instructions ? (
            <p className="text-body-sm text-fg-muted whitespace-pre-wrap">{selected.instructions}</p>
          ) : null}

          <div className="border-line/70 rounded-xl border bg-inset/30 px-4 py-3">
            <p className="text-caption text-fg-subtle">Desk rate (set by admin)</p>
            <p className="text-body text-fg mt-1 font-medium tabular-nums">
              {formatInr(rate)} = 1 USDT
            </p>
          </div>

          <FormField
            label="Amount (INR)"
            required
            hint={
              usdPreview
                ? `You will receive ≈ $${usdPreview} USDT after approval`
                : 'Enter the INR amount you transferred'
            }
            error={amountInr.trim() ? amountError ?? undefined : undefined}
          >
            <Input
              prefix="₹"
              inputMode="numeric"
              value={amountInr}
              onChange={(e) => setAmountInr(e.target.value.replace(/[^\d]/g, ''))}
              placeholder="Enter INR amount"
              className="pl-10"
              autoFocus
            />
          </FormField>

          <FormField
            label="Transaction / UTR number"
            required
            error={utr.trim() ? utrError ?? undefined : undefined}
          >
            <Input
              value={utr}
              onChange={(e) => setUtr(e.target.value.slice(0, 120))}
              placeholder="Bank UTR / reference number"
            />
          </FormField>

          <FormField label="Payment proof" required hint="Photo or PDF of the transfer receipt (max 5MB).">
            <ProofUpload onFileSelect={setProofFile} />
            {proofFile ? (
              <p className="text-caption text-fg-muted mt-2 truncate">{proofFile.name}</p>
            ) : null}
          </FormField>

          <FormField label="Notes (optional)">
            <Input
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Optional note for this deposit"
            />
          </FormField>

          <Button
            type="button"
            className="w-full"
            onClick={() => void submitInrDeposit()}
            disabled={Boolean(amountError) || Boolean(utrError) || !proofFile || submitting}
            loading={submitting}
          >
            {submitting ? 'Submitting…' : 'Submit for verification'}
            <ArrowRight aria-hidden />
          </Button>
          <p className="text-caption text-fg-subtle text-center">
            Wallet credit happens only after an admin verifies and approves your transfer.
          </p>
        </div>
      </Card>

      <DepositHistory />
    </div>
  )
}

function DepositFlow({ methods }: { methods: PaymentMethod[] }) {
  const [rail, setRail] = useState<Rail>(null)
  const depositMethods = filterInvestorDepositPaymentMethods(methods)

  if (rail === 'CRYPTO') {
    return <CryptoDepositFlow methods={depositMethods} onBack={() => setRail(null)} />
  }
  if (rail === 'BANK') {
    return <InrDepositFlow methods={depositMethods} onBack={() => setRail(null)} />
  }

  return (
    <div className="space-y-5">
      <RailChooser onSelect={setRail} />
      <DepositHistory />
    </div>
  )
}

export function DepositWorkspace() {
  const { session } = useSession()
  const { data: methods, isLoading } = useDepositMethods({ enabled: Boolean(session) })

  return (
    <div className="space-y-6 lg:space-y-8">
      <PageHeader
        title="Deposit"
        description="Fund your Growzy Capital wallet via INR bank transfer or crypto checkout."
      />
      {isLoading ? (
        <Card variant="glass" className="p-6">
          <p className="text-body-sm text-fg-subtle">Loading deposit options…</p>
        </Card>
      ) : (
        <DepositFlow methods={methods ?? []} />
      )}
    </div>
  )
}
