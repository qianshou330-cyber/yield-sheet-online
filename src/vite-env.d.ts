/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_API_BASE?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}

declare module '@fontsource-variable/nunito';
declare module '@free-fonts/lxgw-975-yuan/lxgw-975-yuan.css';
declare module '@luzixu/mi-sans';

