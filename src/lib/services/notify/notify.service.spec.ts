import { TestBed } from '@angular/core/testing';
import { NotifyService } from './notify.service';

describe('NotifyService', () => {
  let shown: jasmine.SpyObj<any>;
  let notify: NotifyService;

  beforeEach(() => {
    shown = jasmine.createSpyObj('notify', ['info', 'success', 'warn', 'error']);
    (globalThis as any).cartesian = { notify: shown };
    notify = TestBed.inject(NotifyService);
  });

  it('keeps a refusal and a warning on screen for 8 seconds', () => {
    notify.error('No', 'Refused');
    notify.warn('Careful');

    expect(shown.error).toHaveBeenCalledOnceWith('No', 'Refused', { timer: 8000 });
    expect(shown.warn).toHaveBeenCalledOnceWith('Careful', undefined, { timer: 8000 });
  });

  it('leaves the time to a caller that sets its own', () => {
    notify.error('No', 'Refused', { timer: 500 });

    expect(shown.error).toHaveBeenCalledOnceWith('No', 'Refused', { timer: 500 });
  });

  it('shows the others as briefly as before', () => {
    notify.success('Saved', 'Done');

    expect(shown.success).toHaveBeenCalledOnceWith('Saved', 'Done', undefined);
  });
});
