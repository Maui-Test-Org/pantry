import type { ButtonHTMLAttributes } from 'react';

export type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'danger';
export type ButtonSize = 'md' | 'lg';

export interface ButtonStyle {
  variant?: ButtonVariant;
  size?: ButtonSize;
  block?: boolean;
}

// Exported so a router Link can look like a button without nesting one inside the other.
export function buttonClass({
  variant = 'secondary',
  size = 'md',
  block = false,
}: ButtonStyle = {}) {
  return ['btn', `btn-${variant}`, `btn-${size}`, block && 'btn-block']
    .filter(Boolean)
    .join(' ');
}

export function Button({
  variant,
  size,
  block,
  className,
  type = 'button',
  ...rest
}: ButtonStyle & ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button
      type={type}
      className={[buttonClass({ variant, size, block }), className]
        .filter(Boolean)
        .join(' ')}
      {...rest}
    />
  );
}
