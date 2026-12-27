/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** "true" builds the public demo: sample data in the browser, no server needed. */
  readonly VITE_DEMO?: string;
}
