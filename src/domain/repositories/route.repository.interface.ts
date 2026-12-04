import { RouteModel } from '../entities/route.model';
import { IncidentModel } from '../entities/incident.model';
import { IDelayEvaluationResult, ITelemetryPayload } from '../../shared/types';
import {
  CancelRoutePayload,
  PodPayload,
  PreInspectionPayload,
  ReassignRoutePayload,
  ReportIncidentPayload,
  SuspendRoutePayload,
} from '../../data/datasources/api.datasource';

export interface IRouteRepository {
  getRoutes(): Promise<RouteModel[]>;
  getRouteById(id: string): Promise<RouteModel | null>;
  saveRoutesLocally(routes: RouteModel[]): Promise<void>;
  getActiveIncidents(): Promise<IncidentModel[]>;
  saveIncidentsLocally(incidents: IncidentModel[]): Promise<void>;
  syncTelemetryBuffer(payload: ITelemetryPayload): Promise<boolean>;
  evaluateRouteDelay(routeId: string): Promise<IDelayEvaluationResult>;
  createRoute(dto: any): Promise<RouteModel>;
  updateRouteStatus(routeId: string, estado: string, motivo?: string): Promise<RouteModel>;
  suspendRoute(routeId: string, dto: SuspendRoutePayload): Promise<RouteModel | null>;
  cancelRoute(routeId: string, dto: CancelRoutePayload): Promise<RouteModel>;
  reassignRoute(routeId: string, dto: ReassignRoutePayload): Promise<RouteModel>;
  submitPreInspection(routeId: string, dto: PreInspectionPayload): Promise<{ queuedOffline: boolean }>;
  submitPod(routeId: string, dto: PodPayload): Promise<{ queuedOffline: boolean }>;
  reportRoadIncident(dto: ReportIncidentPayload): Promise<{ queuedOffline: boolean }>;
  getDrivers(): Promise<Array<{ id: string; nombre: string; documento: string; rol: string }>>;
}
