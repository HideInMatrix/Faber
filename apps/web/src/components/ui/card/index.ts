import { cva, type VariantProps } from 'class-variance-authority'

export { default as Card } from './Card.vue'

export const cardVariants = cva(
  'rounded-2xl border border-border bg-card shadow-[var(--shadow-card)]',
)

export type CardVariants = VariantProps<typeof cardVariants>
