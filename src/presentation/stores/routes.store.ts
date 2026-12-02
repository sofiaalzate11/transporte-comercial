import { create } from 'zustand';
import { RouteModel } from '../../domain/entities/route.model';
import { IncidentModel } from '../../domain/entities/incident.model';
import { RouteRepositoryImpl } from '../../data/repositories/route.repository.impl';
import { SQLiteDataSource } from '../../data/datasources/sqlite.datasource';
import {
  ApiDataSource,
  PodPayload,
  PreInspectionPayload,
  ReportIncidentPayload,
  SuspendRoutePayload,
} from '../../data/datasources/api.datasource';
import { IDelayEvaluationResult } from '../../shared/types';
import {
  startBackgroundTelemetry,
  stopBackgroundTelemetry,
} from '../../data/services/telemetry-sync.service';
import { offlineSyncManager } from '../../data/services/offline-sync.manager';

const sqliteDs = new SQLiteDataSource();
const apiDs = new ApiDataSource();
const routeRepository = new RouteRepositoryImpl(sqliteDs, apiDs);

interface RoutesState {
  rutas: RouteModel[];
  incidentes: IncidentModel[];
  conductores: Array<{ id: string; nombre: string; documento: string; rol: string }>;
  rutaSeleccionada: RouteModel | null;
  evaluacionRetraso: IDelayEvaluationResult | null;
  cargando: boolean;
  pendientesOffline: number;
  cargarDatos: () => Promise<void>;
  cargarConductores: () => Promise<void>;
  seleccionarRuta: (ruta: RouteModel) => void;
  evaluarRetrasoRuta: (rutaId: string) => Promise<void>;
  crearRuta: (dto: any) => Promise<boolean>;
  actualizarEstadoRuta: (rutaId: string, nuevoEstado: string, motivo?: string) => Promise<boolean>;
  suspenderRuta: (rutaId: string, dto: SuspendRoutePayload) => Promise<boolean>;
  registrarPreInspeccion: (rutaId: string, dto: PreInspectionPayload) => Promise<{ ok: boolean; queuedOffline?: boolean; error?: string }>;
  registrarPodEntrega: (rutaId: string, dto: PodPayload) => Promise<{ ok: boolean; queuedOffline?: boolean; error?: string }>;
  reportarIncidenteVial: (dto: ReportIncidentPayload) => Promise<{ ok: boolean; queuedOffline?: boolean; error?: string }>;
  sincronizarOffline: () => Promise<{ synced: number; remaining: number }>;
}

export const useRoutesStore = create<RoutesState>((set, get) => ({
  rutas: [],
  incidentes: [],
  conductores: [],
  rutaSeleccionada: null,
  evaluacionRetraso: null,
  cargando: false,
  pendientesOffline: 0,

  cargarConductores: async () => {
    try {
      const conductores = await routeRepository.getDrivers();
      set({ conductores });
    } catch (e) {
      console.warn('Error cargando conductores:', e);
    }
  },

  cargarDatos: async () => {
    set({ cargando: true });
    try {
      const [rutas, incidentes, pendientesOffline] = await Promise.all([
        routeRepository.getRoutes(),
        routeRepository.getActiveIncidents(),
        offlineSyncManager.getPendingCount(),
      ]);
      const seleccionadaActual = get().rutaSeleccionada;
      const nuevaSeleccionada = seleccionadaActual
        ? rutas.find((r) => r.id === seleccionadaActual.id) || rutas[0] || null
        : rutas[0] || null;

      set({
        rutas,
        incidentes,
        rutaSeleccionada: nuevaSeleccionada,
        pendientesOffline,
        cargando: false,
      });
      if (nuevaSeleccionada) {
        get().evaluarRetrasoRuta(nuevaSeleccionada.id);
      }
    } catch {
      set({ cargando: false });
    }
  },

  seleccionarRuta: (ruta: RouteModel) => {
    set({ rutaSeleccionada: ruta });
    get().evaluarRetrasoRuta(ruta.id);
  },

  evaluarRetrasoRuta: async (rutaId: string) => {
    try {
      const resultado = await routeRepository.evaluateRouteDelay(rutaId);
      set({ evaluacionRetraso: resultado });
    } catch (e) {
      console.warn('Error calculando retraso:', e);
    }
  },

  crearRuta: async (dto: any) => {
    try {
      await routeRepository.createRoute(dto);
      await get().cargarDatos();
      return true;
    } catch (e) {
      console.error('Error al crear ruta:', e);
      return false;
    }
  },

  actualizarEstadoRuta: async (rutaId: string, nuevoEstado: string, motivo?: string) => {
    try {
      await routeRepository.updateRouteStatus(rutaId, nuevoEstado, motivo);
      if (nuevoEstado === 'en_ruta') {
        await startBackgroundTelemetry(rutaId);
      } else if (nuevoEstado === 'completada' || nuevoEstado === 'cancelada') {
        await stopBackgroundTelemetry();
      }
      await get().cargarDatos();
      return true;
    } catch (e) {
      console.error('Error al actualizar estado:', e);
      throw e;
    }
  },

  suspenderRuta: async (rutaId: string, dto: SuspendRoutePayload) => {
    try {
      await routeRepository.suspendRoute(rutaId, dto);
      await get().cargarDatos();
      return true;
    } catch (e) {
      console.error('Error al suspender ruta:', e);
      throw e;
    }
  },

  registrarPreInspeccion: async (rutaId: string, dto: PreInspectionPayload) => {
    try {
      const res = await routeRepository.submitPreInspection(rutaId, dto);
      const pendientesOffline = await offlineSyncManager.getPendingCount();
      set({ pendientesOffline });
      return { ok: true, queuedOffline: res.queuedOffline };
    } catch (e: any) {
      return {
        ok: false,
        error: e?.response?.data?.message || e?.message || 'Error al registrar inspección pre-operacional',
      };
    }
  },

  registrarPodEntrega: async (rutaId: string, dto: PodPayload) => {
    try {
      const res = await routeRepository.submitPod(rutaId, dto);
      await stopBackgroundTelemetry();
      await get().cargarDatos();
      return { ok: true, queuedOffline: res.queuedOffline };
    } catch (e: any) {
      return {
        ok: false,
        error: e?.response?.data?.message || e?.message || 'Error al registrar Prueba de Entrega (POD)',
      };
    }
  },

  reportarIncidenteVial: async (dto: ReportIncidentPayload) => {
    try {
      const res = await routeRepository.reportRoadIncident(dto);
      await get().cargarDatos();
      return { ok: true, queuedOffline: res.queuedOffline };
    } catch (e: any) {
      return {
        ok: false,
        error: e?.response?.data?.message || e?.message || 'Error al reportar novedad vial',
      };
    }
  },

  sincronizarOffline: async () => {
    const result = await offlineSyncManager.flushQueue();
    set({ pendientesOffline: result.remaining });
    if (result.synced > 0) {
      await get().cargarDatos();
    }
    return result;
  },
}));
