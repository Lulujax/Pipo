export async function conTiempoLimite<Resultado>(
  tarea: Promise<Resultado>,
  ms: number,
  mensajeError: string,
): Promise<Resultado> {
  if (!Number.isFinite(ms) || ms <= 0) {
    throw new Error("El tiempo límite debe ser un número positivo");
  }
  let temporizador: ReturnType<typeof setTimeout> | undefined;
  const limite = new Promise<never>((_resolver, rechazar) => {
    temporizador = setTimeout(() => rechazar(new Error(mensajeError)), ms);
  });
  try {
    return await Promise.race([tarea, limite]);
  } finally {
    clearTimeout(temporizador);
  }
}
