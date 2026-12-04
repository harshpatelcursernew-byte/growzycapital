'use client'

import { useEffect, useState } from 'react'
import type { PayoutMethod } from '@meridian/shared'

import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { FormField } from '@/components/ui/form-field'
import { Input } from '@/components/ui/input'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { Switch } from '@/components/ui/switch'
import { toast } from '@/components/ui/toast'
import {
  useCreatePayoutMethod,
  useUpdatePayoutMethod,
} from '@/features/withdrawals/hooks'
import { ApiError } from '@/lib/api-client'
import {
  USDT_NETWORKS,
  USDT_TOKEN,
  defaultUsdtPayoutLabel,
  isUsdtNetworkId,
  type UsdtNetworkId,
} from '@/lib/usdt-networks'

function errorMessage(error: unknown) {
  if (error instanceof ApiError) return error.message
  if (error instanceof Error) return error.message
  return 'Could not save wallet'
}

function networkFromMethod(method?: PayoutMethod | null): UsdtNetworkId {
  const fromDetails = method?.details?.network?.toUpperCase()
  if (fromDetails && isUsdtNetworkId(fromDetails)) return fromDetails
  if (method?.type === 'USDT_BEP20') return 'BEP20'
  if (method?.type === 'USDT_TRC20') return 'TRC20'
  return 'TRC20'
}

type AddCryptoWalletDialogProps = {
  open: boolean
  onOpenChange: (open: boolean) => void
  method?: PayoutMethod | null
  defaultAsPrimary?: boolean
}

export function AddCryptoWalletDialog({
  open,
  onOpenChange,
  method,
  defaultAsPrimary = false,
}: AddCryptoWalletDialogProps) {
  const createMethod = useCreatePayoutMethod()
  const updateMethod = useUpdatePayoutMethod()
  const editing = Boolean(method)

  const [network, setNetwork] = useState<UsdtNetworkId>('TRC20')
  const [label, setLabel] = useState('')
  const [address, setAddress] = useState('')
  const [isDefault, setIsDefault] = useState(false)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    if (!open) return
    const details = method?.details ?? {}
    setNetwork(networkFromMethod(method))
    setLabel(method?.label ?? '')
    setAddress(details.address ?? '')
    setIsDefault(method?.isDefault ?? defaultAsPrimary)
  }, [open, method, defaultAsPrimary])

  async function onSubmit() {
    if (!address.trim()) {
      toast.error('Wallet address is required.')
      return
    }

    setBusy(true)
    try {
      const details = {
        coin: USDT_TOKEN,
        network,
        address: address.trim(),
      }
      const nextLabel = label.trim() || defaultUsdtPayoutLabel(network)

      if (method) {
        await updateMethod.mutateAsync({
          id: method.id,
          body: { label: nextLabel, details, isDefault },
        })
        toast.success('Wallet updated')
      } else {
        await createMethod.mutateAsync({
          label: nextLabel,
          type: 'CRYPTO',
          details,
          isDefault,
        })
        toast.success('Wallet saved')
      }
      onOpenChange(false)
    } catch (error) {
      toast.error(errorMessage(error))
    } finally {
      setBusy(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>{editing ? 'Edit crypto wallet' : 'Add crypto wallet'}</DialogTitle>
          <DialogDescription>
            Token is USDT. Choose the network, then paste your wallet address.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-3.5">
          <FormField label="Token">
            <Input value={USDT_TOKEN} disabled readOnly />
          </FormField>
          <FormField label="Network" required>
            <Select value={network} onValueChange={(v) => setNetwork(v as UsdtNetworkId)}>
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
          <FormField label="Label (optional)">
            <Input
              value={label}
              onChange={(e) => setLabel(e.target.value)}
              placeholder={defaultUsdtPayoutLabel(network)}
            />
          </FormField>
          <FormField label="Wallet address" required>
            <Input
              value={address}
              onChange={(e) => setAddress(e.target.value)}
              className="font-mono text-sm"
              placeholder="Paste address"
              autoComplete="off"
            />
          </FormField>
          <div className="flex items-center justify-between gap-3 rounded-xl border border-line/70 bg-inset/30 px-3.5 py-3">
            <div className="min-w-0">
              <p className="text-body-sm font-medium text-fg">Set as primary</p>
              <p className="text-caption text-fg-subtle">Used by default on withdraw</p>
            </div>
            <Switch
              checked={isDefault}
              onCheckedChange={setIsDefault}
              aria-label="Set as primary wallet"
            />
          </div>
        </div>

        <DialogFooter className="mt-5">
          <Button type="button" variant="secondary" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button type="button" loading={busy} onClick={() => void onSubmit()}>
            {editing ? 'Save changes' : 'Add wallet'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
