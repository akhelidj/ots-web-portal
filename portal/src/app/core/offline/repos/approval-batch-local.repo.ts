import { Injectable, inject } from '@angular/core';
import { BehaviorSubject } from 'rxjs';
import { DbService } from '@portal/core/offline/services/db.service';
import { LocalInspectionApprovalBatch } from '@portal/core/offline/models/types';

@Injectable({
  providedIn: 'root',
})
export class ApprovalBatchLocalRepo {
  private dbService = inject(DbService);
  private changesSubject = new BehaviorSubject<void>(undefined);
  private readonly STORE_NAME = 'inspection_approval_batches';

  async getById(id: string): Promise<LocalInspectionApprovalBatch | undefined> {
    const db = await this.dbService.getDb();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(this.STORE_NAME, 'readonly');
      const store = tx.objectStore(this.STORE_NAME);
      const req = store.get(id);

      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }

  async listByReportId(
    reportId: string,
  ): Promise<LocalInspectionApprovalBatch[]> {
    const db = await this.dbService.getDb();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(this.STORE_NAME, 'readonly');
      const index = tx.objectStore(this.STORE_NAME).index('inspectionReportId');
      const req = index.getAll(reportId);

      req.onsuccess = () => resolve(req.result || []);
      req.onerror = () => reject(req.error);
    });
  }

  async upsert(batch: LocalInspectionApprovalBatch): Promise<void> {
    const db = await this.dbService.getDb();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(this.STORE_NAME, 'readwrite');
      const store = tx.objectStore(this.STORE_NAME);
      const req = store.put(batch);

      req.onsuccess = () => {
        this.changesSubject.next();
        resolve();
      };
      req.onerror = () => reject(req.error);
    });
  }

  async delete(id: string): Promise<void> {
    const db = await this.dbService.getDb();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(this.STORE_NAME, 'readwrite');
      const store = tx.objectStore(this.STORE_NAME);
      const req = store.delete(id);

      req.onsuccess = () => {
        this.changesSubject.next();
        resolve();
      };
      req.onerror = () => reject(req.error);
    });
  }
}
