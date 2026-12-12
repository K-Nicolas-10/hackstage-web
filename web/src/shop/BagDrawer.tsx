import {
  Add01Icon,
  Cancel01Icon,
  CheckmarkCircle02Icon,
  Delete02Icon,
  MinusSignIcon,
  ShoppingBag02Icon,
} from '@hugeicons/core-free-icons'
import { useEffect, useState } from 'react'
import { Icon } from '@/common'
import type { ImprintMode, PrintFinish, TeeProduct, TeeSize } from './catalog'

export type CartEntry = {
  key: string
  tee: TeeProduct
  size: TeeSize
  finish: PrintFinish
  imprint: ImprintMode
  serial: string
  statsSummary: string
  qty: number
}

export function BagDrawer({
  items,
  onClose,
  onQty,
  onRemove,
  onCheckout,
}: {
  items: CartEntry[]
  onClose: () => void
  onQty: (key: string, delta: number) => void
  onRemove: (key: string) => void
  onCheckout: (fulfillment: 'booth' | 'ship') => string
}) {
  const [fulfillment, setFulfillment] = useState<'booth' | 'ship'>('booth')
  const [orderRef, setOrderRef] = useState<string | null>(null)

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
    }
    addEventListener('keydown', onKey)
    return () => removeEventListener('keydown', onKey)
  }, [onClose])

  const subtotal = items.reduce((sum, item) => sum + item.tee.price * item.qty, 0)
  const shipping = fulfillment === 'ship' && items.length > 0 ? 8 : 0
  const total = subtotal + shipping

  return (
    <div
      className="shopDrawerWrap"
      role="dialog"
      aria-modal="true"
      aria-label="Shopping bag"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose()
      }}
    >
      <div className="shopDrawer">
        <div className="shopDrawerHead">
          <div>
            <h2>Your 1-of-1 Bag</h2>
            <p className="shopFabric">Printed to order from your Wrapped telemetry</p>
          </div>
          <button type="button" className="shopCloseBtn" aria-label="Close bag" onClick={onClose}>
            <Icon icon={Cancel01Icon} size={17} />
          </button>
        </div>

        <div className="shopDrawerList">
          {orderRef && (
            <div className="shopOrderBox">
              <h3>
                <Icon icon={CheckmarkCircle02Icon} size={18} />
                Edition Reserved · {orderRef}
              </h3>
              <p>
                {fulfillment === 'booth'
                  ? 'Your custom screenprint queue ticket is ready for pickup at the Main Merch Atelier Booth.'
                  : 'Your 1-of-1 collector tees are queued for screenprint & express EU courier dispatch.'}
              </p>
            </div>
          )}

          {items.length === 0 ? (
            <div className="shopEmptyBag">
              <Icon icon={ShoppingBag02Icon} size={34} />
              <p>Your atelier bag is empty.</p>
              <span className="shopFabric">
                Select any AI-designed Wrapped tee to mint your 1-of-1 piece.
              </span>
            </div>
          ) : (
            items.map((item) => (
              <div key={item.key} className="shopCartItem">
                <img
                  src={item.tee.image}
                  alt={item.tee.name}
                  style={{ filter: item.finish.cssFilter }}
                />
                <div className="shopCartMeta">
                  <h4>{item.tee.name}</h4>
                  <span className="shopCartSerial">{item.serial}</span>
                  <span className="shopCartSpec">
                    Size {item.size} · {item.finish.label}
                  </span>
                  <span className="shopCartSpec">{item.statsSummary}</span>
                  <div className="shopQtyRow">
                    <div className="shopQtyControls">
                      <button
                        type="button"
                        aria-label={`Decrease quantity for ${item.tee.name}`}
                        onClick={() => onQty(item.key, -1)}
                      >
                        <Icon icon={MinusSignIcon} size={13} />
                      </button>
                      <span>{item.qty}</span>
                      <button
                        type="button"
                        aria-label={`Increase quantity for ${item.tee.name}`}
                        onClick={() => onQty(item.key, 1)}
                      >
                        <Icon icon={Add01Icon} size={13} />
                      </button>
                      <button
                        type="button"
                        aria-label={`Remove ${item.tee.name}`}
                        onClick={() => onRemove(item.key)}
                      >
                        <Icon icon={Delete02Icon} size={13} />
                      </button>
                    </div>
                    <strong>€{item.tee.price * item.qty}</strong>
                  </div>
                </div>
              </div>
            ))
          )}
        </div>

        <div className="shopDrawerFoot">
          <div className="shopSegRow">
            <button
              type="button"
              className="shopFinishBtn"
              aria-pressed={fulfillment === 'booth'}
              onClick={() => setFulfillment('booth')}
            >
              Festival Booth Pickup (Free)
            </button>
            <button
              type="button"
              className="shopFinishBtn"
              aria-pressed={fulfillment === 'ship'}
              onClick={() => setFulfillment('ship')}
            >
              Courier Delivery (€8)
            </button>
          </div>

          <div className="shopSummaryLine">
            <span>Subtotal</span>
            <span>€{subtotal}</span>
          </div>
          <div className="shopSummaryLine">
            <span>Fulfillment</span>
            <span>{shipping === 0 ? 'Free' : `€${shipping}`}</span>
          </div>
          <div className="shopSummaryTotal">
            <span>Total</span>
            <span>€{total}</span>
          </div>

          <button
            type="button"
            className="shopPrimaryBtn"
            disabled={items.length === 0}
            onClick={() => setOrderRef(onCheckout(fulfillment))}
          >
            Reserve 1-of-1 Drop · €{total}
          </button>
        </div>
      </div>
    </div>
  )
}
