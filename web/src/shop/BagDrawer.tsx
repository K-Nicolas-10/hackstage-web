import { useEffect, useState, type CSSProperties } from 'react'
import { toast } from 'sonner'
import type { TeeProduct } from './catalog'

export type CartEntry = {
  key: string
  tee: TeeProduct
  size: string
  back: string
  qty: number
}

type Delivery = 'tent' | 'ship'

export function BagDrawer({
  items,
  onClose,
  onQty,
  onCheckout,
}: {
  items: CartEntry[]
  onClose: () => void
  onQty: (key: string, delta: number) => void
  onCheckout: () => string
}) {
  const [delivery, setDelivery] = useState<Delivery>('tent')
  const [order, setOrder] = useState<{ ref: string; delivery: Delivery }>()

  // "In your bag" toasts sit over the order button, and the bag already lists everything.
  useEffect(() => {
    toast.dismiss()
  }, [])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    addEventListener('keydown', onKey)
    return () => removeEventListener('keydown', onKey)
  }, [onClose])

  const subtotal = items.reduce((sum, item) => sum + item.tee.price * item.qty, 0)
  const shipping = delivery === 'ship' && items.length ? 8 : 0
  const total = subtotal + shipping

  return (
    <div
      className="mDrawerWrap"
      role="dialog"
      aria-modal="true"
      aria-label="Your bag"
      onClick={(e) => e.target === e.currentTarget && onClose()}
    >
      <div className="mDrawer">
        <div className="mDrawerHead">
          <h2>Your bag</h2>
          <button type="button" className="mClose" aria-label="Close bag" onClick={onClose}>
            ×
          </button>
        </div>

        <div className="mDrawerList">
          {order && (
            <div className="mDone">
              <b>You're all set</b>
              <p>
                Order {order.ref}.{' '}
                {order.delivery === 'tent'
                  ? 'Show this at the merch tent to pick it up.'
                  : 'We will email you when it ships.'}
              </p>
            </div>
          )}
          {!items.length && !order && <p className="mEmpty">Nothing here yet.</p>}
          {items.map((item) => (
            <div
              key={item.key}
              className="mItem"
              style={{ '--c': item.tee.color } as CSSProperties}
            >
              <img src={item.tee.image} alt="" />
              <div>
                <b>{item.tee.name}</b>
                <span>
                  Size {item.size} · {item.back}
                </span>
                <div className="mQty">
                  <button
                    type="button"
                    aria-label={`One less ${item.tee.name}`}
                    onClick={() => onQty(item.key, -1)}
                  >
                    −
                  </button>
                  <span>{item.qty}</span>
                  <button
                    type="button"
                    aria-label={`One more ${item.tee.name}`}
                    onClick={() => onQty(item.key, 1)}
                  >
                    +
                  </button>
                  <strong>€{item.tee.price * item.qty}</strong>
                </div>
              </div>
            </div>
          ))}
        </div>

        {items.length > 0 && (
          <div className="mDrawerFoot">
            <div className="mSizes" role="group" aria-label="Delivery">
              <button
                type="button"
                aria-pressed={delivery === 'tent'}
                onClick={() => setDelivery('tent')}
              >
                Merch tent · free
              </button>
              <button
                type="button"
                aria-pressed={delivery === 'ship'}
                onClick={() => setDelivery('ship')}
              >
                Ship it · €8
              </button>
            </div>
            <p className="mTotal">
              <span>Total</span>
              <b>€{total}</b>
            </p>
            <button
              type="button"
              className="mPill"
              onClick={() => setOrder({ ref: onCheckout(), delivery })}
            >
              Order · €{total}
            </button>
          </div>
        )}
      </div>
    </div>
  )
}
