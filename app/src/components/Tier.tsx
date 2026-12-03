import { Star } from 'lucide-react'
import { ICONIC_COLOR, TIER_COLORS, type Tier } from '@/lib/filters'

/** Tier label in the in-game rarity colour. */
export function TierBadge({ value, tier }: { value: string; tier: Tier | null }) {
  if (!value || value === '-' || value === 'z') return <span className="text-muted-foreground">{value}</span>
  const color = tier?.level ? TIER_COLORS[tier.level] : undefined
  if (!color && !tier?.iconic) return <span className="text-muted-foreground">{value}</span>
  return (
    <span
      className="inline-flex h-5 items-center gap-1 rounded-md border px-1.5 text-xs font-semibold whitespace-nowrap"
      style={color ? { color, borderColor: `${color}66`, background: `${color}1f` } : { color: ICONIC_COLOR, borderColor: `${ICONIC_COLOR}66` }}
    >
      {value}
      {tier?.iconic && <Star className="size-3" style={{ color: ICONIC_COLOR, fill: ICONIC_COLOR }} />}
    </span>
  )
}

/** Small rarity dot shown before the item name. */
export function TierDot({ tier }: { tier: Tier | null }) {
  if (!tier) return <span className="mr-2 inline-block size-2" />
  const color = tier.level ? TIER_COLORS[tier.level] : 'transparent'
  return (
    <span
      className="mr-2 inline-block size-2 rounded-full align-middle"
      style={{ background: color, boxShadow: tier.iconic ? `0 0 0 2px ${ICONIC_COLOR}` : undefined }}
      title={`${tier.level ? `Tier ${tier.level}${'+'.repeat(tier.plus)}` : 'Random tier'}${tier.iconic ? ' · Iconic' : ''}`}
    />
  )
}
