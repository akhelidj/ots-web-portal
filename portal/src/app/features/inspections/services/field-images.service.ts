import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { environment } from '@app-env/environment';

/**
 * Pictures typed into `image` template fields. Online only, like attachments: the upload
 * returns an id, which the report then stores as the field's value through the normal
 * save path (and so through offline sync, as a plain string).
 */
@Injectable({ providedIn: 'root' })
export class FieldImagesService {
  private http = inject(HttpClient);

  public upload(
    reportId: string,
    file: File,
  ): Promise<{ id: string; filename: string }> {
    const form = new FormData();
    form.append('file', file);
    return firstValueFrom(
      this.http.post<{ id: string; filename: string }>(
        `${environment.apiUrl}/inspection-reports/${reportId}/images`,
        form,
      ),
    );
  }

  public async remove(reportId: string, imageId: string): Promise<void> {
    await firstValueFrom(
      this.http.delete(
        `${environment.apiUrl}/inspection-reports/${reportId}/images/${imageId}`,
      ),
    );
  }

  /** The picture's bytes through HttpClient, so the JWT interceptor applies. */
  public fetchBlob(imageId: string): Promise<Blob> {
    return firstValueFrom(
      this.http.get(`${environment.apiUrl}/api/files/images/${imageId}`, {
        responseType: 'blob',
      }),
    );
  }
}
