/**
 * The picture control of an `image` field: shows the stored picture, uploads a new one,
 * and only deletes server-side what this edit uploaded.
 */
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { signal } from '@angular/core';
import { FieldImageComponent } from './field-image.component';
import { FieldImagesService } from '@portal/features/inspections/services/field-images.service';
import { ConnectivityService } from '@portal/core/offline/services/connectivity.service';

describe('FieldImageComponent', () => {
  const online = signal(true);
  const images = {
    upload: jest.fn(),
    remove: jest.fn(),
    fetchBlob: jest.fn(),
  };
  let fixture: ComponentFixture<FieldImageComponent>;
  let emitted: string[];

  async function settle() {
    for (let i = 0; i < 6; i++) {
      await fixture.whenStable();
      fixture.detectChanges();
      await Promise.resolve();
    }
  }

  function render(inputs: Record<string, unknown>) {
    fixture = TestBed.createComponent(FieldImageComponent);
    for (const [k, v] of Object.entries(inputs)) {
      fixture.componentRef.setInput(k, v);
    }
    emitted = [];
    fixture.componentInstance.imageIdChange.subscribe((v) => emitted.push(v));
    fixture.autoDetectChanges();
  }

  const el = () => fixture.nativeElement as HTMLElement;
  const q = (id: string) =>
    el().querySelector(`[data-testid="${id}"]`) as HTMLElement | null;

  function pick(file: File) {
    const input = q('field-image-input') as HTMLInputElement;
    Object.defineProperty(input, 'files', {
      value: [file],
      configurable: true,
    });
    input.dispatchEvent(new Event('change', { bubbles: true }));
  }

  beforeEach(() => {
    online.set(true);
    images.upload.mockReset();
    images.remove.mockReset().mockResolvedValue(undefined);
    images.fetchBlob
      .mockReset()
      .mockResolvedValue(new Blob(['x'], { type: 'image/png' }));
    URL.createObjectURL = jest.fn(() => 'blob:fake');
    URL.revokeObjectURL = jest.fn();
    TestBed.configureTestingModule({
      providers: [
        { provide: FieldImagesService, useValue: images },
        { provide: ConnectivityService, useValue: { isOnline: online } },
      ],
    });
  });

  it('offers Add picture when empty and shows the thumbnail when set', async () => {
    render({ editable: true, reportId: 'r1' });
    await settle();
    expect(el().textContent).toContain('Add picture');
    expect(q('field-image')).toBeNull();

    fixture.componentRef.setInput('imageId', 'img1');
    await settle();
    expect(images.fetchBlob).toHaveBeenCalledWith('img1');
    expect(el().querySelector('img')?.getAttribute('src')).toBe('blob:fake');
    expect(el().textContent).toContain('Replace');
  });

  it('uploads a picked file and reports the new id', async () => {
    images.upload.mockResolvedValue({ id: 'new1', filename: 'a.png' });
    render({ editable: true, reportId: 'r1' });
    await settle();
    pick(new File(['x'], 'a.png', { type: 'image/png' }));
    await settle();
    expect(images.upload).toHaveBeenCalledWith('r1', expect.any(File));
    expect(emitted).toEqual(['new1']);
  });

  it('deletes a picture uploaded in this edit when it is removed', async () => {
    images.upload.mockResolvedValue({ id: 'new1', filename: 'a.png' });
    render({ editable: true, reportId: 'r1' });
    await settle();
    pick(new File(['x'], 'a.png', { type: 'image/png' }));
    await settle();
    fixture.componentRef.setInput('imageId', 'new1');
    await settle();
    q('field-image-remove')!.click();
    await settle();
    expect(emitted).toEqual(['new1', '']);
    expect(images.remove).toHaveBeenCalledWith('r1', 'new1');
  });

  it('only unlinks a previously saved picture on remove', async () => {
    render({ editable: true, reportId: 'r1', imageId: 'saved1' });
    await settle();
    q('field-image-remove')!.click();
    await settle();
    expect(emitted).toEqual(['']);
    expect(images.remove).not.toHaveBeenCalled();
  });

  it('shows an error when the upload fails', async () => {
    images.upload.mockRejectedValue(new Error('nope'));
    render({ editable: true, reportId: 'r1' });
    await settle();
    pick(new File(['x'], 'a.png', { type: 'image/png' }));
    await settle();
    expect(emitted).toEqual([]);
    expect(el().querySelector('[role="alert"]')?.textContent).toContain(
      'Could not upload',
    );
  });

  it('disables the picker offline', async () => {
    online.set(false);
    render({ editable: true, reportId: 'r1' });
    await settle();
    expect((q('field-image-input') as HTMLInputElement).disabled).toBe(true);
    expect(el().textContent).toContain('Offline.');
  });

  it('is read only when not editable', async () => {
    render({ imageId: 'saved1' });
    await settle();
    expect(q('field-image-input')).toBeNull();
    expect(q('field-image-remove')).toBeNull();
    expect(el().querySelector('img')).not.toBeNull();
  });
});
