import { create } from 'zustand';
import { RouteModel } from '../../domain/entities/route.model';
import { IncidentModel } from '../../domain/entities/incident.model';
import { RouteRepositoryImpl } from '../../data/repositories/route.repository.impl';
import { SQLiteDataSource } from '../../data/datasources/sqlite.datasource';
import {
  ApiDataSource,
  CancelRoutePayload,
  PodPayload,
  PreInspectionPayload,
  ReassignRoutePayload,
  ReportIncidentPayload,
  SuspendRoutePayload,
} from '../../data/datasources/api.datasource';
import { IDelayEvaluationResult } from '../../shared/types';
import {
  startBackgroundTelemetry,
  stopBackgroundTelemetry,
} from '../../data/services/telemetry-sync.service';
import { offlineSyncManager } from '../../data/services/offline-sync.manager';
import { obtenerMensajeErrorAmigable } from '../../shared/utils/error-helper';

const sqliteDs = new SQLiteDataSource();
const apiDs = new ApiDataSource();
const routeRepository = new RouteRepositoryImpl(sqliteDs, apiDs);

const ROUTE_PRIORITY: Record<string, number> = {
  en_ruta: 0,
  retrasada: 1,
  en_suspension: 2,
  pendiente: 3,
  completada: 4,
  cancelada: 5,
};

export function isRouteOpen(estado?: string): boolean {
  return (
    estado === 'en_ruta' ||
    estado === 'retrasada' ||
    estado === 'en_suspension' ||
    estado === 'pendiente'
  );
}

function sortRoutesByOperationalPriority(routes: RouteModel[]): RouteModel[] {
  return [...routes].sort((a, b) => {
    const pa = ROUTE_PRIORITY[a.estado] ?? 99;
    const pb = ROUTE_PRIORITY[b.estado] ?? 99;
    if (pa !== pb) return pa - pb;
    return Date.parse(a.etaPactado) - Date.parse(b.etaPactado);
  });
}

function pickBestOpenRoute(routes: RouteModel[], currentId?: string | null): RouteModel | null {
  const openRoutes = routes.filter((r) => isRouteOpen(r.estado));
  if (openRoutes.length === 0) return null;
  if (currentId) {
    const stillOpen = openRoutes.find((r) => r.id === currentId);
    if (stillOpen) return stillOpen;
  }
  return openRoutes[0];
}

export interface ActionResult {
  ok: boolean;
  error?: string;
  queuedOffline?: boolean;
}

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
  crearRuta: (dto: any) => Promise<ActionResult>;
  actualizarEstadoRuta: (rutaId: string, nuevoEstado: string, motivo?: string) => Promise<ActionResult>;
  suspenderRuta: (rutaId: string, dto: SuspendRoutePayload) => Promise<ActionResult>;
  cancelarRuta: (rutaId: string, dto: CancelRoutePayload) => Promise<ActionResult>;
  reasignarRuta: (rutaId: string, dto: ReassignRoutePayload) => Promise<ActionResult>;
  registrarPreInspeccion: (rutaId: string, dto: PreInspectionPayload) => Promise<ActionResult>;
  registrarPodEntrega: (rutaId: string, dto: PodPayload) => Promise<ActionResult>;
  reportarIncidenteVial: (dto: ReportIncidentPayload) => Promise<ActionResult>;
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
    } catch {
      // Silencioso en caso de desconexión temporal
    }
  },

  cargarDatos: async () => {
    set({ cargando: true });
    try {
      const [rutasRaw, incidentes, pendientesOffline] = await Promise.all([
        routeRepository.getRoutes(),
        routeRepository.getActiveIncidents(),
        offlineSyncManager.getPendingCount(),
      ]);
      const rutas = sortRoutesByOperationalPriority(rutasRaw);
      const seleccionadaActual = get().rutaSeleccionada;
      const nuevaSeleccionada = pickBestOpenRoute(rutas, seleccionadaActual?.id);

      set({
        rutas,
        incidentes,
        rutaSeleccionada: nuevaSeleccionada,
        evaluacionRetraso: nuevaSeleccionada ? get().evaluacionRetraso : null,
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
    if (!isRouteOpen(ruta.estado)) {
      return;
    }
    set({ rutaSeleccionada: ruta });
    get().evaluarRetrasoRuta(ruta.id);
  },

  evaluarRetrasoRuta: async (rutaId: string) => {
    try {
      const resultado = await routeRepository.evaluateRouteDelay(rutaId);
      set({ evaluacionRetraso: resultado });
    } catch {
      // Fallback ya cubierto por el repositorio offline
    }
  },

  crearRuta: async (dto: any): Promise<ActionResult> => {
    try {
      await routeRepository.createRoute(dto);
      await get().cargarDatos();
      return { ok: true };
    } catch (e) {
      return {
        ok: false,
        error: obtenerMensajeErrorAmigable(e, 'No se pudo despachar la ruta solicitada.'),
      };
    }
  },

  actualizarEstadoRuta: async (
    rutaId: string,
    nuevoEstado: string,
    motivo?: string,
  ): Promise<ActionResult> => {
    try {
      await routeRepository.updateRouteStatus(rutaId, nuevoEstado, motivo);
      if (nuevoEstado === 'en_ruta') {
        await startBackgroundTelemetry(rutaId);
      } else if (nuevoEstado === 'completada' || nuevoEstado === 'cancelada') {
        await stopBackgroundTelemetry();
      }
      await get().cargarDatos();
      return { ok: true };
    } catch (e) {
      return {
        ok: false,
        error: obtenerMensajeErrorAmigable(e, 'No se pudo cambiar el estado del viaje.'),
      };
    }
  },

  suspenderRuta: async (rutaId: string, dto: SuspendRoutePayload): Promise<ActionResult> => {
    try {
      await routeRepository.suspendRoute(rutaId, dto);
      await get().cargarDatos();
      return { ok: true };
    } catch (e) {
      return {
        ok: false,
        error: obtenerMensajeErrorAmigable(e, 'No se pudo suspender el viaje.'),
      };
    }
  },

  cancelarRuta: async (rutaId: string, dto: CancelRoutePayload): Promise<ActionResult> => {
    try {
      await routeRepository.cancelRoute(rutaId, dto);
      await Promise.all([get().cargarDatos(), get().cargarConductores()]);
      return { ok: true };
    } catch (e) {
      return {
        ok: false,
        error: obtenerMensajeErrorAmigable(e, 'No se pudo cancelar el viaje.'),
      };
    }
  },

  reasignarRuta: async (rutaId: string, dto: ReassignRoutePayload): Promise<ActionResult> => {
    try {
      await routeRepository.reassignRoute(rutaId, dto);
      await Promise.all([get().cargarDatos(), get().cargarConductores()]);
      return { ok: true };
    } catch (e) {
      return {
        ok: false,
        error: obtenerMensajeErrorAmigable(e, 'No se pudo cambiar o reasignar el viaje.'),
      };
    }
  },

  registrarPreInspeccion: async (
    rutaId: string,
    dto: PreInspectionPayload,
  ): Promise<ActionResult> => {
    try {
      const res = await routeRepository.submitPreInspection(rutaId, dto);
      const pendientesOffline = await offlineSyncManager.getPendingCount();
      set({ pendientesOffline });
      return { ok: true, queuedOffline: res.queuedOffline };
    } catch (e) {
      return {
        ok: false,
        error: obtenerMensajeErrorAmigable(e, 'No se pudo registrar la inspección pre-operacional.'),
      };
    }
  },

  registrarPodEntrega: async (rutaId: string, dto: PodPayload): Promise<ActionResult> => {
    try {
      const res = await routeRepository.submitPod(rutaId, dto);
      await stopBackgroundTelemetry();
      await get().cargarDatos();
      return { ok: true, queuedOffline: res.queuedOffline };
    } catch (e) {
      return {
        ok: false,
        error: obtenerMensajeErrorAmigable(e, 'No se pudo registrar la Prueba de Entrega Digital.'),
      };
    }
  },

  reportarIncidenteVial: async (dto: ReportIncidentPayload): Promise<ActionResult> => {
    try {
      const res = await routeRepository.reportRoadIncident(dto);
      await get().cargarDatos();
      return { ok: true, queuedOffline: res.queuedOffline };
    } catch (e) {
      return {
        ok: false,
        error: obtenerMensajeErrorAmigable(e, 'No se pudo enviar la novedad vial.'),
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
