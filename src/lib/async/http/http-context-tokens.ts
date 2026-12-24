import { HttpContextToken } from '@angular/common/http';

/**
 * Marks a request as the token-refresh call itself, so a 401 on THIS
 * request doesn't recurse back into CartesianHttpInterceptor's refresh
 * flow. Without this, a refresh call that itself comes back 401 (a dead
 * refresh-token cookie, e.g. after a backend reset) re-enters
 * tryAuthWithRefreshToken() while `isRefreshing` is still true, parking on
 * `refreshTokenSubject` for a value that only the very call it's blocking
 * on would ever produce — a permanent deadlock that hangs app bootstrap
 * with no error and no redirect to login.
 */
export const SKIP_AUTH_REFRESH = new HttpContextToken<boolean>(() => false);

/**
 * Marks a request whose caller shows its own refusal next to the control
 * that sent it, so the global error toast is not shown on top (the same
 * sentence twice). Default false: every other request toasts as before.
 *
 * Only the toast is skipped. A 401 (session ended: sign-in redirect) and a
 * 503 (maintenance) are still handled as always, and the caller still gets
 * the real HttpErrorResponse with the server's body in `.error`.
 *
 * Used by: the AI chat's answer to a question it asked (ng-section-ai, the
 * select block), which shows 409 / 422 / 5xx inline under the question.
 */
export const SKIP_ERROR_TOAST = new HttpContextToken<boolean>(() => false);
