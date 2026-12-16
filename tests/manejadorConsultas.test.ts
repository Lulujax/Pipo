import { Writable } from "node:stream";
import type { WAMessage } from "baileys";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ResultadoBusqueda } from "../src/busqueda/buscador.js";
import { abrirBaseDatos } from "../src/datos/baseDatos.js";
import { crearHistorialChat } from "../src/datos/historialChat.js";
import { crearSesionesPaginas, type SesionesPaginas } from "../src/busqueda/sesionesPaginas.js";
import type { InmuebleGuardado } from "../src/datos/repositorioInmuebles.js";
import { crearFiltrosBusqueda, type FiltrosBusqueda } from "../src/dominio/filtros.js";
import type { ColaEnvio, EnvioMensaje } from "../src/envio/colaEnvio.js";
import type { ConsultaInterpretada, ContextoBusqueda } from "../src/ia/interpreteConsultas.js";
import { crearLogger } from "../src/logs/logger.js";
import {
  formatearAclaracion,
  formatearError,
  formatearFueraDeTema,
  formatearGracias,
  formatearSaludo,
  formatearSaludoBreve,
  formatearAvanceBusqueda,
  formatearSinBusquedaPrevia,
  formatearSinConexionGrupos,
  formatearSinMas,
  formatearSinResultados,
} from "../src/respuestas/formateador.js";
import { crearManejadorConsultas } from "../src/whatsapp/manejadorConsultas.js";

const NUMERO_AGENTE = "584141234567";
const CHAT_AGENTE = `${NUMERO_AGENTE}@s.whatsapp.net`;

function crearInmuebleGuardado(
  id: number,
  sobreescritura: Partial<InmuebleGuardado> = {},
): InmuebleGuardado {
  return {
    id,
    tipo: "galpon",
    operacion: "alquiler",
    zona: `Zona Industrial ${id}`,
    metrajeM2: 1000 + id * 100,
    precio: 2500 + id * 100,
    moneda: "USD",
    habitaciones: null,
    banos: 2,
    telefonoContacto: `0414000000${id}`,
    descripcion: `Galpón ${id}`,
    idMensaje: `MSG-${id}`,
    idGrupo: "120363000000000001@g.us",
    nombreGrupo: "Grupo Industrial",
    contactoRemitente: "584121112233",
    rutaFoto: null,
    publicadoEn: "2026-11-15T10:00:00.000Z",
    ...sobreescritura,
  };
}

let siguienteId = 0;

function crearMensaje(campos: Record<string, unknown> = {}): WAMessage {
  return {
    key: {
      id: `CONS-${(siguienteId += 1)}`,
      remoteJid: CHAT_AGENTE,
      fromMe: false,
    },
    message: {
      conversation: "busco galpón en Valencia",
    },
    ...campos,
  } as unknown as WAMessage;
}

function crearLoggerConCaptura() {
  const lineas: string[] = [];
  const destino = new Writable({
    write(trozo, _codificacion, continuar) {
      lineas.push(String(trozo));
      continuar();
    },
  });
  return {
    logger: crearLogger("debug", destino),
    lineas,
  };
}

const propias = {
  procesarComando: async (texto: string) => (texto === "grupos" ? "lista de grupos" : null),
};

describe("crearManejadorConsultas", () => {
  let enviados: EnvioMensaje[];
  let cola: ColaEnvio;
  let sesiones: SesionesPaginas;
  let interpretar: ReturnType<typeof vi.fn<(texto: string, contexto?: ContextoBusqueda) => Promise<ConsultaInterpretada>>>;
  let buscar: ReturnType<typeof vi.fn<(filtros: FiltrosBusqueda) => ResultadoBusqueda>>;
  let existeArchivo: ReturnType<typeof vi.fn<(ruta: string) => boolean>>;

  const crearManejador = (loggerPersonalizado = crearLoggerConCaptura().logger) =>
    crearManejadorConsultas({
      numeroAgente: NUMERO_AGENTE,
      ...propias,
      interpretar,
      buscar,
      sesiones,
      cola,
      existeArchivo,
      logger: loggerPersonalizado,
    });

  beforeEach(() => {
    enviados = [];
    cola = {
      encolar: vi.fn(async (envio: EnvioMensaje) => {
        enviados.push(envio);
      }),
      encolarGrupo: vi.fn(async (grupo: readonly EnvioMensaje[]) => {
        enviados.push(...grupo);
      }),
      pendientes: () => 0,
    };
    sesiones = crearSesionesPaginas();
    interpretar = vi.fn(async () => ({
      tipo: "busqueda" as const,
      filtros: crearFiltrosBusqueda({ tipo: "galpon", cantidad: 3 }),
    }));
    buscar = vi.fn(() => ({
      total: 0,
      resultadosOrdenados: [],
    }));
    existeArchivo = vi.fn(() => false);
  });

  it("al pedir 20 envía resumen y como máximo 5 inmuebles usando rutaImagen solo si existe", async () => {
    const lista = Array.from({ length: 8 }, (_, indice) =>
      crearInmuebleGuardado(indice + 1, {
        rutaFoto:
          indice === 0
            ? "data/fotos/existe.jpg"
            : indice === 1
              ? "data/fotos/faltante.jpg"
              : null,
      }),
    );
    interpretar.mockResolvedValue({
      tipo: "busqueda",
      filtros: crearFiltrosBusqueda({ tipo: "galpon", cantidad: 20 }),
    });
    buscar.mockReturnValue({
      total: lista.length,
      resultadosOrdenados: lista,
    });
    existeArchivo.mockImplementation((ruta) => ruta === "data/fotos/existe.jpg");

    await crearManejador()(crearMensaje({ message: { conversation: "mándame 20 galpones" } }));

    expect(enviados).toHaveLength(11);
    expect(enviados[0]?.chat).toBe(CHAT_AGENTE);
    expect(enviados[0]?.texto).toContain("He encontrado 8 resultados que coinciden con: galpón.");
    const inmuebles = enviados.filter((envio) => envio.texto !== "----------");
    expect(enviados[0]?.texto).toContain("del 1 al 5");
    expect(enviados[0]?.texto).toContain("Escribe *más*");
    expect(enviados[0]?.rutaImagen).toBeUndefined();

    expect(inmuebles[1]?.texto).toContain("🏢 1. Galpón");
    expect(inmuebles[1]?.rutaImagen).toBe("data/fotos/existe.jpg");

    expect(inmuebles[2]?.texto).toContain("🏢 2. Galpón");
    expect(inmuebles[2]?.rutaImagen).toBeUndefined();

    expect(inmuebles[5]?.texto).toContain("🏢 5. Galpón");
    expect(inmuebles[6]?.texto).toBe("Te envié 5 de 8. Escribe *más* para ver los siguientes.");
  });

  it("después de reiniciar, 'más' y 'busca de nuevo' siguen funcionando porque la sesión está en la base de datos", async () => {
    const baseDatos = abrirBaseDatos(":memory:");
    const lista = Array.from({ length: 5 }, (_, indice) => crearInmuebleGuardado(indice + 1));
    const filtros = crearFiltrosBusqueda({ tipo: "galpon", cantidad: 3 });
    interpretar
      .mockResolvedValueOnce({ tipo: "busqueda", filtros })
      .mockResolvedValueOnce({ tipo: "mas" })
      .mockResolvedValueOnce({ tipo: "repetir" });
    buscar.mockReturnValue({ total: lista.length, resultadosOrdenados: lista });

    sesiones = crearSesionesPaginas(baseDatos);
    await crearManejador()(crearMensaje({ message: { conversation: "galpón" } }));

    sesiones = crearSesionesPaginas(baseDatos);
    enviados = [];
    await crearManejador()(crearMensaje({ message: { conversation: "más" } }));
    expect(enviados[0]?.texto).toContain("Te envío del 4 al 5");

    enviados = [];
    await crearManejador()(crearMensaje({ message: { conversation: "busca de nuevo" } }));
    expect(buscar).toHaveBeenLastCalledWith(filtros);
    expect(enviados[0]?.texto).toContain("del 1 al 3");
  });

  it("cada inmueble sale completo y termina con el separador, menos el último", async () => {
    const lista = Array.from({ length: 3 }, (_, indice) => crearInmuebleGuardado(indice + 1));
    interpretar.mockResolvedValue({ tipo: "busqueda", filtros: crearFiltrosBusqueda({ tipo: "galpon", cantidad: 3 }) });
    buscar.mockReturnValue({ total: 3, resultadosOrdenados: lista });
    const grupos: string[][] = [];
    cola.encolarGrupo = vi.fn(async (grupo: readonly EnvioMensaje[]) => {
      grupos.push(grupo.map((envio: EnvioMensaje) => envio.texto));
    });

    await crearManejadorConsultas({
      numeroAgente: NUMERO_AGENTE,
      ...propias,
      interpretar,
      buscar,
      sesiones,
      cola,
      existeArchivo,
      armarEnvios: async (_chat, inmueble) => [
        { chat: CHAT_AGENTE, texto: `publicación ${inmueble.id}` },
        { chat: CHAT_AGENTE, texto: `contacto ${inmueble.id}` },
      ],
      logger: crearLoggerConCaptura().logger,
    })(crearMensaje({ message: { conversation: "galpón" } }));

    expect(grupos.slice(0, 3)).toEqual([
      ["publicación 1", "contacto 1", "----------"],
      ["publicación 2", "contacto 2", "----------"],
      ["publicación 3", "contacto 3"],
    ]);
    expect(grupos[3]?.[0]).toBe("Listo, te envié todos los resultados.");
  });

  it("manda el resumen de la búsqueda a la IA, pide 'solo 1 más' y responde un comentario con el avance", async () => {
    const lista = Array.from({ length: 7 }, (_, indice) => crearInmuebleGuardado(indice + 1));
    const filtros = crearFiltrosBusqueda({ tipo: "galpon", cantidad: 3 });
    interpretar
      .mockResolvedValueOnce({ tipo: "busqueda", filtros })
      .mockResolvedValueOnce({ tipo: "mas", cantidad: 1 })
      .mockResolvedValueOnce({ tipo: "comentario" });
    buscar.mockReturnValue({ total: lista.length, resultadosOrdenados: lista });

    const manejador = crearManejador();
    await manejador(crearMensaje({ message: { conversation: "galpón" } }));
    expect(interpretar.mock.calls[0]?.[1]).toBeUndefined();

    enviados = [];
    await manejador(crearMensaje({ message: { conversation: "enviame solo 1 mas" } }));
    expect(interpretar.mock.calls[1]?.[1]).toEqual({ descripcion: "galpon", mostrados: 3, total: 7, historial: [] });
    expect(enviados[0]?.texto).toContain("Te envío el resultado 4 de 7.");

    enviados = [];
    await manejador(crearMensaje({ message: { conversation: "me dijiste 3 y enviaste 2" } }));
    expect(enviados).toEqual([{ chat: CHAT_AGENTE, texto: formatearAvanceBusqueda(4, 7) }]);
  });

  it("con 'busca de nuevo' repite la última búsqueda y sin búsqueda previa pide que diga qué necesita", async () => {
    const lista = [crearInmuebleGuardado(1)];
    const filtros = crearFiltrosBusqueda({ tipo: "galpon", cantidad: 1 });
    interpretar
      .mockResolvedValueOnce({ tipo: "repetir" })
      .mockResolvedValueOnce({ tipo: "busqueda", filtros })
      .mockResolvedValueOnce({ tipo: "repetir" });
    buscar.mockReturnValue({ total: 1, resultadosOrdenados: lista });

    const manejador = crearManejador();
    await manejador(crearMensaje({ message: { conversation: "busca de nuevo" } }));
    expect(enviados).toEqual([{ chat: CHAT_AGENTE, texto: formatearSinBusquedaPrevia() }]);
    expect(buscar).not.toHaveBeenCalled();

    await manejador(crearMensaje({ message: { conversation: "galpón" } }));
    enviados = [];
    await manejador(crearMensaje({ message: { conversation: "busca de nuevo" } }));

    expect(buscar).toHaveBeenCalledTimes(2);
    expect(buscar).toHaveBeenLastCalledWith(filtros);
    expect(enviados[0]?.texto).toContain("He encontrado 1 resultado");
  });

  it("con 'más' envía el siguiente bloque con su resumen y luego informa cuando no hay más", async () => {
    const lista = Array.from({ length: 5 }, (_, indice) => crearInmuebleGuardado(indice + 1));
    interpretar
      .mockResolvedValueOnce({
        tipo: "busqueda",
        filtros: crearFiltrosBusqueda({ tipo: "galpon", cantidad: 3 }),
      })
      .mockResolvedValueOnce({ tipo: "mas" })
      .mockResolvedValueOnce({ tipo: "mas" });
    buscar.mockReturnValue({
      total: lista.length,
      resultadosOrdenados: lista,
    });

    const manejador = crearManejador();
    await manejador(crearMensaje({ message: { conversation: "galpón" } }));
    expect(enviados).toHaveLength(7);
    expect(enviados[0]?.texto).toContain("del 1 al 3");
    expect(enviados.at(-1)?.texto).toBe("Te envié 3 de 5. Escribe *más* para ver los siguientes.");

    enviados = [];
    await manejador(crearMensaje({ message: { conversation: "más" } }));
    expect(enviados).toHaveLength(5);
    expect(enviados.at(-1)?.texto).toBe("Listo, te envié todos los resultados.");
    expect(enviados[0]?.texto).toContain("Te envío del 4 al 5 de 5.");
    expect(enviados[0]?.texto).not.toContain("Escribe *más*");
    expect(enviados[1]?.texto).toContain("🏢 4. Galpón");
    expect(enviados[3]?.texto).toContain("🏢 5. Galpón");

    enviados = [];
    await manejador(crearMensaje({ message: { conversation: "más" } }));
    expect(enviados).toEqual([{ chat: CHAT_AGENTE, texto: formatearSinMas() }]);
  });

  it("'más' sin sesión previa envía formatearSinMas", async () => {
    interpretar.mockResolvedValue({ tipo: "mas" });

    await crearManejador()(crearMensaje({ message: { conversation: "más" } }));

    expect(buscar).not.toHaveBeenCalled();
    expect(enviados).toEqual([{ chat: CHAT_AGENTE, texto: formatearSinMas() }]);
  });

  it("consulta sin resultados envía formatearSinResultados", async () => {
    await crearManejador()(crearMensaje({ message: { conversation: "castillo en Marte" } }));

    expect(enviados).toEqual([{ chat: CHAT_AGENTE, texto: formatearSinResultados() }]);
  });

  it("consulta vaga envía la aclaración de Pipo sin buscar", async () => {
    interpretar.mockResolvedValue({ tipo: "vaga" });

    await crearManejador()(crearMensaje({ message: { conversation: "busco algo" } }));

    expect(buscar).not.toHaveBeenCalled();
    expect(enviados).toEqual([{ chat: CHAT_AGENTE, texto: formatearAclaracion() }]);
  });

  it("saludo, gracias y tema ajeno reciben respuesta cordial sin buscar", async () => {
    const casos = [
      { tipo: "saludo", esperado: formatearSaludo() },
      { tipo: "gracias", esperado: formatearGracias() },
      { tipo: "otro", esperado: formatearFueraDeTema() },
    ] as const;

    for (const caso of casos) {
      enviados.length = 0;
      interpretar.mockResolvedValue({ tipo: caso.tipo });

      await crearManejador()(crearMensaje({ message: { conversation: "cualquier texto" } }));

      expect(enviados).toEqual([{ chat: CHAT_AGENTE, texto: caso.esperado }]);
    }
    expect(buscar).not.toHaveBeenCalled();
  });

  it("si la búsqueda trae saludo, saluda primero", async () => {
    interpretar.mockResolvedValue({ tipo: "busqueda", filtros: crearFiltrosBusqueda({ tipo: "galpon", cantidad: 3 }) });
    buscar.mockReturnValue({ total: 0, resultadosOrdenados: [] });

    await crearManejador()(crearMensaje({ message: { conversation: "Hola pipo buscame 2 galpones" } }));

    expect(enviados[0]).toEqual({ chat: CHAT_AGENTE, texto: formatearSaludoBreve() });
  });

  it("error de la IA envía formatearError", async () => {
    interpretar.mockRejectedValue(new Error("timeout de API"));

    await crearManejador()(crearMensaje({ message: { conversation: "necesito local" } }));

    expect(buscar).not.toHaveBeenCalled();
    expect(enviados).toEqual([{ chat: CHAT_AGENTE, texto: formatearError() }]);
  });

  it("ignora otro número y enmascara el JID en logs de debug", async () => {
    const { logger, lineas } = crearLoggerConCaptura();
    const otroNumero = "584129998877";

    await crearManejador(logger)(
      crearMensaje({
        key: { id: "OTRO-1", remoteJid: `${otroNumero}@s.whatsapp.net`, fromMe: false },
      }),
    );

    expect(interpretar).not.toHaveBeenCalled();
    expect(enviados).toHaveLength(0);
    const salida = lineas.join("\n");
    expect(salida).toContain("58412*****77@s.whatsapp.net");
    expect(salida).not.toContain(otroNumero);
  });

  it("con acceso abierto responde a cualquier persona, pero nunca a grupos, canales ni a sí mismo", async () => {
    interpretar.mockResolvedValue({ tipo: "vaga" });
    const manejador = crearManejadorConsultas({
      ...propias,
      numeroAgente: null,
      accesoAbierto: true,
      interpretar,
      buscar,
      sesiones,
      cola,
      logger: crearLoggerConCaptura().logger,
    });

    await manejador(crearMensaje({ key: { id: "A", remoteJid: "584129998877@s.whatsapp.net", fromMe: false } }));
    await manejador(crearMensaje({ key: { id: "B", remoteJid: "777000@lid", fromMe: false } }));
    await manejador(crearMensaje({ key: { id: "C", remoteJid: "120363@g.us", fromMe: false } }));
    await manejador(crearMensaje({ key: { id: "D", remoteJid: "120363@newsletter", fromMe: false } }));
    await manejador(crearMensaje({ key: { id: "E", remoteJid: "584129998877@s.whatsapp.net", fromMe: true } }));

    expect(enviados.map((envio) => envio.chat)).toEqual(["584129998877@s.whatsapp.net", "777000@lid"]);
  });

  it("atiende una sola vez un mensaje que WhatsApp entrega dos veces", async () => {
    interpretar.mockResolvedValue({ tipo: "vaga" });
    const manejador = crearManejador();
    const mensaje = crearMensaje();

    await manejador(mensaje);
    await manejador(mensaje);

    expect(enviados).toHaveLength(1);
  });

  it("si un inmueble no se puede preparar o enviar, sigue con los demás y lo avisa", async () => {
    buscar.mockReturnValue({ total: 3, resultadosOrdenados: [1, 2, 3].map((id) => crearInmuebleGuardado(id)) });
    cola.encolarGrupo = vi.fn(async (grupo: readonly EnvioMensaje[]) => {
      if (grupo[0]?.texto === "publicación 2") {
        throw new Error("se cortó");
      }
      enviados.push(...grupo);
    });
    const manejador = crearManejadorConsultas({
      ...propias,
      numeroAgente: NUMERO_AGENTE,
      interpretar,
      buscar,
      sesiones,
      cola,
      armarEnvios: async (chat, inmueble) => {
        if (inmueble.id === 1) {
          throw new Error("sin fotos");
        }
        return [{ chat, texto: `publicación ${inmueble.id}` }];
      },
      logger: crearLoggerConCaptura().logger,
    });

    await manejador(crearMensaje());

    const textos = enviados.map((envio) => envio.texto);
    expect(textos).toContain("publicación 3");
    expect(textos.some((texto) => texto.startsWith("2 inmuebles no te llegaron completos"))).toBe(true);
    expect(textos.at(-1)).toBe("Listo, te envié todos los resultados.");
  });

  it("no cuenta los inmuebles sin contacto y avisa si no hay conexión con los grupos", async () => {
    buscar.mockReturnValue({ total: 2, resultadosOrdenados: [crearInmuebleGuardado(1), crearInmuebleGuardado(2)] });
    const manejador = crearManejadorConsultas({
      ...propias,
      numeroAgente: NUMERO_AGENTE,
      interpretar,
      buscar,
      sesiones,
      cola,
      hayConexionGrupos: () => false,
      filtrarContactables: async (resultados) => resultados.filter((inmueble) => inmueble.id === 2),
      logger: crearLoggerConCaptura().logger,
    });

    await manejador(crearMensaje());

    expect(enviados[0]?.texto).toBe(formatearSinConexionGrupos());
    expect(enviados[1]?.texto).toContain("He encontrado 1 resultado que coincide con: galpón.");
  });

  it("responde un comando sin llamar a la IA", async () => {
    await crearManejador()(
      crearMensaje({ message: { conversation: "grupos" } }),
    );

    expect(interpretar).not.toHaveBeenCalled();
    expect(enviados).toEqual([{ chat: CHAT_AGENTE, texto: "lista de grupos" }]);
  });

  it("ignora mensajes propios aunque vengan del chat de la agente", async () => {
    await crearManejador()(
      crearMensaje({
        key: { id: "PROPIO-1", remoteJid: CHAT_AGENTE, fromMe: true },
      }),
    );

    expect(interpretar).not.toHaveBeenCalled();
    expect(enviados).toHaveLength(0);
  });

  it("ignora mensajes sin clave válida o sin texto", async () => {
    const manejador = crearManejador();
    await manejador({} as WAMessage);
    await manejador(crearMensaje({ message: { imageMessage: {} } }));

    expect(interpretar).not.toHaveBeenCalled();
    expect(enviados).toHaveLength(0);
  });

  it("responde al remoteJid LID cuando remoteJidAlt coincide con la agente", async () => {
    const chatLid = "123456789@lid";
    interpretar.mockResolvedValue({ tipo: "vaga" });

    await crearManejador()(
      crearMensaje({
        key: {
          id: "LID-1",
          remoteJid: chatLid,
          remoteJidAlt: CHAT_AGENTE,
          fromMe: false,
        },
        message: { extendedTextMessage: { text: "hola" } },
      }),
    );

    expect(enviados).toEqual([{ chat: chatLid, texto: formatearAclaracion() }]);
  });

  it("lanza error al crear el manejador con dependencias inválidas", () => {
    expect(() =>
      crearManejadorConsultas({
        ...propias,
        numeroAgente: "+58 414",
        interpretar,
        buscar,
        sesiones,
        cola,
      }),
    ).toThrow("solo dígitos");

    expect(() =>
      crearManejadorConsultas({
        ...propias,
        numeroAgente: NUMERO_AGENTE,
        interpretar: null as unknown as (texto: string) => Promise<ConsultaInterpretada>,
        buscar,
        sesiones,
        cola,
      }),
    ).toThrow("interpretar");

    expect(() =>
      crearManejadorConsultas({
        ...propias,
        numeroAgente: NUMERO_AGENTE,
        interpretar,
        buscar: null as unknown as (filtros: FiltrosBusqueda) => ResultadoBusqueda,
        sesiones,
        cola,
      }),
    ).toThrow("buscar");

    expect(() =>
      crearManejadorConsultas({
        ...propias,
        numeroAgente: NUMERO_AGENTE,
        interpretar,
        buscar,
        sesiones: {} as SesionesPaginas,
        cola,
      }),
    ).toThrow("sesiones");

    expect(() =>
      crearManejadorConsultas({
        ...propias,
        numeroAgente: NUMERO_AGENTE,
        interpretar,
        buscar,
        sesiones,
        cola: {} as ColaEnvio,
      }),
    ).toThrow("cola");

    expect(() =>
      crearManejadorConsultas({
        ...propias,
        numeroAgente: NUMERO_AGENTE,
        interpretar,
        buscar,
        sesiones,
        cola,
        existeArchivo: "no" as unknown as (ruta: string) => boolean,
      }),
    ).toThrow("existeArchivo");
  });

  it("guarda en el historial lo que escribe la agente y lo que hace Pipo, y se lo pasa a la IA", async () => {
    const historial = crearHistorialChat(abrirBaseDatos(":memory:"));
    const filtros = crearFiltrosBusqueda({ tipo: "galpon", cantidad: 3 });
    interpretar
      .mockResolvedValueOnce({ tipo: "busqueda", filtros })
      .mockResolvedValueOnce({ tipo: "responder", texto: "Te mostré 3 de 7." });
    buscar.mockReturnValue({ total: 7, resultadosOrdenados: Array.from({ length: 7 }, (_, i) => crearInmuebleGuardado(i + 1)) });
    const manejador = crearManejadorConsultas({
      numeroAgente: NUMERO_AGENTE,
      ...propias,
      interpretar,
      buscar,
      sesiones,
      historial,
      cola,
      existeArchivo,
      logger: crearLoggerConCaptura().logger,
    });

    await manejador(crearMensaje({ message: { conversation: "busca 3 galpones" } }));
    enviados = [];
    await manejador(crearMensaje({ message: { conversation: "me dijiste 3 y enviaste 2" } }));

    expect(interpretar.mock.calls[1]?.[1]?.historial).toEqual([
      { rol: "agente", texto: "busca 3 galpones" },
      { rol: "pipo", texto: "Busqué (galpon), encontré 7 y envié los primeros 3." },
    ]);
    expect(enviados).toEqual([{ chat: CHAT_AGENTE, texto: "Te mostré 3 de 7." }]);
    expect(historial.ultimos(CHAT_AGENTE).at(-1)).toEqual({ rol: "pipo", texto: "Te mostré 3 de 7." });
  });
});
