import { Platform } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { ApiDataSource } from '../datasources/api.datasource';
import { flushTelemetryBuffer } from './telemetry-sync.service';

const OFFLINE_QUEUE_KEY = '@offline_sync_queue';

export type OfflineOperationType =
  | 'UPDATE_STATUS'
  | 'SUSPEND_ROUTE'
  | 'SUBMIT_PRE_INSPECTION'
  | 'SUBMIT_POD'
  | 'REPORT_INCIDENT';

export interface OfflineOperation {
  id: string;
  type: OfflineOperationType;
  payload: any;
  createdAt: string;
  attempts: number;
}

class OfflineSyncManager {
  private readonly apiDs = new ApiDataSource();
  private syncInterval: ReturnType<typeof setInterval> | null = null;
  private syncing = false;
  private webOnlineListener: (() => void) | null = null;

  async getQueue(): Promise<OfflineOperation[]> {
    try {
      const raw = await AsyncStorage.getItem(OFFLINE_QUEUE_KEY);
      return raw ? (JSON.parse(raw) as OfflineOperation[]) : [];
    } catch {
      return [];
    }
  }

  private async saveQueue(queue: OfflineOperation[]): Promise<void> {
    try {
      await AsyncStorage.setItem(OFFLINE_QUEUE_KEY, JSON.stringify(queue));
    } catch {
      // Ignorar fallos de almacenamiento en modo restringido
    }
  }

  async getPendingCount(): Promise<number> {
    const queue = await this.getQueue();
    return queue.length;
  }

  async enqueue(type: OfflineOperationType, payload: any): Promise<OfflineOperation> {
    const queue = await this.getQueue();
    const op: OfflineOperation = {
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      type,
      payload,
      createdAt: new Date().toISOString(),
      attempts: 0,
    };
    queue.push(op);
    await this.saveQueue(queue);
    return op;
  }

  private async executeOperation(op: OfflineOperation): Promise<void> {
    switch (op.type) {
      case 'UPDATE_STATUS':
        await this.apiDs.updateRouteStatus(op.payload.routeId, op.payload.estado, op.payload.motivo);
        break;
      case 'SUSPEND_ROUTE':
        await this.apiDs.suspendRoute(op.payload.routeId, op.payload.dto);
        break;
      case 'SUBMIT_PRE_INSPECTION':
        await this.apiDs.submitPreInspection(op.payload.routeId, op.payload.dto);
        break;
      case 'SUBMIT_POD':
        await this.apiDs.submitPod(op.payload.routeId, op.payload.dto);
        break;
      case 'REPORT_INCIDENT':
        await this.apiDs.reportRoadIncident(op.payload.dto);
        break;
    }
  }

  async flushQueue(): Promise<{ synced: number; remaining: number }> {
    if (this.syncing) {
      return { synced: 0, remaining: await this.getPendingCount() };
    }
    this.syncing = true;
    let synced = 0;

    try {
      // 1. Vaciar buffer de telemetría GPS de SQLite
      await flushTelemetryBuffer();

      // 2. Vaciar operaciones de conductor encoladas offline
      const queue = await this.getQueue();
      if (queue.length === 0) {
        return { synced: 0, remaining: 0 };
      }

      const remainingOps: OfflineOperation[] = [];
      let networkBroken = false;

      for (const op of queue) {
        if (networkBroken) {
          remainingOps.push(op);
          continue;
        }
        try {
          await this.executeOperation(op);
          synced += 1;
        } catch (err: any) {
          const isHttpValidationError = Boolean(err?.response && err.response.status >= 400 && err.response.status < 500);
          if (isHttpValidationError) {
            // Descartar operación rechazada definitivamente por validación de negocio
            continue;
          }
          // Error de conectividad en cordillera: conservar en cola para el siguiente reintento
          networkBroken = true;
          remainingOps.push({ ...op, attempts: op.attempts + 1 });
        }
      }

      await this.saveQueue(remainingOps);
      return { synced, remaining: remainingOps.length };
    } finally {
      this.syncing = false;
    }
  }

  startAutoSync(intervalMs = 30000): void {
    if (this.syncInterval) return;

    this.syncInterval = setInterval(() => {
      this.flushQueue().catch(() => {});
    }, intervalMs);

    if (Platform.OS === 'web' && typeof window !== 'undefined' && !this.webOnlineListener) {
      this.webOnlineListener = () => {
        this.flushQueue().catch(() => {});
      };
      window.addEventListener('online', this.webOnlineListener);
    }
  }

  stopAutoSync(): void {
    if (this.syncInterval) {
      clearInterval(this.syncInterval);
      this.syncInterval = null;
    }
    if (Platform.OS === 'web' && typeof window !== 'undefined' && this.webOnlineListener) {
      window.removeEventListener('online', this.webOnlineListener);
      this.webOnlineListener = null;
    }
  }
}

export const offlineSyncManager = new OfflineSyncManager();
