import { describe, expect, it } from "vitest";
import { extraerJson } from "../src/ia/extraerJson.js";

describe("extraerJson", () => {
  it("parsea un objeto JSON limpio y quita bloques think y cercas markdown", () => {
    const respuesta = `<think>Analizando el mensaje del grupo...</think>
Aquí está el resultado:
\`\`\`json
{
  "esInmueble": true,
  "tipo": "galpon",
  "zona": "Valencia"
}
\`\`\`
Espero que sirva.`;

    expect(extraerJson(respuesta)).toEqual({
      esInmueble: true,
      tipo: "galpon",
      zona: "Valencia",
    });
  });

  it("maneja llaves dentro de cadenas de texto y objetos anidados", () => {
    const respuesta = `Texto previo {"descripcion": "Casa con {patio} grande", "datos": {"m2": 200}} texto final {"otro": 1}`;

    expect(extraerJson(respuesta)).toEqual({
      descripcion: "Casa con {patio} grande",
      datos: { m2: 200 },
    });
  });

  it("ignora llaves no válidas previas y devuelve el primer objeto JSON válido", () => {
    const respuesta = `Nota {importante} del sistema: {"valido": true}`;

    expect(extraerJson(respuesta)).toEqual({ valido: true });
  });

  it("lanza error si no hay ningún objeto JSON válido o la entrada está vacía", () => {
    expect(() => extraerJson("")).toThrowError();
    expect(() => extraerJson("<think>solo pensamiento</think>")).toThrowError();
    expect(() => extraerJson("No es un inmueble válido")).toThrowError();
    expect(() => extraerJson("{incompleto: true")).toThrowError();
    expect(() => extraerJson("[1, 2, 3]")).toThrowError();
  });
});
