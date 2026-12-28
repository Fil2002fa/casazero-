import { forwardRef, type InputHTMLAttributes, type LabelHTMLAttributes, type SelectHTMLAttributes, type TextareaHTMLAttributes } from 'react'
import { cn } from '@/lib/cn'

const FIELD_BASE =
  'w-full h-11 md:h-10 rounded-lg border border-[#B9C7BF] bg-surface px-3 text-base md:text-[15px] text-neutral-900 ' +
  'placeholder:text-neutral-500 ' +
  'focus:outline-none focus:border-brand-dark focus:ring-3 focus:ring-brand-dark/12 ' +
  'disabled:opacity-40 disabled:pointer-events-none'

const FIELD_ERROR = 'border-status-overdue focus:border-status-overdue focus:ring-status-overdue/12'

interface InputProps extends InputHTMLAttributes<HTMLInputElement> {
  error?: boolean
}

export const Input = forwardRef<HTMLInputElement, InputProps>(
  ({ error, className, ...props }, ref) => (
    <input
      ref={ref}
      aria-invalid={error || undefined}
      className={cn(FIELD_BASE, error && FIELD_ERROR, className)}
      {...props}
    />
  )
)
Input.displayName = 'Input'

interface TextareaProps extends TextareaHTMLAttributes<HTMLTextAreaElement> {
  error?: boolean
}

export const Textarea = forwardRef<HTMLTextAreaElement, TextareaProps>(
  ({ error, className, ...props }, ref) => (
    <textarea
      ref={ref}
      aria-invalid={error || undefined}
      className={cn(FIELD_BASE, 'h-auto min-h-[5.5rem] py-2 resize-none', error && FIELD_ERROR, className)}
      {...props}
    />
  )
)
Textarea.displayName = 'Textarea'

interface SelectProps extends SelectHTMLAttributes<HTMLSelectElement> {
  error?: boolean
}

export const Select = forwardRef<HTMLSelectElement, SelectProps>(
  ({ error, className, ...props }, ref) => (
    <select
      ref={ref}
      aria-invalid={error || undefined}
      className={cn(FIELD_BASE, error && FIELD_ERROR, className)}
      {...props}
    />
  )
)
Select.displayName = 'Select'

export function Label({ className, ...props }: LabelHTMLAttributes<HTMLLabelElement>) {
  return <label className={cn('block text-sm font-semibold text-neutral-900 mb-2', className)} {...props} />
}

export function FieldHelp({ children }: { children: React.ReactNode }) {
  return <p className="mt-1 text-sm text-neutral-600">{children}</p>
}

/**
 * Il messaggio deve sempre dire come riparare, non solo cosa è andato storto.
 * Passa `id` e collegalo con `aria-describedby={id}` sul campo per l'associazione screen reader.
 */
export function FieldError({ id, children }: { id?: string; children: React.ReactNode }) {
  return (
    <p id={id} className="mt-1 text-sm text-status-overdue">
      {children}
    </p>
  )
}
