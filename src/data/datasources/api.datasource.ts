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
}
