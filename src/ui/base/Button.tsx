import type { ComponentProps } from 'react';
import { Link, type LinkProps } from 'react-router';
import styles from './base.module.css';

export type ButtonVariant = 'main' | 'secondary' | 'quiet' | 'danger';

const classes = (variant: ButtonVariant, more?: string) =>
  [styles.button, styles[variant], more].filter(Boolean).join(' ');

export function Button({
  variant = 'secondary',
  className,
  type = 'button',
  ...props
}: ComponentProps<'button'> & { variant?: ButtonVariant }) {
  return <button type={type} className={classes(variant, className)} {...props} />;
}

/** A link that looks like a button: use it for going somewhere. */
export function LinkButton({
  variant = 'secondary',
  className,
  ...props
}: LinkProps & { variant?: ButtonVariant }) {
  return <Link className={classes(variant, className)} {...props} />;
}
