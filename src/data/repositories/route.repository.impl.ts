import axios from 'axios';
import { IRouteRepository } from '../../domain/repositories/route.repository.interface';
import { RouteModel } from '../../domain/entities/route.model';
import { IncidentModel } from '../../domain/entities/incident.model';
import { SQLiteDataSource } from '../datasources/sqlite.datasource';
import {
  ApiDataSource,
  CancelRoutePayload,
  PodPayload,
  PreInspectionPayload,
  ReassignRoutePayload,
  ReportIncidentPayload,
  SuspendRoutePayload,
} from '../datasources/api.datasource';
import { IDelayEvaluationResult, ITelemetryPayload } from '../../shared/types';
import { CalculateDelayUseCase } from '../../domain/use-cases/calculate-delay.usecase';
import { offlineSyncManager } from '../services/offline-sync.manager';

function isNetworkFailure(error: unknown): boolean {
  return axios.isAxiosError(error) && !error.response;
}

export class RouteRepositoryImpl implements IRouteRepository {
  constructor(
    private readonly sqliteDs: SQLiteDataSource,
    private readonly apiDs: ApiDataSource,
  ) {}

  async getRoutes(): Promise<RouteModel[]> {
    try {
      const remoteRoutes = await this.apiDs.fetchRoutes();
      await this.sqliteDs.saveRoutes(remoteRoutes);
      return remoteRoutes;
    } catch {
      return this.sqliteDs.getRoutes();
    }
  }

  async getRouteById(id: string): Promise<RouteModel | null> {
    const routes = await this.sqliteDs.getRoutes();
    return routes.find((r) => r.id === id) || null;
  }

  async saveRoutesLocally(routes: RouteModel[]): Promise<void> {
    await this.sqliteDs.saveRoutes(routes);
  }

  async getActiveIncidents(): Promise<IncidentModel[]> {
    try {
      const remoteIncidents = await this.apiDs.fetchIncidents();
      await this.sqliteDs.saveIncidents(remoteIncidents);
      return remoteIncidents;
    } catch {
      return this.sqliteDs.getActiveIncidents();
    }
  }

  async saveIncidentsLocally(incidents: IncidentModel[]): Promise<void> {
    await this.sqliteDs.saveIncidents(incidents);
  }

  async syncTelemetryBuffer(payload: ITelemetryPayload): Promise<boolean> {
    try {
      await this.apiDs.sendTelemetryBatch(payload);
      return true;
    } catch {
      return false;
    }
  }

  async evaluateRouteDelay(routeId: string): Promise<IDelayEvaluationResult> {
    try {
      return await this.apiDs.evaluateDelay(routeId);
    } catch {
      const route = await this.getRouteById(routeId);
      if (!route) {
        throw new Error('Ruta no encontrada localmente');
      }
      const incidents = await this.sqliteDs.getActiveIncidents();
      return CalculateDelayUseCase.execute(route, incidents);
    }
  }

  async createRoute(dto: any): Promise<RouteModel> {
    const route = await this.apiDs.createRoute(dto);
    await this.sqliteDs.saveRoutes([route]);
    return route;
  }

  async updateRouteStatus(routeId: string, estado: string, motivo?: string): Promise<RouteModel> {
    try {
      const updated = await this.apiDs.updateRouteStatus(routeId, estado, motivo);
      await this.sqliteDs.saveRoutes([updated]);
      return updated;
    } catch (error) {
      if (isNetworkFailure(error)) {
        await offlineSyncManager.enqueue('UPDATE_STATUS', { routeId, estado, motivo });
        const local = await this.getRouteById(routeId);
        if (local) {
          const updatedLocal = { ...local, estado: estado as any };
          await this.sqliteDs.saveRoutes([updatedLocal]);
          return updatedLocal;
        }
      }
      throw error;
    }
  }

  async suspendRoute(routeId: string, dto: SuspendRoutePayload): Promise<RouteModel | null> {
    try {
      const updated = await this.apiDs.suspendRoute(routeId, dto);
      await this.sqliteDs.saveRoutes([updated]);
      return updated;
    } catch (error) {
      if (isNetworkFailure(error)) {
        await offlineSyncManager.enqueue('SUSPEND_ROUTE', { routeId, dto });
        const local = await this.getRouteById(routeId);
        if (local) {
          const updatedLocal = { ...local, estado: 'en_suspension' as any };
          await this.sqliteDs.saveRoutes([updatedLocal]);
          return updatedLocal;
        }
        return null;
      }
      throw error;
    }
  }

  async cancelRoute(routeId: string, dto: CancelRoutePayload): Promise<RouteModel> {
    const updated = await this.apiDs.cancelRoute(routeId, dto);
    await this.sqliteDs.saveRoutes([updated]);
    return updated;
  }

  async reassignRoute(routeId: string, dto: ReassignRoutePayload): Promise<RouteModel> {
    const updated = await this.apiDs.reassignRoute(routeId, dto);
    await this.sqliteDs.saveRoutes([updated]);
    return updated;
  }

  async submitPreInspection(
    routeId: string,
    dto: PreInspectionPayload,
  ): Promise<{ queuedOffline: boolean }> {
    try {
      await this.apiDs.submitPreInspection(routeId, dto);
      return { queuedOffline: false };
    } catch (error) {
      if (isNetworkFailure(error)) {
        await offlineSyncManager.enqueue('SUBMIT_PRE_INSPECTION', { routeId, dto });
        return { queuedOffline: true };
      }
      throw error;
    }
  }

  async submitPod(routeId: string, dto: PodPayload): Promise<{ queuedOffline: boolean }> {
    try {
      await this.apiDs.submitPod(routeId, dto);
      return { queuedOffline: false };
    } catch (error) {
      if (isNetworkFailure(error)) {
        await offlineSyncManager.enqueue('SUBMIT_POD', { routeId, dto });
        return { queuedOffline: true };
      }
      throw error;
    }
  }

  async reportRoadIncident(dto: ReportIncidentPayload): Promise<{ queuedOffline: boolean }> {
    try {
      await this.apiDs.reportRoadIncident(dto);
      return { queuedOffline: false };
    } catch (error) {
      if (isNetworkFailure(error)) {
        await offlineSyncManager.enqueue('REPORT_INCIDENT', { dto });
        return { queuedOffline: true };
      }
      throw error;
    }
  }

  async getDrivers(): Promise<Array<{ id: string; nombre: string; documento: string; rol: string }>> {
    return this.apiDs.fetchDrivers();
  }
}
