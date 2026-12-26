
import { Injectable, Injector } from '@angular/core';

/** A refusal or a warning is a sentence to read, so it stays longer than the 2 seconds of the others. Hovering still holds it. */
const TIME_TO_READ = { timer: 8000 };

@Injectable({
  providedIn: 'root'
})
export class NotifyService {
  private _toasterNotificationService = null;

  constructor(private _injector: Injector) {
    this._toasterNotificationService = cartesian.notify;
  }

  info(message: string, title?: string, options?: any): void {
    this._toasterNotificationService.info(message, title, options);
  }

  success(message: string, title?: string, options?: any): void {
    this._toasterNotificationService.success(message, title, options);
  }

  warn(message: string, title?: string, options?: any): void {
    this._toasterNotificationService.warn(message, title, { ...TIME_TO_READ, ...options });
  }

  error(message: string, title?: string, options?: any): void {
    this._toasterNotificationService.error(message, title, { ...TIME_TO_READ, ...options });
  }
}
