'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import { ROUTES } from '@meridian/shared'
import { zodResolver } from '@hookform/resolvers/zod'
import { Controller, useForm } from 'react-hook-form'
import { AnimatePresence, motion } from 'framer-motion'
import { Camera, FileUp, ShieldCheck } from 'lucide-react'
import { toast } from 'sonner'

import { AuthCard } from '@/components/auth/auth-card'
import { SuccessDialog } from '@/components/auth/success-dialog'
import { compressImageForUpload, KycUploadSlot } from '@/components/auth/kyc-upload-slot'
import { Alert } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { FormField } from '@/components/ui/form-field'
import { Input } from '@/components/ui/input'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import {
  kycStatusBadge,
  useKycStatus,
  useSubmitKyc,
  useUpdateKyc,
  useUploadKycDocument,
} from '@/features/kyc/hooks'
import { isKycPendingReview } from '@/lib/account-access'
import { ApiError } from '@/lib/api-client'
import {
  COUNTRIES,
  onboardingKycSchema,
  type OnboardingKycInput,
} from '@/lib/auth-schemas'
import {
  blobToFile,
  clearKycDraft,
  loadKycDraft,
  saveKycDraft,
} from '@/lib/kyc-draft-store'
import { usePrefersReducedMotion } from '@/hooks/use-reduced-motion'
import { useSession } from '@/providers/session-provider'
import { cn } from '@/lib/cn'
import { USDT_NETWORKS, USDT_TOKEN, type UsdtNetworkId } from '@/lib/usdt-networks'

const STEPS = [
  { id: 2, label: 'Identity' },
  { id: 3, label: 'Documents' },
  { id: 4, label: 'Payout' },
  { id: 5, label: 'Review' },
] as const

const ID_TYPES = [
  { value: 'PASSPORT', label: 'Passport' },
  { value: 'DRIVING_LICENSE', label: 'Driving license' },
  { value: 'NATIONAL_ID', label: 'National ID' },
] as const

type PayoutChoice = 'BANK' | 'CRYPTO'

/**
 * Investor onboarding + KYC — production API (`/kyc/update`, `/kyc/upload`, `/kyc/submit`).
 */
export function OnboardingWizard() {
  const router = useRouter()
  const prefersReducedMotion = usePrefersReducedMotion()
  const { session, isLoading: sessionLoading, isAuthenticated, refresh } = useSession()
  const kycStatusQuery = useKycStatus(isAuthenticated)
  const updateKyc = useUpdateKyc()
  const uploadDoc = useUploadKycDocument()
  const submitKyc = useSubmitKyc()

  const [step, setStep] = useState(2)
  const [front, setFront] = useState<File | null>(null)
  const [back, setBack] = useState<File | null>(null)
  const [selfie, setSelfie] = useState<File | null>(null)
  const [payoutChoice, setPayoutChoice] = useState<PayoutChoice>('BANK')
  const [accountHolderName, setAccountHolderName] = useState('')
  const [bankName, setBankName] = useState('')
  const [accountNumber, setAccountNumber] = useState('')
  const [confirmAccountNumber, setConfirmAccountNumber] = useState('')
  const [ifscCode, setIfscCode] = useState('')
  const [usdtNetwork, setUsdtNetwork] = useState<UsdtNetworkId>('TRC20')
  const [walletAddress, setWalletAddress] = useState('')
  const [successOpen, setSuccessOpen] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const [submitError, setSubmitError] = useState<string | null>(null)
  const [savingProfile, setSavingProfile] = useState(false)
  const [uploadProgress, setUploadProgress] = useState<string | null>(null)
  const [draftReady, setDraftReady] = useState(false)
  const submittedRef = useRef(false)

  const kycStatus =
    kycStatusQuery.data?.status ?? session?.user.kycStatus ?? 'NOT_STARTED'
  const infoRequestMessage =
    kycStatusQuery.data?.infoRequestMessage ?? kycStatusQuery.data?.rejectionReason ?? null
  const existingDocs = kycStatusQuery.data?.documents ?? []
  const hasExistingFront = existingDocs.some(
    (d) => d.side === 'FRONT' || (d.kind !== 'SELFIE' && !d.side),
  )
  const hasExistingBack = existingDocs.some((d) => d.side === 'BACK')
  const hasExistingSelfie = existingDocs.some(
    (d) => d.kind === 'SELFIE' || d.side === 'SINGLE',
  )
  const needsResubmit = kycStatus === 'NEED_MORE_INFO' || kycStatus === 'REJECTED'

  const form = useForm<OnboardingKycInput>({
    resolver: zodResolver(onboardingKycSchema),
    defaultValues: {
      country: session?.user.country ?? 'US',
      dateOfBirth: '',
      address: '',
      city: '',
      state: '',
      postalCode: '',
      occupation: '',
      idType: 'PASSPORT',
    },
  })

  // Session may load after first mount — apply saved country without overwriting empty → US default.
  useEffect(() => {
    const saved = session?.user.country
    if (!saved) return
    form.setValue('country', saved)
  }, [session?.user.country, form])

  // Restore draft after camera handoff (IndexedDB survives WebView remounts).
  useEffect(() => {
    let cancelled = false
    void (async () => {
      const draft = await loadKycDraft()
      if (cancelled || !draft) {
        if (!cancelled) setDraftReady(true)
        return
      }
      form.reset({
        country: draft.identity.country || 'US',
        dateOfBirth: draft.identity.dateOfBirth || '',
        address: draft.identity.address || '',
        city: draft.identity.city || '',
        state: draft.identity.state || '',
        postalCode: draft.identity.postalCode || '',
        occupation: draft.identity.occupation || '',
        idType: draft.identity.idType || 'PASSPORT',
      })
      if (draft.step === 3 || draft.step === 2) setStep(draft.step)
      if (draft.front && draft.frontName) {
        setFront(blobToFile(draft.front, draft.frontName, draft.frontType))
      }
      if (draft.back && draft.backName) {
        setBack(blobToFile(draft.back, draft.backName, draft.backType))
      }
      if (draft.selfie && draft.selfieName) {
        setSelfie(blobToFile(draft.selfie, draft.selfieName, draft.selfieType))
      }
      if (!cancelled) setDraftReady(true)
    })()
    return () => {
      cancelled = true
    }
  }, [form])

  // Persist identity + files whenever they change so a camera interrupt cannot wipe them.
  useEffect(() => {
    if (!draftReady || submittedRef.current) return
    const values = form.getValues()
    const handle = window.setTimeout(() => {
      void saveKycDraft({
        step,
        identity: {
          country: values.country,
          dateOfBirth: values.dateOfBirth,
          address: values.address,
          city: values.city,
          state: values.state,
          postalCode: values.postalCode,
          occupation: values.occupation,
          idType: values.idType,
        },
        front: front ?? undefined,
        frontName: front?.name,
        frontType: front?.type,
        back: back ?? undefined,
        backName: back?.name,
        backType: back?.type,
        selfie: selfie ?? undefined,
        selfieName: selfie?.name,
        selfieType: selfie?.type,
        updatedAt: Date.now(),
      })
    }, 250)
    return () => window.clearTimeout(handle)
  }, [draftReady, step, front, back, selfie, form])

  useEffect(() => {
    if (sessionLoading) return
    if (!isAuthenticated) {
      router.replace(`${ROUTES.auth.login}?next=${encodeURIComponent(ROUTES.auth.onboarding)}`)
      return
    }
    // Only auto-leave once submit already finished — never bounce mid-camera/upload.
    if (isKycPendingReview(kycStatus) && submittedRef.current) {
      router.replace(ROUTES.dashboard.root)
    }
  }, [sessionLoading, isAuthenticated, router, kycStatus])

  const progress = useMemo(() => {
    const index = STEPS.findIndex((item) => item.id === step)
    return ((Math.max(index, 0) + 1) / STEPS.length) * 100
  }, [step])
  const badge = kycStatusBadge(kycStatus)

  async function onContinueIdentity(values: OnboardingKycInput) {
    setSubmitError(null)
    setSavingProfile(true)
    try {
      await updateKyc.mutateAsync({
        country: values.country,
        dateOfBirth: values.dateOfBirth,
        nationality: values.country,
        addressLine1: values.address,
        city: values.city,
        state: values.state,
        postalCode: values.postalCode,
        occupation: values.occupation,
        primaryDocumentType: values.idType,
      })
      setStep(3)
    } catch (error) {
      setSubmitError(
        error instanceof ApiError
          ? error.message
          : error instanceof Error
            ? error.message
            : 'Could not save identity details',
      )
    } finally {
      setSavingProfile(false)
    }
  }

  async function onContinueDocuments(values: OnboardingKycInput) {
    setSubmitError(null)
    const frontOk = Boolean(front) || (needsResubmit && hasExistingFront)
    const selfieOk = Boolean(selfie) || (needsResubmit && hasExistingSelfie)
    const backOk =
      values.idType === 'PASSPORT' || Boolean(back) || (needsResubmit && hasExistingBack)

    if (!frontOk || !selfieOk) {
      setSubmitError('Upload ID front and a selfie to continue.')
      return
    }
    if (!backOk) {
      setSubmitError('Upload the back of your ID.')
      return
    }

    setSubmitting(true)
    setUploadProgress('Saving identity details…')
    try {
      await updateKyc.mutateAsync({
        country: values.country,
        dateOfBirth: values.dateOfBirth,
        nationality: values.country,
        addressLine1: values.address,
        city: values.city,
        state: values.state,
        postalCode: values.postalCode,
        occupation: values.occupation,
        primaryDocumentType: values.idType,
      })

      setUploadProgress('Preparing photos…')
      const uploads: Array<Promise<unknown>> = []
      if (front) {
        const file = await compressImageForUpload(front)
        uploads.push(
          uploadDoc.mutateAsync({
            kind: values.idType,
            file,
            side: 'FRONT',
          }),
        )
      }
      if (values.idType !== 'PASSPORT' && back) {
        const file = await compressImageForUpload(back)
        uploads.push(
          uploadDoc.mutateAsync({
            kind: values.idType,
            file,
            side: 'BACK',
          }),
        )
      }
      if (selfie) {
        const file = await compressImageForUpload(selfie)
        uploads.push(
          uploadDoc.mutateAsync({
            kind: 'SELFIE',
            file,
            side: 'SINGLE',
          }),
        )
      }

      if (uploads.length > 0) {
        setUploadProgress(`Uploading ${uploads.length} document${uploads.length === 1 ? '' : 's'}…`)
        await Promise.all(uploads)
      }

      setStep(4)
    } catch (error) {
      setSubmitError(
        error instanceof ApiError
          ? error.message
          : error instanceof Error
            ? error.message
            : 'Could not save documents',
      )
    } finally {
      setUploadProgress(null)
      setSubmitting(false)
    }
  }

  async function onSubmitPayout() {
    setSubmitError(null)
    if (payoutChoice === 'BANK') {
      if (
        !accountHolderName.trim() ||
        !bankName.trim() ||
        !accountNumber.trim() ||
        !ifscCode.trim()
      ) {
        setSubmitError('Complete all bank fields.')
        return
      }
      if (accountNumber.trim() !== confirmAccountNumber.trim()) {
        setSubmitError('Account numbers do not match.')
        return
      }
    } else if (!walletAddress.trim() || walletAddress.trim().length < 10) {
      setSubmitError('Enter a valid USDT wallet address.')
      return
    }

    setSubmitting(true)
    setUploadProgress('Submitting for review…')
    try {
      const payoutBody =
        payoutChoice === 'BANK'
          ? {
              payoutChoice: 'BANK' as const,
              accountHolderName: accountHolderName.trim(),
              bankName: bankName.trim(),
              accountNumber: accountNumber.trim(),
              confirmAccountNumber: confirmAccountNumber.trim(),
              ifscCode: ifscCode.trim().toUpperCase(),
            }
          : {
              payoutChoice: 'CRYPTO' as const,
              network: usdtNetwork,
              address: walletAddress.trim(),
            }

      await submitKyc.mutateAsync(payoutBody)
      submittedRef.current = true
      await clearKycDraft()
      refresh()
      toast.success('KYC submitted', { description: 'Expected review: 24–48 hours.' })
      setStep(5)
      setSuccessOpen(true)
    } catch (error) {
      setSubmitError(
        error instanceof ApiError
          ? error.message
          : error instanceof Error
            ? error.message
            : 'Could not submit KYC',
      )
    } finally {
      setUploadProgress(null)
      setSubmitting(false)
    }
  }

  if (sessionLoading || (isAuthenticated && kycStatusQuery.isLoading)) {
    return (
      <AuthCard title="Identity verification" description="Loading your account…">
        <p className="text-body-sm text-fg-muted">Please wait.</p>
      </AuthCard>
    )
  }

  if (!session) {
    return (
      <AuthCard title="Login required" description="Verify your identity after you log in.">
        <Button fullWidth size="lg" onClick={() => router.push(ROUTES.auth.login)}>
          Login
        </Button>
      </AuthCard>
    )
  }

  // Pending review belongs in the normal app (banner + locked deposits), not a full-screen gate.
  if (isKycPendingReview(kycStatus) && !successOpen && step !== 5) {
    return (
      <AuthCard title="KYC under review" description="Your documents are with compliance.">
        <p className="text-body-sm text-fg-muted">
          Your KYC verification is currently being reviewed. Expected review: 24–48 hours.
        </p>
        <Button fullWidth size="lg" onClick={() => router.replace(ROUTES.dashboard.root)}>
          Go to dashboard
        </Button>
      </AuthCard>
    )
  }

  if (kycStatus === 'APPROVED') {
    return (
      <AuthCard title="You are verified" description="Your account is ready to deposit and invest.">
        <Button fullWidth size="lg" onClick={() => router.push(ROUTES.dashboard.wallet)}>
          Deposit funds
        </Button>
      </AuthCard>
    )
  }

  return (
    <>
      <AuthCard
        title="Identity verification"
        description="You cannot deposit until KYC is approved."
        className="sm:max-w-none"
      >
        <div className="flex flex-wrap items-center gap-2 rounded-xl border border-white/[0.08] bg-white/[0.03] px-3 py-2.5 text-caption">
          <span className="truncate text-fg">
            {session.user.firstName} {session.user.lastName}
          </span>
          <span className="text-fg-subtle">·</span>
          <span className="truncate font-mono text-fg">{session.user.email}</span>
          <span
            className={cn(
              'ml-auto rounded-full px-2 py-0.5 text-[10px] font-medium',
              badge.tone === 'profit' && 'bg-profit/15 text-profit',
              badge.tone === 'warning' && 'bg-warning/15 text-warning',
              badge.tone === 'info' && 'bg-info/15 text-info',
              badge.tone === 'loss' && 'bg-loss/15 text-loss',
              badge.tone === 'neutral' && 'bg-hover text-fg-muted',
            )}
          >
            {badge.label}
          </span>
        </div>

        <div className="space-y-2">
          <div className="h-1.5 overflow-hidden rounded-full bg-line">
            <div
              className="h-full rounded-full bg-accent transition-[width] duration-300"
              style={{ width: `${progress}%` }}
            />
          </div>
          <ol className="flex gap-1.5" aria-label="Onboarding progress">
            {STEPS.map((s) => {
              const done = step > s.id
              const current = step === s.id
              return (
                <li key={s.id} className="flex min-w-0 flex-1 flex-col items-center gap-1">
                  <span
                    className={cn(
                      'truncate text-[10px] font-medium sm:text-caption',
                      current ? 'text-accent-200' : done ? 'text-fg-muted' : 'text-fg-subtle',
                    )}
                  >
                    {s.label}
                  </span>
                </li>
              )
            })}
          </ol>
        </div>

        {needsResubmit ? (
          <Alert
            tone="warning"
            title={kycStatus === 'REJECTED' ? 'KYC Rejected' : 'Additional Information Required'}
          >
            {infoRequestMessage?.trim() ? (
              <>
                <span className="font-medium text-fg">Reason:</span>{' '}
                {infoRequestMessage.trim()}
              </>
            ) : (
              'Please update your documents and submit again for review.'
            )}
          </Alert>
        ) : null}

        {submitError && step === 2 ? (
          <Alert tone="danger" title="Could not continue">
            {submitError}
          </Alert>
        ) : null}

        <AnimatePresence mode="wait">
          <motion.div
            key={step}
            initial={prefersReducedMotion ? false : { opacity: 0, x: 12 }}
            animate={{ opacity: 1, x: 0 }}
            exit={prefersReducedMotion ? undefined : { opacity: 0, x: -10 }}
            transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
          >
            {step === 2 ? (
              <form
                className="space-y-4"
                noValidate
                onSubmit={form.handleSubmit(onContinueIdentity)}
              >
                <p className="text-body-sm font-medium text-fg">Personal details</p>
                <FormField label="Country" required error={form.formState.errors.country?.message}>
                  <Controller
                    control={form.control}
                    name="country"
                    render={({ field }) => (
                      <Select value={field.value} onValueChange={field.onChange}>
                        <SelectTrigger>
                          <SelectValue placeholder="Select country" />
                        </SelectTrigger>
                        <SelectContent>
                          {COUNTRIES.map((c) => (
                            <SelectItem key={c.value} value={c.value}>
                              {c.label}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    )}
                  />
                </FormField>
                <FormField label="Date of birth" required error={form.formState.errors.dateOfBirth?.message}>
                  <Input type="date" {...form.register('dateOfBirth')} />
                </FormField>
                <FormField label="Address" required error={form.formState.errors.address?.message}>
                  <Input {...form.register('address')} placeholder="Street, building, area" />
                </FormField>
                <FormField label="City" required error={form.formState.errors.city?.message}>
                  <Input {...form.register('city')} />
                </FormField>
                <FormField label="State / region" required error={form.formState.errors.state?.message}>
                  <Input {...form.register('state')} placeholder="Uttar Pradesh" />
                </FormField>
                <FormField
                  label="Postal / PIN code"
                  required
                  error={form.formState.errors.postalCode?.message}
                >
                  <Input {...form.register('postalCode')} placeholder="251001" />
                </FormField>
                <FormField label="Occupation" required error={form.formState.errors.occupation?.message}>
                  <Input {...form.register('occupation')} placeholder="Investor, engineer…" />
                </FormField>
                <FormField label="Government ID type" required error={form.formState.errors.idType?.message}>
                  <Controller
                    control={form.control}
                    name="idType"
                    render={({ field }) => (
                      <Select value={field.value} onValueChange={field.onChange}>
                        <SelectTrigger>
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          {ID_TYPES.map((t) => (
                            <SelectItem key={t.value} value={t.value}>
                              {t.label}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    )}
                  />
                </FormField>
                <div className="flex flex-col gap-2 sm:flex-row">
                  <Button
                    type="submit"
                    className="w-full"
                    size="lg"
                    loading={savingProfile}
                    loadingText="Saving…"
                  >
                    Continue to documents
                  </Button>
                </div>
              </form>
            ) : null}

            {step === 3 ? (
              <form
                className="space-y-4"
                noValidate
                onSubmit={form.handleSubmit(onContinueDocuments)}
              >
                <p className="text-body-sm font-medium text-fg">Upload documents</p>
                <p className="text-caption text-fg-subtle">
                  Drag and drop, browse or use your camera. Files upload securely to Growzy Capital for review.
                </p>
                {submitError ? (
                  <Alert tone="danger" title="Could not continue">
                    {submitError}
                  </Alert>
                ) : null}
                {uploadProgress ? (
                  <Alert tone="info" title="Please keep this page open">
                    {uploadProgress}
                  </Alert>
                ) : null}
                <KycUploadSlot
                  label="ID front"
                  icon={FileUp}
                  file={front}
                  onChange={setFront}
                  required
                />
                {form.watch('idType') !== 'PASSPORT' ? (
                  <KycUploadSlot
                    label="ID back"
                    icon={FileUp}
                    file={back}
                    onChange={setBack}
                    required
                  />
                ) : null}
                <KycUploadSlot
                  label="Selfie"
                  icon={Camera}
                  file={selfie}
                  onChange={setSelfie}
                  required
                  capture
                />
                <div className="flex flex-col gap-2 sm:flex-row">
                  <Button
                    type="button"
                    variant="ghost"
                    className="sm:flex-1"
                    disabled={submitting}
                    onClick={() => setStep(2)}
                  >
                    Back
                  </Button>
                  <Button
                    type="submit"
                    className="sm:flex-[2]"
                    size="lg"
                    loading={submitting}
                    loadingText={uploadProgress ?? 'Uploading…'}
                  >
                    Continue to payout details
                  </Button>
                </div>
              </form>
            ) : null}

            {step === 4 ? (
              <form
                className="space-y-4"
                noValidate
                onSubmit={(e) => {
                  e.preventDefault()
                  void onSubmitPayout()
                }}
              >
                <p className="text-body-sm font-medium text-fg">Withdrawal account</p>
                <p className="text-caption text-fg-subtle">
                  Add either a bank account or a USDT wallet. Withdrawals use this saved destination.
                  You can update or add the other type later in Settings → Payout methods.
                </p>
                {submitError ? (
                  <Alert tone="danger" title="Could not submit">
                    {submitError}
                  </Alert>
                ) : null}
                {uploadProgress ? (
                  <Alert tone="info" title="Please keep this page open">
                    {uploadProgress}
                  </Alert>
                ) : null}

                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    className={cn(
                      'rounded-xl border px-3 py-3 text-left text-caption transition',
                      payoutChoice === 'BANK'
                        ? 'border-accent bg-accent/10 text-fg'
                        : 'border-white/[0.08] text-fg-muted hover:border-white/20',
                    )}
                    onClick={() => setPayoutChoice('BANK')}
                  >
                    <span className="block font-medium text-fg">Bank transfer</span>
                    <span className="text-fg-subtle">INR account</span>
                  </button>
                  <button
                    type="button"
                    className={cn(
                      'rounded-xl border px-3 py-3 text-left text-caption transition',
                      payoutChoice === 'CRYPTO'
                        ? 'border-accent bg-accent/10 text-fg'
                        : 'border-white/[0.08] text-fg-muted hover:border-white/20',
                    )}
                    onClick={() => setPayoutChoice('CRYPTO')}
                  >
                    <span className="block font-medium text-fg">Crypto (USDT)</span>
                    <span className="text-fg-subtle">Network + address</span>
                  </button>
                </div>

                {payoutChoice === 'BANK' ? (
                  <div className="space-y-3.5">
                    <FormField label="Account holder name" required>
                      <Input
                        value={accountHolderName}
                        onChange={(e) => setAccountHolderName(e.target.value)}
                        autoComplete="name"
                      />
                    </FormField>
                    <FormField label="Bank name" required>
                      <Input value={bankName} onChange={(e) => setBankName(e.target.value)} />
                    </FormField>
                    <FormField label="Account number" required>
                      <Input
                        value={accountNumber}
                        onChange={(e) => setAccountNumber(e.target.value)}
                        inputMode="numeric"
                        autoComplete="off"
                      />
                    </FormField>
                    <FormField label="Confirm account number" required>
                      <Input
                        value={confirmAccountNumber}
                        onChange={(e) => setConfirmAccountNumber(e.target.value)}
                        inputMode="numeric"
                        autoComplete="off"
                      />
                    </FormField>
                    <FormField label="IFSC" required>
                      <Input
                        value={ifscCode}
                        onChange={(e) => setIfscCode(e.target.value.toUpperCase())}
                        autoComplete="off"
                      />
                    </FormField>
                  </div>
                ) : (
                  <div className="space-y-3.5">
                    <FormField label="Token">
                      <Input value={USDT_TOKEN} disabled readOnly />
                    </FormField>
                    <FormField label="Network" required>
                      <Select
                        value={usdtNetwork}
                        onValueChange={(v) => setUsdtNetwork(v as UsdtNetworkId)}
                      >
                        <SelectTrigger>
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          {USDT_NETWORKS.map((item) => (
                            <SelectItem key={item.id} value={item.id}>
                              {item.label}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </FormField>
                    <FormField label="USDT wallet address" required>
                      <Input
                        value={walletAddress}
                        onChange={(e) => setWalletAddress(e.target.value)}
                        placeholder="Paste your wallet address"
                        autoComplete="off"
                        spellCheck={false}
                      />
                    </FormField>
                  </div>
                )}

                <div className="flex flex-col gap-2 sm:flex-row">
                  <Button
                    type="button"
                    variant="ghost"
                    className="sm:flex-1"
                    disabled={submitting}
                    onClick={() => setStep(3)}
                  >
                    Back
                  </Button>
                  <Button
                    type="submit"
                    className="sm:flex-[2]"
                    size="lg"
                    loading={submitting}
                    loadingText={uploadProgress ?? 'Submitting…'}
                  >
                    Submit KYC
                  </Button>
                </div>
              </form>
            ) : null}

            {step === 5 ? (
              <div className="space-y-4 text-center">
                <div className="mx-auto grid size-14 place-items-center rounded-full bg-warning/15 text-warning">
                  <ShieldCheck className="size-7" aria-hidden />
                </div>
                <p className="text-heading-md text-fg">Under review</p>
                <p className="text-body-sm text-fg-muted">
                  Your documents are under review. You cannot deposit until they are approved.
                </p>
                <Button fullWidth size="lg" onClick={() => router.push(ROUTES.dashboard.root)}>
                  Open dashboard
                </Button>
              </div>
            ) : null}
          </motion.div>
        </AnimatePresence>
      </AuthCard>

      <SuccessDialog
        open={successOpen}
        onOpenChange={setSuccessOpen}
        title="KYC submitted"
        description="Our compliance team is reviewing your documents. Expected review: 24–48 hours."
        primaryLabel="Go to dashboard"
        onPrimary={() => router.push(ROUTES.dashboard.root)}
      />
    </>
  )
}
