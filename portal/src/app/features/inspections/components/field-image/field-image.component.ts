import {
  ChangeDetectionStrategy,
  Component,
  OnDestroy,
  computed,
  effect,
  inject,
  input,
  output,
  signal,
} from '@angular/core';
import { ConnectivityService } from '@portal/core/offline/services/connectivity.service';
import { FieldImagesService } from '@portal/features/inspections/services/field-images.service';

/**
 * The picture of an `image` field: a thumbnail, and when editable an Add / Replace / Remove
 * control. The field's value is the picture's id; this component reports a new id through
 * `imageIdChange` ('' when removed) and the host stores it like any other value.
 *
 * Bytes come through HttpClient (the endpoint is auth-guarded), shown as an object URL that
 * is revoked on change and on destroy. A picture uploaded in this edit and then replaced or
 * removed is deleted from the server; one the report already held is only unlinked.
 */
@Component({
  selector: 'app-field-image',
  standalone: true,
  templateUrl: './field-image.component.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'block' },
})
export class FieldImageComponent implements OnDestroy {
  private images = inject(FieldImagesService);
  private connectivity = inject(ConnectivityService);

  public readonly imageId = input('');
  public readonly reportId = input('');
  public readonly editable = input(false);
  public readonly label = input('Picture');
  public readonly inputId = input('');

  public readonly imageIdChange = output<string>();

  protected readonly url = signal<string | null>(null);
  protected readonly failed = signal(false);
  protected readonly busy = signal(false);
  protected readonly error = signal('');
  protected readonly offline = computed(() => !this.connectivity.isOnline());
  protected readonly hasImage = computed(() => !!this.imageId());

  /** Ids uploaded during this edit (safe to delete when replaced or removed). */
  private readonly uploadedHere = new Set<string>();
  private objectUrl: string | null = null;
  private loadedFor = '';

  constructor() {
    effect(() => {
      const id = this.imageId();
      if (id === this.loadedFor) return;
      this.loadedFor = id;
      this.release();
      this.failed.set(false);
      if (id) void this.load(id);
    });
  }

  public ngOnDestroy(): void {
    this.release();
  }

  protected async onPick(event: Event): Promise<void> {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    input.value = '';
    if (!file || !this.reportId()) return;
    this.error.set('');
    this.busy.set(true);
    try {
      const previous = this.imageId();
      const { id } = await this.images.upload(this.reportId(), file);
      this.uploadedHere.add(id);
      this.imageIdChange.emit(id);
      await this.dropIfOurs(previous);
    } catch {
      this.error.set('Could not upload the picture.');
    } finally {
      this.busy.set(false);
    }
  }

  protected async onRemove(): Promise<void> {
    const previous = this.imageId();
    this.error.set('');
    this.imageIdChange.emit('');
    await this.dropIfOurs(previous);
  }

  private async dropIfOurs(id: string): Promise<void> {
    if (!id || !this.uploadedHere.has(id)) return;
    this.uploadedHere.delete(id);
    try {
      await this.images.remove(this.reportId(), id);
    } catch {
      // An orphaned file is harmless; the field no longer points at it.
    }
  }

  private async load(id: string): Promise<void> {
    try {
      const blob = await this.images.fetchBlob(id);
      if (this.loadedFor !== id) return;
      this.objectUrl = URL.createObjectURL(blob);
      this.url.set(this.objectUrl);
    } catch {
      if (this.loadedFor === id) this.failed.set(true);
    }
  }

  private release(): void {
    if (this.objectUrl) URL.revokeObjectURL(this.objectUrl);
    this.objectUrl = null;
    this.url.set(null);
  }
}
