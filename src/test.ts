// Required by karma.conf.js: initialises the Angular testing environment. Nothing else.
//
// It used to end with `require.context('./', true, /\.spec\.ts$/)`, the hand-rolled spec discovery from before
// Angular 12. The builder discovers specs itself, and on Angular 20 `require.context` no longer exists, so karma
// ran 0 specs. Same fix as billing-invoice.
import 'zone.js';
import 'zone.js/testing';
import { getTestBed } from '@angular/core/testing';
import { BrowserDynamicTestingModule, platformBrowserDynamicTesting } from '@angular/platform-browser-dynamic/testing';

getTestBed().initTestEnvironment(BrowserDynamicTestingModule, platformBrowserDynamicTesting(), {
  teardown: { destroyAfterEach: true }
});
