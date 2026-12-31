import { cva, type VariantProps } from 'class-variance-authority'

export { default as Button } from './Button.vue'

export const buttonVariants = cva(
  'inline-flex items-center justify-center gap-1.5 whitespace-nowrap rounded-[10px] text-sm font-medium leading-none transition-colors duration-130 ease-out motion-reduce:transition-none outline-none disabled:pointer-events-none disabled:opacity-42 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1',
  {
    variants: {
      variant: {
        default: 'bg-primary text-primary-foreground border border-transparent hover:opacity-88',
        secondary: 'bg-secondary text-foreground border border-transparent hover:bg-accent',
        subtle: 'bg-secondary text-muted-foreground rounded-[9px] border border-transparent hover:bg-accent hover:text-foreground',
        outline: 'border border-border bg-card text-foreground hover:bg-secondary',
        ghost: 'text-muted-foreground rounded-[9px] border border-transparent hover:bg-accent hover:text-foreground',
        destructive: 'bg-danger-bg text-danger border border-transparent hover:brightness-95',
        destructiveOutline: 'bg-danger-bg text-danger border border-transparent hover:brightness-95',
      },
      size: {
        default: 'h-9 px-4 py-2',
        sm: 'h-8 rounded-[10px] px-3 text-xs',
        lg: 'h-10 rounded-[10px] px-6',
        icon: 'size-8 rounded-[9px]',
      },
    },
    defaultVariants: {
      variant: 'default',
      size: 'default',
    },
  },
)

export type ButtonVariants = VariantProps<typeof buttonVariants>
