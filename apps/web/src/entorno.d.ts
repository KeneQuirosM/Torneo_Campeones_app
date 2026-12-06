interface ImportMetaEnv {
  /** Base de la API (en desarrollo: la pasarela local). */
  readonly VITE_API_BASE?: string;
  /** Base de las operaciones de autenticación del proveedor definitivo (pendiente). Sin ella no hay autenticación. */
  readonly VITE_AUTH_BASE?: string;
  /** «1» muestra el aviso de entorno de desarrollo (identidades y segundo factor simulados). */
  readonly VITE_MODO_DESARROLLO?: string;
}
interface ImportMeta { readonly env: ImportMetaEnv }
