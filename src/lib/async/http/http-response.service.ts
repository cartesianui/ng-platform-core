import { Injectable } from '@angular/core';
import { HttpResponse } from '@angular/common/http';
import { Observable } from 'rxjs';
import { AppConfig } from '../../app-config';
import { MessageService, NotifyService, LogService } from '../../services';
import { extractContent, isArray } from '../../utils';
import { IErrorInfo, ICartesianResponse } from './types';
import { HttpErrorService } from './http-error.service';

@Injectable({
  providedIn: 'root'
})
export class HttpResponseService {
  constructor(
    private _messageService: MessageService,
    private _notifySertvice: NotifyService,
    private _logService: LogService,
    private _errorService: HttpErrorService
  ) {
    this._notifier = AppConfig.interceptor.error.presenter === 'message' ? _messageService : _notifySertvice;
  }

  _notifier: MessageService | NotifyService;

  defaultError = <IErrorInfo>{
    message: 'An error has occurred!',
    details: 'Error details were not sent by server.'
  };

  defaultError401 = <IErrorInfo>{
    message: 'You are not authenticated!',
    details: 'You should be authenticated (sign in) in order to perform this operation.'
  };

  defaultError403 = <IErrorInfo>{
    message: 'You are not authorized!',
    details: 'You are not allowed to perform this operation.'
  };

  defaultError404 = <IErrorInfo>{
    message: 'Resource not found!',
    details: 'The resource requested could not be found on the server.'
  };

  defaultError503 = <IErrorInfo>{
    message: 'Maintenance in progress',
    details: 'The system is briefly unavailable while an update is applied.'
  };

  defaultError504 = <IErrorInfo>{
    message: 'Gateway Timeout!',
    details: 'Server is not responding, try again after sometime.'
  };

  mergeError(error: IErrorInfo, append?: IErrorInfo) {
    if(!append)
      return { ...error };

    return {
      ...error,
      details: error.details + '<br>' + append.details
    };
  }

  logError(error: IErrorInfo): void {
    this._logService.error(error);
  }

  getErrorInfoFromCode(code): IErrorInfo {
    return AppConfig.defaultHttpErrorCodes[code];
  }

  showError(error: IErrorInfo): any {
    if (error.details) {
      return this._notifier.error(error.details as string, (error.message as string) || (this.defaultError.message as string), {});
    } else {
      return this._notifier.error((error.message as string) || (this.defaultError.message as string));
    }
  }

  /**
   * sessionStorage key guarding against a reload loop: apps that bootstrap
   * with an unconditional authenticated-user check (see SessionService.init)
   * will hit this same 401 path again immediately after a hard redirect.
   * location.pathname can't detect "already tried this" because several apps
   * use HashLocationStrategy, where pathname is always '/' regardless of
   * route. Cleared on the next successful response (see handleCartesianResponse).
   */
  private static readonly REDIRECT_ATTEMPTED_KEY = 'ct.auth.redirectAttempted';

  /**
   * sessionStorage key: a signed-in session has just ended (its access token and its refresh
   * token were both refused). Set by the HTTP interceptor; read once by the sign-in page, which
   * shows "Your session has ended. Please sign in again." A cold visit, with no token at all,
   * never sets it, so it shows nothing.
   */
  private static readonly SESSION_ENDED_KEY = 'ct.auth.sessionEnded';

  static markSessionEnded(): void {
    try {
      sessionStorage.setItem(HttpResponseService.SESSION_ENDED_KEY, '1');
    } catch {
      // sessionStorage unavailable: the sign-in page just shows no notice.
    }
  }

  /** True once after markSessionEnded(); the flag is cleared as it is read. */
  static consumeSessionEnded(): boolean {
    try {
      const ended = sessionStorage.getItem(HttpResponseService.SESSION_ENDED_KEY) === '1';
      sessionStorage.removeItem(HttpResponseService.SESSION_ENDED_KEY);
      return ended;
    } catch {
      return false;
    }
  }

  /**
   * sessionStorage key guarding against a RELOAD loop on 503.
   *
   * During a maintenance window Traefik answers every hostname in the zone
   * from the maintenance responder at priority 900 -- the front ends included
   * -- so a reload lands the user on the real maintenance page rather than an
   * app that loads and then fails on every call. That makes reload the right
   * response, and it needs no second maintenance screen kept in sync.
   *
   * But a 503 is not PROOF of a window. If one came from something else -- an
   * overloaded backend, where the fe router still serves the app -- then
   * reload -> app loads -> call 503s -> reload would spin forever. So reload at
   * most once per page load. Cleared on the next successful response, exactly
   * like the redirect guard below (see handleCartesianResponse).
   */
  private static readonly MAINTENANCE_RELOADED_KEY = 'ct.maintenance.reloaded';

  /** How long the notice stays before reloading, so the user sees WHY the page
   *  changed. An instant reload reads as a crash. */
  private static readonly MAINTENANCE_RELOAD_DELAY_MS = 4000;

  private clearMaintenanceGuard(): void {
    try {
      sessionStorage.removeItem(HttpResponseService.MAINTENANCE_RELOADED_KEY);
    } catch {
      // sessionStorage unavailable -- nothing to clear.
    }
  }

  /**
   * `Retry-After` is set by the maintenance responder (300s). Turned into
   * something a person reads, and omitted rather than guessed at when absent.
   */
  private maintenanceError(response: HttpResponse<any>): IErrorInfo {
    const error = <IErrorInfo>{ ...this.defaultError503 };
    let after: string = null;
    try {
      after = response?.headers?.get('Retry-After');
    } catch {
      // Not every path through here carries headers.
    }
    const seconds = Number(after);
    if (Number.isFinite(seconds) && seconds > 0) {
      const minutes = Math.max(1, Math.round(seconds / 60));
      error.details = `${error.details} Try again in about ${minutes} minute${minutes === 1 ? '' : 's'}.`;
    } else {
      error.details = `${error.details} It will return shortly.`;
    }
    return error;
  }

  private handleMaintenanceResponse(error: IErrorInfo): void {
    this.showError(error);
    try {
      if (sessionStorage.getItem(HttpResponseService.MAINTENANCE_RELOADED_KEY)) {
        return;     // already reloaded once for this page -- do not spin.
      }
      sessionStorage.setItem(HttpResponseService.MAINTENANCE_RELOADED_KEY, '1');
    } catch {
      // sessionStorage unavailable: show the notice and do NOT reload, because
      // without the marker there is nothing to stop a loop.
      return;
    }
    setTimeout(() => location.reload(), HttpResponseService.MAINTENANCE_RELOAD_DELAY_MS);
  }

  /**
   * The account pages a signed-out visitor must be able to open: login,
   * register, set-password (the invite link we email), forgot/reset password,
   * and the top-level company sign-up `register-tenant`.
   *
   * Every app boots with an unconditional `GET /profile` (SessionService.init).
   * Signed out, that answers 401, the refresh call fails too, and the 401 path
   * below used to send the browser to `/`, which routes on to login. On a cold
   * browser that turned an invited user's first click into the Sign in page.
   * Private routes keep the redirect; their RouteGuard also sends a signed-out
   * user to login.
   *
   * Read from the hash first (the apps use HashLocationStrategy, where
   * pathname is always `/`), then the pathname for path-routed apps.
   */
  private static readonly PUBLIC_ACCOUNT_ROUTE = /^\/?(?:account\/(?:login|register|set-password|forgot-password|reset-password|invite)|register-tenant)(?:[/?#]|$)/;

  private static onPublicAccountRoute(): boolean {
    try {
      const hashRoute = (location.hash || '').replace(/^#/, '');
      return HttpResponseService.PUBLIC_ACCOUNT_ROUTE.test(hashRoute || location.pathname);
    } catch {
      return false;
    }
  }

  private clearRedirectGuard(): void {
    try {
      sessionStorage.removeItem(HttpResponseService.REDIRECT_ATTEMPTED_KEY);
    } catch {
      // sessionStorage unavailable — nothing to clear.
    }
  }

  redirect(redirectUrl: string): void {
    const target = redirectUrl || '/';
    try {
      if (sessionStorage.getItem(HttpResponseService.REDIRECT_ATTEMPTED_KEY) === target) {
        return;
      }
      sessionStorage.setItem(HttpResponseService.REDIRECT_ATTEMPTED_KEY, target);
    } catch {
      // sessionStorage unavailable (private mode, etc.) — navigate anyway.
    }
    location.href = target;
  }

  handleUnAuthorizedResponse(messagePromise: any, redirectUrl?: string) {
    const self = this;
    if (messagePromise) {
      messagePromise.done(() => {
        this.redirect(redirectUrl || '/');
      });
    } else {
      self.redirect(redirectUrl || '/');
    }
  }

  handleErrorResponse(response: HttpResponse<any>, errorInfo: IErrorInfo = null, redirectUrl?: string) {
    const self = this;
    let error: IErrorInfo;
  
    switch (response.status) {
      case 401:
        error = self.mergeError(self.defaultError401, errorInfo);
        break;
      case 403:
        error = self.mergeError(self.defaultError403, errorInfo);
        break;
      case 404:
        error = self.mergeError(self.defaultError404, errorInfo);
        break;
      case 503:
        error = self.mergeError(self.maintenanceError(response), errorInfo);
        break;
      case 504:
        error = self.mergeError(self.defaultError504, errorInfo);
        break;
      default:
        if(!errorInfo) {
          error = self.getErrorInfoFromCode(response.status) ?? self.defaultError;
        } else {
          error = errorInfo;
        }
        break;
    }

    if(response.status === 401 && HttpResponseService.onPublicAccountRoute()) {
      // Being signed out is the expected state here, so no toast and no redirect.
      this.logError(error);
    } else if(response.status === 401) {
      // No toast: being signed out is not something the user did wrong, and they are sent to
      // sign-in anyway. A session that ended is told there, once (markSessionEnded()).
      this.logError(error);
      self.redirect(redirectUrl ?? '/');
    } else if (response.status === 503) {
      this.logError(error);
      self.handleMaintenanceResponse(error);
    } else {
      this.logError(error);
      self.showError(error);
    }
  }

  getCartesianResponse(response: HttpResponse<any>): ICartesianResponse | null {
    if (!response || !response.headers) {
      return null;
    }

    const contentType = response.headers.get('Content-Type');
    if (!contentType) {
      this._logService.warn('Content-Type is not sent!');
      return null;
    }

    if (contentType.indexOf('application/json') < 0) {
      this._logService.warn('Content-Type is not application/json: ' + contentType);
      return null;
    }

    const responseObj = JSON.parse(JSON.stringify(response.body));
    responseObj.__cartesian = true;

    return responseObj as ICartesianResponse;
  }

  handleCartesianResponse(response: HttpResponse<any>, cartesianResponse: ICartesianResponse): HttpResponse<any> {
    let cloneResponse: HttpResponse<any>;

    if ((cartesianResponse.data == null || cartesianResponse.data == undefined) && cartesianResponse.message) {
      const { errors, message } = cartesianResponse;
      const error: IErrorInfo = this.defaultError;
      const details: string[] = [];
    
      if (message) {
        details.push(message);
      }

      if (errors) {
        // Dispatch ERRORS to caught by service obervers
        this._errorService.dispatch(errors);

        const summary = Object.keys(errors).reduce(function (res, v) {
          if (isArray(errors[v])) {
            res = res.concat(errors[v] as string[]);
          } else res.push(errors[v] as string);
          return res;
        }, [] as string[]);
        details.concat(summary);
      }

      if(details.length) {
        error.details = details.join('<br>');
      }

      cloneResponse = response.clone({
        body: { errors: errors, message: message }
      });

      this.handleErrorResponse(cloneResponse, error, cartesianResponse?.__redirectUrl);

    } else {
      this.clearRedirectGuard();
      this.clearMaintenanceGuard();
      const { data, meta, ...rest } = cartesianResponse;
      cloneResponse = response.clone({
        body: { data: data, meta: meta, ...rest }
      });
      if (cartesianResponse.__redirectUrl) {
        this.redirect(cartesianResponse.__redirectUrl);
      }
    }
    return cloneResponse;
  }

  handleResponse(response: HttpResponse<any>): HttpResponse<any> {
    const cartesianResponse = this.getCartesianResponse(response);
    if (cartesianResponse == null) {
      return response;
    }

    return this.handleCartesianResponse(response, cartesianResponse);
  }

  extractContent(content: any): Observable<any> {
    return extractContent(content);
  }
}
