import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

/**
 * Validates that a password is 8–128 non-blank characters and includes
 * at least one uppercase letter, one lowercase letter, and one digit.
 */
export function isValidPasswordPolicy(password: string): boolean {
  return (
    password.length >= 8 &&
    password.length <= 128 &&
    Boolean(password.trim()) &&
    /[A-Z]/.test(password) &&
    /[a-z]/.test(password) &&
    /[0-9]/.test(password)
  );
}
