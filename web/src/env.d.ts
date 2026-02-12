/// <reference types="astro/client" />

import type { Runtime } from "@astrojs/cloudflare/dist/utils/handler";
import type { Env } from "./env";

declare global {
  namespace App {
    interface Locals extends Runtime<Env> {}
  }
}

export {};

