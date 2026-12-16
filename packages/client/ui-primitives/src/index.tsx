import type { ButtonHTMLAttributes } from 'react'
import clsx from 'clsx'
import css from './style.module.css'

export function Button({
  primary,
  className,
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & { primary?: boolean }) {
  return <button type="button" className={clsx(primary && css.primary, className)} {...props} />
}
export function Mark({ size = 30 }: { size?: number }) {
  return (
    <svg aria-hidden="true" width={size} height={size} viewBox="0 0 48 48">
      <path fill="#F77547" d="M1 8Q0 5 4 5H15Q18 5 19 8L30 33 25 43Q23 46 21 42Z" />
      <path fill="#CC4624" d="M17 34 29 10Q31 5 36 5H46L26 42Q24 46 21 42Z" />
      <path fill="#FF9866" d="M17 34 19 29 26 42Q24 46 21 42Z" />
    </svg>
  )
}
