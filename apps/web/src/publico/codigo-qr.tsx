import { useMemo } from "preact/hooks";
import type { JSX } from "preact";
import qrcode from "qrcode-generator";

export const enlaceTorneo = (id: string): string => `${window.location.origin}${window.location.pathname}#/publico/${id}`;

/** RF-TOR-06: QR de la dirección pública estable del torneo (depende del identificador, no del nombre). Se genera en el dispositivo, sin servicios externos. */
export function CodigoQr({ id, nombre }: { id: string; nombre: string }): JSX.Element {
  const url = enlaceTorneo(id);
  const { lado, trazo } = useMemo(() => {
    const q = qrcode(0, "M"); q.addData(url); q.make();
    const n = q.getModuleCount(); let d = "";
    for (let f = 0; f < n; f++) for (let c = 0; c < n; c++) if (q.isDark(f, c)) d += `M${c + 4} ${f + 4}h1v1h-1z`;
    return { lado: n + 8, trazo: d };                                              // margen de 4 módulos que exige la norma
  }, [url]);
  const archivo = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${lado} ${lado}" width="1024" height="1024" shape-rendering="crispEdges"><path fill="#fff" d="M0 0h${lado}v${lado}H0z"/><path d="${trazo}"/></svg>`)}`;
  return (
    <div data-testid="codigo-qr">
      <svg viewBox={`0 0 ${lado} ${lado}`} role="img" aria-label={`Código QR de la página pública de ${nombre}`} shape-rendering="crispEdges" style={{ width: "min(240px, 100%)", display: "block", borderRadius: "8px" }}>
        <path fill="#fff" d={`M0 0h${lado}v${lado}H0z`} /><path fill="#000" d={trazo} />
      </svg>
      <p><a href={archivo} download={`qr-torneo-${id.slice(0, 8)}.svg`}>Descargar código QR</a></p>
    </div>
  );
}
