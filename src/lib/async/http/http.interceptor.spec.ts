import { HTTP_INTERCEPTORS, HttpClient, HttpContext, provideHttpClient, withInterceptorsFromDi } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { AppConfig } from '../../app-config';
import { HttpRefreshTokenService, MessageService, NotifyService, RefreshTokenService } from '../../services';
import { SKIP_ERROR_TOAST } from './http-context-tokens';
import { HttpResponseService } from './http-response.service';
import { CartesianHttpInterceptor } from './http.interceptor';

/**
 * Signed out, the app boots with GET /profile (401) and then tries the refresh call. That call answers 401 for a dead
 * refresh token and 403 when the browser holds none. Neither is the user's doing, so neither may show a message.
 */
describe('CartesianHttpInterceptor, refused refresh call', () => {
  let http: HttpClient;
  let backend: HttpTestingController;
  let notify: jasmine.SpyObj<NotifyService>;
  let redirect: jasmine.Spy;

  beforeEach(() => {
    // The browser global the apps load from @cartesianui/js: signed out, so no token and no cookies.
    const nothing = () => null;
    (globalThis as any).cartesian = {
      auth: { getToken: nothing, clearToken: nothing, clearRefreshToken: nothing },
      utils: { getCookieValue: nothing },
      tenancy: { tenantIdCookieName: 'Tenant-Id' },
      log: { error: nothing, warn: nothing }
    };
    notify = jasmine.createSpyObj('NotifyService', ['error']);
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(withInterceptorsFromDi()),
        provideHttpClientTesting(),
        { provide: HTTP_INTERCEPTORS, useClass: CartesianHttpInterceptor, multi: true },
        { provide: RefreshTokenService, useClass: HttpRefreshTokenService },
        { provide: NotifyService, useValue: notify },
        { provide: MessageService, useValue: notify }
      ]
    });
    http = TestBed.inject(HttpClient);
    backend = TestBed.inject(HttpTestingController);
    redirect = spyOn(TestBed.inject(HttpResponseService), 'redirect');
  });

  afterEach(() => backend.verify());

  const json = { headers: { 'Content-Type': 'application/json' } };
  const refreshUrl = `${AppConfig.remoteServiceBaseUrl}/clients/web/refresh`;

  [401, 403].forEach((status) => {
    it(`shows no message when the refresh call answers ${status}, and still goes to sign-in once`, () => {
      const failed = jasmine.createSpy('failed');
      http.get('/v1/profile').subscribe({ error: failed });

      backend.expectOne('/v1/profile').flush({ message: 'Unauthenticated.' }, { status: 401, statusText: 'x', ...json });
      backend.expectOne(refreshUrl).flush({ message: 'This action is unauthorized.' }, { status, statusText: 'x', ...json });

      expect(notify.error).not.toHaveBeenCalled();
      expect(redirect).toHaveBeenCalledTimes(1);
      expect(failed.calls.mostRecent().args[0].status).toBe(401);
    });
  });

  it('still tells a signed-in user about a refused action', () => {
    http.get('/v1/reports').subscribe({ error: () => undefined });

    backend.expectOne('/v1/reports').flush({ message: 'This action is unauthorized.' }, { status: 403, statusText: 'x', ...json });

    expect(notify.error).toHaveBeenCalledTimes(1);
  });

  describe('SKIP_ERROR_TOAST', () => {
    const quiet = { context: new HttpContext().set(SKIP_ERROR_TOAST, true) };

    [409, 422, 500].forEach((status) => {
      it(`shows no toast for a ${status} the caller shows itself, and still hands it the server's sentence`, () => {
        const failed = jasmine.createSpy('failed');
        http.post('/v1/ai/chat', {}, quiet).subscribe({ error: failed });

        backend.expectOne('/v1/ai/chat').flush({ message: 'This question was already answered.', errors: [] }, { status, statusText: 'x', ...json });

        expect(notify.error).not.toHaveBeenCalled();
        const err = failed.calls.mostRecent().args[0];
        expect(err.status).toBe(status);
        expect(err.error.message).toBe('This question was already answered.');
      });
    });

    it('still sends a quiet request to sign-in on 401', () => {
      http.post('/v1/ai/chat', {}, quiet).subscribe({ error: () => undefined });

      backend.expectOne('/v1/ai/chat').flush({ message: 'Unauthenticated.' }, { status: 401, statusText: 'x', ...json });
      backend.expectOne(refreshUrl).flush({ message: 'Unauthenticated.' }, { status: 401, statusText: 'x', ...json });

      expect(redirect).toHaveBeenCalledTimes(1);
    });

    it('leaves every other request toasting as before', () => {
      http.post('/v1/ai/chat', {}).subscribe({ error: () => undefined });

      backend.expectOne('/v1/ai/chat').flush({ message: 'Server Error' }, { status: 500, statusText: 'x', ...json });

      expect(notify.error).toHaveBeenCalledTimes(1);
    });
  });
});

/** The password links are opened from an email, often in a browser that is still signed in. */
describe('CartesianHttpInterceptor, password links while signed in', () => {
  let http: HttpClient;
  let backend: HttpTestingController;

  beforeEach(() => {
    const nothing = () => null;
    (globalThis as any).cartesian = {
      auth: { getToken: () => 'signed-in', clearToken: nothing, clearRefreshToken: nothing },
      utils: { getCookieValue: nothing },
      tenancy: { tenantIdCookieName: 'Tenant-Id' },
      log: { error: nothing, warn: nothing }
    };
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(withInterceptorsFromDi()),
        provideHttpClientTesting(),
        { provide: HTTP_INTERCEPTORS, useClass: CartesianHttpInterceptor, multi: true },
        { provide: NotifyService, useValue: {} },
        { provide: MessageService, useValue: {} }
      ]
    });
    http = TestBed.inject(HttpClient);
    backend = TestBed.inject(HttpTestingController);
  });

  afterEach(() => backend.verify());

  ['/v1/reset-password', '/v1/forgot-password', '/v1/set-password'].forEach((url) => {
    it(`sends ${url} without the sign-in token`, () => {
      http.post(url, {}).subscribe();
      const call = backend.expectOne(url);
      expect(call.request.headers.has('Authorization')).toBeFalse();
      call.flush({});
    });
  });

  it('still sends the token with every other call', () => {
    http.post('/v1/profile', {}).subscribe();
    const call = backend.expectOne('/v1/profile');
    expect(call.request.headers.get('Authorization')).toBe('Bearer signed-in');
    call.flush({});
  });
});
