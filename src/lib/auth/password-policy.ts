/**
 * Mirror of private.check_password_policy for instant form feedback. The
 * database remains the authority (it re-checks every password it stores).
 */
export const PASSWORD_MIN_LENGTH = 12;
/** bcrypt uses only the first 72 bytes, so longer passwords are rejected. */
export const PASSWORD_MAX_BYTES = 72;

export function passwordProblem(password: string, email?: string): string | null {
  if ([...password].length < PASSWORD_MIN_LENGTH) {
    return `Use at least ${PASSWORD_MIN_LENGTH} characters.`;
  }
  if (new TextEncoder().encode(password).length > PASSWORD_MAX_BYTES) {
    return "This password is too long. Use at most 72 characters.";
  }
  if (email && password.toLowerCase() === email.trim().toLowerCase()) {
    return "Do not use your email address as your password.";
  }
  return null;
}
