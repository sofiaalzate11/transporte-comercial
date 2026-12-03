import axios, { AxiosInstance } from 'axios';
import { RouteModel } from '../../domain/entities/route.model';
import { IncidentModel } from '../../domain/entities/incident.model';
import { IDelayEvaluationResult, ITelemetryPayload } from '../../shared/types';
import { API_BASE_URL } from '../config/api.config';
import { getSecureItem } from '../services/secure-storage.adapter';

export interface SuspendRoutePayload {
  motivo: string;
  observaciones?: string;
  latitud?: number;
  longitud?: number;
}

export interface CancelRoutePayload {
  motivo: string;
}

export interface ReassignRoutePayload {
  conductorId?: string;
  codigoManifiesto?: string;
  origenNombre?: string;
  origenLat?: number;
  origenLon?: number;
  destinoNombre?: string;
  destinoLat?: number;
  destinoLon?: number;
  etaPactado?: string;
  distanciaTotalKm?: number;
  tiempoEstimadoBaseMin?: number;
  estado?: string;
  motivo?: string;
}

export interface PreInspectionPayload {
  frenos: boolean;
  nivelAceite: boolean;
  presionLlantas: boolean;
  luces: boolean;
  kitCarreteras: boolean;
  soatVigente: boolean;
  soatVencimiento?: string;
  revisionTecnicoMecanicaVigente: boolean;
  revisionTecnicoMecanicaVencimiento?: string;
  firmaConformidadConductor: string;
  fechaInspeccion?: string;
  observaciones?: string;
}

export interface PodPayload {
  firmaBase64: string;
  nombreReceptor: string;
  cedulaReceptor: string;
  observaciones?: string;
  fotosEvidencia: string[];
  fechaHoraEntrega: string;
  latitudEntrega: number;
  longitudEntrega: number;
}

export interface ReportIncidentPayload {
  tipoEvento: string;
  gravedad: string;
  descripcion: string;
  viaCodigo?: string;
  latitud: number;
  longitud: number;
  radioAfectacionKm: number;
  retrasoEstimadoMin: number;
  fuente?: string;
}

export interface LiveTelemetryPoint {
  routeId: string;
  codigoManifiesto: string | null;
  driverId: string;
  driverName: string;
  origenNombre: string;
  destinoNombre: string;
  routeStatus: string;
  latitude: number;
  longitude: number;
  speedKmh: number;
  capturedAt: string;
}

export interface OperatorAnalyticsSummary {
  resumenGlobal: {
    totalRutas: number;
    activas: number;
    pendientes: number;
    completadasExitosas: number;
    canceladas: number;
    tasaExitoGlobal: number;
    incidentesActivos: number;
    incidentesResueltos: number;
    retrasoPromedioIncidentesMin: number;
  };
  rendimientoPorUsuario: Array<{
    usuarioId: string;
    nombre: string;
    correo: string;
    totalAsignadas: number;
    completadasExitosas: number;
    enCurso: number;
    pendientes: number;
    canceladas: number;
    kmExitosos: number;
    tasaExitoPorcentaje: number;
  }>;
  analisisIncidentes: {
    totalActivos: number;
    totalResueltos: number;
    retrasoAcumuladoActivoMin: number;
    retrasoPromedioIncidentesMin: number;
    porGravedad: Record<string, number>;
    porTipo: Record<string, number>;
    incidentesActivosLista: IncidentModel[];
  };
  generadoEn: string;
}

export class ApiDataSource {
  private client: AxiosInstance;

  constructor(baseURL: string = API_BASE_URL) {
    this.client = axios.create({
      baseURL,
      timeout: 10000,
    });

    this.client.interceptors.request.use(async (config) => {
      const token = await getSecureItem('auth_token');
      if (token) {
        config.headers.Authorization = `Bearer ${token}`;
      }
      return config;
    });
  }

  async fetchRoutes(): Promise<RouteModel[]> {
    const response = await this.client.get<RouteModel[]>('/routes');
    return response.data;
  }

  async fetchIncidents(): Promise<IncidentModel[]> {
    const response = await this.client.get<IncidentModel[]>('/road-incidents');
    return response.data;
  }

  async sendTelemetryBatch(payload: ITelemetryPayload): Promise<{ savedCount: number }> {
    const response = await this.client.post<{ savedCount: number }>('/telemetry/batch', payload);
    return response.data;
  }

  async evaluateDelay(routeId: string): Promise<IDelayEvaluationResult> {
    const response = await this.client.post<IDelayEvaluationResult>(`/routes/${routeId}/evaluate-delay`);
    return response.data;
  }

  async createRoute(dto: any): Promise<RouteModel> {
    const response = await this.client.post<RouteModel>('/routes', dto);
    return response.data;
  }

  async fetchDrivers(): Promise<Array<{ id: string; nombre: string; documento: string; rol: string }>> {
    const response = await this.client.get<Array<{ id: string; nombre: string; documento: string; rol: string }>>('/users/drivers');
    return response.data;
  }

  async updateRouteStatus(routeId: string, estado: string, motivo?: string): Promise<RouteModel> {
    const response = await this.client.patch<RouteModel>(`/routes/${routeId}/status`, { estado, motivo });
    return response.data;
  }

  async suspendRoute(routeId: string, dto: SuspendRoutePayload): Promise<RouteModel> {
    const response = await this.client.patch<RouteModel>(`/routes/${routeId}/suspend`, dto);
    return response.data;
  }

  async cancelRoute(routeId: string, dto: CancelRoutePayload): Promise<RouteModel> {
    const response = await this.client.patch<RouteModel>(`/routes/${routeId}/cancel`, dto);
    return response.data;
  }

  async reassignRoute(routeId: string, dto: ReassignRoutePayload): Promise<RouteModel> {
    const response = await this.client.patch<RouteModel>(`/routes/${routeId}/reassign`, dto);
    return response.data;
  }

  async submitPreInspection(routeId: string, dto: PreInspectionPayload): Promise<any> {
    const response = await this.client.post(`/routes/${routeId}/pre-inspection`, dto);
    return response.data;
  }

  async submitPod(routeId: string, dto: PodPayload): Promise<any> {
    const response = await this.client.post(`/routes/${routeId}/pod`, dto);
    return response.data;
  }

  async reportRoadIncident(dto: ReportIncidentPayload): Promise<IncidentModel> {
    const response = await this.client.post<IncidentModel>('/road-incidents/report', dto);
    return response.data;
  }

  async createOfficialIncident(dto: ReportIncidentPayload): Promise<IncidentModel> {
    const response = await this.client.post<IncidentModel>('/road-incidents', dto);
    return response.data;
  }

  async updateIncidentState(incidentId: string, estado: 'activo' | 'resuelto'): Promise<IncidentModel> {
    const response = await this.client.patch<IncidentModel>(`/road-incidents/${incidentId}`, { estado });
    return response.data;
  }

  async fetchLiveTelemetry(): Promise<LiveTelemetryPoint[]> {
    const response = await this.client.get<LiveTelemetryPoint[]>('/telemetry/live');
    return response.data;
  }

  async fetchOperatorAnalytics(): Promise<OperatorAnalyticsSummary> {
    const response = await this.client.get<OperatorAnalyticsSummary>('/analytics/operator-summary');
    return response.data;
  }

  async changePassword(
    contrasenaActual: string,
    nuevaContrasena: string,
  ): Promise<{ ok: boolean; message?: string }> {
    const response = await this.client.patch<{ ok: boolean; message?: string }>(
      '/auth/change-password',
      { contrasenaActual, nuevaContrasena },
    );
    return response.data;
  }

  async syncOfficialColombiaApis(): Promise<{
    ultimaSincronizacion: string;
    fuentes: {
      peajesInvias: { ok: boolean; recibidos: number; insertados: number; actualizados: number };
      estadoViasDitra: { ok: boolean; recibidos: number; insertados: number; actualizados: number };
      climaIdeam: { ok: boolean; recibidos: number; insertados: number; actualizados: number };
    };
  }> {
    const response = await this.client.post('/official-apis/sync');
    return response.data;
  }
}
