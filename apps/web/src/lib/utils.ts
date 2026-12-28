import type { ClassValue } from 'clsx'
import { clsx } from 'clsx'
import { twMerge } from 'tailwind-merge'

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs))
}

// Reka/Vue forwarded optional props can contain explicit undefined values.
// Omit them at the component boundary to preserve defaults and exact optional types.
export function definedProps<T extends object>(props: T) {
  return Object.fromEntries(Object.entries(props).filter(([, value]) => value !== undefined)) as
    { [K in keyof T as undefined extends T[K] ? never : K]: T[K] } &
    { [K in keyof T as undefined extends T[K] ? K : never]?: Exclude<T[K], undefined> }
}
