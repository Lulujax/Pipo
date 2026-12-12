import { Writable } from "node:stream";
import { describe, expect, it } from "vitest";
import { abrirBaseDatos } from "../src/datos/baseDatos.js";
import {
  crearRepositorioInmuebles,
  LIMITE_CANDIDATOS,
  type PublicacionInmueble,
} from "../src/datos/repositorioInmuebles.js";
import { crearLogger } from "../src/logs/logger.js";

function crearLoggerSilencioso() {
  const destino = new Writable({
    write(_trozo, _codificacion, continuar) {
      continuar();
    },
  });
  return crearLogger("silent", destino);
}

function abrirBaseDatosConGrupoActivo(): ReturnType<typeof abrirBaseDatos> {
  const baseDatos = abrirBaseDatos(":memory:");
  baseDatos.prepare("INSERT INTO grupos_activos (idGrupo) VALUES (?)").run("12345@g.us");
  return baseDatos;
}

function crearPublicacionBase(
  sobreescritura: Partial<PublicacionInmueble> = {},
): PublicacionInmueble {
  return {
    tipo: "galpon",
    operacion: "venta",
    zona: "Valencia",
    metrajeM2: 3000,
    precio: 400000,
    moneda: "USD",
    habitaciones: null,
    banos: 2,
    telefonoContacto: "584121234567",
    descripcion: "Galpón en zona industrial",
    idMensaje: "msg-1",
    idGrupo: "12345@g.us",
    nombreGrupo: "Inmobiliaria Centro",
    contactoRemitente: "584121234567",
    rutaFoto: null,
    publicadoEn: "2026-12-01T12:00:00.000Z",
    ...sobreescritura,
  };
}

describe("repositorioInmuebles", () => {
  it("guarda un inmueble nuevo y devuelve guardado en true con su id", () => {
    const baseDatos = abrirBaseDatosConGrupoActivo();
    try {
      const repositorio = crearRepositorioInmuebles(
        baseDatos,
        crearLoggerSilencioso(),
      );

      const resultado = repositorio.guardarInmueble(crearPublicacionBase());

      expect(resultado).toEqual({ guardado: true, id: 1 });
    } finally {
      baseDatos.close();
    }
  });

  it("evita duplicados por idMensaje devolviendo guardado en false y el id original", () => {
    const baseDatos = abrirBaseDatosConGrupoActivo();
    try {
      const repositorio = crearRepositorioInmuebles(
        baseDatos,
        crearLoggerSilencioso(),
      );
      const primero = repositorio.guardarInmueble(
        crearPublicacionBase({ idMensaje: "msg-unico" }),
      );
      const segundo = repositorio.guardarInmueble(
        crearPublicacionBase({
          idMensaje: "msg-unico",
          descripcion: "Texto distinto mismo mensaje",
        }),
      );

      expect(primero).toEqual({ guardado: true, id: 1 });
      expect(segundo).toEqual({ guardado: false, id: 1 });
      expect(repositorio.buscarCandidatos({})).toHaveLength(1);
    } finally {
      baseDatos.close();
    }
  });

  it("filtra candidatos por tipo y operación y ordena por publicadoEn descendente", () => {
    const baseDatos = abrirBaseDatosConGrupoActivo();
    try {
      const repositorio = crearRepositorioInmuebles(
        baseDatos,
        crearLoggerSilencioso(),
      );
      repositorio.guardarInmueble(
        crearPublicacionBase({
          idMensaje: "m1",
          tipo: "galpon",
          operacion: "venta",
          publicadoEn: "2026-12-01T10:00:00.000Z",
        }),
      );
      repositorio.guardarInmueble(
        crearPublicacionBase({
          idMensaje: "m2",
          tipo: "galpon",
          operacion: "alquiler",
          publicadoEn: "2026-12-01T15:00:00.000Z",
        }),
      );
      repositorio.guardarInmueble(
        crearPublicacionBase({
          idMensaje: "m3",
          tipo: "galpon",
          operacion: "venta",
          publicadoEn: "2026-12-02T09:00:00.000Z",
        }),
      );
      repositorio.guardarInmueble(
        crearPublicacionBase({
          idMensaje: "m4",
          tipo: "casa",
          operacion: "venta",
          publicadoEn: "2026-12-02T11:00:00.000Z",
        }),
      );

      const candidatos = repositorio.buscarCandidatos({
        tipo: "galpon",
        operacion: "venta",
      });

      expect(candidatos.map((item) => item.idMensaje)).toEqual(["m3", "m1"]);
    } finally {
      baseDatos.close();
    }
  });

  it("limita la consulta de candidatos al máximo configurado", () => {
    const baseDatos = abrirBaseDatosConGrupoActivo();
    try {
      const repositorio = crearRepositorioInmuebles(
        baseDatos,
        crearLoggerSilencioso(),
      );
      for (let indice = 1; indice <= LIMITE_CANDIDATOS + 5; indice += 1) {
        const segundo = String(indice % 60).padStart(2, "0");
        const minuto = String(Math.floor(indice / 60) % 60).padStart(2, "0");
        const hora = String(Math.floor(indice / 3600)).padStart(2, "0");
        repositorio.guardarInmueble(
          crearPublicacionBase({
            idMensaje: `msg-${indice}`,
            publicadoEn: `2026-12-01T${hora}:${minuto}:${segundo}.000Z`,
          }),
        );
      }

      const candidatos = repositorio.buscarCandidatos({});

      expect(candidatos).toHaveLength(LIMITE_CANDIDATOS);
      expect(candidatos[0]?.idMensaje).toBe(`msg-${LIMITE_CANDIDATOS + 5}`);
    } finally {
      baseDatos.close();
    }
  });

  it("lanza error al intentar guardar una publicación con fecha inválida", () => {
    const baseDatos = abrirBaseDatosConGrupoActivo();
    try {
      const repositorio = crearRepositorioInmuebles(
        baseDatos,
        crearLoggerSilencioso(),
      );

      expect(() =>
        repositorio.guardarInmueble(
          crearPublicacionBase({ publicadoEn: "fecha-invalida" }),
        ),
      ).toThrowError(/publicadoEn/);
    } finally {
      baseDatos.close();
    }
  });

  it("no devuelve inmuebles de grupos que no están activados", () => {
    const baseDatos = abrirBaseDatosConGrupoActivo();
    try {
      const repositorio = crearRepositorioInmuebles(baseDatos, crearLoggerSilencioso());
      repositorio.guardarInmueble(crearPublicacionBase({ idMensaje: "activo" }));
      repositorio.guardarInmueble(crearPublicacionBase({ idMensaje: "ajeno", idGrupo: "999@g.us" }));

      const ids = repositorio.buscarCandidatos({ tipo: "galpon" }).map((inmueble) => inmueble.idMensaje);

      expect(ids).toEqual(["activo"]);
      expect(repositorio.buscarCandidatos({ tipo: "casa" })).toEqual([]);
    } finally {
      baseDatos.close();
    }
  });
});
